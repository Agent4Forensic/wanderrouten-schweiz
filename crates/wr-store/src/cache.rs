//! `cache.db`: answers of external services (replaceable) and a per-day request log.

use crate::db::{Db, OpenOptions, Result};
use crate::time::{now_ms, ymd};
use rusqlite::{params, OptionalExtension};
use rusqlite_migration::{Migrations, M};
use serde::Serialize;
use std::path::Path;

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![M::up(
        "CREATE TABLE api_cache(
            key           TEXT PRIMARY KEY,
            host          TEXT NOT NULL,
            fetched_at    INTEGER NOT NULL,  -- ms since 1970 (UTC)
            ttl_s         INTEGER NOT NULL,
            etag          TEXT,
            last_modified TEXT,
            status        INTEGER NOT NULL,
            body          BLOB NOT NULL
        );
        CREATE INDEX api_cache_fetched ON api_cache(fetched_at);
        CREATE TABLE net_log(
            day          TEXT NOT NULL,     -- YYYY-MM-DD (UTC)
            host         TEXT NOT NULL,
            requests     INTEGER NOT NULL DEFAULT 0,
            not_modified INTEGER NOT NULL DEFAULT 0,
            errors       INTEGER NOT NULL DEFAULT 0,
            bytes        INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(day, host)
        );",
    )])
}

/// One stored answer.
#[derive(Debug, Clone, PartialEq)]
pub struct ApiEntry {
    pub key: String,
    pub host: String,
    pub fetched_at: i64,
    pub ttl_s: i64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub status: u16,
    pub body: Vec<u8>,
}

/// What happened to one outgoing request (for `net_log`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NetEvent {
    /// full answer received (bytes = body size)
    Ok(u64),
    /// 304 Not Modified
    NotModified,
    /// error or unusable answer
    Error,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NetLogRow {
    pub day: String,
    pub host: String,
    pub requests: i64,
    pub not_modified: i64,
    pub errors: i64,
    pub bytes: i64,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
pub struct ApiStats {
    pub entries: i64,
    pub bytes: i64,
}

/// Stored answers of one server: number, size, age, expired ones (Einstellungen > Datenstand).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostAge {
    pub host: String,
    pub entries: i64,
    pub bytes: i64,
    pub oldest: i64,
    pub newest: i64,
    /// past their validity: used only offline or when the server fails (shown as "älter")
    pub expired: i64,
}

pub struct CacheStore {
    db: Db,
}

impl CacheStore {
    pub fn open(path: &Path) -> Result<Self> {
        let m = migrations();
        let db = Db::open(
            path,
            OpenOptions {
                migrations: &m,
                readers: 2,
                on_create: "",
            },
        )?;
        Ok(Self { db })
    }

    pub fn db(&self) -> &Db {
        &self.db
    }

    pub fn get(&self, key: &str) -> Result<Option<ApiEntry>> {
        self.db.read(|c| {
            Ok(c.query_row(
                "SELECT key, host, fetched_at, ttl_s, etag, last_modified, status, body
                 FROM api_cache WHERE key = ?1",
                [key],
                |r| {
                    Ok(ApiEntry {
                        key: r.get(0)?,
                        host: r.get(1)?,
                        fetched_at: r.get(2)?,
                        ttl_s: r.get(3)?,
                        etag: r.get(4)?,
                        last_modified: r.get(5)?,
                        status: r.get(6)?,
                        body: r.get(7)?,
                    })
                },
            )
            .optional()?)
        })
    }

    /// Store an answer (write-behind).
    pub fn put(&self, e: ApiEntry) {
        self.db.write_detached(move |c| {
            c.execute(
                "INSERT OR REPLACE INTO api_cache
                 (key, host, fetched_at, ttl_s, etag, last_modified, status, body)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    e.key,
                    e.host,
                    e.fetched_at,
                    e.ttl_s,
                    e.etag,
                    e.last_modified,
                    e.status,
                    e.body
                ],
            )?;
            Ok(())
        });
    }

    /// Mark a stored answer as confirmed by the server (304) at `at` (write-behind).
    pub fn touch(&self, key: &str, at: i64, ttl_s: i64) {
        let key = key.to_owned();
        self.db.write_detached(move |c| {
            c.execute(
                "UPDATE api_cache SET fetched_at = ?2, ttl_s = ?3 WHERE key = ?1",
                params![key, at, ttl_s],
            )?;
            Ok(())
        });
    }

    /// Remove answers fetched before `before_ms`. Returns the number removed.
    pub fn prune(&self, before_ms: i64) -> Result<usize> {
        self.db.write(move |c| {
            Ok(c.execute("DELETE FROM api_cache WHERE fetched_at < ?1", [before_ms])?)
        })
    }

    /// Number and body size of the stored answers.
    pub fn api_stats(&self) -> Result<ApiStats> {
        self.db.read(|c| {
            Ok(c.query_row(
                "SELECT count(*), coalesce(sum(length(body)), 0) FROM api_cache",
                [],
                |r| {
                    Ok(ApiStats {
                        entries: r.get(0)?,
                        bytes: r.get(1)?,
                    })
                },
            )?)
        })
    }

    /// Remove all stored answers (the request log stays). Returns the number removed.
    /// Stored answers per server with their age; `now` decides which are past their validity.
    pub fn host_ages(&self, now: i64) -> Result<Vec<HostAge>> {
        self.db.read(|c| {
            let mut st = c.prepare(
                "SELECT host, count(*), coalesce(sum(length(body)), 0), min(fetched_at),
                        max(fetched_at), sum(CASE WHEN fetched_at + ttl_s * 1000 < ?1 THEN 1 ELSE 0 END)
                 FROM api_cache GROUP BY host ORDER BY host",
            )?;
            let rows = st.query_map([now], |r| {
                Ok(HostAge {
                    host: r.get(0)?,
                    entries: r.get(1)?,
                    bytes: r.get(2)?,
                    oldest: r.get(3)?,
                    newest: r.get(4)?,
                    expired: r.get(5)?,
                })
            })?;
            Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
        })
    }

    pub fn clear_api(&self) -> Result<usize> {
        self.db.write(|c| {
            let n = c.execute("DELETE FROM api_cache", [])?;
            c.execute_batch("PRAGMA incremental_vacuum;")?;
            Ok(n)
        })
    }

    /// Count one outgoing request (write-behind).
    pub fn log(&self, host: &str, ev: NetEvent) {
        let host = host.to_owned();
        let day = ymd(now_ms());
        let (nm, err, bytes) = match ev {
            NetEvent::Ok(b) => (0, 0, b as i64),
            NetEvent::NotModified => (1, 0, 0),
            NetEvent::Error => (0, 1, 0),
        };
        self.db.write_detached(move |c| {
            c.execute(
                "INSERT INTO net_log(day, host, requests, not_modified, errors, bytes)
                 VALUES (?1, ?2, 1, ?3, ?4, ?5)
                 ON CONFLICT(day, host) DO UPDATE SET
                   requests = requests + 1,
                   not_modified = not_modified + excluded.not_modified,
                   errors = errors + excluded.errors,
                   bytes = bytes + excluded.bytes",
                params![day, host, nm, err, bytes],
            )?;
            Ok(())
        });
    }

    /// Request log, newest day first (at most `days` days).
    pub fn net_log(&self, days: i64) -> Result<Vec<NetLogRow>> {
        let since = ymd(now_ms() - days.max(1) * 86_400_000);
        self.db.read(|c| {
            let mut st = c.prepare(
                "SELECT day, host, requests, not_modified, errors, bytes FROM net_log
                 WHERE day > ?1 ORDER BY day DESC, host",
            )?;
            let rows = st
                .query_map([since], |r| {
                    Ok(NetLogRow {
                        day: r.get(0)?,
                        host: r.get(1)?,
                        requests: r.get(2)?,
                        not_modified: r.get(3)?,
                        errors: r.get(4)?,
                        bytes: r.get(5)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ages_per_host() {
        let dir = tempfile::tempdir().unwrap();
        let s = CacheStore::open(&dir.path().join("cache.db")).unwrap();
        for (k, at, ttl) in [("a", 1_000, 10), ("b", 50_000, 3600), ("c", 2_000, 1)] {
            s.put(ApiEntry {
                key: k.into(),
                host: if k == "c" { "h2" } else { "h1" }.into(),
                fetched_at: at,
                ttl_s: ttl,
                etag: None,
                last_modified: None,
                status: 200,
                body: b"{}".to_vec(),
            });
        }
        s.db().flush().unwrap();
        let a = s.host_ages(60_000).unwrap();
        assert_eq!(a.len(), 2);
        assert_eq!(
            (
                a[0].host.as_str(),
                a[0].entries,
                a[0].oldest,
                a[0].newest,
                a[0].expired
            ),
            ("h1", 2, 1_000, 50_000, 1)
        );
        assert_eq!((a[1].entries, a[1].expired, a[1].bytes), (1, 1, 2));
    }

    #[test]
    fn put_get_touch_prune_log() {
        let dir = tempfile::tempdir().unwrap();
        let s = CacheStore::open(&dir.path().join("cache.db")).unwrap();
        let e = ApiEntry {
            key: "k".into(),
            host: "api.open-meteo.com".into(),
            fetched_at: 1000,
            ttl_s: 3600,
            etag: Some("\"x\"".into()),
            last_modified: None,
            status: 200,
            body: b"{}".to_vec(),
        };
        s.put(e.clone());
        s.db().flush().unwrap();
        assert_eq!(s.get("k").unwrap(), Some(e));
        s.touch("k", 5000, 60);
        s.db().flush().unwrap();
        assert_eq!(s.get("k").unwrap().unwrap().fetched_at, 5000);
        assert_eq!(
            s.api_stats().unwrap(),
            ApiStats {
                entries: 1,
                bytes: 2
            }
        );
        assert_eq!(s.prune(6000).unwrap(), 1);
        assert_eq!(s.api_stats().unwrap().entries, 0);
        s.put(ApiEntry {
            key: "k2".into(),
            host: "h".into(),
            fetched_at: 1,
            ttl_s: 1,
            etag: None,
            last_modified: None,
            status: 200,
            body: b"[]".to_vec(),
        });
        s.db().flush().unwrap();
        assert_eq!(s.clear_api().unwrap(), 1);
        assert_eq!(s.api_stats().unwrap().entries, 0);
        assert!(s.get("k").unwrap().is_none());
        s.log("h", NetEvent::Ok(10));
        s.log("h", NetEvent::NotModified);
        s.log("h", NetEvent::Error);
        s.db().flush().unwrap();
        let log = s.net_log(1).unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(
            (
                log[0].requests,
                log[0].not_modified,
                log[0].errors,
                log[0].bytes
            ),
            (3, 1, 1, 10)
        );
    }
}
