"""Pre-built overlay tiles (pipeline/overlay_tiles.py, package C)."""

from __future__ import annotations

import gzip
import json
import sqlite3

import mapbox_vector_tile as mvt
import pytest
from shapely.geometry import LineString

from pipeline import overlay_tiles as O


def _write(d, name, obj):
    (d / name).write_text(json.dumps(obj), "utf-8")


@pytest.fixture
def data(tmp_path):
    line = {"type": "LineString", "coordinates": [[7.80, 46.60], [8.10, 46.62], [8.30, 46.70]]}
    _write(tmp_path, "overview-fine.geojson", {
        "type": "FeatureCollection", "routes": [], "groups": [],
        "features": [{"type": "Feature", "properties": {"i": 7, "c": 1, "g": 0, "w": 2}, "geometry": line}],
    })
    _write(tmp_path, "huts.json", {"huts": [
        {"id": "a", "x": 8.0, "y": 46.6, "c": "stay", "t": "alpine_hut", "n": "Hut"},
        {"id": "b", "x": 8.01, "y": 46.61, "c": "food", "t": "restaurant", "e": 800},
    ]})
    _write(tmp_path, "stops.json", {"modes": ["rail", "bus"], "stops": [
        ["Bahnhof", 8.0, 46.6, 3, []], ["Bus", 8.02, 46.62, 2, []]]})
    _write(tmp_path, "lifts.json", {
        "lifts": [{"id": "L1", "k": "drag_lift", "st": [{"c": [8.0, 46.6], "n": "Tal"}, {"c": [8.01, 46.61]}]}],
        "geo": {"type": "FeatureCollection", "features": [{"type": "Feature",
            "properties": {"id": "L1", "k": "drag_lift", "py": [1]},
            "geometry": {"type": "LineString", "coordinates": [[8.0, 46.6], [8.01, 46.61]]}}]},
    })
    _write(tmp_path, "summitpaths.json", {"fields": ["name", "ele", "lon", "lat", "status", "src"], "rows": [
        ["A", 3000, 8.0, 46.6, "weg", "tlm"], ["B", 2000, 8.1, 46.6, "keiner", "osm"]]})
    return tmp_path


def decode(blob):
    return mvt.decode(blob)


def test_tile_math():
    b = O.tile_bounds(0, 0, 0)
    assert b[0] == pytest.approx(-O.WORLD / 2) and b[3] == pytest.approx(O.WORLD / 2)
    x, y = O.to_merc(8.005, 46.577)
    assert O.merc_tile(x, y, 12) == (2139, 1447)


def test_groups_and_modes():
    assert O.hut_group({"t": "alpine_hut"}) == 1
    assert O.hut_group({"t": "x", "c": "bare"}) == 2
    assert O.hut_group({"t": "x", "c": "stay", "ez": 1500}) == 3
    assert O.hut_group({"t": "x", "c": "stay", "e": 800}) == 4
    assert O.primary_mode(["rail", "bus"], 0b11) == "rail"
    assert O.primary_mode(["rail", "bus"], 0b10) == "bus"
    assert O.summit_icon({"status": "weg", "src": "tlm"}) == "sw-signed"
    assert O.summit_icon({"status": "weg", "src": "osm"}) == "sw-unsigned"
    assert O.summit_icon({"status": "keiner"}) is None


def test_features_loaded(data):
    feats = O.load_features(data)
    layers = {f.layer for f in feats}
    assert {"routes", "huts", "stops", "lifts", "lift_points", "summitways"} <= layers
    assert sum(f.layer == "summitways" for f in feats) == 1
    pts = [f.props for f in feats if f.layer == "lift_points"]
    assert {p["t"] for p in pts} == {"st", "py"}
    assert all(p.get("ski") == 1 for p in pts if p["t"] == "st")


def test_route_survives_every_zoom_and_clips(data):
    feats = [f for f in O.load_features(data) if f.layer == "routes"]
    tiles = list(O.build_tiles(feats, 12, log=lambda m: None))
    for z in range(13):
        zt = [t for t in tiles if t[0] == z]
        assert zt, f"route missing at zoom {z}"
        for _, _, _, blob in zt:
            f = decode(blob)["routes"]["features"][0]
            assert f["properties"] == {"i": 7, "c": 1, "g": 0, "w": 2}
    # at a high zoom the long line is cut across several tiles, coordinates stay near the tile box
    assert len([t for t in tiles if t[0] == 12]) > 3
    for _, _, _, blob in (t for t in tiles if t[0] == 12):
        for f in decode(blob)["routes"]["features"]:
            for x, y in f["geometry"]["coordinates"]:
                assert -O.BUFFER - 2 <= x <= O.EXTENT + O.BUFFER + 2


def test_minzoom_thins_points(data):
    feats = [f for f in O.load_features(data) if f.layer == "huts"]
    tiles = list(O.build_tiles(feats, 12, log=lambda m: None))
    names = lambda z: sum(len(decode(b)["huts"]["features"]) for zz, _, _, b in tiles if zz == z)
    assert names(8) == 0 and names(9) == 1  # group 1 from zoom 9, group 4 from 12
    assert names(12) == 2


def test_build_mbtiles(data, tmp_path):
    out = tmp_path / "o.mbtiles"
    n = O.build(out, data, maxzoom=11, log=lambda m: None)
    db = sqlite3.connect(out)
    assert db.execute("SELECT count(*) FROM tiles").fetchone()[0] == n > 0
    meta = dict(db.execute("SELECT name, value FROM metadata"))
    assert meta["format"] == "pbf" and meta["maxzoom"] == "11"
    assert {l["id"] for l in json.loads(meta["json"])["vector_layers"]} >= {"routes", "huts"}
    z, x, row, blob = db.execute("SELECT * FROM tiles WHERE zoom_level = 0").fetchone()
    assert (z, x, row) == (0, 0, 0)
    assert "routes" in decode(gzip.decompress(blob))


def test_simplify_never_empties_line():
    f = O.Feat("routes", O.project(LineString([(8.0, 46.6), (8.0001, 46.6001)])), {"i": 1})
    assert O.simplified(f, 14) is not None
