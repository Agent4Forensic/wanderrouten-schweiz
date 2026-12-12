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
    match state.net.tile(&url).await {
        Ok(t) => reply(StatusCode::OK, t.content_type, t.data.to_vec()),
        Err(e) => {
            let status = match &e {
                wr_net::NetError::NotAllowed(_) => StatusCode::FORBIDDEN,
                wr_net::NetError::Status {
                    status: 404 | 410, ..
                } => StatusCode::NOT_FOUND,
                _ => StatusCode::BAD_GATEWAY,
            };
            tracing::debug!(%url, error = %e, "Kachel nicht verfügbar");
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
    fn decodes_path() {
        assert_eq!(
            super::original_url("/https%3A%2F%2Fwmts.geo.admin.ch%2F1.0.0%2Fx%2F3%2F4%2F5.jpeg")
                .as_deref(),
            Some("https://wmts.geo.admin.ch/1.0.0/x/3/4/5.jpeg")
        );
    }
}
