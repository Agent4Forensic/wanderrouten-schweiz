//! Vegetation pack of the 3D trees (DECISIONS Nr. 90, 94): one MBTiles file (`veg.mbtiles`) in the
//! app data folder, loaded once on request – downloaded from the project's release or taken from a
//! file the pipeline built (`pipeline/vegetation.py --pack`). The web view reads the blocks through
//! the tile scheme (`wrtile://…/veg%2F13%2Fx%2Fy.png`), like map tiles but never from the network.
//! Not part of the tile store: the size cap there would evict it.

use crate::state::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use wr_store::veg::{parse_path, VegPack, VegPath, VEG_PREFIX};

type Res<T> = Result<T, String>;

/// Release asset with the blocks along all routes (built by Jan with the pipeline, see
/// docs/ENTWICKLUNG.md „Vegetationspaket“; tag `veg-v2` = index version 2).
pub const VEG_URL: &str = concat!(
    "https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/download/",
    "veg-v2/wr-veg-routes-v2.mbtiles"
);
/// file name in the app data folder
pub const VEG_FILE: &str = "veg.mbtiles";

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VegStatus {
    /// "missing" | "loading" | "ready" | "failed" | "cancelled"
    pub phase: String,
    /// blocks with data in the pack (when ready)
    pub blocks: usize,
    pub bytes_done: u64,
    pub bytes_total: Option<u64>,
    /// size of the file on disk (when ready)
    pub file_bytes: u64,
    pub message: Option<String>,
    pub url: String,
}

pub struct VegState {
    path: PathBuf,
    pack: RwLock<Option<Arc<VegPack>>>,
    status: Mutex<VegStatus>,
    running: AtomicBool,
    cancel: AtomicBool,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl VegState {
    /// Open the pack in `dir` if there is one (a broken file counts as missing).
    pub fn open(dir: &Path) -> Self {
        let path = dir.join(VEG_FILE);
        let me = Self {
            path,
            pack: RwLock::new(None),
            status: Mutex::new(VegStatus {
                phase: "missing".into(),
                url: VEG_URL.into(),
                ..Default::default()
            }),
            running: AtomicBool::new(false),
            cancel: AtomicBool::new(false),
        };
        if me.path.exists() {
            if let Err(e) = me.load() {
                tracing::warn!(error = %e, "Vegetationspaket nicht lesbar");
            }
        }
        me
    }

    /// (Re)open the file and mark it ready.
    fn load(&self) -> Result<(), String> {
        let p = VegPack::open(&self.path).map_err(|e| e.to_string())?;
        let size = std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0);
        let blocks = p.blocks();
        *self.pack.write().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(p));
        let mut s = lock(&self.status);
        s.phase = "ready".into();
        s.blocks = blocks;
        s.file_bytes = size;
        s.message = None;
        Ok(())
    }

    pub fn pack(&self) -> Option<Arc<VegPack>> {
        self.pack.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn status(&self) -> VegStatus {
        lock(&self.status).clone()
    }

    fn set(&self, f: impl FnOnce(&mut VegStatus)) {
        f(&mut lock(&self.status));
    }

    /// Check a finished file (`part`), put it in place and open it.
    fn install(&self, part: &Path) -> Result<(), String> {
        VegPack::open(part).map_err(|e| format!("Datei ist kein Vegetationspaket: {e}"))?;
        // drop the open pack before replacing the file (Windows keeps open files locked)
        *self.pack.write().unwrap_or_else(|e| e.into_inner()) = None;
        std::fs::rename(part, &self.path).map_err(|e| e.to_string())?;
        self.load()
    }
}

/// Answer of the tile scheme for `veg/…` paths: `None` if the path is not one.
pub fn serve(state: &AppState, path: &str) -> Option<(u16, &'static str, Vec<u8>)> {
    if !path.starts_with(VEG_PREFIX) {
        return None;
    }
    let Some(p) = parse_path(path) else {
        return Some((400, "text/plain", b"Pfad".to_vec()));
    };
    let Some(pack) = state.veg.pack() else {
        return Some((404, "text/plain", b"kein Vegetationspaket".to_vec()));
    };
    Some(match p {
        VegPath::Index => (
            200,
            "application/json",
            pack.index_json().as_bytes().to_vec(),
        ),
        VegPath::Block { z, x, y, part } => match pack.get(z, x, y, part) {
            Ok(Some(b)) => {
                let ct = match part {
                    wr_store::veg::VegPart::Data => "image/png",
                    wr_store::veg::VegPart::Photo => "image/jpeg",
                };
                (200, ct, b)
            }
            Ok(None) => (404, "text/plain", Vec::new()),
            Err(e) => (500, "text/plain", e.to_string().into_bytes()),
        },
    })
}

#[tauri::command]
pub fn veg_status(state: State<'_, AppState>) -> VegStatus {
    state.veg.status()
}

/// Download the pack once (in the background; continues a part left by an earlier run).
#[tauri::command]
pub async fn veg_download(state: State<'_, AppState>) -> Res<VegStatus> {
    let veg = state.veg.clone();
    if veg.pack().is_some() {
        return Ok(veg.status());
    }
    if state.net.is_offline() {
        return Err("Offline-Modus ist an: zuerst ausschalten.".into());
    }
    if veg.running.swap(true, Ordering::SeqCst) {
        return Ok(veg.status());
    }
    veg.cancel.store(false, Ordering::SeqCst);
    veg.set(|s| {
        s.phase = "loading".into();
        s.message = None;
    });
    let net = state.net.clone();
    tauri::async_runtime::spawn(async move {
        let part = veg.path.with_extension("mbtiles.part");
        let progress = |done: u64, total: Option<u64>| {
            veg.set(|s| {
                s.bytes_done = done;
                s.bytes_total = total;
            })
        };
        let r = net
            .download_file(VEG_URL, &part, &veg.cancel, &progress)
            .await
            .map_err(|e| match e {
                wr_net::NetError::Status { status: 404, .. } => {
                    "Das Vegetationspaket ist noch nicht veröffentlicht.".to_string()
                }
                other => other.to_string(),
            })
            .and_then(|_| veg.install(&part));
        match r {
            Ok(()) => tracing::info!(blocks = veg.status().blocks, "Vegetationspaket bereit"),
            Err(e) => {
                let cancelled = veg.cancel.load(Ordering::SeqCst);
                tracing::warn!(error = %e, "Vegetationspaket nicht geladen");
                veg.set(|s| {
                    s.phase = if cancelled { "cancelled" } else { "failed" }.into();
                    s.message = Some(if cancelled {
                        "Abgebrochen – erneut laden setzt fort.".into()
                    } else {
                        e
                    });
                });
            }
        }
        veg.running.store(false, Ordering::SeqCst);
    });
    Ok(state.veg.status())
}

#[tauri::command]
pub fn veg_cancel(state: State<'_, AppState>) {
    state.veg.cancel.store(true, Ordering::SeqCst);
}

/// Take a pack file built with the pipeline (file dialog); it is copied into the data folder.
#[tauri::command]
pub async fn veg_import(app: AppHandle, state: State<'_, AppState>) -> Res<VegStatus> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Vegetationspaket wählen")
        .add_filter("Vegetationspaket (MBTiles)", &["mbtiles"])
        .pick_file(move |p| {
            let _ = tx.send(p);
        });
    let Some(src) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(state.veg.status());
    };
    let src = src.into_path().map_err(|e| e.to_string())?;
    let veg = state.veg.clone();
    if veg.running.swap(true, Ordering::SeqCst) {
        return Err("Das Vegetationspaket wird gerade geladen.".into());
    }
    let r = tauri::async_runtime::spawn_blocking({
        let veg = veg.clone();
        move || {
            let part = veg.path.with_extension("mbtiles.part");
            std::fs::copy(&src, &part).map_err(|e| e.to_string())?;
            veg.install(&part)
        }
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    veg.running.store(false, Ordering::SeqCst);
    r?;
    Ok(veg.status())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_or_broken_file_is_missing() {
        let dir = tempfile::tempdir().unwrap();
        let v = VegState::open(dir.path());
        assert_eq!(v.status().phase, "missing");
        assert!(v.pack().is_none());
        std::fs::write(dir.path().join(VEG_FILE), b"not sqlite").unwrap();
        let v = VegState::open(dir.path());
        assert_eq!(v.status().phase, "missing");
    }

    #[test]
    fn installs_a_built_pack() {
        let dir = tempfile::tempdir().unwrap();
        let v = VegState::open(dir.path());
        let part = dir.path().join("in.part");
        let c = rusqlite::Connection::open(&part).unwrap();
        c.execute_batch(
            "CREATE TABLE metadata (name TEXT, value TEXT);
             CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             CREATE TABLE photos (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             INSERT INTO metadata VALUES ('json', '{\"zoom\":13,\"blocks\":[\"1/2\"],\"format\":\"wr-veg\"}');",
        )
        .unwrap();
        drop(c);
        v.install(&part).unwrap();
        let s = v.status();
        assert_eq!((s.phase.as_str(), s.blocks), ("ready", 1));
        assert!(dir.path().join(VEG_FILE).exists());
        assert!(!part.exists());
        // a wrong file does not replace the pack
        std::fs::write(&part, b"x").unwrap();
        assert!(v.install(&part).is_err());
        assert_eq!(v.status().phase, "ready");
    }
}
