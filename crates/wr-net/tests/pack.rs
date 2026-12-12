//! Offline pack: plan, estimate, polite loading, skip what is here, cancel and continue, pause.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, ResponseTemplate};
use wr_net::pack::{
    Pack, PackArea, PackJob, PackLayer, PackOptions, PackPhase, PackRun, PackStatus,
};
use wr_net::{HostRule, Net, NetConfig, Throttle};
use wr_store::cache::CacheStore;
use wr_store::tiles::TileStore;

fn setup(server: &MockServer) -> (tempfile::TempDir, Arc<Net>, Vec<PackLayer>) {
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap());
    let host = server.address().ip().to_string();
    let mut cfg = NetConfig::production("0.0.0-test");
    cfg.allow_http = true;
    cfg.tile_hosts = vec![HostRule::new(&host, "/tiles/")];
    cfg.throttle.insert(
        host,
        Throttle {
            gap: Duration::from_millis(1),
            burst: 4,
        },
    );
    let net = Net::new(cfg, cache, tiles).unwrap();
    let layers = vec![PackLayer {
        id: "t".into(),
        label: "Test".into(),
        template: format!("{}/tiles/{{z}}/{{x}}/{{y}}.png", server.uri()),
        z_min: 12,
        z_max: 14,
    }];
    (dir, net, layers)
}

/// small square around Bern, inside z12 tile 2142/1441
fn bern() -> PackArea {
    PackArea::from_ring(vec![
        [7.43, 46.94],
        [7.46, 46.94],
        [7.46, 46.96],
        [7.43, 46.96],
    ])
}

fn opts(z_all: u8, z_routes: u8) -> PackOptions {
    PackOptions {
        z_all,
        z_routes,
        // two z13 cells (children of 2142/1441) as "routes"
        route_cells: vec![[4284, 2882], [4285, 2882]],
        route_cell_z: 13,
        layer_z_max: BTreeMap::new(),
    }
}

fn job(layers: &[PackLayer], o: PackOptions, rate: f64) -> PackJob {
    PackJob {
        layers: layers.to_vec(),
        area: bern(),
        opts: o,
        kind: "user".into(),
        run: PackRun {
            rate_per_s: rate,
            parallel: 2,
            max_fails_in_row: 5,
        },
    }
}

async fn wait_end(p: &Pack) -> PackStatus {
    let t0 = Instant::now();
    while p.is_running() {
        assert!(t0.elapsed() < Duration::from_secs(20), "timeout");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    p.status()
}

fn ok_tile() -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_bytes(vec![5u8; 1000])
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn loads_once_then_everything_is_local() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ok_tile())
        .mount(&server)
        .await;
    let (_d, net, layers) = setup(&server);
    // whole area at z12 (1 tile), along the routes z13 (2) and z14 (8)
    let o = opts(12, 14);
    let est = net
        .pack_estimate_blocking(&layers, &bern(), &o, 4.0)
        .unwrap();
    assert_eq!((est.tiles, est.local, est.missing), (11, 0, 11));
    assert!(est.rows.iter().all(|r| r.avg_from == "Annahme"));
    let p = Pack::new();
    let (tx, rx) = tokio::sync::oneshot::channel();
    p.start(net.clone(), job(&layers, o.clone(), 200.0), move |s| {
        let _ = tx.send(s.phase);
    })
    .unwrap();
    // only one at a time
    assert!(p
        .start(net.clone(), job(&layers, o.clone(), 200.0), |_| {})
        .is_err());
    let s = wait_end(&p).await;
    assert_eq!(rx.await.unwrap(), PackPhase::Done);
    assert_eq!((s.total, s.downloaded, s.local, s.failed), (11, 11, 0, 0));
    assert_eq!(s.bytes, 11_000);
    assert_eq!(server.received_requests().await.unwrap().len(), 11);
    net.tile_store().db().flush().unwrap();
    // second run and estimate: nothing to load, no request
    let est = net
        .pack_estimate_blocking(&layers, &bern(), &o, 4.0)
        .unwrap();
    assert_eq!((est.local, est.missing, est.missing_bytes), (11, 0, 0));
    p.start(net.clone(), job(&layers, o, 200.0), |_| {})
        .unwrap();
    let s = wait_end(&p).await;
    assert_eq!((s.phase, s.local, s.downloaded), (PackPhase::Done, 11, 0));
    assert_eq!(server.received_requests().await.unwrap().len(), 11);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn polite_rate_cancel_and_continue() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ok_tile())
        .mount(&server)
        .await;
    let (_d, net, layers) = setup(&server);
    let o = opts(12, 14);
    let p = Pack::new();
    let t0 = Instant::now();
    // 10 tiles/s: after ~0.35 s only a few tiles may have gone out
    p.start(net.clone(), job(&layers, o.clone(), 10.0), |_| {})
        .unwrap();
    tokio::time::sleep(Duration::from_millis(350)).await;
    p.cancel();
    let s = wait_end(&p).await;
    assert_eq!(s.phase, PackPhase::Cancelled);
    let first = server.received_requests().await.unwrap().len();
    assert!((1..=6).contains(&first), "{first} requests in 0.35 s");
    assert_eq!(s.downloaded as usize, first);
    net.tile_store().db().flush().unwrap();
    // continue: only the rest, no tile twice
    p.start(net.clone(), job(&layers, o, 10.0), |_| {}).unwrap();
    let s = wait_end(&p).await;
    assert_eq!(s.phase, PackPhase::Done);
    assert_eq!(s.local as usize, first);
    assert_eq!(server.received_requests().await.unwrap().len(), 11);
    // 11 tiles at 10/s: at least ~1 s in total (first tick is immediate in each run)
    assert!(
        t0.elapsed() >= Duration::from_millis(850),
        "{:?}",
        t0.elapsed()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn waits_while_the_map_moves_and_stops_on_errors() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    let (_d, net, layers) = setup(&server);
    let p = Pack::new();
    p.set_busy(true);
    p.start(net.clone(), job(&layers, opts(12, 14), 200.0), |_| {})
        .unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(p.status().phase, PackPhase::Paused);
    assert!(server.received_requests().await.unwrap().is_empty());
    p.set_busy(false);
    let s = wait_end(&p).await;
    // 503 → the server gets a pause (backoff), the loader stops instead of hammering
    assert_eq!(s.phase, PackPhase::Stopped);
    assert!(s.message.unwrap_or_default().contains("Fehler"));
    assert!(server.received_requests().await.unwrap().len() <= 2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn offline_mode_stops_at_once() {
    let server = MockServer::start().await;
    let (_d, net, layers) = setup(&server);
    net.set_offline(true);
    let p = Pack::new();
    p.start(net.clone(), job(&layers, opts(12, 13), 200.0), |_| {})
        .unwrap();
    let s = wait_end(&p).await;
    assert_eq!(s.phase, PackPhase::Stopped);
    assert!(s.message.unwrap().contains("Offline"));
    assert!(server.received_requests().await.unwrap().is_empty());
}

/// Estimate against a copy of a real tile store (never the live file):
/// `WR_TILES_DB=/copy/tiles.mbtiles WR_ROUTE_CELLS=cells.json cargo test -p wr-net --test pack -- --ignored --nocapture`
#[test]
#[ignore]
fn real_store_estimate() {
    let (Ok(db), Ok(cells)) = (
        std::env::var("WR_TILES_DB"),
        std::env::var("WR_ROUTE_CELLS"),
    ) else {
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(std::path::Path::new(&db)).unwrap());
    let net = Net::new(NetConfig::production("t"), cache, tiles).unwrap();
    let cells: Vec<[i64; 2]> =
        serde_json::from_str(&std::fs::read_to_string(cells).unwrap()).unwrap();
    let layers = wr_net::pack::default_layers();
    let area = PackArea::switzerland();
    let base = PackOptions {
        z_all: 12,
        z_routes: 12,
        route_cells: vec![],
        route_cell_z: 14,
        layer_z_max: BTreeMap::from([("relief".to_string(), 11u8)]),
    };
    let mk = |a: u8, r: u8| PackOptions {
        z_all: a,
        z_routes: r,
        route_cells: if r > a { cells.clone() } else { vec![] },
        route_cell_z: 14,
        layer_z_max: BTreeMap::new(),
    };
    for (name, o) in [
        ("Übersicht (Relief bis 11)", base),
        ("CH bis 12", mk(12, 12)),
        ("CH bis 12, Routen bis 14", mk(12, 14)),
        ("CH bis 13, Routen bis 14", mk(13, 14)),
        ("CH bis 14", mk(14, 14)),
    ] {
        let e = net.pack_estimate_blocking(&layers, &area, &o, 4.0).unwrap();
        let from: std::collections::BTreeSet<_> =
            e.rows.iter().map(|r| r.avg_from.clone()).collect();
        println!(
            "{name}: {} Kacheln, lokal {}, fehlen {}, gesamt ≈ {} MB, noch ≈ {} MB, ≈ {:.1} h bei 4/s, Grössen: {:?}",
            e.tiles,
            e.local,
            e.missing,
            e.total_bytes / 1_048_576,
            e.missing_bytes / 1_048_576,
            e.eta_s as f64 / 3600.0,
            from
        );
    }
}

/// Real servers, one small block only (≈ 30 tiles, 4 tiles/s) into a temporary store:
/// `WR_REAL_NET=1 cargo test -p wr-net --test pack real_network_small_block -- --ignored --nocapture`
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore]
async fn real_network_small_block() {
    if std::env::var("WR_REAL_NET").as_deref() != Ok("1") {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap());
    let net = Net::new(NetConfig::production("0.5.1-test"), cache, tiles).unwrap();
    // ≈ 200 m square at First (Grindelwald): one tile per level 5…14 and layer
    let area = PackArea::from_ring(vec![
        [8.054, 46.659],
        [8.056, 46.659],
        [8.056, 46.660],
        [8.054, 46.660],
    ]);
    let o = PackOptions {
        z_all: 14,
        z_routes: 14,
        route_cells: vec![],
        route_cell_z: 14,
        layer_z_max: BTreeMap::new(),
    };
    let layers = wr_net::pack::default_layers();
    let est = net.pack_estimate_blocking(&layers, &area, &o, 4.0).unwrap();
    println!(
        "geplant: {} Kacheln, geschätzt {} KB",
        est.tiles,
        est.missing_bytes / 1024
    );
    let p = Pack::new();
    let job = PackJob {
        layers: layers.clone(),
        area: area.clone(),
        opts: o.clone(),
        kind: "user".into(),
        run: PackRun::default(),
    };
    let t0 = Instant::now();
    p.start(net.clone(), job, |_| {}).unwrap();
    let s = wait_end_long(&p).await;
    println!(
        "{:?}: {} geladen, {} fehlgeschlagen, {} KB in {:.1} s",
        s.phase,
        s.downloaded,
        s.failed,
        s.bytes / 1024,
        t0.elapsed().as_secs_f64()
    );
    net.tile_store().db().flush().unwrap();
    for z in net.tile_store().zoom_stats().unwrap() {
        println!(
            "  {} z{}: {} Kacheln, {} B",
            z.source, z.z, z.tiles, z.bytes
        );
    }
    for r in net.net_log(1).await.unwrap() {
        println!("  net_log {} {} Anfragen {} B", r.host, r.requests, r.bytes);
    }
    // the real estimate came close? (reference sizes vs. this block)
    println!(
        "geschätzt {} KB, tatsächlich {} KB",
        est.missing_bytes / 1024,
        s.bytes / 1024
    );
    assert_eq!(s.phase, PackPhase::Done);
    // second run: nothing goes out
    p.start(
        net.clone(),
        PackJob {
            layers,
            area,
            opts: o,
            kind: "user".into(),
            run: PackRun::default(),
        },
        |_| {},
    )
    .unwrap();
    let s2 = wait_end_long(&p).await;
    assert_eq!((s2.downloaded, s2.local), (0, s.downloaded));
    // at most 4 tiles/s: 30 tiles take ≥ 7 s
    assert!(t0.elapsed() >= Duration::from_secs(7));
}

async fn wait_end_long(p: &Pack) -> PackStatus {
    let t0 = Instant::now();
    while p.is_running() {
        assert!(t0.elapsed() < Duration::from_secs(120), "timeout");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    p.status()
}
