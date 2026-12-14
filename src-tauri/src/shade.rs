//! Baked relief shading (DECISIONS Nr. 115): `shade.mbtiles` in the app data folder, built by
//! `pipeline/shade_tiles.py` from swissALTI3D (2 m). The web view asks for the tiles through the tile
//! scheme (`wrtile://…/shade%2F14%2Fx%2Fy.webp`); they come from the file only, never from the
//! network. Without the file the map keeps computing the shading at run time as before.
//! `WR_SHADE_FILE` points at another file (development).

use crate::state::AppState;
use crate::tilefile::{parse_path as parse, TileFile, TileFileStatus};
use std::path::Path;
use tauri::State;

pub const SHADE_FILE: &str = "shade.mbtiles";
pub const SHADE_PREFIX: &str = "shade/";

pub fn open(dir: &Path) -> TileFile {
    TileFile::open(dir, SHADE_FILE, "WR_SHADE_FILE", "webp")
}

/// `shade/<z>/<x>/<y>.webp` → (z, x, y)
pub fn parse_path(path: &str) -> Option<(u8, i64, i64)> {
    parse(path, SHADE_PREFIX, ".webp")
}

/// Answer for a `shade/…` request; `None` if the request is not one.
pub fn serve(state: &AppState, path: &str) -> Option<(u16, &'static str, Vec<u8>)> {
    if !path.starts_with(SHADE_PREFIX) {
        return None;
    }
    let Some((z, x, y)) = parse_path(path) else {
        return Some((400, "text/plain", b"Pfad".to_vec()));
    };
    Some(match state.shade.get(z, x, y) {
        Some(b) => (200, "image/webp", b),
        None => (404, "text/plain", Vec::new()),
    })
}

#[tauri::command]
pub fn shade_status(state: State<'_, AppState>) -> TileFileStatus {
    state.shade.status()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn parses_paths() {
        assert_eq!(
            parse_path("shade/14/8556/5788.webp"),
            Some((14, 8556, 5788))
        );
        assert_eq!(parse_path("shade/14/8556.webp"), None);
        assert_eq!(parse_path("shade/14/1/2/3.webp"), None);
        assert_eq!(parse_path("veg/14/1/2.webp"), None);
    }

    #[test]
    fn missing_or_broken_file_is_not_ready() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!open(dir.path()).status().ready);
        std::fs::write(dir.path().join(SHADE_FILE), b"not sqlite").unwrap();
        assert!(!open(dir.path()).status().ready);
    }

    #[test]
    fn serves_a_tile_in_xyz_numbering() {
        let dir = tempfile::tempdir().unwrap();
        let c = Connection::open(dir.path().join(SHADE_FILE)).unwrap();
        c.execute_batch(
            "CREATE TABLE metadata (name TEXT, value TEXT);
             CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             INSERT INTO metadata VALUES ('format','webp'),('minzoom','5'),('maxzoom','15'),('tile_size','512');
             INSERT INTO tiles VALUES (3, 2, 1, x'0102');",
        )
        .unwrap();
        drop(c);
        let s = open(dir.path());
        assert_eq!(s.status().max_zoom, 15);
        assert_eq!(s.status().tile_size, 512);
        // XYZ row 6 = TMS row 1 at z3
        assert_eq!(s.get(3, 2, 6), Some(vec![1, 2]));
        assert_eq!(s.get(3, 2, 5), None);
        assert_eq!(s.get(3, 9, 6), None);
    }

    #[test]
    fn a_vector_file_is_not_a_shade_file() {
        let dir = tempfile::tempdir().unwrap();
        let c = Connection::open(dir.path().join(SHADE_FILE)).unwrap();
        c.execute_batch(
            "CREATE TABLE metadata (name TEXT, value TEXT);
             CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             INSERT INTO metadata VALUES ('format','pbf'),('minzoom','0'),('maxzoom','14');",
        )
        .unwrap();
        drop(c);
        assert!(!open(dir.path()).status().ready);
    }
}
