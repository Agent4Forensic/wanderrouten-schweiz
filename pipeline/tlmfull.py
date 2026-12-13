"""Full swissTLM3D (not only the signed hiking network) for the way engine (DECISIONS.md 108).

Source: STAC collection ``ch.swisstopo.swisstlm3d`` (swisstopo OGD, „© swisstopo“), newest item,
asset ``…_2056_5728.shp.zip`` (3.6 GB). Only the members needed are read – by HTTP range requests
on the ZIP file (central directory, then one request per member, streamed and CRC-checked) –
instead of downloading the whole archive:

* ``TLM_STRASSEN/swissTLM3D_TLM_STRASSE`` – every road, cart track, path, path fragment and marked
  track of the national map (``objektart``), with ``wanderwege`` (signed category or none),
  ``belagsart``, ``kunstbaute``.
* ``TLM_BB/swissTLM3D_TLM_BODENBEDECKUNG_OST/_WEST`` – land cover polygons (Fels, Felsbloecke,
  Lockergestein (Geröll), Gletscher, Wald, Feuchtgebiet, …) for the surface shares per section.

Raw files go to ``pipeline/cache/tlmfull/raw`` (not versioned, ≈ 6 GB unpacked) and are converted
once to compact caches; the raw files can be deleted afterwards (``--clean``).

Readers for ESRI Shapefile (PolyLineZ / PolygonZ) and dBASE are written here (no GDAL in the venv).
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import os
import pickle
import struct
import sys
import time
import zlib
from array import array
from collections.abc import Iterator, Sequence
from pathlib import Path

from .config import CACHE, USER_AGENT

STAC_ITEMS = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisstlm3d/items"
LICENCE_URL = "https://www.swisstopo.admin.ch/ogd-conditions"
ATTRIBUTION = "© swisstopo"
DIR = CACHE / "tlmfull"
RAW = DIR / "raw"
MEMBERS = {
    "strasse": ("TLM_STRASSEN", "swissTLM3D_TLM_STRASSE"),
    "bb_ost": ("TLM_BB", "swissTLM3D_TLM_BODENBEDECKUNG_OST"),
    "bb_west": ("TLM_BB", "swissTLM3D_TLM_BODENBEDECKUNG_WEST"),
}
EXTS = (".shp", ".shx", ".dbf", ".prj")
CHUNK = 1 << 20
MAX_BYTES_S = 12e6  # polite: one stream at a time, at most ≈ 12 MB/s
CONVERTED_FORMAT = 2  # 2: points as flat array("d") x, y, z (memory)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- download (ZIP via HTTP ranges)


class _Range:
    """Minimal seekable file over HTTP range requests (only used for the ZIP central directory)."""

    def __init__(self, url: str) -> None:
        import requests

        self.url = url
        self.pos = 0
        self.s = requests.Session()
        self.s.headers["User-Agent"] = USER_AGENT
        r = self.s.head(url, timeout=60)
        r.raise_for_status()
        self.size = int(r.headers["content-length"])
        self.last_modified = r.headers.get("last-modified")
        self.requests = 1

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self.pos

    def seek(self, off: int, whence: int = 0) -> int:
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos

    def read(self, n: int = -1) -> bytes:
        if n < 0:
            n = self.size - self.pos
        if n == 0 or self.pos >= self.size:
            return b""
        end = min(self.size, self.pos + n) - 1
        r = self.s.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"}, timeout=120)
        r.raise_for_status()
        self.requests += 1
        self.pos += len(r.content)
        return r.content


def latest_item() -> tuple[dict, str]:
    import requests

    r = requests.get(STAC_ITEMS, params={"limit": 100}, headers={"User-Agent": USER_AGENT},
                     timeout=60)
    r.raise_for_status()
    feats = sorted(r.json()["features"], key=lambda f: f["properties"].get("datetime") or "")
    item = feats[-1]
    href = next(a["href"] for k, a in item["assets"].items() if k.endswith(".shp.zip"))
    return item, href


def _stream_member(rf: _Range, info, dest: Path) -> int:
    """One ranged GET for the compressed member, inflated on the fly; CRC32 checked."""
    rf.seek(info.header_offset)
    hdr = rf.read(30)
    if hdr[:4] != b"PK\x03\x04":
        raise ValueError("ZIP: lokaler Kopf fehlt")
    n_name, n_extra = struct.unpack_from("<HH", hdr, 26)
    start = info.header_offset + 30 + n_name + n_extra
    end = start + info.compress_size - 1
    if info.compress_type not in (0, 8):
        raise ValueError(f"ZIP: Kompression {info.compress_type} nicht unterstützt")
    dec = zlib.decompressobj(-15) if info.compress_type == 8 else None
    crc = 0
    got = 0
    tmp = dest.with_suffix(dest.suffix + ".part")
    t0 = time.time()
    with rf.s.get(rf.url, headers={"Range": f"bytes={start}-{end}"}, stream=True,
                  timeout=300) as r, tmp.open("wb") as f:
        r.raise_for_status()
        rf.requests += 1
        for chunk in r.iter_content(CHUNK):
            got += len(chunk)
            out = dec.decompress(chunk) if dec else chunk
            crc = zlib.crc32(out, crc)
            f.write(out)
            # throttle: never faster than MAX_BYTES_S on average
            ahead = got / MAX_BYTES_S - (time.time() - t0)
            if ahead > 0:
                time.sleep(ahead)
        if dec:
            rest = dec.flush()
            crc = zlib.crc32(rest, crc)
            f.write(rest)
    if crc & 0xFFFFFFFF != info.CRC:
        tmp.unlink()
        raise ValueError(f"CRC von {info.filename} stimmt nicht")
    tmp.replace(dest)
    return got


def fetch(keys: Sequence[str] = tuple(MEMBERS)) -> dict:
    """Make sure the raw members are local. Returns the source metadata."""
    import zipfile

    meta_path = DIR / "source.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    want = [(k, MEMBERS[k][1] + ext) for k in keys for ext in EXTS]
    if meta and all((RAW / n).exists() for _, n in want):
        return meta
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise FileNotFoundError("swissTLM3D (voll) fehlt und WANDER_OFFLINE=1")
    item, href = latest_item()
    rf = _Range(href)
    z = zipfile.ZipFile(rf)  # reads only the central directory
    by_base = {i.filename.replace("\\", "/").rsplit("/", 1)[-1]: i for i in z.infolist()}
    RAW.mkdir(parents=True, exist_ok=True)
    total = 0
    for _, name in want:
        if (RAW / name).exists():
            continue
        info = by_base[name]
        _log(f"  swissTLM3D {name}: {info.compress_size / 1e6:.0f} MB (gepackt)")
        total += _stream_member(rf, info, RAW / name)
    meta = {
        "collection": "ch.swisstopo.swisstlm3d",
        "item": item["id"],
        "item_datetime": item["properties"].get("datetime"),
        "url": href,
        "zip_bytes": rf.size,
        "last_modified": rf.last_modified,
        "members": sorted({n for _, n in want} | set(meta.get("members", []))),
        "downloaded_bytes": total + meta.get("downloaded_bytes", 0),
        "http_requests": rf.requests,
        "licence": LICENCE_URL,
        "attribution": ATTRIBUTION,
        "retrieved": time.strftime("%Y-%m-%d"),
    }
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


# ---------------------------------------------------------------- shapefile / dBASE readers


def read_dbf(path: Path, fields: Sequence[str] | None = None) -> Iterator[dict[str, str]]:
    """dBASE III records as dicts of stripped strings (only ``fields`` if given)."""
    with path.open("rb") as f:
        head = f.read(32)
        n, hlen, rlen = struct.unpack_from("<IHH", head, 4)
        specs = []
        off = 1  # deletion flag
        while True:
            d = f.read(32)
            if d[0] == 0x0D:
                break
            name = d[:11].split(b"\x00")[0].decode("ascii")
            size = d[16]
            specs.append((name, off, size))
            off += size
        f.seek(hlen)
        use = [s for s in specs if fields is None or s[0] in fields]
        enc = "utf-8"
        cpg = path.with_suffix(".cpg")
        if not cpg.exists():
            cpg = path.with_suffix(".CPG")
        if cpg.exists():
            enc = cpg.read_text().strip().lower().replace("utf8", "utf-8") or "utf-8"
        for _ in range(n):
            rec = f.read(rlen)
            yield {name: rec[o : o + s].decode(enc, "replace").strip() for name, o, s in use}


def read_shp(path: Path) -> Iterator[tuple[int, list[list[tuple[float, float, float]]]]]:
    """(record index, parts) of a PolyLine(Z) / Polygon(Z) shapefile; heights NaN without Z.
    Null shapes yield an empty part list (the dBASE record order stays aligned)."""
    with path.open("rb") as f:
        f.seek(100)
        idx = 0
        while True:
            rh = f.read(8)
            if len(rh) < 8:
                return
            (clen,) = struct.unpack(">I", rh[4:8])
            body = f.read(clen * 2)
            (typ,) = struct.unpack_from("<i", body, 0)
            if typ == 0:
                yield idx, []
                idx += 1
                continue
            if typ not in (3, 5, 13, 15, 23, 25):
                raise ValueError(f"Shape-Typ {typ} nicht unterstützt")
            nparts, npts = struct.unpack_from("<ii", body, 36)
            parts = list(struct.unpack_from(f"<{nparts}i", body, 44))
            o = 44 + 4 * nparts
            xy = struct.unpack_from(f"<{2 * npts}d", body, o)
            o += 16 * npts
            if typ in (13, 15):
                o += 16  # z range
                zs = struct.unpack_from(f"<{npts}d", body, o)
            else:
                zs = (math.nan,) * npts
            out = []
            bounds = parts + [npts]
            for a, b in itertools.pairwise(bounds):
                out.append([(xy[2 * i], xy[2 * i + 1], zs[i]) for i in range(a, b)])
            yield idx, out
            idx += 1


# ---------------------------------------------------------------- TLM_STRASSE (ways)

# swissTLM3D TLM_STRASSE ``objektart`` values a hiker can walk on (roads ≥ 3 m are left out: the
# way engine is about paths in the hills; signed roads are in the Wanderwege set anyway)
WALK_OBJEKTART = {
    "1m Weg", "1m Wegfragment", "2m Weg", "2m Wegfragment", "Markierte Spur", "Route ohne Weg",
    "Klettersteig",
}


def ways_cache_path(meta: dict) -> Path:
    return DIR / f"ways_{meta['item']}_v{CONVERTED_FORMAT}.pkl.gz"


def read_ways(meta: dict | None = None) -> tuple[list[tuple], dict]:
    """Walkable TLM_STRASSE lines **outside** the signed network: list of
    (flat ``array('d')`` x, y, z LV95, objektart, belagsart, kunstbaute) and statistics (km per
    objektart, all values)."""
    meta = meta or fetch(("strasse",))
    path = ways_cache_path(meta)
    if path.exists():
        with gzip.open(path, "rb") as f:
            return pickle.load(f)
    t0 = time.time()
    base = RAW / MEMBERS["strasse"][1]
    stats: dict = {"objektart_km": {}, "kept_km": {}, "signed_skipped_km": 0.0, "rows": 0,
                   "fields": None}
    out: list[tuple] = []
    dbf = read_dbf(base.with_suffix(".dbf"))
    for (_, parts), rec in zip(read_shp(base.with_suffix(".shp")), dbf, strict=True):
        if stats["fields"] is None:
            stats["fields"] = sorted(rec)
        stats["rows"] += 1
        oa = rec.get("OBJEKTART", "")
        km = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for p in parts
                 for a, b in itertools.pairwise(p)) / 1000
        stats["objektart_km"][oa] = stats["objektart_km"].get(oa, 0.0) + km
        if oa not in WALK_OBJEKTART:
            continue
        ww = rec.get("WANDERWEGE", "")
        if ww and ww not in ("k_W", "Keine"):
            stats["signed_skipped_km"] += km
            continue
        stats["kept_km"][oa] = stats["kept_km"].get(oa, 0.0) + km
        for p in parts:
            p = [q for i, q in enumerate(p) if i == 0 or q[:2] != p[i - 1][:2]]
            if len(p) >= 2:
                out.append((array("d", [c for q in p for c in q]), oa, rec.get("BELAGSART", ""),
                            rec.get("KUNSTBAUTE", "")))
        if stats["rows"] % 500_000 == 0:
            _log(f"    TLM_STRASSE {stats['rows']} Zeilen ({time.time() - t0:.0f}s)")
    stats = {k: ({kk: round(vv) for kk, vv in v.items()} if isinstance(v, dict) else
                 round(v) if isinstance(v, float) else v) for k, v in stats.items()}
    with gzip.open(path, "wb", compresslevel=5) as f:
        pickle.dump((out, stats), f, protocol=pickle.HIGHEST_PROTOCOL)
    _log(f"  TLM_STRASSE: {len(out)} Linien behalten, {stats} ({time.time() - t0:.0f}s)")
    return out, stats


def main(argv: Sequence[str] = ()) -> None:
    meta = fetch()
    _log(f"  Quelle: {meta['item']} ({meta['downloaded_bytes'] / 1e6:.0f} MB geladen)")
    ways, stats = read_ways(meta)
    _log(f"  {len(ways)} Linien; km je Objektart: {stats['objektart_km']}")


if __name__ == "__main__":
    main(sys.argv[1:])
