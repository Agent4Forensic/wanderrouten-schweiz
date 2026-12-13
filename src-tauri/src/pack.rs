//! Commands of the offline pack (Einstellungen > Offline-Karte) and of „Datenstand“.
//! The loader itself lives in `wr_net::pack`.

use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::State;
use wr_net::pack::{
    default_layers, PackArea, PackEstimate, PackJob, PackOptions, PackPhase, PackRun, PackStatus,
};
use wr_store::cache::HostAge;
use wr_store::tiles::SourceAge;
use wr_store::time::now_ms;

type Res<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// options of the last pack chosen in the settings (JSON), and when it was complete (ms)
pub const META_PACK_USER: &str = "pack_user_options";
pub const META_PACK_USER_DONE: &str = "pack_user_done_at";
/// the automatic overview pack: when it was last complete (ms)
pub const META_PACK_BASE_DONE: &str = "pack_base_done_at";

/// The overview of the whole country (DECISIONS Nr. 67, 91, 96): map and relief shading up to 12,
/// heights up to 13. The map takes its tiles two levels finer than the map zoom (Nr. 96): up to map
/// zoom 11 everything it draws is on this computer (shading to 11.5). Heights come from AWS (no
/// swisstopo limit); swisstopo vector tiles stay at 12 for the whole country (Nr. 83: finer only
/// around the view, along routes or on request).
pub fn base_options() -> PackOptions {
    PackOptions {
        z_all: 13,
        z_routes: 13,
        route_cells: Vec::new(),
        route_cell_z: 13,
        layer_z_max: BTreeMap::from([("base".to_string(), 12u8), ("relief".to_string(), 12u8)]),
    }
}

/// Share of the cap the pack may fill (eviction starts at the cap, removes down to 90 %).
const CAP_SHARE: f64 = 0.9;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EstimateOut {
    #[serde(flatten)]
    estimate: PackEstimate,
    /// tiles stored now (bytes)
    used_bytes: i64,
    cap_bytes: i64,
    /// estimate fits below 90 % of the cap
    fits: bool,
    /// cap needed for the pack (rounded up to whole GB)
    needed_cap_bytes: i64,
}

async fn estimate(state: &AppState, opts: PackOptions) -> Res<EstimateOut> {
    let net = state.net.clone();
    let rate = PackRun::default().rate_per_s;
    let (estimate, used) = tauri::async_runtime::spawn_blocking(move || {
        let e =
            net.pack_estimate_blocking(&default_layers(), &PackArea::switzerland(), &opts, rate)?;
        let used = net
            .tile_store()
            .stats()
            .map_err(wr_net::NetError::from)?
            .bytes;
        Ok::<_, wr_net::NetError>((e, used))
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    let cap = state.net.tile_cap();
    let need = used + estimate.missing_bytes;
    const GB: i64 = 1024 * 1024 * 1024;
    let needed_cap = ((need as f64 / CAP_SHARE) / GB as f64).ceil() as i64 * GB;
    Ok(EstimateOut {
        fits: (need as f64) <= cap as f64 * CAP_SHARE,
        needed_cap_bytes: needed_cap.max(GB),
        estimate,
        used_bytes: used,
        cap_bytes: cap,
    })
}

/// Size estimate of the chosen pack (before loading anything).
#[tauri::command]
pub async fn pack_estimate(state: State<'_, AppState>, options: PackOptions) -> Res<EstimateOut> {
    estimate(&state, options).await
}

/// Start (or continue) the pack chosen in the settings.
#[tauri::command]
pub async fn pack_start(state: State<'_, AppState>, options: PackOptions) -> Res<PackStatus> {
    if state.net.is_offline() {
        return Err("Offline-Modus ist an: zuerst ausschalten.".into());
    }
    let e = estimate(&state, options.clone()).await?;
    if !e.fits {
        return Err(format!(
            "Die Kachel-Obergrenze reicht nicht: geschätzt {} MB nötig, Obergrenze {} MB. \
             Obergrenze erhöhen oder weniger Zoomstufen wählen.",
            (e.used_bytes + e.estimate.missing_bytes) / 1_048_576,
            e.cap_bytes / 1_048_576
        ));
    }
    // a running automatic overview gives way
    if state.pack.is_running() && state.pack.status().kind == "base" {
        state.pack.cancel();
        for _ in 0..100 {
            if !state.pack.is_running() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    }
    let user = state.user.clone();
    user.set_meta(
        META_PACK_USER,
        &serde_json::to_string(&options).map_err(err)?,
    )
    .map_err(err)?;
    user.set_meta(META_PACK_USER_DONE, "").map_err(err)?;
    let job = PackJob {
        layers: default_layers(),
        area: PackArea::switzerland(),
        opts: options,
        kind: "user".into(),
        run: PackRun::default(),
    };
    state
        .pack
        .start(state.net.clone(), job, move |s| {
            if s.phase == PackPhase::Done {
                let _ = user.set_meta(META_PACK_USER_DONE, &now_ms().to_string());
            }
        })
        .map_err(err)?;
    Ok(state.pack.status())
}

/// Start the automatic overview pack (replaces the TypeScript overview prefetch in the desktop
/// app). Does nothing while another pack runs or a chosen pack waits to be continued.
#[tauri::command]
pub async fn pack_base(state: State<'_, AppState>) -> Res<PackStatus> {
    let st = state.pack.status();
    let waiting_user = st.kind == "user"
        && matches!(
            st.phase,
            PackPhase::Stopped | PackPhase::Cancelled | PackPhase::Running | PackPhase::Paused
        );
    if state.pack.is_running() || waiting_user || state.net.is_offline() {
        return Ok(st);
    }
    let user = state.user.clone();
    let job = PackJob {
        layers: default_layers(),
        area: PackArea::switzerland(),
        opts: base_options(),
        kind: "base".into(),
        run: PackRun::default(),
    };
    state
        .pack
        .start(state.net.clone(), job, move |s| {
            if s.phase == PackPhase::Done {
                let _ = user.set_meta(META_PACK_BASE_DONE, &now_ms().to_string());
            }
        })
        .map_err(err)?;
    Ok(state.pack.status())
}

#[tauri::command]
pub async fn pack_cancel(state: State<'_, AppState>) -> Res<()> {
    state.pack.cancel();
    Ok(())
}

#[tauri::command]
pub async fn pack_status(state: State<'_, AppState>) -> Res<PackStatus> {
    Ok(state.pack.status())
}

/// The map moves or loads: the pack waits (the visible tiles come first).
#[tauri::command]
pub fn pack_map_busy(state: State<'_, AppState>, busy: bool) {
    state.pack.set_busy(busy);
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackInfo {
    options: Option<PackOptions>,
    /// ms; none = not complete yet
    done_at: Option<i64>,
    base_done_at: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataStatus {
    now: i64,
    tiles: Vec<SourceAge>,
    tile_valid_days: i64,
    resource_valid_days: i64,
    api: Vec<HostAge>,
    pack: PackInfo,
}

/// Age of every local source of the Rust stores (Einstellungen > Datenstand).
#[tauri::command]
pub async fn data_status(state: State<'_, AppState>) -> Res<DataStatus> {
    let now = now_ms();
    let cfg = state.net.config();
    let (tv, rv) = (
        cfg.tile_valid.as_millis() as i64,
        cfg.resource_valid.as_millis() as i64,
    );
    let tiles = state.net.tile_store().clone();
    let cache = state.net.cache().clone();
    let (t, a) = tauri::async_runtime::spawn_blocking(move || {
        Ok::<_, wr_store::StoreError>((
            tiles.source_ages(now - tv, now - rv)?,
            cache.host_ages(now)?,
        ))
    })
    .await
    .map_err(err)?
    .map_err(err)?;
    let meta_ms = |k: &str| {
        state
            .user
            .meta(k)
            .ok()
            .flatten()
            .and_then(|v| v.parse::<i64>().ok())
    };
    let options = state
        .user
        .meta(META_PACK_USER)
        .ok()
        .flatten()
        .and_then(|v| serde_json::from_str::<PackOptions>(&v).ok());
    Ok(DataStatus {
        now,
        tiles: t,
        tile_valid_days: tv / 86_400_000,
        resource_valid_days: rv / 86_400_000,
        api: a,
        pack: PackInfo {
            options,
            done_at: meta_ms(META_PACK_USER_DONE),
            base_done_at: meta_ms(META_PACK_BASE_DONE),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_pack_heights_to_13_map_to_12() {
        let o = base_options();
        let p = wr_net::pack::plan(&default_layers(), &PackArea::switzerland(), &o);
        let max = |id: &str| {
            p.iter()
                .filter(|l| default_layers()[l.layer].id == id)
                .map(|l| l.z)
                .max()
        };
        assert_eq!(max("dem"), Some(13));
        assert_eq!(max("base"), Some(12));
        assert_eq!(max("relief"), Some(12));
        assert!(p.iter().all(|l| l.all));
        let dem13 = p
            .iter()
            .find(|l| default_layers()[l.layer].id == "dem" && l.z == 13)
            .map(|l| l.tiles.len())
            .unwrap_or(0);
        println!("Höhen z13 ganze Schweiz: {dem13} Kacheln");
        assert!(dem13 > 3000 && dem13 < 7560, "{dem13}");
    }
}
