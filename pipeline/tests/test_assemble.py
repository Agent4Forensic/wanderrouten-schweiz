from pipeline.assemble import assemble, member_way_ids, order_segments
from pipeline.geo import line_length_m

from .helpers import pt, rel, straight_ways, way


def test_unordered_members_are_walked_in_order():
    ways = straight_ways(4)
    r = rel(1, [("w", 102, ""), ("w", 100, ""), ("w", 103, ""), ("w", 101, "")])
    asm = assemble(r, {1: r}, ways, start=pt(0))
    assert len(asm.segments) == 1
    assert asm.coords[0] == pt(0) and asm.coords[-1] == pt(52)
    assert not asm.gaps_m


def test_orientation_follows_start_place():
    ways = straight_ways(3)
    r = rel(1, [("w", 100, ""), ("w", 101, ""), ("w", 102, "")])
    asm = assemble(r, {1: r}, ways, start=pt(39))
    assert asm.coords[0] == pt(39)


def test_side_roles_and_subrelations():
    ways = straight_ways(2)
    ways[200] = way(200, [50, 51], [pt(5, 5), pt(5, 9)])
    child = rel(2, [("w", 101, "")])
    parent = rel(1, [("w", 100, ""), ("r", 2, ""), ("w", 200, "alternative")])
    rels = {1: parent, 2: child}
    assert member_way_ids(parent, rels) == [100, 101]
    asm = assemble(parent, rels, ways, start=pt(0))
    assert len(asm.segments) == 1


def test_gap_is_measured_not_bridged():
    ways = straight_ways(1)
    ways[300] = way(300, [10, 11], [pt(20), pt(30)])  # 7 steps (~535 m) gap
    r = rel(1, [("w", 100, ""), ("w", 300, "")])
    asm = assemble(r, {1: r}, ways, start=pt(0))
    assert len(asm.segments) == 2
    assert 450 < asm.max_gap_m < 620


def test_small_gap_within_tolerance_is_joined():
    segs, gaps = order_segments([[pt(0), pt(10)], [pt(10.3), pt(20)]], start=pt(0))
    assert len(segs) == 1 and gaps == []


def test_ring_is_closed():
    nodes = [1, 2, 3, 4, 1]
    coords = [pt(0), pt(10), pt(10, 10), pt(0, 10), pt(0)]
    ways = {1: way(1, nodes[:3], coords[:3]), 2: way(2, nodes[2:], coords[2:])}
    r = rel(1, [("w", 1, ""), ("w", 2, "")])
    asm = assemble(r, {1: r}, ways, start=pt(0))
    assert asm.coords[0] == asm.coords[-1]
    assert line_length_m(asm.coords) > 0
