"""Scenery highlights per route (field ``scenery``, DECISIONS.md 61) and the lifts in the extract.

One pyosmium pass with area assembly (closed ways and multipolygons) over the OSM extract:
  lake      natural=water, water ∉ NOT_LAKE (rivers, canals, basins …), area ≥ LAKE_MIN_HA
  glacier   natural=glacier, area ≥ GLACIER_MIN_HA
  lifts     aerialway=cable_car|gondola|chair_lift|mixed_lift and railway=funicular (ways)
Area boundaries (outer and inner rings) are resampled every ``LAKE_STEP_M``/``GLACIER_STEP_M``
metres; "within X m of the track" is tested against these boundary points (error ≤ half a step).

Tags (sorted list, empty if none apply):
  lake       boundary of a lake within LAKE_NEAR_M of the track
  glacier    boundary of a glacier within GLACIER_NEAR_M (in sight from the route)
  waterfall  waterway=waterfall node within WATERFALL_NEAR_M (POI kind "waterfall", pois.py)
  summit     named natural=peak within SUMMIT_NEAR_M (the route touches a summit)
  panorama   rule of thumb: named viewpoints + named peaks within 250 m of the track ≥ 2, or
             ≥ 1 of them and a high point ≥ 2000 m
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import time
from dataclasses import dataclass

from .config import OSM_DIR, PBF_FILE
from .geo import Coord

SCENERY_VERSION = 1  # bump when the extraction changes (cache key)
LAKE_MIN_HA = 5.0
GLACIER_MIN_HA = 10.0
LAKE_STEP_M = 40.0
GLACIER_STEP_M = 100.0
LAKE_NEAR_M = 300.0
GLACIER_NEAR_M = 1500.0
WATERFALL_NEAR_M = 200.0
SUMMIT_NEAR_M = 150.0
PANORAMA_HIGH_M = 2000.0
NOT_LAKE = {
    "river",
    "canal",
    "stream",
    "ditch",
    "drain",
    "wastewater",
    "basin",
    "lock",
    "moat",
    "reflecting_pool",
    "fish_pass",
    "stream_pool",
    "fountain",
    "swimming_pool",
}
LIFT_KINDS = {"cable_car", "gondola", "chair_lift", "mixed_lift"}
TAGS = ("glacier", "lake", "panorama", "summit", "waterfall")
RULE_NOTE = (
    f"OSM-Auszug: See (natural=water, ≥ {LAKE_MIN_HA:.0f} ha) ≤ {LAKE_NEAR_M:.0f} m, "
    f"Gletscher (≥ {GLACIER_MIN_HA:.0f} ha) ≤ {GLACIER_NEAR_M / 1000:.1f} km, "
    f"Wasserfall ≤ {WATERFALL_NEAR_M:.0f} m, benannter Gipfel ≤ {SUMMIT_NEAR_M:.0f} m "
    f"vom Track; Panorama = Faustregel: ≥ 2 benannte Aussichtspunkte/Gipfel am Weg "
    f"(≤ 250 m) oder ≥ 1 und höchster Punkt ≥ {PANORAMA_HIGH_M:.0f} m"
)


def _proj(lat0: float):
    kx = 111_320.0 * math.cos(math.radians(lat0))
    ky = 110_540.0
    return lambda c: (c[0] * kx, c[1] * ky)


def ring_area_m2(ring: list[Coord]) -> float:
    """Planar area (local equirectangular projection; fine for lakes and glaciers in CH)."""
    if len(ring) < 3:
        return 0.0
    proj = _proj(ring[0][1])
    pts = [proj(c) for c in ring]
    s = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1], strict=True):
        s += x0 * y1 - x1 * y0
    return abs(s) / 2


def resample_ring(ring: list[Coord], step: float) -> list[Coord]:
    """Points every ``step`` metres along the ring (plus its first vertex)."""
    if len(ring) < 2:
        return list(ring)
    proj = _proj(ring[0][1])
    out = [ring[0]]
    carry = 0.0
    for a, b in itertools.pairwise(ring):
        pa, pb = proj(a), proj(b)
        seg = math.hypot(pb[0] - pa[0], pb[1] - pa[1])
        if seg == 0:
            continue
        pos = step - carry
        while pos <= seg:
            t = pos / seg
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            pos += step
        carry = seg - (pos - step)
    return out


def is_lake(tags: dict[str, str]) -> bool:
    return tags.get("natural") == "water" and tags.get("water") not in NOT_LAKE


def _area_feature(
    kind: str,
    osm: str,
    tags: dict[str, str],
    rings: list[list[Coord]],
    outer_m2: float,
    inner_m2: float,
) -> dict | None:
    ha = (outer_m2 - inner_m2) / 10_000
    if ha < (LAKE_MIN_HA if kind == "lake" else GLACIER_MIN_HA):
        return None
    step = LAKE_STEP_M if kind == "lake" else GLACIER_STEP_M
    pts = [p for r in rings for p in resample_ring(r, step)]
    return {
        "kind": kind,
        "osm": osm,
        "name": tags.get("name"),
        "area_ha": round(ha, 1),
        "pts": [[round(x, 6), round(y, 6)] for x, y in pts],
    }


def read_scenery(path=PBF_FILE) -> dict:
    import osmium

    area_filter = osmium.filter.TagFilter(("natural", "water"), ("natural", "glacier"))
    out_filter = osmium.filter.TagFilter(
        ("natural", "water"),
        ("natural", "glacier"),
        ("railway", "funicular"),
        *(("aerialway", k) for k in sorted(LIFT_KINDS)),
    )
    fp = (
        osmium.FileProcessor(str(path))
        .with_locations()
        .with_areas(area_filter)
        .with_filter(out_filter)
    )
    features: list[dict] = []
    lifts: list[dict] = []
    for obj in fp:
        tags = {t.k: t.v for t in obj.tags}
        if obj.is_area():
            kind = (
                "glacier" if tags.get("natural") == "glacier" else "lake" if is_lake(tags) else None
            )
            if kind is None:
                continue
            rings: list[list[Coord]] = []
            outer = inner = 0.0
            try:
                for o in obj.outer_rings():
                    r = [(n.lon, n.lat) for n in o]
                    rings.append(r)
                    outer += ring_area_m2(r)
                    for i in obj.inner_rings(o):
                        ri = [(n.lon, n.lat) for n in i]
                        rings.append(ri)
                        inner += ring_area_m2(ri)
            except osmium.InvalidLocationError:
                continue
            osm = f"{'way' if obj.from_way() else 'relation'}/{obj.orig_id()}"
            f = _area_feature(kind, osm, tags, rings, outer, inner)
            if f:
                features.append(f)
        elif obj.is_way():
            kind = "funicular" if tags.get("railway") == "funicular" else tags.get("aerialway")
            if kind not in LIFT_KINDS and kind != "funicular":
                continue
            try:
                cs = [(round(n.lon, 6), round(n.lat, 6)) for n in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(cs) >= 2:
                lifts.append({"id": obj.id, "kind": kind, "name": tags.get("name"), "coords": cs})
    return {"areas": features, "lifts": lifts}


def cached_scenery(checksum: str) -> dict:
    path = OSM_DIR / f"scenery_{checksum[:12]}_v{SCENERY_VERSION}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    t0 = time.time()
    data = read_scenery()
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    n = {k: sum(1 for a in data["areas"] if a["kind"] == k) for k in ("lake", "glacier")}
    print(
        f"  Landschafts-Pass: {n['lake']} Seen, {n['glacier']} Gletscher, "
        f"{len(data['lifts'])} Bahnen in {time.time() - t0:.0f}s"
    )
    return data


class _TrackBuffer:
    """'Is point p within radius of the track?' – track pieces ≤ radius in a grid of 1.5·radius."""

    def __init__(self, coords: list[Coord], radius: float) -> None:
        self.r = radius
        self.cell = 1.5 * radius
        self.proj = _proj(coords[0][1])
        pts = [self.proj(c) for c in coords]
        self.grid: dict[tuple[int, int], list[tuple[float, float, float, float]]] = {}
        for (ax, ay), (bx, by) in zip(pts, pts[1:] or pts, strict=False):
            n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / radius))
            for k in range(n):
                x0, y0 = ax + (bx - ax) * k / n, ay + (by - ay) * k / n
                x1, y1 = ax + (bx - ax) * (k + 1) / n, ay + (by - ay) * (k + 1) / n
                key = (math.floor((x0 + x1) / 2 / self.cell), math.floor((y0 + y1) / 2 / self.cell))
                self.grid.setdefault(key, []).append((x0, y0, x1, y1))

    def within(self, c: Coord) -> bool:
        x, y = self.proj(c)
        gx, gy = math.floor(x / self.cell), math.floor(y / self.cell)
        r2 = self.r * self.r
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for x0, y0, x1, y1 in self.grid.get((gx + dx, gy + dy), ()):
                    vx, vy = x1 - x0, y1 - y0
                    L2 = vx * vx + vy * vy
                    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((x - x0) * vx + (y - y0) * vy) / L2))
                    if (x0 + t * vx - x) ** 2 + (y0 + t * vy - y) ** 2 <= r2:
                        return True
        return False


@dataclass
class SceneryIndex:
    """Boundary points of lakes and glaciers in a 0.01° grid."""

    areas: list[dict]
    CELL = 0.01

    def __post_init__(self) -> None:
        self.cells: dict[tuple[int, int], list[tuple[int, float, float]]] = {}
        for i, a in enumerate(self.areas):
            for x, y in a["pts"]:
                self.cells.setdefault(
                    (math.floor(x / self.CELL), math.floor(y / self.CELL)), []
                ).append((i, x, y))

    def near(self, coords: list[Coord]) -> dict[str, list[dict]]:
        """Lakes within LAKE_NEAR_M and glaciers within GLACIER_NEAR_M of the track."""
        out: dict[str, list[dict]] = {"lake": [], "glacier": []}
        if not coords:
            return out
        bufs = {
            "lake": _TrackBuffer(coords, LAKE_NEAR_M),
            "glacier": _TrackBuffer(coords, GLACIER_NEAR_M),
        }
        xs = [c[0] for c in coords]
        ys = [c[1] for c in coords]
        pad = GLACIER_NEAR_M / 70_000  # degrees; generous at Swiss latitudes
        x0, x1 = math.floor((min(xs) - pad) / self.CELL), math.floor((max(xs) + pad) / self.CELL)
        y0, y1 = math.floor((min(ys) - pad) / self.CELL), math.floor((max(ys) + pad) / self.CELL)
        done: set[int] = set()
        for gx in range(x0, x1 + 1):
            for gy in range(y0, y1 + 1):
                for i, x, y in self.cells.get((gx, gy), ()):
                    if i in done:
                        continue
                    a = self.areas[i]
                    if bufs[a["kind"]].within((x, y)):
                        done.add(i)
                        out[a["kind"]].append(a)
        for lst in out.values():
            lst.sort(key=lambda a: -a["area_ha"])
        return out


def scenery_tags(
    near: dict[str, list[dict]] | None, pois: list[dict], high_point_m: float | None
) -> list[str]:
    """Sorted tag list. ``near`` None (no lake/glacier index) → only the POI-based tags."""
    tags: set[str] = set()
    if near:
        if near.get("lake"):
            tags.add("lake")
        if near.get("glacier"):
            tags.add("glacier")
    if any(p["kind"] == "waterfall" and p["dist_to_track_m"] <= WATERFALL_NEAR_M for p in pois):
        tags.add("waterfall")
    if any(p["kind"] == "peak" and p["dist_to_track_m"] <= SUMMIT_NEAR_M for p in pois):
        tags.add("summit")
    views = sum(1 for p in pois if p["kind"] in ("viewpoint", "peak"))
    if views >= 2 or (views >= 1 and (high_point_m or 0) >= PANORAMA_HIGH_M):
        tags.add("panorama")
    return sorted(tags)


def names(near: dict[str, list[dict]] | None, kind: str, limit: int = 3) -> list[str]:
    if not near:
        return []
    return list(dict.fromkeys(a["name"] for a in near.get(kind, []) if a.get("name")))[:limit]
