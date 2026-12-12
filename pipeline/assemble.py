"""Turn the member ways of an OSM route relation into an ordered track.

OSM relations are not reliably sorted, may contain sub-relations (stages) and side branches
(roles like ``alternative``/``excursion``). Strategy:

1. Collect main-route ways (recursing into sub-relations, skipping side roles).
2. Build an undirected node graph from those ways and split it into connected components.
3. A component whose nodes all have degree <= 2 is a simple path or ring and is walked exactly.
   A branched component falls back to member order (chaining ways end to end).
4. Components are joined in walking order starting from the end nearest the start place;
   gaps are measured and reported, never silently bridged above ``JOIN_TOLERANCE_M``.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field

from .geo import Coord, dist_m
from .osm_extract import OsmRelation, OsmWay

SIDE_ROLES = {"alternative", "excursion", "approach", "connection", "link", "detour", "shortcut"}
JOIN_TOLERANCE_M = 50.0


@dataclass
class Assembled:
    segments: list[list[Coord]]
    way_ids: list[int]
    gaps_m: list[float] = field(default_factory=list)
    branched: bool = False
    missing_ways: int = 0

    @property
    def coords(self) -> list[Coord]:
        return [c for seg in self.segments for c in seg]

    @property
    def max_gap_m(self) -> float:
        return max(self.gaps_m, default=0.0)


def member_way_ids(
    rel: OsmRelation, rels: dict[int, OsmRelation], _seen: set[int] | None = None
) -> list[int]:
    seen = _seen if _seen is not None else set()
    if rel.id in seen:
        return []
    seen.add(rel.id)
    out: list[int] = []
    for typ, ref, role in rel.members:
        if role.lower() in SIDE_ROLES:
            continue
        if typ == "w":
            out.append(ref)
        elif typ == "r" and ref in rels:
            out.extend(member_way_ids(rels[ref], rels, seen))
    return out


def _components(ways: Sequence[OsmWay]) -> list[list[OsmWay]]:
    parent = list(range(len(ways)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    by_node: dict[int, list[int]] = defaultdict(list)
    for i, w in enumerate(ways):
        for n in w.nodes:
            by_node[n].append(i)
    for idxs in by_node.values():
        for j in idxs[1:]:
            parent[find(j)] = find(idxs[0])
    groups: dict[int, list[OsmWay]] = defaultdict(list)
    for i, w in enumerate(ways):
        groups[find(i)].append(w)
    return list(groups.values())


def _walk_simple(ways: Sequence[OsmWay]) -> list[Coord] | None:
    """Walk a component exactly if it is a simple path or ring, else None."""
    adj: dict[int, set[int]] = defaultdict(set)
    loc: dict[int, Coord] = {}
    for w in ways:
        for a, b, ca, cb in zip(w.nodes, w.nodes[1:], w.coords, w.coords[1:]):
            if a == b:
                continue
            adj[a].add(b)
            adj[b].add(a)
            loc[a], loc[b] = ca, cb
    if not adj or any(len(v) > 2 for v in adj.values()):
        return None
    ends = [n for n, v in adj.items() if len(v) == 1]
    start = ends[0] if ends else next(iter(adj))
    order = [start]
    prev, cur = None, start
    while True:
        nxt = [n for n in adj[cur] if n != prev]
        if not nxt or (nxt[0] == start):
            if nxt and nxt[0] == start:
                order.append(start)  # close the ring
            break
        prev, cur = cur, nxt[0]
        order.append(cur)
    if len(set(order)) != len(adj):
        return None
    return [loc[n] for n in order]


def _chain_in_member_order(ways: Sequence[OsmWay]) -> list[list[Coord]]:
    segs: list[tuple[list[int], list[Coord]]] = []
    for w in ways:
        n, c = list(w.nodes), list(w.coords)
        if segs:
            cn, cc = segs[-1]
            if cn[-1] == n[0]:
                cn += n[1:]
                cc += c[1:]
                continue
            if cn[-1] == n[-1]:
                cn += n[-2::-1]
                cc += c[-2::-1]
                continue
            if len(segs) == 1 and cn[0] in (n[0], n[-1]):
                cn.reverse()
                cc.reverse()
                if cn[-1] != n[0]:
                    n.reverse()
                    c.reverse()
                cn += n[1:]
                cc += c[1:]
                continue
        segs.append((n, c))
    return [c for _, c in segs]


def order_segments(
    segments: list[list[Coord]], start: Coord | None
) -> tuple[list[list[Coord]], list[float]]:
    """Greedy: begin at the endpoint nearest the start place, then nearest next endpoint."""
    if not segments:
        return [], []
    rest = [list(s) for s in segments]
    if start is None:
        cur = rest.pop(0)
    else:
        best = min(
            ((i, rev) for i in range(len(rest)) for rev in (False, True)),
            key=lambda ir: dist_m(start, rest[ir[0]][-1] if ir[1] else rest[ir[0]][0]),
        )
        cur = rest.pop(best[0])
        if best[1]:
            cur.reverse()
    out, gaps = [cur], []
    while rest:
        tail = out[-1][-1]
        i, rev = min(
            ((i, rev) for i in range(len(rest)) for rev in (False, True)),
            key=lambda ir: dist_m(tail, rest[ir[0]][-1] if ir[1] else rest[ir[0]][0]),
        )
        seg = rest.pop(i)
        if rev:
            seg.reverse()
        gap = dist_m(tail, seg[0])
        if gap <= JOIN_TOLERANCE_M:
            out[-1].extend(seg[1:] if gap == 0 else seg)
        else:
            gaps.append(gap)
            out.append(seg)
    return out, gaps


def assemble(
    rel: OsmRelation, rels: dict[int, OsmRelation], ways: dict[int, OsmWay], start: Coord | None
) -> Assembled:
    ids = list(dict.fromkeys(member_way_ids(rel, rels)))
    present = [ways[i] for i in ids if i in ways]
    missing = len(ids) - len(present)
    segments: list[list[Coord]] = []
    branched = False
    for comp in _components(present):
        walked = _walk_simple(comp)
        if walked is not None:
            segments.append(walked)
        else:
            branched = True
            segments.extend(_chain_in_member_order(comp))
    ordered, gaps = order_segments(segments, start)
    return Assembled(ordered, [w.id for w in present], gaps, branched, missing)
