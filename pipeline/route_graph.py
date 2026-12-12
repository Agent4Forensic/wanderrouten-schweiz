"""Routing fallback: shortest walk on the OSM way network between geocoded waypoints.

Cost = geodesic length x factor. With the official network (swissTLM3D Wanderwege, per-edge flags
from trail_network.official_edge_flags) edges on it are strongly preferred and everything else is
penalised; without it, ways that belong to any OSM hiking relation are preferred and minor roads
penalised. Only walkable ``highway=*`` ways are used (``routable``). The factors steer the search;
the published distance is always the true geodesic length of the resulting line. The router never
draws a straight connector: unreachable points or implausible detours return an error instead.
"""

from __future__ import annotations

import heapq
import itertools
from collections import defaultdict
from dataclasses import dataclass

from .geo import Coord, dist_m
from .osm_extract import NETWORK_HIGHWAYS, NO_FOOT, OsmWay

FOOT_HIGHWAYS = {"path", "footway", "track", "steps", "bridleway", "pedestrian"}
FACTOR_HIKING_REL = 0.7
FACTOR_FOOT = 1.0
FACTOR_ROAD = 1.6
FACTOR_MAIN_ROAD = 2.5  # village through-roads: only to close gaps (sidewalks are rarely mapped)
MAIN_ROADS = {"tertiary", "tertiary_link", "secondary", "secondary_link", "primary", "primary_link"}
# Only walkable roads and paths. Ways that are members of a candidate hiking relation are loaded
# with any tags (ferries, cable cars, via ferratas, platforms …); they must never become part of
# a routed line – a cable car would be drawn as a straight line through the landscape.
ROUTABLE_HIGHWAYS = NETWORK_HIGHWAYS | {"primary", "primary_link"}
MIN_COMPONENT_NODES = 500
# With the official network (swissTLM3D Wanderwege, DECISIONS.md 64): edges on it are strongly
# preferred, everything off it is penalised – the signposted trail wins over a shorter shortcut.
FACTOR_OFFICIAL = 0.6
FACTOR_OFF_HIKING_REL = 1.3
FACTOR_OFF_FOOT = 1.7
FACTOR_OFF_ROAD = 2.6
FACTOR_OFF_MAIN_ROAD = 4.0
ROUTING_ALGO = "v3-official-or-plain"  # part of the routing cache key
MAX_DETOUR = 2.5  # routed length / sum of straight legs; above → implausible
SNAP_MAX_M = 1000.0  # lakes/summits are geocoded to their centre; snap distance is reported


@dataclass
class RouteResult:
    coords: list[Coord]
    way_ids: list[int]
    snap_m: list[float]


def routable(w: OsmWay) -> bool:
    t = w.tags
    if t.get("highway") not in ROUTABLE_HIGHWAYS:
        return False
    if t.get("foot") in NO_FOOT:
        return False
    return not (t.get("access") in NO_FOOT and t.get("foot") not in ("yes", "designated"))


def _base_factor(in_hiking_rel: bool, hw: str) -> float:
    if in_hiking_rel:
        return FACTOR_HIKING_REL
    if hw in FOOT_HIGHWAYS:
        return FACTOR_FOOT
    if hw in MAIN_ROADS:
        return FACTOR_MAIN_ROAD
    return FACTOR_ROAD


def _off_factor(in_hiking_rel: bool, hw: str) -> float:
    if hw in MAIN_ROADS:
        return FACTOR_OFF_MAIN_ROAD
    if in_hiking_rel:
        return FACTOR_OFF_HIKING_REL
    if hw in FOOT_HIGHWAYS:
        return FACTOR_OFF_FOOT
    return FACTOR_OFF_ROAD


OFFICIAL_MAX_EXTRA = 0.15  # official-network variant at most 15 % (or 500 m) longer …
OFFICIAL_MAX_EXTRA_M = 500.0  # … than the plain one, else it is a different route (Hardergrat)


def choose_route(graph: WayGraph, waypoints: list[Coord]) -> tuple[RouteResult | str, str]:
    """Route preferring the official network, compared with the plain variant over the same
    anchors. The official variant wins unless it is much longer (then it leaves the intended
    route, e.g. a ridge path that is not signposted) or fails. Returns (result, note)."""
    pref = graph.route(waypoints)
    if graph.official is None:
        return pref, ""
    plain = graph.route(waypoints, plain=True)
    if isinstance(pref, str):
        return plain, ("" if isinstance(plain, str) else
                       "Variante auf dem offiziellen Wanderwegnetz nicht möglich – kürzester Weg")
    if isinstance(plain, str):
        return pref, ""
    lp = sum(dist_m(a, b) for a, b in itertools.pairwise(plain.coords))
    lo = sum(dist_m(a, b) for a, b in itertools.pairwise(pref.coords))
    if lo <= max(lp * (1 + OFFICIAL_MAX_EXTRA), lp + OFFICIAL_MAX_EXTRA_M):
        return pref, ""
    return plain, (
        f"Variante auf dem offiziellen Wanderwegnetz wäre {(lo - lp) / 1000:.1f} km länger "
        "– nicht übernommen, kürzester Weg"
    )


class WayGraph:
    def __init__(
        self,
        ways: dict[int, OsmWay],
        hiking_way_ids: set[int],
        official: dict[int, bytes] | None = None,
    ) -> None:
        """``official``: per way one flag per edge (1 = on the official hiking network, see
        trail_network.official_edge_flags). None → the older factors without that network."""
        # edge: (to, cost, length, way id, plain cost). "cost" prefers the official network when
        # given; "plain cost" always uses the older factors (comparison, fallback; see route()).
        self.adj: dict[int, list[tuple[int, float, float, int, float]]] = defaultdict(list)
        self.loc: dict[int, Coord] = {}
        self.official = official
        for w in ways.values():
            hw = w.tags.get("highway", "")
            if not routable(w):
                continue
            base = _base_factor(w.id in hiking_way_ids, hw)
            if official is None:
                factors = [base] * (len(w.nodes) - 1)
            else:
                flags = official.get(w.id, b"")
                off = _off_factor(w.id in hiking_way_ids, hw)
                factors = [
                    FACTOR_OFFICIAL if i < len(flags) and flags[i] else off
                    for i in range(len(w.nodes) - 1)
                ]
            for a, b, ca, cb, factor in zip(w.nodes, w.nodes[1:], w.coords, w.coords[1:], factors):
                d = dist_m(ca, cb)
                self.loc[a], self.loc[b] = ca, cb
                self.adj[a].append((b, d * factor, d, w.id, d * base))
                self.adj[b].append((a, d * factor, d, w.id, d * base))
        # Snap only to nodes of sizeable connected components, so a start point does not land on
        # an isolated footway (station platform, building access) without connection.
        comp_size = self._component_sizes()
        self._grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for n, (x, y) in self.loc.items():
            if comp_size[n] >= MIN_COMPONENT_NODES:
                self._grid[(int(x * 200), int(y * 200))].append(n)

    def _component_sizes(self) -> dict[int, int]:
        size: dict[int, int] = {}
        for root in self.adj:
            if root in size:
                continue
            stack, members = [root], {root}
            while stack:
                u = stack.pop()
                for v, *_ in self.adj[u]:
                    if v not in members:
                        members.add(v)
                        stack.append(v)
            for m in members:
                size[m] = len(members)
        return size

    def snap(self, p: Coord) -> tuple[int, float] | None:
        gx, gy = int(p[0] * 200), int(p[1] * 200)
        best: tuple[int, float] | None = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for n in self._grid.get((gx + dx, gy + dy), ()):
                    d = dist_m(p, self.loc[n])
                    if best is None or d < best[1]:
                        best = (n, d)
        if best is None or best[1] > SNAP_MAX_M:
            return None
        return best

    def shortest(
        self, src: int, dst: int, plain: bool = False
    ) -> tuple[list[int], list[int]] | None:
        dist = {src: 0.0}
        prev: dict[int, tuple[int, int]] = {}
        heap = [(0.0, src)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == dst:
                break
            if d > dist.get(u, float("inf")):
                continue
            for v, cost, _, wid, cost_plain in self.adj[u]:
                nd = d + (cost_plain if plain else cost)
                if nd < dist.get(v, float("inf")):
                    dist[v] = nd
                    prev[v] = (u, wid)
                    heapq.heappush(heap, (nd, v))
        if dst not in dist:
            return None
        nodes, wids = [dst], []
        while nodes[-1] != src:
            u, wid = prev[nodes[-1]]
            nodes.append(u)
            wids.append(wid)
        return nodes[::-1], wids[::-1]

    def route(self, waypoints: list[Coord], plain: bool = False) -> RouteResult | str:
        """Route through all waypoints in order. Returns an error string on failure."""
        snapped = []
        for p in waypoints:
            s = self.snap(p)
            if s is None:
                return f"Punkt {p[1]:.5f}/{p[0]:.5f} liegt > {SNAP_MAX_M:.0f} m vom Wegnetz entfernt"
            snapped.append(s)
        coords: list[Coord] = []
        way_ids: list[int] = []
        for (a, _), (b, _) in itertools.pairwise(snapped):
            res = self.shortest(a, b, plain)
            if res is None:
                return "keine Verbindung im Wegnetz zwischen zwei Wegpunkten"
            nodes, wids = res
            part = [self.loc[n] for n in nodes]
            coords.extend(part if not coords else part[1:])
            way_ids.extend(w for w in wids if not way_ids or way_ids[-1] != w)
        straight = sum(dist_m(a, b) for a, b in itertools.pairwise(waypoints))
        routed = sum(dist_m(a, b) for a, b in itertools.pairwise(coords))
        if straight > 200 and routed > MAX_DETOUR * straight:
            return (
                f"Umweg-Verdacht: {routed / 1000:.1f} km Weg für {straight / 1000:.1f} km Luftlinie"
                " (Wegnetz vermutlich unterbrochen oder Punkt falsch)"
            )
        return RouteResult(coords, way_ids, [d for _, d in snapped])
