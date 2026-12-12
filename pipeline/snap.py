"""Snap the catalogue routes onto the official hiking network (swissTLM3D graph), DECISIONS.md 72.

The drawn line of a route should lie exactly on the path of the map and show its category
(Wanderweg / Bergwanderweg / Alpinwanderweg). This step re-uses the routable graph of
``pipeline/trailgraph.py`` (``data/trailgraph/t/*.bin.gz``, DECISIONS.md 70) and matches every
walked track onto it:

1. **Samples** every ``STEP_M`` along the walked track (LV95 metres; segments of a
   MultiLineString stay separate – a gap in the source stays a gap).
2. **Candidates:** per sample the nearest point of every graph edge within ``RADIUS_M``.
3. **Map matching along the graph** (hidden Markov model, Viterbi): the cost of a candidate is its
   distance to the sample (Gaussian, ``SIGMA_M``), the cost of a transition is the difference
   between the distance *on the network* (bounded Dijkstra) and the distance along the track
   (``BETA_M``). A transition whose network distance is much longer than the track distance
   (``1.5 × + DETOUR_M``) is not allowed: the chain breaks instead of inventing a detour.
4. **Runs:** a matched run shorter than ``MIN_RUN_M`` (a crossing of a signposted path while the
   track is elsewhere) does not count. Two runs separated by at most ``BRIDGE_M`` of track are
   joined only if the network path between them is about as long as the track
   (``≤ 1.3 × + 20 m``).
5. **Unmatched stretches** keep the original track geometry and are flagged (``c = -1``,
   "nicht auf dem Wanderwegnetz – ungeprüft"). Never a straight line across a gap: the only added
   pieces are the ≤ ``RADIUS_M`` steps between a track point and its snapped position.

Outputs (``python -m pipeline.snap``):

* ``data/tracks/<id>.geojson`` – property ``snapped``: share on the network, km per category and
  per kind of way, and the pieces to draw the selected route (each stretch of network once, in
  walking order).
* ``data/overview-fine.geojson`` / ``data/overview-coarse.geojson`` – the overview map: every
  stretch of network used by any route **once**, with the list of routes on it (``g`` → top-level
  ``groups`` → ``routes``); coarse = Douglas–Peucker ``COARSE_TOL_M`` for zoom < 10. No segment
  longer than ``MAX_SEG_M`` is created by the simplification.

**Kind of way** (DECISIONS.md 85): graph format 2 stores the swissTLM3D ``objektart`` as runs along
each edge (Pfad, Fahrweg, Strasse, Wegspur, …, DECISIONS.md 82). When the covered intervals of an
edge are drawn, they are cut at those runs and every piece carries ``w`` = ``WAY_*`` code (omitted
when unknown, e.g. graph format 1) – the client draws Pfad dashed, Fahrweg solid, Strasse hollow,
Wegspur dotted. The matching itself is unchanged (cache stays valid).

Results are cached per route (``pipeline/cache/tlm/snap_results.json.gz``, key = track geometry +
graph version + ``SNAP_ALGO``): only changed routes are matched again.
"""

from __future__ import annotations

import heapq
import itertools
import json
import math
import sys
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from pyproj import Transformer

from .config import DATA, TRACKS
from .trail_network import CAT_KEYS, TLM_DIR, ResultCache
from .trailgraph import FLAG_KLETTER, QUANT, WAY_KEYS, decode_tile
from .trailgraph import OUT_DIR as GRAPH_DIR

SNAP_ALGO = 1  # bump when the matching rules change (invalidates the cache)
STEP_M = 15.0
RADIUS_M = 20.0
SIGMA_M = 8.0
BETA_M = 10.0
DETOUR_M = 30.0
MIN_RUN_M = 45.0
BRIDGE_M = 60.0
TREE_M = 250.0  # bounded Dijkstra radius (covers the longest allowed transition)
MAX_CANDS = 6
CELL_M = 100.0
MAX_SEG_M = 300.0
DP_MAX_SEG_M = 280.0  # margin for the rounding of the output coordinates
COARSE_TOL_M = 20.0
END_M = 0.5
ND = 5  # decimals of the output coordinates (~1 m)

OVERVIEW_FINE = DATA / "overview-fine.geojson"
OVERVIEW_COARSE = DATA / "overview-coarse.geojson"
SNAP_CACHE = TLM_DIR / "snap_results.json.gz"

_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)
_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)

Interval = tuple[int, float, float]  # edge id, from, to (metres along the edge; from > to = reverse)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- network


@dataclass
class NetEdge:
    id: int
    a: int
    b: int
    attr: int
    xs: list[float]  # LV95
    ys: list[float]
    lon: list[float]
    lat: list[float]
    cum: list[float] = field(default_factory=list)
    # kind of way along the edge from node a: (end position in m along ``cum``, WAY_* code);
    # empty = unknown (graph format 1)
    ways: list[tuple[float, int]] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.cum:
            c = [0.0]
            for i in range(1, len(self.xs)):
                c.append(c[-1] + math.hypot(self.xs[i] - self.xs[i - 1], self.ys[i] - self.ys[i - 1]))
            self.cum = c

    def set_runs(self, runs: Sequence[tuple[float, int]]) -> None:
        """(length, kind byte) runs from node a – lengths in any unit, scaled onto ``cum`` (the
        graph stores dm of the swissTLM3D length; the quantised geometry differs by centimetres)."""
        total = sum(m for m, _ in runs)
        self.ways = []
        if total <= 0:
            return
        acc = 0.0
        for m, kind in runs:
            acc += m
            way = kind & 7
            end = self.length * acc / total
            if self.ways and self.ways[-1][1] == way:
                self.ways[-1] = (end, way)
            else:
                self.ways.append((end, way))
        self.ways[-1] = (self.length, self.ways[-1][1])

    def way_parts(self, s1: float, s2: float) -> list[tuple[float, float, int]]:
        """[s1, s2] (s1 > s2 = against the edge) cut where the kind of way changes, in the same
        direction: (from, to, WAY_* code); 0 = unknown."""
        lo, hi = min(s1, s2), max(s1, s2)
        if not self.ways:
            parts = [(lo, hi, 0)]
        else:
            parts, cur, start = [], lo, 0.0
            for end, way in self.ways:
                a, b = max(cur, start), min(hi, end)
                if b - a > 0.01:
                    parts.append((a, b, way))
                    cur = b
                start = end
                if end >= hi:
                    break
            if not parts:
                parts = [(lo, hi, self.way_at((lo + hi) / 2))]
            # rounding: no slivers at the ends, pieces under END_M go to their neighbour
            parts[0] = (lo, parts[0][1], parts[0][2])
            parts[-1] = (parts[-1][0], hi, parts[-1][2])
            merged: list[tuple[float, float, int]] = []
            for a, b, w in parts:
                if merged and (b - a < END_M or merged[-1][2] == w):
                    merged[-1] = (merged[-1][0], b, merged[-1][2])
                elif merged and merged[-1][1] - merged[-1][0] < END_M:
                    merged[-1] = (merged[-1][0], b, w)
                else:
                    merged.append((a, b, w))
            parts = merged
        return parts if s1 <= s2 else [(b, a, w) for a, b, w in reversed(parts)]

    def way_at(self, pos: float) -> int:
        for end, way in self.ways:
            if pos <= end:
                return way
        return self.ways[-1][1] if self.ways else 0

    @property
    def length(self) -> float:
        return self.cum[-1]

    @property
    def cat(self) -> int:
        return self.attr & 3

    @property
    def kletter(self) -> bool:
        return bool(self.attr & FLAG_KLETTER)


class Net:
    """swissTLM3D graph in LV95 with a grid index over the edge segments and cached bounded
    shortest-path trees."""

    def __init__(self, edges: Iterable[NetEdge], version: str = "test") -> None:
        self.version = version
        self.edges: dict[int, NetEdge] = {e.id: e for e in edges}
        self.adj: dict[int, list[int]] = {}
        self.grid: dict[tuple[int, int], list[tuple[int, int]]] = {}
        for e in self.edges.values():
            self.adj.setdefault(e.a, []).append(e.id)
            if e.b != e.a:
                self.adj.setdefault(e.b, []).append(e.id)
            for i in range(len(e.xs) - 1):
                x0, x1 = sorted((e.xs[i], e.xs[i + 1]))
                y0, y1 = sorted((e.ys[i], e.ys[i + 1]))
                for gx in range(math.floor(x0 / CELL_M), math.floor(x1 / CELL_M) + 1):
                    for gy in range(math.floor(y0 / CELL_M), math.floor(y1 / CELL_M) + 1):
                        self.grid.setdefault((gx, gy), []).append((e.id, i))
        self._trees: dict[int, tuple[dict[int, float], dict[int, tuple[int, int]]]] = {}

    @classmethod
    def from_lv95(cls, rows: Sequence[tuple], version: str = "test") -> Net:
        """Edges (id, node a, node b, attr, LV95 points[, (metres, kind) runs]) – for tests."""
        out = []
        for eid, a, b, attr, pts, *rest in rows:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            lon, lat = _TO_WGS.transform(xs, ys)
            e = NetEdge(eid, a, b, attr, xs, ys, list(lon), list(lat))
            if rest and rest[0]:
                e.set_runs(rest[0])
            out.append(e)
        return cls(out, version)

    @classmethod
    def from_tiles(cls, graph_dir: Path = GRAPH_DIR) -> Net:
        index = json.loads((graph_dir / "index.json").read_text(encoding="utf-8"))
        raw: dict[int, tuple] = {}
        for p in sorted((graph_dir / "t").glob("*.bin.gz")):
            for q in decode_tile(p.read_bytes())[2]:
                raw.setdefault(q.id, (q.a, q.b, q.attr, q.lon, q.lat, q.runs))
        flat_lon = [v / QUANT for r in raw.values() for v in r[3]]
        flat_lat = [v / QUANT for r in raw.values() for v in r[4]]
        xs, ys = _TO_LV95.transform(flat_lon, flat_lat)
        edges, k = [], 0
        for eid, (a, b, attr, lon, _lat, runs) in raw.items():
            n = len(lon)
            e = NetEdge(eid, a, b, attr, list(xs[k:k + n]), list(ys[k:k + n]),
                        flat_lon[k:k + n], flat_lat[k:k + n])
            if runs:
                e.set_runs(runs)
            edges.append(e)
            k += n
        src = index.get("source", {})
        version = f"{index.get('built')}/{(src.get('sha256') or '')[:12]}/{index.get('edges')}"
        return cls(edges, version)

    # --- geometry

    def candidates(self, x: float, y: float, r: float = RADIUS_M) -> list[tuple[float, int, float]]:
        """(distance, edge id, position along the edge) – the nearest point of each edge ≤ r."""
        best: dict[int, tuple[float, float]] = {}
        cx, cy = math.floor(x / CELL_M), math.floor(y / CELL_M)
        rc = math.ceil(r / CELL_M)
        r2 = r * r
        for gx in range(cx - rc, cx + rc + 1):
            for gy in range(cy - rc, cy + rc + 1):
                for eid, i in self.grid.get((gx, gy), ()):
                    e = self.edges[eid]
                    ax, ay, bx, by = e.xs[i], e.ys[i], e.xs[i + 1], e.ys[i + 1]
                    dx, dy = bx - ax, by - ay
                    ll = dx * dx + dy * dy
                    t = 0.0 if ll == 0 else max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / ll))
                    px, py = ax + t * dx, ay + t * dy
                    d2 = (x - px) ** 2 + (y - py) ** 2
                    if d2 <= r2 and (eid not in best or d2 < best[eid][0]):
                        best[eid] = (d2, e.cum[i] + t * (e.cum[i + 1] - e.cum[i]))
        out = sorted((math.sqrt(d2), eid, _clamp_end(pos, self.edges[eid].length))
                     for eid, (d2, pos) in best.items())
        return out[:MAX_CANDS]

    def point(self, eid: int, pos: float) -> tuple[float, float, float, float]:
        """(x, y, lon, lat) at ``pos`` metres along the edge."""
        e = self.edges[eid]
        i = _seg_index(e.cum, pos)
        seg = e.cum[i + 1] - e.cum[i]
        t = 0.0 if seg <= 0 else (pos - e.cum[i]) / seg
        return (e.xs[i] + t * (e.xs[i + 1] - e.xs[i]), e.ys[i] + t * (e.ys[i + 1] - e.ys[i]),
                e.lon[i] + t * (e.lon[i + 1] - e.lon[i]), e.lat[i] + t * (e.lat[i + 1] - e.lat[i]))

    def cut(self, eid: int, s1: float, s2: float) -> list[tuple[float, float]]:
        """WGS84 geometry of the edge between s1 and s2 (reversed when s1 > s2)."""
        e = self.edges[eid]
        lo, hi = min(s1, s2), max(s1, s2)
        pts = [self.point(eid, lo)[2:]]
        pts += [(e.lon[i], e.lat[i]) for i in range(len(e.cum)) if lo < e.cum[i] < hi]
        pts.append(self.point(eid, hi)[2:])
        return pts if s1 <= s2 else pts[::-1]

    # --- graph

    def tree(self, node: int, limit: float = TREE_M) -> tuple[dict[int, float],
                                                              dict[int, tuple[int, int]]]:
        """Bounded Dijkstra from ``node``: distances and predecessor (node, edge)."""
        hit = self._trees.get(node)
        if hit is not None:
            return hit
        dist = {node: 0.0}
        pred: dict[int, tuple[int, int]] = {}
        heap = [(0.0, node)]
        while heap:
            d, u = heapq.heappop(heap)
            if d > dist.get(u, math.inf):
                continue
            for eid in self.adj.get(u, ()):
                e = self.edges[eid]
                v = e.b if e.a == u else e.a
                nd = d + e.length
                if nd <= limit and nd < dist.get(v, math.inf):
                    dist[v] = nd
                    pred[v] = (u, eid)
                    heapq.heappush(heap, (nd, v))
        self._trees[node] = (dist, pred)
        return dist, pred

    def path(self, c1: tuple[int, float], c2: tuple[int, float], limit: float
             ) -> tuple[float, list[Interval]] | None:
        """Shortest way on the network from candidate c1 (edge, pos) to c2, at most ``limit``."""
        e1, s1 = c1
        e2, s2 = c2
        best: tuple[float, list[Interval]] | None = None
        if e1 == e2 and abs(s2 - s1) <= limit:
            best = (abs(s2 - s1), [(e1, s1, s2)])
        E1, E2 = self.edges[e1], self.edges[e2]
        for u, d1, end1 in ((E1.a, s1, 0.0), (E1.b, E1.length - s1, E1.length)):
            if d1 > limit or (best and d1 >= best[0]):
                continue
            dist, pred = self.tree(u)
            for v, d2, end2 in ((E2.a, s2, 0.0), (E2.b, E2.length - s2, E2.length)):
                if v not in dist:
                    continue
                tot = d1 + dist[v] + d2
                if tot > limit or (best and tot >= best[0]):
                    continue
                mid: list[Interval] = []
                n = v
                while n != u:
                    pn, eid = pred[n]
                    e = self.edges[eid]
                    mid.append((eid, 0.0, e.length) if e.a == pn else (eid, e.length, 0.0))
                    n = pn
                best = (tot, [(e1, s1, end1), *mid[::-1], (e2, end2, s2)])
        return best


def _clamp_end(pos: float, length: float) -> float:
    """Positions within ``END_M`` of a node are the node (projection noise of a few mm would
    otherwise leave slivers between routes)."""
    if pos < END_M:
        return 0.0
    if pos > length - END_M:
        return length
    return pos


def _seg_index(cum: Sequence[float], pos: float) -> int:
    lo, hi = 0, len(cum) - 2
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if cum[mid] <= pos:
            lo = mid
        else:
            hi = mid - 1
    return max(0, lo)


# ---------------------------------------------------------------- matching


@dataclass
class Track:
    """One segment of a walked track: LV95 + WGS84 vertices, cumulative length."""

    xs: list[float]
    ys: list[float]
    lon: list[float]
    lat: list[float]
    cum: list[float]

    @classmethod
    def from_wgs(cls, coords: Sequence[Sequence[float]]) -> Track:
        lon = [c[0] for c in coords]
        lat = [c[1] for c in coords]
        xs, ys = _TO_LV95.transform(lon, lat)
        xs, ys = list(xs), list(ys)
        cum = [0.0]
        for i in range(1, len(xs)):
            cum.append(cum[-1] + math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
        return cls(xs, ys, lon, lat, cum)

    @property
    def length(self) -> float:
        return self.cum[-1]

    def at(self, t: float) -> tuple[float, float, float, float]:
        i = _seg_index(self.cum, t)
        seg = self.cum[i + 1] - self.cum[i] if len(self.cum) > 1 else 0.0
        f = 0.0 if seg <= 0 else (t - self.cum[i]) / seg
        j = min(i + 1, len(self.xs) - 1)
        return (self.xs[i] + f * (self.xs[j] - self.xs[i]), self.ys[i] + f * (self.ys[j] - self.ys[i]),
                self.lon[i] + f * (self.lon[j] - self.lon[i]),
                self.lat[i] + f * (self.lat[j] - self.lat[i]))

    def samples(self, step: float = STEP_M) -> list[float]:
        """Track distances to sample: every vertex (corners, summits, turnarounds) and points at
        most ``step`` apart in between; vertices closer than 2 m to the previous sample are
        skipped."""
        out = [0.0]
        for i in range(1, len(self.cum)):
            a, b = self.cum[i - 1], self.cum[i]
            n = max(1, math.ceil((b - a) / step))
            for k in range(1, n + 1):
                t = a + (b - a) * k / n
                if t - out[-1] >= 2.0:
                    out.append(t)
        if self.length - out[-1] > 1e-6:
            out.append(self.length)
        return out

    def cut(self, t0: float, t1: float) -> list[tuple[float, float]]:
        pts = [self.at(t0)[2:]]
        pts += [(self.lon[i], self.lat[i]) for i in range(len(self.cum)) if t0 < self.cum[i] < t1]
        pts.append(self.at(t1)[2:])
        return pts


@dataclass
class Run:
    t0: float
    t1: float
    first: tuple[int, float]
    last: tuple[int, float]
    intervals: list[Interval]


def _viterbi_runs(net: Net, tr: Track) -> list[Run]:
    ts = tr.samples()
    runs: list[Run] = []
    layers: list[tuple[float, list[tuple[float, int, float]], list[float], list[int]]] = []

    def close() -> None:
        if not layers:
            return
        scores = layers[-1][2]
        k = min(range(len(scores)), key=scores.__getitem__)
        chosen: list[tuple[int, float]] = []
        for li in range(len(layers) - 1, -1, -1):
            _, cands, _, back = layers[li]
            chosen.append((cands[k][1], cands[k][2]))
            k = back[k]
        chosen.reverse()
        ivs: list[Interval] = []
        for i in range(1, len(chosen)):
            dt = layers[i][0] - layers[i - 1][0]
            p = net.path(chosen[i - 1], chosen[i], 1.5 * dt + DETOUR_M)
            if p is None:  # cannot happen: the transition was feasible
                raise RuntimeError("Übergang nicht rekonstruierbar")
            ivs += p[1]
        runs.append(Run(layers[0][0], layers[-1][0], chosen[0], chosen[-1], _merge(ivs)))
        layers.clear()

    for t in ts:
        x, y, _, _ = tr.at(t)
        cands = net.candidates(x, y)
        if not cands:
            close()
            continue
        emit = [d * d / (2 * SIGMA_M * SIGMA_M) for d, _, _ in cands]
        if not layers:
            layers.append((t, cands, emit, [0] * len(cands)))
            continue
        pt, pc, ps, _ = layers[-1]
        dt = t - pt
        limit = 1.5 * dt + DETOUR_M
        scores, back = [], []
        for j, (_, e2, s2) in enumerate(cands):
            best, arg = math.inf, -1
            for i, (_, e1, s1) in enumerate(pc):
                if ps[i] >= best:
                    continue
                p = net.path((e1, s1), (e2, s2), limit)
                if p is None:
                    continue
                c = ps[i] + abs(p[0] - dt) / BETA_M
                if c < best:
                    best, arg = c, i
            scores.append(best + emit[j])
            back.append(arg)
        if all(a < 0 for a in back):
            close()
            layers.append((t, cands, emit, [0] * len(cands)))
            continue
        # unreachable candidates of this layer stay out of the chain
        keep = [j for j in range(len(cands)) if back[j] >= 0]
        layers.append((t, [cands[j] for j in keep], [scores[j] for j in keep],
                       [back[j] for j in keep]))
    close()
    return runs


def _merge(ivs: list[Interval]) -> list[Interval]:
    """Join consecutive pieces of the same edge that continue each other; drop empty ones."""
    out: list[Interval] = []
    for eid, a, b in ivs:
        if abs(a - b) < 0.01:
            continue
        if out and out[-1][0] == eid and abs(out[-1][2] - a) < 0.01 and \
                (out[-1][2] - out[-1][1]) * (b - a) > 0:
            out[-1] = (eid, out[-1][1], b)
        else:
            out.append((eid, a, b))
    return out


@dataclass
class Piece:
    """One stretch of a route in walking order: on the network (intervals) or not (coords)."""

    intervals: list[Interval] | None = None
    coords: list[tuple[float, float]] | None = None
    track_m: float = 0.0


def match_track(net: Net, tr: Track) -> list[Piece]:
    """Matched and unmatched stretches of one track segment, in walking order, covering it whole."""
    runs = [r for r in _viterbi_runs(net, tr) if r.t1 - r.t0 >= MIN_RUN_M]
    joined: list[Run] = []
    for r in runs:
        if joined:
            prev = joined[-1]
            gap = r.t0 - prev.t1
            if gap <= BRIDGE_M:
                p = net.path(prev.last, r.first, 1.3 * gap + 20.0)
                if p is not None:
                    prev.intervals = _merge(prev.intervals + p[1] + r.intervals)
                    prev.t1, prev.last = r.t1, r.last
                    continue
        joined.append(r)
    out: list[Piece] = []
    t = 0.0
    prev_end: tuple[float, float] | None = None
    for r in joined:
        if r.t0 > t + 1e-6:
            coords = tr.cut(t, r.t0)
            if prev_end:
                coords.insert(0, prev_end)
            coords.append(net.point(*r.first)[2:])
            out.append(Piece(coords=coords, track_m=r.t0 - t))
        out.append(Piece(intervals=r.intervals, track_m=r.t1 - r.t0))
        prev_end = net.point(*r.last)[2:]
        t = r.t1
    if tr.length - t > 1e-6 or not joined:
        coords = tr.cut(t, tr.length)
        if prev_end:
            coords.insert(0, prev_end)
        out.append(Piece(coords=coords, track_m=tr.length - t))
    return out


# ---------------------------------------------------------------- per route


def walked_segments(feature: dict) -> list[list[list[float]]]:
    g = feature["properties"].get("walked_geometry") or feature["geometry"]
    return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]


def snap_route(net: Net, segments: Sequence[Sequence[Sequence[float]]]) -> list[Piece]:
    out: list[Piece] = []
    for seg in segments:
        if len(seg) < 2:
            continue
        out += match_track(net, Track.from_wgs(seg))
    return out


def _subtract(covered: list[tuple[float, float]], lo: float, hi: float) -> list[tuple[float, float]]:
    """Parts of [lo, hi] not yet in ``covered`` (sorted, disjoint)."""
    out, cur = [], lo
    for a, b in covered:
        if b <= cur:
            continue
        if a >= hi:
            break
        if a > cur:
            out.append((cur, min(a, hi)))
        cur = max(cur, b)
        if cur >= hi:
            break
    if cur < hi:
        out.append((cur, hi))
    return [(a, b) for a, b in out if b - a > 0.5]


def _add(covered: list[tuple[float, float]], lo: float, hi: float) -> None:
    covered.append((lo, hi))
    covered.sort()
    merged: list[tuple[float, float]] = []
    for a, b in covered:
        if merged and a <= merged[-1][1] + 1e-6:
            merged[-1] = (merged[-1][0], max(merged[-1][1], b))
        else:
            merged.append((a, b))
    covered[:] = merged


def draw_pieces(net: Net, pieces: Sequence[Piece]) -> tuple[list[dict], dict[int, list]]:
    """Lines to draw for one route – every stretch of network once, in walking order – and the
    covered intervals per edge (for the shared overview)."""
    covered: dict[int, list[tuple[float, float]]] = {}
    lines: list[dict] = []

    def emit(style: tuple[int, int, int], coords: list[tuple[float, float]]) -> None:
        if lines and (lines[-1]["c"], lines[-1].get("k", 0), lines[-1].get("w", 0)) == style \
                and _same(lines[-1]["g"][-1], coords[0]):
            lines[-1]["g"] += coords[1:]
            return
        d = {"c": style[0], "g": list(coords)}
        if style[1]:
            d["k"] = 1
        if style[2]:
            d["w"] = style[2]
        lines.append(d)

    for p in pieces:
        if p.coords is not None:
            if len(p.coords) >= 2:
                emit((-1, 0, 0), p.coords)
            continue
        for eid, a, b in p.intervals or ():
            e = net.edges[eid]
            cov = covered.setdefault(eid, [])
            parts = _subtract(cov, min(a, b), max(a, b))
            if a > b:
                parts = [(y, x) for x, y in reversed(parts)]
            for x, y in parts:
                for u, v, way in e.way_parts(x, y):
                    emit((e.cat, int(e.kletter), way), net.cut(eid, u, v))
            _add(cov, min(a, b), max(a, b))
    for ln in lines:
        ln["g"] = [[round(x, ND), round(y, ND)] for x, y in ln["g"]]
    return lines, covered


def _same(p: Sequence[float], q: Sequence[float]) -> bool:
    return abs(p[0] - q[0]) < 2e-6 and abs(p[1] - q[1]) < 2e-6


def route_summary(net: Net, pieces: Sequence[Piece], lines: list[dict]) -> dict:
    total = sum(p.track_m for p in pieces)
    on = sum(p.track_m for p in pieces if p.intervals is not None)
    km = [0.0, 0.0, 0.0]
    km_way = [0.0] * len(WAY_KEYS)
    kl = 0.0
    for p in pieces:
        for eid, a, b in p.intervals or ():
            e = net.edges[eid]
            km[e.cat] += abs(b - a) / 1000
            kl += abs(b - a) / 1000 if e.kletter else 0
            for u, v, way in e.way_parts(a, b):
                km_way[way] += abs(v - u) / 1000
    off = sum(p.track_m for p in pieces if p.coords is not None)
    return {
        "algo": SNAP_ALGO,
        "graph": net.version,
        "share": round(on / total, 4) if total > 0 else None,
        "matched_km": round(on / 1000, 2),
        "unmatched_km": round(off / 1000, 2),
        "km": {k: round(v, 2) for k, v in zip(CAT_KEYS, km, strict=True)},
        "kletter_km": round(kl, 2),
        # walked km per kind of way (like ``km``: a stretch walked twice counts twice)
        "km_way": {k: round(v, 2) for k, v in zip(WAY_KEYS, km_way, strict=True) if v >= 0.005},
        "pieces": lines,
    }


# ---------------------------------------------------------------- overview


def _dp(pts: list[tuple[float, float]], xy: list[tuple[float, float]], tol: float,
        max_seg: float = DP_MAX_SEG_M) -> list[tuple[float, float]]:
    """Douglas–Peucker on LV95 ``xy`` that never leaves a segment longer than ``max_seg`` when
    there are vertices in between."""
    n = len(pts)
    if n < 3:
        return pts
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        (ax, ay), (bx, by) = xy[a], xy[b]
        dx, dy = bx - ax, by - ay
        ll = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            t = 0.0 if ll == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / ll))
            d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > best:
                best, idx = d, i
        if best > tol or math.sqrt(ll) > max_seg:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep, strict=True) if k]


def build_overview(net: Net, route_ids: Sequence[str], covered: Sequence[dict[int, list]],
                   unmatched: Sequence[list[list[tuple[float, float]]]]) -> dict:
    """Shared stretches once: split every used edge where the set of routes changes, then chain
    pieces with the same routes and style through nodes where only they meet."""
    by_edge: dict[int, list[tuple[float, float, int]]] = {}
    for ri, cov in enumerate(covered):
        for eid, ivs in cov.items():
            for a, b in ivs:
                by_edge.setdefault(eid, []).append((a, b, ri))
    groups: dict[tuple[int, ...], int] = {}
    # elementary pieces: (edge, lo, hi, group, kind of way)
    elem: list[tuple[int, float, float, int, int]] = []
    for eid, ivs in by_edge.items():
        e = net.edges[eid]
        lo_all, hi_all = min(a for a, _, _ in ivs), max(b for _, b, _ in ivs)
        ends = {v for a, b, _ in ivs for v in (a, b)}
        way_cuts = {end for end, _ in e.ways if lo_all < end < hi_all
                    and all(abs(end - v) >= END_M for v in ends)}
        cuts = sorted(ends | way_cuts)
        prev_key: tuple[tuple[int, ...], int] | None = None
        for lo, hi in itertools.pairwise(cuts):
            if hi - lo < END_M:
                continue
            key = tuple(sorted({ri for a, b, ri in ivs if a <= lo + 1e-6 and b >= hi - 1e-6}))
            if not key:
                prev_key = None
                continue
            g = groups.setdefault(key, len(groups))
            way = e.way_at((lo + hi) / 2)
            if prev_key == (key, way) and elem and elem[-1][0] == eid and \
                    abs(elem[-1][2] - lo) < 1e-6:
                elem[-1] = (eid, elem[-1][1], hi, g, way)
            else:
                elem.append((eid, lo, hi, g, way))
            prev_key = (key, way)
    # chain through nodes where exactly two pieces with equal (group, style) end
    def end_nodes(k: int) -> tuple[int | None, int | None]:
        eid, lo, hi, _, _ = elem[k]
        e = net.edges[eid]
        return (e.a if lo < END_M else None, e.b if hi > e.length - END_M else None)

    ends: dict[int, list[int]] = {}
    for k in range(len(elem)):
        for node in end_nodes(k):
            if node is not None:
                ends.setdefault(node, []).append(k)
    style = [(g, net.edges[eid].attr, way) for eid, _, _, g, way in elem]
    link: dict[int, dict[int, int]] = {}  # piece → {node: other piece}
    for node, ks in ends.items():
        if len(ks) == 2 and ks[0] != ks[1] and style[ks[0]] == style[ks[1]]:
            link.setdefault(ks[0], {})[node] = ks[1]
            link.setdefault(ks[1], {})[node] = ks[0]
    seen = [False] * len(elem)
    features: list[dict] = []

    def walk(k: int, entry: int | None, reverse: bool = False) -> None:
        coords: list[tuple[float, float]] = []
        while True:
            seen[k] = True
            eid, lo, hi, _, _ = elem[k]
            n0, n1 = end_nodes(k)
            if reverse or (entry is not None and entry == n1 and entry != n0):
                reverse = False
                part, exit_node = net.cut(eid, hi, lo), n0
            else:
                part, exit_node = net.cut(eid, lo, hi), n1
            coords += part[1:] if coords else part
            nxt = link.get(k, {}).get(exit_node) if exit_node is not None else None
            if nxt is None or seen[nxt]:
                break
            k, entry = nxt, exit_node
        g, way = elem[k][3], elem[k][4]
        attr = net.edges[elem[k][0]].attr
        props = {"c": attr & 3, "g": g}
        if attr & FLAG_KLETTER:
            props["k"] = 1
        if way:
            props["w"] = way
        features.append({"props": props, "coords": coords})

    # chain ends first (≤ 1 link), then what is left (closed rings)
    for k in sorted(range(len(elem)), key=lambda k: len(link.get(k, {})) >= 2):
        if seen[k]:
            continue
        lk = link.get(k, {})
        n0, n1 = end_nodes(k)
        if len(lk) == 1:
            # leave through the linked end
            walk(k, None, reverse=next(iter(lk)) == n0 and n0 != n1)
        else:
            walk(k, None)
    for ri, pieces in enumerate(unmatched):
        g = groups.setdefault((ri,), len(groups))
        for cs in pieces:
            if len(cs) >= 2:
                features.append({"props": {"c": -1, "g": g}, "coords": cs})
    group_list = [list(k) for k, _ in sorted(groups.items(), key=lambda kv: kv[1])]
    return {"routes": list(route_ids), "groups": group_list, "features": features}


def overview_geojson(ov: dict, tol: float | None) -> tuple[dict, dict]:
    """GeoJSON text structure (+ stats). ``tol`` = Douglas–Peucker tolerance in m (None: as is)."""
    feats = []
    long_segs = points = 0
    for i, f in enumerate(ov["features"]):
        cs = f["coords"]
        if tol:
            xs, ys = _TO_LV95.transform([c[0] for c in cs], [c[1] for c in cs])
            cs = _dp(cs, list(zip(xs, ys, strict=True)), tol)
        rounded = [[round(x, ND), round(y, ND)] for x, y in cs]
        dedup = [rounded[0]] + [p for p, q in zip(rounded[1:], rounded, strict=False) if p != q]
        if len(dedup) < 2:
            dedup = rounded[:1] * 2
        points += len(dedup)
        xs, ys = _TO_LV95.transform([c[0] for c in dedup], [c[1] for c in dedup])
        long_segs += sum(1 for k in range(1, len(xs))
                         if math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]) > MAX_SEG_M)
        feats.append({"type": "Feature", "properties": {"i": i, **f["props"]},
                      "geometry": {"type": "LineString", "coordinates": dedup}})
    out = {"type": "FeatureCollection", "routes": ov["routes"], "groups": ov["groups"],
           "features": feats}
    return out, {"features": len(feats), "points": points, "segments_over_300m": long_segs}


def long_segments(coords: Sequence[Sequence[float]], limit: float = MAX_SEG_M) -> int:
    if len(coords) < 2:
        return 0
    xs, ys = _TO_LV95.transform([c[0] for c in coords], [c[1] for c in coords])
    return sum(1 for k in range(1, len(xs)) if math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1])
               > limit)


# ---------------------------------------------------------------- build step


def _pieces_to_json(pieces: Sequence[Piece]) -> list:
    return [{"i": [[e, round(a, 2), round(b, 2)] for e, a, b in p.intervals], "t": round(p.track_m, 1)}
            if p.intervals is not None else
            {"u": [[round(x, 7), round(y, 7)] for x, y in p.coords or ()], "t": round(p.track_m, 1)}
            for p in pieces]


def _pieces_from_json(data: list) -> list[Piece]:
    return [Piece(intervals=[(int(e), a, b) for e, a, b in d["i"]], track_m=d["t"]) if "i" in d
            else Piece(coords=[(x, y) for x, y in d["u"]], track_m=d["t"]) for d in data]


def run(tracks_dir: Path = TRACKS, graph_dir: Path = GRAPH_DIR, data_dir: Path = DATA,
        cache_path: Path = SNAP_CACHE, limit: int | None = None) -> dict:
    t0 = time.time()
    if not (graph_dir / "index.json").exists():
        _log("  Wegnetz-Graph fehlt (python -m pipeline.trailgraph) – Einrasten übersprungen")
        return {}
    net = Net.from_tiles(graph_dir)
    _log(f"  Wegnetz geladen: {len(net.edges)} Kanten ({time.time() - t0:.0f}s), {net.version}")
    routes_file = data_dir / "routes.json"
    order = ([r["id"] for r in json.loads(routes_file.read_text(encoding="utf-8"))]
             if routes_file.exists() else [])
    files = {p.stem: p for p in sorted(tracks_dir.glob("*.geojson"))}
    ids = [i for i in order if i in files] + sorted(set(files) - set(order))
    if limit:
        ids = ids[:limit]
    cache = ResultCache(cache_path)
    keys: set[str] = set()
    covered_all: list[dict[int, list]] = []
    unmatched_all: list[list[list[tuple[float, float]]]] = []
    stats = {"routes": 0, "snapped": 0, "full": 0, "none": 0, "changed": 0, "track_km": 0.0,
             "matched_km": 0.0, "sel_segments_over_300m": 0, "sel_segments_over_300m_unmatched": 0}
    shares: list[float] = []
    for n, rid in enumerate(ids):
        fc = json.loads(files[rid].read_text(encoding="utf-8"))
        feat = fc["features"][0]
        segs = walked_segments(feat)
        key = ResultCache.key(SNAP_ALGO, net.version, STEP_M, RADIUS_M, segs)
        keys.add(key)
        hit = cache.get(key)
        if hit is None:
            pieces = snap_route(net, segs)
            cache.put(key, _pieces_to_json(pieces))
        else:
            pieces = _pieces_from_json(hit)
        lines, covered = draw_pieces(net, pieces)
        summary = route_summary(net, pieces, lines)
        old = feat["properties"].get("snapped")
        feat["properties"]["snapped"] = summary
        if old != summary:
            files[rid].write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")),
                                  encoding="utf-8")
        covered_all.append(covered)
        unmatched_all.append([ln["g"] for ln in lines if ln["c"] == -1])
        stats["routes"] += 1
        on = summary["matched_km"]
        stats["snapped"] += on > 0
        stats["full"] += summary["unmatched_km"] == 0 and on > 0
        stats["none"] += on == 0
        stats["track_km"] += on + summary["unmatched_km"]
        stats["matched_km"] += on
        if summary["share"] is not None:
            shares.append(summary["share"])
        if on > 0:
            stats["changed"] += 1
        for ln in lines:
            ls = long_segments(ln["g"])
            stats["sel_segments_over_300m"] += ls
            if ln["c"] == -1:
                stats["sel_segments_over_300m_unmatched"] += ls
        if (n + 1) % 50 == 0 or n + 1 == len(ids):
            _log(f"    {n + 1}/{len(ids)} Routen ({time.time() - t0:.0f}s, Cache {cache.hits} "
                 f"Treffer / {cache.misses} neu)")
    cache.save(keys if not limit else None)
    ov = build_overview(net, ids, covered_all, unmatched_all)
    for path, tol in ((data_dir / OVERVIEW_FINE.name, None),
                      (data_dir / OVERVIEW_COARSE.name, COARSE_TOL_M)):
        gj, st = overview_geojson(ov, tol)
        text = json.dumps(gj, separators=(",", ":"))
        path.write_text(text, encoding="utf-8")
        stats[f"{path.stem}"] = {**st, "bytes": len(text.encode())}
    shares.sort()
    stats["share_median"] = shares[len(shares) // 2] if shares else None
    stats["share_ge_90"] = sum(1 for s in shares if s >= 0.9)
    stats["matched_share_km"] = round(stats["matched_km"] / stats["track_km"], 4) \
        if stats["track_km"] else None
    stats["track_km"] = round(stats["track_km"], 1)
    stats["matched_km"] = round(stats["matched_km"], 1)
    stats["groups"] = len(ov["groups"])
    stats["seconds"] = round(time.time() - t0)
    _log(f"  Einrasten fertig: {json.dumps(stats, ensure_ascii=False)}")
    return stats


def main(argv: Sequence[str] = ()) -> None:
    limit = None
    for a in argv:
        if a.startswith("--limit="):
            limit = int(a.split("=", 1)[1])
    run(limit=limit)


if __name__ == "__main__":
    main(sys.argv[1:])
