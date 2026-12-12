"""Elevation profile from the swisstopo profile service and ascent/descent from it.

* Track → LV95 (EPSG:2056, pyproj) → resampled every ``STEP_M`` metres (more for very long tracks,
  the service accepts at most 5000 points) → POST profile.json with ``distinct_points=true``,
  so heights are returned exactly at our points. Height model: ``COMB`` (swissALTI3D 2 m where
  available, else DHM25).
* Ascent/descent: moving average over ``SMOOTH_WINDOW`` points (±20 m), then a hysteresis of
  ``THRESHOLD_M``: an up or down counts only once it exceeds the threshold from the last turning
  point. Both values are documented in DECISIONS.md and returned with the result.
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
THRESHOLD_M = 5.0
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


@dataclass
class Profile:
    dist_m: list[float]  # cumulative planar distance (LV95) of the sample points
    ele_m: list[float]  # raw heights
    lonlat: list[Coord]
    retrieved: str
    step_m: float
    model: str = COLUMN

    @property
    def ascent_descent(self) -> tuple[float, float]:
        return ascent_descent(smooth(self.ele_m))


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
    return Profile(dist, ele, [(round(x, 6), round(y, 6)) for x, y in lonlat], retrieved, step)
