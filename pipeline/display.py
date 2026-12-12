"""Display geometry for the map: every piece of way drawn once (DECISIONS.md 62).

The walked track (distance, ascent, duration, profile, POI km) stays untouched; this module only
derives the geometry written to ``data/tracks/<id>.geojson`` and ``data/tracks-overview.geojson``.

Three cases draw a line twice:
* OSM relations whose forward/backward ways lie on top of each other or a few metres apart,
* tracks that retrace a section (routed up to a station or summit and back, spurs),
* closed tracks that are really there-and-back (A → B → A on the same way).

Rule: the track is densified every ``STEP_M`` metres in walking order. A point is a *repeat* if an
earlier point lies within ``TOL_M`` metres, runs parallel or antiparallel (|cos| ≥ ``MIN_COS``) and
is more than ``NEIGHBOUR_M`` metres earlier along the walk (so the line does not match itself in
bends; across separate parts of a MultiLineString 2·``TOL_M``). Runs of repeats shorter than ``MIN_RUN_M`` are kept (switchbacks, crossings). The rest is
dropped; each kept piece is extended by one point into a dropped run so the pieces connect to the
line drawn before.

Aerial segments (cable cars, gondolas, chair lifts, funiculars that are members of the route's OSM
relation) are cut out of the line and returned separately, so the map can draw them dashed, once.
The router (route_graph.py) only uses ``highway=*`` ways and never routes over lifts.
"""

from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, field

from .geo import Coord

TOL_M = 20.0
STEP_M = 5.0
MIN_COS = 0.7  # within ~45° of parallel/antiparallel
NEIGHBOUR_M = 120.0
MIN_RUN_M = 100.0
RETRACE_SHARE = 0.4  # closed track repeating ≥ 40 % of itself → shown as there-and-back
AERIAL_SNAP_M = 25.0  # lift end ↔ track point
AERIAL_LEN_TOL = 0.35  # track distance between the lift ends vs. lift length

NOTE_OUT_AND_BACK = (
    "Hin- und Rückweg auf derselben Strecke – die Karte zeigt den Weg einmal: "
    "A = Start, B = Umkehrpunkt"
)
NOTE_RETRACE = (
    "Teilweise auf demselben Weg zurück – die Karte zeigt den Weg einmal: "
    "A = Start, B = Umkehrpunkt"
)
NOTE_REPEATS = "Abschnitte, die zweimal begangen werden, sind nur einmal gezeichnet"


@dataclass
class Dense:
    xy: list[tuple[float, float]] = field(default_factory=list)
    ll: list[Coord] = field(default_factory=list)
    cum: list[float] = field(default_factory=list)  # metres along the walked track (no gaps)
    seg: list[int] = field(default_factory=list)
    dir: list[tuple[float, float]] = field(default_factory=list)


def _proj(lat0: float):
    kx = 111_320.0 * math.cos(math.radians(lat0))
    ky = 110_540.0
    return lambda c: (c[0] * kx, c[1] * ky)


def densify(segments: list[list[Coord]], step: float = STEP_M) -> Dense:
    d = Dense()
    lats = [c[1] for s in segments for c in s]
    if not lats:
        return d
    proj = _proj(sum(lats) / len(lats))
    cum = 0.0
    for si, seg in enumerate(segments):
        if not seg:
            continue
        first = len(d.xy)
        p0 = proj(seg[0])
        d.xy.append(p0)
        d.ll.append((seg[0][0], seg[0][1]))
        d.cum.append(cum)
        d.seg.append(si)
        for a, b in itertools.pairwise(seg):
            pa, pb = proj(a), proj(b)
            L = math.hypot(pb[0] - pa[0], pb[1] - pa[1])
            if L == 0:
                continue
            n = max(1, math.ceil(L / step))
            for k in range(1, n + 1):
                t = k / n
                d.xy.append((pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t))
                d.ll.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
                d.cum.append(cum + L * t)
                d.seg.append(si)
            cum += L
        last = len(d.xy)
        for i in range(first, last):
            j0, j1 = max(first, i - 1), min(last - 1, i + 1)
            dx = d.xy[j1][0] - d.xy[j0][0]
            dy = d.xy[j1][1] - d.xy[j0][1]
            n = math.hypot(dx, dy) or 1.0
            d.dir.append((dx / n, dy / n))
    return d


def repeat_flags(d: Dense) -> list[bool]:
    """True for dense points that repeat an earlier, already drawn part of the track."""
    cell = TOL_M
    grid: dict[tuple[int, int], list[int]] = {}
    flags = [False] * len(d.xy)
    tol2 = TOL_M * TOL_M
    for i, (x, y) in enumerate(d.xy):
        gx, gy = math.floor(x / cell), math.floor(y / cell)
        ux, uy = d.dir[i]
        hit = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get((gx + dx, gy + dy), ()):
                    if d.cum[i] - d.cum[j] <= (NEIGHBOUR_M if d.seg[i] == d.seg[j] else 2 * TOL_M):
                        continue
                    if (d.xy[j][0] - x) ** 2 + (d.xy[j][1] - y) ** 2 > tol2:
                        continue
                    vx, vy = d.dir[j]
                    if abs(ux * vx + uy * vy) >= MIN_COS:
                        hit = True
                        break
                if hit:
                    break
            if hit:
                break
        flags[i] = hit
        grid.setdefault((gx, gy), []).append(i)
    # short runs (switchbacks, crossings, a few metres at a junction) stay drawn
    i, n = 0, len(flags)
    while i < n:
        if not flags[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and flags[j + 1] and d.seg[j + 1] == d.seg[i]:
            j += 1
        if d.cum[j] - d.cum[i] < MIN_RUN_M:
            for k in range(i, j + 1):
                flags[k] = False
        i = j + 1
    return flags


def _pieces(d: Dense, drop: list[bool]) -> list[list[Coord]]:
    """Kept runs as lines; each extended by one point into neighbouring dropped runs (same
    segment) so the pieces touch the line drawn before."""
    out: list[list[Coord]] = []
    n = len(drop)
    i = 0
    while i < n:
        if drop[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and not drop[j + 1] and d.seg[j + 1] == d.seg[i]:
            j += 1
        a = i - 1 if i > 0 and d.seg[i - 1] == d.seg[i] else i
        b = j + 1 if j + 1 < n and d.seg[j + 1] == d.seg[j] else j
        piece = d.ll[a : b + 1]
        if len(piece) >= 2:
            out.append(piece)
        i = j + 1
    return out


@dataclass
class AerialWay:
    id: int
    kind: str  # aerialway=* value or "funicular"
    name: str | None
    coords: list[Coord]


def _length_m(coords: list[Coord]) -> float:
    if len(coords) < 2:
        return 0.0
    proj = _proj(coords[0][1])
    pts = [proj(c) for c in coords]
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in itertools.pairwise(pts))


def aerial_ranges(d: Dense, ways: list[AerialWay]) -> list[tuple[AerialWay, list[tuple[int, int]]]]:
    """For each lift: dense index ranges (i, j) where the track rides it (both lift ends within
    ``AERIAL_SNAP_M`` of the track and the track distance between them ≈ lift length)."""
    if not d.xy:
        return []
    proj = _proj(sum(c[1] for c in d.ll) / len(d.ll))
    out = []
    for w in ways:
        a, b = proj(w.coords[0]), proj(w.coords[-1])
        length = _length_m(w.coords)
        near_a = [
            i for i, p in enumerate(d.xy) if math.hypot(p[0] - a[0], p[1] - a[1]) <= AERIAL_SNAP_M
        ]
        near_b = [
            i for i, p in enumerate(d.xy) if math.hypot(p[0] - b[0], p[1] - b[1]) <= AERIAL_SNAP_M
        ]
        ranges: list[tuple[int, int]] = []
        for i in near_a:
            for j in near_b:
                lo, hi = min(i, j), max(i, j)
                if d.seg[lo] != d.seg[hi]:
                    continue
                along = d.cum[hi] - d.cum[lo]
                if abs(along - length) > AERIAL_LEN_TOL * length:
                    continue
                if any(not (hi < r0 or lo > r1) for r0, r1 in ranges):
                    continue
                ranges.append((lo, hi))
        if ranges:
            out.append((w, sorted(ranges)))
    return out


@dataclass
class Display:
    segments: list[list[Coord]]
    aerial: list[dict]
    repeat_m: float
    total_m: float
    turnaround: Coord | None
    note: str | None

    @property
    def changed(self) -> bool:
        return self.repeat_m > 0 or bool(self.aerial)


def display_geometry(
    segments: list[list[Coord]],
    route_type: str | None = None,
    aerial_ways: list[AerialWay] | None = None,
) -> Display:
    d = densify(segments)
    if not d.xy:
        return Display(segments, [], 0.0, 0.0, None, None)
    flags = repeat_flags(d)
    drop = list(flags)
    aerial = []
    for w, ranges in aerial_ranges(d, aerial_ways or []):
        for lo, hi in ranges:
            for k in range(lo, hi + 1):
                drop[k] = True
        aerial.append(
            {
                "osm_way": w.id,
                "kind": w.kind,
                "name": w.name,
                "km": [
                    [round(d.cum[lo] / 1000, 2), round(d.cum[hi] / 1000, 2)] for lo, hi in ranges
                ],
                "coordinates": [[round(x, 5), round(y, 5)] for x, y in w.coords],
            }
        )
    repeat_m = 0.0
    for i in range(1, len(flags)):
        if flags[i] and flags[i - 1] and d.seg[i] == d.seg[i - 1]:
            repeat_m += d.cum[i] - d.cum[i - 1]
    total = d.cum[-1]
    # nothing dropped: keep the original vertices (no densified copy)
    pieces = segments if not any(drop) else _pieces(d, drop)
    turnaround, note = None, None
    closed = math.hypot(d.xy[0][0] - d.xy[-1][0], d.xy[0][1] - d.xy[-1][1]) <= 200
    if route_type == "out-and-back":
        turnaround, note = d.ll[-1], NOTE_OUT_AND_BACK
    elif closed and total and repeat_m / total >= RETRACE_SHARE:
        # there-and-back drawn as a loop: B is where the long repeat run begins
        best, start, i = (0.0, None), None, 0
        for i, f in enumerate(flags + [False]):
            if f and start is None:
                start = i
            elif not f and start is not None:
                run = d.cum[i - 1] - d.cum[start]
                if run > best[0]:
                    best = (run, start)
                start = None
        if best[1] is not None:
            turnaround, note = d.ll[best[1]], NOTE_RETRACE
    elif repeat_m > 0:
        note = NOTE_REPEATS
    return Display(pieces, aerial, repeat_m, total, turnaround, note)
