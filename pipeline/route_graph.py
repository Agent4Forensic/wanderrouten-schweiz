"""Routing fallback: shortest walk on the OSM way network between geocoded waypoints.

Cost = geodesic length x factor. Ways that belong to any OSM hiking relation are preferred
(signposted Swiss hiking network), minor roads are penalised. The factors steer the search;
the published distance is always the true geodesic length of the resulting line.
"""

from __future__ import annotations

import heapq
import itertools
from collections import defaultdict
from dataclasses import dataclass

from .geo import Coord, dist_m
from .osm_extract import OsmWay

FOOT_HIGHWAYS = {"path", "footway", "track", "steps", "bridleway", "pedestrian"}
FACTOR_HIKING_REL = 0.7
FACTOR_FOOT = 1.0
FACTOR_ROAD = 1.6
FACTOR_MAIN_ROAD = 2.5  # village through-roads: only to close gaps (sidewalks are rarely mapped)
MAIN_ROADS = {"tertiary", "tertiary_link", "secondary", "secondary_link"}
MIN_COMPONENT_NODES = 500
MAX_DETOUR = 2.5  # routed length / sum of straight legs; above → implausible
SNAP_MAX_M = 1000.0  # lakes/summits are geocoded to their centre; snap distance is reported


@dataclass
class RouteResult:
    coords: list[Coord]
    way_ids: list[int]
    snap_m: list[float]


class WayGraph:
    def __init__(self, ways: dict[int, OsmWay], hiking_way_ids: set[int]) -> None:
        self.adj: dict[int, list[tuple[int, float, float, int]]] = defaultdict(list)
        self.loc: dict[int, Coord] = {}
        for w in ways.values():
            hw = w.tags.get("highway", "")
            if w.id in hiking_way_ids:
                factor = FACTOR_HIKING_REL
            elif hw in FOOT_HIGHWAYS:
                factor = FACTOR_FOOT
            elif hw in MAIN_ROADS:
                factor = FACTOR_MAIN_ROAD
            else:
                factor = FACTOR_ROAD
            for a, b, ca, cb in zip(w.nodes, w.nodes[1:], w.coords, w.coords[1:]):
                d = dist_m(ca, cb)
                self.loc[a], self.loc[b] = ca, cb
                self.adj[a].append((b, d * factor, d, w.id))
                self.adj[b].append((a, d * factor, d, w.id))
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

    def shortest(self, src: int, dst: int) -> tuple[list[int], list[int]] | None:
        dist = {src: 0.0}
        prev: dict[int, tuple[int, int]] = {}
        heap = [(0.0, src)]
        while heap:
            d, u = heapq.heappop(heap)
            if u == dst:
                break
            if d > dist.get(u, float("inf")):
                continue
            for v, cost, _, wid in self.adj[u]:
                nd = d + cost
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

    def route(self, waypoints: list[Coord]) -> RouteResult | str:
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
            res = self.shortest(a, b)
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
