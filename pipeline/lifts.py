"""Mountain transport for the map: aerial lifts, funiculars and rack railways (``data/lifts.json``).

Source: the same Geofabrik extract of OpenStreetMap as the routes (``pipeline/cache/osm``), read
once with pyosmium and cached per extract checksum. No Overpass queries: the extract is already
on disk, has a known data date and keeps all OSM-derived files on one data state.

What is taken (OSM tags, nothing estimated):

* ``aerialway=cable_car|gondola|chair_lift|mixed_lift|funitel`` – ways. Ski drag lifts, goods
  lifts and zip lines are left out (not transport for hikers).
* ``railway=funicular`` – ways; consecutive ways of one funicular are joined.
* rack railways: ``railway=rail|narrow_gauge`` ways with ``rack=*`` (not ``no``), grouped by the
  ``route=railway|train`` relation they belong to (name, operator from there).
* supports: nodes of a lift way tagged ``aerialway=pylon`` (``height`` only if tagged) and the
  stations (``aerialway=station`` nodes or station areas, railway stations/halts on the line).
* station heights: OSM ``ele`` if tagged, otherwise the swisstopo height model (profile service,
  ``distinct_points``, heights exactly at the station points; one bulk request per 4'000 points).

Run: ``python -m pipeline.lifts`` (≈ 1–2 min for the extract pass, then cached).
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import re
import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from .config import DATA, HTTP_CACHE_BULK, OSM_DIR, PBF_FILE, PROFILE_URL

LIFTS_VERSION = 1
OUT_FILE = DATA / "lifts.json"

AERIAL_KINDS = ("cable_car", "gondola", "chair_lift", "mixed_lift", "funitel")
KIND_LABEL = {
    "cable_car": "Luftseilbahn",
    "gondola": "Gondelbahn",
    "chair_lift": "Sesselbahn",
    "mixed_lift": "Kombibahn (Gondeln und Sessel)",
    "funitel": "Funitel",
    "funicular": "Standseilbahn",
    "rack": "Zahnradbahn",
}
RAIL_STOPS = {"station", "halt", "stop"}
ROUTE_TYPES = ("railway", "train", "funicular", "aerialway", "light_rail")
# a named station area/node counts for a lift end if it lies this close (metres)
STATION_NAME_RADIUS_M = 80.0
# heights from the profile service: max points per request (service limit 5000)
HEIGHT_BATCH = 4000

Coord = tuple[float, float]


def _m_per_deg(lat: float) -> tuple[float, float]:
    return 111_320.0 * math.cos(math.radians(lat)), 110_540.0


def dist_m(a: Coord, b: Coord) -> float:
    """Planar distance in metres (equirectangular, error < 0.1 % over a few km)."""
    kx, ky = _m_per_deg((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky)


def line_length_m(cs: list[Coord]) -> float:
    return sum(dist_m(a, b) for a, b in itertools.pairwise(cs))


def _num(v: str | None) -> float | None:
    """Plain number from an OSM value ("12", "12.5", "12 m"); anything else → None."""
    if not v:
        return None
    s = v.strip().lower().replace(",", ".")
    for unit in (" m", "m"):
        if s.endswith(unit):
            s = s[: -len(unit)].strip()
    try:
        x = float(s)
    except ValueError:
        return None
    return x if math.isfinite(x) else None


def parse_duration_min(v: str | None) -> float | None:
    """OSM ``duration``: minutes ("8"), "HH:MM", "HH:MM:SS" or ISO "PT8M" → minutes."""
    if not v:
        return None
    s = v.strip()
    if s.upper().startswith("PT"):
        mins = 0.0
        num = ""
        for ch in s[2:].upper():
            if ch.isdigit() or ch == ".":
                num += ch
                continue
            if not num:
                return None
            mins += float(num) * {"H": 60, "M": 1, "S": 1 / 60}.get(ch, math.nan)
            num = ""
        return round(mins, 1) if math.isfinite(mins) and mins > 0 else None
    parts = s.split(":")
    try:
        nums = [float(p) for p in parts]
    except ValueError:
        return None
    if len(nums) == 1:
        return nums[0] if nums[0] > 0 else None
    if len(nums) == 2:
        m = nums[0] * 60 + nums[1]
    elif len(nums) == 3:
        m = nums[0] * 60 + nums[1] + nums[2] / 60
    else:
        return None
    return round(m, 1) if m > 0 else None


# plausible travel speed along the mapped line (horizontal length / OSM duration), m/s: slow chair lifts and
# rack railways ≈ 1–3, gondolas ≈ 5–6, large cable cars ≈ 10–12; outside this range the value was misread
SPEED_MIN_MS = 0.5
SPEED_MAX_MS = 15.0


def plausible_duration(raw: str | None, length_m: float) -> float | None:
    """OSM duration checked against the line length (Jan 2026-12-13: "6:30" for a 1.7-km funicular is
    6 min 30 s, not 6 h 30). Read as tagged first; if the speed is implausible, read "a:b" as min:s and a
    plain number as seconds; still implausible (or no length) → None ("nicht erfasst")."""
    dur = parse_duration_min(raw)
    if dur is None or length_m <= 0:
        return None

    def ok(m: float) -> bool:
        return SPEED_MIN_MS <= length_m / (m * 60) <= SPEED_MAX_MS

    if ok(dur):
        return dur
    s = (raw or "").strip()
    if not s.upper().startswith("PT") and s.count(":") <= 1:
        alt = round(dur / 60, 1)
        if alt >= 0.5 and ok(alt):  # no ride shorter than 30 s
            return alt
    return None


_PTV2_NAME = re.compile(r"^[A-Za-z]{1,5}\s*\d*\s*:\s*(?:[\w.]+\s*:\s*)?(.+)$")


def clean_name(name: str | None) -> str | None:
    """Public-transport route names like "FUN: 2355: Beatenberg => Beatenbucht" → "Beatenberg – Beatenbucht"."""
    if not name:
        return name
    m = _PTV2_NAME.match(name.strip())
    n = m.group(1) if m else name.strip()
    n = re.sub(r"\s*(=>|->|<=>|<->|→)\s*", " – ", n)
    return n or name


def _rack(tags: dict[str, str]) -> bool:
    v = tags.get("rack")
    return bool(v) and v != "no"


def _lift_kind(tags: dict[str, str]) -> str | None:
    if tags.get("aerialway") in AERIAL_KINDS:
        return tags["aerialway"]
    if tags.get("railway") == "funicular":
        return "funicular"
    if tags.get("railway") in ("rail", "narrow_gauge") and _rack(tags):
        return "rack"
    return None


# ---------------------------------------------------------------------------------------------
# 1. raw pass over the extract
# ---------------------------------------------------------------------------------------------


def read_raw(path=PBF_FILE) -> dict:
    """One pyosmium pass: lift ways (with node ids, coordinates, tags), tagged nodes that can be
    stations or pylons, station areas, and route relations with their way members."""
    import osmium

    flt = osmium.filter.KeyFilter("aerialway", "railway", "route", "public_transport")
    fp = osmium.FileProcessor(str(path)).with_locations().with_filter(flt)
    nodes: dict[int, dict] = {}
    ways: list[dict] = []
    areas: list[dict] = []
    rels: list[dict] = []
    for obj in fp:
        tags = {t.k: t.v for t in obj.tags}
        if obj.is_node():
            aw = tags.get("aerialway")
            rw = tags.get("railway")
            if aw in ("pylon", "station") or rw in RAIL_STOPS or (
                tags.get("public_transport") in ("station", "stop_position")
                and (tags.get("aerialway") or tags.get("funicular") or tags.get("railway"))
            ):
                try:
                    loc = obj.location
                    nodes[obj.id] = {"c": (round(loc.lon, 6), round(loc.lat, 6)), "t": tags}
                except osmium.InvalidLocationError:
                    continue
        elif obj.is_way():
            kind = _lift_kind(tags)
            if kind is None and tags.get("aerialway") != "station":
                continue
            try:
                cs = [(round(n.lon, 6), round(n.lat, 6)) for n in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if kind is None:  # station area: centroid of its outline
                if len(cs) >= 3:
                    areas.append({
                        "c": (round(sum(c[0] for c in cs) / len(cs), 6),
                              round(sum(c[1] for c in cs) / len(cs), 6)),
                        "t": tags,
                    })
                continue
            if len(cs) >= 2:
                ways.append({"id": obj.id, "kind": kind, "t": tags,
                             "n": [n.ref for n in obj.nodes], "c": cs})
        elif obj.is_relation() and tags.get("route") in ROUTE_TYPES:
            rels.append({"id": obj.id, "t": tags,
                         "w": [m.ref for m in obj.members if m.type == "w"]})
    # station candidates are matched to the lift ends by distance in build_lifts
    return {"nodes": nodes, "ways": ways, "areas": areas, "rels": rels}


def cached_raw(checksum: str) -> dict:
    path = OSM_DIR / f"lifts_{checksum[:12]}_v{LIFTS_VERSION}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            raw = json.load(f)
        raw["nodes"] = {int(k): v for k, v in raw["nodes"].items()}
        return raw
    t0 = time.time()
    print("  Bahnen: lese OSM-Auszug …", flush=True)
    raw = read_raw()
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(raw, f, separators=(",", ":"))
    print(f"  Bahnen: {len(raw['ways'])} Wege, {len(raw['nodes'])} Knoten, "
          f"{len(raw['rels'])} Relationen in {time.time() - t0:.0f}s", flush=True)
    return raw


# ---------------------------------------------------------------------------------------------
# 2. build the lifts (pure, tested)
# ---------------------------------------------------------------------------------------------


@dataclass
class Station:
    name: str | None
    c: Coord
    ele: float | None = None
    ele_src: str | None = None  # "osm" | "swisstopo"
    osm: str | None = None


@dataclass
class Lift:
    id: str
    kind: str
    tags: dict[str, str]
    lines: list[list[Coord]]
    osm: list[str]
    # per line: vertex index → pylon height (m, None = not tagged); supports incl. both ends
    supports: list[dict[int, float | None]] = field(default_factory=list)
    tunnels: list[bool] = field(default_factory=list)
    stations: list[Station] = field(default_factory=list)
    rel: int | None = None  # OSM relation the name/operator came from (railway lines)


def components(ways: list[dict]) -> list[list[dict]]:
    """Ways that share any node (passing loops, stations, bridges split into several ways)."""
    parent: dict[Any, Any] = {}

    def find(x: Any) -> Any:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for w in ways:
        root = find(("w", w["id"]))
        for n in w["n"]:
            parent[find(("n", n))] = root
    groups: dict[Any, list[dict]] = defaultdict(list)
    for w in ways:
        groups[find(("w", w["id"]))].append(w)
    return sorted(groups.values(), key=lambda ws: min(w["id"] for w in ws))


TAG_KEYS = ("name", "operator", "ref", "website", "url", "opening_hours", "duration",
            "aerialway:capacity", "aerialway:occupancy", "aerialway:duration", "aerialway:heating",
            "aerialway:bubble", "wikidata", "rack", "access")


def merge_tags(ws: list[dict], rels: list[dict], rel_first: bool) -> dict[str, str]:
    """Tags of the lift: most common way value and the first relation that has the key.
    Railway lines take the relation first (line name, full operator name); aerial lifts the way."""
    out: dict[str, str] = {}
    for k in TAG_KEYS:
        vals = [w["t"][k] for w in ws if w["t"].get(k)]
        way_v = max(sorted(set(vals)), key=vals.count) if vals else None
        rel_v = next((r["t"][k] for r in rels if r["t"].get(k)), None)
        if k in ("rack", "access"):
            rel_v = None  # infrastructure tags: only from the ways
        v = (rel_v or way_v) if rel_first else (way_v or rel_v)
        if v:
            out[k] = v
    return out


def _nearest_name(c: Coord, cands: list[tuple[Coord, dict]], radius: float) -> str | None:
    best: tuple[float, str] | None = None
    for cc, t in cands:
        if not t.get("name"):
            continue
        d = dist_m(c, cc)
        if d <= radius and (best is None or d < best[0]):
            best = (d, t["name"])
    return best[1] if best else None


def _usable(w: dict) -> bool:
    t = w["t"]
    if t.get("disused") == "yes" or t.get("abandoned") or t.get("razed"):
        return False
    # depot and siding tracks of rack railways are not part of the line
    return not (w["kind"] == "rack" and t.get("service") in ("yard", "siding", "spur", "crossover"))


def build_lifts(raw: dict) -> list[Lift]:
    nodes: dict[int, dict] = raw["nodes"]
    ways = [w for w in raw["ways"] if _usable(w)]
    by_way = {w["id"]: w for w in ways}
    rel_of: dict[int, list[dict]] = defaultdict(list)
    for r in sorted(raw["rels"], key=lambda r: r["id"]):
        for wid in r["w"]:
            if wid in by_way and r not in rel_of[wid]:
                rel_of[wid].append(r)
    cands: list[tuple[Coord, dict]] = [
        (tuple(n["c"]), n["t"]) for n in nodes.values()
        if n["t"].get("aerialway") == "station" or n["t"].get("railway") in RAIL_STOPS
        or n["t"].get("public_transport") == "station"
    ] + [(tuple(a["c"]), a["t"]) for a in raw["areas"]]

    lifts: list[Lift] = []
    # aerial lifts: one lift per way (each section of a lift is its own way in OSM)
    for w in ways:
        if w["kind"] in AERIAL_KINDS:
            lifts.append(_aerial_lift(w, nodes, rel_of.get(w["id"], []), cands))

    # funiculars: connected ways (passing loop, bridges) form one funicular
    for ws in components([w for w in ways if w["kind"] == "funicular"]):
        rels = _rels(ws, rel_of, prefer="funicular")
        lifts.append(_rail_lift("funicular", ws, nodes, rels, cands))

    # rack railways: connected rack sections, joined when they belong to the same line
    # (relation route=railway, else the line ref of route=train) and the same operator
    lines: dict[tuple[str, str], list[dict]] = defaultdict(list)
    loose: list[list[dict]] = []
    for ws in components([w for w in ways if w["kind"] == "rack"]):
        rels = _rels(ws, rel_of, prefer="railway")
        label = _line_label(rels)
        op = merge_tags(ws, [], rel_first=False).get("operator", "")
        if label:
            lines[(label, op)].extend(ws)
        else:
            loose.append(ws)
    groups = list(lines.values())
    for ws in loose:  # a short section without relation: to the nearest line of its operator
        op = merge_tags(ws, [], rel_first=False).get("operator", "")
        near = [g for (lab, gop), g in lines.items() if op and gop == op
                and _gap_m(ws, g) <= RACK_JOIN_M]
        if near:
            min(near, key=lambda g: _gap_m(ws, g)).extend(ws)
        else:
            groups.append(ws)
    for ws in groups:
        rels = _rels(ws, rel_of, prefer="railway")
        lf = _rail_lift("rack", ws, nodes, rels, cands)
        if sum(line_length_m(ln) for ln in lf.lines) >= MIN_RACK_M:
            lifts.append(lf)
    return lifts


RACK_JOIN_M = 500.0
# a funicular end counts as its own station only this far from a mapped stop
FUNI_END_M = 150.0
MIN_RACK_M = 200.0


def _rels(ws: list[dict], rel_of: dict, prefer: str) -> list[dict]:
    """Relations of these ways, most shared first, the preferred route type before others."""
    cnt: dict[int, int] = defaultdict(int)
    rel: dict[int, dict] = {}
    for w in ws:
        for r in rel_of.get(w["id"], []):
            cnt[r["id"]] += 1
            rel[r["id"]] = r
    return sorted(rel.values(), key=lambda r: (r["t"].get("route") != prefer or not r["t"].get("name"),
                                               -cnt[r["id"]], r["id"]))


def _line_label(rels: list[dict]) -> str | None:
    for r in rels:
        if r["t"].get("route") == "railway" and r["t"].get("name"):
            return "railway:" + r["t"]["name"]
    for r in rels:
        ref = r["t"].get("ref") or (r["t"].get("name") or "").split(":")[0].strip()
        if ref:
            return "train:" + ref
    return None


def _gap_m(a: list[dict], b: list[dict]) -> float:
    pa = [c for w in a for c in (w["c"][0], w["c"][-1])]
    pb = [c for w in b for c in w["c"]]
    return min(dist_m(tuple(x), tuple(y)) for x in pa for y in pb)


def _station(t: dict[str, str], c: Coord, osm: str | None, name: str | None = None) -> Station:
    ele = _num(t.get("ele"))
    return Station(name or t.get("name"), c, ele, "osm" if ele is not None else None, osm)


def _aerial_lift(w: dict, nodes: dict, rels: list[dict], cands: list) -> Lift:
    cs = [tuple(c) for c in w["c"]]
    last = len(cs) - 1
    sup: dict[int, float | None] = {0: None, last: None}
    stations: list[Station] = []
    for i, nid in enumerate(w["n"]):
        t = nodes.get(nid, {}).get("t", {})
        if 0 < i < last and t.get("aerialway") == "pylon":
            sup[i] = _num(t.get("height"))
        elif 0 < i < last and t.get("aerialway") == "station":
            sup[i] = None
            stations.append(_station(t, cs[i], f"node/{nid}"))
    for i in (0, last):
        nid = w["n"][i]
        t = nodes.get(nid, {}).get("t", {})
        if t.get("aerialway") == "station":
            st = _station(t, cs[i], f"node/{nid}",
                          t.get("name") or _nearest_name(cs[i], cands, STATION_NAME_RADIUS_M))
        else:
            st = _station(t, cs[i], None, _nearest_name(cs[i], cands, STATION_NAME_RADIUS_M))
        stations.insert(0, st) if i == 0 else stations.append(st)
    tags = merge_tags([w], rels, rel_first=False)
    return Lift(f"w{w['id']}", w["kind"], tags, [cs], [f"way/{w['id']}"], [sup],
                [w["t"].get("tunnel", "no") != "no"], stations)


def _rail_lift(kind: str, ws: list[dict], nodes: dict, rels: list[dict], cands: list) -> Lift:
    ws = sorted(ws, key=lambda w: w["id"])
    tags = merge_tags(ws, rels, rel_first=True)
    lines = [[tuple(c) for c in w["c"]] for w in ws]
    tunnels = [w["t"].get("tunnel", "no") != "no" for w in ws]
    # stations: stop nodes on the line, one per name
    seen: dict[str, Station] = {}
    for w in ws:
        for nid, c in zip(w["n"], w["c"], strict=False):
            t = nodes.get(nid, {}).get("t", {})
            if t.get("railway") in RAIL_STOPS or t.get("public_transport") in ("stop_position",
                                                                                "station"):
                key = t.get("name") or f"{c[0]:.4f},{c[1]:.4f}"
                seen.setdefault(key, _station(t, tuple(c), f"node/{nid}"))
    stations = list(seen.values())
    if kind == "funicular":
        # the two ends of the line (degree-1 nodes) are stations unless a stop node is there
        deg: dict[int, int] = defaultdict(int)
        pos: dict[int, Coord] = {}
        for w in ws:
            for nid, c in ((w["n"][0], w["c"][0]), (w["n"][-1], w["c"][-1])):
                deg[nid] += 1
                pos[nid] = tuple(c)
        ends = [] if len(stations) >= 2 else sorted(n for n, d in deg.items() if d == 1)
        for nid in ends:
            c = pos[nid]
            if all(dist_m(c, s.c) > FUNI_END_M for s in stations):
                t = nodes.get(nid, {}).get("t", {})
                stations.append(_station(t, c, None, _nearest_name(c, cands, STATION_NAME_RADIUS_M)))
    src_rel = next((r["id"] for r in rels if r["t"].get("name") == tags.get("name")), None)
    return Lift(f"w{ws[0]['id']}", kind, tags, lines, [f"way/{w['id']}" for w in ws],
                [{} for _ in ws], tunnels, stations, src_rel)


# ---------------------------------------------------------------------------------------------
# 3. heights and output
# ---------------------------------------------------------------------------------------------


def fetch_heights(points: list[Coord]) -> list[float | None]:
    """swisstopo height model (COMB: swissALTI3D, else DHM25) exactly at the given points."""
    from .elevation import COLUMN, to_lv95
    from .http_cache import cached_post_json

    out: list[float | None] = []
    for i in range(0, len(points), HEIGHT_BATCH):
        chunk = points[i: i + HEIGHT_BATCH]
        lv = [[round(x, 1), round(y, 1)] for x, y in map(to_lv95, chunk)]
        geom = {"type": "LineString", "coordinates": lv}
        body, _ = cached_post_json(
            PROFILE_URL, {"sr": "2056", "distinct_points": "true", "nb_points": len(lv)}, geom,
            cache_dir=HTTP_CACHE_BULK, compress=True, pause_s=1.0,
        )
        # the answer has one point per input point; match by position (≤ 1 m), never by guess
        res: list[float | None] = []
        j = 0
        for x, y in lv:
            h = None
            for k in range(j, len(body)):
                p = body[k]
                if abs(p["easting"] - x) <= 1 and abs(p["northing"] - y) <= 1:
                    v = p.get("alts", {}).get(COLUMN)
                    h = float(v) if v is not None else None
                    j = k + 1
                    break
            res.append(h)
        out.extend(res)
    return out


def _r(c: Coord) -> list[float]:
    return [round(c[0], 5), round(c[1], 5)]


def lift_record(lf: Lift) -> dict[str, Any]:
    t = lf.tags
    rec: dict[str, Any] = {"id": lf.id, "k": lf.kind}
    put = rec.__setitem__
    for key, src in (("n", "name"), ("op", "operator"), ("ref", "ref"), ("oh", "opening_hours"),
                     ("wd", "wikidata")):
        if t.get(src):
            put(key, clean_name(t[src]) if key == "n" else t[src])
    web = t.get("website") or t.get("url")
    if web and web.startswith(("http://", "https://")):
        put("web", web)
    length = sum(line_length_m(ln) for ln in lf.lines)
    dur = plausible_duration(t.get("duration") or t.get("aerialway:duration"), length)
    if dur is not None:
        put("dur", dur)
    cap = _num(t.get("aerialway:capacity"))
    if cap is not None and cap > 0:
        put("cap", int(cap))
    occ = _num(t.get("aerialway:occupancy"))
    if occ is not None and occ > 0:
        put("occ", int(occ))
    if lf.kind == "rack" and t.get("rack") not in (None, "yes"):
        put("rack", t["rack"])
    put("len", round(sum(line_length_m(ln) for ln in lf.lines)))
    # link target: the line relation if the name came from one, else the (first) way
    put("osm", f"relation/{lf.rel}" if lf.rel else lf.osm[0])
    if lf.tags.get("access") in ("private", "no"):
        put("priv", 1)
    put("st", [
        {k: v for k, v in (("n", s.name), ("c", _r(s.c)),
                           ("z", round(s.ele) if s.ele is not None else None),
                           ("zs", s.ele_src), ("osm", s.osm)) if v is not None}
        for s in lf.stations
    ])
    return rec


def features(lf: Lift) -> list[dict]:
    """Line features only; the app builds station and pylon points from them and the records.

    Aerial lifts carry their supports by vertex index: ``py`` pylons, ``ms`` mid stations
    (ends are always supports), ``h`` pylon heights where tagged. Between supports the cable is
    drawn straight (DECISIONS Nr. 75)."""
    out = []
    for li, line in enumerate(lf.lines):
        props: dict[str, Any] = {"id": lf.id, "k": lf.kind}
        if lf.tunnels[li]:
            props["tun"] = 1
        if lf.kind in AERIAL_KINDS:
            sup = lf.supports[li]
            mids = _station_idx(lf, line) - {0, len(line) - 1}
            props["py"] = sorted(i for i in sup if 0 < i < len(line) - 1 and i not in mids)
            if mids:
                props["ms"] = sorted(mids)
            hs = {str(i): h for i, h in sup.items() if h is not None}
            if hs:
                props["h"] = hs
        out.append({"type": "Feature", "properties": props,
                    "geometry": {"type": "LineString", "coordinates": [_r(c) for c in line]}})
    return out


def _station_idx(lf: Lift, line: list[Coord]) -> set[int]:
    pos = {s.c for s in lf.stations}
    return {i for i, c in enumerate(line) if c in pos}


def assign_heights(lifts: list[Lift], heights_fn=fetch_heights) -> int:
    """Fill missing station heights from the height model; returns how many were looked up."""
    todo = [s for lf in lifts for s in lf.stations if s.ele is None]
    if not todo:
        return 0
    hs = heights_fn([s.c for s in todo])
    n = 0
    for s, h in zip(todo, hs, strict=True):
        if h is not None:
            s.ele, s.ele_src = h, "swisstopo"
            n += 1
    return n


def build_output(lifts: list[Lift], data_date: str | None, retrieved: str) -> dict:
    lifts = sorted(lifts, key=lambda lf: lf.id)
    fs = [f for lf in lifts for f in features(lf)]
    return {
        "version": LIFTS_VERSION,
        "source": {
            "osm": "OpenStreetMap-Mitwirkende, ODbL 1.0 (Geofabrik-Auszug Schweiz)",
            "osm_date": data_date,
            "heights": "Stationshöhen: OSM ele, sonst swisstopo Höhenmodell (swissALTI3D/DHM25)",
            "retrieved": retrieved,
        },
        "kinds": KIND_LABEL,
        "lifts": [lift_record(lf) for lf in lifts],
        "geo": {"type": "FeatureCollection", "features": fs},
    }


def main() -> None:
    import datetime as dt

    from .osm_extract import pbf_checksum, pbf_timestamp

    raw = cached_raw(pbf_checksum())
    lifts = build_lifts(raw)
    n = assign_heights(lifts)
    out = build_output(lifts, pbf_timestamp() or None, dt.date.today().isoformat())
    OUT_FILE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    by_kind: dict[str, int] = defaultdict(int)
    for lf in lifts:
        by_kind[lf.kind] += 1
    print(f"  Bahnen: {len(lifts)} ({dict(by_kind)}), {n} Stationshöhen aus dem Höhenmodell, "
          f"{OUT_FILE.stat().st_size / 1024:.0f} KB → {OUT_FILE.relative_to(DATA.parent)}")


if __name__ == "__main__":
    main()
