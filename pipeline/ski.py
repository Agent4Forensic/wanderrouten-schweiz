"""Winter layers of the tactical map: ski pistes, ski areas, ski touring and snowshoe routes.

Two files under ``data/`` (DECISIONS Nr. 95), each loaded by the app only when its layer is on:

* ``data/ski-pistes.json`` – OpenStreetMap (ODbL), from the local Geofabrik extract like
  ``pipeline/lifts.py`` (no Overpass): ``piste:type=downhill`` ways with ``piste:difficulty``,
  name/ref from the way or its ``route=piste`` relation, and ``landuse=winter_sports`` areas.
* ``data/ski-tours.json`` – swisstopo "Skirouten" and "Schneeschuhrouten" (produced with the SAC,
  checked by the cantonal hunting authorities for wildlife compatibility; OGD "Opendata BY":
  free use, source required). Downloaded once from data.geo.admin.ch (STAC asset, GeoPackage),
  kept in ``pipeline/cache/ski``. The map draws the route *network* (each piece once); every
  segment lists the described routes running along it (matched by shared vertices).

Heights: the swisstopo height model (profile service, ``distinct_points``) at up to
``HEIGHT_SAMPLES`` points per piste/route – lowest and highest point, nothing estimated. The
swisstopo route data carries no heights (Z = 0).

Nothing is guessed: missing difficulty → ``None`` (the app says "ungeprüft").

Run: ``python -m pipeline.ski`` (``--refresh`` downloads the swisstopo files again).
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import sqlite3
import struct
import sys
import tempfile
import time
import zipfile
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from pathlib import Path
from typing import Any

from .config import CACHE, DATA, OSM_DIR, PBF_FILE, USER_AGENT

SKI_VERSION = 1
PISTES_FILE = DATA / "ski-pistes.json"
TOURS_FILE = DATA / "ski-tours.json"
SKI_CACHE = CACHE / "ski"

STAC = "https://data.geo.admin.ch"
TOUR_SOURCES = {
    "ski": f"{STAC}/ch.swisstopo-karto.skitouren/skitouren/skitouren_2056.gpkg.zip",
    "snowshoe": (
        f"{STAC}/ch.swisstopo-karto.schneeschuhrouten/schneeschuhrouten/"
        "schneeschuhrouten_2056.gpkg.zip"
    ),
}
# pause between downloads (seconds): the files are large, one at a time is enough
DOWNLOAD_PAUSE_S = 2.0

# OSM difficulty values (wiki "Key:piste:difficulty"); anything else is kept as unknown
PISTE_DIFFICULTIES = ("novice", "easy", "intermediate", "advanced", "expert", "freeride", "extreme")
# simplification tolerance (metres): below a pixel at zoom 15
PISTE_TOL_M = 3.0
AREA_TOL_M = 12.0
TOUR_TOL_M = 5.0
# heights: points per piste/route (ends included)
HEIGHT_SAMPLES = 12
# route ↔ network: share at least this many vertices (or the whole segment when shorter)
MATCH_MIN_SHARED = 2

Coord = tuple[float, float]


# ---------------------------------------------------------------------------------------------
# geometry helpers (pure)
# ---------------------------------------------------------------------------------------------


def _m_per_deg(lat: float) -> tuple[float, float]:
    return 111_320.0 * math.cos(math.radians(lat)), 110_540.0


def dist_m(a: Coord, b: Coord) -> float:
    """Planar distance in metres between lon/lat points (equirectangular)."""
    kx, ky = _m_per_deg((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky)


def line_length_m(cs: Sequence[Coord]) -> float:
    return sum(dist_m(a, b) for a, b in itertools.pairwise(cs))


def _seg_dist(p: Coord, a: Coord, b: Coord) -> float:
    """Distance of p to segment a–b in the units of the coordinates (planar)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def _dp_keep(cs: Sequence[Coord], tol: float) -> list[bool]:
    """Douglas–Peucker on planar coordinates: which vertices to keep (ends always)."""
    n = len(cs)
    keep = [True] * n
    if n <= 2:
        return keep
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = 0.0, -1
        for k in range(i + 1, j):
            d = _seg_dist(cs[k], cs[i], cs[j])
            if d > best:
                best, idx = d, k
        if idx >= 0 and best > tol:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return keep


def simplify_xy(cs: Sequence[Coord], tol: float) -> list[Coord]:
    """Douglas–Peucker on planar coordinates (metres); ends are kept."""
    return [c for c, k in zip(cs, _dp_keep(cs, tol), strict=True) if k]


def simplify_lonlat(cs: Sequence[Coord], tol_m: float) -> list[Coord]:
    """Douglas–Peucker for lon/lat via a local metric projection."""
    if len(cs) <= 2:
        return list(cs)
    kx, ky = _m_per_deg(cs[0][1])
    keep = _dp_keep([(c[0] * kx, c[1] * ky) for c in cs], tol_m)
    return [c for c, k in zip(cs, keep, strict=True) if k]


def sample_points(cs: Sequence[Coord], n: int) -> list[Coord]:
    """Up to n vertices spread evenly by index (ends included); used for height look-ups."""
    if len(cs) <= n:
        return list(cs)
    step = (len(cs) - 1) / (n - 1)
    return [cs[round(i * step)] for i in range(n)]


def _r(c: Coord) -> list[float]:
    return [round(c[0], 5), round(c[1], 5)]


# ---------------------------------------------------------------------------------------------
# 1. OSM: pistes and ski areas
# ---------------------------------------------------------------------------------------------


def read_osm_raw(path: Path = PBF_FILE) -> dict:
    """One pyosmium pass: downhill piste ways (lines), ``route=piste`` relations, ski areas."""
    import osmium

    area_filter = osmium.filter.TagFilter(("landuse", "winter_sports"))
    fp = (
        osmium.FileProcessor(str(path))
        .with_locations()
        .with_areas(area_filter)
        .with_filter(osmium.filter.KeyFilter("piste:type", "landuse", "route"))
    )
    ways: list[dict] = []
    rels: list[dict] = []
    areas: list[dict] = []
    for obj in fp:
        tags = {t.k: t.v for t in obj.tags}
        if obj.is_area():
            if tags.get("landuse") != "winter_sports":
                continue
            # outer/inner order kept: first ring of each polygon is the outer one
            polys: list[list[list[Coord]]] = []
            try:
                for o in obj.outer_rings():
                    poly = [[(round(n.lon, 6), round(n.lat, 6)) for n in o]]
                    poly += [[(round(n.lon, 6), round(n.lat, 6)) for n in i]
                             for i in obj.inner_rings(o)]
                    polys.append(poly)
            except osmium.InvalidLocationError:
                continue
            osm = f"{'way' if obj.from_way() else 'relation'}/{obj.orig_id()}"
            areas.append({"osm": osm, "t": tags, "p": polys})
        elif obj.is_way():
            if tags.get("piste:type") != "downhill":
                continue
            # area pistes (area=yes) are outlines, not lines to ski along
            if tags.get("area") == "yes":
                continue
            try:
                cs = [(round(n.lon, 6), round(n.lat, 6)) for n in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(cs) >= 2:
                ways.append({"id": obj.id, "t": tags, "n": [n.ref for n in obj.nodes], "c": cs})
        elif (obj.is_relation() and tags.get("route") == "piste"
              and tags.get("piste:type") in (None, "downhill")):
            rels.append({"id": obj.id, "t": tags,
                         "w": [m.ref for m in obj.members if m.type == "w"]})
    return {"ways": ways, "rels": rels, "areas": areas}


def cached_osm_raw(checksum: str) -> dict:
    path = OSM_DIR / f"ski_{checksum[:12]}_v{SKI_VERSION}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    t0 = time.time()
    print("  Ski: lese OSM-Auszug …", flush=True)
    raw = read_osm_raw()
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(raw, f, separators=(",", ":"))
    print(f"  Ski: {len(raw['ways'])} Pistenwege, {len(raw['rels'])} Pistenrelationen, "
          f"{len(raw['areas'])} Skigebietsflächen in {time.time() - t0:.0f}s", flush=True)
    return raw


def difficulty(v: str | None) -> str | None:
    """OSM ``piste:difficulty`` as one of the known values, else None (unknown)."""
    v = (v or "").strip().lower()
    return v if v in PISTE_DIFFICULTIES else None


def _name(t: dict[str, str]) -> str | None:
    return t.get("piste:name") or t.get("name")


def _ref(t: dict[str, str]) -> str | None:
    return t.get("piste:ref") or t.get("ref")


def build_pistes(raw: dict) -> list[dict]:
    """Group the piste ways into pistes (pure, tested).

    A piste is a ``route=piste`` relation (its downhill member ways), otherwise the connected
    ways with the same name/ref and difficulty; unnamed ways without relation stay single.
    Name, ref, difficulty: from the way, else from the relation (only if the way has none).
    """
    ways = {w["id"]: w for w in raw["ways"]}
    rel_of: dict[int, dict] = {}
    for r in sorted(raw["rels"], key=lambda r: r["id"]):
        for wid in r["w"]:
            if wid in ways and wid not in rel_of:
                rel_of[wid] = r

    def eff(w: dict) -> tuple[str | None, str | None, str | None]:
        t = w["t"]
        r = rel_of.get(w["id"], {}).get("t", {})
        return (
            _name(t) or _name(r),
            _ref(t) or _ref(r),
            difficulty(t.get("piste:difficulty")) or difficulty(r.get("piste:difficulty")),
        )

    groups: dict[Any, list[dict]] = defaultdict(list)
    loose: list[dict] = []
    for w in raw["ways"]:
        r = rel_of.get(w["id"])
        name, ref, dif = eff(w)
        if r is not None:
            groups[("r", r["id"], dif)].append(w)
        elif name or ref:
            loose.append(w)
        else:
            groups[("w", w["id"])].append(w)
    # named ways without relation: connected components per (name, ref, difficulty)
    by_key: dict[tuple, list[dict]] = defaultdict(list)
    for w in loose:
        by_key[eff(w)].append(w)
    for key, ws in by_key.items():
        for comp in _components(ws):
            groups[("n", key, min(x["id"] for x in comp))] = comp

    out: list[dict] = []
    for key, ws in sorted(groups.items(), key=lambda kv: min(w["id"] for w in kv[1])):
        ws = sorted(ws, key=lambda w: w["id"])
        name, ref, dif = eff(ws[0])
        t0 = ws[0]["t"]
        rel = rel_of.get(ws[0]["id"]) if key[0] == "r" else None
        rec: dict[str, Any] = {
            "id": f"p{ws[0]['id']}",
            "dif": dif,
            "lines": [w["c"] for w in ws],
            "osm": f"relation/{rel['id']}" if rel else f"way/{ws[0]['id']}",
            "ways": len(ws),
        }
        if name:
            rec["n"] = name
        if ref:
            rec["ref"] = ref
        groom = t0.get("piste:grooming") or (rel or {}).get("t", {}).get("piste:grooming")
        if groom:
            rec["groom"] = groom
        out.append(rec)
    return out


def _components(ws: list[dict]) -> list[list[dict]]:
    """Ways that share a node."""
    parent = list(range(len(ws)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    seen: dict[int, int] = {}
    for i, w in enumerate(ws):
        for n in w["n"]:
            if n in seen:
                a, b = find(i), find(seen[n])
                if a != b:
                    parent[a] = b
            else:
                seen[n] = i
    comps: dict[int, list[dict]] = defaultdict(list)
    for i, w in enumerate(ws):
        comps[find(i)].append(w)
    return list(comps.values())


def build_areas(raw: dict) -> list[dict]:
    """Ski area polygons, simplified; name only if tagged."""
    out = []
    for a in sorted(raw["areas"], key=lambda a: a["osm"]):
        polys = []
        for poly in a["p"]:
            rings = [simplify_lonlat(r, AREA_TOL_M) for r in poly]
            rings = [r for r in rings if len(r) >= 4]
            if rings and len(rings[0]) >= 4:
                polys.append(rings)
        if not polys:
            continue
        rec: dict[str, Any] = {"osm": a["osm"], "polys": polys}
        if a["t"].get("name"):
            rec["n"] = a["t"]["name"]
        for key, src in (("web", "website"), ("op", "operator")):
            v = a["t"].get(src)
            if v and (key != "web" or v.startswith(("http://", "https://"))):
                rec[key] = v
        out.append(rec)
    return out


# ---------------------------------------------------------------------------------------------
# 2. swisstopo: ski touring and snowshoe routes
# ---------------------------------------------------------------------------------------------


def download(url: str, dest: Path, refresh: bool = False) -> dict:
    """Download once into the cache (User-Agent of the pipeline); returns stored metadata."""
    meta_path = dest.with_suffix(dest.suffix + ".meta.json")
    if dest.exists() and meta_path.exists() and not refresh:
        return json.loads(meta_path.read_text(encoding="utf-8"))
    import os

    if os.environ.get("WANDER_OFFLINE") == "1":
        raise RuntimeError(f"offline, not cached: {url}")
    import datetime as dt

    import requests

    dest.parent.mkdir(parents=True, exist_ok=True)
    with requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=300, stream=True) as r:
        r.raise_for_status()
        tmp = dest.with_suffix(dest.suffix + ".part")
        with tmp.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
        tmp.replace(dest)
        meta = {"url": url, "last_modified": r.headers.get("Last-Modified"),
                "retrieved": dt.date.today().isoformat(), "bytes": dest.stat().st_size}
    meta_path.write_text(json.dumps(meta), encoding="utf-8")
    time.sleep(DOWNLOAD_PAUSE_S)
    return meta


def parse_gpkg_geom(blob: bytes) -> list[list[Coord]]:
    """GeoPackage binary → list of lines (x, y); LineString / MultiLineString, Z/M dropped."""
    if blob[:2] != b"GP":
        raise ValueError("not a GeoPackage geometry")
    flags = blob[3]
    env = (flags >> 1) & 7
    off = 8 + (0, 32, 48, 48, 64)[env]
    lines, _ = _wkb(blob, off)
    return lines


def _wkb(b: bytes, off: int) -> tuple[list[list[Coord]], int]:
    bo = "<" if b[off] == 1 else ">"
    (gt,) = struct.unpack_from(bo + "I", b, off + 1)
    off += 5
    base = gt % 1000
    dims = {0: 2, 1: 3, 2: 3, 3: 4}[gt // 1000]
    if base == 2:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        vals = struct.unpack_from(bo + f"{n * dims}d", b, off)
        off += 8 * n * dims
        return [[(vals[i * dims], vals[i * dims + 1]) for i in range(n)]], off
    if base == 5:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        out: list[list[Coord]] = []
        for _ in range(n):
            ls, off = _wkb(b, off)
            out.extend(ls)
        return out, off
    raise ValueError(f"unsupported WKB type {gt}")


def read_gpkg(path: Path) -> list[dict]:
    """All rows of the (single) feature table with the geometry parsed (LV95 coordinates)."""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        (table,) = con.execute(
            "select table_name from gpkg_contents where data_type='features'").fetchone()
        (gcol,) = con.execute(
            "select column_name from gpkg_geometry_columns where table_name=?", (table,)
        ).fetchone()
        cur = con.execute(f'select * from "{table}"')
        cols = [d[0] for d in cur.description]
        rows = []
        for row in cur:
            rec = dict(zip(cols, row, strict=True))
            g = rec.pop(gcol)
            rec["lines"] = parse_gpkg_geom(g) if g else []
            rows.append(rec)
        return rows
    finally:
        con.close()


def read_tour_zip(zpath: Path) -> dict[str, list[dict]]:
    """``*_network_2056.gpkg`` and ``*_routes_2056.gpkg`` from one swisstopo zip."""
    out: dict[str, list[dict]] = {}
    with zipfile.ZipFile(zpath) as z, tempfile.TemporaryDirectory() as td:
        for name in z.namelist():
            if not name.endswith(".gpkg"):
                continue
            kind = "network" if "_network_" in name else "routes" if "_routes_" in name else None
            if kind is None:
                continue
            p = Path(td) / Path(name).name
            p.write_bytes(z.read(name))
            out[kind] = read_gpkg(p)
    return out


# swisstopo attribute codes (attribute_schneesport_vector.pdf, swisstopo 8.11.2024)
ACCESS = {1: "foot", 2: "care"}  # 1 Nur zu Fuss, 2 Erhöhte Vorsicht; 0 Standard-Tourengelände
DIRECTION = {1: "up", 2: "down", 10: "up_start", 20: "down_start"}  # 0 beide Richtungen


def _key(c: Coord) -> tuple[int, int]:
    """Vertex key in LV95 at 0.1 m (network and routes share their vertices)."""
    return round(c[0] * 10), round(c[1] * 10)


def match_routes(segments: list[list[list[Coord]]], routes: list[list[list[Coord]]]
                 ) -> list[list[int]]:
    """For each network segment the indices of the routes running along it (pure, tested).

    A route runs along a segment when they share at least ``MATCH_MIN_SHARED`` vertices (all of
    them for a two-point segment) – both come from the same edited network."""
    owner: dict[tuple[int, int], list[int]] = defaultdict(list)
    for si, lines in enumerate(segments):
        for c in {_key(c) for ln in lines for c in ln}:
            owner[c].append(si)
    seg_size = [len({_key(c) for ln in lines for c in ln}) for lines in segments]
    hits: list[set[int]] = [set() for _ in segments]
    for ri, lines in enumerate(routes):
        count: dict[int, int] = defaultdict(int)
        for c in {_key(c) for ln in lines for c in ln}:
            for si in owner.get(c, ()):
                count[si] += 1
        for si, k in count.items():
            if k >= min(MATCH_MIN_SHARED, seg_size[si]):
                hits[si].add(ri)
    return [sorted(h) for h in hits]


def _int(v: Any) -> int | None:
    try:
        x = int(float(v))
    except (TypeError, ValueError):
        return None
    return x


def route_record(row: dict, kind: str) -> dict[str, Any] | None:
    """A described route (SAC route ID or difficulty); rows "Keine Routeninfo" → None."""
    if row.get("sacid") is None and row.get("difficulty_de") is None:
        return None
    rec: dict[str, Any] = {"k": kind}
    put = rec.__setitem__
    name = row.get("name_de") or row.get("name")
    if name and name != "Keine Routeninfo verfügbar":
        put("n", name)
    if row.get("target_name"):
        put("t", row["target_name"])
    ta = _int(row.get("target_altitude"))
    if ta:
        put("tz", ta)
    dif = row.get("difficulty_de")
    if dif and dif != "unbekannt":
        put("dif", dif)
    for key, src in (("up", "ascent_altitude"), ("dn", "descent_altitude"),
                     ("upt", "ascent_time"), ("dnt", "descent_time")):
        v = _int(row.get(src))
        if v is not None and v > 0:
            put(key, v)
    url = row.get("url_sac_de")
    if url and url.startswith("https://"):
        put("url", url)
    if row.get("route_uuid"):
        put("uuid", row["route_uuid"].strip("{}"))
    return rec


def build_tours(ski: dict[str, list[dict]], snow: dict[str, list[dict]],
                to_wgs: Callable[[float, float], Coord]) -> tuple[list[dict], list[dict]]:
    """Network segments (lon/lat) with the routes along them, and the route records.

    Only routes with source ``swisstopo_sac`` are kept (the few routes from other publishers
    abroad stay out); a segment used only by such routes is dropped too. Segments shared by ski
    and snowshoe routes (``ski_snowshoe_tour``) appear in both files and are taken once."""
    routes: list[dict] = []
    route_lines: list[list[list[Coord]]] = []
    foreign: list[list[list[Coord]]] = []
    for kind, data in (("ski", ski), ("snowshoe", snow)):
        for row in data.get("routes", []):
            if row.get("source") not in (None, "swisstopo_sac"):
                foreign.append(row["lines"])
                continue
            rec = route_record(row, kind)
            if rec is None or not row["lines"]:
                continue
            routes.append(rec)
            route_lines.append(row["lines"])
    segs: list[dict] = list(ski.get("network", []))
    for row in snow.get("network", []):
        if row.get("discipline") == "ski_snowshoe_tour":
            continue  # already in the ski network
        segs.append(row)
    seg_lines = [s["lines"] for s in segs]
    hits = match_routes(seg_lines, route_lines)
    foreign_hits = match_routes(seg_lines, foreign) if foreign else [[] for _ in segs]

    out_segs: list[dict] = []
    for s, h, fh in zip(segs, hits, foreign_hits, strict=True):
        if not h and fh:
            continue
        disc = s.get("discipline")
        props: dict[str, Any] = {
            "k": {"ski_tour": "s", "snowshoe_tour": "w", "ski_snowshoe_tour": "b"}.get(disc, "s"),
        }
        acc = ACCESS.get(_int(s.get("access")) or 0)
        if acc:
            props["a"] = acc
        d = DIRECTION.get(_int(s.get("direction")) or 0)
        if d:
            props["dir"] = d
        if h:
            # ",3,17," – string so that MapLibre filters can test membership with "in"
            props["r"] = "," + ",".join(map(str, h)) + ","
        lines = []
        for ln in s["lines"]:
            simp = simplify_xy(ln, TOUR_TOL_M)
            if len(simp) >= 2:
                lines.append([to_wgs(*c) for c in simp])
        if lines:
            out_segs.append({"props": props, "lines": lines})
    for rec, lines in zip(routes, route_lines, strict=True):
        wgs = [to_wgs(*c) for ln in lines for c in ln]
        rec["len"] = round(sum(_lv_len(ln) for ln in lines))
        xs = [c[0] for c in wgs]
        ys = [c[1] for c in wgs]
        rec["bb"] = [round(min(xs), 5), round(min(ys), 5), round(max(xs), 5), round(max(ys), 5)]
        rec["_samples"] = sample_points([to_wgs(*c) for ln in lines for c in ln], HEIGHT_SAMPLES)
    return out_segs, routes


def _lv_len(ln: Sequence[Coord]) -> float:
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in itertools.pairwise(ln))


def lv95_to_wgs84() -> Callable[[float, float], Coord]:
    from pyproj import Transformer

    tr = Transformer.from_crs(2056, 4326, always_xy=True)

    def f(x: float, y: float) -> Coord:
        lon, lat = tr.transform(x, y)
        return round(lon, 5), round(lat, 5)

    return f


# ---------------------------------------------------------------------------------------------
# 3. heights and output
# ---------------------------------------------------------------------------------------------


def assign_heights(items: list[dict], points_of: Callable[[dict], list[Coord]],
                   heights_fn: Callable[[list[Coord]], list[float | None]]) -> int:
    """Lowest/highest point (``z0``/``z1``) from the height model at the sampled points.

    Items whose points have no height at all keep no value ("ungeprüft" in the app)."""
    pts: list[Coord] = []
    spans: list[tuple[int, int]] = []
    for it in items:
        ps = points_of(it)
        spans.append((len(pts), len(pts) + len(ps)))
        pts.extend(ps)
    hs = heights_fn(pts) if pts else []
    n = 0
    for it, (a, b) in zip(items, spans, strict=True):
        vals = [h for h in hs[a:b] if h is not None]
        if vals:
            it["z0"], it["z1"] = round(min(vals)), round(max(vals))
            n += 1
    return n


def pistes_output(pistes: list[dict], areas: list[dict], osm_date: str | None,
                  retrieved: str) -> dict:
    feats = []
    recs = []
    for p in pistes:
        lines = [simplify_lonlat(ln, PISTE_TOL_M) for ln in p["lines"]]
        for ln in lines:
            feats.append({"type": "Feature",
                          "properties": {"id": p["id"], **({"d": p["dif"]} if p["dif"] else {})},
                          "geometry": {"type": "LineString", "coordinates": [_r(c) for c in ln]}})
        rec = {k: v for k, v in p.items() if k not in ("lines", "_samples") and v is not None}
        rec["len"] = round(sum(line_length_m(ln) for ln in p["lines"]))
        recs.append(rec)
    area_feats = []
    for i, a in enumerate(areas):
        props = {"id": f"a{i}", **({"n": a["n"]} if a.get("n") else {})}
        area_feats.append({"type": "Feature", "properties": props, "geometry": {
            "type": "MultiPolygon",
            "coordinates": [[[_r(c) for c in r] for r in poly] for poly in a["polys"]]}})
    return {
        "version": SKI_VERSION,
        "source": {
            "osm": "OpenStreetMap-Mitwirkende, ODbL 1.0 (Geofabrik-Auszug Schweiz)",
            "osm_date": osm_date,
            "heights": "swisstopo Höhenmodell (swissALTI3D/DHM25) an bis zu "
                       f"{HEIGHT_SAMPLES} Punkten je Piste",
            "retrieved": retrieved,
        },
        "pistes": recs,
        "areas": [{"id": f"a{i}", **{k: v for k, v in a.items() if k != "polys"}}
                  for i, a in enumerate(areas)],
        "geo": {"type": "FeatureCollection", "features": feats},
        "areaGeo": {"type": "FeatureCollection", "features": area_feats},
    }


def tours_output(segs: list[dict], routes: list[dict], meta: dict[str, dict],
                 retrieved: str) -> dict:
    feats = []
    for s in segs:
        for ln in s["lines"]:
            feats.append({"type": "Feature", "properties": s["props"],
                          "geometry": {"type": "LineString",
                                       "coordinates": [[c[0], c[1]] for c in ln]}})
    return {
        "version": SKI_VERSION,
        "source": {
            "tours": "swisstopo Skirouten und Schneeschuhrouten (mit dem SAC), "
                     "Opendata BY – Quellenangabe Pflicht",
            "ski_date": meta.get("ski", {}).get("last_modified"),
            "snowshoe_date": meta.get("snowshoe", {}).get("last_modified"),
            "heights": "swisstopo Höhenmodell (swissALTI3D/DHM25) an bis zu "
                       f"{HEIGHT_SAMPLES} Punkten je Route",
            "retrieved": retrieved,
        },
        "routes": [{k: v for k, v in r.items() if not k.startswith("_")} for r in routes],
        "geo": {"type": "FeatureCollection", "features": feats},
    }


def _write(path: Path, data: dict) -> int:
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path.stat().st_size


def main(argv: Iterable[str] | None = None) -> None:
    import datetime as dt

    from .lifts import fetch_heights
    from .osm_extract import pbf_checksum, pbf_timestamp

    args = list(sys.argv[1:] if argv is None else argv)
    refresh = "--refresh" in args
    today = dt.date.today().isoformat()

    # --- pistes and ski areas (OSM)
    raw = cached_osm_raw(pbf_checksum())
    pistes = build_pistes(raw)
    areas = build_areas(raw)
    for p in pistes:
        p["_samples"] = sample_points([c for ln in p["lines"] for c in ln], HEIGHT_SAMPLES)
    nz = assign_heights(pistes, lambda p: p["_samples"], fetch_heights)
    size = _write(PISTES_FILE, pistes_output(pistes, areas, pbf_timestamp() or None, today))
    by_dif: dict[str, int] = defaultdict(int)
    for p in pistes:
        by_dif[p["dif"] or "ungeprüft"] += 1
    print(f"  Ski: {len(pistes)} Pisten ({dict(by_dif)}), {nz} mit Höhen, {len(areas)} "
          f"Skigebiete, {size / 1024:.0f} KB → {PISTES_FILE.relative_to(DATA.parent)}")

    # --- ski touring and snowshoe routes (swisstopo)
    meta = {k: download(u, SKI_CACHE / Path(u).name, refresh) for k, u in TOUR_SOURCES.items()}
    ski = read_tour_zip(SKI_CACHE / Path(TOUR_SOURCES["ski"]).name)
    snow = read_tour_zip(SKI_CACHE / Path(TOUR_SOURCES["snowshoe"]).name)
    segs, routes = build_tours(ski, snow, lv95_to_wgs84())
    nz = assign_heights(routes, lambda r: r["_samples"], fetch_heights)
    size = _write(TOURS_FILE, tours_output(segs, routes, meta, today))
    nk = defaultdict(int)
    for r in routes:
        nk[r["k"]] += 1
    linked = sum(1 for s in segs if "r" in s["props"])
    print(f"  Ski: {len(segs)} Netzstücke ({linked} mit Route), {len(routes)} Routen "
          f"({dict(nk)}), {nz} mit Höhen, {size / 1024:.0f} KB → "
          f"{TOURS_FILE.relative_to(DATA.parent)}")


if __name__ == "__main__":
    main()
