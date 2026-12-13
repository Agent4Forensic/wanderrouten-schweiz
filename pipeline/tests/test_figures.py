"""Walking time, ascent/descent and their agreement with the published data (DECISIONS Nr. 109)."""

import json
from pathlib import Path

import pytest

from pipeline.duration import hiking_time_h, minutes_per_km
from pipeline.elevation import Profile, climb, subsample
from pipeline.routes import _profile_payload, route_figures
from pipeline.structures import StructureIndex, bridge_heights

ROOT = Path(__file__).resolve().parents[2]


def test_polynomial_meets_the_linear_branches_at_40_percent():
    # s^15 coefficient -1.4026e-6: continuous with 17·s / -9·s (with +1.4026e-6 it would explode)
    assert minutes_per_km(3.999) == pytest.approx(68, abs=1.5)
    assert minutes_per_km(-3.999) == pytest.approx(36, abs=1)


def test_handbook_diagram_examples():
    # Handbuch Signalisation Wanderwege, Zeitberechnungsdiagramm: 1000 m, +100 m → 20 min;
    # 1400 m flat → 20 min (4.2 km/h)
    assert 1.0 * minutes_per_km(1.0) == pytest.approx(20, abs=0.2)
    assert 1.4 * minutes_per_km(0) == pytest.approx(20, abs=0.1)
    # downhill 10 % is barely faster than flat, steep downhill is slower again
    assert minutes_per_km(-1) < minutes_per_km(0) < minutes_per_km(-3)


def test_time_uses_20_m_segments():
    d = [i * 10.0 for i in range(101)]  # 1 km
    z = [500 + (5 if i % 2 else 0) for i in range(101)]  # ±5 m every 10 m: noise
    # 20-m segments see no slope at all in this saw-tooth → flat time
    assert hiking_time_h(d, z) * 60 == pytest.approx(14.271, rel=1e-3)


def test_subsample_every_20_m_with_last_point():
    d = [0, 10, 20, 30, 40, 45]
    assert subsample(d, d) == ([0, 20, 40, 45], [0, 20, 40, 45])


def test_climb_counts_every_rise_and_fall():
    d = [i * 20.0 for i in range(6)]
    assert climb(d, [100, 103, 101, 110, 108, 120]) == (24.0, 4.0)


def test_bridge_and_tunnel_are_bridged():
    d = [i * 10.0 for i in range(8)]
    gully = [500, 500, 470, 460, 470, 500, 500, 500]  # terrain under a bridge
    on = [False, False, True, True, True, False, False, False]
    assert bridge_heights(gully, d, on) == [500.0] * 8
    hump = [400, 400, 480, 520, 410, 410, 410, 410]  # rock above a gallery
    z = bridge_heights(hump, d, [False, False, True, True, False, False, False, False])
    assert z[2:4] == pytest.approx([400 + 10 / 3, 400 + 20 / 3])
    # structure at the very start: nearest height off it
    assert bridge_heights([0, 9, 5], [0, 10, 20], [True, True, False]) == [5, 5, 5]


def test_structure_index_finds_points_on_the_way_only():
    idx = StructureIndex([{"id": 1, "kind": "bridge", "xy": [[2600000, 1200000], [2600050, 1200000]]}])
    assert idx.on_structure(2600020, 1200002)
    assert not idx.on_structure(2600020, 1200010)
    assert not idx.on_structure(2600080, 1200000)


def _profile(z, on=None):
    d = [i * 10.0 for i in range(len(z))]
    return Profile(d, list(z), [(7.0, 46.0)] * len(z), "2026-12-13", 10.0, on_structure=on)


def test_route_figures_out_and_back_doubles_both_ways():
    p = _profile([1000 + 2 * i for i in range(51)])  # 500 m, +100 m
    one = route_figures(p, 500, "one-way")
    both = route_figures(p, 500, "out-and-back")
    assert one["ascent_m"] == pytest.approx(100) and one["descent_m"] == 0
    assert both["ascent_m"] == both["descent_m"] == pytest.approx(100)
    assert both["distance_m"] == 1000
    assert both["hours"] > one["hours"] * 1.5  # way back downhill is faster, but not free


def test_payload_holds_the_20_m_samples_with_bridged_heights():
    on = [False] * 11
    on[4] = on[5] = True
    p = _profile([100, 100, 100, 100, 60, 60, 100, 100, 100, 100, 100], on)
    pay = _profile_payload(p)
    assert pay["d"] == [0, 20, 40, 60, 80, 100]
    assert min(pay["z"]) == 100


# ---------------------------------------------------------------- published data

ROUTES = json.loads((ROOT / "data/routes.json").read_text(encoding="utf-8"))


def _tracks():
    for r in ROUTES:
        if r.get("track") and r.get("ascent_m") is not None:
            t = json.loads((ROOT / r["track"]).read_text(encoding="utf-8"))
            yield r, t["features"][0]["properties"]["profile"]


def test_published_figures_follow_from_the_stored_profile():
    """Ascent, descent and walking time can be recomputed from the profile shipped with the
    track (the 20-m samples): the app, the chart and the GPX show the same heights."""
    off = []
    for r, p in _tracks():
        d, z = [float(v) for v in p["d"]], [float(v) for v in p["z"]]
        up, down = climb(d, z)
        t = hiking_time_h(d, z)
        if r["type"] == "out-and-back":
            up = down = up + down
            t += hiking_time_h([d[-1] - v for v in reversed(d)], z[::-1])
        tol = 2 + 0.01 * r["ascent_m"]
        if (abs(up - r["ascent_m"]) > tol or abs(down - r["descent_m"]) > 2 + 0.01 * r["descent_m"]
                or abs(t - r["duration_h"]) > 0.02 + 0.01 * r["duration_h"]):
            off.append((r["id"], round(up), r["ascent_m"], round(t, 2), r["duration_h"]))
    assert off == []


def test_ascent_minus_descent_is_the_height_difference():
    """Without hysteresis nothing is lost: ascent − descent = end height − start height;
    loops come back to their height (up = down), out-and-back too."""
    for r, p in _tracks():
        if r["type"] == "out-and-back":
            assert r["ascent_m"] == r["descent_m"], r["id"]
        else:
            assert r["ascent_m"] - r["descent_m"] == pytest.approx(p["z"][-1] - p["z"][0], abs=2), r["id"]


def test_high_and_low_point_are_on_the_profile():
    for r, p in _tracks():
        assert r["high_point_m"] == round(max(p["z"])), r["id"]
        assert r["low_point_m"] == round(min(p["z"])), r["id"]


def test_operator_deviation_is_a_hint_not_a_correction():
    from pipeline.routes import official_checks

    base = {"distance_km": 21.0, "ascent_m": 500, "descent_m": 500}
    far = official_checks({**base, "official": {"distance_km": 245.0}})
    assert len(far) == 1 and "Distanz 21.0 km statt 245.0 km" in far[0]
    climb_off = official_checks({**base, "official": {"distance_km": 21.5, "ascent_m": 1200,
                                                      "descent_m": 1200}})
    assert "ungeprüft" in climb_off[0] and "1'200/1'200 m" in climb_off[0]
    assert official_checks({**base, "official": {"distance_km": 20.0, "ascent_m": 520,
                                                 "descent_m": 480}}) == []
    assert official_checks({**base, "official": None}) == []
