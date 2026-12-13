//! Map tiles cache-first from `tiles.mbtiles`; served to the web view via the `wrtile://` scheme.

use crate::error::NetError;
use crate::net::{blocking, Net};
use bytes::Bytes;
use futures::FutureExt;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use url::Url;
use wr_store::tiles::{Tile, TileKey};
use wr_store::time::now_ms;

/// tiles the server does not have are not asked for again during this time
const MISSING_FOR: Duration = Duration::from_secs(3600);
/// check the size cap after this many new tiles
const CAP_CHECK_EVERY: usize = 256;

#[derive(Debug, Clone, PartialEq)]
pub struct TileAnswer {
    pub data: Bytes,
    pub content_type: &'static str,
    /// outdated local copy, because the server was unreachable (or offline)
    pub stale: bool,
}

/// MIME type from the file extension of a tile URL.
pub fn content_type(url: &str) -> &'static str {
    let path = url.split(['?', '#']).next().unwrap_or(url);
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "pbf" | "mvt" => "application/x-protobuf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}

/// Store key of a tile URL: `…/{z}/{x}/{y}.ext` → template + z, x, y; anything else (tile index,
/// fonts, symbols) → the full URL with z = x = y = -1. The vectortiles0…9 mirrors share one key.
pub fn tile_key(url: &Url) -> TileKey {
    let mut u = url.clone();
    u.set_fragment(None);
    if let Some(h) = u.host_str() {
        if let Some(rest) = h.strip_prefix("vectortiles") {
            if rest.len() > 1 && rest.as_bytes()[0].is_ascii_digit() && rest[1..].starts_with('.') {
                let norm = format!("vectortiles{}", &rest[1..]);
                let _ = u.set_host(Some(&norm));
            }
        }
    }
    let path = u.path().to_owned();
    let segs: Vec<&str> = path.rsplitn(4, '/').collect();
    if segs.len() == 4 {
        let (yext, xs, zs, prefix) = (segs[0], segs[1], segs[2], segs[3]);
        let (ys, ext) = match yext.find('.') {
            Some(i) => (&yext[..i], &yext[i..]),
            None => (yext, ""),
        };
        if let (Ok(z), Ok(x), Ok(y)) = (zs.parse::<i64>(), xs.parse::<i64>(), ys.parse::<i64>()) {
            if (0..=24).contains(&z) {
                let mut src = format!(
                    "{}{prefix}/{{z}}/{{x}}/{{y}}{ext}",
                    u.origin().ascii_serialization()
                );
                if let Some(q) = u.query() {
                    src.push('?');
                    src.push_str(q);
                }
                return TileKey {
                    source: src,
                    z,
                    x,
                    y,
                };
            }
        }
    }
    TileKey {
        source: u.to_string(),
        z: -1,
        x: -1,
        y: -1,
    }
}

impl Net {
    /// Tile (or map resource) bytes of `url`: from `tiles.mbtiles` if valid, else one throttled
    /// download (conditional if a copy exists), stored write-behind.
    pub async fn tile(self: &Arc<Self>, url: &str) -> Result<TileAnswer, NetError> {
        let u = self.check_url(url, true)?;
        let key = tile_key(&u);
        let ct = content_type(u.path());
        let hit = {
            let (s, k) = (self.tiles.clone(), key.clone());
            blocking(move || s.get(&k)).await?
        };
        let valid = if key.z >= 0 {
            self.cfg.tile_valid
        } else {
            self.cfg.resource_valid
        };
        if let Some(t) = &hit {
            if now_ms() - t.fetched_at < valid.as_millis() as i64 {
                return Ok(TileAnswer {
                    data: Bytes::from(t.data.clone()),
                    content_type: ct,
                    stale: false,
                });
            }
        }
        let stale_or = |e: NetError| match &hit {
            Some(t) => Ok(TileAnswer {
                data: Bytes::from(t.data.clone()),
                content_type: ct,
                stale: true,
            }),
            None => Err(e),
        };
        if self.is_offline() {
            return stale_or(NetError::Offline);
        }
        let missing = {
            let mut m = self.missing.lock().unwrap_or_else(|p| p.into_inner());
            m.retain(|_, at| at.elapsed() < MISSING_FOR);
            m.contains_key(&key)
        };
        if missing {
            return stale_or(NetError::Status {
                host: u.host_str().unwrap_or_default().into(),
                status: 404,
            });
        }
        let net = self.clone();
        let (k2, prev) = (key.clone(), hit.clone());
        let res = self
            .coalesced(&self.inflight_tiles, key, move || {
                async move {
                    let r = net
                        .get(
                            &u,
                            prev.as_ref().and_then(|t| t.etag.as_deref()),
                            prev.as_ref().and_then(|t| t.last_modified.as_deref()),
                            true,
                        )
                        .await;
                    let f = match r {
                        Ok(f) => f,
                        Err(e) => {
                            if let NetError::Status {
                                status: 404 | 410, ..
                            } = e
                            {
                                net.missing
                                    .lock()
                                    .unwrap_or_else(|p| p.into_inner())
                                    .insert(k2, Instant::now());
                            }
                            return Err(e);
                        }
                    };
                    let at = now_ms();
                    if f.not_modified {
                        let t =
                            prev.ok_or_else(|| NetError::Http("304 ohne lokale Kopie".into()))?;
                        net.tiles.touch(k2, at);
                        return Ok(TileAnswer {
                            data: Bytes::from(t.data),
                            content_type: ct,
                            stale: false,
                        });
                    }
                    net.tiles.put(
                        k2,
                        Tile {
                            data: f.body.to_vec(),
                            fetched_at: at,
                            etag: f.etag,
                            last_modified: f.last_modified,
                        },
                    );
                    if net.puts_since_cap.fetch_add(1, Ordering::Relaxed) + 1 >= CAP_CHECK_EVERY {
                        net.puts_since_cap.store(0, Ordering::Relaxed);
                        let (s, cap) = (net.tiles.clone(), net.tile_cap());
                        tokio::task::spawn_blocking(move || {
                            if let Err(e) = s.enforce_cap(cap) {
                                tracing::warn!(error = %e, "Kachel-Obergrenze nicht durchgesetzt");
                            }
                        });
                    }
                    Ok(TileAnswer {
                        data: f.body,
                        content_type: ct,
                        stale: false,
                    })
                }
                .boxed()
            })
            .await;
        res.or_else(stale_or)
    }

    /// Of `urls`, those not stored (or older than the validity): what loading ahead around the view
    /// still has to download. Reads only fetch times (no tile bytes cross to the web view); URLs of
    /// unknown hosts are left out.
    pub async fn tiles_missing(&self, urls: Vec<String>) -> Result<Vec<String>, NetError> {
        let (urls, keys): (Vec<String>, Vec<TileKey>) = urls
            .into_iter()
            .filter_map(|u| {
                let k = tile_key(&self.check_url(&u, true).ok()?);
                Some((u, k))
            })
            .unzip();
        let fresh_after = now_ms() - self.cfg.tile_valid.as_millis() as i64;
        let s = self.tiles.clone();
        let fresh = blocking(move || s.fresh(&keys, fresh_after)).await?;
        Ok(urls
            .into_iter()
            .zip(fresh)
            .filter(|(_, f)| !f)
            .map(|(u, _)| u)
            .collect())
    }

    /// Run the size cap now (e.g. after changing it).
    pub async fn enforce_tile_cap(&self) -> Result<usize, NetError> {
        let (s, cap) = (self.tiles.clone(), self.tile_cap());
        blocking(move || s.enforce_cap(cap)).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys() {
        let u = Url::parse(
            "https://vectortiles3.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/12/2142/1441.pbf",
        )
        .unwrap();
        let k = tile_key(&u);
        assert_eq!(
            k.source,
            "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/{z}/{x}/{y}.pbf"
        );
        assert_eq!((k.z, k.x, k.y), (12, 2142, 1441));
        let u =
            Url::parse("https://vectortiles.geo.admin.ch/fonts/Frutiger%20Neue/0-255.pbf").unwrap();
        let k = tile_key(&u);
        assert_eq!(k.z, -1);
        assert_eq!(k.source, u.as_str());
        let u = Url::parse("http://127.0.0.1:8080/t/3/4/5.png?v=2").unwrap();
        assert_eq!(
            tile_key(&u).source,
            "http://127.0.0.1:8080/t/{z}/{x}/{y}.png?v=2"
        );
        assert_eq!(content_type("https://x/a/1/2/3.jpeg"), "image/jpeg");
        assert_eq!(
            content_type("https://x/tiles.json?x=1.png"),
            "application/json"
        );
    }
}
