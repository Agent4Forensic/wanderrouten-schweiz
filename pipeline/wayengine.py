"""Way engine, stage 1: one way layer from swissTLM3D (complete) and OpenStreetMap, with the origin
of every section (DECISIONS.md 108).

Sources, nothing guessed:

* swissTLM3D Wanderwege (signed network, ``trail_network.py``) – unchanged, origin 0.
* OSM ways off the signed network (``wildpaths.py``, DECISIONS.md 101) – each section gets the
  origin "nur OSM" or "OSM + swissTLM3D", depending on whether a walkable swissTLM3D line
  (``tlmfull.py``: 1m/2m Weg, Wegfragment, Markierte Spur, … outside the signed network) runs
  within ``MATCH_M``.
* swissTLM3D lines that neither OSM nor the signed network has (no line within ``MATCH_M``) –
  added as new unsigned pieces, origin "nur swissTLM3D", with the 3D heights of swissTLM3D;
  ends tied onto the nearest line of the graph (``trailgraph.tie_pieces``).

Matching uses buffer masks instead of exact distances: per ``BLOCK_M`` block, every source is
drawn with Pillow as thick lines (one value per buffer distance ``BUCKETS``, 5-m raster), a point
is then looked up in O(1). Positional offsets (Lageversatz) between OSM and swissTLM3D are counted
per bucket (≤ 5 / 10 / 15 / 25 m) as a measurement.

Origin codes go to bits 5–6 of the kind byte of the graph runs (``ORIGIN_SHIFT``); the client
masks bits 0–4 for way/surface, so older clients are unaffected.
"""

from __future__ import annotations

import itertools
import math
import time
from collections import OrderedDict
from collections.abc import Callable, Sequence

RES_M = 5.0
BLOCK_M = 10_000.0
MARGIN_M = 60.0
BUCKETS = (5, 10, 15, 25)  # buffer distances drawn into the masks (m)
MATCH_M = 15  # same way if the other source runs this close
PARALLEL_M = 25  # a swissTLM3D-only stretch entirely this close to a known way = offset duplicate
SIGNED_M = 12  # like wildpaths.ON_NET_M
MIN_RUN_M = 30.0  # origin flips shorter than this are absorbed by the neighbours
MIN_PIECE_M = 15.0  # swissTLM3D-only stretches tied at both ends and shorter than this: dropped
DENSIFY_M = 10.0
NONE = 255

ORIGIN_SHIFT = 5
ORIGIN_TLM_SIGNED, ORIGIN_OSM, ORIGIN_TLM, ORIGIN_BOTH = 0, 1, 2, 3
ORIGIN_KEYS = ("signalisiert", "nur_osm", "nur_swisstlm3d", "osm_und_swisstlm3d")

XY = tuple[float, float]


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- buffer masks


class BlockMask:
    """``query(x, y)`` → smallest bucket (m) of ``buckets`` within which a line runs, else
    ``NONE``. Lines (LV95 xy) are assigned to ``BLOCK_M`` blocks by bounding box; a block is drawn
    on first use and kept in a small LRU."""

    def __init__(self, lines: Sequence[Sequence[float]], buckets: Sequence[int] = BUCKETS,
                 res: float = RES_M, block: float = BLOCK_M, keep: int = 12, stride: int = 2
                 ) -> None:
        """``lines``: flat coordinate sequences (x, y[, z], x, y …) with ``stride`` values per
        point – compact ``array('d')`` for the 10⁶ lines of the whole country."""
        self.lines = lines
        self.stride = stride
        self.buckets = sorted(buckets, reverse=True)
        self.res = res
        self.block = block
        self.keep = keep
        self.by_block: dict[tuple[int, int], list[int]] = {}
        m = max(buckets) + MARGIN_M
        for i, ln in enumerate(lines):
            xs = ln[0::stride]
            ys = ln[1::stride]
            for bx in range(math.floor((min(xs) - m) / block), math.floor((max(xs) + m) / block) + 1):
                for by in range(math.floor((min(ys) - m) / block),
                                math.floor((max(ys) + m) / block) + 1):
                    self.by_block.setdefault((bx, by), []).append(i)
        self.cache: OrderedDict[tuple[int, int], tuple[bytes, int]] = OrderedDict()
        self.drawn = 0

    def _draw(self, key: tuple[int, int]) -> tuple[bytes, int]:
        from PIL import Image, ImageDraw

        n = round(self.block / self.res)
        im = Image.new("L", (n, n), NONE)
        ids = self.by_block.get(key)
        if ids:
            d = ImageDraw.Draw(im)
            x0, y1 = key[0] * self.block, (key[1] + 1) * self.block
            r = self.res
            st = self.stride
            paths = []
            for i in ids:
                ln = self.lines[i]
                paths.append([((x - x0) / r, (y1 - y) / r)
                              for x, y in zip(ln[0::st], ln[1::st], strict=True)])
            for b in self.buckets:
                w = max(1, round(2 * b / r) + 1)
                for pts in paths:
                    d.line(pts, fill=b, width=w, joint="curve")
                    if w > 2:  # round caps (Pillow draws flat ends)
                        for px, py in (pts[0], pts[-1]):
                            d.ellipse((px - w / 2, py - w / 2, px + w / 2, py + w / 2), fill=b)
        self.drawn += 1
        return im.tobytes(), n

    def query(self, x: float, y: float) -> int:
        key = (math.floor(x / self.block), math.floor(y / self.block))
        if key not in self.by_block:
            return NONE
        hit = self.cache.get(key)
        if hit is None:
            hit = self._draw(key)
            self.cache[key] = hit
            if len(self.cache) > self.keep:
                self.cache.popitem(last=False)
        else:
            self.cache.move_to_end(key)
        buf, n = hit
        px = min(n - 1, int((x - key[0] * self.block) / self.res))
        py = min(n - 1, int(((key[1] + 1) * self.block - y) / self.res))
        return buf[py * n + px]


def block_key(p: XY) -> tuple[int, int]:
    return math.floor(p[0] / BLOCK_M), math.floor(p[1] / BLOCK_M)


# ---------------------------------------------------------------- helpers


def densify3(pts: Sequence[tuple[float, float, float]], step: float = DENSIFY_M
             ) -> list[tuple[float, float, float]]:
    out = [pts[0]]
    for a, b in itertools.pairwise(pts):
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, math.ceil(d / step))
        for k in range(1, n + 1):
            t = k / n
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])))
    return out


def _cum(pts: Sequence) -> list[float]:
    c = [0.0]
    for a, b in itertools.pairwise(pts):
        c.append(c[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    return c


def smooth_flags(flags: list[bool], cum: Sequence[float], min_m: float = MIN_RUN_M) -> list[bool]:
    """Runs of equal flags shorter than ``min_m`` (inner runs only) take the value of their
    neighbours – positional noise must not chop a way into origin confetti."""
    n = len(flags)
    if n < 3:
        return flags
    out = list(flags)
    changed = True
    while changed:
        changed = False
        runs = []
        i = 0
        while i < n:
            j = i
            while j + 1 < n and out[j + 1] == out[i]:
                j += 1
            runs.append((i, j))
            i = j + 1
        if len(runs) < 3:
            break
        # shortest inner run first
        inner = sorted(runs[1:-1], key=lambda r: cum[r[1]] - cum[r[0]])
        for a, b in inner:
            if cum[min(b + 1, n - 1)] - cum[max(a - 1, 0)] < min_m:
                for k in range(a, b + 1):
                    out[k] = not out[k]
                changed = True
                break
    return out


def runs_of(flags: Sequence[bool]) -> list[tuple[int, int, bool]]:
    """(first, last, value) of equal runs; neighbouring runs share their boundary point."""
    out = []
    i = 0
    n = len(flags)
    while i < n:
        j = i
        while j + 1 < n and flags[j + 1] == flags[i]:
            j += 1
        out.append((i, j, flags[i]))
        i = j + 1
    return out


# ---------------------------------------------------------------- OSM sections: origin


def osm_origins(pieces: Sequence, tlm: BlockMask, stats: dict) -> list[list[tuple[int, int, int]]]:
    """Per OSM piece (``wildpaths.GraphPiece``, points every ≤ 10 m): origin runs (i0, i1, code)
    over its point indices, code ``ORIGIN_BOTH`` where a walkable swissTLM3D line runs within
    ``MATCH_M``, else ``ORIGIN_OSM``. Counts the offsets per bucket in ``stats``."""
    order = sorted(range(len(pieces)), key=lambda i: block_key(pieces[i].pts[0]))
    out: list[list[tuple[int, int, int]]] = [[] for _ in pieces]
    hist = {str(b): 0 for b in BUCKETS}
    hist["none"] = 0
    km = {"nur_osm": 0.0, "osm_und_swisstlm3d": 0.0}
    t0 = time.time()
    for k, i in enumerate(order):
        pts = pieces[i].pts
        q = [tlm.query(p[0], p[1]) for p in pts]
        for v in q:
            hist[str(v) if v != NONE else "none"] += 1
        cum = _cum(pts)
        flags = smooth_flags([v <= MATCH_M for v in q], cum)
        rs = runs_of(flags)
        res = []
        for a, b, f in rs:
            a2 = max(0, a - 1) if res else a  # share the boundary point with the previous run
            code = ORIGIN_BOTH if f else ORIGIN_OSM
            res.append((a2, b, code))
            km["osm_und_swisstlm3d" if f else "nur_osm"] += (cum[b] - cum[a2]) / 1000
        out[i] = res
        if k % 200_000 == 0:
            _log(f"    OSM-Herkunft {k}/{len(pieces)} ({time.time() - t0:.0f}s, "
                 f"{tlm.drawn} Blöcke gezeichnet)")
    stats["osm_offset_points"] = hist
    stats["osm_km"] = {k: round(v) for k, v in km.items()}
    return out


# ---------------------------------------------------------------- swissTLM3D-only stretches


def tlm_kind(objektart: str, belagsart: str) -> tuple[int, int]:
    """(kind byte without origin, attr extra flags) for a swissTLM3D TLM_STRASSE line."""
    from .trailgraph import (
        FLAG_KLETTER,
        SURF_HART,
        SURF_NATUR,
        SURF_SHIFT,
        WAY_FAHRWEG,
        WAY_PFAD,
        WAY_SPUR,
    )

    way = (WAY_FAHRWEG if objektart.startswith("2m") else
           WAY_SPUR if objektart in ("Markierte Spur", "Route ohne Weg", "Klettersteig") else WAY_PFAD)
    surf = {"Hart": SURF_HART, "Natur": SURF_NATUR}.get(belagsart, 0)
    flags = FLAG_KLETTER if objektart == "Klettersteig" else 0
    return way | surf << SURF_SHIFT, flags


def tlm_only_pieces(ways: Sequence[tuple], known: Callable[[float, float], int],
                    stats: dict) -> list:
    """Stretches of walkable swissTLM3D lines with no OSM way and no signed line within
    ``MATCH_M``. ``known(x, y)`` → bucket distance to the nearest known way (OSM or signed) or
    ``NONE``. Returns ``wildpaths.GraphPiece`` objects (category 3, origin ``ORIGIN_TLM``); every
    end is offered to the tie step (an end at a known way is tied, an end in the open stays)."""
    from .wildpaths import CAT_UNSIGNED, GraphPiece

    order = sorted(range(len(ways)), key=lambda i: block_key(ways[i][0][:2]))
    out: list = []
    km = {"total": 0.0, "covered": 0.0, "only": 0.0, "parallel_dropped": 0.0, "short_dropped": 0.0}
    by_kind: dict[str, float] = {}
    hist = {str(b): 0 for b in BUCKETS}
    hist["none"] = 0
    t0 = time.time()
    for k, i in enumerate(order):
        flat, oa, bel, _kb = ways[i]
        pts = densify3(list(zip(flat[0::3], flat[1::3], flat[2::3], strict=True)))
        q = [known(p[0], p[1]) for p in pts]
        for v in q:
            k_ = str(v) if v != NONE else "none"
            hist[k_] = hist.get(k_, 0) + 1
        cum = _cum(pts)
        km["total"] += cum[-1] / 1000
        flags = smooth_flags([v > MATCH_M for v in q], cum)  # True = only swissTLM3D
        for a, b, only in runs_of(flags):
            a2 = a - 1 if a > 0 else a
            b2 = b + 1 if b + 1 < len(pts) else b
            if not only:
                km["covered"] += (cum[b] - cum[a]) / 1000
                continue
            seg = pts[a2 : b2 + 1]
            L = cum[b2] - cum[a2]
            tie_a, tie_b = a2 < a, b2 > b
            if tie_a and tie_b and L < MIN_PIECE_M:
                km["short_dropped"] += L / 1000
                continue
            if all(v <= PARALLEL_M for v in q[a : b + 1]):
                km["parallel_dropped"] += L / 1000
                continue
            kind, flags_attr = tlm_kind(oa, bel)
            out.append(GraphPiece(seg, CAT_UNSIGNED | flags_attr,
                                  kind | ORIGIN_TLM << ORIGIN_SHIFT, True, True))
            km["only"] += L / 1000
            by_kind[oa] = by_kind.get(oa, 0.0) + L / 1000
        if k % 200_000 == 0:
            _log(f"    swissTLM3D-Abgleich {k}/{len(ways)} ({time.time() - t0:.0f}s)")
    stats["tlm_km"] = {k: round(v) for k, v in km.items()}
    stats["tlm_only_km_by_objektart"] = {k: round(v) for k, v in sorted(by_kind.items())}
    stats["tlm_offset_points"] = hist
    stats["tlm_only_pieces"] = len(out)
    return out


# ---------------------------------------------------------------- entry for trailgraph


def osm_lines(checksum: str) -> list:
    """Every walkable OSM way (``wildpaths.cached_ways``) as a flat LV95 ``array('d')`` – cached
    separately, so the graph build does not hold the full OSM way list in memory."""
    import gzip
    import pickle
    from array import array

    from pyproj import Transformer

    from .config import CACHE
    from .wildpaths import cached_ways

    path = CACHE / "wild" / f"osmxy_{checksum[:12]}_v1.pkl.gz"
    if path.exists():
        with gzip.open(path, "rb") as f:
            return pickle.load(f)
    to_lv = Transformer.from_crs(4326, 2056, always_xy=True)
    out = []
    for w in cached_ways(checksum):
        xs, ys = to_lv.transform([c[0] for c in w.coords], [c[1] for c in w.coords])
        out.append(array("d", [v for xy in zip(xs, ys, strict=True) for v in xy]))
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wb", compresslevel=5) as f:
        pickle.dump(out, f, protocol=pickle.HIGHEST_PROTOCOL)
    return out


def prepare() -> None:
    """Fill the caches in a process of its own (swissTLM3D ways, OSM lines) – lower peak memory
    in the graph build."""
    from . import tlmfull
    from .osm_extract import pbf_checksum

    t0 = time.time()
    ways, _ = tlmfull.read_ways(tlmfull.fetch(("strasse",)))
    _log(f"  swissTLM3D: {len(ways)} Linien ({time.time() - t0:.0f}s)")
    del ways
    n = len(osm_lines(pbf_checksum()))
    _log(f"  OSM: {n} Wege ({time.time() - t0:.0f}s)")



def merge(signed: Sequence, osm_pieces: Sequence, checksum: str) -> tuple[
        list[list[tuple[int, int, int]]], list, dict]:
    """Origins for the OSM pieces and the swissTLM3D-only pieces. ``signed`` = trailgraph lines
    (signed network), ``osm_pieces`` = wildpaths graph pieces (off the signed network)."""
    from . import tlmfull

    t0 = time.time()
    stats: dict = {"rules": {"match_m": MATCH_M, "parallel_m": PARALLEL_M, "signed_m": SIGNED_M,
                             "min_run_m": MIN_RUN_M, "min_piece_m": MIN_PIECE_M,
                             "raster_m": RES_M}}
    meta = tlmfull.fetch(("strasse",))
    ways, wstats = tlmfull.read_ways(meta)
    stats["swisstlm3d"] = {"item": meta["item"], "item_datetime": meta.get("item_datetime"),
                           "kept_km": wstats["kept_km"],
                           "signed_skipped_km": wstats["signed_skipped_km"]}
    _log(f"  swissTLM3D voll: {len(ways)} begehbare Linien ausserhalb des Netzes "
         f"({time.time() - t0:.0f}s)")
    tlm_mask = BlockMask([w[0] for w in ways], stride=3)
    origins = osm_origins(osm_pieces, tlm_mask, stats)
    del tlm_mask
    _log(f"  OSM-Herkunft: {stats['osm_km']} ({time.time() - t0:.0f}s)")
    # every walkable OSM way (also those on the signed network) + the signed lines
    from array import array

    osm_mask = BlockMask(osm_lines(checksum))
    sig_mask = BlockMask([array("d", [v for p in ln.pts for v in p[:2]]) for ln in signed],
                         (SIGNED_M, PARALLEL_M))

    def known(x: float, y: float) -> int:
        return min(osm_mask.query(x, y), sig_mask.query(x, y))

    tlm_pieces = tlm_only_pieces(ways, known, stats)
    _log(f"  nur swissTLM3D: {stats['tlm_km']} ({time.time() - t0:.0f}s)")
    stats["seconds"] = round(time.time() - t0)
    return origins, tlm_pieces, stats


if __name__ == "__main__":
    import sys

    if "--prepare" in sys.argv[1:]:
        prepare()
