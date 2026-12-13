"""Elevation profile from the swisstopo profile service and ascent/descent from it.

* Track → LV95 (EPSG:2056, pyproj) → resampled every ``STEP_M`` metres (more for very long tracks,
  the service accepts at most 5000 points) → POST profile.json with ``distinct_points=true``,
  so heights are returned exactly at our points. Height model: ``COMB`` (swissALTI3D 2 m where
  available, else DHM25).
* Bridges and tunnels (OSM, ``pipeline/structures.py``): the terrain model has neither, so samples
  on them are replaced by a straight line between the neighbouring samples (DECISIONS Nr. 109).
* Ascent/descent (DECISIONS Nr. 109, replaces Nr. 21): heights every ``FIGURE_STEP_M`` metres
  (every second 10-m sample), unsmoothed, every rise and fall counted (no hysteresis). Checked
  against the operator figures of 400 routes: median −3 % (old rule: moving average ±20 m and
  5 m hysteresis, median −15 %, it swallowed real ups and downs). The drawn profile, the
  high/low point and the GPX heights use the same unsmoothed heights.
"""

from __future__ import annotations

import itertools
import math
from dataclasses import dataclass

from pyproj import Transformer

from .config import HTTP_CACHE_BULK, PROFILE_URL
from .geo import Coord
from .http_cache import cached_post_json

STEP_M = 10.0
MAX_POINTS = 4900
SMOOTH_WINDOW = 5
THRESHOLD_M = 0.0  # no hysteresis (Nr. 109); kept as a parameter for the tests and the old rule
FIGURE_STEP_M = 20.0
COLUMN = "COMB"

_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)
_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)


def to_lv95(c: Coord) -> tuple[float, float]:
    return _TO_LV95.transform(c[0], c[1])


def resample_lv95(coords: list[Coord], step: float) -> list[tuple[float, float]]:
    """Points every `step` metres along the line (planar in LV95; error < 0.1 % in CH)."""
    pts = [to_lv95(c) for c in coords]
    out = [pts[0]]
    carry = 0.0
    for (x0, y0), (x1, y1) in itertools.pairwise(pts):
        seg = math.hypot(x1 - x0, y1 - y0)
        if seg == 0:
            continue
        pos = step - carry
        while pos <= seg:
            t = pos / seg
            out.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
            pos += step
        carry = seg - (pos - step)
    if out[-1] != pts[-1]:
        out.append(pts[-1])
    return out


def smooth(z: list[float], window: int = SMOOTH_WINDOW) -> list[float]:
    h = window // 2
    out = []
    for i in range(len(z)):
        lo, hi = max(0, i - h), min(len(z), i + h + 1)
        out.append(sum(z[lo:hi]) / (hi - lo))
    return out


def ascent_descent(z: list[float], threshold: float = THRESHOLD_M) -> tuple[float, float]:
    """Cumulative up/down with hysteresis (counts a change once it exceeds `threshold`)."""
    if len(z) < 2:
        return 0.0, 0.0
    up = down = 0.0
    ref = z[0]
    for v in z[1:]:
        d = v - ref
        if d >= threshold:
            up += d
            ref = v
        elif d <= -threshold:
            down -= d
            ref = v
    return up, down


def subsample(dist: list[float], z: list[float], step: float = FIGURE_STEP_M
              ) -> tuple[list[float], list[float]]:
    """Every sample at least ``step`` metres after the previous kept one, last sample included."""
    if not dist:
        return [], []
    dd, zz = [dist[0]], [z[0]]
    for d, v in zip(dist[1:-1], z[1:-1], strict=True):
        if d - dd[-1] >= step - 1e-6:
            dd.append(d)
            zz.append(v)
    if len(dist) > 1:
        dd.append(dist[-1])
        zz.append(z[-1])
    return dd, zz


def climb(dist: list[float], z: list[float], step: float = FIGURE_STEP_M) -> tuple[float, float]:
    """Ascent and descent (m) after the rule of Nr. 109: heights every ``step`` m, all counted."""
    return ascent_descent(subsample(dist, z, step)[1], 0.0)


@dataclass
class Profile:
    dist_m: list[float]  # cumulative planar distance (LV95) of the sample points
    ele_m: list[float]  # raw heights
    lonlat: list[Coord]
    retrieved: str
    step_m: float
    model: str = COLUMN
    on_structure: list[bool] | None = None  # sample on an OSM bridge/tunnel

    @property
    def heights(self) -> list[float]:
        """Terrain heights with bridges and tunnels bridged (the walked level)."""
        if not self.on_structure or not any(self.on_structure):
            return list(self.ele_m)
        from .structures import bridge_heights

        return bridge_heights(self.ele_m, self.dist_m, self.on_structure)

    @property
    def ascent_descent(self) -> tuple[float, float]:
        return climb(self.dist_m, self.heights)


def fetch_profile(coords: list[Coord], bulk: bool = False) -> Profile:
    length = sum(
        math.hypot(b[0] - a[0], b[1] - a[1])
        for a, b in zip(map(to_lv95, coords), map(to_lv95, coords[1:]), strict=False)
    )
    step = max(STEP_M, length / MAX_POINTS)
    pts = resample_lv95(coords, step)
    geom = {"type": "LineString", "coordinates": [[round(x, 2), round(y, 2)] for x, y in pts]}
    body, retrieved = cached_post_json(
        PROFILE_URL, {"sr": "2056", "distinct_points": "true", "nb_points": len(pts)}, geom,
        **({"cache_dir": HTTP_CACHE_BULK, "compress": True, "pause_s": 0.15} if bulk else {}),
    )
    # Distance = position along the original track (i·step, last point = full length). The API's
    # "dist" and the chord lengths between 10 m samples cut corners on switchbacks and came out
    # 2–3 % shorter than distance_km (eiger-trail: 6144 m vs 6291 m).
    if len(body) == len(pts):
        dist = [min(i * step, length) for i in range(len(pts) - 1)] + [length]
    else:  # the API occasionally adds/drops a point: chord lengths scaled to the track length
        dist = [0.0]
        for a, b in itertools.pairwise(body):
            dist.append(dist[-1] + math.hypot(b["easting"] - a["easting"], b["northing"] - a["northing"]))
        k = length / dist[-1] if dist[-1] else 1.0
        dist = [d * k for d in dist]
    ele = [float(p["alts"][COLUMN]) for p in body]
    lonlat = [_TO_WGS.transform(p["easting"], p["northing"]) for p in body]
    return Profile(dist, ele, [(round(x, 6), round(y, 6)) for x, y in lonlat], retrieved, step,
                   on_structure=structure_flags([(p["easting"], p["northing"]) for p in body]))


def structure_flags(lv95: list[tuple[float, float]]) -> list[bool] | None:
    """Which samples lie on an OSM bridge/tunnel; None without the OSM extract (tests)."""
    from .structures import structure_index

    idx = structure_index()
    if idx is None:
        return None
    return [idx.on_structure(x, y) for x, y in lv95]
