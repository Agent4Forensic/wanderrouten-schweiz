"""Photos of the special places along the routes – only openly licensed, only matching ones.

Objects (from the OSM extract and the tracks): named peaks, huts, viewpoints, waterfalls along each
route (the POIs in ``data/tracks``), lakes from the scenery pass (shore ≤ 300 m from the track) and,
for the peak click in the map, every named ``natural=peak`` node in Switzerland.

A photo counts only if one of these holds – nothing is guessed:

1. **Wikidata image (P18)** of the object itself. The object is linked by its OSM tag ``wikidata``
   (or ``wikipedia`` → Wikidata item via the Wikipedia API). Guard against wrong links: the item's
   coordinate (P625), if set, lies ≤ ``WIKIDATA_MAX_M`` from the OSM point (lakes: no check, the
   item coordinate is the lake centre).
2. **Commons geosearch** (route objects without P18 only): a file whose primary coordinate lies
   ≤ ``RADIUS_M`` from the object point **and** whose title or one of its visible categories contains
   the object's name (accent-folded, whole words; ≥ 4 letters, generic names like «Aussichtspunkt»
   never match).

Every photo additionally passes the licence filter (CC0, public domain, CC BY, CC BY-SA, and the
swisstopo archive photos «Attribution-Swisstopo» = swisstopo OGD, free use with attribution – nothing
else), has an author unless CC0/public domain, is a JPEG/PNG/TIFF/WebP of ≥ ``MIN_WIDTH`` px and is
not a map, coat of arms or logo by its title.

Only metadata is stored (``data/photos.json``): file, thumbnail URL at the fixed width
``THUMB_W`` on upload.wikimedia.org (tracking parameters removed), author, licence, licence URL,
file page, photo coordinate, distance, source. The app loads the images when they are viewed.

Polite: generic User-Agent (config.USER_AGENT), one request at a time with ≥ ``GAP_S`` between
them, ``maxlag``, timeout, retries with back-off; every answer is cached (gzip) in
``pipeline/cache/photos/`` so repeated runs ask nothing again.

Run: ``python -m pipeline.photos`` (``--no-geo`` only P18, ``--limit N`` first N route objects).
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import html
import json
import math
import os
import re
import sys
import time
import unicodedata
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from .config import CACHE, DATA, OSM_DIR, PBF_FILE, TRACKS, USER_AGENT

PHOTOS_FILE = DATA / "photos.json"
PHOTO_CACHE = CACHE / "photos"
FORMAT = 1
RADIUS_M = 300.0
WIKIDATA_MAX_M = 1000.0
THUMB_W = 500  # a standard Wikimedia thumbnail step (also 250 for the gallery: same path)
MIN_WIDTH = 640
GAP_S = 6.5  # clients without contact data in the User-Agent: 10 requests/min (Wikimedia)
TIMEOUT_S = 30
LAKE_NEAR_M = 300.0
ROUTE_KINDS = ("peak", "hut", "viewpoint", "waterfall")
TAGS_VERSION = 1

COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
EXTMETA = "Artist|LicenseShortName|LicenseUrl|AttributionRequired|Copyrighted"
MIMES = ("image/jpeg", "image/png", "image/tiff", "image/webp")
QUALITY_CATS = ("Category:Quality images", "Category:Featured pictures on Wikimedia Commons",
                "Category:Valued images")
# titles that are not photos of the place (maps, coats of arms, logos, signs, plans)
NOT_PHOTO = re.compile(
    r"\b(karte|map|maps|carte|wappen|coat of arms|logo|siegfried|dufour|schema|diagram|"
    r"panneau|wegweiser|signpost|relief model)\b", re.IGNORECASE)
# names that describe a kind of place, not one place
GENERIC = {
    "aussichtspunkt", "aussicht", "belvedere", "rastplatz", "picknickplatz", "gipfel", "wasserfall",
    "see", "hutte", "huette", "alp", "aussichtsplattform", "viewpoint", "punto panoramico",
    "point de vue", "cascade", "cascata", "lac", "lago", "vista", "panorama", "kreuz", "gipfelkreuz",
}
ARTICLE = re.compile(r"^(le|la|les|l|il|lo|i|der|die|das)\s+")


# ---------------------------------------------------------------- pure rules (tested offline)

def fold(s: str) -> str:
    """Lower case, accents removed, umlaut spellings unified (ü/ue → u), only letters/digits and
    single spaces – both sides of a name comparison go through this."""
    s = unicodedata.normalize("NFKD", s.replace("ß", "ss"))
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = s.replace("ue", "u").replace("ae", "a").replace("oe", "o")
    return " ".join(re.findall(r"[a-z0-9]+", s))


def name_variants(name: str | None) -> list[str]:
    """Folded names to look for: the name, its parts split at «/», «(…)», « - », and the name
    without a leading article. Parts shorter than 4 letters and generic words are dropped."""
    if not name:
        return []
    raw = [name, *re.split(r"\s*/\s*|\s+-\s+|\s*\(|\)\s*", name)]
    out: list[str] = []
    for r in raw:
        f = fold(r)
        short = " ".join(w for w in f.split() if len(w) > 1)
        for v in (f, ARTICLE.sub("", f), short):
            if len(v.replace(" ", "")) >= 4 and v not in GENERIC and v not in out:
                out.append(v)
    return out


def _contains(text: str, variant: str) -> bool:
    if f" {variant} " in f" {text} ":
        return True
    # «Muttsee Hütte» vs «Muttseehütte»: compare without spaces, only for long names
    return len(variant.replace(" ", "")) >= 8 and variant.replace(" ", "") in text.replace(" ", "")


def name_match(name: str | None, title: str, categories: Iterable[str] = ()) -> str | None:
    """'title' if the file title contains the name, 'category' if a category does, else None."""
    vs = name_variants(name)
    if not vs:
        return None
    t = fold(re.sub(r"^File:|\.[A-Za-z0-9]+$", "", title))
    if any(_contains(t, v) for v in vs):
        return "title"
    for c in categories:
        cf = fold(c.removeprefix("Category:"))
        if any(_contains(cf, v) for v in vs):
            return "category"
    return None


_LIC = re.compile(r"^(cc0|cc by(-sa)?( \d\.\d)?( [a-z]{2,3})?|public domain|pd(-.*)?)$")


def license_ok(short: str | None) -> str | None:
    """Normalised licence name if it is open (CC0, public domain, CC BY, CC BY-SA), else None.
    NC/ND, GFDL-only, «Attribution», fair use, unknown: None."""
    if not short:
        return None
    s = " ".join(short.strip().lower().split())
    if s == "attribution-swisstopo":
        # swisstopo archive photos on Commons: free use with source attribution (swisstopo OGD)
        return SWISSTOPO_LIC
    if "nc" in s.split("-") or "nd" in s.split("-") or not _LIC.match(s):
        return None
    if s.startswith(("public domain", "pd")):
        return "Public Domain"
    if s == "cc0":
        return "CC0"
    return "CC " + s[3:].upper()


SWISSTOPO_LIC = "swisstopo OGD (frei mit Quellenangabe)"
SWISSTOPO_TERMS = ("https://www.swisstopo.admin.ch/de/"
                   "nutzungsbedingungen-kostenlose-geodaten-und-geodienste")


def no_author_needed(lic: str) -> bool:
    return lic in ("CC0", "Public Domain")


def clean_artist(value: str | None) -> str | None:
    """Plain author text from the Commons ``Artist`` field (HTML), at most 120 characters."""
    if not value:
        return None
    t = html.unescape(re.sub(r"<[^>]+>", " ", value))
    t = " ".join(t.split()).strip(" ,;")
    # Commons fallback text when the author field is missing: keep only the user name
    m = re.match(r"^No machine-readable author provided\. (.+?)(?:~\w+)? assumed\b", t)
    if m:
        t = m.group(1).strip()
    t = re.sub(r"\s*This file was uploaded with \w+\s*\.?$", "", t)
    t = re.sub(r"\s*\(\s*talk\s*\)", "", t)
    # long description templates (e.g. Picswiss/Pitteloud): only the named contributor
    for pat in (r"\bContributeur (.+?) Type d'image\b",
                r"provided to Wikimedia Commons by (.+?) (?:of|as part of)\b"):
        m = re.search(pat, t)
        if m and len(t) > 80:
            t = m.group(1).strip()
            break
    if not t or t.lower() in ("unknown", "unknown author", "unbekannt", "anonymous"):
        return None
    return t if len(t) <= 120 else t[:119].rstrip() + "…"


def thumb_url(url: str | None, width: int = THUMB_W) -> str | None:
    """Commons thumbnail URL on upload.wikimedia.org without query (no tracking parameters);
    None unless it is a thumbnail of exactly ``width`` px."""
    if not url:
        return None
    p = urlsplit(url)
    if p.scheme != "https" or p.netloc not in ("upload.wikimedia.org", "thumb.wikimedia.org"):
        return None
    last = p.path.rsplit("/", 1)[-1]
    # TIFF/multi-page files: "lossy-page1-500px-…"
    if not p.path.startswith("/wikipedia/commons/thumb/") or not re.match(
            rf"^(lossy-|lossless-)?(page\d+-)?{width}px-", last):
        return None
    return urlunsplit(("https", "upload.wikimedia.org", p.path, "", ""))


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle distance in metres between two (lon, lat) points."""
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = (math.sin((lat2 - lat1) / 2) ** 2
         + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2)
    return 2 * 6_371_008.8 * math.asin(math.sqrt(h))


def photo_record(page: dict, source: str) -> tuple[dict | None, str]:
    """Photo metadata from a Commons API page (prop=imageinfo|coordinates), or (None, reason)."""
    infos = page.get("imageinfo") or []
    if not infos:
        return None, "keine Bildinfo"
    ii = infos[0]
    title = page.get("title", "")
    if ii.get("mime") not in MIMES:
        return None, "kein Foto (Dateityp)"
    if NOT_PHOTO.search(fold(title)):
        return None, "kein Foto (Titel)"
    if (ii.get("width") or 0) < MIN_WIDTH:
        return None, "zu klein"
    meta = ii.get("extmetadata") or {}
    lic = license_ok((meta.get("LicenseShortName") or {}).get("value"))
    if not lic:
        return None, "Lizenz nicht offen"
    author = clean_artist((meta.get("Artist") or {}).get("value"))
    if lic == SWISSTOPO_LIC and author in (None, "Federal Office of Topography"):
        author = "Bundesamt für Landestopografie swisstopo"
    if not author and not no_author_needed(lic):
        return None, "ohne Urheber"
    thumb = thumb_url(ii.get("thumburl"))
    if not thumb:
        return None, "kein Vorschaubild"
    lic_url = (meta.get("LicenseUrl") or {}).get("value") or (
        SWISSTOPO_TERMS if lic == SWISSTOPO_LIC else None)
    if lic_url and lic_url.startswith("//"):
        lic_url = "https:" + lic_url
    if lic_url and lic_url.startswith("http://"):
        lic_url = "https://" + lic_url[7:]
    page_url = ii.get("descriptionurl") or None
    rec: dict[str, Any] = {
        "file": title.removeprefix("File:"),
        "thumb": thumb,
        "w": ii.get("thumbwidth"),
        "h": ii.get("thumbheight"),
        "author": author,
        "license": lic,
        "license_url": lic_url,
        "page": page_url,
        "source": source,
    }
    co = [c for c in page.get("coordinates") or [] if c.get("primary", True)]
    if co:
        rec["lon"] = round(co[0]["lon"], 6)
        rec["lat"] = round(co[0]["lat"], 6)
    return rec, "ok"


def pick_geo(obj: dict, pages: list[dict], radius: float = RADIUS_M) -> dict | None:
    """Best Commons file near the object: within ``radius`` and name in title/category.
    Order: quality images first, title before category match, nearer, then larger."""
    best: tuple | None = None
    for pg in pages:
        co = [c for c in pg.get("coordinates") or [] if c.get("primary", True)]
        if not co:
            continue
        d = dist_m((obj["lon"], obj["lat"]), (co[0]["lon"], co[0]["lat"]))
        if d > radius:
            continue
        cats = [c["title"] for c in pg.get("categories") or []]
        m = name_match(obj.get("name"), pg.get("title", ""), cats)
        if not m:
            continue
        rec, _ = photo_record(pg, "commons-geo")
        if not rec:
            continue
        rec["match"] = m
        rec["dist_m"] = round(d)
        quality = any(c in QUALITY_CATS for c in cats)
        width = (pg.get("imageinfo") or [{}])[0].get("width") or 0
        key = (not quality, m != "title", round(d / 50), -width)
        if best is None or key < best[0]:
            best = (key, rec)
    return best[1] if best else None


def p18_of(entity: dict) -> tuple[str | None, tuple[float, float] | None]:
    """(first P18 file name, P625 (lon, lat)) of a Wikidata entity (preferred rank first)."""
    claims = entity.get("claims") or {}

    def first(pid: str) -> Any:
        cs = [c for c in claims.get(pid, []) if c.get("rank") != "deprecated"]
        cs.sort(key=lambda c: c.get("rank") != "preferred")
        for c in cs:
            v = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
            if v:
                return v
        return None

    img = first("P18")
    co = first("P625")
    pos = (co["longitude"], co["latitude"]) if isinstance(co, dict) and "latitude" in co else None
    return (img if isinstance(img, str) else None), pos


def accept_p18(obj: dict, item_pos: tuple[float, float] | None) -> bool:
    """The Wikidata item belongs to the OSM object: its coordinate (if any) lies ≤ WIKIDATA_MAX_M
    from the OSM point. Lakes: not checked (the item coordinate is the lake centre)."""
    if obj["kind"] == "lake" or item_pos is None:
        return True
    return dist_m((obj["lon"], obj["lat"]), item_pos) <= WIKIDATA_MAX_M


def parse_ele(v: str | None) -> int | None:
    m = re.match(r"^\s*(\d{2,4}(?:[.,]\d+)?)\s*(m)?\s*$", v or "")
    return round(float(m.group(1).replace(",", "."))) if m else None


def build_output(objects: dict[str, dict], photos: dict[str, dict],
                 route_objs: dict[str, list[tuple[str, float]]], stats: dict) -> dict:
    """data/photos.json: objects with a photo, routes → [object id, km] (only objects with a photo,
    sorted by km), licence table for compactness is not needed (few distinct values)."""
    out_objs = []
    for oid in sorted(photos):
        o = objects[oid]
        rec = {"id": oid, "kind": o["kind"], "name": o.get("name"),
               "lon": o["lon"], "lat": o["lat"], "photo": photos[oid]}
        if o.get("ele") is not None:
            rec["ele"] = o["ele"]
        if o.get("qid"):
            rec["wikidata"] = o["qid"]
        out_objs.append(rec)
    routes = {}
    for rid, lst in sorted(route_objs.items()):
        keep = sorted(((oid, km) for oid, km in lst if oid in photos), key=lambda x: x[1])
        if keep:
            routes[rid] = [[oid, round(km, 2)] for oid, km in keep]
    return {
        "format": FORMAT,
        "retrieved": dt.date.today().isoformat(),
        "thumb_width": THUMB_W,
        "rules": {
            "radius_m": RADIUS_M,
            "wikidata_max_m": WIKIDATA_MAX_M,
            "licenses": "CC0, Public Domain, CC BY, CC BY-SA",
            "min_width_px": MIN_WIDTH,
        },
        "stats": stats,
        "objects": out_objs,
        "routes": routes,
    }


# ---------------------------------------------------------------- network (cached, polite)

class BudgetExceeded(RuntimeError):
    pass


class Api:
    """GET JSON with a file cache, one request at a time, ≥ GAP_S apart."""

    def __init__(self, cache_dir: Path = PHOTO_CACHE, gap_s: float = GAP_S) -> None:
        self.dir = cache_dir
        self.gap = gap_s
        self.last = 0.0
        self.requests = 0
        # at most this many network requests (None: no limit); then BudgetExceeded, cache still used
        self.budget: int | None = None
        self.session: Any = None

    def get(self, url: str, params: dict[str, Any]) -> dict:
        params = {**params, "format": "json", "formatversion": "2", "maxlag": "5"}
        key = hashlib.sha256((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()[:32]
        path = self.dir / f"{key}.json.gz"
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as f:
                return json.load(f)
        if os.environ.get("WANDER_OFFLINE") == "1":
            raise RuntimeError(f"offline, nicht im Cache: {url} {params}")
        if self.budget is not None and self.requests >= self.budget:
            raise BudgetExceeded(f"Anfragen-Budget {self.budget} erreicht")
        import requests

        if self.session is None:
            self.session = requests.Session()
            self.session.headers["User-Agent"] = USER_AGENT
        for attempt in range(5):
            wait = self.gap - (time.monotonic() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            self.requests += 1
            try:
                r = self.session.get(url, params=params, timeout=TIMEOUT_S)
            except requests.RequestException:
                time.sleep(2 ** attempt)
                continue
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(float(r.headers.get("Retry-After") or 2 ** attempt))
                continue
            r.raise_for_status()
            body = r.json()
            code = (body.get("error") or {}).get("code")
            if code in ("maxlag", "ratelimited", "cirrussearch-too-busy-error"):
                # the server asks to wait: back off (5, 10, 20, 40 s)
                time.sleep(max(float(r.headers.get("Retry-After") or 0), 5 * 2 ** attempt))
                continue
            if "error" in body:
                raise RuntimeError(f"{url}: {body['error']}")
            self.dir.mkdir(parents=True, exist_ok=True)
            with gzip.open(path, "wt", encoding="utf-8") as f:
                json.dump(body, f, separators=(",", ":"))
            return body
        raise RuntimeError(f"{url}: keine Antwort nach 5 Versuchen")

    def query_all(self, url: str, params: dict[str, Any]) -> list[dict]:
        """action=query with continuation; pages merged by title (props from several rounds)."""
        pages: dict[str, dict] = {}
        cont: dict[str, Any] = {}
        for _ in range(50):
            body = self.get(url, {**params, **cont})
            for pg in (body.get("query") or {}).get("pages") or []:
                cur = pages.setdefault(pg.get("title", ""), {})
                for k, v in pg.items():
                    if isinstance(v, list) and isinstance(cur.get(k), list):
                        cur[k] = cur[k] + [x for x in v if x not in cur[k]]
                    else:
                        cur.setdefault(k, v)
            if "continue" not in body:
                break
            cont = body["continue"]
        return list(pages.values())


IMAGE_PARAMS = {
    "action": "query",
    "prop": "imageinfo|coordinates|categories",
    "iiprop": "url|extmetadata|mime|size",
    "iiurlwidth": str(THUMB_W),
    "iiextmetadatafilter": EXTMETA,
    "coprimary": "primary",
    "colimit": "max",
    "clshow": "!hidden",
    "cllimit": "max",
}


def chunks(xs: list, n: int) -> Iterable[list]:
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


def fetch_entities(api: Api, qids: list[str], progress: Callable[[str], None]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for i, part in enumerate(chunks(sorted(set(qids)), 50)):
        body = api.get(WIKIDATA_API, {"action": "wbgetentities", "ids": "|".join(part),
                                      "props": "claims"})
        for qid, ent in (body.get("entities") or {}).items():
            if "missing" not in ent:
                out[qid] = ent
        progress(f"Wikidata {min((i + 1) * 50, len(qids))}/{len(qids)}")
    return out


def fetch_wikipedia_qids(api: Api, tags: list[str]) -> dict[str, str]:
    """OSM ``wikipedia`` tag («de:Muttseehütte») → Wikidata QID (via pageprops, redirects)."""
    by_lang: dict[str, list[str]] = {}
    for t in set(tags):
        m = re.match(r"^([a-z]{2,3}):(.+)$", t)
        if m:
            by_lang.setdefault(m.group(1), []).append(m.group(2))
    out: dict[str, str] = {}
    for lang, titles in by_lang.items():
        for part in chunks(sorted(titles), 50):
            body = api.get(f"https://{lang}.wikipedia.org/w/api.php", {
                "action": "query", "prop": "pageprops", "ppprop": "wikibase_item",
                "redirects": "1", "titles": "|".join(part)})
            q = body.get("query") or {}
            alias: dict[str, str] = {}
            for x in (q.get("normalized") or []) + (q.get("redirects") or []):
                alias[x["to"]] = alias.get(x["from"], x["from"])
            for pg in q.get("pages") or []:
                item = (pg.get("pageprops") or {}).get("wikibase_item")
                if not item:
                    continue
                t = pg["title"]
                src = t
                while src in alias:
                    src = alias[src]
                out[f"{lang}:{src}"] = item
                out[f"{lang}:{t}"] = item
    return out


def fetch_files(api: Api, files: list[str], progress: Callable[[str], None]) -> dict[str, dict]:
    """Commons pages for file names (P18 values), keyed by file name with spaces."""
    out: dict[str, dict] = {}
    names = sorted(set(files))
    for i, part in enumerate(chunks(names, 50)):
        pages = api.query_all(COMMONS_API, {**IMAGE_PARAMS,
                                            "titles": "|".join("File:" + f for f in part)})
        for pg in pages:
            out[pg.get("title", "").removeprefix("File:")] = pg
        progress(f"Commons-Dateien {min((i + 1) * 50, len(names))}/{len(names)}")
    return out


def fetch_geo(api: Api, lon: float, lat: float) -> list[dict]:
    return api.query_all(COMMONS_API, {
        **IMAGE_PARAMS, "generator": "geosearch", "ggscoord": f"{lat:.6f}|{lon:.6f}",
        "ggsradius": str(int(RADIUS_M)), "ggslimit": "50", "ggsnamespace": "6",
        "ggsprimary": "primary"})


# ---------------------------------------------------------------- objects from tracks and extract

def read_photo_tags(path: Path = PBF_FILE) -> dict[str, dict]:
    """OSM tags name/ele/wikidata/wikipedia of peaks, huts, viewpoints, waterfalls and lakes;
    node coordinates for peaks. One pass over the extract without way locations (≈ 1 min)."""
    import osmium

    filt = osmium.filter.TagFilter(
        ("natural", "peak"), ("tourism", "alpine_hut"), ("tourism", "wilderness_hut"),
        ("tourism", "viewpoint"), ("waterway", "waterfall"), ("natural", "water"))
    out: dict[str, dict] = {}
    fp = osmium.FileProcessor(str(path)).with_filter(filt)
    for obj in fp:
        t = {k.k: k.v for k in obj.tags}
        if not (t.get("wikidata") or t.get("wikipedia") or t.get("natural") == "peak"):
            continue
        typ = "node" if obj.is_node() else "way" if obj.is_way() else "relation"
        rec = {k: t[k] for k in ("name", "ele", "wikidata", "wikipedia", "natural") if k in t}
        if typ == "node" and t.get("natural") == "peak" and t.get("name"):
            rec["lon"] = round(obj.location.lon, 6)
            rec["lat"] = round(obj.location.lat, 6)
        out[f"{typ}/{obj.id}"] = rec
    return out


def cached_photo_tags() -> dict[str, dict]:
    md5 = PBF_FILE.with_name(PBF_FILE.name + ".md5")
    checksum = md5.read_text().split()[0] if md5.exists() else "unknown"
    path = OSM_DIR / f"phototags_{checksum[:12]}_v{TAGS_VERSION}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    t0 = time.time()
    data = read_photo_tags()
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"  OSM-Pass: {len(data)} Objekte in {time.time() - t0:.0f} s")
    return data


_OSM_RE = re.compile(r"^https://www\.openstreetmap\.org/(node|way|relation)/(\d+)$")


def track_line(props: dict, geom: dict) -> list[tuple[float, float]]:
    g = props.get("walked_geometry") or geom
    if g["type"] == "LineString":
        return [tuple(c[:2]) for c in g["coordinates"]]
    return [tuple(c[:2]) for part in g["coordinates"] for c in part]


def route_objects(files: list[Path], lakes: list[dict] | None) -> tuple[
        dict[str, dict], dict[str, list[tuple[str, float]]]]:
    """Objects along the routes (POIs of ROUTE_KINDS with a name; lakes ≤ 300 m) and per route
    [(object id, km)]. Lake point = shore point nearest to the first route that passes it."""
    from .pois import TrackIndex
    from .scenery import SceneryIndex

    objs: dict[str, dict] = {}
    per_route: dict[str, list[tuple[str, float]]] = {}
    lake_ix = SceneryIndex([a for a in lakes or [] if a["kind"] == "lake" and a.get("name")])
    for f in files:
        feat = json.loads(f.read_text(encoding="utf-8"))["features"][0]
        props = feat["properties"]
        rid = props["id"]
        lst: list[tuple[str, float]] = []
        for p in props.get("pois") or []:
            m = _OSM_RE.match(p.get("osm") or "")
            if p["kind"] not in ROUTE_KINDS or not p.get("name") or not m:
                continue
            oid = f"{m.group(1)}/{m.group(2)}"
            objs.setdefault(oid, {"kind": p["kind"], "name": p["name"], "lon": p["lon"],
                                  "lat": p["lat"], "ele": parse_ele((p.get("tags") or {}).get("ele"))})
            lst.append((oid, float(p["km"])))
        if lakes:
            line = track_line(props, feat["geometry"])
            if len(line) >= 2:
                near = lake_ix.near(line)["lake"]
                if near:
                    idx = TrackIndex(line)
                    for a in near:
                        best = min(((idx.nearest(tuple(q)), q) for q in a["pts"]),
                                   key=lambda x: x[0][0])
                        (d, along), q = best
                        if not math.isfinite(d):
                            continue
                        oid = a["osm"]
                        objs.setdefault(oid, {"kind": "lake", "name": a["name"], "lon": q[0],
                                              "lat": q[1], "ele": None})
                        lst.append((oid, along / 1000))
        if lst:
            per_route[rid] = lst
    return objs, per_route


# ---------------------------------------------------------------- main

def run(no_geo: bool = False, limit: int | None = None, geo_budget: int | None = None) -> dict:
    def progress(msg: str) -> None:
        print(f"  {msg}", flush=True)

    files = sorted(TRACKS.glob("*.geojson"))
    print(f"{len(files)} Tracks")
    tags = cached_photo_tags()
    from .scenery import cached_scenery

    md5 = PBF_FILE.with_name(PBF_FILE.name + ".md5")
    lakes = cached_scenery(md5.read_text().split()[0])["areas"] if md5.exists() else None
    objs, per_route = route_objects(files, lakes)
    route_ids = list(objs)
    if limit:
        route_ids = route_ids[:limit]
        objs = {k: objs[k] for k in route_ids}
    print(f"{len(objs)} Orte an den Routen ({sum(1 for o in objs.values() if o['kind'] == 'lake')} Seen)")
    # all named peaks of the extract (for the peak click in the map): P18 only
    for oid, t in tags.items():
        if "lon" in t and oid not in objs and not limit:
            objs[oid] = {"kind": "peak", "name": t.get("name"), "lon": t["lon"], "lat": t["lat"],
                         "ele": parse_ele(t.get("ele")), "all_peaks": True}
    for oid, o in objs.items():
        t = tags.get(oid) or {}
        if re.match(r"^Q\d+$", t.get("wikidata", "")):
            o["qid"] = t["wikidata"]
        elif t.get("wikipedia"):
            o["wikipedia"] = t["wikipedia"]
        if o.get("ele") is None:
            o["ele"] = parse_ele(t.get("ele"))
    print(f"{len(objs)} Orte gesamt, {sum(1 for o in objs.values() if 'qid' in o)} mit Wikidata, "
          f"{sum(1 for o in objs.values() if 'wikipedia' in o)} nur mit Wikipedia-Verweis")

    api = Api()
    wp = fetch_wikipedia_qids(api, [o["wikipedia"] for o in objs.values() if "wikipedia" in o])
    for o in objs.values():
        if "wikipedia" in o and o["wikipedia"] in wp:
            o["qid"] = wp[o["wikipedia"]]
            o["qid_via"] = "wikipedia"
    ents = fetch_entities(api, [o["qid"] for o in objs.values() if "qid" in o], progress)
    p18: dict[str, str] = {}
    rejected_pos = 0
    for oid, o in objs.items():
        ent = ents.get(o.get("qid", ""))
        if not ent:
            continue
        img, pos = p18_of(ent)
        if not img:
            continue
        if not accept_p18(o, pos):
            rejected_pos += 1
            continue
        p18[oid] = img.replace("_", " ")
    pages = fetch_files(api, list(p18.values()), progress)
    photos: dict[str, dict] = {}
    reasons: dict[str, int] = {}
    for oid, fname in p18.items():
        pg = pages.get(fname)
        rec, why = photo_record(pg, "wikidata-p18") if pg else (None, "Datei fehlt")
        if rec:
            rec["wikidata"] = objs[oid]["qid"]
            if "lon" in rec:
                rec["dist_m"] = round(dist_m((objs[oid]["lon"], objs[oid]["lat"]),
                                             (rec["lon"], rec["lat"])))
            photos[oid] = rec
        else:
            reasons[why] = reasons.get(why, 0) + 1
    print(f"Wikidata-Bild: {len(photos)} übernommen, {rejected_pos} Objekte mit Koordinate "
          f"> {WIKIDATA_MAX_M:.0f} m verworfen, verworfene Bilder: {reasons}")

    geo_hits = 0
    geo_failed: list[str] = []
    if not no_geo:
        rank = {"peak": 0, "lake": 1, "waterfall": 2, "hut": 3, "viewpoint": 4}
        todo = sorted((oid for oid in route_ids
                       if oid not in photos and name_variants(objs[oid]["name"])),
                      key=lambda oid: rank.get(objs[oid]["kind"], 9))
        if geo_budget is not None:
            api.budget = api.requests + geo_budget
        print(f"Commons-Geosuche für {len(todo)} Orte ohne Wikidata-Bild (Radius {RADIUS_M:.0f} m)")
        t0 = time.time()
        for i, oid in enumerate(todo):
            o = objs[oid]
            try:
                rec = pick_geo(o, fetch_geo(api, o["lon"], o["lat"]))
            except RuntimeError as e:  # server busy / budget used up: this place stays unchecked
                geo_failed.append(oid)
                if not isinstance(e, BudgetExceeded):
                    progress(f"Geosuche {o['name']}: {str(e)[:120]}")
                continue
            if rec:
                photos[oid] = rec
                geo_hits += 1
            if (i + 1) % 50 == 0 or i + 1 == len(todo):
                progress(f"Geosuche {i + 1}/{len(todo)}, {geo_hits} Treffer, "
                         f"{api.requests} Anfragen, {time.time() - t0:.0f} s")

    by_kind: dict[str, dict[str, int]] = {}
    for oid, o in objs.items():
        if o.get("all_peaks"):
            continue
        k = by_kind.setdefault(o["kind"], {"orte": 0, "wikidata-p18": 0, "commons-geo": 0})
        k["orte"] += 1
        if oid in photos:
            k[photos[oid]["source"]] += 1
    all_peaks = [oid for oid, o in objs.items() if o.get("all_peaks")]
    stats = {
        "route_objects": by_kind,
        "routes_with_photo": sum(1 for lst in per_route.values()
                                 if any(oid in photos for oid, _ in lst)),
        "routes": len(files),
        "geo_unchecked": len(geo_failed),
        "other_peaks_checked": len(all_peaks),
        "other_peaks_with_photo": sum(1 for oid in all_peaks if oid in photos),
    }
    out = build_output(objs, photos, per_route, stats)
    PHOTOS_FILE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")),
                           encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False, indent=1))
    print(f"{PHOTOS_FILE} geschrieben: {PHOTOS_FILE.stat().st_size / 1e6:.2f} MB, "
          f"{api.requests} Netzanfragen")
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--no-geo", action="store_true", help="nur Wikidata-Bilder, keine Geosuche")
    ap.add_argument("--limit", type=int, default=None, help="nur die ersten N Orte (Test)")
    ap.add_argument("--geo-budget", type=int, default=None,
                    help="höchstens N neue Geosuche-Anfragen; Rest «nicht geprüft», nächster Lauf weiter")
    args = ap.parse_args(argv)
    run(no_geo=args.no_geo, limit=args.limit, geo_budget=args.geo_budget)
    return 0


if __name__ == "__main__":
    sys.exit(main())
