"""Points of interest along the tracks from the OSM extract (huts, food, public transport).

Selection (OSM tags):
  hut         tourism=alpine_hut | tourism=wilderness_hut
  food        amenity=restaurant | amenity=cafe | amenity=biergarten
  station     railway=station | railway=halt | aerialway=station
  stop        highway=bus_stop | public_transport=platform+bus=yes (only near start/end)
  water       amenity=drinking_water
  viewpoint   tourism=viewpoint (only named ones)
  peak        natural=peak (only named ones) – with viewpoints the basis of the "Aussicht" filter
  waterfall   waterway=waterfall (nodes; only within ``WATERFALL_NEAR_M``, at most ``WATERFALL_PER_TRACK``)

A POI is attached to a route if it lies within ``NEAR_TRACK_M`` of the track (transport stops and
public car parks: within ``NEAR_END_M`` of start or end; car parks at most ``PARKING_PER_END`` per end). Ways (buildings) are reduced to the mean of their nodes.
"""

from __future__ import annotations

import gzip
import hashlib
import itertools
import json
import math
from dataclasses import asdict, dataclass

from .config import OSM_DIR, PBF_FILE
from .elevation import to_lv95
from .geo import Coord

POI_VERSION = 5  # bump when the selection changes (cache key); 3: public car parks; 4: waterfalls; 5: hours tags
NEAR_TRACK_M = 250.0
NEAR_END_M = 400.0
KEEP_TAGS = ("name", "ele", "website", "contact:website", "phone", "opening_hours", "operator",
             "capacity", "beds", "description", "contact:phone", "opening_hours:kitchen", "seasonal",
             "check_date:opening_hours", "wikipedia", "wikidata", "natural", "railway",
             "aerialway", "public_transport", "fee", "access", "parking", "park_ride")
PARKING_PER_END = 2  # nearest public car parks kept at start and at end
WATERFALL_NEAR_M = 200.0
WATERFALL_PER_TRACK = 5  # named first, then nearest
NO_PUBLIC_ACCESS = ("private", "no", "customers", "permit", "delivery", "agricultural", "forestry")


@dataclass
class Poi:
    osm_type: str  # "node" | "way"
    osm_id: int
    kind: str
    lon: float
    lat: float
    tags: dict[str, str]


def classify(tags: dict[str, str]) -> str | None:
    t = tags.get
    if t("tourism") in ("alpine_hut", "wilderness_hut"):
        return "hut"
    if t("amenity") in ("restaurant", "cafe", "biergarten"):
        return "food"
    if t("railway") in ("station", "halt") or t("aerialway") == "station":
        return "station"
    if t("highway") == "bus_stop" or (t("public_transport") == "platform" and t("bus") == "yes"):
        return "stop"
    if t("amenity") == "drinking_water":
        return "water"
    if t("tourism") == "viewpoint" and t("name"):
        return "viewpoint"
    if t("natural") == "peak" and t("name"):
        return "peak"
    if t("waterway") == "waterfall":
        return "waterfall"
    # public car parks only (no private, customer-only or permit parking)
    if t("amenity") == "parking" and t("access") not in NO_PUBLIC_ACCESS:
        return "parking"
    return None


def read_pois(box: tuple[float, float, float, float]) -> list[Poi]:
    import osmium

    w, s, e, n = box
    filt = osmium.filter.TagFilter(
        ("tourism", "alpine_hut"), ("tourism", "wilderness_hut"), ("tourism", "viewpoint"),
        ("amenity", "restaurant"), ("amenity", "cafe"), ("amenity", "biergarten"),
        ("amenity", "drinking_water"), ("railway", "station"), ("railway", "halt"),
        ("aerialway", "station"), ("highway", "bus_stop"), ("public_transport", "platform"),
        ("natural", "peak"), ("amenity", "parking"), ("waterway", "waterfall"),
    )
    fp = (
        osmium.FileProcessor(str(PBF_FILE), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(filt)
    )
    out: list[Poi] = []
    for obj in fp:
        tags = {t.k: t.v for t in obj.tags}
        kind = classify(tags)
        if kind is None:
            continue
        if obj.is_node():
            if not obj.location.valid():
                continue
            lon, lat = obj.location.lon, obj.location.lat
            typ = "node"
        else:
            try:
                cs = [(nd.lon, nd.lat) for nd in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if not cs:
                continue
            lon = sum(c[0] for c in cs) / len(cs)
            lat = sum(c[1] for c in cs) / len(cs)
            typ = "way"
        if not (w <= lon <= e and s <= lat <= n):
            continue
        out.append(Poi(typ, obj.id, kind, round(lon, 6), round(lat, 6),
                       {k: tags[k] for k in KEEP_TAGS if k in tags}))
    return out


def cached_pois(checksum: str, box: tuple[float, float, float, float]) -> list[Poi]:
    key = hashlib.sha256(json.dumps([POI_VERSION, [round(v, 3) for v in box]]).encode()).hexdigest()[:12]
    path = OSM_DIR / f"pois_{checksum[:12]}_{key}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return [Poi(**p) for p in json.load(f)]
    pois = read_pois(box)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump([asdict(p) for p in pois], f)
    print(f"  POI-Pass: {len(pois)} Objekte")
    return pois


class TrackIndex:
    """Grid index over densified LV95 track points for fast 'distance to track' queries."""

    CELL = 250.0

    def __init__(self, coords: list[Coord], step: float = 25.0) -> None:
        pts = [to_lv95(c) for c in coords]
        dense = [pts[0]]
        for (x0, y0), (x1, y1) in itertools.pairwise(pts):
            seg = math.hypot(x1 - x0, y1 - y0)
            k = max(1, int(seg // step))
            dense.extend((x0 + (x1 - x0) * i / k, y0 + (y1 - y0) * i / k) for i in range(1, k + 1))
        self.grid: dict[tuple[int, int], list[tuple[float, float]]] = {}
        for x, y in dense:
            self.grid.setdefault((int(x // self.CELL), int(y // self.CELL)), []).append((x, y))
        # cumulative distance per dense point for "km along the route"
        self.dense = dense
        self.cum = [0.0]
        for (x0, y0), (x1, y1) in itertools.pairwise(dense):
            self.cum.append(self.cum[-1] + math.hypot(x1 - x0, y1 - y0))
        self._pos = {p: i for i, p in enumerate(dense)}

    def nearest(self, c: Coord) -> tuple[float, float]:
        """(distance to track in m, distance along track in m); inf if > 1 cell away."""
        x, y = to_lv95(c)
        gx, gy = int(x // self.CELL), int(y // self.CELL)
        best = (math.inf, 0.0)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for p in self.grid.get((gx + dx, gy + dy), ()):
                    d = math.hypot(p[0] - x, p[1] - y)
                    if d < best[0]:
                        best = (d, self.cum[self._pos[p]])
        return best


def pois_for_track(coords: list[Coord], pois: list[Poi]) -> list[dict]:
    idx = TrackIndex(coords)
    start, end = to_lv95(coords[0]), to_lv95(coords[-1])
    out = []
    for p in pois:
        d, along = idx.nearest((p.lon, p.lat))
        if p.kind in ("stop", "parking"):
            x, y = to_lv95((p.lon, p.lat))
            d_end = min(math.hypot(x - start[0], y - start[1]), math.hypot(x - end[0], y - end[1]))
            if d_end > NEAR_END_M:
                continue
            d = min(d, d_end)
        elif p.kind == "station":
            if d > NEAR_END_M:
                continue
        elif p.kind == "waterfall":
            if d > WATERFALL_NEAR_M:
                continue
        elif d > NEAR_TRACK_M:
            continue
        if p.kind == "stop" and not p.tags.get("name"):
            continue
        out.append({
            "kind": p.kind,
            "name": p.tags.get("name"),
            "lon": p.lon,
            "lat": p.lat,
            "dist_to_track_m": round(d),
            "km": round(along / 1000, 2),
            "osm": f"https://www.openstreetmap.org/{p.osm_type}/{p.osm_id}",
            "tags": {k: v for k, v in p.tags.items() if k != "name"},
        })
    # car parks: only the nearest few at each end (cities have hundreds)
    parks = [o for o in out if o["kind"] == "parking"]
    if parks:
        keep: set[int] = set()
        for ref in (start, end):
            def d_ref(o: dict, ref=ref) -> float:
                x, y = to_lv95((o["lon"], o["lat"]))
                return math.hypot(x - ref[0], y - ref[1])
            near = sorted((o for o in parks if d_ref(o) <= NEAR_END_M), key=d_ref)
            keep.update(id(o) for o in near[:PARKING_PER_END])
        out = [o for o in out if o["kind"] != "parking" or id(o) in keep]
    falls = sorted((o for o in out if o["kind"] == "waterfall"),
                   key=lambda o: (o["name"] is None, o["dist_to_track_m"]))
    if len(falls) > WATERFALL_PER_TRACK:
        keep_f = {id(o) for o in falls[:WATERFALL_PER_TRACK]}
        out = [o for o in out if o["kind"] != "waterfall" or id(o) in keep_f]
    # de-duplicate stops with the same name (several platforms)
    seen: set[tuple[str, str | None]] = set()
    uniq = []
    for o in sorted(out, key=lambda o: (o["km"], o["dist_to_track_m"])):
        k = (o["kind"], o["name"])
        if o["kind"] in ("stop", "station") and k in seen:
            continue
        seen.add(k)
        uniq.append(o)
    return uniq


class PoiGrid:
    """Coarse lon/lat grid so each track only looks at POIs near its bounding box."""

    CELL = 0.02

    def __init__(self, pois: list[Poi]):
        self.cells: dict[tuple[int, int], list[Poi]] = {}
        for p in pois:
            self.cells.setdefault((int(p.lon / self.CELL), int(p.lat / self.CELL)), []).append(p)

    def near(self, coords: list[Coord], pad_deg: float = 0.01) -> list[Poi]:
        xs = [c[0] for c in coords]
        ys = [c[1] for c in coords]
        x0, x1 = int((min(xs) - pad_deg) / self.CELL), int((max(xs) + pad_deg) / self.CELL)
        y0, y1 = int((min(ys) - pad_deg) / self.CELL), int((max(ys) + pad_deg) / self.CELL)
        out: list[Poi] = []
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                out.extend(self.cells.get((x, y), ()))
        return out
