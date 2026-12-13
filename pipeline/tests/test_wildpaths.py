"""Paths outside the signed network, ties onto it, summit check, aerial classes (DECISIONS.md 101).
All offline: synthetic lines, no PBF, no tiles."""

import math

from pipeline import aerial
from pipeline import summitpaths as sp
from pipeline import trailgraph as tg
from pipeline import wildpaths as wp


def test_wanted_ways_skip_sidewalks_forbidden_and_areas():
    assert wp.wanted({"highway": "path", "sac_scale": "alpine_hiking"})
    assert wp.wanted({"highway": "track"})
    assert not wp.wanted({"highway": "footway", "footway": "sidewalk"})
    assert not wp.wanted({"highway": "path", "foot": "no"})
    assert not wp.wanted({"highway": "path", "access": "private"})
    assert wp.wanted({"highway": "path", "access": "private", "foot": "yes"})
    assert not wp.wanted({"highway": "path", "area": "yes"})
    assert not wp.wanted({"highway": "residential"})


def test_attribute_byte_carries_category_sac_visibility_and_via_ferrata():
    a = wp.attr_of({"highway": "path", "sac_scale": "demanding_mountain_hiking",
                    "trail_visibility": "bad"})
    assert a & 3 == wp.CAT_UNSIGNED
    assert (a >> wp.SAC_SHIFT) & 7 == 3
    assert (a >> wp.VIS_SHIFT) & 3 == 3
    assert a < 256
    assert wp.attr_of({"highway": "via_ferrata"}) & wp.FLAG_KLETTER
    # unknown values stay 0 = ungeprüft
    assert wp.attr_of({"highway": "path", "sac_scale": "T9"}) == wp.CAT_UNSIGNED
    k = wp.kind_of({"highway": "track", "surface": "gravel"})
    assert k & 7 == tg.WAY_FAHRWEG and (k >> tg.SURF_SHIFT) & 3 == tg.SURF_NATUR


class _Way:
    def __init__(self, wid, nodes, coords, tags):
        self.id, self.nodes, self.coords, self.tags = wid, nodes, coords, tags


def test_off_pieces_keep_only_stretches_off_the_signed_line(monkeypatch):
    # signed line along y = 0 (LV95 metres); OSM way runs on it, then climbs away to y = 300
    def near(x, y, tol):
        return abs(y) if abs(y) <= tol else None

    pts = [(0.0, 0.0), (200.0, 0.0), (200.0, 300.0)]
    monkeypatch.setattr(wp, "_TO_LV95", _Identity())
    ways = [_Way(1, [1, 2, 3], pts, {"highway": "path"})]
    pieces, _stats = wp.off_pieces(ways, near)
    assert len(pieces) == 1
    p = pieces[0]
    assert p.tie_a and not p.tie_b  # leaves the signed network at (200, ≤12)
    assert p.pts[0][1] <= wp.ON_NET_M and p.pts[-1] == (200.0, 300.0)
    assert 280 < p.length_m < 310
    # a detour that leaves the signed line and rejoins it, 18 m beside it: duplicate, not a path
    side = [_Way(2, [4, 5, 6, 7], [(0.0, 0.0), (40.0, 18.0), (260.0, 18.0), (300.0, 0.0)],
                 {"highway": "path"})]
    pieces2, st2 = wp.off_pieces(side, near)
    assert pieces2 == [] and st2["parallel_dropped"] == 1
    # the same 18 m beside, but a connector between two OSM ways (not tied): kept
    conn = [_Way(3, [8, 9], [(0.0, 18.0), (10.0, 18.0)], {"highway": "path"})]
    assert len(wp.off_pieces(conn, near)[0]) == 1


class _Identity:
    def transform(self, xs, ys):
        return list(xs), list(ys)


def test_tied_piece_connects_to_the_signed_line_and_takes_its_height():
    signed = [tg.Line([(0.0, 0.0, 1000.0), (200.0, 0.0, 1000.0)], 1)]
    # DEM heights 20 m too low near the tie; the piece starts 6 m off the line
    piece = wp.GraphPiece([(100.0, 6.0, 980.0), (100.0, 100.0, 1030.0), (100.0, 400.0, 1100.0)],
                          wp.attr_of({"highway": "path"}), 1, tie_a=True, tie_b=False)
    lines = list(signed)
    ends, st = tg.tie_pieces(lines, [piece])
    assert st["tied"] == 1 and ends == {2 * 1 + 0}
    assert lines[1].pts[0] == (100.0, 0.0, 1000.0)
    # offset fades: +20 m at the tie, (1 - 100/150) * 20 at 100 m, nothing far away
    assert math.isclose(lines[1].pts[1][2], 1030.0 + 20 * (1 - 94 / 150), abs_tol=0.5)
    assert lines[1].pts[2][2] == 1100.0
    g = tg.build_graph(lines, tie_ends=ends)
    comps = tg.components(len(g.nodes), g.edges)
    assert len(set(comps)) == 1  # one network: the planner can leave and rejoin the signed line
    assert sorted(e.attr & 3 for e in g.edges) == [1, 1, 3]


def test_two_pieces_tied_at_the_same_point_both_split_the_signed_line():
    lines = [tg.Line([(0.0, 0.0, 500.0), (200.0, 0.0, 500.0)], 0)]
    a = wp.GraphPiece([(100.0, 5.0, 500.0), (100.0, 80.0, 520.0)], 3, 1, True, False)
    b = wp.GraphPiece([(100.0, -5.0, 500.0), (100.0, -80.0, 480.0)], 3, 1, True, False)
    ends, _ = tg.tie_pieces(lines, [a, b])
    g = tg.build_graph(lines, tie_ends=ends)
    assert len(set(tg.components(len(g.nodes), g.edges))) == 1
    assert len(g.edges) == 4


def test_summit_status_from_the_nearest_mapped_line():
    s = [sp.Summit("A", "Gipfel", 0.0, 0.0, 2000.0), sp.Summit("B", "Gipfel", 1000.0, 0.0, 2100.0),
         sp.Summit("C", "Gipfel", 5000.0, 0.0, 2200.0)]

    def net_near(x, y, tol):
        return (10.0, 1) if x == 0 else None

    class Idx:
        def nearest(self, x, y, m):
            if x == 1000.0:
                w = _Way(7, [1, 2], [(0, 0), (1, 1)],
                         {"highway": "path", "sac_scale": "alpine_hiking"})
                return (120.0, w, [(1000.0, 120.0), (1000.0, 400.0)])
            return None

    rows, approaches = sp.classify(s, net_near, Idx())
    f = sp.ROW_FIELDS
    assert rows[0][f.index("status")] == "weg" and rows[0][f.index("src")] == "tlm"
    assert rows[1][f.index("status")] == "nah" and rows[1][f.index("sac")] == 4
    assert rows[2][f.index("status")] == "keiner" and rows[2][f.index("dist_m")] == -1
    # no trail_visibility in OSM: candidate for the aerial estimate
    assert [a["summit"] for a in approaches] == [1]


def test_aerial_classes_need_a_margin_over_the_control_lines():
    assert aerial.klass(None, None) == 0
    assert aerial.klass(0.7, 0.4) == 1
    assert aerial.klass(0.7, 0.65) == 2  # whole slope textured like a path: not clear
    assert aerial.klass(0.1, None) == 3
    assert aerial.klass(0.4, None) == 2
