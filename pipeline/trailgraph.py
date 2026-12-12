"""Routable graph of the official Swiss hiking network (swissTLM3D Wanderwege) for "Eigene Route".

The app plans own routes only on this graph (DECISIONS.md 70): every edge is a real, signposted
swissTLM3D line, nothing is guessed, no straight connectors. Steps:

1. **Read** the GeoPackage (already downloaded and SHA-256-checked by ``trail_network.fetch``) with
   its **3D coordinates**: swissTLM3D lines carry a height per vertex (from the swisstopo height
   model), so ascent/descent and walking time need no further elevation source. Ferries
   (``objektart = Faehre``) are dropped – not walkable.
2. **Noding:** line ends closer than ``SNAP_M`` (and within ``SNAP_DZ_M`` in height) become one node.
   A dangling end that touches the *interior* of another line (≤ ``SNAP_M``, same height) splits
   that line there (T-junction not split in the source). Crossings without a shared end are **not**
   connected (bridges/underpasses: different levels).
3. **Edges:** chains through nodes of degree 2 with the same category are merged. Per edge: length
   (horizontal, LV95), walking time in both directions (Swiss formula, ``duration.py``; heights
   resampled every 10 m, smoothed like the catalogue profiles), ascent/descent (same hysteresis as
   the catalogue), category, flag "Gesicherte Kletterpartie", connected-component id.
4. **Geometry** simplified with a 3D Douglas–Peucker (``SIMPLIFY_XY_M`` horizontal,
   ``SIMPLIFY_Z_M`` vertical); end points (nodes) stay exact, topology unchanged.
5. **Tiles:** WGS84 quantised to 1e-6°, ``TILE_DEG`` tiles. An edge is stored in every tile its
   geometry touches, so a tile holds all edges incident to its nodes (A* expands a node once its
   tile is loaded) and all edges passing through it (snapping). Binary, varint + zigzag deltas,
   gzip. Format documented in ``encode_tile``; decoder for tests in ``decode_tile`` and in
   ``src/ownroute/graphcodec.ts``.

Run: ``.venv/bin/python -m pipeline.trailgraph`` (≈ minutes, see the log). Output
``data/trailgraph/`` (index.json, targets.json, t/<x>_<y>.bin.gz).
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import sqlite3
import struct
import sys
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from pyproj import Transformer

from . import duration
from .config import DATA
from .elevation import ascent_descent, smooth
from .trail_network import CATEGORIES, TLM_DIR, fetch

GRAPH_FORMAT = 1  # bump when the tile layout changes (client checks it)
SNAP_M = 1.0
SNAP_DZ_M = 3.0
SIMPLIFY_XY_M = 3.0
SIMPLIFY_Z_M = 2.0
RESAMPLE_M = 10.0
QUANT = 1_000_000  # 1e-6 degree units
TILE_DEG = 0.1
TILE_Q = round(TILE_DEG * QUANT)
FLAG_KLETTER = 4  # bit 2 of the attribute byte ("Gesicherte Kletterpartie")
OUT_DIR = DATA / "trailgraph"
MAGIC = b"WRG1"

_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)
_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)

Pt3 = tuple[float, float, float]


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- reading


_ENV_BYTES = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}


def parse_gpkg_lines3d(blob: bytes) -> list[list[Pt3]]:
    """GeoPackage geometry blob (LineString / MultiLineString with Z) → list of 3D lines. Without Z
    the height is NaN (not expected for swissTLM3D)."""
    if blob[:2] != b"GP":
        raise ValueError("kein GeoPackage-Geometrieblob")
    off = 8 + _ENV_BYTES[(blob[3] >> 1) & 0x07]
    return _wkb3(blob, off)[0]


def _wkb3(b: bytes, off: int) -> tuple[list[list[Pt3]], int]:
    bo = "<" if b[off] == 1 else ">"
    (typ,) = struct.unpack_from(bo + "I", b, off + 1)
    off += 5
    has_z = bool(typ & 0x80000000)
    has_m = bool(typ & 0x40000000)
    typ &= 0x0FFFFFFF
    if typ > 1000:
        has_z = has_z or typ // 1000 in (1, 3)
        has_m = has_m or typ // 1000 in (2, 3)
        typ %= 1000
    dim = 2 + has_z + has_m
    if typ == 2:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        v = struct.unpack_from(bo + "d" * (n * dim), b, off)
        off += 8 * n * dim
        if has_z:
            pts = [(v[i], v[i + 1], v[i + 2]) for i in range(0, n * dim, dim)]
        else:
            pts = [(v[i], v[i + 1], math.nan) for i in range(0, n * dim, dim)]
        return [pts], off
    if typ == 5:
        (n,) = struct.unpack_from(bo + "I", b, off)
        off += 4
        out: list[list[Pt3]] = []
        for _ in range(n):
            lines, off = _wkb3(b, off)
            out += lines
        return out, off
    raise ValueError(f"Geometrietyp {typ} nicht unterstützt")


@dataclass
class Line:
    pts: list[Pt3]  # LV95 metres + height
    attr: int  # category (bits 0–1) | FLAG_KLETTER


def read_lines(gpkg: Path) -> tuple[list[Line], dict]:
    con = sqlite3.connect(f"file:{gpkg}?mode=ro", uri=True)
    table, col = con.execute("select table_name, column_name from gpkg_geometry_columns").fetchone()
    out: list[Line] = []
    stats = {"rows": 0, "ferries": 0, "no_category": 0, "kletter": 0}
    q = f'select "{col}", wanderwege, objektart, verkehrsbeschraenkung from "{table}"'
    for blob, cat, objektart, vb in con.execute(q):
        stats["rows"] += 1
        if blob is None or cat not in CATEGORIES:
            stats["no_category"] += 1
            continue
        if objektart == "Faehre":
            stats["ferries"] += 1
            continue
        attr = CATEGORIES[cat]
        if vb == "Gesicherte Kletterpartie":
            attr |= FLAG_KLETTER
            stats["kletter"] += 1
        for pts in parse_gpkg_lines3d(blob):
            pts = [p for i, p in enumerate(pts) if i == 0 or p[:2] != pts[i - 1][:2]]
            if len(pts) >= 2:
                out.append(Line(pts, attr))
    con.close()
    return out, stats


# ---------------------------------------------------------------- noding


class _UF:
    def __init__(self, n: int) -> None:
        self.p = list(range(n))

    def find(self, a: int) -> int:
        p = self.p
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def _end(line: Line, side: int) -> Pt3:
    return line.pts[0] if side == 0 else line.pts[-1]


def cluster_ends(lines: Sequence[Line], tol: float = SNAP_M, dz: float = SNAP_DZ_M) -> tuple[
    list[int], dict
]:
    """Union line ends closer than ``tol`` (and ``dz`` in height). Returns the cluster root per end
    (index 2*line + side) and statistics."""
    n = 2 * len(lines)
    uf = _UF(n)
    grid: dict[tuple[int, int], list[int]] = {}
    rejected_dz = 0
    for e in range(n):
        x, y, z = _end(lines[e >> 1], e & 1)
        cx, cy = math.floor(x / tol), math.floor(y / tol)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for f in grid.get((gx, gy), ()):
                    fx, fy, fz = _end(lines[f >> 1], f & 1)
                    if (fx - x) ** 2 + (fy - y) ** 2 <= tol * tol:
                        if abs(fz - z) <= dz or math.isnan(fz) or math.isnan(z):
                            uf.union(e, f)
                        else:
                            rejected_dz += 1
        grid.setdefault((cx, cy), []).append(e)
    roots = [uf.find(e) for e in range(n)]
    return roots, {"rejected_dz": rejected_dz}


def _proj(px: float, py: float, a: Pt3, b: Pt3) -> tuple[float, float]:
    """(squared distance, t) of point P to segment AB."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - a[0]) * dx + (py - a[1]) * dy) / L2))
    qx, qy = a[0] + t * dx - px, a[1] + t * dy - py
    return qx * qx + qy * qy, t


def split_t_junctions(
    lines: list[Line], roots: list[int], tol: float = SNAP_M, dz: float = SNAP_DZ_M
) -> tuple[list[Line], int]:
    """Dangling ends (cluster of size 1) lying on the interior of another line: split that line at
    the touching point (the inserted vertex takes the end's exact coordinates). Returns the new
    line list and the number of splits."""
    size: dict[int, int] = {}
    for r in roots:
        size[r] = size.get(r, 0) + 1
    cell = 10.0
    dangling: dict[tuple[int, int], list[int]] = {}
    for e, r in enumerate(roots):
        if size[r] == 1:
            x, y, _ = _end(lines[e >> 1], e & 1)
            dangling.setdefault((math.floor(x / cell), math.floor(y / cell)), []).append(e)
    # line index → list of (vertex index, t, point)
    cuts: dict[int, list[tuple[int, float, Pt3]]] = {}
    used: set[int] = set()
    for li, line in enumerate(lines):
        pts = line.pts
        last = len(pts) - 2
        for vi in range(len(pts) - 1):
            a, b = pts[vi], pts[vi + 1]
            x0 = math.floor((min(a[0], b[0]) - tol) / cell)
            x1 = math.floor((max(a[0], b[0]) + tol) / cell)
            y0 = math.floor((min(a[1], b[1]) - tol) / cell)
            y1 = math.floor((max(a[1], b[1]) + tol) / cell)
            for gx in range(x0, x1 + 1):
                for gy in range(y0, y1 + 1):
                    for e in dangling.get((gx, gy), ()):
                        if e in used or (e >> 1) == li:
                            continue
                        p = _end(lines[e >> 1], e & 1)
                        d2, t = _proj(p[0], p[1], a, b)
                        if d2 > tol * tol:
                            continue
                        # touching the line's own ends is the end-clustering's job
                        if (vi == 0 and t == 0.0) or (vi == last and t == 1.0):
                            continue
                        zt = a[2] + t * (b[2] - a[2])
                        if abs(zt - p[2]) > dz:
                            continue
                        used.add(e)
                        cuts.setdefault(li, []).append((vi, t, p))
    if not cuts:
        return lines, 0
    out: list[Line] = []
    n_split = 0
    for li, line in enumerate(lines):
        cs = cuts.get(li)
        if not cs:
            out.append(line)
            continue
        cs.sort(key=lambda c: (c[0], c[1]))
        cur: list[Pt3] = [line.pts[0]]
        ci = 0
        for vi in range(len(line.pts) - 1):
            while ci < len(cs) and cs[ci][0] == vi:
                p = cs[ci][2]
                if p[:2] != cur[-1][:2]:
                    cur.append(p)
                if len(cur) >= 2:
                    out.append(Line(cur, line.attr))
                    n_split += 1
                cur = [p]
                ci += 1
            nxt = line.pts[vi + 1]
            if nxt[:2] != cur[-1][:2]:
                cur.append(nxt)
        if len(cur) >= 2:
            out.append(Line(cur, line.attr))
    return out, n_split


# ---------------------------------------------------------------- graph


@dataclass
class Edge:
    a: int
    b: int
    pts: list[Pt3]  # full resolution, LV95; pts[0] = node a, pts[-1] = node b
    attr: int
    length_m: float = 0.0
    t_fwd_s: int = 0
    t_bwd_s: int = 0
    up_m: int = 0
    down_m: int = 0
    comp: int = 0
    simple: list[Pt3] = field(default_factory=list)
    qid: int = -1  # exported edge id (set by quantise)


@dataclass
class Graph:
    nodes: list[Pt3]
    edges: list[Edge]
    stats: dict


def build_graph(lines: Sequence[Line], tol: float = SNAP_M, dz: float = SNAP_DZ_M) -> Graph:
    """Nodes from clustered line ends (with T-junction splits), edges merged through degree-2
    nodes with the same attributes."""
    roots, st1 = cluster_ends(lines, tol, dz)
    lines2, n_split = split_t_junctions(list(lines), roots, tol, dz)
    if n_split:
        roots, st1 = cluster_ends(lines2, tol, dz)
    lines = lines2
    node_of: dict[int, int] = {}
    nodes: list[Pt3] = []
    for e, r in enumerate(roots):
        if r not in node_of:
            node_of[r] = len(nodes)
            nodes.append(_end(lines[r >> 1], r & 1))
    pieces = []  # (a, b, line)
    for li, line in enumerate(lines):
        pieces.append((node_of[roots[2 * li]], node_of[roots[2 * li + 1]], line))
    adj: list[list[tuple[int, int]]] = [[] for _ in nodes]  # (piece, side at this node)
    for pi, (a, b, _) in enumerate(pieces):
        adj[a].append((pi, 0))
        adj[b].append((pi, 1))

    def through(n: int) -> bool:
        if len(adj[n]) != 2:
            return False
        (p1, _), (p2, _) = adj[n]
        return p1 != p2 and pieces[p1][2].attr == pieces[p2][2].attr

    def oriented(pi: int, from_side: int) -> list[Pt3]:
        pts = pieces[pi][2].pts
        return list(pts) if from_side == 0 else list(reversed(pts))

    visited = [False] * len(pieces)
    edges: list[Edge] = []

    def walk(start: int, pi: int, side: int) -> None:
        pts = oriented(pi, side)
        attr = pieces[pi][2].attr
        visited[pi] = True
        cur = pieces[pi][1] if side == 0 else pieces[pi][0]
        while through(cur) and cur != start:
            (p1, s1), (p2, s2) = adj[cur]
            nxt, ns = (p2, s2) if p1 == pi else (p1, s1)
            if visited[nxt]:
                break
            visited[nxt] = True
            more = oriented(nxt, ns)
            pts[-1] = nodes[cur]
            pts.extend(more[1:])
            pi = nxt
            cur = pieces[pi][1] if ns == 0 else pieces[pi][0]
        pts[0] = nodes[start]
        pts[-1] = nodes[cur]
        edges.append(Edge(start, cur, pts, attr))

    for n in range(len(nodes)):
        if through(n):
            continue
        for pi, side in adj[n]:
            if not visited[pi]:
                walk(n, pi, side)
    for pi in range(len(pieces)):  # pure cycles of degree-2 nodes
        if not visited[pi]:
            walk(pieces[pi][0], pi, 0)
    # drop nodes that were merged away, renumber
    used = sorted({e.a for e in edges} | {e.b for e in edges})
    remap = {old: new for new, old in enumerate(used)}
    for e in edges:
        e.a, e.b = remap[e.a], remap[e.b]
    nodes = [nodes[i] for i in used]
    stats = {"t_splits": n_split, "rejected_dz": st1["rejected_dz"], "pieces": len(pieces)}
    return Graph(nodes, edges, stats)


def components(n_nodes: int, edges: Sequence[Edge]) -> list[int]:
    """Component id per node, 0 = largest."""
    uf = _UF(n_nodes)
    for e in edges:
        uf.union(e.a, e.b)
    roots = [uf.find(i) for i in range(n_nodes)]
    size: dict[int, int] = {}
    for r in roots:
        size[r] = size.get(r, 0) + 1
    order = sorted(size, key=lambda r: (-size[r], r))
    cid = {r: i for i, r in enumerate(order)}
    return [cid[r] for r in roots]


# ---------------------------------------------------------------- per-edge figures


def resample(pts: Sequence[Pt3], step: float = RESAMPLE_M) -> tuple[list[float], list[float]]:
    """Cumulative horizontal distance and height every ``step`` metres (last point included)."""
    dist = [0.0]
    ele = [pts[0][2]]
    run = 0.0
    nxt = step
    for a, b in itertools.pairwise(pts):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L == 0:
            continue
        while nxt < run + L - 1e-9:
            t = (nxt - run) / L
            dist.append(nxt)
            ele.append(a[2] + t * (b[2] - a[2]))
            nxt += step
        run += L
    if run > dist[-1] or len(dist) == 1:
        dist.append(run)
        ele.append(pts[-1][2])
    return dist, ele


def edge_figures(e: Edge) -> None:
    dist, ele = resample(e.pts)
    e.length_m = dist[-1]
    z = smooth(ele)
    e.t_fwd_s = round(duration.hiking_time_h(dist, z) * 3600)
    L = dist[-1]
    e.t_bwd_s = round(duration.hiking_time_h([L - d for d in reversed(dist)], z[::-1]) * 3600)
    up, down = ascent_descent(z)
    e.up_m, e.down_m = round(up), round(down)


# ---------------------------------------------------------------- simplification


def simplify3d(pts: Sequence[Pt3], tol_xy: float = SIMPLIFY_XY_M, tol_z: float = SIMPLIFY_Z_M
               ) -> list[int]:
    """Douglas–Peucker on horizontal position and height: a vertex is kept if it lies more than
    ``tol_xy`` from the chord or its height differs more than ``tol_z`` from the height interpolated
    along the chord. End points are always kept."""
    n = len(pts)
    if n <= 2:
        return list(range(n))
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    k = tol_xy / tol_z
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        a, b = pts[i], pts[j]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dy * dy
        worst, wi = -1.0, -1
        for m in range(i + 1, j):
            p = pts[m]
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
            qx, qy = a[0] + t * dx - p[0], a[1] + t * dy - p[1]
            dxy = math.sqrt(qx * qx + qy * qy)
            dzz = abs(a[2] + t * (b[2] - a[2]) - p[2]) * k
            d = max(dzz, dxy)
            if d > worst:
                worst, wi = d, m
        if worst > tol_xy:
            keep[wi] = True
            stack.append((i, wi))
            stack.append((wi, j))
    return [i for i in range(n) if keep[i]]


# ---------------------------------------------------------------- encoding


def _varint(out: bytearray, v: int) -> None:
    if v < 0:
        raise ValueError("varint < 0")
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)


def _zz(v: int) -> int:
    return (v << 1) if v >= 0 else ((-v << 1) - 1)


def _unzz(u: int) -> int:
    return (u >> 1) if not (u & 1) else -((u + 1) >> 1)


def tile_of(lon_q: int, lat_q: int) -> tuple[int, int]:
    return lon_q // TILE_Q, lat_q // TILE_Q


@dataclass
class QEdge:
    """Edge ready for export: quantised WGS84 geometry (1e-6°) and heights in decimetres."""

    id: int
    a: int
    b: int
    attr: int
    comp: int
    length_dm: int
    t_fwd_s: int
    t_bwd_s: int
    up_m: int
    down_m: int
    lon: list[int]
    lat: list[int]
    z_dm: list[int]
    src: int = -1  # index in Graph.edges


def edge_tiles(e: QEdge) -> set[tuple[int, int]]:
    """All tiles the edge geometry touches (vertices plus points every ≤ 1/4 tile on long
    segments)."""
    out = {tile_of(e.lon[0], e.lat[0])}
    step = TILE_Q // 4
    for i in range(1, len(e.lon)):
        x0, y0, x1, y1 = e.lon[i - 1], e.lat[i - 1], e.lon[i], e.lat[i]
        n = max(abs(x1 - x0), abs(y1 - y0)) // step
        for k in range(1, n + 1):
            out.add(tile_of(x0 + (x1 - x0) * k // (n + 1), y0 + (y1 - y0) * k // (n + 1)))
        out.add(tile_of(x1, y1))
    return out


def encode_tile(tx: int, ty: int, edges: Iterable[QEdge]) -> bytes:
    """Tile layout (all integers unsigned LEB128 varints; "z" = zigzag-encoded signed):

    ``"WRG1"``, format, tx, ty, edge count, then per edge (sorted by id):
    id − previous id, node a, node b, attribute byte, component, length [dm], time forward [s],
    time backward [s], ascent [m], descent [m], vertex count n, then n × (z lon, z lat, z height dm)
    — the first vertex relative to the tile origin (tx·0.1°, ty·0.1°) and 0 m, the others relative
    to the previous vertex. Coordinates in 1e-6°.
    """
    out = bytearray(MAGIC)
    es = sorted(edges, key=lambda e: e.id)
    for v in (GRAPH_FORMAT, tx, ty, len(es)):
        _varint(out, v)
    prev = 0
    ox, oy = tx * TILE_Q, ty * TILE_Q
    for e in es:
        _varint(out, e.id - prev)
        prev = e.id
        for v in (e.a, e.b):
            _varint(out, v)
        out.append(e.attr)
        for v in (e.comp, e.length_dm, e.t_fwd_s, e.t_bwd_s, e.up_m, e.down_m, len(e.lon)):
            _varint(out, v)
        px, py, pz = ox, oy, 0
        for x, y, z in zip(e.lon, e.lat, e.z_dm, strict=True):
            _varint(out, _zz(x - px))
            _varint(out, _zz(y - py))
            _varint(out, _zz(z - pz))
            px, py, pz = x, y, z
    return bytes(out)


def decode_tile(data: bytes) -> tuple[int, int, list[QEdge]]:
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    if data[:4] != MAGIC:
        raise ValueError("keine Wegnetz-Kachel")
    pos = 4

    def rd() -> int:
        nonlocal pos
        v = shift = 0
        while True:
            c = data[pos]
            pos += 1
            v |= (c & 0x7F) << shift
            if c < 0x80:
                return v
            shift += 7

    fmt = rd()
    if fmt != GRAPH_FORMAT:
        raise ValueError(f"Kachelformat {fmt} unbekannt")
    tx, ty, n = rd(), rd(), rd()
    out: list[QEdge] = []
    prev = 0
    for _ in range(n):
        eid = prev + rd()
        prev = eid
        a, b = rd(), rd()
        attr = data[pos]
        pos += 1
        comp, length, tf, tb, up, down, nv = (rd() for _ in range(7))
        lon, lat, z = [], [], []
        px, py, pz = tx * TILE_Q, ty * TILE_Q, 0
        for _ in range(nv):
            px += _unzz(rd())
            py += _unzz(rd())
            pz += _unzz(rd())
            lon.append(px)
            lat.append(py)
            z.append(pz)
        out.append(QEdge(eid, a, b, attr, comp, length, tf, tb, up, down, lon, lat, z))
    return tx, ty, out


def quantise(graph: Graph, comps: list[int]) -> list[QEdge]:
    """Simplified edge geometry → WGS84 1e-6°; node ids renumbered by (tile, position) so ids within
    a tile are close (smaller varints); edge ids ordered by their first node."""
    xs = [p[0] for p in graph.nodes]
    ys = [p[1] for p in graph.nodes]
    lons, lats = _TO_WGS.transform(xs, ys)
    nq = [(round(lo * QUANT), round(la * QUANT)) for lo, la in zip(lons, lats, strict=True)]
    order = sorted(range(len(nq)), key=lambda i: (tile_of(*nq[i]), nq[i][1], nq[i][0]))
    new_id = [0] * len(nq)
    for k, i in enumerate(order):
        new_id[i] = k
    # all simplified interior vertices in one transform call
    flat_x: list[float] = []
    flat_y: list[float] = []
    for e in graph.edges:
        for p in e.simple[1:-1]:
            flat_x.append(p[0])
            flat_y.append(p[1])
    ilon, ilat = _TO_WGS.transform(flat_x, flat_y) if flat_x else ([], [])
    out: list[QEdge] = []
    k = 0
    for ei, e in enumerate(graph.edges):
        m = len(e.simple) - 2
        lon = [nq[e.a][0]] + [round(v * QUANT) for v in ilon[k : k + m]] + [nq[e.b][0]]
        lat = [nq[e.a][1]] + [round(v * QUANT) for v in ilat[k : k + m]] + [nq[e.b][1]]
        k += m
        z = [round(p[2] * 10) for p in e.simple]
        out.append(QEdge(0, new_id[e.a], new_id[e.b], e.attr, comps[e.a], round(e.length_m * 10),
                         e.t_fwd_s, e.t_bwd_s, e.up_m, e.down_m, lon, lat, z, ei))
    out.sort(key=lambda q: (min(q.a, q.b), max(q.a, q.b), q.lon[1] if len(q.lon) > 2 else 0))
    for i, q in enumerate(out):
        q.id = i
        graph.edges[q.src].qid = i
    return out


def write_tiles(qedges: Sequence[QEdge], out_dir: Path) -> dict[str, int]:
    by_tile: dict[tuple[int, int], list[QEdge]] = {}
    for q in qedges:
        for t in edge_tiles(q):
            by_tile.setdefault(t, []).append(q)
    tdir = out_dir / "t"
    tdir.mkdir(parents=True, exist_ok=True)
    for old in tdir.glob("*.bin.gz"):
        old.unlink()
    sizes: dict[str, int] = {}
    for (tx, ty), es in sorted(by_tile.items()):
        raw = encode_tile(tx, ty, es)
        gz = gzip.compress(raw, compresslevel=9, mtime=0)
        (tdir / f"{tx}_{ty}.bin.gz").write_bytes(gz)
        sizes[f"{tx}_{ty}"] = len(gz)
    return sizes


# ---------------------------------------------------------------- segment index (targets)


class SegmentIndex:
    """Nearest point on the simplified network (LV95), for the search targets."""

    def __init__(self, graph: Graph, cell: float = 200.0) -> None:
        self.cell = cell
        self.edges = graph.edges
        self.grid: dict[tuple[int, int], list[int]] = {}
        for ei, e in enumerate(graph.edges):
            pts = e.simple
            for vi in range(len(pts) - 1):
                a, b = pts[vi], pts[vi + 1]
                for gx in range(math.floor(min(a[0], b[0]) / cell),
                                math.floor(max(a[0], b[0]) / cell) + 1):
                    for gy in range(math.floor(min(a[1], b[1]) / cell),
                                    math.floor(max(a[1], b[1]) / cell) + 1):
                        self.grid.setdefault((gx, gy), []).append(ei << 16 | vi)

    def nearest(self, x: float, y: float, max_m: float
                ) -> tuple[float, float, float, int, float] | None:
        """(distance, x, y, edge index, fraction along the simplified edge) of the nearest network
        point within ``max_m``."""
        c = self.cell
        r = math.ceil(max_m / c)
        cx, cy = math.floor(x / c), math.floor(y / c)
        best: tuple = (max_m * max_m, None, None, -1, 0, 0.0)
        for gx in range(cx - r, cx + r + 1):
            for gy in range(cy - r, cy + r + 1):
                for key in self.grid.get((gx, gy), ()):
                    pts = self.edges[key >> 16].simple
                    a, b = pts[key & 0xFFFF], pts[(key & 0xFFFF) + 1]
                    d2, t = _proj(x, y, a, b)
                    if d2 <= best[0]:
                        best = (d2, a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]),
                                key >> 16, key & 0xFFFF, t)
        if best[1] is None:
            return None
        pts = self.edges[best[3]].simple
        seg = [math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in itertools.pairwise(pts)]
        total = sum(seg) or 1.0
        pos = sum(seg[: best[4]]) + best[5] * seg[best[4]]
        return math.sqrt(best[0]), best[1], best[2], best[3], pos / total


# ---------------------------------------------------------------- main


def build(out_dir: Path = OUT_DIR, tlm_dir: Path = TLM_DIR, targets: bool = True) -> dict:
    t0 = time.time()
    meta = fetch(tlm_dir)
    lines, rstats = read_lines(tlm_dir / meta["gpkg"])
    nv = sum(len(ln.pts) for ln in lines)
    _log(f"  gelesen: {len(lines)} Linien, {nv} Punkte, {rstats} ({time.time() - t0:.0f}s)")
    graph = build_graph(lines)
    del lines
    _log(f"  Graph: {len(graph.nodes)} Knoten, {len(graph.edges)} Kanten, {graph.stats} "
         f"({time.time() - t0:.0f}s)")
    comps = components(len(graph.nodes), graph.edges)
    for i, e in enumerate(graph.edges):
        edge_figures(e)
        e.simple = [e.pts[k] for k in simplify3d(e.pts)]
        if i % 100_000 == 0:
            _log(f"    Kanten {i}/{len(graph.edges)} ({time.time() - t0:.0f}s)")
    ns = sum(len(e.simple) for e in graph.edges)
    nfull = sum(len(e.pts) for e in graph.edges)
    _log(f"  vereinfacht: {nfull} → {ns} Punkte ({time.time() - t0:.0f}s)")
    qedges = quantise(graph, comps)
    sizes = write_tiles(qedges, out_dir)
    total = sum(sizes.values())
    srt = sorted(sizes.values())
    comp_sizes: dict[int, int] = {}
    for c in comps:
        comp_sizes[c] = comp_sizes.get(c, 0) + 1
    cat_km = [0.0, 0.0, 0.0]
    for e in graph.edges:
        cat_km[e.attr & 3] += e.length_m / 1000
    index = {
        "format": GRAPH_FORMAT,
        "built": time.strftime("%Y-%m-%d"),
        "quant": QUANT,
        "tile_deg": TILE_DEG,
        "source": {
            "name": "swissTLM3D Wanderwege",
            "collection": meta.get("collection"),
            "item_datetime": meta.get("item_datetime"),
            "sha256": meta.get("sha256"),
            "attribution": meta.get("attribution"),
            "licence": meta.get("licence"),
        },
        "rules": {
            "snap_m": SNAP_M,
            "snap_dz_m": SNAP_DZ_M,
            "simplify_xy_m": SIMPLIFY_XY_M,
            "simplify_z_m": SIMPLIFY_Z_M,
            "resample_m": RESAMPLE_M,
            "ferries_dropped": rstats["ferries"],
        },
        "nodes": len(graph.nodes),
        "edges": len(qedges),
        "components": len(comp_sizes),
        "largest_component_share": round(comp_sizes.get(0, 0) / max(1, len(comps)), 4),
        "km": {k: round(v) for k, v in zip(("wanderweg", "bergwanderweg", "alpinwanderweg"),
                                           cat_km, strict=True)},
        "bytes_total": total,
        "tiles": sizes,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    _log(f"  Kacheln: {len(sizes)}, gesamt {total / 1e6:.1f} MB, Median {srt[len(srt) // 2] / 1e3:.0f}"
         f" KB, 90 % {srt[int(len(srt) * 0.9)] / 1e3:.0f} KB, max {srt[-1] / 1e3:.0f} KB; "
         f"{len(comp_sizes)} Komponenten, grösste {index['largest_component_share']:.1%} "
         f"({time.time() - t0:.0f}s)")
    if targets:
        from . import targets as tg

        tg.build_targets(SegmentIndex(graph), out_dir)
        _log(f"  Ziele fertig ({time.time() - t0:.0f}s)")
    return index


def main(argv: Sequence[str] = ()) -> None:
    build(targets="--no-targets" not in argv)


if __name__ == "__main__":
    main(sys.argv[1:])
