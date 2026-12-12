from pipeline.geo import line_length_m
from pipeline.match import choose, endpoint_tol, evaluate, similar
from pipeline.route_graph import MIN_COMPONENT_NODES, WayGraph
from pipeline.seed import Seed

from .helpers import pt, rel, straight_ways, way


def seed(type_hint="one-way", via=()):
    return Seed("x", "X", "R", "a", "b", "x", type_hint, "T2", tuple(via))


def test_endpoint_tolerance_scales_with_route_length():
    assert endpoint_tol(pt(0), pt(10)) < 600
    assert endpoint_tol(pt(0), pt(400)) == 1500


def test_relation_with_matching_endpoints_is_accepted():
    ways = straight_ways(4)
    r = rel(1, [("w", i, "") for i in ways])
    c = evaluate(seed(), r, {1: r}, ways, pt(0), pt(52))
    assert c.verdict == "full"
    assert line_length_m(c.coords) > 3500


def test_relation_missing_a_via_point_is_rejected():
    ways = straight_ways(4)
    r = rel(1, [("w", i, "") for i in ways])
    c = evaluate(seed(), r, {1: r}, ways, pt(0), pt(52), vias=(pt(26, 30),))
    assert "Zwischenpunkt" in c.verdict


def test_longer_relation_is_clipped():
    ways = straight_ways(6)
    r = rel(1, [("w", i, "") for i in ways])
    c = evaluate(seed(), r, {1: r}, ways, pt(13), pt(39))
    assert c.verdict == "clip"
    assert c.coords[0] == pt(13) and c.coords[-1] == pt(39)


def test_duplicate_relations_are_not_ambiguous():
    ways = straight_ways(4)
    r1 = rel(1, [("w", i, "") for i in ways])
    r2 = rel(2, [("w", i, "") for i in reversed(list(ways))])
    rels = {1: r1, 2: r2}
    cands = [evaluate(seed(), r, rels, ways, pt(0), pt(52)) for r in (r1, r2)]
    win, note = choose(cands)
    assert win is not None and "denselben Weg" in note
    assert similar(cands[0].coords, cands[1].coords) == 1.0


def _grid(n=30):
    """n x n lattice of footpaths, 0.001° spacing; big enough to be a 'main' component."""
    ways, wid = {}, 1
    nid = lambda i, j: i * 1000 + j + 1
    for i in range(n):
        for j in range(n):
            if i + 1 < n:
                ways[wid] = way(wid, [nid(i, j), nid(i + 1, j)], [pt(i, j), pt(i + 1, j)])
                wid += 1
            if j + 1 < n:
                ways[wid] = way(wid, [nid(i, j), nid(i, j + 1)], [pt(i, j), pt(i, j + 1)])
                wid += 1
    return ways


def test_routing_on_grid():
    assert 30 * 30 >= MIN_COMPONENT_NODES
    g = WayGraph(_grid(), set())
    res = g.route([pt(0, 0), pt(10, 0), pt(10, 10)])
    assert not isinstance(res, str)
    assert line_length_m(res.coords) == pytest_approx(line_length_m([pt(0, 0), pt(10, 0), pt(10, 10)]))


def test_isolated_piece_is_not_used_for_snapping():
    ways = _grid()
    ways[99999] = way(99999, [900001, 900002], [pt(40, 40), pt(41, 40)])
    g = WayGraph(ways, set())
    assert g.snap(pt(40, 40)) is None or g.snap(pt(40, 40))[0] not in (900001, 900002)


def test_detour_is_refused():
    # two grid halves joined only far away: direct distance short, path long
    ways = {}
    wid = 1
    for k in range(600):  # long U-shaped corridor
        ways[wid] = way(wid, [k, k + 1], [pt(0, k * 0.1), pt(0, (k + 1) * 0.1)])
        wid += 1
    for k in range(40):
        ways[wid] = way(wid, [600 + k, 601 + k], [pt(k * 0.1, 60), pt((k + 1) * 0.1, 60)])
        wid += 1
    for k in range(600):
        ways[wid] = way(wid, [640 + k, 641 + k], [pt(4, 60 - k * 0.1), pt(4, 60 - (k + 1) * 0.1)])
        wid += 1
    g = WayGraph(ways, set())
    res = g.route([pt(0, 0), pt(4, 0)])  # ~306 m apart, path ~13.6 km
    assert isinstance(res, str) and "Umweg" in res


def pytest_approx(x):
    import pytest

    return pytest.approx(x, rel=1e-6)
