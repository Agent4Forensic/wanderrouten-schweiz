import json
from pathlib import Path

import jsonschema
import pytest

from pipeline.duration import hiking_time_h, minutes_per_km, signpost_minutes
from pipeline.elevation import ascent_descent, resample_lv95, smooth, to_lv95
from pipeline.pois import Poi, classify, pois_for_track
from pipeline.routes import simplify

ROOT = Path(__file__).resolve().parents[2]


def test_level_ground_is_4_2_kmh():
    assert minutes_per_km(0) == pytest.approx(14.271)
    assert 60 / minutes_per_km(0) == pytest.approx(4.2, abs=0.01)


def test_slope_examples_from_formula():
    assert minutes_per_km(1) == pytest.approx(20.0, abs=0.1)  # +10 %
    assert minutes_per_km(-1) == pytest.approx(14.2, abs=0.1)  # -10 %
    assert minutes_per_km(5) == 85  # > 40 %: 17 min/km per tenth
    assert minutes_per_km(-5) == 45


def test_flat_10km_takes_about_2h23():
    d = [i * 10.0 for i in range(1001)]
    assert hiking_time_h(d, [500.0] * len(d)) == pytest.approx(10 * 14.271 / 60, rel=1e-3)


def test_signpost_rounding():
    assert signpost_minutes(1.02) == 60
    assert signpost_minutes(3 + 5 / 60) == 180  # 3 h 05 → 3 h
    assert signpost_minutes(3 + 55 / 60) == 240  # 3 h 55 → 4 h
    assert signpost_minutes(2 + 57 / 60) == 175


def test_lv95_reference_point_bern():
    e, n = to_lv95((7.43863, 46.95108))
    assert e == pytest.approx(2_600_000, abs=5)
    assert n == pytest.approx(1_200_000, abs=5)


def test_resample_spacing():
    pts = resample_lv95([(7.4, 46.9), (7.41, 46.9)], 10.0)
    assert 75 <= len(pts) <= 78  # ~760 m line


def test_ascent_hysteresis_ignores_noise():
    noisy = [100 + (i % 2) * 3 for i in range(200)]  # ±3 m jitter
    assert ascent_descent(noisy, 5.0) == (0.0, 0.0)
    ramp = [100 + i for i in range(101)]
    up, down = ascent_descent(smooth(ramp), 5.0)
    assert up == pytest.approx(100, abs=5) and down == 0


def test_poi_classification_and_attachment():
    assert classify({"tourism": "alpine_hut"}) == "hut"
    assert classify({"amenity": "cafe"}) == "food"
    assert classify({"tourism": "viewpoint"}) is None  # unnamed viewpoints skipped
    track = [(7.4 + i * 0.001, 46.9) for i in range(30)]
    near = Poi("node", 1, "hut", 7.41, 46.9005, {"name": "Hütte"})
    far = Poi("node", 2, "food", 7.41, 46.91, {"name": "Fern"})
    out = pois_for_track(track, [near, far])
    assert [p["name"] for p in out] == ["Hütte"]
    assert 0.7 < out[0]["km"] < 0.8


def test_public_car_parks_near_the_ends_only():
    assert classify({"amenity": "parking"}) == "parking"
    assert classify({"amenity": "parking", "access": "private"}) is None
    assert classify({"amenity": "parking", "access": "customers"}) is None
    track = [(7.4 + i * 0.001, 46.9) for i in range(30)]  # ~2.2 km eastwards
    at_start = [Poi("node", 10 + i, "parking", 7.4 + i * 0.0005, 46.9003, {}) for i in range(4)]
    mid = Poi("node", 20, "parking", 7.415, 46.9002, {"fee": "no"})  # on the way, far from ends
    out = pois_for_track(track, [*at_start, mid])
    parks = [p for p in out if p["kind"] == "parking"]
    assert len(parks) == 2  # nearest two at the start; none in the middle
    assert {p["osm"].rsplit("/", 1)[1] for p in parks} == {"10", "11"}


def test_simplify_keeps_closed_loops():
    # square loop, ~110 m sides, start == end: must not collapse to two points
    loop = [(7.0, 46.0), (7.0014, 46.0), (7.0014, 46.001), (7.0, 46.001), (7.0, 46.0)]
    assert len(simplify(loop, 3)) == 5


def test_nearest_stop_on_loop_matches_either_end():
    from pipeline.routes import _nearest_pt
    pois = [{"kind": "station", "name": "Noiraigue", "km": 11.44, "dist_to_track_m": 220}]
    assert _nearest_pt(pois, 0.0) is None
    assert _nearest_pt(pois, 0.0, 11.52) == "Noiraigue"


def test_simplify_keeps_ends():
    line = [(7.0 + i * 1e-4, 46.0) for i in range(100)]
    assert simplify(line, 5) == [line[0], line[-1]]


def test_routes_json_matches_schema():
    schema = json.loads((ROOT / "data/routes.schema.json").read_text())
    routes = json.loads((ROOT / "data/routes.json").read_text())
    jsonschema.validate(routes, schema)
    for r in routes:
        if r["verification"] != "unverified":
            assert (ROOT / r["track"]).exists()
            assert r["distance_km"] and r["duration_h"]


def test_season_estimate_by_high_point():
    from pipeline.season import estimate_family, estimate_season

    assert estimate_season(600) == {"from": 1, "to": 12}
    assert estimate_season(1800) == {"from": 6, "to": 10}
    assert estimate_season(2700) == {"from": 7, "to": 9}
    assert estimate_season(None) is None
    assert estimate_family("T1", 2.5, 200, 200) is True
    assert estimate_family("T3", 2.0, 100, 100) is False
    assert estimate_family("T2", 3.5, 100, 100) is False
    assert estimate_family(None, 2.0, 100, 100) is None
