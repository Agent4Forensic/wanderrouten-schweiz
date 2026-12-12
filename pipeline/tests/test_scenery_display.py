"""Scenery tags (DECISIONS 61) and display geometry without doubly drawn pieces (DECISIONS 62)."""

import pytest

from pipeline import display as D
from pipeline import scenery as S
from pipeline.geo import line_length_m
from pipeline.pois import WATERFALL_PER_TRACK, Poi, classify, pois_for_track
from pipeline.routes import display_props

LAT = 46.5
M_LON = 1 / (111_320 * 0.68835)  # degrees longitude per metre at 46.5° N
M_LAT = 1 / 110_540


def east(m: float, north: float = 0.0, x0: float = 7.5) -> tuple[float, float]:
    """Point m metres east (and `north` metres north) of (x0, LAT)."""
    return (x0 + m * M_LON, LAT + north * M_LAT)


def line(a: float, b: float, n: int = 20, north: float = 0.0) -> list[tuple[float, float]]:
    return [east(a + (b - a) * k / n, north) for k in range(n + 1)]


# ---------------------------------------------------------------- display geometry


def test_plain_line_is_unchanged():
    segs = [line(0, 2000)]
    d = D.display_geometry(segs, "one-way")
    assert d.repeat_m == 0 and not d.changed
    assert d.segments == segs and d.note is None and d.turnaround is None


def test_there_and_back_loop_keeps_outbound_and_marks_turnaround():
    # A → B (1.5 km) → A on the same way: closed, so typed "loop" by the pipeline
    track = line(0, 1500, 30) + line(1500, 0, 30)[1:]
    d = D.display_geometry([track], "loop")
    assert d.repeat_m > 1200  # all but the neighbourhood of B
    drawn = sum(line_length_m(s) for s in d.segments)
    assert drawn == pytest.approx(1500, abs=150)  # each piece of way once
    assert d.note == D.NOTE_RETRACE
    assert d.turnaround is not None and abs(d.turnaround[0] - east(1500)[0]) < 150 * M_LON


def test_parallel_forward_backward_ways_drawn_once():
    fwd = line(0, 1000)
    back = list(reversed(line(0, 1000, north=8)))  # backward way 8 m beside the forward way
    d = D.display_geometry([fwd, back], "loop")
    # only the first metres of the backward way (where the parts join) stay as a short stub
    assert sum(line_length_m(s) for s in d.segments) == pytest.approx(1000, abs=60)


def test_short_repeats_and_distant_parallels_stay():
    # parallel way 40 m apart (different path): kept
    d = D.display_geometry([line(0, 1000), list(reversed(line(0, 1000, north=40)))], "loop")
    assert d.repeat_m == 0
    # 60 m spur and back (shorter than MIN_RUN_M + neighbourhood): kept as is
    spur = line(0, 500) + line(500, 560, 6)[1:] + line(560, 500, 6)[1:] + line(500, 1000)[1:]
    d = D.display_geometry([spur], "one-way")
    assert d.repeat_m == 0 and not d.changed


def test_out_and_back_type_marks_end_as_turnaround():
    segs = [line(0, 1200)]
    d = D.display_geometry(segs, "out-and-back")
    assert d.segments == segs
    assert d.turnaround == segs[0][-1] and d.note == D.NOTE_OUT_AND_BACK


def test_aerial_segment_cut_out_with_km():
    walk1, lift, walk2 = line(0, 800, 16), line(800, 2000, 2), line(2000, 2600, 12)
    track = walk1 + lift[1:] + walk2[1:]
    w = D.AerialWay(42, "gondola", "Testbahn", [lift[0], lift[-1]])
    d = D.display_geometry([track], "one-way", [w])
    assert len(d.aerial) == 1
    a = d.aerial[0]
    assert a["osm_way"] == 42 and a["kind"] == "gondola" and a["name"] == "Testbahn"
    ((k0, k1),) = a["km"]
    assert k0 == pytest.approx(0.8, abs=0.03) and k1 == pytest.approx(2.0, abs=0.03)
    drawn = sum(line_length_m(s) for s in d.segments)
    assert drawn == pytest.approx(1400, abs=30)  # lift not drawn as path
    assert len(d.segments) == 2


def test_lift_not_on_track_is_ignored():
    w = D.AerialWay(1, "chair_lift", None, [east(0, 500), east(1000, 500)])
    assert D.display_geometry([line(0, 1000)], "one-way", [w]).aerial == []


def test_display_props_shape():
    segs = [line(0, 1500, 30) + line(1500, 0, 30)[1:]]
    _shown, extra = display_props(segs, "loop", {"osm_way_ids": [5]}, {})
    info = extra["display"]
    assert info["deduplicated"] is True and info["repeat_km"] > 1.2
    assert info["points_display"] <= info["points_walked"]
    assert info["start"] == [round(segs[0][0][0], 5), round(segs[0][0][1], 5)]
    assert info["turnaround"] is not None and info["note"] == D.NOTE_RETRACE
    assert extra["aerial_segments"] == []
    assert extra["walked_geometry"]["type"] == "LineString"
    _plain, extra2 = display_props([line(0, 1000)], "one-way", {}, None)
    assert extra2["walked_geometry"] is None and extra2["display"]["deduplicated"] is False


# ---------------------------------------------------------------- scenery


def square(x0: float, side: float, north: float = 0.0) -> list[tuple[float, float]]:
    return [
        east(x0, north),
        east(x0 + side, north),
        east(x0 + side, north + side),
        east(x0, north + side),
        east(x0, north),
    ]


def test_ring_area_and_resampling():
    assert S.ring_area_m2(square(0, 300)) == pytest.approx(90_000, rel=0.01)  # 9 ha
    pts = S.resample_ring(square(0, 300), 40)
    assert 29 <= len(pts) <= 31  # 1200 m perimeter


def test_lake_classification():
    assert S.is_lake({"natural": "water", "water": "lake"})
    assert S.is_lake({"natural": "water", "water": "reservoir"})
    assert S.is_lake({"natural": "water"})
    assert not S.is_lake({"natural": "water", "water": "river"})
    assert not S.is_lake({"natural": "glacier"})
    small = S._area_feature("lake", "way/1", {"name": "Tümpel"}, [square(0, 200)], 40_000, 0)
    assert small is None  # 4 ha < 5 ha
    big = S._area_feature("lake", "way/2", {"name": "See"}, [square(0, 300)], 90_000, 0)
    assert big["area_ha"] == 9.0 and big["name"] == "See"


def _idx(*areas):
    return S.SceneryIndex(list(areas))


def test_lake_and_glacier_distance_thresholds():
    track = line(0, 3000, 60)
    lake_near = S._area_feature(
        "lake", "way/1", {"name": "Nah"}, [square(1000, 300, 250)], 90_000, 0
    )
    lake_far = S._area_feature(
        "lake", "way/2", {"name": "Fern"}, [square(1000, 300, 400)], 90_000, 0
    )
    gl_near = S._area_feature(
        "glacier", "way/3", {"name": "G1"}, [square(500, 500, -1900)], 250_000, 0
    )  # northern edge 1.4 km south of the track
    gl_far = S._area_feature(
        "glacier", "way/4", {"name": "G2"}, [square(500, 500, 1700)], 250_000, 0
    )
    near = _idx(lake_near, lake_far, gl_near, gl_far).near(track)
    assert [a["name"] for a in near["lake"]] == ["Nah"]
    assert [a["name"] for a in near["glacier"]] == ["G1"]
    assert S.scenery_tags(near, [], 1000) == ["glacier", "lake"]
    assert S.names(near, "lake") == ["Nah"]


def _poi(kind, d, name="x"):
    return {"kind": kind, "name": name, "dist_to_track_m": d}


def test_poi_based_tags():
    assert S.scenery_tags(None, [], 3000) == []
    assert S.scenery_tags(None, [_poi("peak", 120)], 1500) == ["summit"]
    assert S.scenery_tags(None, [_poi("peak", 200)], 1500) == []  # peak near, not on the route
    assert S.scenery_tags(None, [_poi("peak", 200)], 2100) == ["panorama"]
    assert S.scenery_tags(None, [_poi("viewpoint", 50), _poi("peak", 240)], 900) == ["panorama"]
    assert S.scenery_tags(None, [_poi("waterfall", 180, None)], 900) == ["waterfall"]
    assert S.scenery_tags(None, [_poi("waterfall", 220)], 900) == []


def test_waterfall_pois_near_and_capped():
    assert classify({"waterway": "waterfall"}) == "waterfall"
    track = [(7.4 + i * 0.001, 46.9) for i in range(30)]
    falls = [Poi("node", i, "waterfall", 7.405 + i * 0.002, 46.9005, {}) for i in range(7)]
    named = Poi("node", 99, "waterfall", 7.42, 46.9015, {"name": "Giessbach"})  # ~170 m
    far = Poi("node", 100, "waterfall", 7.42, 46.903, {"name": "Weit"})  # ~330 m
    out = [p for p in pois_for_track(track, [*falls, named, far]) if p["kind"] == "waterfall"]
    assert len(out) == WATERFALL_PER_TRACK
    assert "Giessbach" in [p["name"] for p in out] and "Weit" not in [p["name"] for p in out]
