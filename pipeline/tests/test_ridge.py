"""Ridge share (pipeline/ridge.py) on a synthetic height model – no network."""

from __future__ import annotations

import math

import pytest

from pipeline import ridge as R


def model(fn):
    """Height model from a function of planar metres (x, y) → z."""
    return lambda pts: [fn(x, y) for x, y in pts]


def line(x0: float, x1: float, y: float = 0.0, step: float = 10.0) -> list[tuple[float, float]]:
    n = round((x1 - x0) / step)
    return [(x0 + i * step, y) for i in range(n + 1)]


SHARP = model(lambda x, y: 1000 - 0.7 * abs(y))  # crest along the x axis, ~35° flanks


def test_sharp_ridge_whole_route():
    res = R.ridge_from_line(line(0, 3000), SHARP)
    assert res.km == pytest.approx(3.0, abs=0.01)
    assert res.share == pytest.approx(1.0, abs=0.01)
    assert res.segments_km == [(0.0, 3.0)]
    assert res.is_ridge_route and res.as_json()["walk"] is True


def test_ridge_independent_of_direction():
    a = math.radians(37)
    rot = model(lambda x, y: 1000 - 0.7 * abs(-x * math.sin(a) + y * math.cos(a)))
    pts = [(i * 10 * math.cos(a), i * 10 * math.sin(a)) for i in range(201)]
    assert R.ridge_from_line(pts, rot).share == pytest.approx(1.0, abs=0.01)


@pytest.mark.parametrize(
    "fn",
    [
        lambda x, y: 1000 + 0.5 * y,  # slope traverse: one side up
        lambda x, y: 1000 + 0.5 * abs(y),  # valley floor
        lambda x, y: 500.0,  # lake shore / plain
        lambda x, y: 1000 - 0.1 * abs(y),  # broad back: only 6 m lower at 60 m
        lambda x, y: 1000 + 0.2 * x + 0.3 * y,  # steep climb across a slope
    ],
)
def test_not_a_ridge(fn):
    res = R.ridge_from_line(line(0, 2000), model(fn))
    assert res.km == 0 and res.segments_km == [] and not res.is_ridge_route


def test_ridge_only_in_the_middle_and_route_length_scaling():
    fn = model(lambda x, y: 1000 - (0.7 * abs(y) if 1000 <= x <= 2000 else 0.0))
    res = R.ridge_from_line(line(0, 3000), fn)
    (a, b), = res.segments_km
    assert a == pytest.approx(1.0, abs=0.05) and b == pytest.approx(2.0, abs=0.05)
    # km are scaled to the profile length (e.g. 3.3 km measured on the full-resolution track)
    res2 = R.ridge_from_line(line(0, 3000), fn, length_m=3300)
    assert res2.segments_km[0][0] == pytest.approx(1.1, abs=0.06)
    assert res2.share == pytest.approx(res.share, abs=0.02)


def test_short_gap_closed_long_gap_kept():
    def fn(gap_lo, gap_hi):
        return model(lambda x, y: 1000 - (0.0 if gap_lo <= x <= gap_hi else 0.7 * abs(y)))

    short = R.ridge_from_line(line(0, 2000), fn(1000, 1040))  # 40 m saddle → one stretch
    assert len(short.segments_km) == 1
    long = R.ridge_from_line(line(0, 2000), fn(800, 1200))  # 400 m off the crest → two
    assert len(long.segments_km) == 2


def test_short_hump_dropped():
    fn = model(lambda x, y: 1000 - (0.7 * abs(y) if 1000 <= x <= 1080 else 0.0))
    assert R.ridge_from_line(line(0, 2000), fn).segments_km == []


def test_missing_heights_count_as_not_ridge():
    def fn(pts):
        return [None if x > 1500 else 1000 - 0.7 * abs(y) for x, y in pts]

    res = R.ridge_from_line(line(0, 3000), fn)
    assert res.unknown > 0
    assert res.segments_km[0][1] <= 1.55


def test_classify_needs_both_sides_and_both_distances():
    # centre, L30, R30, L60, R60
    assert R.classify([100, 90, 90, 80, 80]) == [True]
    assert R.classify([100, 90, 110, 80, 80]) == [False]  # one side up near the path
    assert R.classify([100, 97, 97, 80, 80]) == [False]  # < 4 m drop at 30 m
    assert R.classify([100, 90, 90, 92, 80]) == [False]  # < 12 m drop at 60 m
    assert R.classify([100, None, 90, 80, 80]) == [None]


def test_runs_gap_and_min_length():
    d = [i * 30.0 for i in range(20)]
    flags = [False] * 20
    for k in (2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 18):
        flags[k] = True
    # 7–8 is a 60-m gap (closed), 18 alone is 30 m and 120 m away (dropped)
    assert R.runs(d, flags) == [(45.0, 405.0)]


@pytest.mark.parametrize(
    "km,share,walk",
    [(1.0, 0.1, True), (1.4, 0.05, False), (0.9, 0.3, True), (0.9, 0.2, False), (0.4, 0.5, False),
     (16, 0.8, True)],
)
def test_ridge_walk_threshold(km, share, walk):
    assert R.is_ridge_route(km, share) is walk


def test_walked_line_and_annotate():
    feat_line = {"geometry": {"type": "MultiLineString", "coordinates": [[[7.0, 46.0], [7.01, 46.0]],
                                                                       [[7.01, 46.0], [7.02, 46.0]]]},
                 "properties": {"walked_geometry": None}}
    assert len(R.walked_lonlat(feat_line)) == 4
    routes = [{"id": "a"}, {"id": "b"}]
    feats = {"a": {"geometry": {"type": "LineString", "coordinates": [[7.0, 46.0], [7.03, 46.0]]},
                   "properties": {"profile": {"d": [0, 2400]}}}}
    # height model in LV95: crest along the walked line (distance to the line in metres)
    import pipeline.elevation as E

    (ax, ay), (bx, by) = E.to_lv95((7.0, 46.0)), E.to_lv95((7.03, 46.0))
    ln = math.hypot(bx - ax, by - ay)

    def dist(x, y):
        return abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / ln

    stats = R.annotate(routes, feats, heights=model(lambda x, y: 2000 - 0.7 * dist(x, y)),
                       log=lambda s: None)
    assert routes[1]["ridge"] is None
    g = routes[0]["ridge"]
    assert g["walk"] is True and g["share"] > 0.95
    assert g["segments_km"][0][1] == pytest.approx(2.4, abs=0.01)  # scaled to the profile length
    assert stats["routes"] == 1 and stats["ridge_routes"] == 1
