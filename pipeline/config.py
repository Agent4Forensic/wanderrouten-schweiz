"""Paths and endpoints shared by all pipeline steps."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PIPELINE = ROOT / "pipeline"
CACHE = PIPELINE / "cache"
OSM_DIR = CACHE / "osm"
HTTP_CACHE = CACHE / "http"
# catalogue routes (thousands of profiles): gzip, not versioned
HTTP_CACHE_BULK = CACHE / "http-bulk"
DATA = ROOT / "data"
TRACKS = DATA / "tracks"
SEED_FILE = PIPELINE / "seed_routes.yaml"
REPORT = PIPELINE / "report.md"

PBF_URL = "https://download.geofabrik.de/europe/switzerland-latest.osm.pbf"
PBF_FILE = OSM_DIR / "switzerland-latest.osm.pbf"
SEARCH_URL = "https://api3.geo.admin.ch/rest/services/api/SearchServer"
PROFILE_URL = "https://api3.geo.admin.ch/rest/services/profile.json"

# Generic client name; no personal data (see DECISIONS.md).
USER_AGENT = "wanderrouten-schweiz-pipeline/0.1 (+local, non-commercial)"
