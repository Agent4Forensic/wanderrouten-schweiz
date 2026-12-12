//! One SQLite file: a single writer thread (all writes queued through a channel) and a small pool of
//! read-only connections. WAL lets readers work while the writer writes; nobody waits for a lock.

use rusqlite::{Connection, OpenFlags};
use rusqlite_migration::Migrations;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("Datenbank: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Datenbank-Migration: {0}")]
    Migration(#[from] rusqlite_migration::Error),
    #[error("Dateisystem: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Datenbank-Schreibthread nicht verfügbar")]
    WriterGone,
    #[error("{0}")]
    Invalid(String),
}

pub type Result<T> = std::result::Result<T, StoreError>;

type Job = Box<dyn FnOnce(&mut Connection) + Send>;

/// Options for opening a database.
pub struct OpenOptions<'a> {
    pub migrations: &'a Migrations<'static>,
    /// number of read connections
    pub readers: usize,
    /// statements run on a new file before the migrations (e.g. `PRAGMA auto_vacuum`)
    pub on_create: &'a str,
}

pub struct Db {
    path: PathBuf,
    tx: Mutex<Option<mpsc::Sender<Job>>>,
    writer: Mutex<Option<JoinHandle<()>>>,
    readers: Vec<Mutex<Connection>>,
    next: AtomicUsize,
}

fn tune(c: &Connection) -> Result<()> {
    c.busy_timeout(Duration::from_secs(5))?;
    c.pragma_update(None, "foreign_keys", "ON")?;
    Ok(())
}

impl Db {
    /// Open (or create) the file, bring the schema up to date and start the writer thread.
    pub fn open(path: &Path, opts: OpenOptions<'_>) -> Result<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let fresh = !path.exists();
        let mut w = Connection::open(path)?;
        if fresh && !opts.on_create.is_empty() {
            w.execute_batch(opts.on_create)?;
        }
        // WAL: readers and the one writer do not block each other; NORMAL is safe with WAL
        let mode: String = w.pragma_update_and_check(None, "journal_mode", "WAL", |r| r.get(0))?;
        if !mode.eq_ignore_ascii_case("wal") {
            tracing::warn!(?path, mode, "WAL nicht verfügbar");
        }
        w.pragma_update(None, "synchronous", "NORMAL")?;
        tune(&w)?;
        opts.migrations.to_latest(&mut w)?;

        let mut readers = Vec::with_capacity(opts.readers.max(1));
        for _ in 0..opts.readers.max(1) {
            let r = Connection::open_with_flags(
                path,
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )?;
            tune(&r)?;
            readers.push(Mutex::new(r));
        }

        let (tx, rx) = mpsc::channel::<Job>();
        let name = format!(
            "db-writer-{}",
            path.file_name().and_then(|n| n.to_str()).unwrap_or("db")
        );
        let writer = std::thread::Builder::new().name(name).spawn(move || {
            let mut conn = w;
            for job in rx {
                job(&mut conn);
            }
            // checkpoint on shutdown so the WAL file stays small
            let _ = conn.pragma_update(None, "wal_checkpoint", "TRUNCATE");
        })?;
        Ok(Self {
            path: path.to_path_buf(),
            tx: Mutex::new(Some(tx)),
            writer: Mutex::new(Some(writer)),
            readers,
            next: AtomicUsize::new(0),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn send(&self, job: Job) -> Result<()> {
        let guard = self.tx.lock().map_err(|_| StoreError::WriterGone)?;
        guard
            .as_ref()
            .ok_or(StoreError::WriterGone)?
            .send(job)
            .map_err(|_| StoreError::WriterGone)
    }

    /// Run `f` on the writer thread and wait for its result.
    pub fn write<R, F>(&self, f: F) -> Result<R>
    where
        R: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<R> + Send + 'static,
    {
        let (rtx, rrx) = mpsc::sync_channel(1);
        self.send(Box::new(move |c| {
            let _ = rtx.send(f(c));
        }))?;
        rrx.recv().map_err(|_| StoreError::WriterGone)?
    }

    /// Queue `f` on the writer thread without waiting (write-behind); errors are logged.
    pub fn write_detached<F>(&self, f: F)
    where
        F: FnOnce(&mut Connection) -> Result<()> + Send + 'static,
    {
        let path = self.path.clone();
        let res = self.send(Box::new(move |c| {
            if let Err(e) = f(c) {
                tracing::warn!(?path, error = %e, "Schreiben fehlgeschlagen");
            }
        }));
        if let Err(e) = res {
            tracing::warn!(path = ?self.path, error = %e, "Schreibauftrag verworfen");
        }
    }

    /// Wait until all queued writes are done.
    pub fn flush(&self) -> Result<()> {
        self.write(|_| Ok(()))
    }

    /// Run `f` on a read connection (a free one if possible).
    pub fn read<R>(&self, f: impl FnOnce(&Connection) -> Result<R>) -> Result<R> {
        let n = self.readers.len();
        let start = self.next.fetch_add(1, Ordering::Relaxed);
        for i in 0..n {
            if let Ok(c) = self.readers[(start + i) % n].try_lock() {
                return f(&c);
            }
        }
        let c = self.readers[start % n]
            .lock()
            .map_err(|_| StoreError::Invalid("Lesezugriff gesperrt".into()))?;
        f(&c)
    }
}

impl Drop for Db {
    fn drop(&mut self) {
        if let Ok(mut tx) = self.tx.lock() {
            tx.take();
        }
        if let Ok(mut h) = self.writer.lock() {
            if let Some(h) = h.take() {
                let _ = h.join();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite_migration::M;

    #[test]
    fn writer_and_readers() {
        let dir = tempfile::tempdir().unwrap();
        let m = Migrations::new(vec![M::up("CREATE TABLE t(v INTEGER);")]);
        let db = Db::open(
            &dir.path().join("a.db"),
            OpenOptions {
                migrations: &m,
                readers: 2,
                on_create: "",
            },
        )
        .unwrap();
        for i in 0..10 {
            db.write_detached(move |c| {
                c.execute("INSERT INTO t VALUES (?1)", [i])?;
                Ok(())
            });
        }
        db.flush().unwrap();
        let n: i64 = db
            .read(|c| Ok(c.query_row("SELECT count(*) FROM t", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(n, 10);
        let mode: String = db
            .read(|c| Ok(c.query_row("PRAGMA journal_mode", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(mode, "wal");
    }
}
