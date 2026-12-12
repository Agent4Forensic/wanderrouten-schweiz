/// The app is a pure web frontend: no custom commands, no plugins, no network access from Rust.
/// Map tiles are loaded by the webview directly from swisstopo / AWS (see CSP in tauri.conf.json).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Wanderrouten Schweiz");
}
