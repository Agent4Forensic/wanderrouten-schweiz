"""Way engine, stage 2: find paths on the aerial image that no source has – a **pilot** in one
region, measured against an independent check sample (DECISIONS.md 108).

Classical image processing only (no learned model, no GPU):

1. SWISSIMAGE (swisstopo WMTS, z18 ≈ 0.41 m per pixel in the pilot region; the same tiles and
   cache as ``aerial.py``, one request at a time, pause ``aerial.PAUSE_S``) as luma, in chunks of
   ``CHUNK`` tiles.
2. Line filter (``line_filter``): bright narrow lines (difference of Gaussians ``DOG``), averaged
   along straight pieces of ``LINE_PX`` in ``N_ANGLES`` directions minus the isotropic mean – a
   path adds up along its direction, grass texture does not. Dark lines are left out (in the pilot
   they were tree shadows, tree rows and streams); dark objects and wooded pasture are masked.
3. Thin lines by non-maximum suppression across the line direction, hysteresis thresholds
   (``GRID`` of (high, low) pairs, chosen on the calibration half), components ≥ ``MIN_LEN_M``.
4. Plausibility: no candidate in forest or water (swissTLM3D land cover), the steepest 20 m along
   the candidate ≤ ``MAX_GRADE_PCT`` (swissALTI3D 2 m), terrain slope ≤ ``MAX_SLOPE_DEG``.
5. Only where no way is known: candidates within ``KNOWN_M`` of any known way (signed network,
   OSM, swissTLM3D) count as "known" (used for the recall measurement); new candidates must come
   within ``JOIN_M`` of the network or of another candidate that does (connection).

Evaluation (``evaluate``): the pilot box is split into a **calibration** half (west, thresholds
chosen there) and a **test** half (east, never used for tuning). In the test half the known ways
are hidden from the detector and must be found again: recall = share of the length of known
paths in open land (not forest, not roads) with a candidate pixel within ``HIT_M``; false alarms
= candidates farther than ``KNOWN_M`` from every known way, per km² (an upper bound – some may be
real paths no source has). Accept only if false alarms ≤ ``ACCEPT_FA_PER_KM2`` and recall ≥
``ACCEPT_RECALL``; otherwise the result is documented and **not** shown in the app.

Run: ``.venv/bin/python -m pipeline.aerialpaths`` (downloads ≈ 4 500 tiles once).
"""

from __future__ import annotations

import json
import math
import os
import sys
import time
from collections.abc import Sequence
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, USER_AGENT

# pilot box (LV95): Glaubenbielen / Schafnase / Schrattenflue, 7 × 7 km
BOX = (2_647_500.0, 1_181_300.0, 2_654_500.0, 1_188_300.0)
SPLIT_X = 2_651_000.0  # west = calibration, east = test
Z = 18
CHUNK = 8  # tiles per chunk side (2048 px)
PAD = 24  # px overlap of chunks
LINE_PX = 31  # length of the straight pieces of the line filter (≈ 13 m)
N_ANGLES = 12
DOG = (1.0, 4.0)  # px: narrow line minus surroundings
CLIP_CONTRAST = 25.0  # luma: very bright objects (rock, gravel heaps) count no more than this
SHADOW_DROP = 25.0  # luma below the surroundings = dark object (tree, shadow)
SHADOW_PAD = 6  # px around dark objects without candidates
TREE_WIN = 81  # px (≈ 33 m) window for the share of dark objects
TREE_SHARE = 0.06
HIGH = 7.0
LOW = 4.0
MIN_LEN_M = 25.0
MAX_GRADE_PCT = 80.0
MAX_SLOPE_DEG = 45.0
KNOWN_M = 15.0
JOIN_M = 30.0
HIT_M = 5.0
GRID = ((5.0, 3.0), (6.0, 3.5), (7.0, 4.0), (8.0, 5.0), (10.0, 6.0), (12.0, 7.0))
ACCEPT_FA_PER_KM2 = 0.5
ACCEPT_RECALL = 0.5

ALTI_DIR = CACHE / "alti"
ALTI_STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items"
OUT = CACHE / "aerialpaths"

_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)
_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- swissALTI3D (2 m)


class Alti:
    """swissALTI3D 2 m tiles (1 km², newest year per tile) for a box, cached in ``ALTI_DIR``."""

    def __init__(self, tiles: dict[tuple[int, int], Path]) -> None:
        self.paths = tiles
        self.arr: dict[tuple[int, int], object] = {}

    @classmethod
    def for_box(cls, box: Sequence[float]) -> Alti:
        import requests

        want = {(kx, ky) for kx in range(int(box[0] // 1000), int(box[2] // 1000) + 1)
                for ky in range(int(box[1] // 1000), int(box[3] // 1000) + 1)}
        have = {}
        for p in ALTI_DIR.glob("*_2_2056_5728.tif"):
            k = tuple(int(v) for v in p.name.split("_")[2].split("-"))
            have[k] = p
        if not all(k in have for k in want) and os.environ.get("WANDER_OFFLINE") != "1":
            lon0, lat0 = _TO_WGS.transform(box[0], box[1])
            lon1, lat1 = _TO_WGS.transform(box[2], box[3])
            url = ALTI_STAC
            params: dict | None = {"bbox": f"{lon0},{lat0},{lon1},{lat1}", "limit": 100}
            best: dict[tuple[int, int], tuple[str, str]] = {}
            while url:
                r = requests.get(url, params=params, headers={"User-Agent": USER_AGENT}, timeout=60)
                r.raise_for_status()
                doc = r.json()
                for f in doc["features"]:
                    _, year, tile = f["id"].split("_")
                    k = tuple(int(v) for v in tile.split("-"))
                    href = next(a["href"] for n, a in f["assets"].items()
                                if n.endswith("_2_2056_5728.tif"))
                    if k in want and (k not in best or year > best[k][0]):
                        best[k] = (year, href)
                url = next((ln["href"] for ln in doc.get("links", []) if ln.get("rel") == "next"),
                           None)
                params = None
            ALTI_DIR.mkdir(parents=True, exist_ok=True)
            for k, (_year, href) in sorted(best.items()):
                p = ALTI_DIR / href.rsplit("/", 1)[-1]
                if k in have and have[k].name >= p.name:
                    continue
                if not p.exists():
                    rr = requests.get(href, headers={"User-Agent": USER_AGENT}, timeout=120)
                    rr.raise_for_status()
                    p.write_bytes(rr.content)
                    time.sleep(0.2)
                have[k] = p
        return cls({k: have[k] for k in want if k in have})

    @classmethod
    def cached(cls) -> Alti:
        have = {}
        for p in sorted(ALTI_DIR.glob("*_2_2056_5728.tif")):
            k = tuple(int(v) for v in p.name.split("_")[2].split("-"))
            have[k] = p  # sorted by name: newest year wins
        return cls(have)

    def covers(self, x: float, y: float) -> bool:
        return (int(x // 1000), int(y // 1000)) in self.paths

    def _tile(self, k: tuple[int, int]):
        if k not in self.arr:
            import numpy as np
            from PIL import Image

            p = self.paths.get(k)
            self.arr[k] = None if p is None else np.asarray(Image.open(p), dtype=np.float32)
        return self.arr[k]

    def height(self, x: float, y: float) -> float:
        """Bilinear, pixel centres at (k·1000 + 1 + 2i, (k+1)·1000 − 1 − 2j)."""
        k = (int(x // 1000), int(y // 1000))
        a = self._tile(k)
        if a is None:
            return math.nan
        fx = (x - k[0] * 1000 - 1) / 2
        fy = ((k[1] + 1) * 1000 - 1 - y) / 2
        i0 = min(498, max(0, int(fx)))
        j0 = min(498, max(0, int(fy)))
        tx = min(1.0, max(0.0, fx - i0))
        ty = min(1.0, max(0.0, fy - j0))
        v = (a[j0, i0] * (1 - tx) + a[j0, i0 + 1] * tx) * (1 - ty) + (
            a[j0 + 1, i0] * (1 - tx) + a[j0 + 1, i0 + 1] * tx) * ty
        return float(v)


# ---------------------------------------------------------------- imagery


def merc_px(lon, lat, z: int = Z):
    import numpy as np

    n = 2**z * 256
    lon = np.asarray(lon, dtype=np.float64)
    lat = np.radians(np.asarray(lat, dtype=np.float64))
    return (lon + 180) / 360 * n, (1 - np.log(np.tan(lat) + 1 / np.cos(lat)) / np.pi) / 2 * n


def px_lv95(px, py, z: int = Z):
    import numpy as np

    n = 2**z * 256
    lon = np.asarray(px) / n * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * np.asarray(py) / n))))
    return _TO_LV95.transform(lon, lat)


def box_tiles(box: Sequence[float]) -> tuple[int, int, int, int]:
    lon0, lat0 = _TO_WGS.transform(box[0], box[1])
    lon1, lat1 = _TO_WGS.transform(box[2], box[3])
    x0, y1 = merc_px([lon0], [lat0])
    x1, y0 = merc_px([lon1], [lat1])
    return int(x0[0] // 256), int(y0[0] // 256), int(x1[0] // 256), int(y1[0] // 256)


def prefetch(box: Sequence[float]) -> dict:
    from .aerial import Imagery

    img = Imagery(Z)
    tx0, ty0, tx1, ty1 = box_tiles(box)
    n = (tx1 - tx0 + 1) * (ty1 - ty0 + 1)
    missing = 0
    t0 = time.time()
    k = 0
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            if img._load(tx, ty) is None:
                missing += 1
            k += 1
            if k % 500 == 0:
                _log(f"    Luftbild {k}/{n} (neu {img.fetched}, {time.time() - t0:.0f}s)")
    return {"tiles": n, "fetched": img.fetched, "missing": missing}


def chunk_luma(tx: int, ty: int, nx: int, ny: int):
    """Luma (float32) of tiles tx…tx+nx−1, ty…ty+ny−1 with PAD px from neighbours; NaN-free
    (missing tiles = mean grey, flagged in the returned mask)."""
    import numpy as np
    from PIL import Image

    from .aerial import CACHE_DIR

    w, h = nx * 256 + 2 * PAD, ny * 256 + 2 * PAD
    out = np.full((h, w), 128.0, dtype=np.float32)
    ok = np.zeros((h, w), dtype=bool)
    for ix in range(-1, nx + 1):
        for iy in range(-1, ny + 1):
            p = CACHE_DIR / str(Z) / str(tx + ix) / f"{ty + iy}.jpeg"
            if not p.exists():
                continue
            with Image.open(p) as im:
                a = np.asarray(im.convert("L"), dtype=np.float32)
            x0, y0 = PAD + ix * 256, PAD + iy * 256
            sx0, sy0 = max(0, -x0), max(0, -y0)
            dx0, dy0 = max(0, x0), max(0, y0)
            dx1, dy1 = min(w, x0 + 256), min(h, y0 + 256)
            if dx1 <= dx0 or dy1 <= dy0:
                continue
            out[dy0:dy1, dx0:dx1] = a[sy0 : sy0 + dy1 - dy0, sx0 : sx0 + dx1 - dx0]
            ok[dy0:dy1, dx0:dx1] = True
    return out, ok


# ---------------------------------------------------------------- line filter


def line_kernel(theta: float, length: int = LINE_PX):
    """Thin line of ``length`` px at angle ``theta`` (image x right, y down), sum 1."""
    import numpy as np

    n = length | 1
    k = np.zeros((n, n), dtype=np.float32)
    c = n // 2
    for t in np.linspace(-c, c, 4 * n):
        x = c + t * math.cos(theta)
        y = c + t * math.sin(theta)
        x0, y0 = math.floor(x), math.floor(y)
        fx, fy = x - x0, y - y0
        for dx, dy, w in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)),
                          (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
            if 0 <= x0 + dx < n and 0 <= y0 + dy < n:
                k[y0 + dy, x0 + dx] += w
    return k / k.sum()


def line_filter(luma, n_angles: int = N_ANGLES):
    """(response, nx, ny): bright narrow line contrast (difference of Gaussians, luma units),
    averaged along straight pieces of ``LINE_PX`` in ``n_angles`` directions, minus the mean
    contrast around (isotropic) – a path adds up along its direction, grass texture does not.
    Dark objects (trees, shadows) and their surroundings are masked out."""
    import numpy as np
    from scipy import ndimage as ndi
    from scipy.signal import fftconvolve

    g1 = ndi.gaussian_filter(luma, DOG[0])
    g3 = ndi.gaussian_filter(luma, DOG[1])
    c = np.clip(g1 - g3, 0, CLIP_CONTRAST)
    sm = ndi.gaussian_filter(luma, 2.0)
    bg = ndi.median_filter(ndi.zoom(sm, 0.125, order=1), size=5)
    bg = ndi.zoom(bg, (sm.shape[0] / bg.shape[0], sm.shape[1] / bg.shape[1]), order=1)
    shadow = ndi.binary_dilation(sm < bg - SHADOW_DROP, iterations=SHADOW_PAD)
    c[shadow] = 0
    yy, xx = np.mgrid[-(LINE_PX // 2): LINE_PX // 2 + 1, -(LINE_PX // 2): LINE_PX // 2 + 1]
    disk = (xx**2 + yy**2 <= (LINE_PX // 2) ** 2).astype(np.float32)
    iso = fftconvolve(c, disk / disk.sum(), mode="same")
    best = np.full_like(luma, -np.inf)
    ang = np.zeros_like(luma)
    for k in range(n_angles):
        th = math.pi * k / n_angles
        r = fftconvolve(c, line_kernel(th), mode="same")
        m = r > best
        best[m] = r[m]
        ang[m] = th
    resp = np.clip(best - iso, 0, None).astype(np.float32)
    # wooded pasture: sunlit gaps between trees look like lines – no candidates where dark
    # objects cover more than TREE_SHARE of the surroundings
    raw_dark = sm < bg - SHADOW_DROP
    wooded = ndi.uniform_filter(raw_dark.astype(np.float32), TREE_WIN) > TREE_SHARE
    resp[shadow | wooded] = 0
    # normal across the line
    return resp, -np.sin(ang), np.cos(ang)


def thin(r, nx, ny):
    """Non-maximum suppression across the line (normal direction quantised to 4)."""
    import numpy as np

    ang = (np.degrees(np.arctan2(ny, nx)) + 180) % 180
    q = ((ang + 22.5) // 45).astype(np.int8) % 4  # 0: x, 1: diag, 2: y, 3: anti-diag
    pad = np.pad(r, 1)
    h, w = r.shape
    c = pad[1:-1, 1:-1]
    nb = {
        0: (pad[1:-1, 2:], pad[1:-1, :-2]),
        1: (pad[2:, 2:], pad[:-2, :-2]),
        2: (pad[2:, 1:-1], pad[:-2, 1:-1]),
        3: (pad[2:, :-2], pad[:-2, 2:]),
    }
    keep = np.zeros((h, w), dtype=bool)
    for k, (a, b) in nb.items():
        m = q == k
        keep |= m & (c >= a) & (c >= b)
    return keep & (r > 0)


def components(r, keep, low: float = LOW, high: float = HIGH, min_px: int = 0):
    """Hysteresis on the thinned lines; returns label image and list of (label, pixel count)."""
    import numpy as np
    from scipy import ndimage as ndi

    weak = keep & (r >= low)
    lab, n = ndi.label(weak, structure=np.ones((3, 3), dtype=bool))
    if n == 0:
        return lab, []
    strong = np.bincount(lab[keep & (r >= high)].ravel(), minlength=n + 1)
    size = np.bincount(lab.ravel(), minlength=n + 1)
    good = [(i, int(size[i])) for i in range(1, n + 1) if strong[i] > 0 and size[i] >= min_px]
    return lab, good


# ---------------------------------------------------------------- run over the box


def _box_roads(box: Sequence[float]) -> list:
    """All other swissTLM3D lines (roads, signed ways) in the box as flat LV95 xy – known, so
    roads do not count as false alarms. Cached per box (one pass over TLM_STRASSE)."""
    import gzip
    import pickle
    from array import array

    from . import tlmfull

    path = OUT / f"roads_{'_'.join(str(int(v)) for v in box)}.pkl.gz"
    if path.exists():
        with gzip.open(path, "rb") as f:
            return pickle.load(f)
    tlmfull.fetch(("strasse",))
    base = tlmfull.RAW / tlmfull.MEMBERS["strasse"][1]
    dbf = tlmfull.read_dbf(base.with_suffix(".dbf"), ("OBJEKTART",))
    out = []
    for (_, parts), rec in zip(tlmfull.read_shp(base.with_suffix(".shp")), dbf, strict=True):
        if rec.get("OBJEKTART") in tlmfull.WALK_OBJEKTART:
            continue
        for part in parts:
            xs = [q[0] for q in part]
            ys = [q[1] for q in part]
            if (max(xs) < box[0] - 50 or min(xs) > box[2] + 50 or max(ys) < box[1] - 50
                    or min(ys) > box[3] + 50):
                continue
            out.append(array("d", [c for q in part for c in q[:2]]))
    OUT.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wb") as f:
        pickle.dump(out, f)
    return out


def known_mask_lines(box: Sequence[float]):
    """Known ways in the box: signed network, OSM (all walkable), swissTLM3D walkable – as LV95
    lines with a source tag, plus the 'open land path' subset for recall."""
    from array import array

    from . import tlmfull, wayengine
    from .osm_extract import pbf_checksum
    from .trail_network import load_network

    def inside(flat, stride):
        xs, ys = flat[0::stride], flat[1::stride]
        return not (max(xs) < box[0] - 50 or min(xs) > box[2] + 50 or max(ys) < box[1] - 50
                    or min(ys) > box[3] + 50)

    out = []
    for flat in wayengine.osm_lines(pbf_checksum()):
        if inside(flat, 2):
            out.append(("osm", flat))
    ways, _ = tlmfull.read_ways(tlmfull.fetch(("strasse",)))
    for flat, oa, _bel, _kb in ways:
        if inside(flat, 3):
            out.append((f"tlm:{oa}", array("d", [v for i, v in enumerate(flat) if i % 3 != 2])))
    out += [("tlm:strasse", flat) for flat in _box_roads(box)]
    net = load_network()
    for li in range(len(net.cats)):
        a, b = net.offsets[li], net.offsets[li + 1]
        flat = array("d", [v / 10 for v in net.xy[2 * a : 2 * b]])
        if inside(flat, 2):
            out.append(("signed", flat))
    return out


def detect(box: Sequence[float], lc, alti,
           grid: Sequence[tuple[float, float]] = ((HIGH, LOW),)) -> list[dict]:
    """Candidates in the box (LV95 pixel clouds with stats) for every (high, low) threshold pair
    of ``grid`` (key ``g`` = index). Known ways are NOT used here (the evaluation hides them)."""
    from scipy import ndimage as ndi

    p = {"min_len_m": MIN_LEN_M}
    tx0, ty0, tx1, ty1 = box_tiles(box)
    m_per_px = 156543.03392 * math.cos(math.radians(46.82)) / 2**Z
    min_px = int(p["min_len_m"] / m_per_px)
    out: list[dict] = []
    t0 = time.time()
    for cx in range(tx0, tx1 + 1, CHUNK):
        for cy in range(ty0, ty1 + 1, CHUNK):
            nx_t = min(CHUNK, tx1 + 1 - cx)
            ny_t = min(CHUNK, ty1 + 1 - cy)
            luma, ok = chunk_luma(cx, cy, nx_t, ny_t)
            r, vx, vy = line_filter(luma)
            keep = thin(r, vx, vy)
            keep &= ndi.binary_erosion(ok, iterations=6)
            for gi, (high, low) in enumerate(grid):
                lab, good = components(r, keep, low, high, min_px)
                if good:
                    out += _cands(lab, good, r, cx, cy, nx_t, ny_t, box, m_per_px, gi)
            _log(f"    Ausschnitt {cx},{cy}: {len(out)} Kandidaten ({time.time() - t0:.0f}s)")
    return _plausible(out, lc, alti, p["min_len_m"])


def _cands(lab, good, r, cx, cy, nx_t, ny_t, box, m_per_px, gi) -> list[dict]:
    import numpy as np
    from scipy import ndimage as ndi

    out = []
    idx = ndi.find_objects(lab)
    for li, npx in good:
        sl = idx[li - 1]
        ys, xs = np.nonzero(lab[sl] == li)
        ys = ys + sl[0].start
        xs = xs + sl[1].start
        # inner part only (the padding belongs to the neighbour chunk)
        cxp = xs.mean()
        cyp = ys.mean()
        if not (PAD <= cxp < PAD + nx_t * 256 and PAD <= cyp < PAD + ny_t * 256):
            continue
        gx = (cx * 256 - PAD) + xs + 0.5
        gy = (cy * 256 - PAD) + ys + 0.5
        X, Y = px_lv95(gx, gy)
        X = np.asarray(X)
        Y = np.asarray(Y)
        if not (box[0] <= X.mean() <= box[2] and box[1] <= Y.mean() <= box[3]):
            continue
        # elongation: PCA of the pixel cloud
        cov = np.cov(np.vstack([X, Y])) if len(X) > 2 else np.eye(2)
        ev = np.sort(np.linalg.eigvalsh(cov))
        length = 4 * math.sqrt(max(ev[1], 1e-9))
        width = 4 * math.sqrt(max(ev[0], 1e-9))
        out.append({"x": X, "y": Y, "px": npx, "len_m": npx * m_per_px,
                    "span_m": length, "width_m": width, "g": gi,
                    "strength": float(r[ys, xs].mean())})
    return out


def _plausible(out: list[dict], lc, alti, min_len_m: float) -> list[dict]:
    """Plausibility: land cover (no forest/water), steepest 20 m and terrain slope from
    swissALTI3D, shape (long and narrow)."""
    import numpy as np

    from .wayclass import LC_FOREST, LC_WET

    kept = []
    for c in out:
        xs, ys = c["x"], c["y"]
        step = max(1, len(xs) // 40)
        codes = [lc.code(float(x), float(y)) for x, y in zip(xs[::step], ys[::step], strict=True)]
        c["forest"] = sum(1 for k in codes if k in (LC_FOREST, LC_WET)) / max(1, len(codes))
        # order points along the main axis, steepest 20 m
        ax = np.array([xs - xs.mean(), ys - ys.mean()])
        _w, v = np.linalg.eigh(np.cov(ax) if len(xs) > 2 else np.eye(2))
        t = v[:, -1] @ ax
        o = np.argsort(t)
        sx, sy = xs[o][::step], ys[o][::step]
        hz = np.array([alti.height(float(x), float(y)) for x, y in zip(sx, sy, strict=True)])
        tt = t[o][::step]
        g = 0.0
        for i in range(len(tt)):
            j = np.searchsorted(tt, tt[i] + 20)
            if j < len(tt) and tt[j] - tt[i] > 5:
                g = max(g, abs(hz[j] - hz[i]) / (tt[j] - tt[i]) * 100)
        c["grade_pct"] = g
        mx, my = float(xs.mean()), float(ys.mean())
        d = 4.0
        hx = (alti.height(mx + d, my) - alti.height(mx - d, my)) / (2 * d)
        hy = (alti.height(mx, my + d) - alti.height(mx, my - d)) / (2 * d)
        c["slope_deg"] = math.degrees(math.atan(math.hypot(hx, hy)))
        c["plausible"] = (c["forest"] < 0.3 and g <= MAX_GRADE_PCT
                          and c["slope_deg"] <= MAX_SLOPE_DEG
                          and c["span_m"] >= 0.8 * min_len_m
                          and c["width_m"] <= 0.25 * c["span_m"])
        kept.append(c)
    return kept


def _dist_mask(lines, box, res: float = 1.0):
    """Distance (m) to the nearest line on a 1-m raster over the box."""
    import numpy as np
    from PIL import Image, ImageDraw
    from scipy import ndimage as ndi

    w = int((box[2] - box[0]) / res) + 1
    h = int((box[3] - box[1]) / res) + 1
    im = Image.new("1", (w, h), 0)
    d = ImageDraw.Draw(im)
    for flat in lines:
        pts = [((x - box[0]) / res, (box[3] - y) / res) for x, y in zip(flat[0::2], flat[1::2],
                                                                         strict=True)]
        if len(pts) >= 2:
            d.line(pts, fill=1, width=1)
    a = np.asarray(im, dtype=bool)
    return ndi.distance_transform_edt(~a) * res


def evaluate(cands: list[dict], lines, lc, box: Sequence[float], dist=None) -> dict:
    """Recall and false alarms per half (calibration west, test east). ``dist``: distance raster
    to the known ways (``_dist_mask``), computed if not given."""
    import numpy as np

    from .wayclass import LC_FOREST, LC_OPEN, LC_ROCK, LC_ROCK_SPARSE, LC_SCREE, LC_SCREE_SPARSE

    if dist is None:
        dist = _dist_mask([flat for _src, flat in lines], box)
    cand_lines = []
    res = {}

    def dist_at(x, y):
        i = int(box[3] - y)
        j = int(x - box[0])
        if 0 <= i < dist.shape[0] and 0 <= j < dist.shape[1]:
            return float(dist[i, j])
        return math.inf

    # candidate pixel raster for recall (1 m)
    for c in cands:
        if c["plausible"]:
            cand_lines.append(c)
    hgt, wid = dist.shape
    cm = np.zeros((hgt, wid), dtype=bool)
    for c in cand_lines:
        i = (box[3] - c["y"]).astype(int)
        j = (c["x"] - box[0]).astype(int)
        m = (i >= 0) & (i < hgt) & (j >= 0) & (j < wid)
        cm[i[m], j[m]] = True
    from scipy import ndimage as ndi

    cdist = ndi.distance_transform_edt(~cm)
    open_codes = {LC_OPEN, LC_ROCK, LC_ROCK_SPARSE, LC_SCREE, LC_SCREE_SPARSE}
    for half, (x0, x1) in (("kalibrierung_west", (box[0], SPLIT_X)),
                           ("pruefung_ost", (SPLIT_X, box[2]))):
        area_km2 = (x1 - x0) * (box[3] - box[1]) / 1e6
        # recall over known paths (OSM path/footway/track and swissTLM3D 1m Weg/Spur/Fragment and
        # signed lines) in open land, sampled every 5 m
        tot = hit = 0.0
        for src, flat in lines:
            if src.startswith("tlm:") and src not in ("tlm:1m Weg", "tlm:1m Wegfragment",
                                                     "tlm:Markierte Spur"):
                continue
            xs, ys = flat[0::2], flat[1::2]
            for k in range(len(xs) - 1):
                ax, ay, bx, by = xs[k], ys[k], xs[k + 1], ys[k + 1]
                L = math.hypot(bx - ax, by - ay)
                n = max(1, int(L / 5))
                for q in range(n):
                    x = ax + (bx - ax) * q / n
                    y = ay + (by - ay) * q / n
                    if not (x0 <= x < x1 and box[1] <= y <= box[3]):
                        continue
                    if lc.code(x, y) not in open_codes:
                        continue
                    tot += L / n
                    i = int(box[3] - y)
                    j = int(x - box[0])
                    if 0 <= i < hgt and 0 <= j < wid and cdist[i, j] <= HIT_M:
                        hit += L / n
        for c in cand_lines:
            c["known_m"] = float(np.median([dist_at(float(x), float(y)) for x, y in
                                            zip(c["x"][::4], c["y"][::4], strict=True)]))
        fa = [c for c in cand_lines if x0 <= c["x"].mean() < x1
              and np.median([dist_at(float(x), float(y)) for x, y in
                             zip(c["x"][::4], c["y"][::4], strict=True)]) > KNOWN_M]
        allc = [c for c in cand_lines if x0 <= c["x"].mean() < x1]
        res[half] = {
            "area_km2": round(area_km2, 1),
            "known_open_km": round(tot / 1000, 2),
            "recall": round(hit / tot, 3) if tot else None,
            "candidates": len(allc),
            "false_alarms": len(fa),
            "false_alarms_per_km2": round(len(fa) / area_km2, 2),
            "false_alarm_km_per_km2": round(sum(c["len_m"] for c in fa) / 1000 / area_km2, 3),
            "forest_share_of_known": None,
        }
        _ = LC_FOREST
    return res


def review_sheet(cands: list[dict], path: Path, pick, n: int = 24, half_m: float = 60.0) -> int:
    """Contact sheet of aerial chips (120 m) around a random sample of candidates, candidate in
    red – for checking by eye what the detector finds."""
    import random

    import numpy as np
    from PIL import Image, ImageDraw

    from .aerial import CACHE_DIR

    sel = [c for c in cands if pick(c)]
    random.Random(7).shuffle(sel)
    sel = sel[:n]
    cols = 6
    size = 256
    sheet = Image.new("RGB", (cols * size, max(1, math.ceil(len(sel) / cols)) * size), "white")
    for k, c in enumerate(sel):
        mx, my = float(c["x"].mean()), float(c["y"].mean())
        lon, lat = _TO_WGS.transform([mx - half_m, mx + half_m], [my + half_m, my - half_m])
        px, py = merc_px(lon, lat)
        x0, y0, x1, y1 = int(px[0]), int(py[0]), int(px[1]), int(py[1])
        chip = Image.new("RGB", (x1 - x0, y1 - y0))
        for tx in range(x0 // 256, x1 // 256 + 1):
            for ty in range(y0 // 256, y1 // 256 + 1):
                p = CACHE_DIR / str(Z) / str(tx) / f"{ty}.jpeg"
                if p.exists():
                    with Image.open(p) as im:
                        chip.paste(im.convert("RGB"), (tx * 256 - x0, ty * 256 - y0))
        cx, cy = merc_px(*_TO_WGS.transform(c["x"], c["y"]))
        d = ImageDraw.Draw(chip)
        for a, b in zip(np.asarray(cx) - x0, np.asarray(cy) - y0, strict=True):
            d.point((float(a), float(b)), fill=(255, 40, 40))
        sheet.paste(chip.resize((size, size)), ((k % cols) * size, (k // cols) * size))
    sheet.save(path)
    return len(sel)


def main(argv: Sequence[str] = ()) -> None:
    from .wayclass import LandCover

    t0 = time.time()
    OUT.mkdir(parents=True, exist_ok=True)
    st = prefetch(BOX)
    _log(f"  Luftbild: {st} ({time.time() - t0:.0f}s)")
    alti = Alti.for_box(BOX)
    _log(f"  swissALTI3D: {len(alti.paths)} Kacheln ({time.time() - t0:.0f}s)")
    if "--fetch-only" in argv:
        return
    lc = LandCover()
    lines = known_mask_lines(BOX)
    _log(f"  bekannte Linien: {len(lines)} ({time.time() - t0:.0f}s)")
    cands = detect(BOX, lc, alti, GRID)
    _log(f"  Kandidaten: {len(cands)}, plausibel {sum(c['plausible'] for c in cands)} "
         f"({time.time() - t0:.0f}s)")
    dist = _dist_mask([flat for _src, flat in lines], BOX)
    per_g = {}
    for gi, (high, low) in enumerate(GRID):
        per_g[gi] = evaluate([c for c in cands if c["g"] == gi], lines, lc, BOX, dist)
        _log(f"    Schwelle {high}/{low}: {json.dumps(per_g[gi], ensure_ascii=False)}")
    # thresholds chosen on the calibration half only: highest recall with few false alarms
    cal = {gi: e["kalibrierung_west"] for gi, e in per_g.items()}
    ok = [gi for gi, e in cal.items() if e["false_alarms_per_km2"] <= ACCEPT_FA_PER_KM2]
    chosen = (max(ok, key=lambda gi: cal[gi]["recall"] or 0) if ok
              else min(cal, key=lambda gi: cal[gi]["false_alarms_per_km2"]))
    ev = per_g[chosen]
    test = ev["pruefung_ost"]
    accepted = (test["recall"] or 0) >= ACCEPT_RECALL and (
        test["false_alarms_per_km2"] <= ACCEPT_FA_PER_KM2)
    doc = {
        "box_lv95": BOX, "split_x": SPLIT_X, "zoom": Z, "line_px": LINE_PX, "angles": N_ANGLES,
        "dog_px": DOG, "grid": GRID, "chosen": GRID[chosen], "min_len_m": MIN_LEN_M,
        "known_m": KNOWN_M, "hit_m": HIT_M,
        "accept": {"fa_per_km2": ACCEPT_FA_PER_KM2, "recall": ACCEPT_RECALL},
        "imagery": st, "alti_tiles": len(alti.paths), "evaluation": ev,
        "all_thresholds": {f"{GRID[g][0]}/{GRID[g][1]}": e for g, e in per_g.items()},
        "accepted": accepted, "seconds": round(time.time() - t0),
    }
    (OUT / "pilot.json").write_text(json.dumps(doc, indent=1), encoding="utf-8")
    cands = [c for c in cands if c["g"] == chosen]
    review_sheet(cands, OUT / "review_fa.png", lambda c: c["plausible"]
                 and c["x"].mean() >= SPLIT_X and c.get("known_m", 0) > KNOWN_M)
    review_sheet(cands, OUT / "review_hit.png", lambda c: c["plausible"]
                 and c["x"].mean() >= SPLIT_X and c.get("known_m", 99) <= KNOWN_M)
    # candidates for review (LV95 → WGS, simplified to every 4th pixel)
    import numpy as np

    feats = []
    for c in cands:
        o = c["x"].argsort()
        lon, lat = _TO_WGS.transform(c["x"][o][::4], c["y"][o][::4])
        feats.append({"type": "Feature", "properties": {
            k: (bool(v) if isinstance(v, (bool, np.bool_)) else round(float(v), 2)
                if isinstance(v, (float, np.floating)) else v) for k, v in c.items()
            if k not in ("x", "y")},
            "geometry": {"type": "MultiPoint", "coordinates": [[round(a, 6), round(b, 6)]
                                                                for a, b in zip(lon, lat, strict=True)]}})
    with (OUT / "candidates.geojson").open("w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f)
    _log(f"  Bewertung: {json.dumps(ev, ensure_ascii=False)}; übernommen: {accepted}")


if __name__ == "__main__":
    main(sys.argv[1:])

