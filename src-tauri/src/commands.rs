//! Commands for the frontend (src/platform/). Errors are German texts for the UI.

use crate::state::{AppState, META_OFFLINE, META_TILE_CAP};
use serde::Serialize;
use std::collections::BTreeMap;
use std::time::Duration;
use tauri::State;
use wr_net::Cached;
use wr_store::cache::NetLogRow;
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
