"""Winter layers (pipeline/ski.py): pistes from OSM, ski touring/snowshoe routes from swisstopo."""

from __future__ import annotations

import json
import struct

import pytest

from pipeline import ski
from pipeline.config import DATA


def _way(wid, nodes, coords, **tags):
    return {"id": wid, "t": {"piste:type": "downhill", **tags}, "n": nodes, "c": coords}


def _c(n, x0=8.0, y0=46.0):
    return [(x0 + i * 0.001, y0) for i in range(n)]


def test_difficulty_only_known_values():
    assert ski.difficulty("Easy ") == "easy"
    assert ski.difficulty("wasy") is None
    assert ski.difficulty(None) is None


def test_pistes_grouped_by_relation_and_name_nothing_invented():
    raw = {
        "ways": [
            _way(1, [1, 2], _c(2), **{"piste:difficulty": "intermediate"}),
            _way(2, [2, 3], _c(2, 8.001)),  # difficulty from the relation
            _way(3, [10, 11], _c(2, 8.1), name="Standard", **{"piste:difficulty": "easy"}),
            _way(4, [11, 12], _c(2, 8.101), name="Standard", **{"piste:difficulty": "easy"}),
            _way(5, [20, 21], _c(2, 8.2), name="Standard", **{"piste:difficulty": "easy"}),
            _way(6, [30, 31], _c(2, 8.3)),  # nothing tagged
        ],
        "rels": [{"id": 900, "t": {"route": "piste", "name": "Talabfahrt", "piste:ref": "7",
                                  "piste:difficulty": "intermediate"}, "w": [1, 2]}],
        "areas": [],
    }
    ps = {p["id"]: p for p in ski.build_pistes(raw)}
    rel = ps["p1"]
    assert rel["n"] == "Talabfahrt" and rel["ref"] == "7" and rel["dif"] == "intermediate"
    assert rel["osm"] == "relation/900" and rel["ways"] == 2
    # connected ways with the same name form one piste, a separate one with the same name not
    assert ps["p3"]["ways"] == 2 and ps["p5"]["ways"] == 1
    bare = ps["p6"]
    assert bare["dif"] is None and "n" not in bare and bare["osm"] == "way/6"


def test_way_difficulty_wins_over_relation():
    raw = {"ways": [_way(1, [1, 2], _c(2), **{"piste:difficulty": "advanced"}),
                    _way(2, [2, 3], _c(2, 8.001))],
           "rels": [{"id": 5, "t": {"route": "piste", "piste:difficulty": "easy"}, "w": [1, 2]}],
           "areas": []}
    difs = sorted(p["dif"] for p in ski.build_pistes(raw))
    assert difs == ["advanced", "easy"]


def test_areas_simplified_and_named_only_if_tagged():
    ring = [(8.0, 46.0), (8.01, 46.0), (8.01, 46.01), (8.005, 46.01000001), (8.0, 46.01), (8.0, 46.0)]
    out = ski.build_areas({"areas": [
        {"osm": "way/1", "t": {"landuse": "winter_sports", "name": "Test", "website": "x"},
         "p": [[ring]]},
        {"osm": "way/2", "t": {"landuse": "winter_sports"}, "p": [[ring[:3]]]},  # degenerate
    ]})
    assert len(out) == 1
    assert out[0]["n"] == "Test" and "web" not in out[0]
    assert len(out[0]["polys"][0][0]) == 5  # the point on the straight edge is dropped


def test_simplify_and_samples():
    line = [(0.0, 0.0), (5.0, 0.5), (10.0, 0.0), (10.0, 10.0)]
    assert ski.simplify_xy(line, 1.0) == [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)]
    assert ski.simplify_xy(line, 0.1) == line
    pts = [(float(i), 0.0) for i in range(100)]
    s = ski.sample_points(pts, 12)
    assert len(s) == 12 and s[0] == pts[0] and s[-1] == pts[-1]
    assert ski.sample_points(pts[:5], 12) == pts[:5]


def _gpkg(wkb: bytes) -> bytes:
    # GeoPackage header: magic, version 0, flags (little endian, no envelope), srs id
    return b"GP" + bytes([0, 0b00000001]) + struct.pack("<i", 2056) + wkb


def _ls(pts, z=True):
    gt = 1002 if z else 2
    body = struct.pack("<BII", 1, gt, len(pts))
    for p in pts:
        body += struct.pack("<ddd" if z else "<dd", *(p + (0.0,) if z else p))
    return body


def test_parse_gpkg_linestring_z_and_multi():
    a = [(2600000.0, 1200000.0), (2600010.0, 1200005.0)]
    assert ski.parse_gpkg_geom(_gpkg(_ls(a))) == [a]
    multi = struct.pack("<BII", 1, 1005, 2) + _ls(a) + _ls(a[::-1])
    assert ski.parse_gpkg_geom(_gpkg(multi)) == [a, a[::-1]]
    assert ski.parse_gpkg_geom(_gpkg(_ls(a, z=False))) == [a]
    with pytest.raises(ValueError):
        ski.parse_gpkg_geom(b"XX" + b"\0" * 20)


def test_match_routes_by_shared_vertices():
    s1 = [[(0.0, 0.0), (10.0, 0.0), (20.0, 0.0)]]
    s2 = [[(20.0, 0.0), (30.0, 0.0)]]  # touches s1 only at its end
    s3 = [[(100.0, 0.0), (110.0, 0.0)]]
    r_a = [[(0.0, 0.0), (10.0, 0.0), (20.0, 0.0), (30.0, 0.0)]]
    r_b = [[(20.0, 0.0), (25.0, 5.0)]]  # only one shared vertex with s1 and s2
    assert ski.match_routes([s1, s2, s3], [r_a, r_b]) == [[0], [0], []]


def _row(lines, **kw):
    return {"lines": lines, **kw}


def test_route_record_only_described_routes():
    assert ski.route_record({"name": "Keine Routeninfo verfügbar"}, "ski") is None
    r = ski.route_record({"sacid": 1, "name": "Synth", "name_de": "Von A", "target_name": "Gipfel",
                          "target_altitude": 2415.0, "difficulty_de": "WS+",
                          "ascent_altitude": "1330", "ascent_time": 240, "descent_time": None,
                          "url_sac_de": "https://www.sac-cas.ch/x", "route_uuid": "{ab-c}"}, "ski")
    assert r == {"k": "ski", "n": "Von A", "t": "Gipfel", "tz": 2415, "dif": "WS+", "up": 1330,
                 "upt": 240, "url": "https://www.sac-cas.ch/x", "uuid": "ab-c"}
    r2 = ski.route_record({"sacid": 2, "difficulty_de": "unbekannt", "url_sac_de": "http://x"},
                          "snowshoe")
    assert r2 == {"k": "snowshoe"}


def test_build_tours_dedupes_shared_segments_and_drops_foreign():
    a = [[(2600000.0, 1200000.0), (2600100.0, 1200000.0)]]
    b = [[(2600100.0, 1200000.0), (2600200.0, 1200000.0)]]
    c = [[(2700000.0, 1100000.0), (2700100.0, 1100000.0)]]
    ski_data = {
        "network": [_row(a, discipline="ski_tour", access=2, direction=1),
                    _row(b, discipline="ski_snowshoe_tour", access=0, direction=0),
                    _row(c, discipline="ski_tour", access=0, direction=0)],
        "routes": [_row(a + b, sacid=1, name_de="Tour 1", difficulty_de="WS", source="swisstopo_sac"),
                   _row(c, sacid=9, name_de="Fremd", difficulty_de="L", source="dav_oeav_avs")],
    }
    snow_data = {
        "network": [_row(b, discipline="ski_snowshoe_tour", access=0),
                    _row(c, discipline="snowshoe_tour", access=0)],
        "routes": [_row(b, sacid=2, name_de="Schneeschuh", difficulty_de="WT2",
                        source="swisstopo_sac")],
    }
    segs, routes = ski.build_tours(ski_data, snow_data, lambda x, y: (x / 1e5, y / 1e5))
    assert [r["n"] for r in routes] == ["Tour 1", "Schneeschuh"]
    props = [s["props"] for s in segs]
    # segment c only carries the foreign route: dropped from both networks; b only once
    assert props == [{"k": "s", "a": "care", "dir": "up", "r": ",0,"}, {"k": "b", "r": ",0,1,"}]
    assert routes[0]["len"] == 200 and routes[0]["bb"] == [26.0, 12.0, 26.002, 12.0]


def test_assign_heights_min_max_or_nothing():
    items = [{"s": [(1.0, 1.0), (2.0, 2.0)]}, {"s": [(3.0, 3.0)]}]
    hs = {(1.0, 1.0): 1500.4, (2.0, 2.0): 2100.6, (3.0, 3.0): None}
    n = ski.assign_heights(items, lambda it: it["s"], lambda pts: [hs[p] for p in pts])
    assert n == 1
    assert items[0]["z0"] == 1500 and items[0]["z1"] == 2101
    assert "z0" not in items[1]


def test_outputs_have_sources_and_no_internal_fields():
    p = {"id": "p1", "dif": None, "lines": [[(8.0, 46.0), (8.001, 46.0)]], "osm": "way/1",
         "ways": 1, "_samples": []}
    out = ski.pistes_output([p], [], "2026-12-11", "2026-12-13")
    assert out["pistes"] == [{"id": "p1", "osm": "way/1", "ways": 1, "len": 77}]
    assert out["geo"]["features"][0]["properties"] == {"id": "p1"}
    assert "ODbL" in out["source"]["osm"]
    t = ski.tours_output([], [{"k": "ski", "len": 1, "bb": [0, 0, 0, 0], "_samples": []}], {}, "x")
    assert t["routes"] == [{"k": "ski", "len": 1, "bb": [0, 0, 0, 0]}]
    assert "Opendata BY" in t["source"]["tours"]


@pytest.mark.skipif(not (DATA / "ski-tours.json").exists(), reason="pipeline.ski not run")
def test_real_files():
    t = json.loads((DATA / "ski-tours.json").read_text(encoding="utf-8"))
    used = {int(i) for f in t["geo"]["features"] for i in
            f["properties"].get("r", "").strip(",").split(",") if i}
    assert used == set(range(len(t["routes"])))
    assert all(r["k"] in ("ski", "snowshoe") for r in t["routes"])
    p = json.loads((DATA / "ski-pistes.json").read_text(encoding="utf-8"))
    assert all(x.get("dif") in (None, *ski.PISTE_DIFFICULTIES) for x in p["pistes"])
