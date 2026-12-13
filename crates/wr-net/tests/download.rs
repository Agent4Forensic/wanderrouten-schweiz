//! Whole files loaded once (vegetation pack, DECISIONS Nr. 94): allowed hosts only, continue after an
//! interruption, offline switch, redirects only to allowed hosts.

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};
use wr_net::{HostRule, Net, NetConfig, NetError};
use wr_store::cache::CacheStore;
use wr_store::tiles::TileStore;

const BODY: &[u8] = b"0123456789abcdef";

fn net(server: &MockServer, dir: &tempfile::TempDir) -> Arc<Net> {
    let cache = Arc::new(CacheStore::open(&dir.path().join("cache.db")).unwrap());
    let tiles = Arc::new(TileStore::open(&dir.path().join("tiles.mbtiles")).unwrap());
    let mut cfg = NetConfig::production("0.0.0-test");
    cfg.allow_http = true;
    cfg.file_hosts = vec![HostRule::new(
        &server.address().ip().to_string(),
        "/releases/",
    )];
    Net::new(cfg, cache, tiles).unwrap()
}

#[tokio::test]
async fn downloads_whole_file_with_progress() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/releases/veg.mbtiles"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(BODY))
        .expect(1)
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let n = net(&server, &dir);
    let part = dir.path().join("veg.mbtiles.part");
    let seen = Mutex::new(Vec::new());
    let size = n
        .download_file(
            &format!("{}/releases/veg.mbtiles", server.uri()),
            &part,
            &AtomicBool::new(false),
            &|d, t| seen.lock().unwrap().push((d, t)),
        )
        .await
        .unwrap();
    assert_eq!(size, BODY.len() as u64);
    assert_eq!(std::fs::read(&part).unwrap(), BODY);
    let last = *seen.lock().unwrap().last().unwrap();
    assert_eq!(last, (16, Some(16)));
}

#[tokio::test]
async fn continues_an_interrupted_download() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/releases/veg.mbtiles"))
        .and(header("range", "bytes=6-"))
        .respond_with(
            ResponseTemplate::new(206)
                .insert_header("content-range", "bytes 6-15/16")
                .set_body_bytes(&BODY[6..]),
        )
        .expect(1)
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let n = net(&server, &dir);
    let part = dir.path().join("veg.mbtiles.part");
    std::fs::write(&part, &BODY[..6]).unwrap();
    let size = n
        .download_file(
            &format!("{}/releases/veg.mbtiles", server.uri()),
            &part,
            &AtomicBool::new(false),
            &|_, _| {},
        )
        .await
        .unwrap();
    assert_eq!(size, 16);
    assert_eq!(std::fs::read(&part).unwrap(), BODY);
}

#[tokio::test]
async fn server_without_ranges_starts_again() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/releases/veg.mbtiles"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(BODY))
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let n = net(&server, &dir);
    let part = dir.path().join("veg.mbtiles.part");
    std::fs::write(&part, b"xxxxxx").unwrap();
    n.download_file(
        &format!("{}/releases/veg.mbtiles", server.uri()),
        &part,
        &AtomicBool::new(false),
        &|_, _| {},
    )
    .await
    .unwrap();
    assert_eq!(std::fs::read(&part).unwrap(), BODY);
}

#[tokio::test]
async fn only_allowed_hosts_and_not_offline() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/releases/redirect"))
        .respond_with(
            ResponseTemplate::new(302).insert_header("location", "http://localhost:9/elsewhere"),
        )
        .mount(&server)
        .await;
    let dir = tempfile::tempdir().unwrap();
    let n = net(&server, &dir);
    let part = dir.path().join("x.part");
    let no = AtomicBool::new(false);
    // other path on the same host
    let e = n
        .download_file(&format!("{}/other/x", server.uri()), &part, &no, &|_, _| {})
        .await
        .unwrap_err();
    assert!(matches!(e, NetError::NotAllowed(_)), "{e}");
    // a redirect to a host that is not allowed is not followed
    let e = n
        .download_file(
            &format!("{}/releases/redirect", server.uri()),
            &part,
            &no,
            &|_, _| {},
        )
        .await
        .unwrap_err();
    assert!(matches!(e, NetError::Status { status: 302, .. }), "{e}");
    n.set_offline(true);
    let e = n
        .download_file(
            &format!("{}/releases/veg.mbtiles", server.uri()),
            &part,
            &no,
            &|_, _| {},
        )
        .await
        .unwrap_err();
    assert!(matches!(e, NetError::Offline));
}
