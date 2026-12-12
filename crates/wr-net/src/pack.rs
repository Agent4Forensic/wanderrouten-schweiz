//! Offline pack Switzerland: map tiles of the whole country (up to a chosen zoom level), finer
//! levels only along the routes, loaded ahead in the background (TODO „Vorladen in Rust mit
//! Fortschritt“, Rust plan phase 4).
//!
//! - **Plan**: per layer (relief/terrain, base map, relief shading) and zoom level the tiles that
//!   touch the Swiss border polygon (swissBOUNDARIES3D, simplified), plus, above `z_all`, only the
//!   tiles around the routes (cells sent by the frontend).
//! - **Estimate first**: tiles per level × mean stored size, measured in this tile store (else the
//!   nearest measured level, else a reference measurement) – always marked as estimate.
//! - **Polite**: one tile after the other at a fixed rate (default 4 tiles/s over all servers, two at
//!   a time) on top of the per-server throttle of [`Net`]; pauses while the map moves; stops after
//!   repeated errors; tiles already stored and still valid are skipped without a request, so
//!   „Fortsetzen“ simply runs the same plan again.

use crate::error::NetError;
use crate::net::Net;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use wr_store::tiles::ZoomStat;
use wr_store::time::now_ms;

/// One tiled source of the pack.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackLayer {
    pub id: String,
    pub label: String,
    /// URL template `…/{z}/{x}/{y}.ext` (as in src/map/tilecache.ts)
    pub template: String,
    pub z_min: u8,
    /// finest level the server has (all three: 14, see their tiles.json / DECISIONS Nr. 67)
    pub z_max: u8,
}

/// Layers of the desktop app (same URLs as `DEM_URL`, `BASE_VT_URL`, `RELIEF_VT_URL`).
pub fn default_layers() -> Vec<PackLayer> {
    let vt = |name: &str| {
        format!("https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.{name}.vt/v1.0.0/{{z}}/{{x}}/{{y}}.pbf")
    };
    vec![
        PackLayer {
            id: "dem".into(),
            label: "Höhen für 3D (AWS Terrain Tiles)".into(),
            template: "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
                .into(),
            z_min: 5,
            z_max: 14,
        },
        PackLayer {
            id: "base".into(),
            label: "Karte (swisstopo Basiskarte, Vektor)".into(),
            template: vt("base"),
            z_min: 5,
            z_max: 14,
        },
        PackLayer {
            id: "relief".into(),
            label: "Reliefschattierung (swisstopo, Vektor)".into(),
            template: vt("relief"),
            z_min: 5,
            z_max: 14,
        },
    ]
}

/// Mean stored tile size in bytes per layer and zoom 5…14, measured once in the desktop tile store
/// on 2026-12-12 (8'570 tiles, mostly Berner Oberland and Wallis for z ≥ 13). Used only where this
/// store has too few tiles of a level itself.
fn reference_size(layer: &str, z: u8) -> Option<i64> {
    const DEM: [i64; 10] = [
        76_023, 68_161, 74_904, 84_296, 143_394, 140_585, 133_662, 123_783, 112_820, 101_182,
    ];
    const BASE: [i64; 10] = [
        65_589, 109_332, 53_119, 58_642, 36_219, 59_498, 46_803, 54_897, 55_041, 43_440,
    ];
    const RELIEF: [i64; 10] = [
        292_780, 154_108, 90_857, 46_515, 49_076, 196_134, 111_650, 94_560, 47_111, 36_442,
    ];
    let t = match layer {
        "dem" => &DEM,
        "base" => &BASE,
        "relief" => &RELIEF,
        _ => return None,
    };
    t.get((z as usize).checked_sub(5)?).copied()
}

/// at least this many stored tiles of a level before their mean counts as measured
const MIN_SAMPLE: i64 = 20;

/// Area of the pack: a polygon ring (lon, lat).
#[derive(Debug, Clone)]
pub struct PackArea {
    ring: Vec<[f64; 2]>,
    bbox: [f64; 4],
}

#[derive(Deserialize)]
struct OutlineFile {
    ring: Vec<[f64; 2]>,
}

fn lon_to_x(lon: f64, n: f64) -> f64 {
    (lon + 180.0) / 360.0 * n
}

fn lat_to_y(lat: f64, n: f64) -> f64 {
    let r = lat.to_radians();
    (1.0 - (r.tan() + 1.0 / r.cos()).ln() / std::f64::consts::PI) / 2.0 * n
}

fn x_to_lon(x: f64, n: f64) -> f64 {
    x / n * 360.0 - 180.0
}

fn y_to_lat(y: f64, n: f64) -> f64 {
    (std::f64::consts::PI * (1.0 - 2.0 * y / n))
        .sinh()
        .atan()
        .to_degrees()
}

impl PackArea {
    pub fn from_ring(ring: Vec<[f64; 2]>) -> Self {
        let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
        for p in &ring {
            b = [
                b[0].min(p[0]),
                b[1].min(p[1]),
                b[2].max(p[0]),
                b[3].max(p[1]),
            ];
        }
        Self { ring, bbox: b }
    }

    /// Switzerland: swissBOUNDARIES3D national border (src/map/ch-outline.json), simplified to
    /// ≈ 300–450 m (crates/wr-net/src/ch_outline.json, 821 points).
    pub fn switzerland() -> Self {
        let f: OutlineFile = serde_json::from_str(include_str!("ch_outline.json"))
            .expect("ch_outline.json is valid (checked by a test)");
        Self::from_ring(f.ring)
    }

    fn contains(&self, lon: f64, lat: f64) -> bool {
        let mut inside = false;
        let r = &self.ring;
        let mut j = r.len().wrapping_sub(1);
        for i in 0..r.len() {
            let (a, b) = (r[i], r[j]);
            if (a[1] > lat) != (b[1] > lat)
                && lon < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]
            {
                inside = !inside;
            }
            j = i;
        }
        inside
    }

    /// Does tile z/x/y touch the area? A corner or the centre of the tile lies inside, or a
    /// point of the border lies in the tile (enough for a border simplified to < one z14 tile).
    pub fn touches(&self, z: u8, x: i64, y: i64) -> bool {
        let n = 2f64.powi(z as i32);
        let (w, e) = (x_to_lon(x as f64, n), x_to_lon(x as f64 + 1.0, n));
        let (nn, s) = (y_to_lat(y as f64, n), y_to_lat(y as f64 + 1.0, n));
        if e < self.bbox[0] || w > self.bbox[2] || nn < self.bbox[1] || s > self.bbox[3] {
            return false;
        }
        let pts = [
            (w, nn),
            (e, nn),
            (w, s),
            (e, s),
            ((w + e) / 2.0, (nn + s) / 2.0),
        ];
        pts.iter().any(|&(lo, la)| self.contains(lo, la))
            || self
                .ring
                .iter()
                .any(|p| p[0] >= w && p[0] <= e && p[1] >= s && p[1] <= nn)
    }

    /// All tiles of level `z` touching the area.
    pub fn tiles(&self, z: u8) -> Vec<(i64, i64)> {
        let n = 2f64.powi(z as i32);
        let max = n as i64 - 1;
        let x0 = (lon_to_x(self.bbox[0], n).floor() as i64).clamp(0, max);
        let x1 = (lon_to_x(self.bbox[2], n).floor() as i64).clamp(0, max);
        let y0 = (lat_to_y(self.bbox[3], n).floor() as i64).clamp(0, max);
        let y1 = (lat_to_y(self.bbox[1], n).floor() as i64).clamp(0, max);
        let mut out = Vec::new();
        for x in x0..=x1 {
            for y in y0..=y1 {
                if self.touches(z, x, y) {
                    out.push((x, y));
                }
            }
        }
        out
    }
}

/// What to load (from the settings dialog).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackOptions {
    /// the whole country up to this level
    pub z_all: u8,
    /// along the routes up to this level (≥ `z_all`)
    pub z_routes: u8,
    /// tiles of level `route_cell_z` the routes pass through (with a margin, from the frontend)
    #[serde(default)]
    pub route_cells: Vec<[i64; 2]>,
    #[serde(default = "default_cell_z")]
    pub route_cell_z: u8,
    /// lower the finest level of single layers (e.g. relief shading only to 11 in the base pack)
    #[serde(default)]
    pub layer_z_max: BTreeMap<String, u8>,
}

fn default_cell_z() -> u8 {
    14
}

/// at most this many route cells (all routes of the catalogue need far fewer)
pub const MAX_ROUTE_CELLS: usize = 200_000;

impl PackOptions {
    fn check(&self) -> Result<(), String> {
        if !(5..=14).contains(&self.z_all) || !(self.z_all..=14).contains(&self.z_routes) {
            return Err("Zoomstufen ausserhalb 5–14".into());
        }
        if self.route_cells.len() > MAX_ROUTE_CELLS || !(8..=14).contains(&self.route_cell_z) {
            return Err("Zu viele Routen-Zellen".into());
        }
        Ok(())
    }

    /// Route cells converted to level `z` (parents above, children below the cell level).
    fn route_tiles(&self, z: u8) -> Vec<(i64, i64)> {
        let cz = self.route_cell_z;
        let mut set = HashSet::new();
        for c in &self.route_cells {
            let (x, y) = (c[0], c[1]);
            if x < 0 || y < 0 {
                continue;
            }
            if z <= cz {
                set.insert((x >> (cz - z), y >> (cz - z)));
            } else {
                let f = 1i64 << (z - cz);
                for dx in 0..f {
                    for dy in 0..f {
                        set.insert((x * f + dx, y * f + dy));
                    }
                }
            }
        }
        let mut v: Vec<_> = set.into_iter().collect();
        v.sort_unstable();
        v
    }
}

/// Tiles of one layer and level in the plan.
#[derive(Debug, Clone)]
pub struct PlanLevel {
    pub layer: usize,
    pub z: u8,
    pub tiles: Vec<(i64, i64)>,
    /// whole country (true) or only along the routes
    pub all: bool,
}

/// Every layer and level of `opts` with its tiles (no database access).
pub fn plan(layers: &[PackLayer], area: &PackArea, opts: &PackOptions) -> Vec<PlanLevel> {
    let mut out = Vec::new();
    let mut area_cache: HashMap<u8, Vec<(i64, i64)>> = HashMap::new();
    for (i, l) in layers.iter().enumerate() {
        let top = opts
            .layer_z_max
            .get(&l.id)
            .copied()
            .unwrap_or(l.z_max)
            .min(l.z_max);
        for z in l.z_min..=top.min(opts.z_routes) {
            let all = z <= opts.z_all;
            let tiles = if all {
                area_cache.entry(z).or_insert_with(|| area.tiles(z)).clone()
            } else {
                opts.route_tiles(z)
            };
            if !tiles.is_empty() {
                out.push(PlanLevel {
                    layer: i,
                    z,
                    tiles,
                    all,
                });
            }
        }
    }
    out
}

/// One row of the estimate.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EstimateRow {
    pub layer: String,
    pub label: String,
    pub z: u8,
    pub all: bool,
    pub tiles: i64,
    /// already stored and still valid (no request needed)
    pub local: i64,
    pub avg_bytes: i64,
    /// "gemessen" (this store), "Zoom n" (nearest measured level), "Referenz" (2026-12-12)
    pub avg_from: String,
    /// estimated bytes still to load (missing × mean size)
    pub missing_bytes: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackEstimate {
    pub rows: Vec<EstimateRow>,
    pub tiles: i64,
    pub local: i64,
    pub missing: i64,
    /// estimate: all tiles of the plan × mean size
    pub total_bytes: i64,
    /// estimate: what still has to be loaded
    pub missing_bytes: i64,
    pub rate_per_s: f64,
    /// estimate: duration at `rate_per_s` (seconds)
    pub eta_s: i64,
}

/// Mean stored size for layer `l` at `z`: measured here, nearest measured level, or reference.
fn mean_size(l: &PackLayer, z: u8, stats: &[ZoomStat]) -> (i64, String) {
    let mine: Vec<&ZoomStat> = stats
        .iter()
        .filter(|s| s.source == l.template && s.tiles >= MIN_SAMPLE)
        .collect();
    if let Some(s) = mine.iter().find(|s| s.z == z as i64) {
        return (s.bytes / s.tiles, "gemessen".into());
    }
    if let Some(s) = mine.iter().min_by_key(|s| (s.z - z as i64).abs()) {
        if (s.z - z as i64).abs() <= 2 {
            return (s.bytes / s.tiles, format!("Zoom {}", s.z));
        }
    }
    match reference_size(&l.id, z) {
        Some(b) => (b, "Referenz".into()),
        None => (50_000, "Annahme".into()),
    }
}

/// Which tiles of a level are stored and still valid.
type LocalMap = HashMap<(i64, i64), i64>;

fn is_fresh(local: &LocalMap, t: &(i64, i64), fresh_after: i64) -> bool {
    local.get(t).is_some_and(|&at| at >= fresh_after)
}

impl Net {
    fn local_maps(
        &self,
        layers: &[PackLayer],
        levels: &[PlanLevel],
    ) -> Result<Vec<LocalMap>, NetError> {
        levels
            .iter()
            .map(|lv| {
                self.tiles
                    .fetched_at_map(&layers[lv.layer].template, lv.z as i64)
                    .map_err(NetError::from)
            })
            .collect()
    }

    /// Estimate of the pack (blocking: run off the async threads).
    pub fn pack_estimate_blocking(
        &self,
        layers: &[PackLayer],
        area: &PackArea,
        opts: &PackOptions,
        rate_per_s: f64,
    ) -> Result<PackEstimate, NetError> {
        opts.check().map_err(NetError::Http)?;
        let levels = plan(layers, area, opts);
        let stats = self.tiles.zoom_stats()?;
        let locals = self.local_maps(layers, &levels)?;
        let fresh_after = now_ms() - self.cfg.tile_valid.as_millis() as i64;
        let mut rows = Vec::new();
        for (lv, local) in levels.iter().zip(&locals) {
            let l = &layers[lv.layer];
            let n = lv.tiles.len() as i64;
            let here = lv
                .tiles
                .iter()
                .filter(|t| is_fresh(local, t, fresh_after))
                .count() as i64;
            let (avg, from) = mean_size(l, lv.z, &stats);
            rows.push(EstimateRow {
                layer: l.id.clone(),
                label: l.label.clone(),
                z: lv.z,
                all: lv.all,
                tiles: n,
                local: here,
                avg_bytes: avg,
                avg_from: from,
                missing_bytes: (n - here) * avg,
            });
        }
        let tiles = rows.iter().map(|r| r.tiles).sum();
        let local = rows.iter().map(|r| r.local).sum();
        let missing = tiles - local;
        let rate = rate_per_s.max(0.1);
        Ok(PackEstimate {
            total_bytes: rows.iter().map(|r| r.tiles * r.avg_bytes).sum(),
            missing_bytes: rows.iter().map(|r| r.missing_bytes).sum(),
            rows,
            tiles,
            local,
            missing,
            rate_per_s: rate,
            eta_s: (missing as f64 / rate).ceil() as i64,
        })
    }
}

/// Phase of the loader.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum PackPhase {
    #[default]
    Idle,
    /// counting what is already here
    Planning,
    Running,
    /// waiting while the map moves
    Paused,
    Done,
    Cancelled,
    /// stopped by errors or offline mode; can be continued
    Stopped,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct PackStatus {
    pub phase: PackPhase,
    /// "base" (automatic overview pack) or "user" (chosen in the settings)
    pub kind: String,
    pub options: Option<PackOptions>,
    pub total: u64,
    /// tiles that were already here (no request)
    pub local: u64,
    pub downloaded: u64,
    pub failed: u64,
    /// bytes received in this run
    pub bytes: u64,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    /// level currently loaded
    pub zoom: Option<u8>,
    pub message: Option<String>,
    pub rate_per_s: f64,
}

/// How the loader runs.
#[derive(Debug, Clone, Copy)]
pub struct PackRun {
    /// tiles per second over all servers
    pub rate_per_s: f64,
    /// tiles at a time
    pub parallel: usize,
    /// stop after this many failures in a row
    pub max_fails_in_row: u64,
}

impl Default for PackRun {
    fn default() -> Self {
        Self {
            rate_per_s: 4.0,
            parallel: 2,
            max_fails_in_row: 20,
        }
    }
}

/// Everything one run needs.
#[derive(Debug, Clone)]
pub struct PackJob {
    pub layers: Vec<PackLayer>,
    pub area: PackArea,
    pub opts: PackOptions,
    /// "base" or "user", see [`PackStatus::kind`]
    pub kind: String,
    pub run: PackRun,
}

/// The background loader (one at a time).
#[derive(Default)]
pub struct Pack {
    status: Mutex<PackStatus>,
    cancel: AtomicBool,
    busy: AtomicBool,
    running: AtomicBool,
    run_id: AtomicU64,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl Pack {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn status(&self) -> PackStatus {
        lock(&self.status).clone()
    }

    /// Show an interrupted pack from an earlier start (can be continued).
    pub fn set_interrupted(&self, kind: &str, opts: PackOptions) {
        if self.is_running() {
            return;
        }
        *lock(&self.status) = PackStatus {
            phase: PackPhase::Stopped,
            kind: kind.into(),
            options: Some(opts),
            message: Some("Beim letzten Start nicht fertig geworden – fortsetzen möglich.".into()),
            ..Default::default()
        };
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }

    /// The map moves or loads its own tiles: wait (they come first).
    pub fn set_busy(&self, busy: bool) {
        self.busy.store(busy, Ordering::SeqCst);
    }

    fn update(&self, f: impl FnOnce(&mut PackStatus)) {
        f(&mut lock(&self.status));
    }

    /// Start loading `opts` in the background. `on_end` gets the final status (to remember
    /// whether the pack is complete). Fails if a pack is already running.
    /// Must be called inside a tokio runtime.
    pub fn start(
        self: &Arc<Self>,
        net: Arc<Net>,
        job: PackJob,
        on_end: impl FnOnce(&PackStatus) + Send + 'static,
    ) -> Result<(), NetError> {
        let PackJob {
            layers,
            area,
            opts,
            kind,
            run,
        } = job;
        opts.check().map_err(NetError::Http)?;
        if self.running.swap(true, Ordering::SeqCst) {
            return Err(NetError::Http("Es läuft bereits ein Vorladen".into()));
        }
        self.cancel.store(false, Ordering::SeqCst);
        let id = self.run_id.fetch_add(1, Ordering::SeqCst) + 1;
        *lock(&self.status) = PackStatus {
            phase: PackPhase::Planning,
            kind,
            options: Some(opts.clone()),
            started_at: now_ms(),
            rate_per_s: run.rate_per_s,
            ..Default::default()
        };
        let me = self.clone();
        tokio::spawn(async move {
            let end = me.run(net, layers, area, opts, run).await;
            me.update(|s| {
                s.finished_at = Some(now_ms());
                s.zoom = None;
                match end {
                    Ok(true) => {
                        s.phase = PackPhase::Cancelled;
                        s.message =
                            Some("Abgebrochen – fortsetzen lädt nur, was noch fehlt.".into());
                    }
                    Ok(false) if s.failed == 0 => {
                        s.phase = PackPhase::Done;
                        s.message = None;
                    }
                    Ok(false) => {
                        s.phase = PackPhase::Stopped;
                        s.message = Some(format!(
                            "{} Kacheln nicht geladen (Server-Fehler) – später fortsetzen.",
                            s.failed
                        ));
                    }
                    Err(e) => {
                        s.phase = PackPhase::Stopped;
                        s.message = Some(e.to_string());
                    }
                }
            });
            let st = me.status();
            tracing::info!(?st.phase, st.downloaded, st.local, st.failed, st.bytes, id, "Vorladen beendet");
            me.running.store(false, Ordering::SeqCst);
            on_end(&st);
        });
        Ok(())
    }

    /// The loader itself. Ok(true) = cancelled.
    async fn run(
        self: &Arc<Self>,
        net: Arc<Net>,
        layers: Vec<PackLayer>,
        area: PackArea,
        opts: PackOptions,
        run: PackRun,
    ) -> Result<bool, NetError> {
        let fresh_after = now_ms() - net.cfg.tile_valid.as_millis() as i64;
        let (levels, locals) = {
            let n = net.clone();
            let l = layers.clone();
            tokio::task::spawn_blocking(move || {
                let levels = plan(&l, &area, &opts);
                let locals = n.local_maps(&l, &levels)?;
                Ok::<_, NetError>((levels, locals))
            })
            .await
            .map_err(|e| NetError::Store(e.to_string()))??
        };
        let total: u64 = levels.iter().map(|l| l.tiles.len() as u64).sum();
        let mut todo: Vec<(u8, String)> = Vec::new();
        let mut local = 0u64;
        for (lv, m) in levels.iter().zip(&locals) {
            let tpl = &layers[lv.layer].template;
            for t in &lv.tiles {
                if is_fresh(m, t, fresh_after) {
                    local += 1;
                } else {
                    todo.push((
                        lv.z,
                        tpl.replace("{z}", &lv.z.to_string())
                            .replace("{x}", &t.0.to_string())
                            .replace("{y}", &t.1.to_string()),
                    ));
                }
            }
        }
        // coarse levels first: the overview is usable early
        todo.sort_by_key(|(z, _)| *z);
        self.update(|s| {
            s.total = total;
            s.local = local;
            s.phase = PackPhase::Running;
        });
        if todo.is_empty() {
            return Ok(false);
        }
        if net.is_offline() {
            return Err(NetError::Offline);
        }
        let gap = Duration::from_secs_f64(1.0 / run.rate_per_s.max(0.1));
        let mut tick = tokio::time::interval(gap);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let slots = Arc::new(tokio::sync::Semaphore::new(run.parallel.max(1)));
        let fails_in_row = Arc::new(AtomicU64::new(0));
        let fatal: Arc<Mutex<Option<NetError>>> = Arc::default();
        for (z, url) in todo {
            loop {
                if self.cancel.load(Ordering::SeqCst) {
                    let _ = slots.acquire_many(run.parallel.max(1) as u32).await;
                    return Ok(true);
                }
                let fatal_now = lock(&fatal).clone();
                if let Some(e) = fatal_now {
                    let _ = slots.acquire_many(run.parallel.max(1) as u32).await;
                    return Err(e);
                }
                if !self.busy.load(Ordering::SeqCst) {
                    break;
                }
                self.update(|s| s.phase = PackPhase::Paused);
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            self.update(|s| {
                s.phase = PackPhase::Running;
                s.zoom = Some(z);
            });
            tick.tick().await;
            let permit = slots
                .clone()
                .acquire_owned()
                .await
                .map_err(|e| NetError::Http(e.to_string()))?;
            let (me, net, fails, fatal) = (
                self.clone(),
                net.clone(),
                fails_in_row.clone(),
                fatal.clone(),
            );
            let max_fails = run.max_fails_in_row;
            tokio::spawn(async move {
                let r = net.tile(&url).await;
                match r {
                    Ok(t) if !t.stale => {
                        fails.store(0, Ordering::SeqCst);
                        me.update(|s| {
                            s.downloaded += 1;
                            s.bytes += t.data.len() as u64;
                        });
                    }
                    Ok(_)
                    | Err(NetError::Status {
                        status: 404 | 410, ..
                    }) => {
                        // the server has no such tile (outside its coverage): not an error to retry
                        me.update(|s| s.failed += 1);
                    }
                    Err(e) => {
                        me.update(|s| s.failed += 1);
                        let n = fails.fetch_add(1, Ordering::SeqCst) + 1;
                        if matches!(e, NetError::Offline | NetError::NotAllowed(_))
                            || n >= max_fails
                        {
                            let msg = match e {
                                NetError::Offline => NetError::Offline,
                                other if n >= max_fails => NetError::Http(format!(
                                    "{n} Fehler in Folge, angehalten ({other}) – später fortsetzen"
                                )),
                                other => other,
                            };
                            lock(&fatal).get_or_insert(msg);
                        }
                    }
                }
                drop(permit);
            });
        }
        let _ = slots.acquire_many(run.parallel.max(1) as u32).await;
        let fatal_now = lock(&fatal).clone();
        if let Some(e) = fatal_now {
            return Err(e);
        }
        Ok(self.cancel.load(Ordering::SeqCst))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switzerland_outline() {
        let a = PackArea::switzerland();
        assert!(a.ring.len() > 500);
        // Bern, Zermatt, Chiasso inside; Milano, Strasbourg, Konstanz-Altstadt outside
        assert!(a.contains(7.44, 46.95));
        assert!(a.contains(7.75, 46.02));
        assert!(a.contains(9.03, 45.84));
        assert!(!a.contains(9.19, 45.46));
        assert!(!a.contains(7.75, 48.58));
        // Bern z12 (2142/1441) touches, a tile in the Black Forest does not
        assert!(a.touches(12, 2142, 1441));
        assert!(!a.touches(12, 2150, 1420));
        // low levels: CH lies in very few tiles
        assert!(a.tiles(5).len() <= 2);
        let z12 = a.tiles(12).len();
        // fewer than the bounding box (1'890 tiles at z12 with CH_BBOX), but most of it
        assert!(z12 > 900 && z12 < 1890, "{z12}");
    }

    #[test]
    fn plan_levels_and_route_cells() {
        let a = PackArea::switzerland();
        let opts = PackOptions {
            z_all: 8,
            z_routes: 14,
            route_cells: vec![[4284, 2882], [4284, 2883]],
            route_cell_z: 13,
            layer_z_max: BTreeMap::from([("relief".to_string(), 11u8)]),
        };
        let p = plan(&default_layers(), &a, &opts);
        let dem: Vec<_> = p.iter().filter(|l| l.layer == 0).collect();
        assert_eq!(dem.first().unwrap().z, 5);
        assert_eq!(dem.last().unwrap().z, 14);
        let z14 = dem.iter().find(|l| l.z == 14).unwrap();
        assert!(!z14.all);
        assert_eq!(z14.tiles.len(), 8);
        let z12 = dem.iter().find(|l| l.z == 12).unwrap();
        assert_eq!(z12.tiles, vec![(2142, 1441)]);
        // relief capped at 11
        assert_eq!(
            p.iter().filter(|l| l.layer == 2).map(|l| l.z).max(),
            Some(11)
        );
        assert!(PackOptions {
            z_all: 15,
            ..opts.clone()
        }
        .check()
        .is_err());
        assert!(PackOptions {
            z_routes: 7,
            ..opts
        }
        .check()
        .is_err());
    }

    #[test]
    fn mean_size_sources() {
        let l = &default_layers()[0];
        let st = |z: i64, tiles: i64, bytes: i64| ZoomStat {
            source: l.template.clone(),
            z,
            tiles,
            bytes,
            oldest: 0,
            newest: 0,
        };
        let stats = vec![st(12, 100, 10_000_000), st(13, 5, 1)];
        assert_eq!(mean_size(l, 12, &stats), (100_000, "gemessen".into()));
        // z13 has too few tiles: nearest measured level
        assert_eq!(mean_size(l, 13, &stats), (100_000, "Zoom 12".into()));
        assert_eq!(mean_size(l, 6, &stats), (68_161, "Referenz".into()));
    }

    /// Tile counts of the real plan (printed with --nocapture, used for the size table).
    #[test]
    fn switzerland_counts() {
        let a = PackArea::switzerland();
        let mut total = 0;
        for z in 5..=14u8 {
            let n = a.tiles(z).len();
            total += n;
            println!("z{z}: {n} Kacheln (kumuliert {total})");
        }
        assert!(a.tiles(14).len() > 10_000);
    }
}
