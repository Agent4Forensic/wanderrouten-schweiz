"""Baked relief shading from swissALTI3D (2 m): DECISIONS Nr. 115, package B.

The app used to compute the shading at run time from 30 m Terrarium tiles (MapLibre ``hillshade``
layer): PNG decode, border backfill and shading on the main thread of the web view. Here the shading
is computed once, from the 2 m model, and stored as ready-made RGBA tiles (WebP) in an MBTiles file.
At run time the map only shows them (a plain raster layer).

Per unit (one tile of zoom 12) the heights are cut from the 2 m tiles, warped to Web Mercator at the
resolution of the finest level (512 px tiles: zoom 15 -> 1.6 m per pixel) and shaded; the coarser
levels (14, 13, 12) are made from the same heights, block-averaged. Levels below 12 come from the
coarse model (``--coarse``, package B2).

    python -m pipeline.shade_tiles --bbox 7.95,46.55,8.1,46.62 --out data/world/shade-pilot.mbtiles
    python -m pipeline.shade_tiles --preview eiger --out /tmp/x.mbtiles   # also writes PNG previews

Shading = soft multidirectional light (like MapLibre) + curvature (ridges light, gullies dark: the
structure of a mountain) + steepness (walls darker). The look is shadow/highlight with alpha over
the ground colours, the same semantics as the MapLibre layer it replaces.
"""

from __future__ import annotations

import argparse
import io
import math
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from .config import CACHE

WORLD = 40075016.685578488  # Web Mercator circumference, m
TILE_PX = 512
MAX_Z = 15  # 512 px at z15 = 1.63 m per pixel (the 2 m source is no finer)
UNIT_Z = 12
MARGIN = 64  # px at MAX_Z around the unit (shading kernels, seams between units)
ALTI_STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items"
ALTI_DIR = CACHE / "alti-world"
UA = "wanderrouten-schweiz-pipeline (relief shading)"

SHADOW = (55, 66, 78)
LIGHT = (255, 250, 240)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- geometry


def tile_origin(z: int, x: int, y: int) -> tuple[float, float, float]:
    """(west, north, size) of a tile in Web Mercator metres."""
    size = WORLD / 2**z
    return -WORLD / 2 + x * size, WORLD / 2 - y * size, size


def lonlat_to_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return min(max(x, 0), n - 1), min(max(y, 0), n - 1)


# ---------------------------------------------------------------- swissALTI3D download


class Polite:
    """Keeps the load on the servers low (Jan, 2026-12-14: never overload external servers).

    - at most ``rate`` requests per second over all threads (one gate), STAC at most one per second
    - on 429/5xx: wait (``Retry-After`` or 5, 10, 20, 40 s), and slow the gate down by half
    - after ``MAX_FAIL`` failures in a row the run stops, instead of hammering a server that is down
    """

    MAX_FAIL = 6

    def __init__(self, rate: float = 2.0) -> None:
        self.interval = 1.0 / rate
        self._lock = threading.Lock()
        self._next = 0.0
        self.fails = 0

    def wait(self, min_interval: float = 0.0) -> None:
        with self._lock:
            now = time.monotonic()
            at = max(self._next, now)
            self._next = at + max(self.interval, min_interval)
        if at > now:
            time.sleep(at - now)

    def get(
        self, url: str, *, params: dict | None = None, min_interval: float = 0.0, timeout: int = 120
    ):
        import requests

        last: Exception | None = None
        for attempt in range(5):
            if self.fails >= self.MAX_FAIL:
                raise RuntimeError(f"stopped: {self.fails} failed requests in a row ({url})")
            self.wait(min_interval)
            try:
                r = requests.get(url, params=params, headers={"User-Agent": UA}, timeout=timeout)
            except requests.RequestException as e:
                last = e
                self.fails += 1
                time.sleep(5 * 2**attempt)
                continue
            if r.status_code in (429, 500, 502, 503, 504):
                self.fails += 1
                ra = r.headers.get("Retry-After", "")
                time.sleep(float(ra) if ra.isdigit() else 5 * 2**attempt)
                self.interval *= 1.5  # slower from now on
                last = RuntimeError(f"HTTP {r.status_code} {url}")
                continue
            r.raise_for_status()
            self.fails = 0
            return r
        raise last or RuntimeError(url)


POLITE = Polite()


def _stac_tiles(
    box_wgs: tuple[float, float, float, float],
) -> dict[tuple[int, int], tuple[str, str]]:
    """Newest 2 m GeoTIFF per km square in a WGS84 box: {(kx, ky): (year, href)}."""
    url: str | None = ALTI_STAC
    params: dict | None = {"bbox": ",".join(f"{v:.6f}" for v in box_wgs), "limit": 100}
    best: dict[tuple[int, int], tuple[str, str]] = {}
    while url:
        doc = POLITE.get(url, params=params, min_interval=1.0, timeout=60).json()
        for f in doc["features"]:
            _, year, tile = f["id"].split("_")
            k = tuple(int(v) for v in tile.split("-"))
            href = next(
                (a["href"] for n, a in f["assets"].items() if n.endswith("_2_2056_5728.tif")), None
            )
            if href and (k not in best or year > best[k][0]):
                best[k] = (year, href)  # type: ignore[assignment]
        url = next((ln["href"] for ln in doc.get("links", []) if ln.get("rel") == "next"), None)
        params = None
    return best


def fetch_alti(box_wgs: tuple[float, float, float, float]) -> list[Path]:
    """Download (2 threads, but one shared rate gate, cached) the 2 m tiles for a box."""
    ALTI_DIR.mkdir(parents=True, exist_ok=True)
    best = _stac_tiles(box_wgs)

    def one(item: tuple[tuple[int, int], tuple[str, str]]) -> Path:
        _k, (_year, href) = item
        p = ALTI_DIR / href.rsplit("/", 1)[-1]
        if not p.exists():
            tmp = p.with_suffix(".part")
            tmp.write_bytes(POLITE.get(href).content)
            tmp.replace(p)
        return p

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(one, sorted(best.items())))


_RING: list[list[float]] | None = None


def in_switzerland(ux: int, uy: int) -> bool:
    """Does the unit (plus 1 km) touch Switzerland? Saves the requests for units abroad."""
    global _RING
    if _RING is None:
        import json

        _RING = json.loads(Path("crates/wr-net/src/ch_outline.json").read_text())["ring"]
    w, s, e, n = _unit_paths(ux, uy)
    pad = 0.012
    w, s, e, n = w - pad, s - pad, e + pad, n + pad

    def inside(x: float, y: float) -> bool:
        c = False
        j = len(_RING) - 1
        for i, (xi, yi) in enumerate(_RING):
            xj, yj = _RING[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                c = not c
            j = i
        return c

    if any(w <= x <= e and s <= y <= n for x, y in _RING):
        return True
    return any(inside(w + (e - w) * i / 4, s + (n - s) * j / 4) for i in range(5) for j in range(5))


# ---------------------------------------------------------------- heights


def unit_dem(ux: int, uy: int, paths: list[Path] | None = None) -> np.ndarray | None:
    """Heights (m) of unit (z12 ux, uy) with margin, Web Mercator, ``MAX_Z`` resolution, NaN = no data."""
    import rasterio
    from rasterio.merge import merge
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject

    west, north, size = tile_origin(UNIT_Z, ux, uy)
    px = WORLD / 2**MAX_Z / TILE_PX
    n = (TILE_PX * 2 ** (MAX_Z - UNIT_Z)) + 2 * MARGIN
    dst_tf = from_origin(west - MARGIN * px, north + MARGIN * px, px, px)

    from pyproj import Transformer

    to_wgs = Transformer.from_crs(3857, 4326, always_xy=True)
    lon0, lat0 = to_wgs.transform(west - MARGIN * px, north - size - MARGIN * px)
    lon1, lat1 = to_wgs.transform(west + size + MARGIN * px, north + MARGIN * px)
    if paths is None:
        paths = fetch_alti((lon0, lat0, lon1, lat1))
    if not paths:
        return None
    srcs = [rasterio.open(p) for p in paths]
    try:
        mosaic, tf = merge(srcs, nodata=-9999.0, dtype="float32")
    finally:
        for s in srcs:
            s.close()
    dem = np.full((n, n), np.nan, dtype="float32")
    reproject(
        mosaic[0],
        dem,
        src_transform=tf,
        src_crs="EPSG:2056",
        src_nodata=-9999.0,
        dst_transform=dst_tf,
        dst_crs="EPSG:3857",
        dst_nodata=np.nan,
        resampling=Resampling.bilinear,
    )
    if not np.isfinite(dem).any():
        return None
    return dem


# ---------------------------------------------------------------- shading


def _gain(z: int) -> float:
    """vertical exaggeration of the shading by level: far out the mountains need more relief"""
    return float(np.interp(z, [5, 9, 12, 15], [2.4, 1.7, 1.3, 1.0]))


def shade(dem: np.ndarray, px_ground: float, z: int) -> np.ndarray:
    """RGBA uint8 shading of ``dem`` (m) with square pixels of ``px_ground`` m at level ``z``."""
    from scipy import ndimage

    valid = np.isfinite(dem)
    if not valid.all():
        idx = ndimage.distance_transform_edt(~valid, return_distances=False, return_indices=True)
        dem = dem[tuple(idx)]
    h = dem.astype("float32") * _gain(z)
    # a little smoothing at the finest level removes the 2 m grid noise (stairs in meadows)
    h = ndimage.gaussian_filter(h, 0.6 if z >= 15 else 0.4)
    gy, gx = np.gradient(h, px_ground)  # gy: along rows (south), gx: east
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)  # direction the slope faces, 0 = north (rows go south)
    alt = math.radians(42)
    flat = math.sin(alt)
    acc = np.zeros_like(h)
    wsum = 0.0
    for az_deg, w in ((315, 1.0), (270, 0.7), (360, 0.7), (225, 0.5), (45, 0.25)):
        az = math.radians(az_deg)
        illum = math.sin(alt) * np.cos(slope) + math.cos(alt) * np.sin(slope) * np.cos(az - aspect)
        acc += w * illum
        wsum += w
    s = (acc / wsum - flat) * 0.85  # relative to flat ground
    # curvature (on a smoothed model, so it shows forms, not noise): ridges light, gullies dark
    lap = ndimage.laplace(ndimage.gaussian_filter(h, 1.2)) / px_ground
    s += 0.10 * np.tanh(-lap / 0.20)
    # walls: steep ground a little darker, so rock faces read as faces
    steep = np.clip((np.degrees(slope) - 40.0) / 25.0, 0.0, 1.0)
    s -= 0.06 * steep
    s = np.clip(s, -1.0, 1.0)
    out = np.zeros(s.shape + (4,), dtype="uint8")
    dark = s < 0
    a = np.where(dark, 0.46 * (1 - np.exp(-2.4 * np.abs(s))), 0.28 * (1 - np.exp(-2.0 * np.abs(s))))
    for c in range(3):
        out[..., c] = np.where(dark, SHADOW[c], LIGHT[c])
    out[..., 3] = (a * 255).astype("uint8")
    out[~valid] = 0
    return out


def _px_ground(z: int, lat: float) -> float:
    return WORLD / 2**z / TILE_PX * math.cos(math.radians(lat))


ALPHA_LEVELS = 24  # alpha steps of the shading: ~2 % each (no visible banding), small lossless WebP


def _webp(rgba: np.ndarray) -> bytes:
    """Lossless WebP of the shading with the alpha quantised: about a third of the lossy size."""
    from PIL import Image

    q = rgba.copy()
    n = ALPHA_LEVELS - 1
    q[..., 3] = np.round(q[..., 3] / 255 * n) * (255 / n)
    buf = io.BytesIO()
    Image.fromarray(q, "RGBA").save(buf, "WEBP", lossless=True, quality=70, method=4, exact=True)
    return buf.getvalue()


def unit_tiles(ux: int, uy: int, dem: np.ndarray) -> dict[tuple[int, int, int], bytes]:
    """All tiles z12..z15 of one unit: {(z, x, y): webp}"""
    _west, _north, _size = tile_origin(UNIT_Z, ux, uy)
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (uy + 0.5) / 2**UNIT_Z))))
    out: dict[tuple[int, int, int], bytes] = {}
    for z in range(MAX_Z, UNIT_Z - 1, -1):
        f = 2 ** (MAX_Z - z)
        m = MARGIN // f
        if f > 1:
            n = (dem.shape[0] // f) * f
            with np.errstate(all="ignore"):
                d = dem[:n, :n].reshape(n // f, f, n // f, f)
                d = np.nanmean(d, axis=(1, 3))
        else:
            d = dem
        rgba = shade(d, _px_ground(z, lat), z)
        k = 2 ** (z - UNIT_Z)
        for i in range(k):
            for j in range(k):
                y0 = m + i * TILE_PX
                x0 = m + j * TILE_PX
                t = rgba[y0 : y0 + TILE_PX, x0 : x0 + TILE_PX]
                if t[..., 3].max() == 0:
                    continue
                out[(z, ux * k + j, uy * k + i)] = _webp(t)
    return out


# ---------------------------------------------------------------- MBTiles


def open_mbtiles(path: Path, name: str) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS metadata(name TEXT, value TEXT);
        CREATE TABLE IF NOT EXISTS tiles(zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER,
            tile_data BLOB);
        CREATE UNIQUE INDEX IF NOT EXISTS tile_index ON tiles(zoom_level, tile_column, tile_row);
        """
    )
    db.execute("DELETE FROM metadata")
    meta = {
        "name": name,
        "format": "webp",
        "type": "overlay",
        "version": "1",
        "minzoom": str(UNIT_Z),
        "maxzoom": str(MAX_Z),
        "tile_size": str(TILE_PX),
        "attribution": "Relief: swisstopo swissALTI3D",
        "description": "Baked relief shading (DECISIONS Nr. 115)",
    }
    db.executemany("INSERT INTO metadata VALUES(?,?)", meta.items())
    db.commit()
    return db


def store(db: sqlite3.Connection, tiles: dict[tuple[int, int, int], bytes]) -> None:
    db.executemany(
        "INSERT OR REPLACE INTO tiles VALUES(?,?,?,?)",
        [(z, x, (1 << z) - 1 - y, d) for (z, x, y), d in tiles.items()],
    )
    db.commit()


PREVIEWS = {  # name -> (lon, lat)
    "eiger": (8.005, 46.577),
    "matterhorn": (7.658, 45.976),
    "saentis": (9.343, 47.249),
    "bern": (7.447, 46.948),
}
CH_BBOX = (5.9, 45.78, 10.55, 47.85)  # same as CH_BBOX in crates/wr-store/src/tiles.rs
DEM_DIR = Path("data/world/dem12")  # z12 heights of every unit, for the coarse levels


def _unit_paths(ux: int, uy: int) -> tuple[float, float, float, float]:
    from pyproj import Transformer

    west, north, size = tile_origin(UNIT_Z, ux, uy)
    px = WORLD / 2**MAX_Z / TILE_PX
    to_wgs = Transformer.from_crs(3857, 4326, always_xy=True)
    lon0, lat0 = to_wgs.transform(west - MARGIN * px, north - size - MARGIN * px)
    lon1, lat1 = to_wgs.transform(west + size + MARGIN * px, north + MARGIN * px)
    return lon0, lat0, lon1, lat1


def save_dem12(ux: int, uy: int, dem: np.ndarray) -> None:
    """z12-resolution heights of a unit (512 px, decimetres, 65535 = no data) for the coarse levels"""
    f = 2 ** (MAX_Z - UNIT_Z)
    core = dem[MARGIN : MARGIN + TILE_PX * f, MARGIN : MARGIN + TILE_PX * f]
    with np.errstate(all="ignore"):
        d = np.nanmean(core.reshape(TILE_PX, f, TILE_PX, f), axis=(1, 3))
    q = np.where(np.isfinite(d), np.clip(np.round(d * 10), 0, 65534), 65535).astype("uint16")
    DEM_DIR.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(DEM_DIR / f"{ux}-{uy}.npz", h=q)


def load_dem12(ux: int, uy: int) -> np.ndarray | None:
    p = DEM_DIR / f"{ux}-{uy}.npz"
    if not p.exists():
        return None
    q = np.load(p)["h"]
    return np.where(q == 65535, np.nan, q / 10.0).astype("float32")


def build_coarse(db: sqlite3.Connection, minz: int, png: Path | None = None) -> None:
    """Levels ``minz``..11 from the z12 heights saved by the unit run (3 x 3 units around a tile)."""
    done = {(u[0], u[1]) for u in (p.stem.split("-") for p in DEM_DIR.glob("*.npz"))}
    units = {(int(a), int(b)) for a, b in done}
    for z in range(UNIT_Z - 1, minz - 1, -1):
        k = 2 ** (UNIT_Z - z)  # units per tile side
        tiles = {(ux // k, uy // k) for ux, uy in units}
        out: dict[tuple[int, int, int], bytes] = {}
        u = TILE_PX // k  # px of one unit at this level
        for tx, ty in sorted(tiles):
            ring = k  # one tile of margin on each side is plenty for the kernels
            side = (k + 2 * ring) * u
            big = np.full((side, side), np.nan, "float32")
            any_ = False
            for j in range(-ring, k + ring):
                for i in range(-ring, k + ring):
                    d = load_dem12(tx * k + i, ty * k + j)
                    if d is None:
                        continue
                    with np.errstate(all="ignore"):
                        d = np.nanmean(d.reshape(u, k, u, k), axis=(1, 3))
                    big[
                        (j + ring) * u : (j + ring + 1) * u, (i + ring) * u : (i + ring + 1) * u
                    ] = d
                    any_ = True
            if not any_:
                continue
            lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + 0.5) / 2**z))))
            rgba = shade(big, _px_ground(z, lat), z)
            t = rgba[TILE_PX : 2 * TILE_PX, TILE_PX : 2 * TILE_PX]
            if t[..., 3].max() == 0:
                continue
            out[(z, tx, ty)] = _webp(t)
        store(db, out)
        _log(f"coarse z{z}: {len(out)} tiles")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--bbox", help="W,S,E,N in WGS84")
    ap.add_argument("--all", action="store_true", help="all units of Switzerland")
    ap.add_argument("--preview", choices=sorted(PREVIEWS), help="the unit around this peak")
    ap.add_argument("--coarse", type=int, metavar="MINZ", help="only build levels MINZ..11")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--png", type=Path, help="write PNG copies of the tiles here")
    ap.add_argument("--keep-source", action="store_true", help="do not delete the 2 m tiles")
    ap.add_argument(
        "--max-minutes", type=float, default=0, help="stop after this long (resume later)"
    )
    ap.add_argument("--center", help="LON,LAT: start with the units nearest to this point")
    ap.add_argument("--rate", type=float, default=2.0, help="requests per second, at most")
    args = ap.parse_args()
    POLITE.interval = 1.0 / args.rate
    db = open_mbtiles(args.out, args.out.stem)
    if args.coarse is not None:
        build_coarse(db, args.coarse)
        db.execute("UPDATE metadata SET value=? WHERE name='minzoom'", (str(args.coarse),))
        db.commit()
        db.close()
        return
    if args.preview:
        lon, lat = PREVIEWS[args.preview]
        x, y = lonlat_to_tile(lon, lat, UNIT_Z)
        units = [(x, y)]
    elif args.bbox or args.all:
        w, s, e, n = CH_BBOX if args.all else (float(v) for v in args.bbox.split(","))
        x0, y1 = lonlat_to_tile(w, s, UNIT_Z)
        x1, y0 = lonlat_to_tile(e, n, UNIT_Z)
        units = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
        if args.all:
            units = [u for u in units if in_switzerland(*u)]
    else:
        ap.error("--bbox, --all or --preview")
    db.execute(
        "CREATE TABLE IF NOT EXISTS units(ux INTEGER, uy INTEGER, tiles INTEGER, "
        "PRIMARY KEY(ux, uy))"
    )
    done = {(r[0], r[1]) for r in db.execute("SELECT ux, uy FROM units")}
    todo = [u for u in units if u not in done]
    if args.center:
        cx, cy = lonlat_to_tile(*(float(v) for v in args.center.split(",")), UNIT_Z)
        todo.sort(key=lambda u: (u[0] - cx) ** 2 + (u[1] - cy) ** 2)
    _log(f"{len(units)} units, {len(done)} done, {len(todo)} to do")
    t0 = time.time()
    pool = ThreadPoolExecutor(1)
    nxt = pool.submit(fetch_alti, _unit_paths(*todo[0])) if todo else None
    for u, (ux, uy) in enumerate(todo, 1):
        if args.max_minutes and time.time() - t0 > args.max_minutes * 60:
            _log("time limit reached, resume later")
            break
        t1 = time.time()
        paths = nxt.result()  # type: ignore[union-attr]
        if u < len(todo):
            nxt = pool.submit(fetch_alti, _unit_paths(*todo[u]))
        if not paths:
            db.execute("INSERT OR REPLACE INTO units VALUES(?,?,0)", (ux, uy))
            db.commit()
            continue
        dem = unit_dem(ux, uy, paths)
        if dem is None:
            db.execute("INSERT OR REPLACE INTO units VALUES(?,?,0)", (ux, uy))
            db.commit()
            continue
        save_dem12(ux, uy, dem)
        tiles = unit_tiles(ux, uy, dem)
        store(db, tiles)
        db.execute("INSERT OR REPLACE INTO units VALUES(?,?,?)", (ux, uy, len(tiles)))
        db.commit()
        if args.png:
            args.png.mkdir(parents=True, exist_ok=True)
            from PIL import Image

            for (z, x, y), data in tiles.items():
                Image.open(io.BytesIO(data)).save(args.png / f"{z}-{x}-{y}.png")
        mb = sum(len(d) for d in tiles.values()) / 1e6
        _log(
            f"unit {u}/{len(todo)} z12 {ux}/{uy}: {len(tiles)} tiles, {mb:.1f} MB, "
            f"{time.time() - t1:.0f} s (all {time.time() - t0:.0f} s)"
        )
        if not args.keep_source:
            # delete what this unit used and the next one (already downloaded) does not need
            upcoming = {q.name for q in nxt.result()} if u < len(todo) else set()  # type: ignore[union-attr]
            for q in paths:
                if q.name not in upcoming:
                    q.unlink(missing_ok=True)
    db.close()


if __name__ == "__main__":
    main()
