//! Local databases of the desktop app (SQLite, WAL):
//!
//! - [`cache::CacheStore`] – `cache.db`: answers of external services (`api_cache`) and `net_log`
//! - [`tiles::TileStore`] – `tiles.mbtiles`: map tiles, size-capped
//! - [`user::UserStore`] – `user.db`: lists, hikes, own routes ([`ownroutes`]), settings; daily backups
//!
//! Every database has one writer thread (all writes are queued, no lock conflicts) and a small pool of
//! read connections, see [`db::Db`].

pub mod cache;
pub mod db;
pub mod ownroutes;
pub mod tiles;
pub mod time;
pub mod user;
pub mod veg;

pub use db::{Db, Result, StoreError};
