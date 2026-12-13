//! Commands for the frontend (src/platform/). Errors are German texts for the UI.

use crate::state::{AppState, META_OFFLINE, META_TILE_CAP};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use wr_net::Cached;
use wr_store::cache::NetLogRow;
use wr_store::ownroutes::OwnMigration;
use wr_store::tiles::TileStats;
use wr_store::user::{Counts, MigrationReport, UserData};

type Res<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// shortest / longest validity a caller may ask for
const MIN_TTL: Duration = Duration::from_secs(60);
const MAX_TTL: Duration = Duration::from_secs(90 * 86_400);

/// JSON of an allowed service, cache-first (src/data/apicache.ts `cachedJson` in the desktop app).
#[tauri::command]
pub async fn api_cached_json(
    state: State<'_, AppState>,
    url: String,
    ttl_ms: u64,
    key: Option<String>,
) -> Res<Cached> {
    if key.as_ref().is_some_and(|k| k.len() > 2000) || url.len() > 4000 {
        return Err("Anfrage zu lang".into());
    }
    let ttl = Duration::from_millis(ttl_ms).clamp(MIN_TTL, MAX_TTL);
    state.net.cached_json(&url, ttl, key).await.map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetStatus {
    offline: bool,
    /// requests to the outside per day and server (last 30 days)
    log: Vec<NetLogRow>,
}

#[tauri::command]
pub async fn net_status(state: State<'_, AppState>) -> Res<NetStatus> {
    Ok(NetStatus {
        offline: state.net.is_offline(),
        log: state.net.net_log(30).await.map_err(err)?,
    })
}

#[tauri::command]
pub async fn net_set_offline(state: State<'_, AppState>, offline: bool) -> Res<()> {
    state.net.set_offline(offline);
    state
        .user
        .set_meta(META_OFFLINE, if offline { "1" } else { "0" })
        .map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TilesInfo {
    #[serde(flatten)]
    stats: TileStats,
    cap_bytes: i64,
}

#[tauri::command]
pub async fn tiles_stats(state: State<'_, AppState>) -> Res<TilesInfo> {
    let s = state.net.tile_store().clone();
    let stats = tauri::async_runtime::spawn_blocking(move || s.stats())
        .await
        .map_err(err)?
        .map_err(err)?;
    Ok(TilesInfo {
        stats,
        cap_bytes: state.net.tile_cap(),
    })
}

/// Loading ahead around the view (src/map/tilecache.ts): which of these tiles still have to be
/// downloaded. Stored tiles are skipped without reading them.
#[tauri::command]
pub async fn tiles_missing(state: State<'_, AppState>, urls: Vec<String>) -> Res<Vec<String>> {
    state.net.tiles_missing(urls).await.map_err(err)
}

#[tauri::command]
pub async fn tiles_clear(state: State<'_, AppState>) -> Res<()> {
    let s = state.net.tile_store().clone();
    tauri::async_runtime::spawn_blocking(move || s.clear())
        .await
        .map_err(err)?
        .map_err(err)
}

#[tauri::command]
pub async fn tiles_set_cap(state: State<'_, AppState>, bytes: i64) -> Res<i64> {
    state.net.set_tile_cap(bytes);
    let cap = state.net.tile_cap();
    state
        .user
        .set_meta(META_TILE_CAP, &cap.to_string())
        .map_err(err)?;
    state.net.enforce_tile_cap().await.map_err(err)?;
    Ok(cap)
}

/// Size of a SQLite file including its write-ahead log (what the disk really holds).
fn db_file_bytes(path: &Path) -> i64 {
    let size = |p: &Path| std::fs::metadata(p).map_or(0, |m| m.len() as i64);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
    size(path) + size(&path.with_extension(format!("{ext}-wal")))
}

/// Number and total size of the files directly in `dir` (0 when it does not exist).
fn dir_files(dir: &Path) -> (i64, i64) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return (0, 0);
    };
    rd.flatten()
        .filter_map(|e| e.metadata().ok())
        .filter(|m| m.is_file())
        .fold((0, 0), |(n, b), m| (n + 1, b + m.len() as i64))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    data_dir: String,
    tiles: TilesInfo,
    /// size of tiles.mbtiles on disk
    tiles_file_bytes: i64,
    api_entries: i64,
    api_bytes: i64,
    cache_file_bytes: i64,
    user_file_bytes: i64,
    backups: i64,
    backups_bytes: i64,
}

/// What the app keeps on this computer (Einstellungen > Speicher).
#[tauri::command]
pub async fn storage_info(state: State<'_, AppState>) -> Res<StorageInfo> {
    let tiles = tiles_stats(state.clone()).await?;
    let cache = state.net.cache().clone();
    let api = tauri::async_runtime::spawn_blocking(move || cache.api_stats())
        .await
        .map_err(err)?
        .map_err(err)?;
    let (backups, backups_bytes) = dir_files(&state.backup_dir);
    Ok(StorageInfo {
        data_dir: state
            .backup_dir
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        tiles,
        tiles_file_bytes: db_file_bytes(state.net.tile_store().db().path()),
        api_entries: api.entries,
        api_bytes: api.bytes,
        cache_file_bytes: db_file_bytes(state.net.cache().db().path()),
        user_file_bytes: db_file_bytes(state.user.db().path()),
        backups,
        backups_bytes,
    })
}

/// Remove the stored answers of the outside services (cache.db). Personal data stays untouched.
#[tauri::command]
pub async fn cache_clear(state: State<'_, AppState>) -> Res<usize> {
    let c = state.net.cache().clone();
    tauri::async_runtime::spawn_blocking(move || c.clear_api())
        .await
        .map_err(err)?
        .map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boot {
    user: UserData,
    settings: BTreeMap<String, String>,
    migration: MigrationReport,
}

/// Start of the frontend: one-time move of the localStorage data (export JSON, `legacy`), then the
/// stored user data and settings.
#[tauri::command]
pub async fn user_boot(state: State<'_, AppState>, legacy: String) -> Res<Boot> {
    let u = state.user.clone();
    let (migration, user, settings) = tauri::async_runtime::spawn_blocking(move || {
        let m = u.migrate_from_local_storage(&legacy)?;
        Ok::<_, wr_store::StoreError>((m, u.get_all()?, u.settings()?))
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    state.backup_if_due();
    Ok(Boot {
        user,
        settings,
        migration,
    })
}

#[tauri::command]
pub async fn user_get(state: State<'_, AppState>) -> Res<UserData> {
    state.user.get_all().map_err(err)
}

/// Replace all personal data (write-behind from the store).
#[tauri::command]
pub async fn user_set(state: State<'_, AppState>, user: UserData) -> Res<Counts> {
    let u = state.user.clone();
    let n = tauri::async_runtime::spawn_blocking(move || u.set_all(user))
        .await
        .map_err(err)?
        .map_err(err)?;
    state.backup_if_due();
    Ok(n)
}

#[tauri::command]
pub async fn settings_set(
    state: State<'_, AppState>,
    settings: BTreeMap<String, String>,
) -> Res<()> {
    let u = state.user.clone();
    tauri::async_runtime::spawn_blocking(move || u.set_settings(settings))
        .await
        .map_err(err)?
        .map_err(err)
}

/// Export file (same JSON as the web app).
#[tauri::command]
pub async fn user_export(state: State<'_, AppState>) -> Res<String> {
    state.user.export_json().map_err(err)
}

/// Replace all personal data by an export file.
#[tauri::command]
pub async fn user_import(state: State<'_, AppState>, json: String) -> Res<Counts> {
    let u = state.user.clone();
    tauri::async_runtime::spawn_blocking(move || u.import_json(&json))
        .await
        .map_err(err)?
        .map_err(err)
}

/* ---------- own routes ("Meine Routen") ---------- */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnBoot {
    routes: Vec<Value>,
    migration: OwnMigration,
}

/// Start: one-time move of the localStorage list (`legacy`), then the stored own routes.
#[tauri::command]
pub async fn own_routes_boot(state: State<'_, AppState>, legacy: Vec<Value>) -> Res<OwnBoot> {
    let u = state.user.clone();
    let (migration, routes) = tauri::async_runtime::spawn_blocking(move || {
        let m = u.migrate_own_routes(legacy)?;
        Ok::<_, wr_store::StoreError>((m, u.own_routes()?))
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    Ok(OwnBoot { routes, migration })
}

/// Replace all own routes (write-behind from src/state/ownroutes.ts).
#[tauri::command]
pub async fn own_routes_set(state: State<'_, AppState>, routes: Vec<Value>) -> Res<usize> {
    let u = state.user.clone();
    let n = tauri::async_runtime::spawn_blocking(move || u.set_own_routes(routes))
        .await
        .map_err(err)?
        .map_err(err)?;
    state.backup_if_due();
    Ok(n)
}

/* ---------- files and links (WebViews ignore `download` and `target=_blank`) ---------- */

const MAX_SAVE_BYTES: usize = 50_000_000;

/// file extensions the app writes (GPX tracks, data export, calendar entries of the day plan)
fn save_filter(name: &str) -> Option<(&'static str, &'static str)> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    match ext.as_str() {
        "gpx" => Some(("GPX-Track", "gpx")),
        "json" => Some(("JSON", "json")),
        "ics" => Some(("Kalendereintrag", "ics")),
        _ => None,
    }
}

/// Ask where to save (system dialog) and write `text` there. `None` = cancelled.
#[tauri::command]
pub async fn save_text_file(app: AppHandle, name: String, text: String) -> Res<Option<String>> {
    let (label, ext) = save_filter(&name).ok_or("Dateityp nicht erlaubt")?;
    if text.len() > MAX_SAVE_BYTES {
        return Err("Datei zu gross".into());
    }
    let file_name: String = name
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | '\0'))
        .take(120)
        .collect();
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Speichern unter")
        .set_file_name(&file_name)
        .add_filter(label, &[ext]);
    if let Ok(dir) = app.path().download_dir() {
        dialog = dialog.set_directory(dir);
    }
    dialog.save_file(move |p| {
        let _ = tx.send(p);
    });
    let Some(path) = rx.await.map_err(err)? else {
        return Ok(None);
    };
    let path = path.into_path().map_err(err)?;
    tauri::async_runtime::spawn_blocking({
        let path = path.clone();
        move || std::fs::write(&path, text.as_bytes())
    })
    .await
    .map_err(err)?
    .map_err(|e| format!("Speichern fehlgeschlagen: {e}"))?;
    tracing::info!(?path, "Datei gespeichert");
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Only web links leave the app, nothing else (no files, no other schemes).
pub fn external_url(url: &str) -> Option<String> {
    if url.len() > 8000 {
        return None;
    }
    let u = url::Url::parse(url).ok()?;
    let ok = matches!(u.scheme(), "https" | "http")
        && u.host_str().is_some_and(|h| !h.is_empty())
        && u.username().is_empty()
        && u.password().is_none();
    ok.then(|| u.to_string())
}

/// Open a web link in the system browser.
#[tauri::command]
pub async fn open_external(app: AppHandle, url: String) -> Res<()> {
    let url = external_url(&url).ok_or("Nur Web-Links (http/https) werden geöffnet")?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Link konnte nicht geöffnet werden: {e}"))
}

/// Warnings and errors of the frontend into the app log (WR_LOG), so problems in the WebView are
/// visible without developer tools.
#[tauri::command]
pub fn frontend_log(level: String, message: String) {
    let msg: String = message.chars().take(2000).collect();
    if level == "error" {
        tracing::error!(target: "frontend", "{msg}");
    } else {
        tracing::warn!(target: "frontend", "{msg}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_links_leave_the_app() {
        assert!(
            external_url("https://www.google.com/maps/dir/?api=1&destination=46.5,7.9").is_some()
        );
        assert!(external_url("http://example.ch/hütte").is_some());
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "tauri://localhost/index.html",
            "https://user:pw@example.ch/",
            "mailto:a@b.ch",
            "not a url",
        ] {
            assert!(external_url(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn file_sizes_count_wal_and_missing_dirs() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.db"), [0u8; 10]).unwrap();
        std::fs::write(d.path().join("a.db-wal"), [0u8; 5]).unwrap();
        assert_eq!(db_file_bytes(&d.path().join("a.db")), 15);
        assert_eq!(db_file_bytes(&d.path().join("none.db")), 0);
        assert_eq!(dir_files(d.path()), (2, 15));
        assert_eq!(dir_files(&d.path().join("nope")), (0, 0));
    }

    #[test]
    fn only_gpx_json_and_ics_are_saved() {
        assert_eq!(save_filter("route.gpx"), Some(("GPX-Track", "gpx")));
        assert_eq!(save_filter("meine-daten.JSON"), Some(("JSON", "json")));
        assert_eq!(
            save_filter("tag-2026-12-14.ICS"),
            Some(("Kalendereintrag", "ics"))
        );
        assert!(save_filter("x.sh").is_none());
        assert!(save_filter("x.ics.sh").is_none());
        assert!(save_filter("gpx").is_none());
    }
}
