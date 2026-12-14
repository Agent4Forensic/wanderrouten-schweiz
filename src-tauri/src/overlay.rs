//! Own static data as pre-built vector tiles (docs/fluessig-C.md): `overlay.mbtiles` in the app data
//! folder, built by `pipeline/overlay_tiles.py`. Served through the tile scheme
//! (`overlay/<z>/<x>/<y>.pbf`), from the file only. The tile bytes in the file are gzip; they are
//! unpacked here, so the web view gets plain protobuf. Without the file the map keeps its GeoJSON
//! sources. `WR_OVERLAY_FILE` points at another file (development).

use crate::state::AppState;
use crate::tilefile::{parse_path as parse, TileFile, TileFileStatus};
use std::path::Path;
use tauri::State;

pub const OVERLAY_FILE: &str = "overlay.mbtiles";
pub const OVERLAY_PREFIX: &str = "overlay/";

pub fn open(dir: &Path) -> TileFile {
    TileFile::open(dir, OVERLAY_FILE, "WR_OVERLAY_FILE", "pbf")
}

/// `overlay/<z>/<x>/<y>.pbf` → (z, x, y)
pub fn parse_path(path: &str) -> Option<(u8, i64, i64)> {
    parse(path, OVERLAY_PREFIX, ".pbf")
}

/// Answer for an `overlay/…` request; `None` if the request is not one. An empty tile is a 404 (the
/// web view makes an empty tile of it).
pub fn serve(state: &AppState, path: &str) -> Option<(u16, &'static str, Vec<u8>)> {
    if !path.starts_with(OVERLAY_PREFIX) {
        return None;
    }
    let Some((z, x, y)) = parse_path(path) else {
        return Some((400, "text/plain", b"Pfad".to_vec()));
    };
    Some(match state.overlay.get(z, x, y) {
        Some(b) => (
            200,
            "application/x-protobuf",
            crate::tiles::unpack(&b).into_owned(),
        ),
        None => (404, "text/plain", Vec::new()),
    })
}

#[tauri::command]
pub fn overlay_status(state: State<'_, AppState>) -> TileFileStatus {
    state.overlay.status()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn parses_paths() {
        assert_eq!(parse_path("overlay/9/267/180.pbf"), Some((9, 267, 180)));
        assert_eq!(parse_path("overlay/9/267/180.webp"), None);
        assert_eq!(parse_path("shade/9/267/180.pbf"), None);
    }

    #[test]
    fn reads_a_vector_file_and_not_a_raster_one() {
        let dir = tempfile::tempdir().unwrap();
        let c = Connection::open(dir.path().join(OVERLAY_FILE)).unwrap();
        c.execute_batch(
            "CREATE TABLE metadata (name TEXT, value TEXT);
             CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             INSERT INTO metadata VALUES ('format','pbf'),('minzoom','0'),('maxzoom','14');
             INSERT INTO tiles VALUES (3, 2, 1, x'0A0B');",
        )
        .unwrap();
        drop(c);
        let o = open(dir.path());
        let st = o.status();
        assert!(st.ready);
        assert_eq!((st.min_zoom, st.max_zoom, st.tile_size), (0, 14, 0));
        assert_eq!(o.get(3, 2, 6), Some(vec![10, 11]));
        assert_eq!(o.get(3, 2, 0), None);
    }
}
