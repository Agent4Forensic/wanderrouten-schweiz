"""Way engine, stage 3: classification per way section – surface shares, steepness, height,
exposure and an estimated difficulty T1–T6 with reasons (DECISIONS.md 108).

Everything here is an **estimate** ("Schätzung") with a confidence level; OSM ``sac_scale`` takes
precedence wherever it exists and is shown next to it. Unknown stays "ungeprüft".

Inputs (open data only):

* the routable network (``data/trailgraph``, written by ``trailgraph.py``): edges with simplified
  geometry and heights (swissTLM3D 3D lines for swisstopo ways, DEM z13 for OSM ways);
* swissTLM3D ``TLM_BODENBEDECKUNG`` (land cover polygons, ``tlmfull.py``): Fels, Fels locker,
  Felsblöcke, Lockergestein (Geröll), Gletscher, Schneefeld/Toteis, Wald, Gebüschwald,
  Gehölzfläche, Feuchtgebiet, Gewässer. No polygon = open land ("Wiese/offen");
* terrain heights: swissALTI3D 2 m where cached for a region (``aerialpaths.Alti``, pilot region),
  else Mapzen Terrain Tiles z13 (≈ 13 m, smooths ridges) – the source is stored per section and
  the confidence is lower with z13.

Per edge (only edges reaching ``MIN_Z_M``): sections of at most ``SECTION_M``; per section the
shares of the six surface classes (points every ``STEP_M``), steepest ``GRADE_WINDOW_M`` of the
way, height min/max, terrain slope (80th percentile of the slope at the points, central
differences ±``SLOPE_D_M``), cross slope (slope component across the way, 80th percentile) and
the estimate. Rules ``estimate`` were written down **before** comparing with OSM ``sac_scale`` and
the signed categories (``validate``), from the SAC hiking scale descriptions (T1 "keine
Absturzgefahr", T2 "Gelände teilweise steil", T3 "Geröll, weglose Schrofen", T4 "ziemlich
exponiert, heikle Grashalden, apere Gletscher", T5 "steile Schrofen, Gletscher und Firnfelder",
T6 "sehr exponiert").

Output ``data/wayclass/<tx>_<ty>.json.gz`` (same 0.1° tiles as the graph; an edge in every tile it
touches) + ``index.json``. Loaded by the app only on click.
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import struct
import sys
import time
from collections import OrderedDict
from collections.abc import Sequence
from pathlib import Path

from pyproj import Transformer

from .config import DATA

OUT_DIR = DATA / "wayclass"
FORMAT = 1
MIN_Z_M = 900.0  # "in den Bergen": edges whose highest point is below are skipped
SECTION_M = 250.0
STEP_M = 10.0
SLOPE_D_M = 15.0
GRADE_WINDOW_M = 50.0
RES_M = 5.0
BLOCK_M = 10_000.0

# land cover raster codes (0 = no polygon = open land)
LC_OPEN, LC_ROCK, LC_ROCK_SPARSE, LC_SCREE, LC_SCREE_SPARSE, LC_ICE, LC_FOREST, LC_WET = range(8)
LC_OF = {
    "Fels": LC_ROCK, "Felsbloecke": LC_ROCK, "Fels locker": LC_ROCK_SPARSE,
    "Felsbloecke locker": LC_ROCK_SPARSE, "Lockergestein": LC_SCREE,
    "Lockergestein locker": LC_SCREE_SPARSE, "Gletscher": LC_ICE, "Schneefeld Toteis": LC_ICE,
    "Wald": LC_FOREST, "Wald offen": LC_FOREST, "Gebueschwald": LC_FOREST,
    "Gehoelzflaeche": LC_FOREST, "Feuchtgebiet": LC_WET, "Stehende Gewaesser": LC_WET,
    "Fliessgewaesser": LC_WET,
}
# six user classes (order of the shares in the output)
SHARE_KEYS = ("fels", "geroell", "wiese", "wald", "gletscher", "nass")
# raster code → (share index, weight); "locker" = half rock/scree, half open land
SHARE_OF = {
    LC_OPEN: ((2, 1.0),), LC_ROCK: ((0, 1.0),), LC_ROCK_SPARSE: ((0, 0.5), (2, 0.5)),
    LC_SCREE: ((1, 1.0),), LC_SCREE_SPARSE: ((1, 0.5), (2, 0.5)), LC_ICE: ((4, 1.0),),
    LC_FOREST: ((3, 1.0),), LC_WET: ((5, 1.0),),
}

# reasons (bits), shown as text in the app
R_SLOPE, R_ROCK, R_SCREE, R_ICE, R_GRADE, R_HIGH, R_TRACK, R_WET, R_EXPOSED = (
    1 << i for i in range(9))
REASON_KEYS = ("steiles Gelände", "Fels", "Geröll", "Gletscher/Firn", "steiler Weg", "Höhe",
               "Fahrweg", "nass", "ausgesetzt")
DEM_Z13, DEM_ALTI = 1, 2
CONF_LOW, CONF_MID = 1, 2

_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)
_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- land cover raster


class LandCover:
    """swissTLM3D land cover as 5-m raster blocks (lazy, LRU). Index: polygon bounding boxes from
    the shapefile record headers, per block the (file, offset) of the polygons touching it."""

    def __init__(self, files: Sequence[Path] | None = None, keep: int = 24) -> None:
        from . import tlmfull

        if files is None:
            tlmfull.fetch(("bb_ost", "bb_west"))
            files = [tlmfull.RAW / (tlmfull.MEMBERS[k][1] + ".shp") for k in ("bb_ost", "bb_west")]
        self.files = list(files)
        self.handles = [f.open("rb") for f in self.files]
        self.by_block: dict[tuple[int, int], list[tuple[int, int, int]]] = {}
        self.keep = keep
        self.cache: OrderedDict[tuple[int, int], bytes] = OrderedDict()
        self.n = round(BLOCK_M / RES_M)
        t0 = time.time()
        npoly = 0
        for fi, shp in enumerate(self.files):
            codes = [LC_OF.get(r["OBJEKTART"], LC_OPEN)
                     for r in tlmfull.read_dbf(shp.with_suffix(".dbf"), ("OBJEKTART",))]
            shx = shp.with_suffix(".shx").read_bytes()
            f = self.handles[fi]
            for i in range((len(shx) - 100) // 8):
                off = struct.unpack_from(">i", shx, 100 + 8 * i)[0] * 2
                code = codes[i]
                if code == LC_OPEN:
                    continue
                f.seek(off + 8)
                head = f.read(36)
                typ = struct.unpack_from("<i", head, 0)[0]
                if typ == 0:
                    continue
                x0, y0, x1, y1 = struct.unpack_from("<4d", head, 4)
                for bx in range(math.floor(x0 / BLOCK_M), math.floor(x1 / BLOCK_M) + 1):
                    for by in range(math.floor(y0 / BLOCK_M), math.floor(y1 / BLOCK_M) + 1):
                        self.by_block.setdefault((bx, by), []).append((fi, off, code))
                npoly += 1
        _log(f"    Bodenbedeckung: {npoly} Flächen indexiert ({time.time() - t0:.0f}s)")

    def _polygon(self, fi: int, off: int) -> list[list[tuple[float, float]]]:
        f = self.handles[fi]
        f.seek(off + 4)
        (clen,) = struct.unpack(">i", f.read(4))
        body = f.read(clen * 2)
        nparts, npts = struct.unpack_from("<ii", body, 36)
        parts = list(struct.unpack_from(f"<{nparts}i", body, 44))
        xy = struct.unpack_from(f"<{2 * npts}d", body, 44 + 4 * nparts)
        out = []
        for a, b in itertools.pairwise([*parts, npts]):
            out.append([(xy[2 * i], xy[2 * i + 1]) for i in range(a, b)])
        return out

    def _draw(self, key: tuple[int, int]) -> bytes:
        from PIL import Image, ImageDraw

        n = self.n
        im = Image.new("L", (n, n), LC_OPEN)
        x0, y1 = key[0] * BLOCK_M, (key[1] + 1) * BLOCK_M
        # rock/scree last: they matter most for difficulty where polygons touch
        polys = sorted(self.by_block.get(key, ()), key=lambda p: -p[2])
        for fi, off, code in polys:
            rings = self._polygon(fi, off)
            pix = [[((x - x0) / RES_M, (y1 - y) / RES_M) for x, y in r] for r in rings]
            xs = [p[0] for r in pix for p in r]
            ys = [p[1] for r in pix for p in r]
            bx0, by0 = max(0, math.floor(min(xs))), max(0, math.floor(min(ys)))
            bx1, by1 = min(n, math.ceil(max(xs)) + 1), min(n, math.ceil(max(ys)) + 1)
            if bx1 <= bx0 or by1 <= by0:
                continue
            mask = Image.new("1", (bx1 - bx0, by1 - by0), 0)
            md = ImageDraw.Draw(mask)
            outer_sign = None
            for r in pix:
                if len(r) < 3:
                    continue
                area = sum(a[0] * b[1] - b[0] * a[1] for a, b in itertools.pairwise(r))
                if outer_sign is None:
                    outer_sign = area > 0
                fill = 1 if (area > 0) == outer_sign else 0
                md.polygon([(x - bx0, y - by0) for x, y in r], fill=fill)
            im.paste(code, (bx0, by0, bx1, by1), mask)
        return im.tobytes()

    def code(self, x: float, y: float) -> int:
        key = (math.floor(x / BLOCK_M), math.floor(y / BLOCK_M))
        if key not in self.by_block:
            return LC_OPEN
        buf = self.cache.get(key)
        if buf is None:
            buf = self._draw(key)
            self.cache[key] = buf
            if len(self.cache) > self.keep:
                self.cache.popitem(last=False)
        else:
            self.cache.move_to_end(key)
        n = self.n
        px = min(n - 1, int((x - key[0] * BLOCK_M) / RES_M))
        py = min(n - 1, int(((key[1] + 1) * BLOCK_M - y) / RES_M))
        return buf[py * n + px]


# ---------------------------------------------------------------- terrain


class Terrain:
    """Height in LV95: swissALTI3D (2 m) where cached, else DEM z13. ``source(x, y)`` says which."""

    def __init__(self, alti=None) -> None:
        from .wildpaths import Dem

        self.dem = Dem()
        self.alti = alti

    def source(self, x: float, y: float) -> int:
        return DEM_ALTI if self.alti is not None and self.alti.covers(x, y) else DEM_Z13

    def heights(self, pts: Sequence[tuple[float, float]], src: int) -> list[float]:
        if src == DEM_ALTI:
            return [self.alti.height(x, y) for x, y in pts]
        lon, lat = _TO_WGS.transform([p[0] for p in pts], [p[1] for p in pts])
        return [self.dem.height(a, b) for a, b in zip(lon, lat, strict=True)]


# ---------------------------------------------------------------- rules (written before validating)


def estimate(shares: Sequence[float], slope_deg: float, cross_deg: float, grade_pct: float,
             z_max: float, way: int) -> tuple[int, int]:
    """(T 1–6, reason bits). ``shares`` in the order of ``SHARE_KEYS`` (0–1), ``slope_deg`` terrain
    slope, ``cross_deg`` slope across the way, ``grade_pct`` steepest 50 m of the way, ``way``
    trailgraph WAY_* code (2 Fahrweg, 3 Strasse). NaN slope → only the other rules."""
    rock, scree, _open, _forest, ice, wet = shares
    t = 1
    why = 0
    if not math.isnan(slope_deg):
        st = 1 if slope_deg < 15 else 2 if slope_deg < 25 else 3 if slope_deg < 35 else 4 if (
            slope_deg < 42) else 5
        if st > t:
            t, why = st, why | R_SLOPE
    if not math.isnan(cross_deg) and cross_deg >= 30:
        why |= R_EXPOSED
        t = max(t, 3)
    if grade_pct >= 30:
        g = 2 if grade_pct < 45 else 3 if grade_pct < 70 else 4
        t = max(t, g)
        why |= R_GRADE
    if rock >= 0.3:
        why |= R_ROCK
        r = 4 if (not math.isnan(slope_deg) and slope_deg >= 35) else 3
        if rock >= 0.5 and not math.isnan(slope_deg) and slope_deg >= 45:
            r = 6
        t = max(t, r)
    if scree >= 0.3:
        why |= R_SCREE
        t = max(t, 3)
    if ice > 0.02:
        why |= R_ICE
        t = max(t, 5 if ice >= 0.3 else 4)
    if wet >= 0.3:
        why |= R_WET
    if z_max >= 3000:
        why |= R_HIGH
        t = max(t, 3)
    elif z_max >= 2500:
        why |= R_HIGH
        t = max(t, 2)
    if way in (2, 3) and ice <= 0.02 and rock < 0.3:
        why |= R_TRACK
        t = min(t, 2)
    return t, why


# ---------------------------------------------------------------- per edge


def _pct(vals: Sequence[float], q: float) -> float:
    v = sorted(x for x in vals if not math.isnan(x))
    if not v:
        return math.nan
    return v[min(len(v) - 1, int(q * len(v)))]


def _resample(xy: Sequence[tuple[float, float]], z: Sequence[float], step: float):
    cum = [0.0]
    for a, b in itertools.pairwise(xy):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    L = cum[-1]
    n = max(1, math.ceil(L / step))
    out = []
    j = 1
    for k in range(n + 1):
        s = L * k / n
        while j < len(cum) - 1 and cum[j] < s:
            j += 1
        seg = cum[j] - cum[j - 1] or 1.0
        t = (s - cum[j - 1]) / seg
        a, b = xy[j - 1], xy[j]
        dx, dy = b[0] - a[0], b[1] - a[1]
        dl = math.hypot(dx, dy) or 1.0
        out.append((a[0] + t * dx, a[1] + t * dy, z[j - 1] + t * (z[j] - z[j - 1]), dx / dl, dy / dl, s))
    return out, L


def classify_edge(lon_q: Sequence[int], lat_q: Sequence[int], z_dm: Sequence[int], way_runs,
                  lc: LandCover, terrain: Terrain) -> list[list]:
    """Sections of one edge: [f0, f1, 6 shares (%), slope°, cross°, grade %, z min, z max, T,
    reasons, dem source, confidence]."""
    xs, ys = _TO_LV95.transform([v / 1e6 for v in lon_q], [v / 1e6 for v in lat_q])
    xy = list(zip(xs, ys, strict=True))
    pts, L = _resample(xy, [v / 10 for v in z_dm], STEP_M)
    if L <= 0:
        return []
    nsec = max(1, math.ceil(L / SECTION_M))
    src = terrain.source(pts[len(pts) // 2][0], pts[len(pts) // 2][1])
    d = SLOPE_D_M if src == DEM_Z13 else 4.0
    probe = []
    for x, y, *_ in pts:
        probe += [(x + d, y), (x - d, y), (x, y + d), (x, y - d)]
    h = terrain.heights(probe, src)
    slope, cross = [], []
    for i, (_x, _y, _z, ux, uy, _s) in enumerate(pts):
        gx = (h[4 * i] - h[4 * i + 1]) / (2 * d)
        gy = (h[4 * i + 2] - h[4 * i + 3]) / (2 * d)
        if math.isnan(gx) or math.isnan(gy):
            slope.append(math.nan)
            cross.append(math.nan)
            continue
        slope.append(math.degrees(math.atan(math.hypot(gx, gy))))
        cross.append(math.degrees(math.atan(abs(-uy * gx + ux * gy))))
    codes = [lc.code(p[0], p[1]) for p in pts]
    out = []
    for k in range(nsec):
        s0, s1 = L * k / nsec, L * (k + 1) / nsec
        idx = [i for i, p in enumerate(pts) if s0 <= p[5] <= s1] or [0]
        sh = [0.0] * 6
        for i in idx:
            for si, w in SHARE_OF[codes[i]]:
                sh[si] += w
        tot = sum(sh) or 1.0
        sh = [v / tot for v in sh]
        zs = [pts[i][2] for i in idx]
        # steepest window of the way within the section
        g = 0.0
        w = max(1, round(GRADE_WINDOW_M / STEP_M))
        for a in range(len(idx) - w):
            i0, i1 = idx[a], idx[a + w]
            ds = pts[i1][5] - pts[i0][5]
            if ds > 0:
                g = max(g, abs(pts[i1][2] - pts[i0][2]) / ds * 100)
        sl = _pct([slope[i] for i in idx], 0.8)
        cr = _pct([cross[i] for i in idx], 0.8)
        frac = (s0 + s1) / 2 / L
        way = 0
        acc = 0.0
        for m, kind in way_runs:
            acc += m
            if frac * sum(r[0] for r in way_runs) <= acc:
                way = kind & 7
                break
        t, why = estimate(sh, sl, cr, g, max(zs), way)
        out.append([round(s0 / L, 3), round(s1 / L, 3), *[round(v * 100) for v in sh],
                    -1 if math.isnan(sl) else round(sl), -1 if math.isnan(cr) else round(cr),
                    round(g), round(min(zs)), round(max(zs)), t, why, src,
                    CONF_MID if src == DEM_ALTI else CONF_LOW])
    return out


# ---------------------------------------------------------------- validation


def validate(rows: Sequence[tuple[int, int, int]]) -> dict:
    """rows: (attr, estimated T of the edge = max over sections, length m). Compares with OSM
    ``sac_scale`` (unsigned edges that carry it) and with the signed categories."""
    from .wildpaths import SAC_SHIFT

    conf = [[0] * 7 for _ in range(7)]
    cat = [[0] * 7 for _ in range(3)]
    for attr, t, _m in rows:
        c = attr & 3
        if c == 3:
            sac = (attr >> SAC_SHIFT) & 7
            if sac:
                conf[sac][t] += 1
        else:
            cat[c][t] += 1
    n = sum(sum(r) for r in conf)
    exact = sum(conf[i][i] for i in range(7))
    near = sum(conf[i][j] for i in range(7) for j in range(7) if abs(i - j) <= 1 and i)
    # signed: Wanderweg ≈ T1–T2, Bergwanderweg T2–T3, Alpinwanderweg T4–T6 (SAC/BAFU mapping)
    ok_rng = ((1, 2), (2, 3), (4, 6))
    cat_ok = [sum(cat[c][t] for t in range(ok_rng[c][0], ok_rng[c][1] + 1)) for c in range(3)]
    return {
        "osm_sac_edges": n,
        "osm_exact": round(exact / n, 3) if n else None,
        "osm_within_1": round(near / n, 3) if n else None,
        "osm_confusion": {f"T{i}": conf[i][1:] for i in range(1, 7)},
        "signed_edges": [sum(r) for r in cat],
        "signed_in_range": [round(cat_ok[c] / max(1, sum(cat[c])), 3) for c in range(3)],
        "signed_hist": {k: cat[c][1:] for c, k in enumerate(("wanderweg", "bergwanderweg",
                                                              "alpinwanderweg"))},
    }


# ---------------------------------------------------------------- main


def build(out_dir: Path = OUT_DIR, graph_dir: Path = DATA / "trailgraph", alti=None,
          bbox: tuple[float, float, float, float] | None = None) -> dict:
    """``bbox`` (lon0, lat0, lon1, lat1) limits the run to a region (tests, pilot)."""
    from .trailgraph import decode_tile

    t0 = time.time()
    index = json.loads((graph_dir / "index.json").read_text(encoding="utf-8"))
    lc = LandCover()
    terrain = Terrain(alti)
    keys = sorted(index["tiles"])
    if bbox:
        keys = [k for k in keys
                if bbox[0] <= (int(k.split("_")[0]) + 0.5) / 10 <= bbox[2] + 0.1
                and bbox[1] <= (int(k.split("_")[1]) + 0.5) / 10 <= bbox[3] + 0.1]
    # LV95 block order keeps the land cover LRU warm: tiles west → east, south → north
    done: dict[int, list] = {}
    tiles_of: dict[int, list[str]] = {}
    rows_val: list[tuple[int, int, int]] = []
    n_edges = 0
    for ti, key in enumerate(keys):
        data = (graph_dir / "t" / f"{key}.bin.gz").read_bytes()
        _, _, edges = decode_tile(data)
        for e in edges:
            tiles_of.setdefault(e.id, []).append(key)
            if e.id in done:
                continue
            if max(e.z_dm) < MIN_Z_M * 10:
                done[e.id] = []
                continue
            secs = classify_edge(e.lon, e.lat, e.z_dm, e.runs, lc, terrain)
            done[e.id] = secs
            n_edges += 1
            if secs:
                rows_val.append((e.attr, max(s[13] for s in secs), e.length_dm // 10))
        if ti % 20 == 0:
            _log(f"    Kachel {ti + 1}/{len(keys)}: {n_edges} Kanten eingestuft "
                 f"({time.time() - t0:.0f}s)")
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.json.gz"):
        old.unlink()
    per_tile: dict[str, dict[str, list]] = {}
    for eid, secs in done.items():
        if not secs:
            continue
        for k in tiles_of[eid]:
            per_tile.setdefault(k, {})[str(eid)] = secs
    sizes = {}
    for k, doc in per_tile.items():
        raw = json.dumps({"v": FORMAT, "e": doc}, separators=(",", ":")).encode()
        gz = gzip.compress(raw, compresslevel=9, mtime=0)
        (out_dir / f"{k}.json.gz").write_bytes(gz)
        sizes[k] = len(gz)
    val = validate(rows_val)
    t_hist = [0] * 7
    for _a, t, m in rows_val:
        t_hist[t] += m
    meta = {
        "format": FORMAT,
        "built": time.strftime("%Y-%m-%d"),
        "graph_built": index.get("built"),
        "fields": ["f0", "f1", *[f"{k}_pct" for k in SHARE_KEYS], "slope_deg", "cross_deg",
                   "grade_pct", "z_min", "z_max", "t", "reasons", "dem", "confidence"],
        "share_keys": list(SHARE_KEYS),
        "reason_keys": list(REASON_KEYS),
        "rules": {"min_z_m": MIN_Z_M, "section_m": SECTION_M, "step_m": STEP_M,
                  "slope_d_m": SLOPE_D_M, "raster_m": RES_M},
        "sources": {
            "land_cover": "swissTLM3D TLM_BODENBEDECKUNG (© swisstopo)",
            "dem": {"1": "Mapzen Terrain Tiles z13 (grob)", "2": "swissALTI3D 2 m (© swisstopo)"},
        },
        "edges": n_edges,
        "km_by_t": {f"T{i}": round(t_hist[i] / 1000) for i in range(1, 7)},
        "validation": val,
        "bytes_total": sum(sizes.values()),
        "tiles": sizes,
    }
    (out_dir / "index.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
    _log(f"  Einstufung: {n_edges} Kanten, {len(sizes)} Kacheln, "
         f"{meta['bytes_total'] / 1e6:.1f} MB; km je T: {meta['km_by_t']}")
    _log(f"  Prüfung: {json.dumps(val, ensure_ascii=False)} ({time.time() - t0:.0f}s)")
    return meta


def main(argv: Sequence[str] = ()) -> None:
    alti = None
    if "--alti" in argv:
        from .aerialpaths import Alti

        alti = Alti.cached()
    build(alti=alti)


if __name__ == "__main__":
    main(sys.argv[1:])
