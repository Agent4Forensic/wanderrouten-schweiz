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


def test_ski_lifts_kept_goods_and_disused_not():
    old = _way(2, "chair_lift", [3, 4], [(8, 46), (8.01, 46.01)], disused="yes")
    assert lifts.build_lifts(_raw([old])) == []
    # ski lifts are read (ski layer of the app, DECISIONS Nr. 106), goods lifts are not
    assert lifts._lift_kind({"aerialway": "drag_lift"}) == "drag_lift"
    assert lifts._lift_kind({"aerialway": "t-bar"}) == "t-bar"
    assert lifts._lift_kind({"aerialway": "goods"}) is None
    # dead or goods ways are kept only for the check, never built
    assert lifts._dead_kind({"disused:aerialway": "chair_lift"}) == "x:chair_lift"
    assert lifts._dead_kind({"aerialway": "goods"}) == "x:goods"
    assert lifts._dead_kind({"aerialway": "gondola", "disused": "yes"}) == "x:gondola"
    assert lifts._dead_kind({"aerialway": "gondola"}) is None
    gone = {"id": 5, "kind": "x:goods", "t": {"aerialway": "goods"}, "n": [1, 2],
            "c": [(8, 46), (8.01, 46.01)]}
    assert lifts.build_lifts(_raw([gone])) == []
    drag = _way(6, "t-bar", [1, 2], [(8, 46), (8.001, 46.001)])
    drag["t"] = {"aerialway": "t-bar", "name": "Bügel"}
    built = lifts.build_lifts(_raw([drag]))
    assert [lf.kind for lf in built] == ["t-bar"]
    assert "py" not in lifts.features(built[0])[0]["properties"]  # on the ground, no pylons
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
    assert "swissTLM3D" in d["source"]["tlm"] and "BAV" in d["source"]["bav"]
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


# ---------------------------------------------------------------------------------------------
# check against swissTLM3D and the BAV stops (DECISIONS Nr. 106)
# ---------------------------------------------------------------------------------------------

from pipeline import lifts_ref


def _tlm(cs, zs, art="Gondelbahn", name="Test", oos=False, service=False, uuid="AAAA-1"):
    return lifts_ref.TlmLine(uuid, art, name, oos, service, list(cs), list(zs))


def _stop(name, c, mode="Kabinenbahn"):
    return lifts_ref.BavStop("85", name, mode, "Haltestelle", "TU", c, None)


def test_match_lines_pairs_and_leftovers():
    a = [(8.0, 46.0), (8.01, 46.0)]
    b = [(8.0, 46.0001), (8.01, 46.0001)]  # ≈ 11 m beside a
    far = [(8.5, 46.5), (8.51, 46.5)]
    res = lifts_ref.match_lines([a, far], [b])
    assert [(m.osm, m.tlm) for m in res.pairs] == [(0, 0)]
    assert res.osm_only == [1] and res.tlm_only == []
    assert res.pairs[0].cov_osm == 1.0 and res.pairs[0].end_off < 15


def test_coverage_and_offset():
    line = [(8.0, 46.0), (8.01, 46.0)]
    bent = [(8.0, 46.0), (8.005, 46.0009), (8.01, 46.0)]  # kink ≈ 100 m off
    assert lifts_ref.coverage(line, [line], 1) == 1.0
    assert lifts_ref.max_offset_m(bent, line) == pytest.approx(99.5, abs=1)
    assert lifts_ref.coverage(bent, [line], 25) < 0.8


def test_tlm_supports_replace_pylons_keep_ends_and_heights():
    # OSM: valley 0, one mapped pylon in the wrong place, top; TLM: three pylons with cable heights
    osm = [(8.0, 46.0), (8.004, 46.0002), (8.01, 46.0)]
    tl = _tlm([(8.0, 46.00005), (8.0025, 46.0), (8.005, 46.0), (8.0075, 46.0), (8.01, 46.00005)],
              [1005, 1120, 1240, 1360, 1505])
    got = lifts.tlm_supports(osm, set(), [tl])
    assert got is not None
    line, zat, mids = got
    assert line[0] == osm[0] and line[-1] == osm[-1]  # OSM ends (stations) stay
    assert line[1:-1] == [(8.0025, 46.0), (8.005, 46.0), (8.0075, 46.0)]  # surveyed pylons
    assert {i: z for i, (_, z) in zat.items()} == {0: 1005, 1: 1120, 2: 1240, 3: 1360, 4: 1505}
    assert mids == set()


def test_tlm_supports_refuse_other_lift():
    osm = [(8.0, 46.0), (8.01, 46.0)]
    other = _tlm([(8.0, 46.002), (8.01, 46.002)], [1, 2])  # ≈ 220 m away: not this lift
    assert lifts.tlm_supports(osm, set(), [other]) is None


def _gondola_way(wid=300, cs=((8.0, 46.0), (8.01, 46.0)), kind="gondola", **tags):
    w = _way(wid, kind, list(range(1, len(cs) + 1)), list(cs), **tags)
    return w


def test_merge_takes_tlm_supports_and_heights():
    w = _gondola_way(name="Testbahn")
    raw = _raw([w])
    built = lifts.build_lifts(raw)
    tl = _tlm([(8.0, 46.0), (8.005, 46.0), (8.01, 46.0)], [1004, 1218, 1406])
    rep = lifts.merge_reference(built, raw, [tl], [])
    lf = built[0]
    assert lf.gs == "swisstopo" and rep.counts["stuetzen_tlm"] == 1
    assert lf.lines[0] == [(8.0, 46.0), (8.005, 46.0), (8.01, 46.0)]
    # ground 1000 / 1200 / 1400 from the height model → cable 4 / 18 / 6 m above it
    lifts.assign_heights(built, heights_fn=lambda pts: [1000.0, 1400.0, 1000.0, 1200.0, 1400.0])
    assert lf.supports[0] == {0: 4.0, 1: 18.0, 2: 6.0}
    props = lifts.features(lf)[0]["properties"]
    assert props["py"] == [1] and props["h"] == {"0": 4.0, "1": 18.0, "2": 6.0}
    rec = lifts.lift_record(lf)
    assert rec["gs"] == "swisstopo" and "src" not in rec


def test_merge_height_outside_plausible_range_is_dropped():
    w = _gondola_way()
    raw = _raw([w])
    built = lifts.build_lifts(raw)
    lifts.merge_reference(built, raw, [_tlm([(8.0, 46.0), (8.005, 46.0), (8.01, 46.0)],
                                            [1004, 1500, 1406])], [])
    lifts.assign_heights(built, heights_fn=lambda pts: [1000.0, 1400.0, 1000.0, 1200.0, 1400.0])
    assert built[0].supports[0][1] is None  # 300 m above ground: TLM and model disagree


def test_merge_kind_public_and_out_of_service():
    w1 = _gondola_way(301, name="Kabine")
    w2 = _gondola_way(302, ((8.2, 46.2), (8.21, 46.2)), kind="cable_car", name="Werkbahn")
    w3 = _gondola_way(303, ((8.4, 46.4), (8.41, 46.4)), kind="chair_lift",
                      name="Alter Lift - hors service")
    w4 = _gondola_way(304, ((8.6, 46.6), (8.61, 46.6)), kind="chair_lift", name="Zu")
    raw = _raw([w1, w2, w3, w4])
    built = lifts.build_lifts(raw)
    tlm = [
        _tlm([(8.0, 46.0), (8.01, 46.0)], [1, 2], art="Luftseilbahn", uuid="1"),
        _tlm([(8.2, 46.2), (8.21, 46.2)], [1, 2], art="Transportseil", service=True, uuid="2"),
        _tlm([(8.4, 46.4), (8.41, 46.4)], [1, 2], art="Sesselbahn", uuid="3"),
        _tlm([(8.6, 46.6), (8.61, 46.6)], [1, 2], art="Sesselbahn", oos=True, uuid="4"),
    ]
    rep = lifts.merge_reference(built, raw, tlm, [_stop("Tal", (8.0, 46.0))])
    by = {lf.tags.get("name"): lf for lf in built}
    # OSM kind kept, the TLM class is shown beside it
    assert by["Kabine"].kind == "gondola" and by["Kabine"].tlm_kind == "Luftseilbahn"
    assert by["Werkbahn"].public is False
    assert "Alter Lift - hors service" not in by and "Zu" not in by
    assert rep.counts["stillgelegt_name"] == 1 and rep.counts["stillgelegt_tlm"] == 1


def test_merge_adds_missing_tlm_lift_but_not_against_osm_disused():
    gone = {"id": 400, "kind": "x:chair_lift", "t": {"disused:aerialway": "chair_lift"},
            "n": [1, 2], "c": [(8.3, 46.3), (8.31, 46.3)]}
    raw = _raw([gone])
    built: list = []
    tlm = [_tlm([(8.0, 46.0), (8.005, 46.0), (8.01, 46.0)], [1000, 1100, 1200], art="Sesselbahn",
                name="Neu", uuid="11111111-2222"),
           _tlm([(8.3, 46.3), (8.31, 46.3)], [1, 2], art="Sesselbahn", name="Alt", uuid="3"),
           _tlm([(9.6, 47.1), (9.61, 47.1)], [1, 2], art="Sesselbahn", name="FL", uuid="4")]
    rep = lifts.merge_reference(built, raw, tlm, [_stop("Neu Tal", (8.0, 46.0003), "Sesselbahn")],
                                in_ch=lambda c: c[0] < 9.5)
    assert [lf.tags.get("name") for lf in built] == ["Neu"]
    lf = built[0]
    assert lf.src == "swisstopo" and lf.kind == "chair_lift" and lf.osm == []
    assert lf.stations[0].name == "Neu Tal" and lf.stations[0].name_src == "bav"
    assert lf.stations[1].name is None  # no stop there: stays unnamed
    assert rep.counts["konflikt_osm_stillgelegt"] == 1 and rep.counts["tlm_ausserhalb_ch"] == 1
    rec = lifts.lift_record(lf)
    assert rec["src"] == "swisstopo" and "osm" not in rec and rec["st"][0]["ns"] == "bav"


def test_merge_goods_cable_with_bav_stops_becomes_passenger_lift():
    goods = {"id": 500, "kind": "x:goods", "t": {"aerialway": "goods", "name": "Funivia"},
             "n": [1, 2], "c": [(8.0, 46.0), (8.01, 46.0)]}
    raw = _raw([goods])
    built: list = []
    tl = _tlm([(8.0, 46.0), (8.01, 46.0)], [1, 2], art="Luftseilbahn", service=True)
    # a stop at one end only: could belong to another lift → nothing
    lifts.merge_reference(built, raw, [tl], [_stop("Unten", (8.0, 46.0))])
    assert built == []
    lifts.merge_reference(built, raw, [tl], [_stop("Unten", (8.0, 46.0)),
                                             _stop("Oben", (8.01, 46.0))])
    assert [lf.kind for lf in built] == ["cable_car"] and "Materialseilbahn" in built[0].note


def test_merge_does_not_add_tlm_lift_replaced_by_new_osm_lift():
    new = _gondola_way(700, ((8.0, 46.0), (8.01, 46.0)), kind="chair_lift", name="Neu 6er")
    raw = _raw([new])
    built = lifts.build_lifts(raw)
    old = _tlm([(8.0003, 46.0004), (8.006, 46.006)], [1, 2], art="Sesselbahn", name="Alt 2er")
    rep = lifts.merge_reference(built, raw, [old], [])
    assert [lf.tags.get("name") for lf in built] == ["Neu 6er"]
    assert rep.counts["tlm_vermutlich_ersetzt"] == 1


def test_bav_name_for_unnamed_station():
    w = _gondola_way(600)
    raw = _raw([w])
    built = lifts.build_lifts(raw)
    lifts.merge_reference(built, raw, [], [_stop("Bergstation", (8.01, 46.0003)),
                                           _stop("Bus", (8.0, 46.0), "Bus")])
    assert [s.name for s in built[0].stations] == [None, "Bergstation"]


def test_in_switzerland():
    assert lifts_ref.in_switzerland((7.75, 46.02))  # Zermatt
    assert not lifts_ref.in_switzerland((9.61, 47.10))  # Malbun (FL)
    assert not lifts_ref.in_switzerland((10.32, 46.96))  # Ischgl (A)


def test_real_file_check_results():
    """Plausibility of the merged file (fails if the check rules regress)."""
    path = DATA / "lifts.json"
    if not path.exists():
        pytest.skip("data/lifts.json not built")
    d = json.loads(path.read_text(encoding="utf-8"))
    recs = {r["id"]: r for r in d["lifts"]}
    names = {r.get("n") for r in recs.values()}
    feats = {f["properties"]["id"]: f for f in d["geo"]["features"]}
    aerial = [r for r in recs.values() if r["k"] in lifts.AERIAL_KINDS]
    with_tlm = [r for r in aerial if r.get("gs") == "swisstopo"]
    assert len(with_tlm) > 0.8 * len(aerial)  # most cables have surveyed supports
    for r in with_tlm:
        p = feats[r["id"]]["properties"]
        assert all(0 <= h <= lifts.H_MAX for h in p.get("h", {}).values())
    assert sum(1 for r in recs.values() if r["k"] in lifts.SKI_KINDS) > 900
    assert "Funivia Intragna-Pila-Costa" in names  # OSM goods, BAV stops at both ends
    # in swissTLM3D only, but shares its valley station with the new OSM 6-seater: not added
    assert "Greppon Blanc 3" not in names and "Les Chottes-La Meina-Greppon Blanc" in names
    assert any(r.get("src") == "swisstopo" for r in recs.values())  # other gaps filled from TLM
    assert not any("Hors-service" in (n or "") for n in names)
    for r in recs.values():
        assert ("osm" in r) == (r.get("src") != "swisstopo")
        for s in r["st"]:
            assert s.get("ns") in (None, "bav")
