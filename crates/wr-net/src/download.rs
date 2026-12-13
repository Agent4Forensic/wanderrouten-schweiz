//! Whole data files loaded once (vegetation pack, DECISIONS Nr. 94): one request, streamed to disk,
//! continued with a range request after an interruption, only from the allowed file hosts (also
//! after redirects), offline switch and request log as every other request.

use crate::error::NetError;
use crate::net::Net;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use url::Url;
use wr_store::cache::NetEvent;

/// Progress of a download: bytes on disk, total size if the server said so.
pub type Progress<'a> = &'a (dyn Fn(u64, Option<u64>) + Send + Sync);

impl Net {
    fn file_allowed(&self, u: &Url) -> bool {
        let scheme_ok = u.scheme() == "https" || (self.cfg.allow_http && u.scheme() == "http");
        scheme_ok && u.username().is_empty() && self.cfg.file_hosts.iter().any(|r| r.matches(u))
    }

    /// Download `url` into `part` (appending to what an earlier, interrupted run left there).
    /// Returns the size of the complete file. `cancel` stops between two chunks (the part stays
    /// for the next run).
    pub async fn download_file(
        &self,
        url: &str,
        part: &Path,
        cancel: &AtomicBool,
        progress: Progress<'_>,
    ) -> Result<u64, NetError> {
        if self.is_offline() {
            return Err(NetError::Offline);
        }
        let u =
            Url::parse(url).map_err(|_| NetError::NotAllowed(url.chars().take(80).collect()))?;
        if !self.file_allowed(&u) {
            return Err(NetError::NotAllowed(url.chars().take(80).collect()));
        }
        // a redirect may only lead to another allowed file host
        let hosts = self.cfg.file_hosts.clone();
        let allow_http = self.cfg.allow_http;
        let policy = reqwest::redirect::Policy::custom(move |a| {
            let u = a.url();
            let ok = (u.scheme() == "https" || (allow_http && u.scheme() == "http"))
                && hosts.iter().any(|r| r.matches(u));
            if a.previous().len() > 5 || !ok {
                a.stop()
            } else {
                a.follow()
            }
        });
        // no overall time limit (a large file on a slow line), but none of the reads may hang
        let client = reqwest::Client::builder()
            .user_agent(self.cfg.user_agent.clone())
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(60))
            .https_only(!self.cfg.allow_http)
            .redirect(policy)
            .build()
            .map_err(|e| NetError::Http(e.to_string()))?;
        let host = u.host_str().unwrap_or_default().to_owned();
        self.wait_turn(&host).await;
        let have = std::fs::metadata(part).map(|m| m.len()).unwrap_or(0);
        let mut req = client.get(u.clone());
        if have > 0 {
            req = req.header(reqwest::header::RANGE, format!("bytes={have}-"));
        }
        tracing::info!(%url, have, "Datei laden");
        let mut res = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                self.cache.log(&host, NetEvent::Error);
                return Err(NetError::Http(e.to_string()));
            }
        };
        let status = res.status().as_u16();
        // 416: the part is already complete (or larger than the file: start again)
        if status == 416 && have > 0 {
            let total = res
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.rsplit('/').next())
                .and_then(|v| v.parse::<u64>().ok());
            if total == Some(have) {
                self.cache.log(&host, NetEvent::NotModified);
                progress(have, Some(have));
                return Ok(have);
            }
            let _ = std::fs::remove_file(part);
            return Err(NetError::Http(
                "Teildatei passte nicht, neu begonnen – bitte erneut versuchen".into(),
            ));
        }
        if !res.status().is_success() {
            self.cache.log(&host, NetEvent::Error);
            return Err(NetError::Status { host, status });
        }
        let resumed = status == 206 && have > 0;
        let start = if resumed { have } else { 0 };
        let total = res.content_length().map(|n| n + start);
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(resumed)
            .truncate(!resumed)
            .open(part)
            .map_err(|e| NetError::Store(e.to_string()))?;
        let mut done = start;
        let mut got = 0u64;
        progress(done, total);
        loop {
            if cancel.load(Ordering::SeqCst) {
                self.cache.log(&host, NetEvent::Ok(got));
                return Err(NetError::Http("abgebrochen".into()));
            }
            match res.chunk().await {
                Ok(Some(c)) => {
                    file.write_all(&c)
                        .map_err(|e| NetError::Store(e.to_string()))?;
                    done += c.len() as u64;
                    got += c.len() as u64;
                    progress(done, total);
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = file.flush();
                    self.cache.log(&host, NetEvent::Error);
                    return Err(NetError::Http(e.to_string()));
                }
            }
        }
        file.flush().map_err(|e| NetError::Store(e.to_string()))?;
        self.cache.log(&host, NetEvent::Ok(got));
        if let Some(t) = total {
            if done != t {
                return Err(NetError::Http(format!(
                    "unvollständig ({done} von {t} Bytes) – erneut versuchen"
                )));
            }
        }
        Ok(done)
    }
}
