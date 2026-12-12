"""Geodesic helpers (WGS84 ellipsoid via pyproj.Geod, not haversine)."""

from __future__ import annotations

from collections.abc import Sequence

from pyproj import Geod

GEOD = Geod(ellps="WGS84")

Coord = tuple[float, float]  # (lon, lat)


def line_length_m(coords: Sequence[Coord]) -> float:
    if len(coords) < 2:
        return 0.0
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    return float(GEOD.line_length(lons, lats))


def dist_m(a: Coord, b: Coord) -> float:
    _, _, d = GEOD.inv(a[0], a[1], b[0], b[1])
    return float(d)


def min_dist_to_line_m(p: Coord, coords: Sequence[Coord]) -> float:
    """Distance from p to the nearest vertex of coords (tracks are dense; vertices suffice)."""
    return min(dist_m(p, c) for c in coords) if coords else float("inf")


def bbox(coords: Sequence[Coord]) -> tuple[float, float, float, float]:
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    return min(xs), min(ys), max(xs), max(ys)
