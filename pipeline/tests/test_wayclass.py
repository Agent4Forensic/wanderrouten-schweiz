"""Way engine stages 2 and 3 (DECISIONS.md 108): rules of the difficulty estimate, validation
counts, land cover raster, line filter on a synthetic image. Offline."""

import math
import struct

import pytest

from pipeline import wayclass as wc

NAN = math.nan


def test_estimate_rules_written_down_before_validation():
    meadow = (0, 0, 1, 0, 0, 0)
    assert wc.estimate(meadow, 10, 5, 10, 1500, 1) == (1, 0)
    t, why = wc.estimate(meadow, 28, 12, 20, 1800, 1)
    assert t == 3 and why & wc.R_SLOPE
    # rock on steep terrain → T4; very steep and mostly rock → T6
    assert wc.estimate((0.6, 0, 0.4, 0, 0, 0), 38, 20, 30, 2400, 1)[0] == 4
    assert wc.estimate((0.6, 0, 0.4, 0, 0, 0), 47, 40, 30, 2400, 1)[0] == 6
    # glacier: at least T4, mostly glacier T5
    assert wc.estimate((0, 0, 0.9, 0, 0.1, 0), 10, 5, 5, 2900, 1)[0] == 4
    assert wc.estimate((0, 0, 0.5, 0, 0.5, 0), 10, 5, 5, 2900, 1)[0] == 5
    # cart track caps at T2 unless glacier / rock
    t, why = wc.estimate(meadow, 30, 10, 20, 1500, 2)
    assert t == 2 and why & wc.R_TRACK
    # exposure across the way: at least T3
    t, why = wc.estimate(meadow, 20, 31, 10, 1500, 1)
    assert t == 3 and why & wc.R_EXPOSED
    # unknown slope: only the other rules
    assert wc.estimate((0, 1, 0, 0, 0, 0), NAN, NAN, 0, 1500, 1)[0] == 3


def test_validate_counts_osm_and_signed():
    from pipeline.wildpaths import SAC_SHIFT

    rows = [
        (3 | 2 << SAC_SHIFT, 2, 100),  # OSM T2, estimate T2 → exact
        (3 | 4 << SAC_SHIFT, 3, 100),  # OSM T4, estimate T3 → within 1
        (3 | 1 << SAC_SHIFT, 4, 100),  # OSM T1, estimate T4 → off
        (3, 2, 100),  # no sac_scale: not counted
        (0, 1, 100),  # Wanderweg T1 → in range
        (2, 3, 100),  # Alpinwanderweg T3 → out of range
    ]
    v = wc.validate(rows)
    assert v["osm_sac_edges"] == 3
    assert v["osm_exact"] == pytest.approx(1 / 3, abs=0.001)
    assert v["osm_within_1"] == pytest.approx(2 / 3, abs=0.001)
    assert v["signed_in_range"] == [1.0, 0.0, 0.0]


def _write_polygon_shp(tmp_path, rings, objektart):
    pts = [p for r in rings for p in r]
    parts = []
    k = 0
    for r in rings:
        parts.append(k)
        k += len(r)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    body = struct.pack("<i4d", 5, min(xs), min(ys), max(xs), max(ys))
    body += struct.pack("<ii", len(parts), len(pts)) + struct.pack(f"<{len(parts)}i", *parts)
    body += struct.pack(f"<{2 * len(pts)}d", *[c for p in pts for c in p])
    rec = struct.pack(">ii", 1, len(body) // 2) + body
    head = struct.pack(">i", 9994) + b"\0" * 20 + struct.pack(">i", (100 + len(rec)) // 2)
    head += struct.pack("<ii", 1000, 5) + b"\0" * 64
    (tmp_path / "bb.shp").write_bytes(head + rec)
    shx = head[:24] + struct.pack(">i", (100 + 8) // 2) + head[28:]
    shx += struct.pack(">ii", 50, len(body) // 2)
    (tmp_path / "bb.shx").write_bytes(shx)
    hlen = 32 + 32 + 1
    dbf = struct.pack("<BBBBIHH20x", 3, 126, 1, 1, 1, hlen, 1 + 20)
    dbf += b"OBJEKTART".ljust(11, b"\0") + b"C" + b"\0" * 4 + bytes([20]) + b"\0" * 15 + b"\x0d"
    dbf += b" " + objektart.encode().ljust(20)
    (tmp_path / "bb.dbf").write_bytes(dbf)
    return tmp_path / "bb.shp"


def test_land_cover_raster_with_hole(tmp_path):
    outer = [(2_600_000, 1_200_000), (2_600_000, 1_200_200), (2_600_200, 1_200_200),
             (2_600_200, 1_200_000), (2_600_000, 1_200_000)]  # clockwise = outer ring
    hole = [(2_600_050, 1_200_050), (2_600_150, 1_200_050), (2_600_150, 1_200_150),
            (2_600_050, 1_200_150), (2_600_050, 1_200_050)]
    shp = _write_polygon_shp(tmp_path, [outer, hole], "Fels")
    lc = wc.LandCover([shp])
    assert lc.code(2_600_020, 1_200_020) == wc.LC_ROCK
    assert lc.code(2_600_100, 1_200_100) == wc.LC_OPEN  # in the hole
    assert lc.code(2_600_300, 1_200_100) == wc.LC_OPEN


def test_ridge_filter_finds_a_bright_line_and_thins_it():
    np = pytest.importorskip("numpy")
    pytest.importorskip("scipy")
    from pipeline import aerialpaths as ap

    rng = np.random.default_rng(1)
    img = (100 + rng.normal(0, 3, (200, 200))).astype(np.float32)
    img[:, 98:101] += 40  # 3-px bright vertical line (≈ 1.2 m path)
    img[50:56, 30:36] += 40  # a blob: no line
    r, nx, ny = ap.line_filter(img)
    keep = ap.thin(r, nx, ny)
    lab, good = ap.components(r, keep, ap.LOW, ap.HIGH, 60)
    assert len(good) == 1
    _ys, xs = np.nonzero(lab == good[0][0])
    assert 97 <= np.median(xs) <= 101
    assert good[0][1] >= 150
