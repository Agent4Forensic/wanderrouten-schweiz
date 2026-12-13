use crate::config::{NetConfig, Throttle};
use crate::error::NetError;
use bytes::Bytes;
use futures::future::{BoxFuture, FutureExt, Shared};
use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use reqwest::header;
use serde::Serialize;
use std::collections::HashMap;
use std::hash::Hash;
use std::num::NonZeroU32;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use url::Url;
use wr_store::cache::{ApiEntry, CacheStore, NetEvent, NetLogRow};
use wr_store::tiles::{TileKey, TileStore};
use wr_store::time::now_ms;

/// A JSON answer, as `Cached<T>` in src/data/apicache.ts.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Cached {
    pub data: serde_json::Value,
    /// taken from the device although outdated, because the server was unreachable (or offline)
    pub stale: bool,
    /// time the answer was fetched (ms since 1970)
    pub at: i64,
}

/// Result of one HTTP request.
pub(crate) struct Fetched {
    pub status: u16,
    pub body: Bytes,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub not_modified: bool,
}

type SharedResult<T> = Shared<BoxFuture<'static, Result<T, NetError>>>;
type Inflight<K, T> = Mutex<HashMap<K, (u64, SharedResult<T>)>>;

#[derive(Default, Clone, Copy)]
struct Backoff {
    fails: u32,
    until: Option<Instant>,
}

pub struct Net {
    pub(crate) cfg: NetConfig,
    client: reqwest::Client,
    pub(crate) cache: Arc<CacheStore>,
    pub(crate) tiles: Arc<TileStore>,
    limiters: Mutex<HashMap<String, Arc<DefaultDirectRateLimiter>>>,
    slots: Mutex<HashMap<String, Arc<Semaphore>>>,
    backoff: Mutex<HashMap<String, Backoff>>,
    inflight_api: Inflight<String, Cached>,
    pub(crate) inflight_tiles: Inflight<TileKey, crate::tiles::TileAnswer>,
    /// tiles the server does not have (404/410): not asked again for a while
    pub(crate) missing: Mutex<HashMap<TileKey, Instant>>,
    offline: AtomicBool,
    pub(crate) tile_cap: AtomicI64,
    pub(crate) puts_since_cap: AtomicUsize,
    seq: AtomicU64,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// Run a (short) database call off the async threads.
pub(crate) async fn blocking<R: Send + 'static>(
    f: impl FnOnce() -> wr_store::Result<R> + Send + 'static,
) -> Result<R, NetError> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| NetError::Store(e.to_string()))?
        .map_err(NetError::from)
}

impl Net {
    pub fn new(
        cfg: NetConfig,
        cache: Arc<CacheStore>,
        tiles: Arc<TileStore>,
    ) -> Result<Arc<Self>, NetError> {
        crate::init_tls();
        let client = reqwest::Client::builder()
            .user_agent(cfg.user_agent.clone())
            .timeout(cfg.timeout)
            .connect_timeout(Duration::from_secs(10))
            .https_only(!cfg.allow_http)
            .build()
            .map_err(|e| NetError::Http(e.to_string()))?;
        let cap = cfg.tile_cap_bytes;
        Ok(Arc::new(Self {
            cfg,
            client,
            cache,
            tiles,
            limiters: Mutex::default(),
            slots: Mutex::default(),
            backoff: Mutex::default(),
            inflight_api: Mutex::default(),
            inflight_tiles: Mutex::default(),
            missing: Mutex::default(),
            offline: AtomicBool::new(false),
            tile_cap: AtomicI64::new(cap),
            puts_since_cap: AtomicUsize::new(0),
            seq: AtomicU64::new(0),
        }))
    }

    pub fn config(&self) -> &NetConfig {
        &self.cfg
    }

    /// Offline switch: no request goes out, only stored answers are used.
    pub fn set_offline(&self, offline: bool) {
        self.offline.store(offline, Ordering::Relaxed);
    }

    pub fn is_offline(&self) -> bool {
        self.offline.load(Ordering::Relaxed)
    }

    pub fn set_tile_cap(&self, bytes: i64) {
        self.tile_cap
            .store(bytes.max(50 * 1024 * 1024), Ordering::Relaxed);
    }

    pub fn tile_cap(&self) -> i64 {
        self.tile_cap.load(Ordering::Relaxed)
    }

    pub fn cache(&self) -> &Arc<CacheStore> {
        &self.cache
    }

    pub fn tile_store(&self) -> &Arc<TileStore> {
        &self.tiles
    }

    pub async fn net_log(&self, days: i64) -> Result<Vec<NetLogRow>, NetError> {
        let c = self.cache.clone();
        blocking(move || c.net_log(days)).await
    }

    /// Remove stored answers older than `max_age`.
    pub async fn prune(&self, max_age: Duration) -> Result<usize, NetError> {
        let c = self.cache.clone();
        let before = now_ms() - max_age.as_millis() as i64;
        blocking(move || c.prune(before)).await
    }

    pub(crate) fn check_url(&self, url: &str, tile: bool) -> Result<Url, NetError> {
        let u =
            Url::parse(url).map_err(|_| NetError::NotAllowed(url.chars().take(80).collect()))?;
        let scheme_ok = u.scheme() == "https" || (self.cfg.allow_http && u.scheme() == "http");
        let rules = if tile {
            &self.cfg.tile_hosts
        } else {
            &self.cfg.api_hosts
        };
        if !scheme_ok || !u.username().is_empty() || !rules.iter().any(|r| r.matches(&u)) {
            return Err(NetError::NotAllowed(url.chars().take(80).collect()));
        }
        Ok(u)
    }

    fn limiter(&self, host: &str) -> Arc<DefaultDirectRateLimiter> {
        let mut m = lock(&self.limiters);
        m.entry(host.to_owned())
            .or_insert_with(|| {
                let t: Throttle = self
                    .cfg
                    .throttle
                    .get(host)
                    .copied()
                    .unwrap_or(self.cfg.default_throttle);
                let burst = NonZeroU32::new(t.burst.max(1)).unwrap_or(NonZeroU32::MIN);
                let q = Quota::with_period(t.gap.max(Duration::from_millis(1)))
                    .unwrap_or_else(|| Quota::per_second(NonZeroU32::MIN))
                    .allow_burst(burst);
                Arc::new(RateLimiter::direct(q))
            })
            .clone()
    }

    /// wait for this server's throttle (one request's turn)
    pub(crate) async fn wait_turn(&self, host: &str) {
        self.limiter(host).until_ready().await;
    }

    fn slot(&self, host: &str) -> Arc<Semaphore> {
        lock(&self.slots)
            .entry(host.to_owned())
            .or_insert_with(|| Arc::new(Semaphore::new(self.cfg.tile_parallel.max(1))))
            .clone()
    }

    fn failed(&self, host: &str) {
        let mut m = lock(&self.backoff);
        let b = m.entry(host.to_owned()).or_default();
        b.fails = b.fails.saturating_add(1);
        let wait = Duration::from_secs(1u64 << (b.fails - 1).min(16)).min(self.cfg.max_backoff);
        b.until = Some(Instant::now() + wait);
        tracing::warn!(
            host,
            fails = b.fails,
            ?wait,
            "Server nicht erreichbar, Pause"
        );
    }

    fn succeeded(&self, host: &str) {
        lock(&self.backoff).remove(host);
    }

    /// One GET to the outside: offline switch, pause after errors, throttle, conditional headers,
    /// request log. `tile`: also limited to a few downloads per server at a time.
    pub(crate) async fn get(
        &self,
        url: &Url,
        etag: Option<&str>,
        last_modified: Option<&str>,
        tile: bool,
    ) -> Result<Fetched, NetError> {
        if self.is_offline() {
            return Err(NetError::Offline);
        }
        let host = url.host_str().unwrap_or_default().to_owned();
        if let Some(until) = lock(&self.backoff).get(&host).and_then(|b| b.until) {
            if Instant::now() < until {
                return Err(NetError::BackingOff(host));
            }
        }
        let _permit = if tile {
            Some(
                self.slot(&host)
                    .acquire_owned()
                    .await
                    .map_err(|e| NetError::Http(e.to_string()))?,
            )
        } else {
            None
        };
        self.limiter(&host).until_ready().await;
        let mut req = self.client.get(url.clone());
        if let Some(e) = etag {
            req = req.header(header::IF_NONE_MATCH, e);
        }
        if let Some(lm) = last_modified {
            req = req.header(header::IF_MODIFIED_SINCE, lm);
        }
        tracing::debug!(%url, "Anfrage nach aussen");
        let res = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                self.failed(&host);
                self.cache.log(&host, NetEvent::Error);
                return Err(NetError::Http(e.to_string()));
            }
        };
        let status = res.status().as_u16();
        let text = |h: header::HeaderName| {
            res.headers()
                .get(h)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned)
        };
        let (new_etag, new_lm) = (text(header::ETAG), text(header::LAST_MODIFIED));
        if status == 304 {
            self.succeeded(&host);
            self.cache.log(&host, NetEvent::NotModified);
            return Ok(Fetched {
                status,
                body: Bytes::new(),
                etag: new_etag,
                last_modified: new_lm,
                not_modified: true,
            });
        }
        if !res.status().is_success() {
            // server trouble or "too many requests": pause; a plain 404 is an answer, not an error
            if status >= 500 || status == 429 {
                self.failed(&host);
            } else {
                self.succeeded(&host);
            }
            self.cache.log(&host, NetEvent::Error);
            return Err(NetError::Status { host, status });
        }
        match res.bytes().await {
            Ok(body) => {
                self.succeeded(&host);
                self.cache.log(&host, NetEvent::Ok(body.len() as u64));
                Ok(Fetched {
                    status,
                    body,
                    etag: new_etag,
                    last_modified: new_lm,
                    not_modified: false,
                })
            }
            Err(e) => {
                self.failed(&host);
                self.cache.log(&host, NetEvent::Error);
                Err(NetError::Http(e.to_string()))
            }
        }
    }

    /// Identical requests at the same time share one future.
    pub(crate) async fn coalesced<K, T>(
        &self,
        map: &Inflight<K, T>,
        key: K,
        make: impl FnOnce() -> BoxFuture<'static, Result<T, NetError>>,
    ) -> Result<T, NetError>
    where
        K: Hash + Eq + Clone,
        T: Clone + Send + Sync + 'static,
    {
        let (id, fut) = {
            let mut m = lock(map);
            match m.get(&key) {
                Some((id, f)) => (*id, f.clone()),
                None => {
                    let id = self.seq.fetch_add(1, Ordering::Relaxed);
                    let f = make().shared();
                    m.insert(key.clone(), (id, f.clone()));
                    (id, f)
                }
            }
        };
        let out = fut.await;
        let mut m = lock(map);
        if m.get(&key).is_some_and(|(i, _)| *i == id) {
            m.remove(&key);
        }
        out
    }

    /// JSON of `url`, cache-first (see module docs). `key` defaults to the URL.
    pub async fn cached_json(
        self: &Arc<Self>,
        url: &str,
        ttl: Duration,
        key: Option<String>,
    ) -> Result<Cached, NetError> {
        let u = self.check_url(url, false)?;
        let key = key
            .filter(|k| !k.is_empty())
            .unwrap_or_else(|| url.to_owned());
        let hit = {
            let (c, k) = (self.cache.clone(), key.clone());
            blocking(move || c.get(&k)).await?
        };
        let ttl_ms = ttl.as_millis() as i64;
        let as_cached = |h: &ApiEntry, stale: bool| -> Option<Cached> {
            serde_json::from_slice(&h.body).ok().map(|data| Cached {
                data,
                stale,
                at: h.fetched_at,
            })
        };
        if let Some(h) = &hit {
            if now_ms() - h.fetched_at < ttl_ms {
                if let Some(c) = as_cached(h, false) {
                    return Ok(c);
                }
            }
        }
        let stale_or = |e: NetError| match hit.as_ref().and_then(|h| as_cached(h, true)) {
            Some(c) => Ok(c),
            None => Err(e),
        };
        if self.is_offline() {
            return stale_or(NetError::Offline);
        }
        let net = self.clone();
        let (k2, prev) = (key.clone(), hit.clone());
        let res = self
            .coalesced(&self.inflight_api, key, move || {
                async move {
                    let host = u.host_str().unwrap_or_default().to_owned();
                    let f = net
                        .get(
                            &u,
                            prev.as_ref().and_then(|h| h.etag.as_deref()),
                            prev.as_ref().and_then(|h| h.last_modified.as_deref()),
                            false,
                        )
                        .await?;
                    let at = now_ms();
                    let ttl_s = ttl.as_secs() as i64;
                    if f.not_modified {
                        let h = prev.ok_or(NetError::Status { host, status: 304 })?;
                        let data = serde_json::from_slice(&h.body)
                            .map_err(|e| NetError::BadJson(e.to_string()))?;
                        net.cache.touch(&k2, at, ttl_s);
                        return Ok(Cached {
                            data,
                            stale: false,
                            at,
                        });
                    }
                    let data: serde_json::Value = serde_json::from_slice(&f.body)
                        .map_err(|e| NetError::BadJson(e.to_string()))?;
                    net.cache.put(ApiEntry {
                        key: k2,
                        host,
                        fetched_at: at,
                        ttl_s,
                        etag: f.etag,
                        last_modified: f.last_modified,
                        status: f.status,
                        body: f.body.to_vec(),
                    });
                    Ok(Cached {
                        data,
                        stale: false,
                        at,
                    })
                }
                .boxed()
            })
            .await;
        match res {
            Ok(c) => Ok(c),
            Err(e) => {
                tracing::info!(error = %e, "Antwort vom Gerät statt vom Server");
                stale_or(e)
            }
        }
    }
}
