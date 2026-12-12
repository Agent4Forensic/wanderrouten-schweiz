"""Routable graph of the official network (pipeline/trailgraph.py): noding, merging, figures,
simplification, tiles."""

import gzip
import json
import struct

import pytest

from pipeline import trailgraph as tg
from pipeline.config import DATA


def L(pts, cat=0):
    return tg.Line([(float(x), float(y), float(z)) for x, y, z in pts], cat)


def test_gpkg_blob_linestring_z_keeps_heights():
    wkb = struct.pack("<BII", 1, 1002, 2) + struct.pack("<6d", 1, 2, 3, 4, 5, 6)
    header = b"GP" + bytes([0, 0b0000_0011]) + struct.pack("<i", 2056) + bytes(32)
    assert tg.parse_gpkg_lines3d(header + wkb) == [[(1.0, 2.0, 3.0), (4.0, 5.0, 6.0)]]


def test_ends_within_tolerance_become_one_node_but_not_across_levels():
    lines = [
        L([(0, 0, 500), (100, 0, 500)]),
        L([(100.4, 0.3, 500), (200, 0, 500)]),  # 0.5 m apart: same junction
        L([(100, 0.2, 520), (100, 100, 520)]),  # 20 m higher (bridge): not connected
    ]
    g = tg.build_graph(lines)
    # lines 0+1 merge through their degree-2 junction into one edge; the bridge stays separate
    assert len(g.edges) == 2
    comps = tg.components(len(g.nodes), g.edges)
    assert len(set(comps)) == 2
    assert g.stats["rejected_dz"] >= 1


def test_t_junction_on_line_interior_is_split():
    lines = [
        L([(0, 0, 500), (200, 0, 500)]),
        L([(100, 0.5, 500), (100, 100, 510)]),  # ends 0.5 m from the middle of line 0
    ]
    g = tg.build_graph(lines)
    assert g.stats["t_splits"] == 1
    assert len(g.edges) == 3  # 0–100, 100–200, branch
    assert len(set(tg.components(len(g.nodes), g.edges))) == 1
    deg = {}
    for e in g.edges:
        deg[e.a] = deg.get(e.a, 0) + 1
        deg[e.b] = deg.get(e.b, 0) + 1
    assert sorted(deg.values()) == [1, 1, 1, 3]


def test_crossing_without_shared_end_is_not_connected():
    lines = [L([(0, 0, 500), (200, 0, 500)]), L([(100, -100, 500), (100, 100, 500)])]
    g = tg.build_graph(lines)
    assert len(set(tg.components(len(g.nodes), g.edges))) == 2


def test_chains_merge_only_with_same_category_and_cycles_survive():
    lines = [
        L([(0, 0, 0), (10, 0, 0)], 0),
        L([(10, 0, 0), (20, 0, 0)], 0),
        L([(20, 0, 0), (30, 0, 0)], 1),  # Bergwanderweg: own edge
        L([(100, 0, 0), (110, 0, 0)]),  # closed ring of degree-2 nodes
        L([(110, 0, 0), (110, 10, 0)]),
        L([(110, 10, 0), (100, 0, 0)]),
    ]
    g = tg.build_graph(lines)
    cats = sorted(e.attr for e in g.edges)
    assert cats == [0, 0, 1]
    ring = [e for e in g.edges if e.pts[0][0] >= 100]
    assert len(ring) == 1 and ring[0].a == ring[0].b and len(ring[0].pts) == 4


def test_edge_figures_follow_the_swiss_formula_both_ways():
    # 1 km at 20 % up
    e = tg.Edge(0, 1, [(0.0, 0.0, 1000.0), (1000.0, 0.0, 1200.0)], 0)
    tg.edge_figures(e)
    assert e.length_m == pytest.approx(1000)
    assert e.up_m == pytest.approx(200, abs=10)
    assert e.down_m == 0
    assert e.t_fwd_s > e.t_bwd_s > 0  # uphill slower
    assert 20 * 60 < e.t_fwd_s < 35 * 60


def test_simplify_keeps_ends_and_height_bumps():
    flat = [(float(i), 0.0, 0.0) for i in range(11)]
    assert tg.simplify3d(flat) == [0, 10]
    bump = [(float(i), 0.0, 10.0 if i == 5 else 0.0) for i in range(11)]
    assert 5 in tg.simplify3d(bump)
    zig = [(0.0, 0.0, 0.0), (50.0, 5.0, 0.0), (100.0, 0.0, 0.0)]
    assert tg.simplify3d(zig) == [0, 1, 2]


def q(id_, a, b, lon, lat, attr=0):
    return tg.QEdge(id_, a, b, attr, 0, 1000, 60, 50, 3, 2, lon, lat, [0] * len(lon))


def test_tile_encoding_round_trip_and_border_edges():
    e1 = q(0, 0, 1, [8_050_000, 8_150_000], [46_550_000, 46_550_000])  # crosses x = 8.1°
    e2 = q(5, 1, 2, [8_150_000, 8_160_000, 8_170_000], [46_550_000, 46_560_000, 46_550_000], 1)
    assert tg.edge_tiles(e1) == {(80, 465), (81, 465)}
    raw = tg.encode_tile(81, 465, [e2, e1])
    tx, ty, edges = tg.decode_tile(gzip.compress(raw))
    assert (tx, ty) == (81, 465)
    assert [e.id for e in edges] == [0, 5]
    assert edges[1].lon == e2.lon and edges[1].lat == e2.lat and edges[1].attr == 1
    assert edges[0].t_fwd_s == 60 and edges[0].t_bwd_s == 50


def test_long_segment_through_a_tile_without_vertex():
    # diagonal through four tiles: the tile in between must also hold the edge (snapping)
    e = q(0, 0, 1, [8_005_000, 8_295_000], [46_405_000, 46_405_000])
    assert {(80, 464), (81, 464), (82, 464)} <= tg.edge_tiles(e)


def test_write_tiles(tmp_path):
    e1 = q(0, 0, 1, [8_050_000, 8_150_000], [46_550_000, 46_550_000])
    sizes = tg.write_tiles([e1], tmp_path)
    assert set(sizes) == {"80_465", "81_465"}
    for k in sizes:
        _, _, edges = tg.decode_tile((tmp_path / "t" / f"{k}.bin.gz").read_bytes())
        assert [x.id for x in edges] == [0]


INDEX = DATA / "trailgraph" / "index.json"


@pytest.mark.skipif(not INDEX.exists(), reason="Wegnetz nicht gebaut")
def test_built_network_size_and_topology():
    idx = json.loads(INDEX.read_text())
    assert idx["format"] == tg.GRAPH_FORMAT
    assert idx["bytes_total"] < 60e6
    sizes = sorted(idx["tiles"].values())
    assert sizes[len(sizes) // 2] < 300e3 and sizes[-1] < 600e3
    assert idx["largest_component_share"] > 0.99
    assert 50_000 < sum(idx["km"].values()) < 80_000  # Swiss hiking network ≈ 65'000 km
