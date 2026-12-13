//! Desktop app: the web frontend (TypeScript, MapLibre) plus a Rust core for everything that touches
//! data, storage and network (docs/PLAN-desktop-rust.md, DECISIONS Nr. 69):
//!
//! - `cache.db` / `tiles.mbtiles` / `user.db` in the app data folder (crate `wr-store`)
//! - all outgoing requests cache-first and throttled per server (crate `wr-net`)
//! - map tiles via the `wrtile://` scheme, JSON answers and user data via commands

mod commands;
mod pack;
mod state;
mod tiles;
mod veg;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_env("WR_LOG")
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init()
        .ok();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(tiles::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                responder.respond(tiles::handle(&app, request).await);
            });
        })
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let state = state::AppState::open(&dir, &app.package_info().version.to_string())?;
            let net = state.net.clone();
            app.manage(state);
            // housekeeping in the background: old answers, tile cap
            tauri::async_runtime::spawn(async move {
                if let Err(e) = net.prune(state::API_MAX_AGE).await {
                    tracing::warn!(error = %e, "Alte Antworten nicht entfernt");
                }
                if let Err(e) = net.enforce_tile_cap().await {
                    tracing::warn!(error = %e, "Kachel-Obergrenze nicht geprüft");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::api_cached_json,
            commands::net_status,
            commands::net_set_offline,
            commands::tiles_stats,
            commands::tiles_missing,
            commands::tiles_clear,
            commands::tiles_set_cap,
            commands::storage_info,
            commands::cache_clear,
            commands::user_boot,
            commands::user_get,
            commands::user_set,
            commands::settings_set,
            commands::user_export,
            commands::user_import,
            commands::own_routes_boot,
            commands::own_routes_set,
            commands::save_text_file,
            commands::open_external,
            commands::frontend_log,
            pack::pack_estimate,
            pack::pack_start,
            pack::pack_base,
            pack::pack_cancel,
            pack::pack_status,
            pack::pack_map_busy,
            pack::data_status,
            veg::veg_status,
            veg::veg_download,
            veg::veg_cancel,
            veg::veg_import,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Wanderrouten Schweiz");
}
