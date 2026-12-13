"""Mountain transport (pipeline/lifts.py): only tagged values, nothing invented."""

from __future__ import annotations

import json

import pytest

from pipeline import lifts
from pipeline.config import DATA


def _way(wid, kind, nodes, coords, **tags):
    base = {"aerialway": kind} if kind in lifts.AERIAL_KINDS else {}
    if kind == "funicular":
        base = {"railway": "funicular"}
    if kind == "rack":
        base = {"railway": "narrow_gauge", "rack": "riggenbach"}
    return {"id": wid, "kind": kind, "t": {**base, **tags}, "n": nodes, "c": coords}


def _raw(ways, nodes=None, areas=None, rels=None):
    return {"nodes": nodes or {}, "ways": ways, "areas": areas or [], "rels": rels or []}


# a gondola up a slope: valley station node 1, two pylons (one with height), top node 4
GONDOLA = _way(
    100, "gondola", [1, 2, 3, 4],
    [(8.0, 46.0), (8.001, 46.001), (8.002, 46.002), (8.003, 46.003)],
    name="Gondelbahn Test", operator="Bergbahnen Test AG", **{"aerialway:capacity": "1200"},
    duration="8",
)
GONDOLA_NODES = {
    1: {"c": (8.0, 46.0), "t": {"aerialway": "station", "name": "Tal", "ele": "1000"}},
    2: {"c": (8.001, 46.001), "t": {"aerialway": "pylon", "height": "18 m"}},
    3: {"c": (8.002, 46.002), "t": {"aerialway": "pylon"}},
    4: {"c": (8.003, 46.003), "t": {"aerialway": "station"}},
}


def test_aerial_lift_supports_and_stations():
    out = lifts.build_lifts(_raw([GONDOLA], GONDOLA_NODES,
                                 areas=[{"c": (8.0031, 46.0031), "t": {"aerialway": "station",
                                                                         "name": "Berg"}}]))
    assert len(out) == 1
    lf = out[0]
    assert lf.kind == "gondola" and lf.id == "w100"
    # ends and both pylons are supports; height only where tagged
    assert lf.supports == [{0: None, 3: None, 1: 18.0, 2: None}]
    assert [s.name for s in lf.stations] == ["Tal", "Berg"]  # top named from the station area
    assert lf.stations[0].ele == 1000 and lf.stations[0].ele_src == "osm"
    assert lf.stations[1].ele is None  # not tagged: left for the height model


def test_unnamed_end_stays_unnamed():
    far = {"c": (8.01, 46.01), "t": {"aerialway": "station", "name": "Weit weg"}}
    lf = lifts.build_lifts(_raw([GONDOLA], {**GONDOLA_NODES, 9: far}))[0]
    assert lf.stations[1].name is None


def test_record_has_only_tagged_values():
    lf = lifts.build_lifts(_raw([GONDOLA], GONDOLA_NODES))[0]
    rec = lifts.lift_record(lf)
    assert rec["n"] == "Gondelbahn Test" and rec["op"] == "Bergbahnen Test AG"
    assert rec["cap"] == 1200 and rec["dur"] == 8
    for missing in ("oh", "web", "occ", "priv"):
        assert missing not in rec
    assert rec["osm"] == "way/100"
    assert rec["st"][0] == {"n": "Tal", "c": [8.0, 46.0], "z": 1000, "zs": "osm", "osm": "node/1"}
    # the second station has no name and (before the height step) no height
    assert set(rec["st"][1]) == {"c", "osm"}
    assert 400 < rec["len"] < 420  # 3 × ~137 m


def test_features_carry_pylons_by_index():
    lf = lifts.build_lifts(_raw([GONDOLA], GONDOLA_NODES))[0]
    (f,) = lifts.features(lf)
    assert f["geometry"]["type"] == "LineString"
    assert f["properties"]["py"] == [1, 2]
    assert f["properties"]["h"] == {"1": 18.0}
    assert "ms" not in f["properties"]


def test_skip_drag_lifts_and_disused():
    drag = _way(1, "drag_lift", [1, 2], [(8, 46), (8.01, 46.01)])
    drag["kind"] = None  # read_raw never yields them; a way of unknown kind is ignored
    old = _way(2, "chair_lift", [3, 4], [(8, 46), (8.01, 46.01)], disused="yes")
    assert lifts.build_lifts(_raw([old])) == []
    assert lifts._lift_kind({"aerialway": "drag_lift"}) is None
    assert lifts._lift_kind({"aerialway": "goods"}) is None
    assert lifts._lift_kind({"railway": "rail", "rack": "no"}) is None
    assert lifts._lift_kind({"railway": "rail", "rack": "abt"}) == "rack"


def test_funicular_passing_loop_is_one_lift():
    # lower track, two loop tracks, upper track
    ws = [
        _way(10, "funicular", [1, 2], [(8.0, 46.0), (8.0, 46.001)]),
        _way(11, "funicular", [2, 3], [(8.0, 46.001), (8.0001, 46.0015)]),
        _way(12, "funicular", [2, 3], [(8.0, 46.001), (7.9999, 46.0015)]),
        _way(13, "funicular", [3, 4], [(8.0, 46.0015), (8.0, 46.003)], name="Testbahn"),
    ]
    nodes = {1: {"c": (8.0, 46.0), "t": {"railway": "station", "name": "Unten"}},
             4: {"c": (8.0, 46.003), "t": {"railway": "station", "name": "Oben"}}}
    out = lifts.build_lifts(_raw(ws, nodes))
    assert len(out) == 1
    assert out[0].tags["name"] == "Testbahn"
    assert {s.name for s in out[0].stations} == {"Unten", "Oben"}


def test_funicular_ends_without_stop_nodes_become_stations():
    ws = [_way(10, "funicular", [1, 2], [(8.0, 46.0), (8.0, 46.005)])]
    areas = [{"c": (8.0002, 46.0), "t": {"name": "Talstation X"}}]
    lf = lifts.build_lifts(_raw(ws, areas=areas))[0]
    assert [s.name for s in lf.stations] == ["Talstation X", None]


def test_rack_grouped_by_line_relation_and_sidings_dropped():
    a = _way(20, "rack", [1, 2], [(8.0, 46.0), (8.0, 46.002)], operator="XB")
    b = _way(21, "rack", [5, 6], [(8.0, 46.004), (8.0, 46.006)], operator="XB")  # not connected
    siding = _way(22, "rack", [2, 7], [(8.0, 46.002), (8.001, 46.002)], service="siding")
    rel = {"id": 900, "t": {"route": "railway", "name": "Testbergbahn", "operator": "Test AG"},
           "w": [20, 21]}
    out = lifts.build_lifts(_raw([a, b, siding], rels=[rel]))
    assert len(out) == 1
    lf = out[0]
    assert lf.tags["name"] == "Testbergbahn" and lf.tags["operator"] == "Test AG"
    assert lf.osm == ["way/20", "way/21"] and lf.rel == 900
    assert lifts.lift_record(lf)["osm"] == "relation/900"


def test_short_rack_piece_without_line_is_dropped():
    tiny = _way(30, "rack", [1, 2], [(8.0, 46.0), (8.0, 46.0005)])  # ~55 m
    assert lifts.build_lifts(_raw([tiny])) == []


@pytest.mark.parametrize(
    ("value", "minutes"),
    [("8", 8), ("00:08", 8), ("1:05", 65), ("00:07:30", 7.5), ("PT8M", 8), ("PT1H5M", 65),
     ("acht", None), ("", None), (None, None), ("0", None)],
)
def test_parse_duration(value, minutes):
    assert lifts.parse_duration_min(value) == minutes


def test_assign_heights_marks_source():
    lf = lifts.build_lifts(_raw([GONDOLA], GONDOLA_NODES))[0]
    calls = []

    def fake(points):
        calls.append(points)
        return [1700.4]

    assert lifts.assign_heights([lf], fake) == 1
    assert calls == [[(8.003, 46.003)]]  # only the station without OSM ele
    assert lf.stations[1].ele == 1700.4 and lf.stations[1].ele_src == "swisstopo"
    assert lf.stations[0].ele_src == "osm"


def test_assign_heights_keeps_unknown():
    lf = lifts.build_lifts(_raw([GONDOLA], GONDOLA_NODES))[0]
    assert lifts.assign_heights([lf], lambda pts: [None]) == 0
    assert lf.stations[1].ele is None


def test_fetch_heights_matches_points(monkeypatch):
    from pipeline import http_cache
    from pipeline.elevation import to_lv95

    pts = [(8.0, 46.0), (8.003, 46.003)]
    lv = [to_lv95(p) for p in pts]

    def fake_post(url, params, payload, **kw):
        assert params["distinct_points"] == "true" and params["nb_points"] == 2
        # the service dropped the first point: the second must not be shifted onto it
        return [{"easting": lv[1][0], "northing": lv[1][1], "alts": {"COMB": 1712.3}}], "2026-12-12"

    monkeypatch.setattr(http_cache, "cached_post_json", fake_post)
    assert lifts.fetch_heights(pts) == [None, 1712.3]


def test_real_file():
    path = DATA / "lifts.json"
    if not path.exists():
        pytest.skip("data/lifts.json not built")
    d = json.loads(path.read_text(encoding="utf-8"))
    assert d["version"] == lifts.LIFTS_VERSION
    assert "ODbL" in d["source"]["osm"]
    recs = {r["id"]: r for r in d["lifts"]}
    assert len(recs) > 500
    kinds = {r["k"] for r in recs.values()}
    assert {"cable_car", "gondola", "chair_lift", "funicular", "rack"} <= kinds
    for f in d["geo"]["features"]:
        assert f["properties"]["id"] in recs
        n = len(f["geometry"]["coordinates"])
        assert all(0 < i < n - 1 for i in f["properties"].get("py", []))
    for r in recs.values():
        for s in r["st"]:
            # a height always says where it comes from
            assert ("z" in s) == ("zs" in s)
            if "z" in s:
                assert 190 < s["z"] < 4500


@pytest.mark.parametrize(
    ("raw", "length", "minutes"),
    [
        ("06:30", 1678, 6.5),  # Beatenbucht–Beatenberg: min:s, not 6 h 30
        ("210", 418, 3.5),  # plain seconds on a short chair lift
        ("8", 2300, 8),  # as tagged
        ("00:08", 2300, 8),
        ("15", 32, None),  # mapped line far too short: no believable value
        ("PT500M", 900, None),
    ],
)
def test_plausible_duration(raw, length, minutes):
    assert lifts.plausible_duration(raw, length) == minutes


@pytest.mark.parametrize(
    ("name", "clean"),
    [
        ("FUN: 2355: Beatenberg => Beatenbucht", "Beatenberg – Beatenbucht"),
        ("Luftseilbahn Beatenberg-Niederhorn", "Luftseilbahn Beatenberg-Niederhorn"),
        ("Firstbahn", "Firstbahn"),
        ("FUN 2225: Sierre/Siders => Crans-Montana", "Sierre/Siders – Crans-Montana"),
        ("RE42: Zermatt => Fiesch", "Zermatt – Fiesch"),
    ],
)
def test_clean_name(name, clean):
    assert lifts.clean_name(name) == clean
