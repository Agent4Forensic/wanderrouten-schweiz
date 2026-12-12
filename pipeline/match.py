"""Pick the OSM relation that represents a seed route, or explain why none fits."""

from __future__ import annotations

from dataclasses import dataclass, field

from .assemble import Assembled, assemble
from .geo import Coord, dist_m, line_length_m, min_dist_to_line_m
from .osm_extract import OsmRelation, OsmWay
from .route_graph import WayGraph
from .seed import Seed

NAME_KEYS = ("name", "name:de", "name:fr", "name:it", "name:rm", "official_name", "alt_name")
ENDPOINT_TOL_M = 1500.0  # geocoded place (summit, station, village) vs. end of the path
VIA_TOL_M = 600.0  # a relation must pass this close to every seed via point
MAX_BRIDGED_SHARE = 0.15  # more than this share bridged by routing: relation too incomplete
SIMILAR_M = 60.0
ON_TRACK_TOL_M = 300.0  # for clipping a longer relation between start and end
LOOP_CLOSE_M = 200.0
MAX_GAP_M = 1000.0  # larger gaps: relation considered broken
MAX_CANDIDATES = 60


def bridge_gaps(asm: Assembled, graph: WayGraph | None) -> tuple[list[list[Coord]], float, str]:
    """Close gaps between relation segments with the shortest walk on the way network.

    Returns (segments, bridged_length_m, problem). Unbridgeable gaps stay as separate segments.
    """
    if not asm.gaps_m or graph is None:
        return asm.segments, 0.0, ""
    out = [list(asm.segments[0])]
    bridged = 0.0
    problem = ""
    for seg in asm.segments[1:]:
        tail, head = out[-1][-1], seg[0]
        res = graph.route([tail, head])
        straight = dist_m(tail, head)
        if isinstance(res, str) or line_length_m(res.coords) > 3 * straight + 300:
            problem = f"Lücke {straight:.0f} m nicht überbrückbar"
            out.append(list(seg))
            continue
        bridged += line_length_m(res.coords)
        out[-1].extend(res.coords[1:])
        out[-1].extend(seg[1:])
    return out, bridged, problem


@dataclass
class Candidate:
    rel: OsmRelation
    asm: Assembled
    d_start: float
    d_end: float
    verdict: str  # "full" | "clip" | reason for rejection
    coords: list[Coord] = field(default_factory=list)
    segments: list[list[Coord]] = field(default_factory=list)
    bridged_m: float = 0.0

    @property
    def score(self) -> float:
        return self.d_start + self.d_end


def name_candidates(seed: Seed, rels: dict[int, OsmRelation]) -> list[OsmRelation]:
    rx = seed.name_re
    return [r for r in rels.values() if any(rx.search(r.tags.get(k, "")) for k in NAME_KEYS)]


def endpoint_tol(start: Coord, end: Coord) -> float:
    """Short routes need tight tolerances, else fragments of them pass as the whole route."""
    return min(ENDPOINT_TOL_M, 300.0 + 0.35 * dist_m(start, end))


def similar(a: list[Coord], b: list[Coord]) -> float:
    """Share of sampled points of a lying within SIMILAR_M of b's vertices (and vice versa, min)."""

    def share(x: list[Coord], y: list[Coord]) -> float:
        step = max(1, len(x) // 150)
        pts = x[::step]
        ys = y[:: max(1, len(y) // 1500)]
        return sum(1 for p in pts if min_dist_to_line_m(p, ys) <= SIMILAR_M) / max(1, len(pts))

    return min(share(a, b), share(b, a))


def _clip(coords: list[Coord], a: Coord, b: Coord) -> list[Coord]:
    ia = min(range(len(coords)), key=lambda i: dist_m(a, coords[i]))
    ib = min(range(len(coords)), key=lambda i: dist_m(b, coords[i]))
    if ia <= ib:
        return coords[ia : ib + 1]
    return coords[ib : ia + 1][::-1]


def evaluate(
    seed: Seed,
    rel: OsmRelation,
    rels: dict[int, OsmRelation],
    ways: dict[int, OsmWay],
    start: Coord,
    end: Coord,
    graph: WayGraph | None = None,
    vias: tuple[Coord, ...] = (),
    pinned: bool = False,
) -> Candidate:
    asm = assemble(rel, rels, ways, start)
    if len(asm.coords) < 2:
        return Candidate(rel, asm, float("inf"), float("inf"), "keine Geometrie")
    if asm.max_gap_m > MAX_GAP_M:
        return Candidate(
            rel, asm, float("inf"), float("inf"), f"Lücke von {asm.max_gap_m:.0f} m im Verlauf"
        )
    segments, bridged, problem = bridge_gaps(asm, graph)
    if problem:
        return Candidate(rel, asm, float("inf"), float("inf"), problem)
    coords = [c for seg in segments for c in seg]
    total = line_length_m(coords)
    if bridged > MAX_BRIDGED_SHARE * total:
        return Candidate(
            rel, asm, float("inf"), float("inf"),
            f"Relation lückenhaft ({bridged / max(total, 1) * 100:.0f} % müssten ergänzt werden)",
        )
    for v in vias:
        dv = min_dist_to_line_m(v, coords)
        if dv > VIA_TOL_M:
            return Candidate(
                rel, asm, float("inf"), float("inf"),
                f"verfehlt Zwischenpunkt um {dv / 1000:.1f} km",
            )
    tol = ENDPOINT_TOL_M if pinned else endpoint_tol(start, end)
    first, last = coords[0], coords[-1]
    closed = dist_m(first, last) <= LOOP_CLOSE_M
    if seed.type_hint == "loop":
        d_s = min_dist_to_line_m(start, coords)
        d_e = d_s
        ok = closed and d_s <= tol
        return Candidate(
            rel, asm, d_s, d_e, "full" if ok else "kein Rundweg am Startort", coords, segments,
            bridged,
        )
    d_s = min(dist_m(start, first), dist_m(start, last))
    if seed.type_hint == "out-and-back":
        d_e = min_dist_to_line_m(end, coords)
    else:
        d_e = min(dist_m(end, first), dist_m(end, last))
    if pinned:
        d_e = 0.0  # editorial pin: only the start must fit
    if d_s <= tol and d_e <= tol and not closed:
        return Candidate(rel, asm, d_s, d_e, "full", coords, segments, bridged)
    # Relation longer than the seed route: cut it between the two places if both lie on it.
    on_s = min_dist_to_line_m(start, coords)
    on_e = min_dist_to_line_m(end, coords)
    if len(segments) == 1 and on_s <= ON_TRACK_TOL_M and on_e <= ON_TRACK_TOL_M:
        clipped = _clip(coords, start, end)
        if len(clipped) >= 2 and all(min_dist_to_line_m(v, clipped) <= VIA_TOL_M for v in vias):
            return Candidate(rel, asm, on_s, on_e, "clip", clipped, [clipped], bridged)
    return Candidate(
        rel, asm, d_s, d_e,
        f"Endpunkte passen nicht (Start {d_s / 1000:.1f} km, Ziel {d_e / 1000:.1f} km entfernt)",
    )


def choose(cands: list[Candidate]) -> tuple[Candidate | None, str]:
    """Return (winner, note). No winner if nothing fits or the choice is not clear."""
    ok = [c for c in cands if c.verdict in ("full", "clip")]
    if not ok:
        return None, "keine passende OSM-Relation"
    full = [c for c in ok if c.verdict == "full"] or ok
    full.sort(key=lambda c: c.score)
    if len(full) == 1:
        return full[0], ""
    a, b = full[0], full[1]
    sim = similar(a.coords, b.coords)
    if sim >= 0.8:
        return a, (
            f"{len(full)} Relationen beschreiben denselben Weg "
            f"({sim * 100:.0f} % deckungsgleich); gewählt: beste Lage"
        )
    if b.score > 2 * a.score + 500:
        return a, f"{len(full)} Kandidaten; klar bester gewählt"
    return None, "mehrdeutig: " + ", ".join(f"r{c.rel.id}" for c in full[:5])
