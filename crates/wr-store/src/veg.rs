//! Vegetation pack (`veg.mbtiles`, DECISIONS Nr. 90/94): the prepared z13 blocks of the 3D trees
//! (LFI broadleaf share, canopy height and cover as PNG, SWISSIMAGE colour as JPEG), built by
//! `pipeline/vegetation.py --pack`, downloaded once into the app data folder. Read only.
//!
//! Layout (MBTiles 1.3, rows in TMS order): `tiles` = data PNGs, `photos` = JPEGs, `metadata` with
//! `json` = the block index (sources, licences, block list) and `format` = `wr-veg` in that JSON.

use crate::db::{Result, StoreError};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use std::path::Path;
use std::sync::Mutex;

/// what `pipeline/vegetation.py` writes into the index (`PACK_FORMAT`)
pub const PACK_FORMAT: &str = "wr-veg";

/// Part of a block.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VegPart {
    /// `13/x/y.png`: R broadleaf %, G height, B canopy cover
    Data,
    /// `13/x/y.jpg`: aerial-photo colour
    Photo,
}

pub struct VegPack {
    conn: Mutex<Connection>,
    /// index JSON as written by the pipeline (served to the web view as `index.json`)
    index: String,
    zoom: u8,
    blocks: usize,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl VegPack {
    /// Open a pack read-only and check that it is one (format, index, at least the tables).
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        let json: Option<String> = conn
            .query_row("SELECT value FROM metadata WHERE name = 'json'", [], |r| {
                r.get(0)
            })
            .optional()?;
        let json = json.ok_or_else(|| StoreError::Invalid("Kein Vegetationspaket".into()))?;
        let idx: serde_json::Value = serde_json::from_str(&json)?;
        if idx.get("format").and_then(|v| v.as_str()) != Some(PACK_FORMAT) {
            return Err(StoreError::Invalid("Kein Vegetationspaket (Format)".into()));
        }
        let zoom = idx
            .get("zoom")
            .and_then(|v| v.as_u64())
            .filter(|z| (1..=20).contains(z))
            .ok_or_else(|| StoreError::Invalid("Vegetationspaket ohne Zoomstufe".into()))?
            as u8;
        let blocks = idx
            .get("blocks")
            .and_then(|v| v.as_array())
            .map_or(0, |a| a.len());
        // both tables must be readable
        conn.query_row("SELECT count(*) FROM photos", [], |r| r.get::<_, i64>(0))?;
        conn.query_row("SELECT count(*) FROM tiles", [], |r| r.get::<_, i64>(0))?;
        Ok(Self {
            conn: Mutex::new(conn),
            index: json,
            zoom,
            blocks,
        })
    }

    pub fn index_json(&self) -> &str {
        &self.index
    }

    pub fn zoom(&self) -> u8 {
        self.zoom
    }

    /// number of blocks with data
    pub fn blocks(&self) -> usize {
        self.blocks
    }

    /// One part of block x/y (XYZ numbering, as the web view asks), `None` if the pack has none.
    pub fn get(&self, z: u8, x: i64, y: i64, part: VegPart) -> Result<Option<Vec<u8>>> {
        if z != self.zoom || x < 0 || y < 0 || x >= 1 << z || y >= 1 << z {
            return Ok(None);
        }
        let row = (1i64 << z) - 1 - y;
        let sql = match part {
            VegPart::Data => {
                "SELECT tile_data FROM tiles WHERE zoom_level=?1 AND tile_column=?2 AND tile_row=?3"
            }
            VegPart::Photo => {
                "SELECT tile_data FROM photos WHERE zoom_level=?1 AND tile_column=?2 AND tile_row=?3"
            }
        };
        let c = lock(&self.conn);
        let mut st = c.prepare_cached(sql)?;
        Ok(st
            .query_row(rusqlite::params![z, x, row], |r| r.get(0))
            .optional()?)
    }
}

/// Parse `veg/13/x/y.png|jpg` and `veg/index.json` (the path the web view uses through `wrtile`).
#[derive(Debug, PartialEq, Eq)]
pub enum VegPath {
    Index,
    Block {
        z: u8,
        x: i64,
        y: i64,
        part: VegPart,
    },
}

/// prefix of vegetation requests through the tile scheme
pub const VEG_PREFIX: &str = "veg/";

pub fn parse_path(p: &str) -> Option<VegPath> {
    let rest = p.strip_prefix(VEG_PREFIX)?;
    if rest == "index.json" {
        return Some(VegPath::Index);
    }
    let mut it = rest.split('/');
    let z: u8 = it.next()?.parse().ok()?;
    let x: i64 = it.next()?.parse().ok()?;
    let (y, ext) = it.next()?.split_once('.')?;
    if it.next().is_some() {
        return None;
    }
    let part = match ext {
        "png" => VegPart::Data,
        "jpg" => VegPart::Photo,
        _ => return None,
    };
    Some(VegPath::Block {
        z,
        x,
        y: y.parse().ok()?,
        part,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// a pack as pipeline/vegetation.py `write_pack` writes it
    pub fn write_test_pack(path: &Path) {
        let c = Connection::open(path).unwrap();
        c.execute_batch(
            "CREATE TABLE metadata (name TEXT PRIMARY KEY, value TEXT);
             CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
             CREATE TABLE photos (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);",
        )
        .unwrap();
        let idx = r#"{"version":2,"zoom":13,"cells":256,"blocks":["4278/2896"],"format":"wr-veg"}"#;
        c.execute("INSERT INTO metadata VALUES ('json', ?1)", [idx])
            .unwrap();
        let row = (1i64 << 13) - 1 - 2896;
        c.execute(
            "INSERT INTO tiles VALUES (13, 4278, ?1, x'89504e47')",
            [row],
        )
        .unwrap();
        c.execute("INSERT INTO photos VALUES (13, 4278, ?1, x'ffd8ff')", [row])
            .unwrap();
    }

    #[test]
    fn reads_blocks_in_xyz_order() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("veg.mbtiles");
        write_test_pack(&p);
        let v = VegPack::open(&p).unwrap();
        assert_eq!(v.zoom(), 13);
        assert_eq!(v.blocks(), 1);
        assert!(v.index_json().contains("4278/2896"));
        assert_eq!(
            v.get(13, 4278, 2896, VegPart::Data).unwrap().as_deref(),
            Some(&b"\x89PNG"[..])
        );
        assert_eq!(
            v.get(13, 4278, 2896, VegPart::Photo).unwrap().as_deref(),
            Some(&b"\xff\xd8\xff"[..])
        );
        assert_eq!(v.get(13, 4278, 2897, VegPart::Data).unwrap(), None);
        assert_eq!(v.get(12, 4278, 2896, VegPart::Data).unwrap(), None);
        assert_eq!(v.get(13, -1, 2896, VegPart::Data).unwrap(), None);
    }

    #[test]
    fn refuses_other_files() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("other.mbtiles");
        let c = Connection::open(&p).unwrap();
        c.execute_batch("CREATE TABLE metadata (name TEXT, value TEXT);")
            .unwrap();
        drop(c);
        assert!(VegPack::open(&p).is_err());
        assert!(VegPack::open(&dir.path().join("missing.mbtiles")).is_err());
    }

    #[test]
    fn paths() {
        assert_eq!(parse_path("veg/index.json"), Some(VegPath::Index));
        assert_eq!(
            parse_path("veg/13/4278/2896.png"),
            Some(VegPath::Block {
                z: 13,
                x: 4278,
                y: 2896,
                part: VegPart::Data
            })
        );
        assert_eq!(
            parse_path("veg/13/4278/2896.jpg").map(|p| matches!(
                p,
                VegPath::Block {
                    part: VegPart::Photo,
                    ..
                }
            )),
            Some(true)
        );
        assert_eq!(parse_path("veg/13/4278/2896.gif"), None);
        assert_eq!(parse_path("veg/13/4278/2896/1.png"), None);
        assert_eq!(parse_path("https://x/13/1/2.png"), None);
    }
}
