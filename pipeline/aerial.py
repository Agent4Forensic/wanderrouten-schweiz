"""Is a mapped path visible on the aerial image? An estimate from SWISSIMAGE (DECISIONS.md 101).

Only used where OSM has no ``trail_visibility`` for the approach to a summit. The result is always
shown as "geschätzt aus Luftbild" and never replaces a mapped value.

Method (own, calibrated on OSM ways that *do* carry ``trail_visibility`` near summits):

* SWISSIMAGE (swisstopo WMTS, Web Mercator, zoom ``Z`` ≈ 0.4 m per pixel in Switzerland), the same
  tiles the app shows as "Luftbild"; cached in ``pipeline/cache/aerial`` (not versioned).
* Along the OSM line (the part within ``REACH_M`` of the summit), every ``STEP_M`` a cross profile
  of ±``PROFILE_M`` metres is read (luma, 3×3 px mean). A trodden path is a narrow line that is
  lighter (or darker) than the ground ``SIDE_M`` to both sides. Per profile: the strongest such
  line within ±``SHIFT_M`` of the OSM line (OSM lines are often a few metres off), in luma units.
* ``score`` = share of profiles whose ridge exceeds ``RIDGE_MIN``, with the ridge position moving
  by at most ``JUMP_M`` between neighbouring profiles (a path is continuous, rocks and shadows are
  not). The same score on two control lines ``CONTROL_M`` to the side measures the texture of the
  ground. Classes: score ≥ ``SEEN`` and ≥ ``SEEN_ABOVE_CONTROL`` above the controls → 1 "Spur
  sichtbar"; score < ``NONE_BELOW`` → 3 "keine Spur erkennbar"; else 2 "nicht eindeutig". Snow,
  shadow and forest canopy hide paths: the class says "on the image", not "in the terrain".
* Calibration (``CALIBRATION``, 2026-12-13, 117 OSM ways at summits above 1500 m with
  ``trail_visibility``; thresholds chosen on the same sample, so the figures are optimistic).
"""

from __future__ import annotations

import itertools
import math
import os
import time
from collections.abc import Sequence
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, USER_AGENT

Z = 18
URL = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"
CACHE_DIR = CACHE / "aerial"
REACH_M = 250.0
STEP_M = 4.0
PROFILE_M = 9.0
SHIFT_M = 4.0
JUMP_M = 1.6
SIDE_M = 2.0
RIDGE_MIN = 9.0
SEEN = 0.55
SEEN_ABOVE_CONTROL = 0.15
NONE_BELOW = 0.25
CONTROL_M = 14.0  # control lines this far to each side measure the texture of the ground
PAUSE_S = 0.15  # swisstopo WMTS: moderate rate, one request at a time

CALIBRATION = {
    "sample": {"gut": 42, "mittel": 30, "schlecht": 45},
    "sichtbar": {"gut": 17, "mittel": 9, "schlecht": 1},
    "keine_spur": {"gut": 2, "mittel": 4, "schlecht": 11},
    "auc_score": 0.75,
}

_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


class Imagery:
    def __init__(self, z: int = Z, cache: Path = CACHE_DIR) -> None:
        self.z = z
        self.cache = cache
        self.tiles: dict[tuple[int, int], bytes | None] = {}
        self.fetched = 0

    def _load(self, x: int, y: int) -> bytes | None:
        p = self.cache / str(self.z) / str(x) / f"{y}.jpeg"
        if not p.exists():
            if os.environ.get("WANDER_OFFLINE") == "1":
                return None
            import requests

            r = None
            for attempt in range(4):
                r = requests.get(
                    URL.format(z=self.z, x=x, y=y), headers={"User-Agent": USER_AGENT}, timeout=60
                )
                if r.status_code in (429, 500, 502, 503, 504):
                    time.sleep(2**attempt)
                    continue
                break
            if r is None or r.status_code != 200:
                return None
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(r.content)
            self.fetched += 1
            time.sleep(PAUSE_S)
        from PIL import Image

        with Image.open(p) as im:
            return im.convert("L").tobytes()

    def luma(self, px: float, py: float) -> float:
        """3×3 mean luma at global pixel (px, py) of zoom ``z``; NaN without tile."""
        ix, iy = int(px), int(py)
        s = 0.0
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                gx, gy = ix + dx, iy + dy
                k = (gx // 256, gy // 256)
                if k not in self.tiles:
                    self.tiles[k] = self._load(*k)
                t = self.tiles[k]
                if t is None:
                    return math.nan
                s += t[(gy % 256) * 256 + gx % 256]
        return s / 9


def _merc_px(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2**z * 256
    x = (lon + 180) / 360 * n
    lr = math.radians(lat)
    y = (1 - math.log(math.tan(lr) + 1 / math.cos(lr)) / math.pi) / 2 * n
    return x, y


def _clip_near(pts: Sequence[tuple[float, float]], cx: float, cy: float, reach: float):
    """Points of the line within ``reach`` of (cx, cy), densified to ``STEP_M``, as (x, y, dx, dy)
    with the unit direction."""
    out = []
    for a, b in itertools.pairwise(pts):
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        if d == 0:
            continue
        ux, uy = (b[0] - a[0]) / d, (b[1] - a[1]) / d
        n = max(1, int(d / STEP_M))
        for k in range(n):
            x, y = a[0] + ux * d * k / n, a[1] + uy * d * k / n
            if math.hypot(x - cx, y - cy) <= reach:
                out.append((x, y, ux, uy))
    return out


def ridge_score(
    img: Imagery, pts: Sequence[tuple[float, float]], cx: float, cy: float, shift: float = 0.0
) -> float | None:
    """Share of continuous narrow ridges along the line near the summit (see module doc); None
    when the image is missing or the stretch is too short. ``shift`` moves the line sideways
    (control lines for the texture of the ground)."""
    samples = _clip_near(pts, cx, cy, REACH_M)
    if len(samples) < 8:
        return None
    if shift:
        samples = [(x - uy * shift, y + ux * shift, ux, uy) for x, y, ux, uy in samples]
    step_px = 0.5  # profile step in metres
    offs = [k * step_px for k in range(int(-PROFILE_M / step_px), int(PROFILE_M / step_px) + 1)]
    hits = []
    for x, y, ux, uy in samples:
        nx, ny = -uy, ux
        xs = [x + nx * o for o in offs]
        ys = [y + ny * o for o in offs]
        lon, lat = _TO_WGS.transform(xs, ys)
        prof = []
        for a, b in zip(lon, lat, strict=True):
            px, py = _merc_px(a, b, img.z)
            prof.append(img.luma(px, py))
        if any(math.isnan(v) for v in prof):
            return None
        j = round(SIDE_M / step_px)
        best, at = 0.0, 0.0
        for i, o in enumerate(offs):
            if abs(o) > SHIFT_M or i - j < 0 or i + j >= len(prof):
                continue
            # a narrow line: lighter (or darker) than the ground SIDE_M to *both* sides
            lo = min(prof[i] - prof[i - j], prof[i] - prof[i + j])
            hi = max(prof[i] - prof[i - j], prof[i] - prof[i + j])
            v = lo if lo > 0 else hi if hi < 0 else 0.0
            if abs(v) > abs(best):
                best, at = v, o
        hits.append((abs(best) >= RIDGE_MIN, at))
    good = 0
    for k, (h, at) in enumerate(hits):
        if not h:
            continue
        nb = [hits[j] for j in (k - 1, k + 1) if 0 <= j < len(hits)]
        if any(hh and abs(a2 - at) <= JUMP_M for hh, a2 in nb):
            good += 1
    return good / len(hits)


def klass(score: float | None, control: float | None) -> int:
    """1 "Spur sichtbar" (strong and clearly above the control lines), 3 "keine Spur erkennbar",
    2 "nicht eindeutig"; 0 without image."""
    if score is None:
        return 0
    if score >= SEEN and control is not None and score - control >= SEEN_ABOVE_CONTROL:
        return 1
    if score < NONE_BELOW:
        return 3
    return 2


def estimate_approaches(items: Sequence[tuple[float, float, Sequence[tuple[float, float]]]]):
    """(summit x, y, way points LV95) → class per item, and source info."""
    img = Imagery()
    out = []
    t0 = time.time()
    for k, (cx, cy, pts) in enumerate(items):
        sc = ridge_score(img, pts, cx, cy)
        ctrl = None
        if sc is not None and sc >= SEEN:
            c = [ridge_score(img, pts, cx, cy, sh) for sh in (-CONTROL_M, CONTROL_M)]
            c = [v for v in c if v is not None]
            ctrl = sum(c) / len(c) if c else None
        out.append(klass(sc, ctrl))
        if k % 200 == 0:
            _log(f"    Luftbild {k}/{len(items)}: {img.fetched} Kacheln geladen ({time.time() - t0:.0f}s)")
    info = {
        "name": "SWISSIMAGE (© swisstopo), Zoom 18",
        "method": "eigene Schätzung: schmale helle/dunkle Linie entlang des OSM-Wegs",
        "rules": {"reach_m": REACH_M, "ridge_min": RIDGE_MIN, "seen": SEEN,
                  "seen_above_control": SEEN_ABOVE_CONTROL, "none_below": NONE_BELOW},
        "calibration": CALIBRATION,
        "tiles": len(img.tiles),
    }
    return out, info
