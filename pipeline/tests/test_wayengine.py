"""Way engine stage 1 (DECISIONS.md 108): buffer masks, origin runs, swissTLM3D-only stretches,
ties with origin runs, shapefile/dBASE readers. Offline, synthetic data only."""

import struct
from array import array

from pipeline import tlmfull
from pipeline import trailgraph as tg
from pipeline import wayengine as we
from pipeline import wildpaths as wp


def _line(x0, y0, x1, y1, step=10.0):
    n = max(1, round(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / step))
    return [(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n) for k in range(n + 1)]


def _flat(pts):
    return array("d", [c for p in pts for c in p])


def test_block_mask_buckets_and_blocks():
    m = we.BlockMask([_flat([(2_600_000.0, 1_200_000.0), (2_600_500.0, 1_200_000.0)])])
    assert m.query(2_600_250, 1_200_002) == 5
    assert m.query(2_600_250, 1_200_008) == 10
    assert m.query(2_600_250, 1_200_013) == 15
    assert m.query(2_600_250, 1_200_022) == 25
    assert m.query(2_600_250, 1_200_040) == we.NONE
    # round caps at the ends
    assert m.query(2_600_503, 1_200_000) == 5
    # a block without lines
    assert m.query(2_700_000, 1_250_000) == we.NONE


def test_smooth_flags_absorbs_short_inner_runs_only():
    flags = [True] * 5 + [False] + [True] * 5
    cum = [10.0 * i for i in range(11)]
    assert we.smooth_flags(flags, cum) == [True] * 11
    long = [True] * 5 + [False] * 6 + [True] * 5
    cum2 = [10.0 * i for i in range(16)]
    assert we.smooth_flags(long, cum2) == long
    # first/last runs stay even when short
    edge = [False] + [True] * 9
    assert we.smooth_flags(edge, cum[:10]) == edge


def test_osm_origins_split_where_swisstlm3d_runs_alongside():
    # swissTLM3D line along the first 200 m of a 400 m OSM piece, 6 m to the side
    tlm = we.BlockMask([_flat(_line(2_600_000, 1_200_006, 2_600_200, 1_200_006))])
    pts = [(x, y, 1000.0) for x, y in _line(2_600_000, 1_200_000, 2_600_400, 1_200_000)]
    pc = wp.GraphPiece(pts, wp.CAT_UNSIGNED, 0, True, False)
    stats: dict = {}
    (runs,) = we.osm_origins([pc], tlm, stats)
    assert [c for _, _, c in runs] == [we.ORIGIN_BOTH, we.ORIGIN_OSM]
    assert runs[0][0] == 0 and runs[-1][1] == len(pts) - 1
    assert runs[1][0] == runs[0][1]  # the runs share their boundary point
    assert stats["osm_km"]["nur_osm"] in (0, 1)
    assert stats["osm_offset_points"]["10"] > 0


def test_tlm_only_pieces_keep_new_ways_drop_offset_duplicates():
    osm = we.BlockMask([_flat(_line(2_600_000, 1_200_000, 2_601_000, 1_200_000))])

    sig = we.BlockMask([_flat(_line(2_602_000, 1_200_000, 2_603_000, 1_200_000))],
                       (we.SIGNED_M, we.PARALLEL_M))

    def known(x, y):
        return min(osm.query(x, y), sig.query(x, y))

    new_way = [(2_600_500.0, 1_200_000.0, 1500.0), (2_600_500.0, 1_200_400.0, 1600.0)]
    dup = [(2_600_100.0, 1_200_020.0, 1500.0), (2_600_400.0, 1_200_020.0, 1500.0)]
    stats: dict = {}
    out = we.tlm_only_pieces([(_flat(new_way), "1m Weg", "Natur", "Keine"),
                              (_flat(dup), "2m Weg", "Natur", "Keine")], known, stats)
    # a third line along the signed network (12-m bucket) is known as well
    along_signed = [(2_602_100.0, 1_200_008.0, 1500.0), (2_602_600.0, 1_200_008.0, 1500.0)]
    out += we.tlm_only_pieces([(_flat(along_signed), "1m Weg", "Natur", "Keine")], known, {})
    assert len(out) == 1
    pc = out[0]
    assert pc.attr & 3 == wp.CAT_UNSIGNED
    assert (pc.kind >> we.ORIGIN_SHIFT) & 3 == we.ORIGIN_TLM
    assert pc.kind & 7 == tg.WAY_PFAD and (pc.kind >> tg.SURF_SHIFT) & 3 == tg.SURF_NATUR
    assert pc.tie_a and pc.tie_b
    # starts at the last point near the OSM way (tie there), heights from swissTLM3D
    assert pc.pts[0][1] - 1_200_000 <= we.MATCH_M
    assert 1500 <= pc.pts[-1][2] <= 1600
    assert stats["tlm_km"]["parallel_dropped"] == 0  # 300 m → rounds to 0 km
    assert stats["tlm_only_pieces"] == 1


def test_tlm_kind_klettersteig_and_fragments():
    k, f = we.tlm_kind("Klettersteig", "k_W")
    assert k & 7 == tg.WAY_SPUR and f == tg.FLAG_KLETTER
    k, f = we.tlm_kind("2m Wegfragment", "Hart")
    assert k & 7 == tg.WAY_FAHRWEG and (k >> tg.SURF_SHIFT) & 3 == tg.SURF_HART and f == 0


def test_tie_pieces_with_origin_runs_keeps_tied_ends():
    signed = [tg.Line([(0.0, 0.0, 1000.0), (100.0, 0.0, 1000.0)], 0, 1)]
    pts = [(50.0, 5.0, 990.0), (50.0, 50.0, 995.0), (50.0, 100.0, 1000.0), (50.0, 150.0, 1005.0)]
    pc = wp.GraphPiece(pts, wp.CAT_UNSIGNED, 1, True, False)
    origins = [[(0, 2, we.ORIGIN_BOTH), (2, 3, we.ORIGIN_OSM)]]
    lines = list(signed)
    ends, st = tg.tie_pieces(lines, [pc], origins=origins)
    assert st["tied"] == 1
    assert len(lines) == 3
    assert lines[1].pts[0][:2] == (50.0, 0.0)  # projected onto the signed line
    assert (lines[1].kind >> tg.ORIGIN_SHIFT) & 3 == we.ORIGIN_BOTH
    assert (lines[2].kind >> tg.ORIGIN_SHIFT) & 3 == we.ORIGIN_OSM
    assert lines[1].pts[-1] == lines[2].pts[0]
    assert ends == {2 * 1}
    g = tg.build_graph(lines, tie_ends=ends)
    # merged into one unsigned edge with two origin runs
    un = [e for e in g.edges if e.attr & 3 == 3]
    assert len(un) == 1
    assert [(k >> tg.ORIGIN_SHIFT) & 3 for _, k in un[0].runs] == [we.ORIGIN_BOTH, we.ORIGIN_OSM]


def _write_shp_dbf(tmp_path):
    # one PolyLineZ with two points, one null shape
    pts = [(2_600_000.0, 1_200_000.0), (2_600_010.0, 1_200_005.0)]
    zs = [1000.0, 1001.5]
    body = struct.pack("<i4d", 13, 0, 0, 0, 0) + struct.pack("<ii", 1, 2) + struct.pack("<i", 0)
    body += struct.pack("<4d", *[c for p in pts for c in p])
    body += struct.pack("<2d", min(zs), max(zs)) + struct.pack("<2d", *zs)
    rec1 = struct.pack(">ii", 1, len(body) // 2) + body
    rec2 = struct.pack(">ii", 2, 2) + struct.pack("<i", 0)
    head = struct.pack(">i", 9994) + b"\0" * 20 + struct.pack(">i", (100 + len(rec1) + len(rec2)) // 2)
    head += struct.pack("<ii", 1000, 13) + b"\0" * 64
    (tmp_path / "t.shp").write_bytes(head + rec1 + rec2)
    fields = [(b"OBJEKTART", 20), (b"BELAGSART", 8)]
    hlen = 32 + 32 * len(fields) + 1
    rlen = 1 + sum(s for _, s in fields)
    dbf = struct.pack("<BBBBIHH20x", 3, 126, 1, 1, 2, hlen, rlen)
    for name, size in fields:
        dbf += name.ljust(11, b"\0") + b"C" + b"\0" * 4 + bytes([size]) + b"\0" * 15
    dbf += b"\x0d"
    for oa, bel in (("1m Weg", "Natur"), ("Markierte Spur", "k_W")):
        dbf += b" " + oa.encode().ljust(20) + bel.encode().ljust(8)
    (tmp_path / "t.dbf").write_bytes(dbf)


def test_shapefile_and_dbase_readers(tmp_path):
    _write_shp_dbf(tmp_path)
    shapes = list(tlmfull.read_shp(tmp_path / "t.shp"))
    assert shapes[0][1] == [[(2_600_000.0, 1_200_000.0, 1000.0), (2_600_010.0, 1_200_005.0, 1001.5)]]
    assert shapes[1] == (1, [])
    recs = list(tlmfull.read_dbf(tmp_path / "t.dbf"))
    assert recs == [{"OBJEKTART": "1m Weg", "BELAGSART": "Natur"},
                    {"OBJEKTART": "Markierte Spur", "BELAGSART": "k_W"}]
