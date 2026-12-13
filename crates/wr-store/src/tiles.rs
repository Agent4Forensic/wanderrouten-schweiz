//! `tiles.mbtiles`: map tiles and the other map resources (tile index, fonts, symbols) of the known
//! hosts. One row per tile: `(source, z, x, y)`, where `source` is the URL template
//! (`https://…/{z}/{x}/{y}.pbf`). Resources without z/x/y are stored with `z = x = y = -1` and the
//! full URL as `source`. Replaceable; size-capped (oldest tiles outside Switzerland go first).

use crate::db::{Db, OpenOptions, Result};
use rusqlite::{params, OptionalExtension};
use rusqlite_migration::{Migrations, M};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![M::up(
        "CREATE TABLE tiles(
            source        TEXT NOT NULL,
            z             INTEGER NOT NULL,
            x             INTEGER NOT NULL,
            y             INTEGER NOT NULL,
            data          BLOB NOT NULL,
            fetched_at    INTEGER NOT NULL,  -- ms since 1970 (UTC)
            etag          TEXT,
            last_modified TEXT,
            in_ch         INTEGER NOT NULL DEFAULT 0,  -- tile touches Switzerland: evicted last
            PRIMARY KEY(source, z, x, y)
        );
        CREATE INDEX tiles_evict ON tiles(in_ch, fetched_at);",
    )])
}

/// Switzerland with a small margin [W, S, E, N] (same as `CH_BBOX` in src/map/tilecache.ts).
pub const CH_BBOX: [f64; 4] = [5.9, 45.78, 10.55, 47.85];

/// Does the web-mercator tile z/x/y touch [`CH_BBOX`]? Non-tiles (z < 0) count as inside.
pub fn tile_in_ch(z: i64, x: i64, y: i64) -> bool {
    if z < 0 {
        return true;
    }
    let n = 2f64.powi(z as i32);
    let lon = |x: f64| x / n * 360.0 - 180.0;
    let lat = |y: f64| {
        (std::f64::consts::PI * (1.0 - 2.0 * y / n))
            .sinh()
            .atan()
            .to_degrees()
    };
    let (w, e) = (lon(x as f64), lon(x as f64 + 1.0));
    let (nn, s) = (lat(y as f64), lat(y as f64 + 1.0));
    e >= CH_BBOX[0] && w <= CH_BBOX[2] && nn >= CH_BBOX[1] && s <= CH_BBOX[3]
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TileKey {
    pub source: String,
    pub z: i64,
    pub x: i64,
    pub y: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Tile {
    pub data: Vec<u8>,
    pub fetched_at: i64,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TileStats {
    pub tiles: i64,
    /// space used in the file (bytes)
    pub bytes: i64,
}

/// Tiles of one source and zoom level: number, stored size, oldest and newest fetch time.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ZoomStat {
    pub source: String,
    pub z: i64,
    pub tiles: i64,
    /// stored bytes (as kept in the file, vector tiles gzip-compressed)
    pub bytes: i64,
    pub oldest: i64,
    pub newest: i64,
}

/// Age of the tiles of one source (Einstellungen > Datenstand).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceAge {
    pub source: String,
    pub tiles: i64,
    pub bytes: i64,
    pub oldest: i64,
    pub newest: i64,
    /// tiles fetched before `older_than` (they are checked again with the server when shown online)
    pub outdated: i64,
}

pub struct TileStore {
    db: Db,
}

/// space used by data pages (freed pages are reused, so this is what counts against the cap)
fn used_bytes(c: &rusqlite::Connection) -> Result<i64> {
    let pc: i64 = c.query_row("PRAGMA page_count", [], |r| r.get(0))?;
    let fl: i64 = c.query_row("PRAGMA freelist_count", [], |r| r.get(0))?;
    let ps: i64 = c.query_row("PRAGMA page_size", [], |r| r.get(0))?;
    Ok((pc - fl) * ps)
}

impl TileStore {
    pub fn open(path: &Path) -> Result<Self> {
        let m = migrations();
        let db = Db::open(
            path,
            OpenOptions {
                migrations: &m,
                readers: 4,
                // freed pages can be returned to the file system after eviction
                on_create: "PRAGMA auto_vacuum = INCREMENTAL;",
            },
        )?;
        Ok(Self { db })
    }

    pub fn db(&self) -> &Db {
        &self.db
    }

    pub fn get(&self, k: &TileKey) -> Result<Option<Tile>> {
        self.db.read(|c| {
            Ok(c.query_row(
                "SELECT data, fetched_at, etag, last_modified FROM tiles
                 WHERE source = ?1 AND z = ?2 AND x = ?3 AND y = ?4",
                params![k.source, k.z, k.x, k.y],
                |r| {
                    Ok(Tile {
                        data: r.get(0)?,
                        fetched_at: r.get(1)?,
                        etag: r.get(2)?,
                        last_modified: r.get(3)?,
                    })
                },
            )
            .optional()?)
        })
    }

    /// Store a tile (write-behind).
    pub fn put(&self, k: TileKey, t: Tile) {
        self.db.write_detached(move |c| {
            c.execute(
                "INSERT OR REPLACE INTO tiles
                 (source, z, x, y, data, fetched_at, etag, last_modified, in_ch)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    k.source,
                    k.z,
                    k.x,
                    k.y,
                    t.data,
                    t.fetched_at,
                    t.etag,
                    t.last_modified,
                    tile_in_ch(k.z, k.x, k.y)
                ],
            )?;
            Ok(())
        });
    }

    /// Tile confirmed unchanged by the server (304): new fetch time (write-behind).
    pub fn touch(&self, k: TileKey, at: i64) {
        self.db.write_detached(move |c| {
            c.execute(
                "UPDATE tiles SET fetched_at = ?5 WHERE source = ?1 AND z = ?2 AND x = ?3 AND y = ?4",
                params![k.source, k.z, k.x, k.y, at],
            )?;
            Ok(())
        });
    }

    /// Number, size and age of the stored tiles per source and zoom level (z = -1: tile index,
    /// fonts, symbols). Reads only the record headers, not the tile data.
    pub fn zoom_stats(&self) -> Result<Vec<ZoomStat>> {
        self.db.read(|c| {
            let mut st = c.prepare(
                "SELECT source, z, count(*), coalesce(sum(length(data)), 0), min(fetched_at),
                        max(fetched_at)
                 FROM tiles GROUP BY source, z ORDER BY source, z",
            )?;
            let rows = st.query_map([], |r| {
                Ok(ZoomStat {
                    source: r.get(0)?,
                    z: r.get(1)?,
                    tiles: r.get(2)?,
                    bytes: r.get(3)?,
                    oldest: r.get(4)?,
                    newest: r.get(5)?,
                })
            })?;
            Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
        })
    }

    /// Age per source: tiles fetched before `tile_older_than` (z ≥ 0) or `resource_older_than`
    /// (z = -1) count as outdated.
    pub fn source_ages(
        &self,
        tile_older_than: i64,
        resource_older_than: i64,
    ) -> Result<Vec<SourceAge>> {
        self.db.read(|c| {
            let mut st = c.prepare(
                "SELECT CASE WHEN z < 0 THEN 'resources' ELSE source END AS s, count(*),
                        coalesce(sum(length(data)), 0), min(fetched_at), max(fetched_at),
                        sum(CASE WHEN (z >= 0 AND fetched_at < ?1) OR (z < 0 AND fetched_at < ?2)
                                 THEN 1 ELSE 0 END)
                 FROM tiles GROUP BY s ORDER BY s",
            )?;
            let rows = st.query_map(params![tile_older_than, resource_older_than], |r| {
                Ok(SourceAge {
                    source: r.get(0)?,
                    tiles: r.get(1)?,
                    bytes: r.get(2)?,
                    oldest: r.get(3)?,
                    newest: r.get(4)?,
                    outdated: r.get(5)?,
                })
            })?;
            Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
        })
    }

    /// Fetch time of every stored tile of `source` at zoom `z`, by (x, y). For the offline pack:
    /// which tiles are already here (one query instead of one per tile).
    pub fn fetched_at_map(&self, source: &str, z: i64) -> Result<HashMap<(i64, i64), i64>> {
        self.db.read(|c| {
            let mut st =
                c.prepare("SELECT x, y, fetched_at FROM tiles WHERE source = ?1 AND z = ?2")?;
            let rows = st.query_map(params![source, z], |r| {
                Ok(((r.get(0)?, r.get(1)?), r.get(2)?))
            })?;
            Ok(rows.collect::<std::result::Result<HashMap<_, _>, _>>()?)
        })
    }

    /// Which of `keys` are stored and fetched at or after `fresh_after` (ms): one answer per key,
    /// same order. Reads only the fetch time, not the tile bytes (loading ahead around the view).
    pub fn fresh(&self, keys: &[TileKey], fresh_after: i64) -> Result<Vec<bool>> {
        self.db.read(|c| {
            let mut st = c.prepare_cached(
                "SELECT fetched_at FROM tiles WHERE source = ?1 AND z = ?2 AND x = ?3 AND y = ?4",
            )?;
            keys.iter()
                .map(|k| {
                    let at: Option<i64> = st
                        .query_row(params![k.source, k.z, k.x, k.y], |r| r.get(0))
                        .optional()?;
                    Ok(at.is_some_and(|at| at >= fresh_after))
                })
                .collect()
        })
    }

    pub fn stats(&self) -> Result<TileStats> {
        self.db.read(|c| {
            Ok(TileStats {
                tiles: c.query_row("SELECT count(*) FROM tiles", [], |r| r.get(0))?,
                bytes: used_bytes(c)?,
            })
        })
    }

    /// Keep the store below `cap_bytes`: remove the oldest tiles, those outside Switzerland first,
    /// until 90 % of the cap is reached. Returns the number of removed tiles.
    pub fn enforce_cap(&self, cap_bytes: i64) -> Result<usize> {
        self.db.write(move |c| {
            if used_bytes(c)? <= cap_bytes {
                return Ok(0);
            }
            let target = cap_bytes / 10 * 9;
            let total: i64 = c.query_row("SELECT count(*) FROM tiles", [], |r| r.get(0))?;
            // small steps (5 % of the tiles, 10…500 per step) so not much more than needed goes
            let step = (total / 20).clamp(10, 500);
            let mut removed = 0;
            while used_bytes(c)? > target {
                let n = c.execute(
                    "DELETE FROM tiles WHERE rowid IN
                     (SELECT rowid FROM tiles ORDER BY in_ch ASC, fetched_at ASC LIMIT ?1)",
                    [step],
                )?;
                if n == 0 {
                    break;
                }
                removed += n;
            }
            c.execute_batch("PRAGMA incremental_vacuum;")?;
            tracing::info!(removed, "Kachel-Speicher verkleinert");
            Ok(removed)
        })
    }

    /// Remove all tiles.
    pub fn clear(&self) -> Result<()> {
        self.db.write(|c| {
            c.execute("DELETE FROM tiles", [])?;
            c.execute_batch("PRAGMA incremental_vacuum;")?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(z: i64, x: i64, y: i64) -> TileKey {
        TileKey {
            source: "s/{z}/{x}/{y}.png".into(),
            z,
            x,
            y,
        }
    }

    #[test]
    fn switzerland_test() {
        // Bern at z12: x 2142, y 1441
        assert!(tile_in_ch(12, 2142, 1441));
        // somewhere in the Atlantic
        assert!(!tile_in_ch(12, 1500, 1441));
        assert!(tile_in_ch(-1, -1, -1));
    }

    #[test]
    fn put_get_cap() {
        let dir = tempfile::tempdir().unwrap();
        let s = TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap();
        let blob = vec![7u8; 20_000];
        // 20 tiles outside CH (older), 20 inside (newer)
        for i in 0..20 {
            s.put(
                key(12, 1500 + i, 1441),
                Tile {
                    data: blob.clone(),
                    fetched_at: i,
                    etag: None,
                    last_modified: None,
                },
            );
        }
        for i in 0..20 {
            s.put(
                key(12, 2142, 1430 + i),
                Tile {
                    data: blob.clone(),
                    fetched_at: 100 + i,
                    etag: None,
                    last_modified: None,
                },
            );
        }
        s.db().flush().unwrap();
        let st = s.stats().unwrap();
        assert_eq!(st.tiles, 40);
        assert!(st.bytes > 800_000);
        let got = s.get(&key(12, 2142, 1430)).unwrap().unwrap();
        assert_eq!(got.data.len(), 20_000);
        // cap at about half: everything outside CH goes, CH tiles stay
        let removed = s.enforce_cap(st.bytes / 2).unwrap();
        assert!(removed >= 20, "removed {removed}");
        assert!(s.get(&key(12, 1500, 1441)).unwrap().is_none());
        assert!(s.get(&key(12, 2142, 1449)).unwrap().is_some());
        s.clear().unwrap();
        assert_eq!(s.stats().unwrap().tiles, 0);
    }

    #[test]
    fn stats_per_zoom_and_age() {
        let dir = tempfile::tempdir().unwrap();
        let s = TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap();
        let t = |at: i64, n: usize| Tile {
            data: vec![1u8; n],
            fetched_at: at,
            etag: None,
            last_modified: None,
        };
        s.put(key(12, 2142, 1441), t(100, 10));
        s.put(key(12, 2143, 1441), t(300, 30));
        s.put(key(13, 4284, 2882), t(200, 5));
        s.put(
            TileKey {
                source: "https://x/fonts/a.pbf".into(),
                z: -1,
                x: -1,
                y: -1,
            },
            t(50, 7),
        );
        s.db().flush().unwrap();
        let z = s.zoom_stats().unwrap();
        let z12 = z.iter().find(|r| r.z == 12).unwrap();
        assert_eq!(
            (z12.tiles, z12.bytes, z12.oldest, z12.newest),
            (2, 40, 100, 300)
        );
        // stored and fresh / stored but old / not stored
        assert_eq!(
            s.fresh(
                &[key(12, 2143, 1441), key(12, 2142, 1441), key(14, 1, 1)],
                200
            )
            .unwrap(),
            vec![true, false, false]
        );
        let m = s.fetched_at_map("s/{z}/{x}/{y}.png", 12).unwrap();
        assert_eq!(m.len(), 2);
        assert_eq!(m[&(2143, 1441)], 300);
        assert!(s
            .fetched_at_map("s/{z}/{x}/{y}.png", 14)
            .unwrap()
            .is_empty());
        let a = s.source_ages(250, 60).unwrap();
        let tiles = a.iter().find(|r| r.source.starts_with("s/")).unwrap();
        assert_eq!((tiles.tiles, tiles.outdated), (3, 2));
        let res = a.iter().find(|r| r.source == "resources").unwrap();
        assert_eq!((res.tiles, res.outdated), (1, 1));
    }
}
