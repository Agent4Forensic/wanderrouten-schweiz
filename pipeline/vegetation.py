"""Vegetation tiles for the 3D trees (DECISIONS Nr. 90): species mix, height, canopy cover and
aerial-photo colour per 13-m cell, prepared ahead and stored locally under ``data/veg/``.

Sources (all open, see DATA_SOURCES.md):
  - Waldmischungsgrad LFI (BAFU/WSL, Sentinel-1/-2, 10 m, share of broadleaf crowns, Datenstand
    2023-10-31): ``data.geo.admin.ch`` COG, overview level 1 (20 m) – the full resolution is LERC
    compressed and needs a native codec; the overviews are plain Deflate.
  - Vegetationshöhenmodell LFI (BAFU/WSL, stereo aerial images, 1 m, one sixth of the country per
    year): yearly COGs, overview level 3 (8 m); per point the newest year with data.
  - SWISSIMAGE (swisstopo, WMTS z14, Web Mercator): mean colour per cell as a colour template.

Output per z13 block (= 2 × 2 z14 tiles, 256 × 256 cells of ≈ 13 m):
  ``13/x/y.png``  RGB, lossless:
                  R  broadleaf share 0–100 %, 255 = no data
                  G  vegetation height (max of 2 × 2 samples) in 0.25 m, 0–250 (62.5 m), 255 = no data
                  B  canopy cover 0–255 (share of the 2 × 2 samples with height ≥ 3 m), 0 if no data
  ``13/x/y.jpg``  SWISSIMAGE mean colour of the cell (JPEG q85), black = no photo
No alpha channel, so browsers do not premultiply the values.

    python -m pipeline.vegetation --bbox 7.95,46.57,8.08,46.66
    python -m pipeline.vegetation --routes --out /path/veg     # z13 blocks along all routes (large)
    python -m pipeline.vegetation --pack /path/veg.mbtiles --out /path/veg   # one file for the app

All blocks of all routes do not belong in the repository or the app package (≈ 2'200 blocks): they
are built outside (``--out``) and packed into one MBTiles file (``--pack``, DECISIONS Nr. 94) that
the desktop app downloads once (release asset) into its own data folder. ``data/veg`` keeps the
small Grindelwald sample for the browser and the tests.

Network: User-Agent from config, one request at a time per worker with a 0.25 s pause after
each (``--workers`` 1–4, so at most 4 at a time), every response cached in
``pipeline/cache/veg`` (``WANDER_OFFLINE=1`` forbids network access).
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import math
import os
import struct
import threading
import time
import zlib
from array import array
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

from .config import CACHE, DATA, USER_AGENT
from .http_cache import OfflineCacheMiss

VEG_VERSION = 2
VEG_CACHE = CACHE / "veg"
VEG_OUT = DATA / "veg"
BLOCK_ZOOM = 13
CELLS = 256  # per z13 block edge (128 per z14 tile)
NODATA = 255
COVER_MIN_M = 3.0  # canopy: vegetation at least this high
PAUSE_S = 0.25

STAC = "https://data.geo.admin.ch"
MIX_URL = (
    f"{STAC}/ch.bafu.landesforstinventar-waldmischungsgrad/landesforstinventar-waldmischungsgrad/"
    "landesforstinventar-waldmischungsgrad_2056.tif"
)
MIX_LEVEL = 1  # 20 m
VHM_LEVEL = 3  # 8 m
VHM_YEARS = list(range(2025, 2016, -1))  # newest first; one sixth of the country per year


def vhm_url(year: int) -> str:
    base = f"{STAC}/ch.bafu.landesforstinventar-vegetationshoehenmodell"
    name = f"landesforstinventar-vegetationshoehenmodell_{year}"
    return f"{base}/{name}/{name}_stereo_2056.tif"


IMG_URL = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg"

SOURCES = {
    "mix": {
        "name": "Waldmischungsgrad LFI (BAFU/WSL)",
        "url": MIX_URL,
        "license": "OGD Bund, opendata.swiss terms_by (freie Nutzung mit Quellenangabe)",
        "level": "Übersicht 1 (20 m)",
        "datenstand": "2023-10-31",
    },
    "vhm": {
        "name": "Vegetationshöhenmodell LFI (BAFU/WSL), Stereo-Luftbilder",
        "url": vhm_url(2025),
        "license": "OGD Bund, opendata.swiss terms_by (freie Nutzung mit Quellenangabe)",
        "level": "Übersicht 3 (8 m), je Punkt neuestes Jahr mit Daten",
    },
    "photo": {
        "name": "SWISSIMAGE (swisstopo), WMTS z14",
        "url": IMG_URL,
        "license": "swisstopo OGD (freie Nutzung mit Quellenangabe)",
    },
}

# ---------------------------------------------------------------------------- network + cache


def _cached(url: str, rng: tuple[int, int] | None = None) -> bytes:
    """GET (optionally a byte range) through the file cache."""
    key = hashlib.sha256(f"{url}|{rng}".encode()).hexdigest()[:32]
    path = VEG_CACHE / "http" / key[:2] / key
    if path.exists():
        return path.read_bytes()
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise OfflineCacheMiss(f"not cached: {url} {rng}")
    import requests

    headers = {"User-Agent": USER_AGENT}
    if rng:
        headers["Range"] = f"bytes={rng[0]}-{rng[1] - 1}"
    for attempt in range(4):
        resp = requests.get(url, headers=headers, timeout=120)
        if resp.status_code in (429, 502, 503, 504):
            time.sleep(2**attempt)
            continue
        if resp.status_code == 404:
            body = b""
            break
        resp.raise_for_status()
        body = resp.content
        if rng and resp.status_code != 206:
            body = body[rng[0] : rng[1]]
        break
    else:
        resp.raise_for_status()
        body = b""
    path.parent.mkdir(parents=True, exist_ok=True)
    # atomic: another worker may read the same answer meanwhile
    tmp = path.with_name(f"{path.name}.{threading.get_ident()}.part")
    tmp.write_bytes(body)
    tmp.replace(path)
    time.sleep(PAUSE_S)
    return body


# ---------------------------------------------------------------------------- minimal COG reader

_TYPE_SIZE = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 11: 4, 12: 8, 16: 8, 17: 8}
_TYPE_FMT = {1: "B", 3: "H", 4: "I", 6: "b", 8: "h", 9: "i", 11: "f", 12: "d", 16: "Q", 17: "q"}


@dataclass
class Level:
    width: int
    height: int
    tile_w: int
    tile_h: int
    compression: int
    predictor: int
    sample_format: int
    bits: int
    offsets: list[int]
    counts: list[int]
    res: float = 0.0  # metres per pixel


@dataclass
class Cog:
    """Cloud-optimised GeoTIFF read by HTTP range requests (single band, tiled, Deflate)."""

    url: str
    get: object = _cached
    levels: list[Level] = field(default_factory=list)
    origin: tuple[float, float] = (0.0, 0.0)
    nodata: float | None = None
    _tiles: dict = field(default_factory=dict)
    missing: bool = False

    def open(self) -> Cog:
        head = self.get(self.url, (0, 1 << 20))
        if len(head) < 16:
            self.missing = True
            return self
        self._parse(head)
        return self

    def _parse(self, b: bytes) -> None:
        bo = "<" if b[:2] == b"II" else ">"
        big = struct.unpack(bo + "H", b[2:4])[0] == 43
        off = struct.unpack(bo + ("Q" if big else "I"), b[8:16] if big else b[4:8])[0]
        scale = tie = None
        while off:
            if off + 8 > len(b):
                raise ValueError("TIFF header larger than the first range")
            n = struct.unpack(bo + ("Q" if big else "H"), b[off : off + (8 if big else 2)])[0]
            p = off + (8 if big else 2)
            es = 20 if big else 12
            tags: dict[int, tuple] = {}
            for k in range(n):
                e = b[p + k * es : p + (k + 1) * es]
                tag, typ = struct.unpack(bo + "HH", e[:4])
                cnt = struct.unpack(bo + ("Q" if big else "I"), e[4:12] if big else e[4:8])[0]
                size = _TYPE_SIZE.get(typ, 1) * cnt
                val = e[12:20] if big else e[8:12]
                if size > (8 if big else 4):
                    vo = struct.unpack(bo + ("Q" if big else "I"), val)[0]
                    raw = b[vo : vo + size]
                    if len(raw) < size:
                        raw = self.get(self.url, (vo, vo + size))
                else:
                    raw = val[:size]
                if typ == 2:
                    tags[tag] = (raw.rstrip(b"\0").decode("latin-1"),)
                elif typ in _TYPE_FMT:
                    tags[tag] = struct.unpack(bo + _TYPE_FMT[typ] * cnt, raw)
            nxt = b[p + n * es : p + n * es + (8 if big else 4)]
            off = struct.unpack(bo + ("Q" if big else "I"), nxt)[0]
            lvl = Level(
                width=tags[256][0],
                height=tags[257][0],
                tile_w=tags[322][0],
                tile_h=tags[323][0],
                compression=tags[259][0],
                predictor=tags.get(317, (1,))[0],
                sample_format=tags.get(339, (1,))[0],
                bits=tags[258][0],
                offsets=list(tags[324]),
                counts=list(tags[325]),
            )
            if 33550 in tags:
                scale = tags[33550]
                tie = tags[33922]
                if 42113 in tags:
                    try:
                        self.nodata = float(tags[42113][0])
                    except ValueError:
                        self.nodata = None
            self.levels.append(lvl)
        if not scale or not tie:
            raise ValueError("no georeference")
        self.origin = (tie[3], tie[4])
        w0 = self.levels[0].width
        for lvl in self.levels:
            lvl.res = scale[0] * w0 / lvl.width

    def tile(self, level: int, tx: int, ty: int) -> array | None:
        key = (level, tx, ty)
        if key in self._tiles:
            return self._tiles[key]
        lvl = self.levels[level]
        across = math.ceil(lvl.width / lvl.tile_w)
        i = ty * across + tx
        if lvl.counts[i] == 0:
            self._tiles[key] = None
            return None
        if lvl.compression not in (8, 32946) or lvl.predictor != 1:
            raise ValueError(f"unsupported compression {lvl.compression}/{lvl.predictor}")
        raw = zlib.decompress(self.get(self.url, (lvl.offsets[i], lvl.offsets[i] + lvl.counts[i])))
        code = {(3, 32): "f", (2, 8): "b", (1, 8): "B"}[(lvl.sample_format, lvl.bits)]
        a = array(code)
        a.frombytes(raw)
        if a.itemsize > 1 and (struct.pack("=H", 1) != struct.pack("<H", 1)):
            a.byteswap()
        if len(self._tiles) > 256:
            self._tiles.clear()
        self._tiles[key] = a
        return a

    def sample(self, level: int, e: float, n: float) -> float | None:
        """Nearest pixel value at LV95 (e, n), None outside or no data."""
        lvl = self.levels[level]
        col = math.floor((e - self.origin[0]) / lvl.res)
        row = math.floor((self.origin[1] - n) / lvl.res)
        if col < 0 or row < 0 or col >= lvl.width or row >= lvl.height:
            return None
        t = self.tile(level, col // lvl.tile_w, row // lvl.tile_h)
        if t is None:
            return None
        v = t[(row % lvl.tile_h) * lvl.tile_w + (col % lvl.tile_w)]
        if math.isnan(v) or (self.nodata is not None and v == self.nodata) or v < -1e30:
            return None
        return float(v)


# ---------------------------------------------------------------------------- encoding


def encode_mix(v: float | None) -> int:
    """Broadleaf share in % → byte (255 = no data)."""
    if v is None or v < 0 or v > 100:
        return NODATA
    return round(v)


def encode_height(v: float | None) -> int:
    """Vegetation height in m → 0.25-m steps (255 = no data)."""
    if v is None:
        return NODATA
    return max(0, min(250, round(max(0.0, v) * 4)))


def encode_cover(heights: list[float | None]) -> int:
    """Share of samples with canopy (≥ COVER_MIN_M) → 0–255; 0 without data."""
    known = [h for h in heights if h is not None]
    if not known:
        return 0
    return round(255 * sum(1 for h in known if h >= COVER_MIN_M) / len(known))


def decode_height(b: int) -> float | None:
    return None if b == NODATA else b / 4


# ---------------------------------------------------------------------------- geometry


def merc_of_cell(bx: int, by: int, i: int, j: int, sub: tuple[float, float]) -> tuple[float, float]:
    """Web-Mercator metres of a point inside cell (i, j) of z13 block (bx, by); sub in 0…1."""
    n = 2**BLOCK_ZOOM
    u = (bx + (i + sub[0]) / CELLS) / n
    v = (by + (j + sub[1]) / CELLS) / n
    half = 20037508.342789244
    return (u * 2 - 1) * half, (1 - v * 2) * half


def block_of(lon: float, lat: float) -> tuple[int, int]:
    n = 2**BLOCK_ZOOM
    s = math.sin(math.radians(lat))
    x = int((lon + 180) / 360 * n)
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)
    return x, y


def blocks_in_bbox(w: float, s: float, e: float, n: float) -> list[tuple[int, int]]:
    x0, y0 = block_of(w, n)
    x1, y1 = block_of(e, s)
    return [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def blocks_along_routes(path: Path, margin_blocks: int = 0) -> list[tuple[int, int]]:
    gj = json.loads(path.read_text(encoding="utf-8"))
    out: set[tuple[int, int]] = set()

    def walk(c):
        if isinstance(c[0], (int, float)):
            x, y = block_of(c[0], c[1])
            for dx in range(-margin_blocks, margin_blocks + 1):
                for dy in range(-margin_blocks, margin_blocks + 1):
                    out.add((x + dx, y + dy))
        else:
            for k in c:
                walk(k)

    for f in gj.get("features", []):
        if f.get("geometry"):
            walk(f["geometry"]["coordinates"])
    return sorted(out, key=lambda t: (t[1], t[0]))


# ---------------------------------------------------------------------------- block build

SUBS = [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)]


def build_block(
    bx: int, by: int, mix: Cog, vhms: list[Cog], photo: bool = True
) -> tuple[bytes, bytes | None] | None:
    """(data PNG, photo JPEG) of one z13 block, or None when it holds no vegetation data at all."""
    from PIL import Image
    from pyproj import Transformer

    tr = Transformer.from_crs(3857, 2056, always_xy=True)
    xs: list[float] = []
    ys: list[float] = []
    for j in range(CELLS):
        for i in range(CELLS):
            for sub in [(0.5, 0.5), *SUBS]:
                x, y = merc_of_cell(bx, by, i, j, sub)
                xs.append(x)
                ys.append(y)
    es, ns = tr.transform(xs, ys)
    data = bytearray(CELLS * CELLS * 4)
    any_veg = False
    vhm_open = [v for v in vhms if not v.missing]
    for k in range(CELLS * CELLS):
        b = k * 5
        m = None if mix.missing else mix.sample(MIX_LEVEL, es[b], ns[b])
        hs: list[float | None] = []
        for s in range(1, 5):
            h = None
            for v in vhm_open:
                h = v.sample(VHM_LEVEL, es[b + s], ns[b + s])
                if h is not None:
                    break
            hs.append(h)
        known = [h for h in hs if h is not None]
        hmax = max(known) if known else None
        mb = encode_mix(m)
        hb = encode_height(hmax)
        cb = encode_cover(hs)
        if mb != NODATA or (hb != NODATA and hb >= 4):
            any_veg = True
        data[k * 4 : k * 4 + 4] = bytes((mb, hb, cb, 255))
    if not any_veg:
        return None
    out = io.BytesIO()
    Image.frombytes("RGBA", (CELLS, CELLS), bytes(data)).convert("RGB").save(
        out, "PNG", optimize=True
    )
    jpg = None
    if photo:
        img = Image.new("RGB", (CELLS, CELLS), (0, 0, 0))
        half = CELLS // 2
        got = False
        for dy in (0, 1):
            for dx in (0, 1):
                url = IMG_URL.format(z=BLOCK_ZOOM + 1, x=bx * 2 + dx, y=by * 2 + dy)
                raw = _cached(url)
                if not raw:
                    continue
                try:
                    tile = Image.open(io.BytesIO(raw)).convert("RGB")
                except OSError:
                    continue
                img.paste(tile.resize((half, half), Image.Resampling.BOX), (dx * half, dy * half))
                got = True
        if got:
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=85)
            jpg = buf.getvalue()
    return out.getvalue(), jpg


def open_sources() -> tuple[Cog, list[Cog]]:
    mix = Cog(MIX_URL).open()
    vhms = [Cog(vhm_url(y)).open() for y in VHM_YEARS]
    return mix, vhms


def write_index(blocks: list[str], out: Path = VEG_OUT) -> None:
    idx = {
        "version": VEG_VERSION,
        "zoom": BLOCK_ZOOM,
        "cells": CELLS,
        "built": dt.date.today().isoformat(),
        "layout": "x/y.png: R Laubholz % (255 keine Angabe), G Höhe 0,25 m (255 keine Angabe), "
        "B Kronendach 0–255; x/y.jpg: Luftbildfarbe je Zelle (schwarz = keine)",
        "sources": SOURCES,
        "blocks": sorted(blocks),
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1) + "\n",
                                    encoding="utf-8")


PACK_FORMAT = "wr-veg"


def write_pack(src: Path, dest: Path) -> dict:
    """All blocks of ``src`` (index.json + 13/x/y.png|jpg) as one MBTiles file (SQLite).

    MBTiles 1.3 layout, so common tools can open it: ``tiles`` holds the data PNGs (TMS rows),
    ``photos`` the matching SWISSIMAGE JPEGs, ``metadata`` the usual keys plus ``json`` = the
    index (sources, licences, layout). Written to a temporary file first, then renamed.
    """
    import sqlite3

    idx = json.loads((src / "index.json").read_text(encoding="utf-8"))
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.unlink(missing_ok=True)
    dest.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript(
        """
        PRAGMA page_size = 4096;
        CREATE TABLE metadata (name TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER,
                            tile_data BLOB, PRIMARY KEY (zoom_level, tile_column, tile_row));
        CREATE TABLE photos (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER,
                             tile_data BLOB, PRIMARY KEY (zoom_level, tile_column, tile_row));
        """
    )
    z = int(idx["zoom"])
    n = 2**z
    blocks: list[str] = []
    w = s = math.inf
    e = nn = -math.inf
    size = 0
    for key in idx["blocks"]:
        bx, by = (int(v) for v in key.split("/"))
        png = src / str(z) / str(bx) / f"{by}.png"
        if not png.exists():
            continue
        data = png.read_bytes()
        db.execute("INSERT INTO tiles VALUES (?,?,?,?)", (z, bx, n - 1 - by, data))
        size += len(data)
        jpg = png.with_suffix(".jpg")
        if jpg.exists():
            photo = jpg.read_bytes()
            db.execute("INSERT INTO photos VALUES (?,?,?,?)", (z, bx, n - 1 - by, photo))
            size += len(photo)
        blocks.append(key)
        lon0, lon1 = bx / n * 360 - 180, (bx + 1) / n * 360 - 180
        lat0 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (by + 1) / n))))
        lat1 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * by / n))))
        w, s, e, nn = min(w, lon0), min(s, lat0), max(e, lon1), max(nn, lat1)
    idx = {**idx, "blocks": sorted(blocks), "format": PACK_FORMAT}
    meta = {
        "name": "Wanderrouten Schweiz – Vegetation",
        "format": "png",
        "type": "overlay",
        "version": str(idx.get("version", VEG_VERSION)),
        "minzoom": str(z),
        "maxzoom": str(z),
        "bounds": f"{w:.5f},{s:.5f},{e:.5f},{nn:.5f}" if blocks else "",
        "attribution": "Waldmischungsgrad und Vegetationshöhenmodell LFI © BAFU/WSL "
        "(opendata.swiss, Freie Nutzung, Quellenangabe Pflicht); SWISSIMAGE © swisstopo",
        "description": idx.get("layout", ""),
        "json": json.dumps(idx, ensure_ascii=False),
    }
    db.executemany("INSERT INTO metadata VALUES (?,?)", list(meta.items()))
    db.commit()
    db.execute("VACUUM")
    db.close()
    tmp.replace(dest)
    return {"blocks": len(blocks), "bytes_images": size, "bytes_file": dest.stat().st_size}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--bbox", help="W,S,E,N in WGS84")
    ap.add_argument("--routes", action="store_true", help="z13 blocks along all route tracks")
    ap.add_argument("--no-photo", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="at most this many blocks (test runs)")
    ap.add_argument("--out", type=Path, default=VEG_OUT, help="block folder (default data/veg)")
    ap.add_argument("--pack", type=Path, help="write the blocks of --out into this MBTiles file")
    ap.add_argument(
        "--workers",
        type=int,
        default=1,
        help="blocks built at the same time (1–4; each keeps the pause between its requests)",
    )
    a = ap.parse_args(argv)
    out_dir: Path = a.out
    if a.pack:
        info = write_pack(out_dir, a.pack)
        print(f"{a.pack}: {info['blocks']} Blöcke, {info['bytes_file']} B", flush=True)
        return
    if a.bbox:
        w, s, e, n = (float(v) for v in a.bbox.split(","))
        todo = blocks_in_bbox(w, s, e, n)
    elif a.routes:
        todo = blocks_along_routes(DATA / "tracks-overview.geojson")
    else:
        ap.error("--bbox or --routes")
    if a.limit:
        todo = todo[: a.limit]
    existing = set()
    idx_path = out_dir / "index.json"
    if idx_path.exists():
        existing = set(json.loads(idx_path.read_text(encoding="utf-8")).get("blocks", []))
    # built in an earlier (stopped) run: not again
    todo = [
        (bx, by)
        for bx, by in todo
        if not (
            f"{bx}/{by}" in existing
            and (out_dir / str(BLOCK_ZOOM) / str(bx) / f"{by}.png").exists()
        )
    ]
    workers = max(1, min(4, a.workers))
    # one set of COG readers per worker thread (their tile caches are not shared)
    local = threading.local()

    def build(b: tuple[int, int]):
        if not hasattr(local, "src"):
            local.src = open_sources()
        return b, build_block(b[0], b[1], *local.src, photo=not a.no_photo)

    t0 = time.time()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for k, ((bx, by), built) in enumerate(pool.map(build, todo)):
            key = f"{bx}/{by}"
            size = "leer"
            if built:
                p = out_dir / str(BLOCK_ZOOM) / str(bx) / f"{by}.png"
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(built[0])
                if built[1]:
                    p.with_suffix(".jpg").write_bytes(built[1])
                existing.add(key)
                size = f"{len(built[0]) + len(built[1] or b'')} B"
            print(f"[{k + 1}/{len(todo)}] {key} {size} ({time.time() - t0:.0f} s)", flush=True)
            if (k + 1) % 50 == 0:
                write_index(sorted(existing), out_dir)  # a stopped run keeps what it built
    write_index(sorted(existing), out_dir)


if __name__ == "__main__":
    main()
