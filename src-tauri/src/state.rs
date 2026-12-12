use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use wr_net::{Net, NetConfig};
use wr_store::cache::CacheStore;
use wr_store::tiles::TileStore;
use wr_store::time::{now_ms, ymd};
use wr_store::user::UserStore;

/// stored answers older than this are removed at start (as MAX_AGE_MS in src/data/apicache.ts)
pub const API_MAX_AGE: Duration = Duration::from_secs(60 * 86_400);
/// daily backups of user.db kept
pub const BACKUPS_KEPT: usize = 14;
pub const META_OFFLINE: &str = "net_offline";
pub const META_TILE_CAP: &str = "tiles_cap_bytes";

pub struct AppState {
    pub net: Arc<Net>,
    pub user: Arc<UserStore>,
    pub backup_dir: PathBuf,
    /// day of the last backup check (YYYY-MM-DD)
    pub backup_day: Mutex<String>,
}

impl AppState {
    pub fn open(dir: &Path, version: &str) -> Result<Self, Box<dyn std::error::Error>> {
        std::fs::create_dir_all(dir)?;
        tracing::info!(?dir, "App-Datenordner");
        let cache = Arc::new(CacheStore::open(&dir.join("cache.db"))?);
        let tiles = Arc::new(TileStore::open(&dir.join("tiles.mbtiles"))?);
        let user = Arc::new(UserStore::open(&dir.join("user.db"))?);
        let net = Net::new(NetConfig::production(version), cache, tiles)?;
        if user.meta(META_OFFLINE)?.as_deref() == Some("1") {
            net.set_offline(true);
        }
        if let Some(cap) = user
            .meta(META_TILE_CAP)?
            .and_then(|v| v.parse::<i64>().ok())
        {
            net.set_tile_cap(cap);
        }
        let state = Self {
            net,
            user,
            backup_dir: dir.join("backups"),
            backup_day: Mutex::new(String::new()),
        };
        state.backup_if_due();
        Ok(state)
    }

    /// Daily backup of user.db (once per day, cheap check otherwise).
    pub fn backup_if_due(&self) {
        let today = ymd(now_ms());
        {
            let mut d = self.backup_day.lock().unwrap_or_else(|p| p.into_inner());
            if *d == today {
                return;
            }
            *d = today;
        }
        if let Err(e) = self.user.backup_daily(&self.backup_dir, BACKUPS_KEPT) {
            tracing::warn!(error = %e, "Sicherung der Nutzerdaten fehlgeschlagen");
        }
    }
}
