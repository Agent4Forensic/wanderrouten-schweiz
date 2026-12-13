use std::collections::HashMap;
use std::time::Duration;

/// Minimum gap between two requests to one server, with a small burst allowance.
#[derive(Debug, Clone, Copy)]
pub struct Throttle {
    pub gap: Duration,
    pub burst: u32,
}

/// An allowed host, optionally restricted to a path prefix.
#[derive(Debug, Clone)]
pub struct HostRule {
    pub host: String,
    pub path_prefix: String,
}

impl HostRule {
    pub fn new(host: &str, path_prefix: &str) -> Self {
        Self {
            host: host.into(),
            path_prefix: path_prefix.into(),
        }
    }
    pub fn matches(&self, url: &url::Url) -> bool {
        url.host_str() == Some(self.host.as_str()) && url.path().starts_with(&self.path_prefix)
    }
}

#[derive(Debug, Clone)]
pub struct NetConfig {
    pub user_agent: String,
    /// hosts for JSON answers (weather, timetable, car routing, map style)
    pub api_hosts: Vec<HostRule>,
    /// hosts for map tiles and map resources (as `CACHED_HOSTS` in src/map/tilecache.ts)
    pub tile_hosts: Vec<HostRule>,
    /// hosts for whole data files downloaded once (vegetation pack, DECISIONS Nr. 94), including
    /// the hosts a download is redirected to
    pub file_hosts: Vec<HostRule>,
    /// allow plain http (tests against a local mock server only)
    pub allow_http: bool,
    pub timeout: Duration,
    pub throttle: HashMap<String, Throttle>,
    pub default_throttle: Throttle,
    /// tile downloads at the same time, per server
    pub tile_parallel: usize,
    /// tiles count as valid this long; afterwards a conditional request refreshes them
    pub tile_valid: Duration,
    /// tile index, fonts, symbols: valid this long
    pub resource_valid: Duration,
    /// size cap of the tile store in bytes
    pub tile_cap_bytes: i64,
    /// longest pause after repeated errors of one server
    pub max_backoff: Duration,
}

pub const USER_AGENT_URL: &str = "https://github.com/Agent4Forensic/wanderrouten-schweiz";
/// path of the release downloads of the project's repository on github.com
pub const RELEASE_DOWNLOADS: &str = "/Agent4Forensic/wanderrouten-schweiz/releases/download/";

const DAY: Duration = Duration::from_secs(86_400);

impl NetConfig {
    /// Settings of the desktop app. `version` goes into the User-Agent.
    pub fn production(version: &str) -> Self {
        let ms = Duration::from_millis;
        let mut throttle = HashMap::new();
        // as HOST_GAP_MS in src/data/apicache.ts; FOSSGIS: max. 1 request/s
        throttle.insert(
            "routing.openstreetmap.de".into(),
            Throttle {
                gap: ms(1100),
                burst: 1,
            },
        );
        throttle.insert(
            "transport.opendata.ch".into(),
            Throttle {
                gap: ms(400),
                burst: 1,
            },
        );
        throttle.insert(
            "api.open-meteo.com".into(),
            Throttle {
                gap: ms(250),
                burst: 1,
            },
        );
        // tile servers: at most 20 requests/s each (plus `tile_parallel` downloads at a time)
        let mut tile_hosts = vec![
            HostRule::new("vectortiles.geo.admin.ch", "/"),
            HostRule::new("s3.amazonaws.com", "/elevation-tiles-prod/"),
            HostRule::new("wmts.geo.admin.ch", "/"),
        ];
        for d in 0..=9 {
            tile_hosts.push(HostRule::new(&format!("vectortiles{d}.geo.admin.ch"), "/"));
        }
        for h in &tile_hosts {
            throttle.insert(
                h.host.clone(),
                Throttle {
                    gap: ms(50),
                    burst: 4,
                },
            );
        }
        // photos of places (DECISIONS Nr. 88): Wikimedia Commons thumbnails only, loaded when
        // shown, stored like map resources; at most ~5 requests/s
        tile_hosts.push(HostRule::new(
            "upload.wikimedia.org",
            "/wikipedia/commons/thumb/",
        ));
        throttle.insert(
            "upload.wikimedia.org".into(),
            Throttle {
                gap: ms(200),
                burst: 2,
            },
        );
        Self {
            user_agent: format!("wanderrouten-schweiz/{version} (+{USER_AGENT_URL})"),
            api_hosts: vec![
                HostRule::new("api.open-meteo.com", "/"),
                HostRule::new("transport.opendata.ch", "/"),
                HostRule::new("routing.openstreetmap.de", "/"),
                HostRule::new("vectortiles.geo.admin.ch", "/"),
                // SLF avalanche bulletin (CC BY 4.0, DECISIONS Nr. 78): only the bulletin API
                HostRule::new("aws.slf.ch", "/api/bulletin/"),
            ],
            tile_hosts,
            // vegetation pack (DECISIONS Nr. 94): one file (≈ 200 MB) attached to a release of the
            // project's own repository, loaded once on request; GitHub answers with a redirect to
            // its download host. Only this repository's release downloads.
            file_hosts: vec![
                HostRule::new("github.com", RELEASE_DOWNLOADS),
                HostRule::new("release-assets.githubusercontent.com", "/"),
                HostRule::new("objects.githubusercontent.com", "/"),
            ],
            allow_http: false,
            timeout: Duration::from_secs(20),
            throttle,
            default_throttle: Throttle {
                gap: ms(500),
                burst: 1,
            },
            tile_parallel: 4,
            tile_valid: 90 * DAY,
            resource_valid: 7 * DAY,
            tile_cap_bytes: 2 * 1024 * 1024 * 1024,
            max_backoff: Duration::from_secs(300),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(rules: &[HostRule], url: &str) -> bool {
        let u = url::Url::parse(url).unwrap();
        rules.iter().any(|r| r.matches(&u))
    }

    #[test]
    fn slf_bulletin_only() {
        let c = NetConfig::production("t");
        assert!(allowed(
            &c.api_hosts,
            "https://aws.slf.ch/api/bulletin/caaml/de/geojson"
        ));
        assert!(!allowed(&c.api_hosts, "https://aws.slf.ch/other/x.json"));
        assert!(!allowed(
            &c.tile_hosts,
            "https://aws.slf.ch/api/bulletin/1/2/3.png"
        ));
        // polite default gap (0.5 s) for the new host
        assert!(!c.throttle.contains_key("aws.slf.ch"));
        assert_eq!(c.default_throttle.gap, Duration::from_millis(500));
    }

    #[test]
    fn release_downloads_of_this_repository_only() {
        let c = NetConfig::production("t");
        let asset = "https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/download/veg-v2/veg.mbtiles";
        assert!(allowed(&c.file_hosts, asset));
        assert!(allowed(
            &c.file_hosts,
            "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?x=y"
        ));
        // not other repositories, not the rest of github.com, not as tile or JSON answer
        assert!(!allowed(
            &c.file_hosts,
            "https://github.com/other/repo/releases/download/v1/x.bin"
        ));
        assert!(!allowed(
            &c.file_hosts,
            "https://github.com/Agent4Forensic/wanderrouten-schweiz/archive/main.zip"
        ));
        assert!(!allowed(&c.tile_hosts, asset));
        assert!(!allowed(&c.api_hosts, asset));
    }

    #[test]
    fn commons_thumbnails_only() {
        let c = NetConfig::production("t");
        let thumb = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a6/X.jpg/500px-X.jpg";
        assert!(allowed(&c.tile_hosts, thumb));
        // not the originals, not other wikis, not as JSON answer
        assert!(!allowed(
            &c.tile_hosts,
            "https://upload.wikimedia.org/wikipedia/commons/a/a6/X.jpg"
        ));
        assert!(!allowed(
            &c.tile_hosts,
            "https://upload.wikimedia.org/wikipedia/de/thumb/a/a6/X.jpg/500px-X.jpg"
        ));
        assert!(!allowed(&c.api_hosts, thumb));
        assert_eq!(
            c.throttle["upload.wikimedia.org"].gap,
            Duration::from_millis(200)
        );
        // a thumbnail is never mistaken for a z/x/y tile: stored under its full URL
        let k = crate::tiles::tile_key(&url::Url::parse(thumb).unwrap());
        assert_eq!((k.z, k.x, k.y), (-1, -1, -1));
        assert_eq!(crate::tiles::content_type(thumb), "image/jpeg");
    }
}
