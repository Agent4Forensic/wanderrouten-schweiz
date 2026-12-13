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
    signed = sum(v for k, v in idx["km"].items() if k != "nicht_signalisiert")
    assert 50_000 < signed < 80_000  # Swiss hiking network ≈ 65'000 km
    # unsigned OSM paths linked to the network (DECISIONS Nr. 101); 0 when built with --no-wild
    assert idx["km"].get("nicht_signalisiert", 0) < 150_000


# ---------------------------------------------------------------- format 2 (DECISIONS.md 82)


def test_way_and_surface_codes_only_from_real_values():
    assert tg.way_code("1m Weg") == tg.WAY_PFAD
    assert tg.way_code("2m Weg") == tg.WAY_FAHRWEG
    for v in ("3m Strasse", "4m Strasse", "6m Strasse", "10m Strasse", "Ausfahrt", "Einfahrt"):
        assert tg.way_code(v) == tg.WAY_STRASSE
    assert tg.way_code("Markierte Spur") == tg.WAY_SPUR
    assert tg.way_code("Platz") == tg.WAY_PLATZ
    assert tg.way_code("Verbindung") == tg.WAY_VERBINDUNG
    assert tg.way_code(None) == tg.way_code("etwas Neues") == tg.WAY_UNCHECKED
    assert tg.surface_code("Hart") == tg.SURF_HART
    assert tg.surface_code("Natur") == tg.SURF_NATUR
    assert tg.surface_code("k_W") == tg.surface_code(None) == tg.SURF_UNCHECKED  # keine Wertangabe
    k = tg.kind_of("2m Weg", "Hart")
    assert k & 7 == tg.WAY_FAHRWEG and k >> tg.SURF_SHIFT == tg.SURF_HART


def test_kind_runs_follow_the_merged_chain_and_do_not_split_edges():
    fahr = tg.kind_of("2m Weg", "Natur")
    pfad = tg.kind_of("1m Weg", "k_W")
    lines = [
        tg.Line([(0.0, 0.0, 0.0), (100.0, 0.0, 0.0)], 0, fahr),
        tg.Line([(100.0, 0.0, 0.0), (130.0, 0.0, 0.0)], 0, fahr),
        tg.Line([(130.0, 0.0, 0.0), (330.0, 0.0, 0.0)], 0, pfad),
    ]
    g = tg.build_graph(lines)
    assert len(g.edges) == 1  # same category: one edge as in format 1
    e = g.edges[0]
    runs = e.runs if e.pts[0][0] == 0 else [(m, k) for m, k in reversed(e.runs)]
    assert [k for _, k in runs] == [fahr, pfad]
    assert runs[0][0] == pytest.approx(130) and runs[1][0] == pytest.approx(200)


def test_quantise_runs_add_up_exactly():
    assert tg.quantise_runs([(130.0, 2), (200.0, 1)], 3301) == [(1300, 2), (2001, 1)]
    assert tg.quantise_runs([(0.01, 2), (100.0, 1)], 1000) == [(1000, 1)]
    assert tg.quantise_runs([], 50) == [(50, 0)]
    r = tg.quantise_runs([(10.0, 1), (10.0, 1), (10.0, 2)], 300)
    assert r == [(200, 1), (100, 2)]


def test_gradient_windows_and_steepest_50_m():
    # 100 m flat, 100 m at 30 %, 100 m at 10 %
    pts = [(0.0, 0.0, 1000.0), (100.0, 0.0, 1000.0), (200.0, 0.0, 1030.0), (300.0, 0.0, 1040.0)]
    e = tg.Edge(0, 1, pts, 0)
    tg.edge_figures(e)
    assert e.grade_max_pct == pytest.approx(30)
    assert e.grade_win == [1, 1, 4, 4, 2, 2]  # flach, flach, sehr steil ×2, mässig ×2
    # downhill counts as steep, too
    back = tg.Edge(1, 0, list(reversed(pts)), 0)
    tg.edge_figures(back)
    assert back.grade_win == [2, 2, 4, 4, 1, 1]


def test_gradient_short_edges_and_classes():
    e = tg.Edge(0, 1, [(0.0, 0.0, 0.0), (15.0, 0.0, 5.0)], 0)
    tg.grade_figures(e)
    assert e.grade_max_pct is None and e.grade_win == [0]  # < 20 m: ungeprüft
    e = tg.Edge(0, 1, [(0.0, 0.0, 0.0), (40.0, 0.0, 8.0)], 0)
    tg.grade_figures(e)
    assert e.grade_max_pct == pytest.approx(20) and e.grade_win == [3]
    assert [tg.grade_class(v) for v in (0, 4.9, 5, 14.9, 15, 25, 39.9, 40, -60)] == [
        1, 1, 2, 2, 3, 4, 4, 5, 5]


def test_format_2_round_trip_and_format_1_still_readable():
    e = q(3, 0, 1, [8_050_000, 8_060_000], [46_550_000, 46_550_000])
    e.runs = [(400, tg.kind_of("2m Weg", "Hart")), (600, tg.kind_of("1m Weg", "Natur"))]
    e.grade_max = 287
    e.grade_win = [1, 1, 3, 3, 3, 0, 5]
    _, _, (d,) = tg.decode_tile(tg.encode_tile(80, 465, [e]))
    assert d.runs == e.runs and d.grade_max == 287 and d.grade_win == e.grade_win
    raw1 = tg.encode_tile(80, 465, [e], fmt=1)
    _, _, (d1,) = tg.decode_tile(raw1)
    assert d1.runs == [] and d1.grade_max == 0 and d1.grade_win == []  # = ungeprüft
    assert (d1.lon, d1.lat, d1.attr, d1.t_fwd_s) == (d.lon, d.lat, d.attr, d.t_fwd_s)
    assert raw1[4] == 1 and tg.encode_tile(80, 465, [e])[4] == 2
    with pytest.raises(ValueError):
        tg.decode_tile(tg.MAGIC + bytes([3, 0, 0, 0]))


@pytest.mark.skipif(not INDEX.exists(), reason="Wegnetz nicht gebaut")
def test_built_network_has_kind_surface_and_gradient():
    idx = json.loads(INDEX.read_text())
    if idx["format"] < 2:
        pytest.skip("Wegnetz noch im Format 1")
    way, surf, grade = idx["km_way"], idx["km_surface"], idx["km_grade"]
    total = sum(idx["km"].values())
    for d in (way, surf, grade):
        assert abs(sum(d.values()) - total) < 0.01 * total
    assert way["pfad"] > 0 and way["fahrweg"] > 0 and way["strasse"] > 0
    assert surf["hart"] > 0 and surf["natur"] > 0
    # one real tile: runs cover the edge exactly, window classes valid
    k = next(iter(idx["tiles"]))
    _, _, edges = tg.decode_tile((INDEX.parent / "t" / f"{k}.bin.gz").read_bytes())
    for e in edges:
        assert sum(m for m, _ in e.runs) == e.length_dm
        assert e.grade_win and all(0 <= c <= 5 for c in e.grade_win)
