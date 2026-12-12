"""Snapping catalogue routes onto the swissTLM3D graph (pipeline/snap.py, DECISIONS.md 72)."""

import itertools
import json
import math

import pytest

from pipeline import snap
from pipeline.config import DATA

X0, Y0 = 2_600_000.0, 1_200_000.0


def wgs(pts):
    """LV95 offsets (m) from (X0, Y0) → WGS84 coordinates of a track."""
    lon, lat = snap._TO_WGS.transform([X0 + x for x, _ in pts], [Y0 + y for _, y in pts])
    return [[a, b] for a, b in zip(lon, lat, strict=True)]


def net(rows):
    return snap.Net.from_lv95([(eid, a, b, attr, [(X0 + x, Y0 + y) for x, y in pts])
                               for eid, a, b, attr, pts in rows])


def lv95(coords):
    xs, ys = snap._TO_LV95.transform([c[0] for c in coords], [c[1] for c in coords])
    return [(x - X0, y - Y0) for x, y in zip(xs, ys, strict=True)]


# A straight Wanderweg 0→1000 m (edge 1, nodes 1–2), then a Bergwanderweg 1000→2000 m (edge 2,
# nodes 2–3)
LINE = [(1, 1, 2, 0, [(0, 0), (500, 0), (1000, 0)]),
        (2, 2, 3, 1, [(1000, 0), (1500, 0), (2000, 0)])]


def test_track_offset_from_path_is_snapped_onto_it_with_categories():
    n = net(LINE)
    pieces = snap.snap_route(n, [wgs([(0, 6), (700, -5), (2000, 4)])])
    assert all(p.intervals is not None for p in pieces)
    lines, _ = snap.draw_pieces(n, pieces)
    assert [ln["c"] for ln in lines] == [0, 1]
    for ln in lines:  # on the path, not on the track 4–6 m beside it
        assert all(abs(y) < 0.5 for _, y in lv95(ln["g"]))
    s = snap.route_summary(n, pieces, lines)
    assert s["share"] == 1.0
    assert s["km"]["wanderweg"] == pytest.approx(1.0, abs=0.02)
    assert s["km"]["bergwanderweg"] == pytest.approx(1.0, abs=0.02)
    assert s["unmatched_km"] == 0


def test_stretch_without_path_keeps_the_original_track_and_is_flagged():
    # network 0–600 and 1400–2000; the track leaves it in between over a hill at y = 150
    n = net([(1, 1, 2, 0, [(0, 0), (600, 0)]), (2, 3, 4, 0, [(1400, 0), (2000, 0)])])
    track = [(0, 0), (600, 0), (800, 150), (1200, 150), (1400, 0), (2000, 0)]
    pieces = snap.snap_route(n, [wgs(track)])
    kinds = ["m" if p.intervals is not None else "u" for p in pieces]
    assert kinds == ["m", "u", "m"]
    off = lv95(pieces[1].coords)
    # the original vertices are kept – no straight line across the gap
    assert any(abs(x - 800) < 1 and abs(y - 150) < 1 for x, y in off)
    assert any(abs(x - 1200) < 1 and abs(y - 150) < 1 for x, y in off)
    lines, _ = snap.draw_pieces(n, pieces)
    assert [ln["c"] for ln in lines] == [0, -1, 0]
    s = snap.route_summary(n, pieces, lines)
    assert 0.5 < s["share"] < 0.8
    assert s["unmatched_km"] > 0.5


def test_no_detour_is_invented_between_close_points():
    # the only network link between the two ends of a short gap is a 400 m loop
    rows = [(1, 1, 2, 0, [(0, 0), (500, 0)]),
            (2, 2, 3, 0, [(500, 0), (500, 200), (560, 200), (560, 0)]),
            (3, 3, 4, 0, [(560, 0), (1100, 0)])]
    n = net(rows)
    pieces = snap.snap_route(n, [wgs([(0, 0), (1100, 0)])])
    used = {eid for p in pieces for eid, _, _ in (p.intervals or ())}
    assert 2 not in used
    assert any(p.coords is not None for p in pieces)


def test_crossing_a_path_is_not_a_match():
    n = net([(1, 1, 2, 0, [(500, -500), (500, 500)])])
    pieces = snap.snap_route(n, [wgs([(0, 0), (1000, 0)])])
    assert [p.intervals for p in pieces] == [None]
    assert pieces[0].track_m == pytest.approx(1000, abs=1)


def test_out_and_back_on_the_same_path_is_drawn_once():
    n = net(LINE)
    pieces = snap.snap_route(n, [wgs([(0, 3), (1500, 3), (0, -3)])])
    lines, covered = snap.draw_pieces(n, pieces)
    drawn = sum(snap.Track.from_wgs(ln["g"]).length for ln in lines)
    assert drawn == pytest.approx(1500, abs=5)
    assert covered[1] == [(0.0, pytest.approx(1000))]
    # but the walked distance on the network counts both ways
    assert snap.route_summary(n, pieces, lines)["km"]["wanderweg"] == pytest.approx(2.0, abs=0.05)


def test_overview_draws_shared_stretches_once_and_lists_their_routes():
    rows = [(1, 1, 2, 0, [(0, 0), (1000, 0)]),
            (2, 2, 3, 0, [(1000, 0), (2000, 0)]),
            (3, 3, 4, 0, [(2000, 0), (3000, 0)]),
            (4, 2, 5, 1, [(1000, 0), (1000, 1000)])]
    n = net(rows)
    a = snap.snap_route(n, [wgs([(0, 0), (3000, 0)])])  # edges 1–2–3
    b = snap.snap_route(n, [wgs([(1000, 1000), (1000, 0), (2000, 0)])])  # edges 4–2
    _, ca = snap.draw_pieces(n, a)
    _, cb = snap.draw_pieces(n, b)
    ov = snap.build_overview(n, ["a", "b"], [ca, cb], [[], []])
    by_routes = {}
    for f in ov["features"]:
        key = tuple(ov["routes"][i] for i in ov["groups"][f["props"]["g"]])
        by_routes.setdefault(key, []).append(f)
    assert set(by_routes) == {("a",), ("a", "b"), ("b",)}
    shared = by_routes[("a", "b")]
    assert len(shared) == 1
    assert snap.Track.from_wgs(shared[0]["coords"]).length == pytest.approx(1000, abs=2)
    # route a alone: edges 1 and 3 are separate pieces (not connected through a node of their own)
    assert len(by_routes[("a",)]) == 2
    assert by_routes[("b",)][0]["props"]["c"] == 1


def test_overview_chains_consecutive_edges_of_the_same_routes():
    rows = [(1, 1, 2, 0, [(0, 0), (1000, 0)]),
            (2, 2, 3, 0, [(1000, 0), (2000, 0)]),
            (3, 4, 3, 0, [(3000, 0), (2000, 0)])]  # stored the other way round
    n = net(rows)
    p = snap.snap_route(n, [wgs([(0, 0), (3000, 0)])])
    _, cov = snap.draw_pieces(n, p)
    ov = snap.build_overview(n, ["a"], [cov], [[]])
    assert len(ov["features"]) == 1
    xy = lv95(ov["features"][0]["coords"])
    assert xy[0][0] == pytest.approx(0, abs=1) or xy[0][0] == pytest.approx(3000, abs=1)
    xs = [x for x, _ in xy]
    assert xs == sorted(xs) or xs == sorted(xs, reverse=True)
    assert snap.Track.from_wgs(ov["features"][0]["coords"]).length == pytest.approx(3000, abs=3)


def test_simplification_never_leaves_long_straight_segments():
    pts = [(x * 50.0, math.sin(x / 3) * 3) for x in range(41)]  # 2 km, nearly straight
    out = snap._dp(pts, pts, 20.0)
    assert len(out) < len(pts)
    assert all(math.dist(p, q) <= snap.DP_MAX_SEG_M for p, q in itertools.pairwise(out))


def test_unmatched_route_outside_the_network_stays_unchanged():
    n = net(LINE)
    track = [(0, 5000), (300, 5100), (600, 5000)]
    pieces = snap.snap_route(n, [wgs(track)])
    assert len(pieces) == 1 and pieces[0].coords is not None
    assert [(round(x), round(y)) for x, y in lv95(pieces[0].coords)] == track


def test_cache_round_trip():
    n = net(LINE)
    pieces = snap.snap_route(n, [wgs([(0, 0), (600, 300), (1200, 0), (2000, 0)])])
    back = snap._pieces_from_json(json.loads(json.dumps(snap._pieces_to_json(pieces))))
    assert len(back) == len(pieces)
    assert [p.intervals is None for p in back] == [p.intervals is None for p in pieces]


@pytest.mark.skipif(not (DATA / snap.OVERVIEW_COARSE.name).exists(), reason="Übersicht fehlt")
def test_real_overview_structure():
    ov = json.loads((DATA / snap.OVERVIEW_COARSE.name).read_text(encoding="utf-8"))
    assert len(ov["routes"]) > 900
    assert all(0 <= f["properties"]["g"] < len(ov["groups"]) for f in ov["features"])
    assert {f["properties"]["c"] for f in ov["features"]} <= {-1, 0, 1, 2}
    # every route appears somewhere in the overview
    seen = {ri for g in ov["groups"] for ri in g}
    assert seen == set(range(len(ov["routes"])))


# ---- kind of way (graph format 2 runs, DECISIONS.md 85)

PFAD, FAHRWEG, STRASSE, SPUR = 1, 2, 3, 4
NATUR = 2 << 3  # surface bits must not leak into the kind of way
# edge 1: 0–400 Strasse, 400–700 Fahrweg, 700–1000 Pfad; edge 2: Wegspur
WAYS = [(1, 1, 2, 0, [(0, 0), (500, 0), (1000, 0)],
         [(4000, STRASSE), (3000, FAHRWEG | NATUR), (3000, PFAD | NATUR)]),
        (2, 2, 3, 1, [(1000, 0), (2000, 0)], [(10000, SPUR)])]


def test_route_pieces_are_cut_where_the_kind_of_way_changes():
    n = net_w(WAYS)
    pieces = snap.snap_route(n, [wgs([(0, 5), (1000, -4), (2000, 3)])])
    lines, _ = snap.draw_pieces(n, pieces)
    assert [(ln["c"], ln.get("w")) for ln in lines] == [(0, STRASSE), (0, FAHRWEG), (0, PFAD),
                                                        (1, SPUR)]
    lens = [snap.Track.from_wgs(ln["g"]).length for ln in lines]
    assert lens == pytest.approx([400, 300, 300, 1000], abs=2)
    s = snap.route_summary(n, pieces, lines)
    assert s["km_way"] == pytest.approx({"strasse": 0.4, "fahrweg": 0.3, "pfad": 0.3,
                                         "wegspur": 1.0}, abs=0.01)


def test_way_order_follows_the_walking_direction():
    n = net_w(WAYS)
    pieces = snap.snap_route(n, [wgs([(1000, 3), (0, -3)])])  # against the edge
    lines, _ = snap.draw_pieces(n, pieces)
    assert [ln.get("w") for ln in lines] == [PFAD, FAHRWEG, STRASSE]
    xy = lv95(lines[0]["g"])
    assert xy[0][0] == pytest.approx(1000, abs=1) and xy[-1][0] == pytest.approx(700, abs=1)


def test_unknown_kind_of_way_is_not_written():
    n = net(LINE)  # no runs (format 1): nothing guessed
    lines, _ = snap.draw_pieces(n, snap.snap_route(n, [wgs([(0, 0), (2000, 0)])]))
    assert all("w" not in ln for ln in lines)
    assert snap.route_summary(n, snap.snap_route(n, [wgs([(0, 0), (2000, 0)])]),
                              lines)["km_way"] == {"ungeprueft": pytest.approx(2.0, abs=0.02)}


def test_overview_splits_at_way_changes_and_never_chains_different_ways():
    n = net_w(WAYS)
    p = snap.snap_route(n, [wgs([(0, 0), (2000, 0)])])
    _, cov = snap.draw_pieces(n, p)
    ov = snap.build_overview(n, ["a"], [cov], [[]])
    got = sorted((round(snap.Track.from_wgs(f["coords"]).length), f["props"]["c"],
                  f["props"].get("w")) for f in ov["features"])
    assert got == [(300, 0, PFAD), (300, 0, FAHRWEG), (400, 0, STRASSE), (1000, 1, SPUR)]


def test_tiny_way_runs_do_not_leave_slivers():
    rows = [(1, 1, 2, 0, [(0, 0), (1000, 0)], [(5000, PFAD), (2, FAHRWEG), (4998, PFAD)])]
    n = net_w(rows)
    lines, _ = snap.draw_pieces(n, snap.snap_route(n, [wgs([(0, 0), (1000, 0)])]))
    assert [ln.get("w") for ln in lines] == [PFAD]


def net_w(rows):
    return snap.Net.from_lv95([(eid, a, b, attr, [(X0 + x, Y0 + y) for x, y in pts], runs)
                               for eid, a, b, attr, pts, runs in rows])


@pytest.mark.skipif(not (DATA / snap.OVERVIEW_FINE.name).exists(), reason="Übersicht fehlt")
def test_real_overview_has_kind_of_way():
    ov = json.loads((DATA / snap.OVERVIEW_FINE.name).read_text(encoding="utf-8"))
    on_net = [f for f in ov["features"] if f["properties"]["c"] >= 0]
    with_way = [f for f in on_net if f["properties"].get("w")]
    assert len(with_way) / len(on_net) > 0.99
    assert {f["properties"]["w"] for f in with_way} <= {1, 2, 3, 4, 5, 6}
