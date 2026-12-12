"""Opening hours enrichment (pipeline/hours.py): only tagged values, tracks otherwise untouched."""

from __future__ import annotations

import json

from pipeline import hours


def _poi(kind, osm, **tags):
    return {"kind": kind, "name": "X", "lon": 8.0, "lat": 46.0, "dist_to_track_m": 5, "km": 1.0,
            "osm": f"https://www.openstreetmap.org/{osm}", "tags": tags}


def test_poi_key():
    assert hours.poi_key("https://www.openstreetmap.org/node/12") == "node/12"
    assert hours.poi_key("https://www.openstreetmap.org/way/7") == "way/7"
    assert hours.poi_key("https://www.openstreetmap.org/relation/7") is None
    assert hours.poi_key(None) is None


def test_patch_adds_only_tagged_values_to_hut_and_food():
    pois = [
        _poi("hut", "node/1", ele="2000"),
        _poi("food", "way/2"),
        _poi("food", "node/3", opening_hours="Mo-Su 09:00-17:00"),
        _poi("station", "node/4"),
    ]
    table = {
        "node/1": {"opening_hours": "Jun-Oct 00:00-24:00", "phone": "+41 81 000 00 00"},
        "way/2": {"opening_hours:kitchen": "11:30-14:00"},
        "node/3": {"opening_hours": "Mo-Su 09:00-17:00"},  # unchanged
        "node/4": {"opening_hours": "Mo-Su 05:00-23:00"},  # not hut/food: ignored
        "node/99": {"opening_hours": "off"},  # not in the tracks
    }
    assert hours.patch_pois(pois, table) == 2
    assert pois[0]["tags"] == {"ele": "2000", "opening_hours": "Jun-Oct 00:00-24:00",
                               "phone": "+41 81 000 00 00"}
    assert pois[1]["tags"] == {"opening_hours:kitchen": "11:30-14:00"}
    assert pois[2]["tags"] == {"opening_hours": "Mo-Su 09:00-17:00"}
    assert "opening_hours" not in pois[3]["tags"]


def test_poi_without_osm_tags_gets_nothing_invented():
    pois = [_poi("food", "node/5", website="https://example.org")]
    assert hours.patch_pois(pois, {}) == 0
    assert pois[0]["tags"] == {"website": "https://example.org"}


def test_patch_track_text_keeps_everything_else():
    feat = {"type": "Feature", "properties": {"id": "t", "snapped": [[1.123456, 2.0]], "pois": [
        _poi("hut", "node/1")]}, "geometry": {"type": "LineString", "coordinates": [[8.0, 46.0], [8.1, 46.1]]}}
    text = json.dumps({"type": "FeatureCollection", "features": [feat]}, ensure_ascii=False)
    same, n = hours.patch_track_text(text, {})
    assert (same, n) == (text, 0)  # byte-identical when nothing changes
    new, n = hours.patch_track_text(text, {"node/1": {"seasonal": "summer"}})
    assert n == 1
    a, b = json.loads(text), json.loads(new)
    assert b["features"][0]["properties"]["pois"][0]["tags"] == {"seasonal": "summer"}
    b["features"][0]["properties"]["pois"][0]["tags"] = {}
    assert a == b  # geometry, snapped etc. unchanged


def test_wanted_keys_and_summary(tmp_path):
    feat = {"type": "Feature", "properties": {"id": "t", "pois": [
        _poi("hut", "node/1", opening_hours="off", website="https://h.example"),
        _poi("food", "way/2"), _poi("station", "node/3")]}, "geometry": None}
    f = tmp_path / "t.geojson"
    f.write_text(json.dumps({"type": "FeatureCollection", "features": [feat]}), encoding="utf-8")
    assert hours.wanted_keys([f]) == {"node/1", "way/2"}
    s = hours.summary([f])
    assert (s["hut"], s["hut_oh"], s["hut_phone_web"], s["food"], s["food_oh"]) == (1, 1, 1, 1, 0)
