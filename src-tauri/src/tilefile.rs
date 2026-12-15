//! One read-only MBTiles file of prepared tiles in the app data folder (baked relief shading
//! `shade.mbtiles`, own vector data `overlay.mbtiles`; DECISIONS Nr. 115, docs/fluessig-C.md).
//! Opened once, read through the tile scheme, never from the network. A missing or broken file is
//! "not ready": the web view then keeps what it had before (run-time hillshade, GeoJSON).

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TileFileStatus {
    pub ready: bool,
    pub min_zoom: u8,
    pub max_zoom: u8,
    /// pixel size of raster tiles (0 for vector tiles)
    pub tile_size: u32,
}

pub struct TileFile {
    conn: Mutex<Option<Connection>>,
    status: TileFileStatus,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

fn meta(c: &Connection, name: &str) -> Option<String> {
    c.query_row("SELECT value FROM metadata WHERE name = ?1", [name], |r| {
        r.get(0)
    })
    .optional()
    .ok()
    .flatten()
}

impl TileFile {
    /// Open `file` in `dir` (or the file named by the environment variable `env`, for development).
    /// `format` is what `metadata.format` must say ("webp", "pbf"); raster files need `tile_size`.
    pub fn open(dir: &Path, file: &str, env: &str, format: &str) -> Self {
        let path: PathBuf = std::env::var_os(env)
            .map(PathBuf::from)
            .unwrap_or_else(|| dir.join(file));
        let none = Self {
            conn: Mutex::new(None),
            status: TileFileStatus::default(),
        };
        if !path.exists() {
            return none;
        }
        let Ok(c) = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) else {
            return none;
        };
        let num = |k: &str| meta(&c, k).and_then(|v| v.parse::<u32>().ok());
        let ok = meta(&c, "format").as_deref() == Some(format)
            && c.prepare("SELECT 1 FROM tiles LIMIT 1").is_ok(); // table exists, no full scan
        let raster = format != "pbf";
        let size = if raster { num("tile_size") } else { Some(0) };
        let (Some(min), Some(max), Some(size), true) = (num("minzoom"), num("maxzoom"), size, ok)
        else {
            tracing::warn!(?path, "Kachelsatz nicht lesbar");
            return none;
        };
        tracing::info!(?path, ready = true, min, max, "Kachelsatz geöffnet");
        Self {
            status: TileFileStatus {
                ready: true,
                min_zoom: min as u8,
                max_zoom: max as u8,
                tile_size: size,
            },
            conn: Mutex::new(Some(c)),
        }
    }

    pub fn status(&self) -> TileFileStatus {
        self.status.clone()
    }

    /// Tile z/x/y (XYZ numbering, as the web view asks), `None` if the file has none.
    pub fn get(&self, z: u8, x: i64, y: i64) -> Option<Vec<u8>> {
        if x < 0 || y < 0 || z > 30 || x >= 1 << z || y >= 1 << z {
            return None;
        }
        let g = lock(&self.conn);
        let c = g.as_ref()?;
        let mut st = c
            .prepare_cached(
                "SELECT tile_data FROM tiles WHERE zoom_level=?1 AND tile_column=?2 AND tile_row=?3",
            )
            .ok()?;
        st.query_row(rusqlite::params![z, x, (1i64 << z) - 1 - y], |r| r.get(0))
            .optional()
            .ok()
            .flatten()
    }
}

/// `<prefix><z>/<x>/<y>.<ext>` → (z, x, y)
pub fn parse_path(path: &str, prefix: &str, ext: &str) -> Option<(u8, i64, i64)> {
    let rest = path.strip_prefix(prefix)?.strip_suffix(ext)?;
    let mut it = rest.split('/');
    let z = it.next()?.parse().ok()?;
    let x = it.next()?.parse().ok()?;
    let y = it.next()?.parse().ok()?;
    it.next().is_none().then_some((z, x, y))
}
