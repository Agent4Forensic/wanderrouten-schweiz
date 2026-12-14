"""One pre-built vector tile set for the app's own static data (DECISIONS Nr. 105/115, package C).

Today huts, stops, lifts, ski pistes/tours and the route overview are about 25 separate GeoJSON
sources that the web view cuts into tiles at run time on the main thread. Here they are cut once,
offline, into ``data/world/overlay.mbtiles`` (MVT, zoom 0-14, one layer per topic) which the map loads
like any other vector source.

    .venv/bin/python -m pipeline.overlay_tiles --out data/world/overlay.mbtiles
    .venv/bin/python -m pipeline.overlay_tiles --out /tmp/x.mbtiles --maxzoom 10   # quick try

Layers (``source-layer``), properties as the client layers read them today:

    routes        line   i c g w k        route overview pieces (promoteId "i"); all zooms, never dropped
    lifts         line   id k tun h py ms aerialways and rail lines
    lift_points   point  t id si n ski    stations (t=st) and pylons (t=py)
    ski_pistes    line   id d label       pistes (label = "ref name" if any)
    ski_areas     poly   id n
    ski_tours     line   k r              ski/snowshoe tours (r = ",12,34," route tokens)
    huts          point  i c g n          i = index in huts.json; day state (x, r) stays dynamic
    stops         point  i m big n        i = index in stops.json
    summitways    point  i icon ele       summit-path check (icon computed like summitWayIcon)

Not in the set (dynamic, stay GeoJSON): selected route, hover, own route, weather, look-around, the
building highlight, ring around route-end stops. Contour lines, rock and scree stay the swisstopo layers.

Routes are only simplified per zoom, never dropped, so paths stay clear at every level. Other lines
are simplified the same way; points are thinned by their own minimum zoom only.
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import sqlite3
import time
from collections import defaultdict
from pathlib import Path

import mapbox_vector_tile as mvt
import shapely
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, shape

from .config import DATA

WORLD = 40075016.685578488
EXTENT = 4096
BUFFER = 64  # extent units around each tile (line joins, labels at the edge)
MAX_Z = 14
VERSION = 1
# primary mode of a stop: first of these that the stop has (src/logic/stops.ts MODE_ORDER)
MODE_ORDER = ["rail", "metro", "ship", "tram", "funicular", "aerial", "bus", "other"]
MAJOR_MODES = {"rail", "metro", "ship"}

# (kind, minzoom) per layer; features may raise their own minimum zoom ("_z")
LAYERS: dict[str, tuple[str, int]] = {
    "routes": ("line", 0),
    "lifts": ("line", 7),
    "lift_points": ("point", 10),
    "ski_pistes": ("line", 8),
    "ski_areas": ("poly", 6),
    "ski_tours": ("line", 8),
    "huts": ("point", 8),
    "stops": ("point", 9),
    "summitways": ("point", 10),
}
# tolerance in extent units (1 unit = tile size / 4096) used for simplification: below the
# pixel size of a 512 px tile (8 units), so a simplified line never leaves its pixel
SIMPLIFY_UNITS = 2.0


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- geometry


def to_merc(lon: float, lat: float) -> tuple[float, float]:
    lat = max(min(lat, 85.0511), -85.0511)
    x = lon / 360 * WORLD
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi * WORLD / 2
    return x, y


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    """(minx, miny, maxx, maxy) of a tile in Web Mercator metres."""
    size = WORLD / 2**z
    west = -WORLD / 2 + x * size
    north = WORLD / 2 - y * size
    return west, north - size, west + size, north


def merc_tile(mx: float, my: float, z: int) -> tuple[int, int]:
    n = 2**z
    size = WORLD / n
    tx = int((mx + WORLD / 2) // size)
    ty = int((WORLD / 2 - my) // size)
    return min(max(tx, 0), n - 1), min(max(ty, 0), n - 1)


def project(geom):
    """lon/lat shapely geometry -> Web Mercator."""
    return shapely.transform(geom, lambda a: _merc_array(a))


def _merc_array(a):
    import numpy as np

    out = np.empty_like(a, dtype="float64")
    lat = np.clip(a[:, 1], -85.0511, 85.0511)
    out[:, 0] = a[:, 0] / 360 * WORLD
    out[:, 1] = np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)) / np.pi * WORLD / 2
    return out


def unit_m(z: int) -> float:
    """Metres per extent unit at zoom z."""
    return WORLD / 2**z / EXTENT


# ---------------------------------------------------------------- features


class Feat:
    __slots__ = ("geom", "layer", "minz", "props")

    def __init__(self, layer: str, geom, props: dict, minz: int | None = None) -> None:
        self.layer = layer
        self.geom = geom  # Web Mercator
        self.props = props
        self.minz = LAYERS[layer][1] if minz is None else max(minz, LAYERS[layer][1])


def _line(coords):
    return project(LineString(coords)) if len(coords) >= 2 else None


def _geo_feats(layer: str, fc: dict, props_of, minz_of=None):
    for f in fc["features"]:
        g = f.get("geometry")
        if not g:
            continue
        props = props_of(f["properties"])
        if props is None:
            continue
        geom = project(shape(g))
        if geom.is_empty:
            continue
        yield Feat(layer, geom, props, minz_of(f["properties"]) if minz_of else None)


def hut_group(h: dict) -> int:
    """Same as src/logic/huts.ts hutGroup."""
    if h.get("t") == "alpine_hut":
        return 1
    if h.get("c") == "bare":
        return 2
    ele = h.get("e") or h.get("ez") or 0
    return 3 if ele >= 1200 else 4


HUT_MINZ = {1: 9, 2: 10, 3: 11, 4: 12}  # client minzoom 10/11/12/13 minus one (fade, labels)


def primary_mode(modes: list[str], bits: int) -> str:
    have = [m for i, m in enumerate(modes) if bits & (1 << i)]
    return next((m for m in MODE_ORDER if m in have), "other")


def summit_icon(row: dict) -> str | None:
    """Same as src/logic/summitways.ts summitWayIcon."""
    status = row.get("status")
    if status == "weg":
        return "sw-signed" if row.get("src") == "tlm" else "sw-unsigned"
    if status == "nah":
        return "sw-near"
    return None


def load_features(data: Path = DATA) -> list[Feat]:
    out: list[Feat] = []

    def rd(name: str):
        p = data / name
        return json.loads(p.read_text("utf-8")) if p.exists() else None

    ov = rd("overview-fine.geojson") or rd("overview-coarse.geojson")
    if ov:
        keep = ("i", "c", "g", "w", "k")
        out += _geo_feats("routes", ov, lambda p: {k: p[k] for k in keep if k in p})

    lifts = rd("lifts.json")
    if lifts:
        keep = ("id", "k", "tun", "h", "py", "ms")

        def lp(p):
            q = {k: p[k] for k in keep if k in p and k not in ("py", "h", "ms")}
            if "py" in p:
                q["py"] = len(p["py"])
            return q

        out += _geo_feats("lifts", lifts["geo"], lp)
        ski_kinds = {"drag_lift", "t-bar", "j-bar", "platter", "rope_tow", "magic_carpet"}
        for r in lifts["lifts"]:
            for si, s in enumerate(r.get("st", [])):
                p = {"t": "st", "id": r["id"], "si": si}
                if s.get("n"):
                    p["n"] = s["n"]
                if r["k"] in ski_kinds:
                    p["ski"] = 1
                x, y = to_merc(*s["c"][:2])
                out.append(Feat("lift_points", Point(x, y), p, 11))
        for f in lifts["geo"]["features"]:
            for i in f["properties"].get("py") or []:
                lon, lat = f["geometry"]["coordinates"][i][:2]
                x, y = to_merc(lon, lat)
                out.append(Feat("lift_points", Point(x, y), {"t": "py", "id": f["properties"]["id"]}, 13))

    pistes = rd("ski-pistes.json")
    if pistes:
        by_id = {r["id"]: r for r in pistes["pistes"]}

        def pp(p):
            r = by_id.get(p["id"], {})
            q = {"id": p["id"], "d": p.get("d")}
            label = " ".join(x for x in (r.get("ref"), r.get("n")) if x)
            if label:
                q["label"] = label
            return q

        out += _geo_feats("ski_pistes", pistes["geo"], pp)
        out += _geo_feats("ski_areas", pistes["areaGeo"], lambda p: {"id": p["id"], "n": p.get("n", "")})

    tours = rd("ski-tours.json")
    if tours:
        out += _geo_feats("ski_tours", tours["geo"], lambda p: {"k": p["k"], "r": p.get("r", "")})

    huts = rd("huts.json")
    if huts:
        for i, h in enumerate(huts["huts"]):
            g = hut_group(h)
            p = {"i": i, "c": h["c"], "g": g}
            if h.get("n"):
                p["n"] = h["n"]
            x, y = to_merc(h["x"], h["y"])
            out.append(Feat("huts", Point(x, y), p, HUT_MINZ[g]))

    stops = rd("stops.json")
    if stops:
        for i, s in enumerate(stops["stops"]):
            m = primary_mode(stops["modes"], s[3])
            big = 1 if m in MAJOR_MODES else 0
            x, y = to_merc(s[1], s[2])
            out.append(Feat("stops", Point(x, y), {"i": i, "m": m, "big": big, "n": s[0]}, 9 if big else 12))

    sw = rd("summitpaths.json")
    if sw:
        names = sw["fields"]
        for i, row in enumerate(sw["rows"]):
            r = dict(zip(names, row))
            ic = summit_icon(r)
            if ic:
                x, y = to_merc(r["lon"], r["lat"])
                out.append(Feat("summitways", Point(x, y), {"i": i, "icon": ic, "ele": r["ele"]}))
    return out


# ---------------------------------------------------------------- tiling


def simplified(feat: Feat, z: int):
    """Geometry for zoom z: lines/polygons simplified to below a pixel, never emptied."""
    g = feat.geom
    if feat.layer in ("lift_points", "huts", "stops", "summitways"):
        return g
    tol = unit_m(z) * SIMPLIFY_UNITS
    s = shapely.simplify(g, tol, preserve_topology=False)
    if s.is_empty:
        return g if z >= MAX_Z else None
    return s


def _clip_parts(g, rect):
    """Clip to rect; return list of geometries of the wanted kind (no empties, no stray points)."""
    c = shapely.clip_by_rect(g, *rect)
    if c.is_empty:
        return []
    parts = list(c.geoms) if hasattr(c, "geoms") else [c]
    keep = []
    for p in parts:
        if isinstance(p, (LineString, Polygon)) and not p.is_empty:
            keep.append(p)
        elif isinstance(p, (MultiLineString, MultiPolygon)):
            keep.extend(p.geoms)
    return keep


def build_tiles(feats: list[Feat], maxzoom: int = MAX_Z, minzoom: int = 0, log=_log):
    """Yield (z, x, y, bytes) for every non-empty tile, zoom by zoom."""
    for z in range(minzoom, maxzoom + 1):
        t0 = time.time()
        buckets: dict[tuple[int, int], dict[str, list]] = defaultdict(lambda: defaultdict(list))
        pad = BUFFER * unit_m(z)
        for f in feats:
            if z < f.minz:
                continue
            g = simplified(f, z)
            if g is None:
                continue
            if isinstance(g, Point):
                tx, ty = merc_tile(g.x, g.y, z)
                buckets[(tx, ty)][f.layer].append({"geometry": g, "properties": f.props})
                continue
            minx, miny, maxx, maxy = g.bounds
            x0, y1 = merc_tile(minx, miny, z)
            x1, y0 = merc_tile(maxx, maxy, z)
            # y0 <= y1 (north is smaller y)
            for tx in range(x0, x1 + 1):
                for ty in range(y0, y1 + 1):
                    b = tile_bounds(z, tx, ty)
                    rect = (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad)
                    for part in _clip_parts(g, rect):
                        buckets[(tx, ty)][f.layer].append({"geometry": part, "properties": f.props})
        n = 0
        for (tx, ty), layers in buckets.items():
            b = tile_bounds(z, tx, ty)
            data = mvt.encode(
                [{"name": name, "features": fs} for name, fs in layers.items()],
                quantize_bounds=b,
                default_options={"extents": EXTENT},
            )
            n += 1
            yield z, tx, ty, data
        log(f"  zoom {z:2d}: {n} tiles ({time.time() - t0:.1f} s)")


# ---------------------------------------------------------------- MBTiles


def open_mbtiles(path: Path, maxzoom: int, minzoom: int = 0) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    db = sqlite3.connect(path)
    db.executescript(
        """
        CREATE TABLE metadata (name TEXT, value TEXT);
        CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB);
        CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row);
        """
    )
    vector_layers = [
        {"id": n, "minzoom": mz, "maxzoom": maxzoom, "fields": {}} for n, (_k, mz) in LAYERS.items()
    ]
    meta = {
        "name": "Wanderrouten Schweiz overlay",
        "format": "pbf",
        "type": "overlay",
        "version": str(VERSION),
        "minzoom": str(minzoom),
        "maxzoom": str(maxzoom),
        "bounds": "5.9,45.8,10.5,47.9",
        "compression": "gzip",
        "attribution": "OpenStreetMap (ODbL), swisstopo, opentransportdata.swiss, SAC",
        "json": json.dumps({"vector_layers": vector_layers}),
    }
    db.executemany("INSERT INTO metadata VALUES (?, ?)", meta.items())
    return db


def put_tile(db: sqlite3.Connection, z: int, x: int, y: int, data: bytes) -> None:
    tms = 2**z - 1 - y
    db.execute(
        "INSERT OR REPLACE INTO tiles VALUES (?, ?, ?, ?)", (z, x, tms, gzip.compress(data, 9, mtime=0))
    )


def build(out: Path, data: Path = DATA, maxzoom: int = MAX_Z, log=_log) -> int:
    feats = load_features(data)
    by_layer: dict[str, int] = defaultdict(int)
    for f in feats:
        by_layer[f.layer] += 1
    log("features: " + ", ".join(f"{k} {v}" for k, v in by_layer.items()))
    tmp = out.with_suffix(".mbtiles.part")
    db = open_mbtiles(tmp, maxzoom)
    n = 0
    for z, x, y, blob in build_tiles(feats, maxzoom, log=log):
        put_tile(db, z, x, y, blob)
        n += 1
    db.commit()
    db.execute("VACUUM")
    db.close()
    tmp.replace(out)
    log(f"{n} tiles, {out.stat().st_size / 1e6:.1f} MB -> {out}")
    return n


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", type=Path, default=DATA / "world" / "overlay.mbtiles")
    ap.add_argument("--data", type=Path, default=DATA)
    ap.add_argument("--maxzoom", type=int, default=MAX_Z)
    a = ap.parse_args()
    build(a.out, a.data, a.maxzoom)


if __name__ == "__main__":
    main()
