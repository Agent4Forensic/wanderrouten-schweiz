//! Network module of the desktop app – the only way out to the internet.
//!
//! - **Cache-first**: an answer stored on this device and still valid is used without asking the server
//!   (`cache.db` for JSON answers, `tiles.mbtiles` for map tiles).
//! - Expired → **conditional request** (`If-None-Match` / `If-Modified-Since`); 304 costs almost nothing.
//! - **Per-server throttle** (governor), at most a few tile downloads per server at a time, identical
//!   requests running at the same time share one download.
//! - Errors → the stored answer is used (`stale`); repeated errors → exponential pause per server.
//! - Real User-Agent, host allow-list, offline switch, per-day request counters (`net_log`).

mod config;
mod download;
mod error;
mod net;
pub mod pack;
mod tiles;

pub use config::{HostRule, NetConfig, Throttle, RELEASE_DOWNLOADS, USER_AGENT_URL};
pub use download::Progress;
pub use error::NetError;
pub use net::{Cached, Net};
pub use tiles::{content_type, tile_key, TileAnswer};

/// Install the TLS crypto provider (ring) once per process. Safe to call several times.
/// ring builds with a plain C compiler on all three systems (no CMake/NASM in CI); rustls marks it
/// deprecated only because it lacks post-quantum key exchange.
#[allow(deprecated)]
pub fn init_tls() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}
