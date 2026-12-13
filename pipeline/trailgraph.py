"""Routable graph of the official Swiss hiking network (swissTLM3D Wanderwege) for "Eigene Route".

The app plans own routes only on this graph (DECISIONS.md 70): every edge is a real, mapped line,
nothing is guessed, no straight connectors. Since DECISIONS.md 101 the graph also holds the paths
**outside** the signed network from OpenStreetMap (category 3 "nicht signalisiert", ``wildpaths.py``,
heights from a DEM, ends tied onto the signed lines by ``tie_pieces``); ``--no-wild`` builds the
signed network alone. Steps:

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
   resampled every 10 m, 20-m segments like the catalogue), ascent/descent (heights every 20 m,
   all counted – the catalogue rule, DECISIONS Nr. 109), category, flag "Gesicherte Kletterpartie", connected-component id.
4. **Geometry** simplified with a 3D Douglas–Peucker (``SIMPLIFY_XY_M`` horizontal,
   ``SIMPLIFY_Z_M`` vertical); end points (nodes) stay exact, topology unchanged.
5. **Tiles:** WGS84 quantised to 1e-6°, ``TILE_DEG`` tiles. An edge is stored in every tile its
   geometry touches, so a tile holds all edges incident to its nodes (A* expands a node once its
   tile is loaded) and all edges passing through it (snapping). Binary, varint + zigzag deltas,
   gzip. Format documented in ``encode_tile``; decoder for tests in ``decode_tile`` and in
   ``src/ownroute/graphcodec.ts``.
6. **Format 2 (DECISIONS.md 82):** per edge also the kind of way (swissTLM3D ``objektart``) and
   the surface (``belagsart``) as runs along the edge – an edge (merged by category) may change
   from cart track to path, so the runs keep the topology and the edge ids of format 1 – and the
   gradient: the steepest 50-m window (sliding, every 10 m) and a class per ≈ 50-m window,
   computed from the full-resolution heights of the 3D lines. Missing values stay 0 =
   "ungeprüft"; nothing is guessed.

Run: ``.venv/bin/python -m pipeline.trailgraph`` (≈ minutes, see the log). Output
``data/trailgraph/`` (index.json, targets.json, t/<x>_<y>.bin.gz).
"""

from __future__ import annotations

import bisect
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
from .elevation import climb
from .trail_network import CATEGORIES, TLM_DIR, fetch

GRAPH_FORMAT = 2  # bump when the tile layout changes (client checks it); decoders read 1 and 2
READ_FORMATS = (1, 2)
SNAP_M = 1.0
SNAP_DZ_M = 3.0
SIMPLIFY_XY_M = 3.0
SIMPLIFY_Z_M = 2.0
RESAMPLE_M = 10.0
QUANT = 1_000_000  # 1e-6 degree units
TILE_DEG = 0.1
TILE_Q = round(TILE_DEG * QUANT)
FLAG_KLETTER = 4  # bit 2 of the attribute byte ("Gesicherte Kletterpartie")
ORIGIN_SHIFT = 5  # bits 5–6 of the kind byte: origin of the section (wayengine.py, DECISIONS.md 108)
OUT_DIR = DATA / "trailgraph"
MAGIC = b"WRG1"

# Kind of way (swissTLM3D ``objektart``), 3 bits; 0 = ungeprüft (no value / format 1)
WAY_UNCHECKED, WAY_PFAD, WAY_FAHRWEG, WAY_STRASSE, WAY_SPUR, WAY_PLATZ, WAY_VERBINDUNG = range(7)
WAY_KEYS = ("ungeprueft", "pfad", "fahrweg", "strasse", "wegspur", "platz", "verbindung")


def way_code(objektart: str | None) -> int:
    """swissTLM3D ``objektart`` → kind code. "1m Weg" = Fussweg/Pfad, "2m Weg" = Fahrweg (cart
    track), "3m … 10m Strasse" and motorway ramps = Strasse, "Markierte Spur" = Wegspur."""
    if not objektart:
        return WAY_UNCHECKED
    if objektart == "1m Weg":
        return WAY_PFAD
    if objektart == "2m Weg":
        return WAY_FAHRWEG
    if objektart.endswith("Strasse") or objektart in ("Ausfahrt", "Einfahrt"):
        return WAY_STRASSE
    if objektart == "Markierte Spur":
        return WAY_SPUR
    if objektart == "Platz":
        return WAY_PLATZ
    if objektart == "Verbindung":
        return WAY_VERBINDUNG
    return WAY_UNCHECKED


# Surface (swissTLM3D ``belagsart``), 2 bits at bit 3; 0 = ungeprüft ("k_W" = keine Wertangabe)
SURF_UNCHECKED, SURF_HART, SURF_NATUR = 0, 1, 2
SURF_KEYS = ("ungeprueft", "hart", "natur")
SURF_SHIFT = 3


def surface_code(belagsart: str | None) -> int:
    return {"Hart": SURF_HART, "Natur": SURF_NATUR}.get(belagsart or "", SURF_UNCHECKED)


def kind_of(objektart: str | None, belagsart: str | None) -> int:
    return way_code(objektart) | surface_code(belagsart) << SURF_SHIFT


# Gradient classes (absolute %, own classes like the click info of DECISIONS.md 78); 0 = ungeprüft
GRADE_WINDOW_M = 50.0
GRADE_MIN_M = 20.0  # shorter edges: no gradient (too few metres for a meaningful value)
GRADE_STEP_M = 10.0
GRADE_LIMITS = (5.0, 15.0, 25.0, 40.0)
GRADE_KEYS = ("ungeprueft", "flach", "maessig", "steil", "sehr_steil", "extrem")


def grade_class(pct: float) -> int:
    a = abs(pct)
    for i, lim in enumerate(GRADE_LIMITS):
        if a < lim:
            return i + 1
    return 5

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
    kind: int = 0  # way code | surface code << SURF_SHIFT (format 2), 0 = ungeprüft


def read_lines(gpkg: Path) -> tuple[list[Line], dict]:
    con = sqlite3.connect(f"file:{gpkg}?mode=ro", uri=True)
    table, col = con.execute("select table_name, column_name from gpkg_geometry_columns").fetchone()
    out: list[Line] = []
    stats = {"rows": 0, "ferries": 0, "no_category": 0, "kletter": 0}
    cols = {r[1] for r in con.execute(f'pragma table_info("{table}")')}
    belag = "belagsart" if "belagsart" in cols else "NULL"
    q = (f'select "{col}", wanderwege, objektart, verkehrsbeschraenkung, {belag} '
         f'from "{table}"')
    for blob, cat, objektart, vb, bel in con.execute(q):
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
                out.append(Line(pts, attr, kind_of(objektart, bel)))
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
    lines: list[Line],
    roots: list[int],
    tol: float = SNAP_M,
    dz: float = SNAP_DZ_M,
    tie_ends: set[int] | frozenset[int] = frozenset(),
) -> tuple[list[Line], int]:
    """Dangling ends (cluster of size 1) lying on the interior of another line: split that line at
    the touching point (the inserted vertex takes the end's exact coordinates). Ends listed in
    ``tie_ends`` (unsigned paths tied onto a signed line, DECISIONS.md 101) split the line even when
    several of them meet at that point. Returns the new line list and the number of splits."""
    size: dict[int, int] = {}
    for r in roots:
        size[r] = size.get(r, 0) + 1
    cell = 10.0
    dangling: dict[tuple[int, int], list[int]] = {}
    for e, r in enumerate(roots):
        if size[r] == 1 or e in tie_ends:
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
                    out.append(Line(cur, line.attr, line.kind))
                    n_split += 1
                cur = [p]
                ci += 1
            nxt = line.pts[vi + 1]
            if nxt[:2] != cur[-1][:2]:
                cur.append(nxt)
        if len(cur) >= 2:
            out.append(Line(cur, line.attr, line.kind))
    return out, n_split


TIE_MAX_M = 15.0  # an unsigned path end is tied onto a signed line at most this far away
TIE_FADE_M = 150.0  # DEM → swissTLM3D height offset at a tie fades out over this distance


def tie_pieces(lines: list[Line], pieces: Sequence, max_m: float = TIE_MAX_M,
               origins: Sequence[Sequence[tuple[int, int, int]]] | None = None
               ) -> tuple[set[int], dict]:
    """Append unsigned path pieces (``wildpaths.GraphPiece``) to ``lines``. A piece end flagged
    ``tie_a`` / ``tie_b`` is moved onto the nearest signed line (exact point and swissTLM3D height),
    so ``split_t_junctions`` connects it; the DEM heights of the piece are shifted by the height
    difference at the tie, fading out over ``TIE_FADE_M`` (no step at the junction). Returns the end
    indices (2 * line + side) of the tied ends and statistics.

    ``origins`` (way engine, DECISIONS.md 108): per piece (i0, i1, code) runs over its point
    indices; the piece is then appended as one line per run, the origin code in bits
    ``wayengine.ORIGIN_SHIFT`` of the kind byte (the runs share their boundary points)."""
    cell = 20.0
    want: set[tuple[int, int]] = set()
    for pc in pieces:
        for flag, q in ((pc.tie_a, pc.pts[0]), (pc.tie_b, pc.pts[-1])):
            if flag:
                cx, cy = math.floor(q[0] / cell), math.floor(q[1] / cell)
                for gx in (cx - 1, cx, cx + 1):
                    for gy in (cy - 1, cy, cy + 1):
                        want.add((gx, gy))
    grid: dict[tuple[int, int], list[tuple[int, int]]] = {}
    n_signed = len(lines)
    for li in range(n_signed):
        pts = lines[li].pts
        for vi in range(len(pts) - 1):
            a, b = pts[vi], pts[vi + 1]
            for gx in range(math.floor(min(a[0], b[0]) / cell), math.floor(max(a[0], b[0]) / cell) + 1):
                for gy in range(math.floor(min(a[1], b[1]) / cell),
                                math.floor(max(a[1], b[1]) / cell) + 1):
                    if (gx, gy) in want:
                        grid.setdefault((gx, gy), []).append((li, vi))

    def snap(q: Pt3) -> Pt3 | None:
        cx, cy = math.floor(q[0] / cell), math.floor(q[1] / cell)
        best: tuple[float, Pt3] | None = None
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for li, vi in grid.get((gx, gy), ()):
                    a, b = lines[li].pts[vi], lines[li].pts[vi + 1]
                    d2, t = _proj(q[0], q[1], a, b)
                    if d2 <= max_m * max_m and (best is None or d2 < best[0]):
                        best = (d2, (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]),
                                     a[2] + t * (b[2] - a[2])))
        return None if best is None else best[1]

    tie_ends: set[int] = set()
    stats = {"pieces": len(pieces), "tied": 0, "tie_missed": 0}
    for pi_, pc in enumerate(pieces):
        pts = list(pc.pts)
        cum = [0.0]
        for a, b in itertools.pairwise(pts):
            cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        total = cum[-1] or 1.0
        offs = [0.0, 0.0]
        li = len(lines)
        for side, flag in ((0, pc.tie_a), (1, pc.tie_b)):
            if not flag:
                continue
            i = 0 if side == 0 else len(pts) - 1
            p = snap(pts[i])
            if p is None:
                stats["tie_missed"] += 1
                continue
            offs[side] = p[2] - pts[i][2]
            pts[i] = p
            tie_ends.add(2 * li + side)
            stats["tied"] += 1
        if offs[0] or offs[1]:
            for i in range(1, len(pts) - 1):
                da, db = cum[i], total - cum[i]
                w0 = max(0.0, 1 - da / TIE_FADE_M) if offs[0] else 0.0
                w1 = max(0.0, 1 - db / TIE_FADE_M) if offs[1] else 0.0
                x, y, z = pts[i]
                pts[i] = (x, y, z + offs[0] * w0 + offs[1] * w1)
        runs = origins[pi_] if origins is not None and origins[pi_] else [(0, len(pts) - 1, -1)]
        if len(runs) > 1:
            made: list[int] = []
            for i0, i1, code in runs:
                sub = [q for i, q in enumerate(pts[i0 : i1 + 1])
                       if i == 0 or q[:2] != pts[i0 + i - 1][:2]]
                if len(sub) >= 2:
                    made.append(len(lines))
                    lines.append(Line(sub, pc.attr, pc.kind | code << ORIGIN_SHIFT))
            had_a, had_b = 2 * li in tie_ends, 2 * li + 1 in tie_ends
            tie_ends.difference_update({2 * li, 2 * li + 1})
            if made and had_a:
                tie_ends.add(2 * made[0])
            if made and had_b:
                tie_ends.add(2 * made[-1] + 1)
            continue
        code = runs[0][2]
        pts = [q for i, q in enumerate(pts) if i == 0 or q[:2] != pts[i - 1][:2]]
        if len(pts) >= 2:
            lines.append(Line(pts, pc.attr, pc.kind | (code << ORIGIN_SHIFT if code > 0 else 0)))
        else:
            tie_ends.difference_update({2 * li, 2 * li + 1})
    return tie_ends, stats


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
    # format 2: (metres, kind) along the edge from node a; gradient (see grade_figures)
    runs: list[tuple[float, int]] = field(default_factory=list)
    grade_max_pct: float | None = None
    grade_win: list[int] = field(default_factory=list)


@dataclass
class Graph:
    nodes: list[Pt3]
    edges: list[Edge]
    stats: dict


def build_graph(
    lines: Sequence[Line],
    tol: float = SNAP_M,
    dz: float = SNAP_DZ_M,
    tie_ends: set[int] | frozenset[int] = frozenset(),
) -> Graph:
    """Nodes from clustered line ends (with T-junction splits), edges merged through degree-2
    nodes with the same attributes."""
    roots, st1 = cluster_ends(lines, tol, dz)
    lines2, n_split = split_t_junctions(list(lines), roots, tol, dz, tie_ends)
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

    def plen(line: Line) -> float:
        return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in itertools.pairwise(line.pts))

    def add_run(runs: list[tuple[float, int]], line: Line) -> None:
        m = plen(line)
        if runs and runs[-1][1] == line.kind:
            runs[-1] = (runs[-1][0] + m, line.kind)
        else:
            runs.append((m, line.kind))

    def walk(start: int, pi: int, side: int) -> None:
        pts = oriented(pi, side)
        attr = pieces[pi][2].attr
        runs: list[tuple[float, int]] = []
        add_run(runs, pieces[pi][2])
        visited[pi] = True
        cur = pieces[pi][1] if side == 0 else pieces[pi][0]
        while through(cur) and cur != start:
            (p1, s1), (p2, s2) = adj[cur]
            nxt, ns = (p2, s2) if p1 == pi else (p1, s1)
            if visited[nxt]:
                break
            visited[nxt] = True
            more = oriented(nxt, ns)
            add_run(runs, pieces[nxt][2])
            pts[-1] = nodes[cur]
            pts.extend(more[1:])
            pi = nxt
            cur = pieces[pi][1] if ns == 0 else pieces[pi][0]
        pts[0] = nodes[start]
        pts[-1] = nodes[cur]
        edges.append(Edge(start, cur, pts, attr, runs=runs))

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
    z = ele  # swissTLM3D heights, unsmoothed; 20-m rule of the catalogue (DECISIONS Nr. 109)
    e.t_fwd_s = round(duration.hiking_time_h(dist, z) * 3600)
    L = dist[-1]
    e.t_bwd_s = round(duration.hiking_time_h([L - d for d in reversed(dist)], z[::-1]) * 3600)
    up, down = climb(dist, z)
    e.up_m, e.down_m = round(up), round(down)
    grade_figures(e)


def _cum(pts: Sequence[Pt3]) -> list[float]:
    out = [0.0]
    for a, b in itertools.pairwise(pts):
        out.append(out[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    return out


def _height_at(cum: Sequence[float], pts: Sequence[Pt3], s: float) -> float:
    if s <= 0:
        return pts[0][2]
    if s >= cum[-1]:
        return pts[-1][2]
    hi = bisect.bisect_right(cum, s)
    lo = hi - 1
    t = (s - cum[lo]) / ((cum[hi] - cum[lo]) or 1.0)
    return pts[lo][2] + t * (pts[hi][2] - pts[lo][2])


def grade_figures(e: Edge) -> None:
    """Gradient from the full-resolution heights (swissTLM3D 3D lines, raw – not smoothed):

    - ``grade_max_pct``: steepest 50-m window, sliding every 10 m (edges 20–50 m: whole edge);
    - ``grade_win``: a class per window, the edge cut into n = round(L / 50) equal windows
      (≈ 50 m each, 25–75 m); the class of a window = its mean gradient.

    Edges shorter than 20 m: no value (``None`` / class 0 = ungeprüft), as are missing heights."""
    pts = e.pts
    cum = _cum(pts)
    L = cum[-1]
    if L < GRADE_MIN_M or any(math.isnan(p[2]) for p in pts):
        e.grade_max_pct, e.grade_win = None, [0]
        return
    w = min(GRADE_WINDOW_M, L)
    best = 0.0
    s = 0.0
    while True:
        a = min(s, L - w)
        g = abs(_height_at(cum, pts, a + w) - _height_at(cum, pts, a)) / w * 100
        best = max(best, g)
        if a >= L - w:
            break
        s += GRADE_STEP_M
    e.grade_max_pct = best
    n = max(1, round(L / GRADE_WINDOW_M))
    step = L / n
    hs = [_height_at(cum, pts, k * step) for k in range(n + 1)]
    e.grade_win = [grade_class((hs[k + 1] - hs[k]) / step * 100) for k in range(n)]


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
    # format 2: (length dm, kind) runs from node a (sum = length_dm); steepest 50 m in 0.1 %
    # + 1 (0 = ungeprüft); class per ≈ 50-m window (0 = ungeprüft)
    runs: list[tuple[int, int]] = field(default_factory=list)
    grade_max: int = 0
    grade_win: list[int] = field(default_factory=list)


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


def _rle(classes: Sequence[int]) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for c in classes:
        if out and out[-1][1] == c:
            out[-1] = (out[-1][0] + 1, c)
        else:
            out.append((1, c))
    return out


def encode_tile(tx: int, ty: int, edges: Iterable[QEdge], fmt: int = GRAPH_FORMAT) -> bytes:
    """Tile layout (all integers unsigned LEB128 varints; "z" = zigzag-encoded signed):

    ``"WRG1"``, format, tx, ty, edge count, then per edge (sorted by id):
    id − previous id, node a, node b, attribute byte, component, length [dm], time forward [s],
    time backward [s], ascent [m], descent [m], vertex count n, then n × (z lon, z lat, z height dm)
    — the first vertex relative to the tile origin (tx·0.1°, ty·0.1°) and 0 m, the others relative
    to the previous vertex. Coordinates in 1e-6°.

    Format 2 appends per edge (after the vertices):
    run count r, r × (length [dm], kind byte: bits 0–2 kind of way ``WAY_*``, bits 3–4 surface
    ``SURF_*``) from node a; steepest 50 m [0.1 %] + 1 (0 = ungeprüft); window-run count w,
    w × (windows << 3 | gradient class) – the edge cut into ``sum(windows)`` equal windows.
    """
    if fmt not in READ_FORMATS:
        raise ValueError(f"Kachelformat {fmt} unbekannt")
    out = bytearray(MAGIC)
    es = sorted(edges, key=lambda e: e.id)
    for v in (fmt, tx, ty, len(es)):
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
        if fmt >= 2:
            runs = e.runs or [(e.length_dm, 0)]
            _varint(out, len(runs))
            for m, k in runs:
                _varint(out, m)
                out.append(k)
            _varint(out, e.grade_max)
            wr = _rle(e.grade_win or [0])
            _varint(out, len(wr))
            for cnt, c in wr:
                _varint(out, cnt << 3 | c)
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
    if fmt not in READ_FORMATS:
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
        q = QEdge(eid, a, b, attr, comp, length, tf, tb, up, down, lon, lat, z)
        if fmt >= 2:
            for _ in range(rd()):
                m = rd()
                q.runs.append((m, data[pos]))
                pos += 1
            q.grade_max = rd()
            for _ in range(rd()):
                v = rd()
                q.grade_win += [v & 7] * (v >> 3)
        out.append(q)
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
        length_dm = round(e.length_m * 10)
        gmax = 0 if e.grade_max_pct is None else round(e.grade_max_pct * 10) + 1
        out.append(QEdge(0, new_id[e.a], new_id[e.b], e.attr, comps[e.a], length_dm,
                         e.t_fwd_s, e.t_bwd_s, e.up_m, e.down_m, lon, lat, z, ei,
                         runs=quantise_runs(e.runs, length_dm), grade_max=gmax,
                         grade_win=list(e.grade_win) or [0]))
    out.sort(key=lambda q: (min(q.a, q.b), max(q.a, q.b), q.lon[1] if len(q.lon) > 2 else 0))
    for i, q in enumerate(out):
        q.id = i
        graph.edges[q.src].qid = i
    return out


def quantise_runs(runs: Sequence[tuple[float, int]], length_dm: int) -> list[tuple[int, int]]:
    """(metres, kind) runs → (dm, kind), scaled so the lengths add up to ``length_dm`` exactly
    (piece lengths and the edge length differ by the snapped end points only); empty runs
    dropped, neighbours of the same kind merged."""
    total = sum(m for m, _ in runs)
    if not runs or total <= 0:
        return [(length_dm, runs[0][1] if runs else 0)]
    out: list[tuple[int, int]] = []
    acc = 0.0
    prev = 0
    for m, k in runs:
        acc += m
        end = round(length_dm * acc / total)
        if end <= prev:
            continue
        if out and out[-1][1] == k:
            out[-1] = (out[-1][0] + end - prev, k)
        else:
            out.append((end - prev, k))
        prev = end
    if not out:
        return [(length_dm, max(runs, key=lambda r: r[0])[1])]
    out[-1] = (out[-1][0] + length_dm - prev, out[-1][1])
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


def build(
    out_dir: Path = OUT_DIR, tlm_dir: Path = TLM_DIR, targets: bool = True, wild: bool = True,
    tlm: bool = True,
) -> dict:
    t0 = time.time()
    meta = fetch(tlm_dir)
    lines, rstats = read_lines(tlm_dir / meta["gpkg"])
    nv = sum(len(ln.pts) for ln in lines)
    _log(f"  gelesen: {len(lines)} Linien, {nv} Punkte, {rstats} ({time.time() - t0:.0f}s)")
    tie_ends: set[int] = set()
    wild_info: dict | None = None
    if wild:
        # unsigned paths from OSM (DECISIONS.md 101): category 3, tied onto the signed lines
        from . import wildpaths as wp
        from .osm_extract import pbf_checksum, pbf_timestamp

        pieces, wstats = wp.cached_graph_pieces(pbf_checksum(), wp.network_near())
        origins = None
        tlm_pieces: list = []
        merge_info: dict | None = None
        if tlm:
            # way engine stage 1 (DECISIONS.md 108): origin per OSM section, swissTLM3D-only ways
            from . import wayengine as we

            origins, tlm_pieces, merge_info = we.merge(lines, pieces, pbf_checksum())
        tie_ends, tstats = tie_pieces(lines, pieces, origins=origins)
        del pieces, origins
        if tlm_pieces:
            tie2, t2 = tie_pieces(lines, tlm_pieces)
            tie_ends |= tie2
            tstats["tlm_pieces"] = t2["pieces"]
            tstats["tlm_tied"] = t2["tied"]
            tstats["tlm_tie_missed"] = t2["tie_missed"]
            del tlm_pieces
        wild_info = {
            "name": "OpenStreetMap (Geofabrik-Auszug Schweiz)",
            "osm_timestamp": pbf_timestamp(),
            "attribution": "© OpenStreetMap-Mitwirkende (ODbL)",
            "heights": wp.DEM_ATTR + f", Zoom {wp.DEM_Z}",
            "rules": {"on_net_m": wp.ON_NET_M, "parallel_m": wp.PARALLEL_M,
                      "min_off_m": wp.MIN_OFF_M, "tie_max_m": TIE_MAX_M,
                      "tie_fade_m": TIE_FADE_M},
            "stats": {**{k: (round(v) if isinstance(v, float) else v)
                         for k, v in wstats.items()}, **tstats},
            "merge": merge_info,
        }
        _log(f"  nicht signalisiert (OSM): {tstats} ({time.time() - t0:.0f}s)")
    graph = build_graph(lines, tie_ends=tie_ends)
    del lines
    _log(f"  Graph: {len(graph.nodes)} Knoten, {len(graph.edges)} Kanten, {graph.stats} "
         f"({time.time() - t0:.0f}s)")
    comps = components(len(graph.nodes), graph.edges)
    if wild:
        # unsigned fragments not linked to any signed line: unreachable from the network, so the
        # planner must not snap there ("nicht verbunden"); they stay on the map (base tiles)
        signed_comp = {comps[e.a] for e in graph.edges if e.attr & 3 != 3}
        keep = [e for e in graph.edges if comps[e.a] in signed_comp]
        dropped_km = sum(
            math.hypot(q[0] - p[0], q[1] - p[1])
            for e in graph.edges if comps[e.a] not in signed_comp
            for p, q in itertools.pairwise(e.pts)
        ) / 1000
        used = sorted({e.a for e in keep} | {e.b for e in keep})
        remap = {old: new for new, old in enumerate(used)}
        for e in keep:
            e.a, e.b = remap[e.a], remap[e.b]
        graph = Graph([graph.nodes[i] for i in used], keep, graph.stats)
        comps = components(len(graph.nodes), graph.edges)
        if wild_info is not None:
            wild_info["stats"]["fragments_dropped_km"] = round(dropped_km)
        _log(f"  ohne Anschluss ans signalisierte Netz entfernt: {dropped_km:.0f} km")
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
    cat_km = [0.0, 0.0, 0.0, 0.0]
    way_km = [0.0] * len(WAY_KEYS)
    surf_km = [0.0] * len(SURF_KEYS)
    grade_km = [0.0] * len(GRADE_KEYS)
    origin_km = [0.0] * 4
    for e in graph.edges:
        cat_km[e.attr & 3] += e.length_m / 1000
        run_m = sum(m for m, _ in e.runs) or 1.0
        for m, k in e.runs:
            way_km[k & 7] += e.length_m * m / run_m / 1000
            origin_km[(k >> ORIGIN_SHIFT) & 3] += e.length_m * m / run_m / 1000
            surf_km[(k >> SURF_SHIFT) & 3] += e.length_m * m / run_m / 1000
        for c in e.grade_win:
            grade_km[c] += e.length_m / len(e.grade_win) / 1000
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
        "unsigned": wild_info,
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
        "km": {k: round(v) for k, v in zip(
            ("wanderweg", "bergwanderweg", "alpinwanderweg", "nicht_signalisiert"), cat_km,
            strict=True)},
        "km_way": {k: round(v) for k, v in zip(WAY_KEYS, way_km, strict=True)},
        "km_surface": {k: round(v) for k, v in zip(SURF_KEYS, surf_km, strict=True)},
        "km_origin": {k: round(v) for k, v in zip(
            ("signalisiert", "nur_osm", "nur_swisstlm3d", "osm_und_swisstlm3d"), origin_km,
            strict=True)},
        "km_grade": {k: round(v) for k, v in zip(GRADE_KEYS, grade_km, strict=True)},
        "grade_rules": {"window_m": GRADE_WINDOW_M, "min_m": GRADE_MIN_M,
                        "limits_pct": list(GRADE_LIMITS)},
        "bytes_total": total,
        "tiles": sizes,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    _log(f"  Herkunft km: {index['km_origin']}")
    _log(f"  Wegart km: {index['km_way']}; Belag km: {index['km_surface']}; "
         f"Steigung km: {index['km_grade']}")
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
    build(targets="--no-targets" not in argv, wild="--no-wild" not in argv,
          tlm="--no-tlm" not in argv)


if __name__ == "__main__":
    main(sys.argv[1:])
