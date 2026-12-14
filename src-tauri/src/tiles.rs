//! `wrtile://` scheme: the web view asks for a tile by its original URL, Rust answers from
//! `tiles.mbtiles` or downloads it once (wr-net, cache-first, throttled).
//!
//! URL form (what `convertFileSrc(url, "wrtile")` of @tauri-apps/api builds):
//! - macOS, Linux: `wrtile://localhost/<encodeURIComponent(original URL)>`
//! - Windows (and Android): `http://wrtile.localhost/<encodeURIComponent(original URL)>`

use crate::state::AppState;
use percent_encoding::percent_decode_str;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

pub const SCHEME: &str = "wrtile";

fn reply(status: StatusCode, ct: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ct)
        // the page (tauri://localhost or http://tauri.localhost) reads the bytes with fetch()
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store")
        .body(body)
        .unwrap_or_default()
}

/// Tile servers send vector tiles and JSON gzip-compressed; the store keeps them like that
/// (MBTiles convention, half the size). The web view gets no `Content-Encoding` from a custom
/// scheme it would honour, so unpack here.
pub fn unpack(data: &[u8]) -> std::borrow::Cow<'_, [u8]> {
    use std::io::Read;
    if data.len() > 2 && data[0] == 0x1f && data[1] == 0x8b {
        let mut out = Vec::with_capacity(data.len() * 3);
        if flate2::read::MultiGzDecoder::new(data)
            .read_to_end(&mut out)
            .is_ok()
        {
            return std::borrow::Cow::Owned(out);
        }
    }
    std::borrow::Cow::Borrowed(data)
}

/// Original tile URL from the request path.
pub fn original_url(path: &str) -> Option<String> {
    let raw = path.strip_prefix('/').unwrap_or(path);
    percent_decode_str(raw)
        .decode_utf8()
        .ok()
        .map(|s| s.into_owned())
}

pub async fn handle(app: &AppHandle, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Some(state) = app.try_state::<AppState>() else {
        return reply(
            StatusCode::SERVICE_UNAVAILABLE,
            "text/plain",
            b"nicht bereit".to_vec(),
        );
    };
    let Some(url) = original_url(req.uri().path()) else {
        return reply(
            StatusCode::BAD_REQUEST,
            "text/plain",
            b"Adresse fehlt".to_vec(),
        );
    };
    // baked relief shading: only from the local file
    if let Some((status, ct, body)) = crate::shade::serve(&state, &url) {
        return reply(
            StatusCode::from_u16(status).unwrap_or(StatusCode::NOT_FOUND),
            ct,
            body,
        );
    }
    // own static data as vector tiles: only from the local file
    if let Some((status, ct, body)) = crate::overlay::serve(&state, &url) {
        return reply(
            StatusCode::from_u16(status).unwrap_or(StatusCode::NOT_FOUND),
            ct,
            body,
        );
    }
    // vegetation blocks of the 3D trees: only from the local pack, never from the network
    if let Some((status, ct, body)) = crate::veg::serve(&state, &url) {
        return reply(
            StatusCode::from_u16(status).unwrap_or(StatusCode::NOT_FOUND),
            ct,
            body,
        );
    }
    let t0 = std::time::Instant::now();
    match state.net.tile(&url).await {
        Ok(t) => {
            tracing::debug!(%url, ms = t0.elapsed().as_millis() as u64, bytes = t.data.len(), "Kachel");
            reply(StatusCode::OK, t.content_type, unpack(&t.data).into_owned())
        }
        Err(e) => {
            let status = match &e {
                wr_net::NetError::NotAllowed(_) => StatusCode::FORBIDDEN,
                wr_net::NetError::Status {
                    status: 404 | 410, ..
                } => StatusCode::NOT_FOUND,
                _ => StatusCode::BAD_GATEWAY,
            };
            tracing::warn!(%url, error = %e, "Kachel nicht verfügbar");
            reply(
                status,
                "text/plain; charset=utf-8",
                e.to_string().into_bytes(),
            )
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn unpacks_gzip_only() {
        use std::io::Write;
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        gz.write_all(b"{\"a\":1}").unwrap();
        let packed = gz.finish().unwrap();
        assert_eq!(&*super::unpack(&packed), b"{\"a\":1}");
        assert_eq!(&*super::unpack(b"\x89PNG"), b"\x89PNG");
    }

    /// Speed of serving stored tiles (DECISIONS Nr. 105: is the debug build slower?). Copies up to
    /// 2'000 vector and height tiles from `WR_TILES` (read-only, e.g. the app's tiles.mbtiles) into a
    /// fresh store, then times `get` + `unpack` as the `wrtile` handler does. Run in both profiles:
    /// `WR_TILES=… cargo test -p wanderrouten-schweiz --lib tile_speed -- --ignored --nocapture`
    /// and the same with `--release`.
    #[test]
    #[ignore]
    fn tile_speed() {
        use wr_store::tiles::{Tile, TileKey, TileStore};
        let Ok(src) = std::env::var("WR_TILES") else {
            eprintln!("WR_TILES not set");
            return;
        };
        let from = rusqlite::Connection::open_with_flags(
            &src,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let store = TileStore::open(&dir.path().join("t.mbtiles")).unwrap();
        let mut keys = Vec::new();
        let mut q = from
            .prepare(
                "SELECT source, z, x, y, data, fetched_at FROM tiles WHERE z >= 12 AND
                 (source LIKE '%.pbf' OR source LIKE '%terrarium%') ORDER BY random() LIMIT 2000",
            )
            .unwrap();
        let rows = q
            .query_map([], |r| {
                Ok((
                    TileKey {
                        source: r.get(0)?,
                        z: r.get(1)?,
                        x: r.get(2)?,
                        y: r.get(3)?,
                    },
                    Tile {
                        data: r.get(4)?,
                        fetched_at: r.get(5)?,
                        etag: None,
                        last_modified: None,
                    },
                ))
            })
            .unwrap();
        for row in rows {
            let (k, t) = row.unwrap();
            keys.push(k.clone());
            store.put(k, t);
        }
        // write-behind: wait until all are readable
        let t_wait = std::time::Instant::now();
        while store.get(keys.last().unwrap()).unwrap().is_none() && t_wait.elapsed().as_secs() < 30
        {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let mut bytes = 0usize;
        let (mut get_ns, mut unpack_ns) = (0u128, 0u128);
        for round in 0..3 {
            for k in &keys {
                let a = std::time::Instant::now();
                let t = store.get(k).unwrap().unwrap();
                let b = std::time::Instant::now();
                let out = super::unpack(&t.data);
                let c = std::time::Instant::now();
                if round > 0 {
                    get_ns += (b - a).as_nanos();
                    unpack_ns += (c - b).as_nanos();
                    bytes += out.len();
                }
            }
        }
        let n = (keys.len() * 2) as f64;
        eprintln!(
            "tile_speed: {} tiles, get {:.3} ms, unpack {:.3} ms per tile, {:.0} KB unpacked",
            keys.len(),
            get_ns as f64 / n / 1e6,
            unpack_ns as f64 / n / 1e6,
            bytes as f64 / n / 1024.0
        );
    }

    #[test]
    fn decodes_path() {
        assert_eq!(
            super::original_url("/https%3A%2F%2Fwmts.geo.admin.ch%2F1.0.0%2Fx%2F3%2F4%2F5.jpeg")
                .as_deref(),
            Some("https://wmts.geo.admin.ch/1.0.0/x/3/4/5.jpeg")
        );
    }
}
