"""Huts, inns and restaurants for the map: where can I sleep, where do I get food (``data/huts.json``).

Source: the same Geofabrik extract of OpenStreetMap as everything else (``pipeline/cache/osm``),
read once with pyosmium and cached per extract checksum. No Overpass queries. "In Wegnähe" is
measured against the signed Swiss hiking network (swissTLM3D Wanderwege, ``data/trailgraph``).

Three map categories (DECISIONS Nr. 103), only from tags – nothing estimated:

* ``stay`` – sleep and (usually) eat: ``tourism=alpine_hut`` (staffed mountain hut, everywhere),
  ``tourism=hotel|guest_house|hostel`` (only near the hiking network, ``NEAR_M``)
* ``food`` – food only: ``amenity=restaurant|cafe|biergarten`` near the network; ``fast_food`` only
  near the network at ``FAST_FOOD_MIN_ELE`` or higher (mountain kiosks, buvettes – not the
  burger shop in town)
* ``bare`` – unstaffed, no food, no staff: ``tourism=wilderness_hut`` and
  ``amenity=shelter`` + ``shelter_type=basic_hut`` (bivouacs, everywhere)

Per place the app gets: position, category, OSM type, name, ``ele`` (OSM; else the height of the
hiking network next to it, marked as such, only within ``TRAIL_ELE_M``), places to sleep
(``capacity``/``beds``), food tags (``food``, ``breakfast``, ``dinner``, restaurant on the same
object), opening-hours tags, website, phone, reservation and access. A restaurant with the same name
next to a hut (node in the hut building) is folded into the hut.

Run: ``python -m pipeline.huts`` (≈ 1–2 min for the extract pass, then cached; ``--force`` reads
the extract again).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import re
import sys
import time
from pathlib import Path
from typing import Any

from .config import DATA, OSM_DIR, PBF_FILE

HUTS_VERSION = 1
OUT_FILE = DATA / "huts.json"
GRAPH_DIR = DATA / "trailgraph"
# hotels, guest houses, restaurants: only this close to the signed hiking network (metres)
NEAR_M = 150.0
# fast food only from this height of the network next to it (mountain kiosks, buvettes)
FAST_FOOD_MIN_ELE = 1000.0
# the network's height stands in for a missing OSM ``ele`` only this close (metres)
TRAIL_ELE_M = 60.0
# same name within this distance = the same place (hut way + restaurant node)
MERGE_M = 80.0
# densify network lines to points at most this far apart before the distance grid (metres)
DENSIFY_M = 40.0
GRID_M = 200.0

STAY_TOURISM = ("alpine_hut", "hotel", "guest_house", "hostel")
FOOD_AMENITY = ("restaurant", "cafe", "biergarten", "fast_food")
KEEP = (
    "name", "ele", "capacity", "beds", "capacity:winter_room", "opening_hours",
    "opening_hours:kitchen", "seasonal", "check_date:opening_hours", "website", "contact:website",
    "reservation:website", "phone", "contact:phone", "food", "breakfast", "dinner", "restaurant",
    "reservation", "access", "fee", "operator", "self_catering", "kitchen",
)
NOT_PUBLIC = ("private", "no")

Coord = tuple[float, float]


def classify(tags: dict[str, str]) -> tuple[str, str] | None:
    """(category, type) of an OSM object, or None. Lodging wins over food on the same object."""
    t = tags.get
    tourism, amenity = t("tourism"), t("amenity")
    if tourism in STAY_TOURISM:
        return "stay", tourism
    if tourism == "wilderness_hut":
        return "bare", "wilderness_hut"
    if amenity == "shelter" and t("shelter_type") in ("basic_hut", "wilderness_hut"):
        return "bare", "basic_hut"
    if amenity in FOOD_AMENITY:
        return "food", amenity
    return None


def needs_network(typ: str) -> bool:
    """Huts and bivouacs are kept everywhere, everything else only near the hiking network."""
    return typ not in ("alpine_hut", "wilderness_hut", "basic_hut")


def _food_on_object(tags: dict[str, str]) -> bool:
    am = tags.get("amenity") or ""
    return any(a.strip() in ("restaurant", "cafe", "biergarten") for a in am.split(";")) or (
        tags.get("restaurant") == "yes"
    )


def food_state(cat: str, typ: str, tags: dict[str, str]) -> str:
    """Food as the tags say: ``yes``, ``no`` or ``hut`` (staffed hut by definition) / ``unknown``."""
    f = tags.get("food")
    if f == "no" or (cat == "bare" and f not in ("yes",)):
        return "no"
    if f == "yes" or tags.get("dinner") == "yes" or _food_on_object(tags) or cat == "food":
        return "yes"
    if typ == "alpine_hut":
        return "hut"
    if tags.get("breakfast") == "yes":
        return "breakfast"
    return "unknown"


def _int(v: str | None) -> int | None:
    m = re.match(r"^\s*(\d{1,4})\s*$", v or "")
    return int(m.group(1)) if m else None


def _ele(v: str | None) -> int | None:
    m = re.match(r"^\s*(-?\d{1,4}(?:[.,]\d+)?)\s*(m)?\s*$", v or "")
    return round(float(m.group(1).replace(",", "."))) if m else None


# ------------------------------------------------------------------------------------------
# distance to the signed hiking network
# ------------------------------------------------------------------------------------------


def _m_per_deg(lat: float) -> tuple[float, float]:
    return 111_320.0 * math.cos(math.radians(lat)), 110_540.0


class NetIndex:
    """Grid over densified points of the signed hiking network (categories 0–2), with heights."""

    def __init__(self, lines: list[list[tuple[float, float, float]]]):
        self.mx, self.my = _m_per_deg(46.8)
        self.grid: dict[tuple[int, int], list[tuple[float, float, float]]] = {}
        for pts in lines:
            for i, p in enumerate(pts):
                self._add(p)
                if i:
                    q = pts[i - 1]
                    d = math.hypot((p[0] - q[0]) * self.mx, (p[1] - q[1]) * self.my)
                    k = int(d // DENSIFY_M)
                    for j in range(1, k + 1):
                        f = j / (k + 1)
                        self._add((q[0] + (p[0] - q[0]) * f, q[1] + (p[1] - q[1]) * f,
                                   q[2] + (p[2] - q[2]) * f))

    def _add(self, p: tuple[float, float, float]) -> None:
        x, y = p[0] * self.mx, p[1] * self.my
        self.grid.setdefault((int(x // GRID_M), int(y // GRID_M)), []).append((x, y, p[2]))

    def nearest(self, lon: float, lat: float) -> tuple[float, float | None]:
        """(distance in m, height of that network point); (inf, None) if farther than one cell."""
        x, y = lon * self.mx, lat * self.my
        gx, gy = int(x // GRID_M), int(y // GRID_M)
        best, z = math.inf, None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for px, py, pz in self.grid.get((gx + dx, gy + dy), ()):
                    d = math.hypot(px - x, py - y)
                    if d < best:
                        best, z = d, pz
        return best, z


def read_network(graph_dir: Path = GRAPH_DIR) -> NetIndex:
    from .trailgraph import QUANT, decode_tile

    seen: set[int] = set()
    lines: list[list[tuple[float, float, float]]] = []
    for f in sorted((graph_dir / "t").glob("*.bin.gz")):
        _, _, edges = decode_tile(f.read_bytes())
        for e in edges:
            if e.id in seen or (e.attr & 3) == 3:  # 3 = not signed (OSM)
                continue
            seen.add(e.id)
            lines.append([(lo / QUANT, la / QUANT, z / 10) for lo, la, z in
                          zip(e.lon, e.lat, e.z_dm, strict=True)])
    return NetIndex(lines)


# ------------------------------------------------------------------------------------------
# extract pass
# ------------------------------------------------------------------------------------------


def read_raw(pbf: Path = PBF_FILE) -> list[dict[str, Any]]:
    import osmium

    filt = osmium.filter.TagFilter(
        *(("tourism", v) for v in (*STAY_TOURISM, "wilderness_hut")),
        *(("amenity", v) for v in (*FOOD_AMENITY, "shelter")),
    )
    fp = (osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY)
          .with_locations().with_filter(filt))
    out: list[dict[str, Any]] = []
    for obj in fp:
        tags = {t.k: t.v for t in obj.tags}
        if classify(tags) is None:
            continue
        if obj.is_node():
            if not obj.location.valid():
                continue
            lon, lat, oid = obj.location.lon, obj.location.lat, f"n{obj.id}"
        else:
            try:
                cs = [(nd.lon, nd.lat) for nd in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(cs) > 1 and cs[0] == cs[-1]:
                cs = cs[:-1]
            if not cs:
                continue
            lon, lat, oid = sum(c[0] for c in cs) / len(cs), sum(c[1] for c in cs) / len(cs), f"w{obj.id}"
        keep = {k: tags[k] for k in (*KEEP, "tourism", "amenity", "shelter_type") if k in tags}
        out.append({"id": oid, "lon": round(lon, 6), "lat": round(lat, 6), "t": keep})
    return out


def cached_raw(force: bool = False) -> list[dict[str, Any]]:
    from .osm_extract import pbf_checksum

    key = hashlib.sha256(json.dumps([HUTS_VERSION, KEEP]).encode()).hexdigest()[:12]
    path = OSM_DIR / f"huts_{pbf_checksum()[:12]}_{key}.json.gz"
    if path.exists() and not force:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    t0 = time.time()
    raw = read_raw()
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(raw, f)
    print(f"  Auszug gelesen: {len(raw)} Objekte in {time.time() - t0:.0f} s", flush=True)
    return raw


# ------------------------------------------------------------------------------------------
# records
# ------------------------------------------------------------------------------------------

_PRIO = {"stay": 0, "bare": 1, "food": 2}


def record(item: dict[str, Any], net: NetIndex | None) -> dict[str, Any] | None:
    """One map record, or None if the place is left out (too far from the network)."""
    tags = item["t"]
    ct = classify(tags)
    if ct is None:
        return None
    cat, typ = ct
    d, z = net.nearest(item["lon"], item["lat"]) if net else (math.inf, None)
    if needs_network(typ) and d > NEAR_M:
        return None
    if typ == "fast_food" and (z is None or z < FAST_FOOD_MIN_ELE):
        return None
    r: dict[str, Any] = {"id": item["id"], "x": item["lon"], "y": item["lat"], "c": cat, "t": typ}
    g = tags.get
    if g("name"):
        r["n"] = g("name")
    ele = _ele(g("ele"))
    if ele is not None:
        r["e"] = ele
    elif z is not None and d <= TRAIL_ELE_M:
        r["ez"] = round(z)  # height of the hiking network next to it (not of the house)
    cap = _int(g("capacity")) or _int(g("beds"))
    if cap:
        r["cap"] = cap
    win = _int(g("capacity:winter_room"))
    if win:
        r["win"] = win
    r["f"] = food_state(cat, typ, tags)
    for k, short in (("opening_hours", "oh"), ("opening_hours:kitchen", "ohk"),
                     ("seasonal", "s"), ("check_date:opening_hours", "cd")):
        if g(k):
            r[short] = g(k)
    web = g("website") or g("contact:website")
    if web:
        r["w"] = web
    if g("reservation:website") and g("reservation:website") != web:
        r["rw"] = g("reservation:website")
    tel = g("phone") or g("contact:phone")
    if tel:
        r["p"] = tel
    if g("reservation"):
        r["res"] = g("reservation")
    if g("access") in NOT_PUBLIC:
        r["priv"] = 1
    if g("fee"):
        r["fee"] = g("fee")
    if g("operator"):
        r["op"] = g("operator")
    return r


def _norm(name: str | None) -> str:
    return re.sub(r"[^a-zäöüéèàç0-9]", "", (name or "").lower())


def merge_same(recs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Fold records with the same name within ``MERGE_M`` into the one of the higher category
    (hut way + restaurant node): missing fields are filled, a restaurant makes the food "yes"."""
    mx, my = _m_per_deg(46.8)
    by_name: dict[str, list[dict[str, Any]]] = {}
    for r in recs:
        if r.get("n"):
            by_name.setdefault(_norm(r["n"]), []).append(r)
    drop: set[int] = set()
    for group in by_name.values():
        if len(group) < 2:
            continue
        group.sort(key=lambda r: (_PRIO[r["c"]], r["id"][0] != "w"))
        for i, keep in enumerate(group):
            if id(keep) in drop:
                continue
            for other in group[i + 1:]:
                if id(other) in drop:
                    continue
                d = math.hypot((other["x"] - keep["x"]) * mx, (other["y"] - keep["y"]) * my)
                if d > MERGE_M:
                    continue
                if keep["c"] == "bare" and other["c"] == "food":
                    continue  # a restaurant next to a bivouac is its own place
                for k, v in other.items():
                    if k not in keep and k not in ("id", "x", "y", "c", "t"):
                        keep[k] = v
                if other["c"] == "food" and keep["f"] in ("unknown", "hut", "breakfast"):
                    keep["f"] = "yes"
                drop.add(id(other))
    return [r for r in recs if id(r) not in drop]


def build(raw: list[dict[str, Any]], net: NetIndex | None) -> list[dict[str, Any]]:
    recs = [r for r in (record(it, net) for it in raw) if r]
    recs = merge_same(recs)
    recs.sort(key=lambda r: (_PRIO[r["c"]], r["id"]))
    return recs


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--force", action="store_true", help="Auszug neu lesen")
    args = ap.parse_args(argv)
    from .osm_extract import pbf_timestamp

    if not PBF_FILE.exists():
        print("OSM-Auszug fehlt (python -m pipeline.fetch_osm)", file=sys.stderr)
        return 1
    raw = cached_raw(args.force)
    t0 = time.time()
    net = read_network()
    print(f"  Wegnetz geladen in {time.time() - t0:.0f} s", flush=True)
    recs = build(raw, net)
    counts: dict[str, int] = {}
    for r in recs:
        counts[r["t"]] = counts.get(r["t"], 0) + 1
    out = {
        "version": HUTS_VERSION,
        "osm_timestamp": pbf_timestamp(),
        "attribution": "© OpenStreetMap-Mitwirkende (ODbL)",
        "near_m": NEAR_M,
        "huts": recs,
    }
    OUT_FILE.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  huts.json: {len(recs)} Orte {counts} ({OUT_FILE.stat().st_size / 1e6:.1f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
