"""Official hiking network (swissTLM3D): matching, artifact detection, routing preference, cache."""

import struct

from pipeline import trail_network as tn
from pipeline.geo import line_length_m
from pipeline.route_graph import WayGraph, routable

from .helpers import pt, way

# helpers.pt: 0.001° steps; at 46.5° N that is ~76.5 m east / ~111 m north per step.


def lv(points):
    return tn.to_lv95(points)


def net_of(*lines, cat="Wanderweg"):
    return tn.TrailNetwork.from_lines([(lv(line), cat) for line in lines])


def straight(n, j=0.0, step=1.0):
    return [pt(i * step, j) for i in range(int(n / step) + 1)]


def test_gpkg_blob_linestring_z_is_parsed_to_2d():
    wkb = struct.pack("<BII", 1, 1002, 2) + struct.pack("<6d", 1, 2, 3, 4, 5, 6)
    header = b"GP" + bytes([0, 0b0000_0011]) + struct.pack("<i", 2056) + bytes(32)
    assert tn.parse_gpkg_lines(header + wkb) == [[(1.0, 2.0), (4.0, 5.0)]]


def test_gpkg_blob_multilinestring():
    line = struct.pack("<BII", 1, 2, 2) + struct.pack("<4d", 0, 0, 1, 1)
    wkb = struct.pack("<BII", 1, 5, 2) + line + line
    header = b"GP" + bytes([0, 0b0000_0001]) + struct.pack("<i", 2056)
    assert len(tn.parse_gpkg_lines(header + wkb)) == 2


def test_track_on_network_has_full_share_and_categories():
    net = tn.TrailNetwork.from_lines([(lv(straight(20)), "Bergwanderweg")])
    m = tn.match_track([straight(20)], net)
    assert m.share == 1.0
    assert m.off_km == []
    assert abs(m.categories["bergwanderweg"] - m.length_km) < 0.02
    assert m.categories["wanderweg"] == 0


def test_offset_within_tolerance_counts_as_on_network():
    net = net_of(straight(20))
    shifted = [(x, y + 0.00008) for x, y in straight(20)]  # ~9 m north
    assert tn.match_track([shifted], net).share == 1.0
    far = [(x, y + 0.0003) for x, y in straight(20)]  # ~33 m north
    assert tn.match_track([far], net).share == 0.0


def test_detour_off_network_is_reported_with_km_range():
    # network along j=0; the track leaves it between i=8 and i=12 via j=3 (~330 m away)
    net = net_of(straight(20))
    track = straight(8) + [pt(8, 3), pt(12, 3)] + [pt(i) for i in range(12, 21)]
    m = tn.match_track([track], net)
    assert 0.5 < m.share < 0.9
    assert len(m.off_km) == 1
    a, b = m.off_km[0]
    # off from ~0.6 km (start of the climb at i=8) to ~1.6 km; total track ≈ 1.53 + 0.67
    assert 0.55 < a < 0.7 and b - a > 0.6
    assert tn.check_text(m.share, m.length_km, m.outside_km).endswith(
        "nicht auf signalisiertem Wanderweg (swissTLM3D) – Verlauf vor Ort prüfen"
    )


def test_short_off_pieces_are_merged_or_dropped():
    samples = [tn.Sample(0, 0, k * 0.01, 10.0) for k in range(100)]
    on = [True] * 100
    for k in (10, 11):  # 20 m off: below MIN_OFF_RUN_M
        on[k] = False
    for k in list(range(40, 46)) + list(range(48, 54)):  # two 60 m runs, 20 m apart → one
        on[k] = False
    runs = tn.off_runs(samples, on)
    assert runs == [[0.4, 0.54]]


def test_outside_switzerland_is_not_counted_as_off_network():
    net = net_of(straight(10))
    track = straight(20)
    m = tn.match_track([track], net, inside=lambda p: p[0] < pt(10)[0] + 0.0001)
    assert m.share == 1.0
    assert m.off_km == []
    assert m.outside_km > 0.6
    assert tn.check_text(m.share, m.length_km, m.outside_km) is None


def test_no_check_text_from_90_percent():
    assert tn.check_text(0.9, 10, 0) is None
    assert tn.check_text(0.85, 10, 0).startswith("1,5 km")


def test_straight_jump_off_network_is_an_artifact():
    net = net_of(straight(5), [pt(i) for i in range(10, 16)])
    track = straight(5) + [pt(i) for i in range(10, 16)]  # pt(5) → pt(10): ~380 m, no network
    art = tn.detect_artifacts([track], net)
    assert len(art.jumps) == 1 and art.jumps[0][1] > 350
    # the same straight leg on the network is no artifact
    assert not tn.detect_artifacts([track], net_of(straight(15))).jumps


def test_back_and_forth_spike_off_network_is_detected():
    net = net_of(straight(10))
    track = straight(5) + [pt(5, 2), pt(5, 0)] + [pt(i) for i in range(6, 11)]
    art = tn.detect_artifacts([track], net)
    assert len(art.spikes) == 1
    # a spur on the official network (summit path) is not an artifact
    net2 = net_of(straight(10), [pt(5), pt(5, 2)])
    assert not tn.detect_artifacts([track], net2).spikes


def test_zigzag_off_network_vs_switchbacks_on_network():
    zig = [pt(i * 0.3, 0.2 * (i % 2)) for i in range(20)]  # ~23 m steps, alternating ±22 m
    art = tn.detect_artifacts([zig], net_of(straight(1)))
    assert art.zigzags
    assert not tn.detect_artifacts([zig], net_of(zig)).zigzags


def _ladder():
    """Two parallel routes from A to B: a short direct one (not official) and a longer official
    one; plus a ferry way that would be the shortest of all."""
    ways = {
        1: way(1, [1, 2, 3], [pt(0), pt(5), pt(10)], highway="path"),
        2: way(2, [1, 10, 11, 3], [pt(0), pt(0, 3), pt(10, 3), pt(10)], highway="path"),
        3: way(3, [1, 3], [pt(0), pt(10)], route="ferry"),
    }
    official = {1: b"\x00\x00", 2: b"\x01\x01\x01", 3: b"\x00"}
    return ways, official


def test_router_prefers_official_network():
    ways, official = _ladder()
    import pipeline.route_graph as rg

    old = rg.MIN_COMPONENT_NODES
    rg.MIN_COMPONENT_NODES = 1
    try:
        g_plain = WayGraph(ways, set())
        g_off = WayGraph(ways, set(), official)
        a = g_plain.route([pt(0), pt(10)])
        b = g_off.route([pt(0), pt(10)])
    finally:
        rg.MIN_COMPONENT_NODES = old
    assert a.way_ids == [1]
    assert b.way_ids == [2]
    assert line_length_m(b.coords) > line_length_m(a.coords)


def test_ferries_lifts_and_via_ferratas_are_never_routed():
    assert not routable(way(1, [1, 2], [pt(0), pt(1)], route="ferry"))
    assert not routable(way(1, [1, 2], [pt(0), pt(1)], aerialway="gondola"))
    assert not routable(way(1, [1, 2], [pt(0), pt(1)], highway="via_ferrata"))
    assert not routable(way(1, [1, 2], [pt(0), pt(1)], highway="path", foot="no"))
    assert routable(way(1, [1, 2], [pt(0), pt(1)], highway="path"))
    ways, _ = _ladder()
    g = WayGraph(ways, set())
    assert all(w != 3 for edges in g.adj.values() for *_, w in edges)


def test_official_edge_flags():
    net = net_of(straight(10))
    w_on = way(1, [1, 2], [pt(0), pt(10)])
    w_off = way(2, [3, 4, 5], [pt(0, 1), pt(5, 1), pt(5)])
    flags = tn.official_edge_flags([w_on, w_off], net)
    assert flags[1] == b"\x01"
    assert flags[2] == b"\x00\x00"


def test_result_cache_roundtrip(tmp_path):
    c = tn.ResultCache(tmp_path / "c.json.gz")
    k = c.key("match", "abc", 1)
    assert c.key("match", "abc", 1) == k and c.key("match", "abc", 2) != k
    assert c.get(k) is None
    c.put(k, {"share": 0.5})
    c.save()
    c2 = tn.ResultCache(tmp_path / "c.json.gz")
    assert c2.get(k) == {"share": 0.5} and c2.hits == 1
    c2.save(keep=set())
    assert tn.ResultCache(tmp_path / "c.json.gz").data == {}


def test_annotate_sets_field_source_and_check(tmp_path):
    net = net_of(straight(8))
    track = straight(8) + [pt(8, 3), pt(16, 3)]
    routes = [{"id": "a", "track": "data/tracks/a.geojson"}, {"id": "b", "track": None}]
    feats = {
        "a": {
            "geometry": {"type": "LineString", "coordinates": track},
            "properties": {"detail": {"sources": [], "checks": []}},
        }
    }
    found = tn.annotate(routes, feats, net, tn.ResultCache(tmp_path / "r.json.gz"))
    assert routes[1]["trail_network"] is None
    tnet = routes[0]["trail_network"]
    assert set(tnet) == {"share", "off_km", "categories", "outside_km"}
    assert tnet["share"] < 0.9
    detail = feats["a"]["properties"]["detail"]
    assert detail["sources"][-1]["field"] == "trail_network"
    assert "nicht auf signalisiertem Wanderweg" in detail["checks"][-1]
    assert "a" in found


def test_much_longer_official_variant_is_not_taken():
    """Official detour > 15 % / 500 m longer → it is a different route: keep the plain one."""
    import pipeline.route_graph as rg

    ways = {
        1: way(1, [1, 2, 3], [pt(0), pt(5), pt(10)], highway="path"),
        2: way(2, [1, 10, 11, 3], [pt(0), pt(0, 4), pt(10, 4), pt(10)], highway="path"),
    }
    official = {1: b"\x00\x00", 2: b"\x01\x01\x01"}
    old = rg.MIN_COMPONENT_NODES
    rg.MIN_COMPONENT_NODES = 1
    try:
        g = WayGraph(ways, set(), official)
        res, note = rg.choose_route(g, [pt(0), pt(10)])
        res_short, note_short = rg.choose_route(*_ladder_graph(rg))
    finally:
        rg.MIN_COMPONENT_NODES = old
    assert res.way_ids == [1] and "nicht übernommen" in note
    assert res_short.way_ids == [2] and note_short == ""


def _ladder_graph(rg):
    """Official variant only ~110 m longer: taken."""
    ways = {
        1: way(1, [1, 2, 3], [pt(0), pt(5), pt(10)], highway="path"),
        2: way(2, [1, 10, 11, 3], [pt(0), pt(0, 0.5), pt(10, 0.5), pt(10)], highway="path"),
    }
    official = {1: b"\x00\x00", 2: b"\x01\x01\x01"}
    return WayGraph(ways, set(), official), [pt(0), pt(10)]
