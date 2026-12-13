use std::sync::Arc;
use std::time::{Duration, Instant};
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};
use wr_net::{HostRule, Net, NetConfig, NetError, Throttle};
use wr_store::cache::CacheStore;
use wr_store::tiles::TileStore;

const HOUR: Duration = Duration::from_secs(3600);

fn net_for(server: &MockServer, gap_ms: u64) -> (tempfile::TempDir, Arc<Net>) {
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap());
    let host = server.address().ip().to_string();
    let mut cfg = NetConfig::production("0.0.0-test");
    cfg.allow_http = true;
    cfg.api_hosts = vec![HostRule::new(&host, "/api/")];
    cfg.tile_hosts = vec![HostRule::new(&host, "/tiles/")];
    cfg.throttle.insert(
        host,
        Throttle {
            gap: Duration::from_millis(gap_ms),
            burst: 1,
        },
    );
    cfg.timeout = Duration::from_secs(5);
    let net = Net::new(cfg, cache, tiles).unwrap();
    (dir, net)
}

fn json(v: serde_json::Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(v)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn second_call_comes_from_the_device() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/w"))
        .respond_with(json(serde_json::json!({"t": 21})))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/api/w?lat=46.5", server.uri());
    let a = net.cached_json(&url, HOUR, None).await.unwrap();
    net.cache().db().flush().unwrap();
    let b = net.cached_json(&url, HOUR, None).await.unwrap();
    assert_eq!(a.data["t"], 21);
    assert_eq!(b, a);
    assert!(!b.stale);
    let log = net.net_log(1).await.unwrap();
    assert_eq!(log[0].requests, 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn sends_real_user_agent() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(header(
            "user-agent",
            "wanderrouten-schweiz/0.0.0-test (+https://github.com/Agent4Forensic/wanderrouten-schweiz)",
        ))
        .respond_with(json(serde_json::json!({})))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    net.cached_json(&format!("{}/api/ua", server.uri()), HOUR, None)
        .await
        .unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn simultaneous_requests_share_one_download() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/c"))
        .respond_with(json(serde_json::json!({"ok": true})).set_delay(Duration::from_millis(300)))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/api/c", server.uri());
    let calls = (0..5).map(|_| {
        let (n, u) = (net.clone(), url.clone());
        tokio::spawn(async move { n.cached_json(&u, HOUR, None).await })
    });
    for r in futures::future::join_all(calls).await {
        assert_eq!(r.unwrap().unwrap().data["ok"], true);
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn throttles_per_server() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(json(serde_json::json!({})))
        .expect(4)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 300);
    let t0 = Instant::now();
    let calls = (0..4).map(|i| {
        let (n, u) = (net.clone(), format!("{}/api/r{i}", server.uri()));
        tokio::spawn(async move { n.cached_json(&u, HOUR, None).await })
    });
    for r in futures::future::join_all(calls).await {
        r.unwrap().unwrap();
    }
    // 4 different requests, at least 300 ms apart: ≥ 900 ms in total
    assert!(
        t0.elapsed() >= Duration::from_millis(880),
        "{:?}",
        t0.elapsed()
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn stale_answer_when_server_fails() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(json(serde_json::json!({"v": "alt"})))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/api/s", server.uri());
    net.cached_json(&url, HOUR, None).await.unwrap();
    net.cache().db().flush().unwrap();
    let r = net.cached_json(&url, Duration::ZERO, None).await.unwrap();
    assert_eq!(r.data["v"], "alt");
    assert!(r.stale);
    // the server is paused now: the next call does not even ask
    let before = server.received_requests().await.unwrap().len();
    let r = net.cached_json(&url, Duration::ZERO, None).await.unwrap();
    assert!(r.stale);
    assert_eq!(server.received_requests().await.unwrap().len(), before);
    // nothing stored and server down: error
    let e = net
        .cached_json(&format!("{}/api/none", server.uri()), HOUR, None)
        .await;
    assert!(e.is_err());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn conditional_request_304() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(header("if-none-match", "\"v1\""))
        .respond_with(ResponseTemplate::new(304))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(json(serde_json::json!({"n": 1})).insert_header("etag", "\"v1\""))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/api/e", server.uri());
    let a = net.cached_json(&url, HOUR, None).await.unwrap();
    net.cache().db().flush().unwrap();
    tokio::time::sleep(Duration::from_millis(5)).await;
    let b = net
        .cached_json(&url, Duration::from_millis(1), None)
        .await
        .unwrap();
    assert_eq!(b.data, a.data);
    assert!(!b.stale);
    assert!(b.at > a.at);
    net.cache().db().flush().unwrap();
    let log = net.net_log(1).await.unwrap();
    assert_eq!((log[0].requests, log[0].not_modified), (2, 1));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn offline_and_allow_list() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(json(serde_json::json!({"x": 1})))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/api/o", server.uri());
    net.cached_json(&url, HOUR, None).await.unwrap();
    net.cache().db().flush().unwrap();
    net.set_offline(true);
    let r = net.cached_json(&url, Duration::ZERO, None).await.unwrap();
    assert!(r.stale);
    assert_eq!(
        net.cached_json(&format!("{}/api/other", server.uri()), HOUR, None)
            .await,
        Err(NetError::Offline)
    );
    net.set_offline(false);
    assert!(matches!(
        net.cached_json(&format!("{}/elsewhere", server.uri()), HOUR, None)
            .await,
        Err(NetError::NotAllowed(_))
    ));
    assert!(matches!(
        net.cached_json("https://example.com/api/x", HOUR, None)
            .await,
        Err(NetError::NotAllowed(_))
    ));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn tiles_cache_first_and_refresh() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/tiles/12/2142/1441.pbf"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_bytes(vec![1u8, 2, 3])
                .insert_header("etag", "\"t1\"")
                .set_delay(Duration::from_millis(200)),
        )
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/tiles/12/0/0.pbf"))
        .respond_with(ResponseTemplate::new(404))
        .expect(1)
        .mount(&server)
        .await;
    let (_d, net) = net_for(&server, 10);
    let url = format!("{}/tiles/12/2142/1441.pbf", server.uri());
    // three map requests at once: one download
    let calls = (0..3).map(|_| {
        let (n, u) = (net.clone(), url.clone());
        tokio::spawn(async move { n.tile(&u).await })
    });
    for r in futures::future::join_all(calls).await {
        let t = r.unwrap().unwrap();
        assert_eq!(&t.data[..], &[1, 2, 3]);
        assert_eq!(t.content_type, "application/x-protobuf");
    }
    net.tile_store().db().flush().unwrap();
    // second visit: from the device
    assert_eq!(&net.tile(&url).await.unwrap().data[..], &[1, 2, 3]);
    assert_eq!(net.tile_store().stats().unwrap().tiles, 1);
    // loading ahead: only what is not stored yet, unknown hosts left out, no request
    let other = format!("{}/tiles/12/2143/1441.pbf", server.uri());
    assert_eq!(
        net.tiles_missing(vec![
            url.clone(),
            other.clone(),
            "https://example.org/x/1/2/3.png".into()
        ])
        .await
        .unwrap(),
        vec![other]
    );
    // tiles the server does not have are asked for once only
    let missing = format!("{}/tiles/12/0/0.pbf", server.uri());
    assert!(net.tile(&missing).await.is_err());
    assert!(net.tile(&missing).await.is_err());
    // not allowed
    assert!(matches!(
        net.tile(&format!("{}/api/x/1/2/3.png", server.uri())).await,
        Err(NetError::NotAllowed(_))
    ));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn tiles_conditional_refresh_after_validity() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(header("if-none-match", "\"t1\""))
        .respond_with(ResponseTemplate::new(304))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_bytes(vec![9u8])
                .insert_header("etag", "\"t1\""),
        )
        .expect(1)
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap());
    let host = server.address().ip().to_string();
    let mut cfg = NetConfig::production("t");
    cfg.allow_http = true;
    cfg.tile_hosts = vec![HostRule::new(&host, "/")];
    cfg.tile_valid = Duration::from_millis(1);
    let net = Net::new(cfg, cache, tiles).unwrap();
    let url = format!("{}/x/5/16/11.png", server.uri());
    net.tile(&url).await.unwrap();
    net.tile_store().db().flush().unwrap();
    tokio::time::sleep(Duration::from_millis(5)).await;
    let t = net.tile(&url).await.unwrap();
    assert_eq!(&t.data[..], &[9]);
    assert!(!t.stale);
}
