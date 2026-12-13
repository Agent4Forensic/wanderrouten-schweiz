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

    #[test]
    fn decodes_path() {
        assert_eq!(
            super::original_url("/https%3A%2F%2Fwmts.geo.admin.ch%2F1.0.0%2Fx%2F3%2F4%2F5.jpeg")
                .as_deref(),
            Some("https://wmts.geo.admin.ch/1.0.0/x/3/4/5.jpeg")
        );
    }
}
