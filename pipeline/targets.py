"""Search targets for "Eigene Route" (DECISIONS.md 70): named places from real data only.

* **swissNAMES3D** (swisstopo OGD, STAC collection ``ch.swisstopo.swissnames3d``, CSV in LV95):
  summits (Hauptgipfel, Gipfel, Alpiner Gipfel, Haupthügel, Hügel, Felskopf), passes, viewpoints,
  huts and remote inns (Gebäudenutzung Schutzhütte / Gasthof abgelegen), mountain railway and
  boat stations, waterfalls, places (Ort) and lakes (label point of the lake polygon).
  Downloaded once (SHA-256 from the STAC asset checked), cached in ``pipeline/cache/names/``
  (not versioned).
* **OpenStreetMap** ``natural=peak`` with ``summit:cross=yes`` (same Geofabrik extract as the
  pipeline): marks the matching swissNAMES3D summit (≤ ``CROSS_MATCH_M``) as "Gipfelkreuz";
  named OSM summits with a cross but without a swissNAMES3D counterpart are added.
* **Stations** from ``data/places.json`` (OSM railway=station/halt).

Per target the distance to the nearest point of the routable network is stored (and that point,
if it lies within ``SNAP_MAX_M``; lakes: ``LAKE_SNAP_MAX_M`` from the label point). The app snaps
again on its own tiles; targets farther away are listed with an explanation and never routed.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import math
import os
import zipfile
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, DATA, OSM_DIR, PBF_FILE, USER_AGENT

STAC_ITEMS = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissnames3d/items"
NAMES_DIR = CACHE / "names"
TARGETS_FORMAT = 1
SNAP_MAX_M = 150.0
LAKE_SNAP_MAX_M = 600.0
REPORT_MAX_M = 2000.0  # distances beyond this are stored as -1 ("weit")
CROSS_MATCH_M = 150.0
NEAR_MAX_M = 15000.0

# swissNAMES3D OBJEKTART (points) → our kind
PKT_KIND = {
    "Hauptgipfel": "peak", "Gipfel": "peak", "Alpiner Gipfel": "peak", "Haupthuegel": "peak",
    "Huegel": "peak", "Felskopf": "peak",
    "Pass": "pass", "Strassenpass": "pass",
    "Aussichtspunkt": "viewpoint",
    "Uebrige Bahnen": "lift", "Haltestelle Schiff": "boat", "Haltestelle Bahn": "station",
    "Wasserfall": "waterfall",
    "Ort": "place",
}
HUT_USE = {"Schutzhuette": "hut", "Gasthof abgelegen": "inn"}
KINDS = ["peak", "pass", "viewpoint", "hut", "inn", "lift", "boat", "station", "waterfall",
         "place", "lake"]
# access points (trailheads) for "Wege hierher": swissNAMES3D stops + OSM stations + OSM car parks
ACCESS_ART = {"Haltestelle Bahn": "bahn", "Haltestelle Bus": "bus", "Uebrige Bahnen": "bergbahn",
              "Haltestelle Schiff": "schiff"}
ACCESS_TYPES = ["bahn", "bus", "bergbahn", "schiff", "parkplatz"]
ACCESS_SNAP_M = 200.0
NO_PUBLIC_ACCESS = ("private", "no", "customers", "permit", "delivery", "agricultural", "forestry")
NEAR_POP = {"100 bis 999", "1'000 bis 1'999", "2'000 bis 9'999", "10'000 bis 49'999",
            "50'000 bis 100'000", "> 100'000"}

_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)
_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_names(names_dir: Path = NAMES_DIR) -> dict:
    """Latest swissNAMES3D CSV (LV95) once; metadata in ``source.json``."""
    meta_path = names_dir / "source.json"
    if meta_path.exists():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if (names_dir / meta["file"]).exists():
            return meta
    if os.environ.get("WANDER_OFFLINE") == "1":
        raise FileNotFoundError("swissNAMES3D fehlt und WANDER_OFFLINE=1")
    import requests

    names_dir.mkdir(parents=True, exist_ok=True)
    resp = requests.get(STAC_ITEMS, headers={"User-Agent": USER_AGENT}, timeout=60)
    resp.raise_for_status()
    items = sorted(resp.json()["features"], key=lambda f: f["properties"].get("datetime") or "")
    item = next(f for f in reversed(items)
                if any(a["type"] == "application/x.csv+zip" for a in f["assets"].values()))
    name, asset = next(
        (k, a) for k, a in item["assets"].items() if a["type"] == "application/x.csv+zip"
    )
    mh = asset["checksum:multihash"].lower()
    if not mh.startswith("1220"):
        raise ValueError(f"unerwarteter Multihash {mh}")
    sha = mh[4:]
    path = names_dir / name
    if not path.exists() or _sha256(path) != sha:
        _log(f"  swissNAMES3D laden: {asset['href']}")
        part = path.with_suffix(".part")
        with requests.get(asset["href"], headers={"User-Agent": USER_AGENT}, stream=True,
                          timeout=120) as r:
            r.raise_for_status()
            with part.open("wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
        if _sha256(part) != sha:
            part.unlink()
            raise ValueError("SHA-256 der swissNAMES3D-Datei stimmt nicht")
        part.rename(path)
    elif _sha256(path) != sha:
        raise ValueError("SHA-256 der swissNAMES3D-Datei stimmt nicht")
    meta = {
        "collection": "ch.swisstopo.swissnames3d",
        "item": item["id"],
        "item_datetime": item["properties"].get("datetime"),
        "url": asset["href"],
        "sha256": sha,
        "file": name,
        "licence": "https://www.swisstopo.admin.ch/ogd-conditions",
        "attribution": "© swisstopo",
        "retrieved": __import__("time").strftime("%Y-%m-%d"),
    }
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


def _rows(zf: zipfile.ZipFile, suffix: str):
    name = next(n for n in zf.namelist() if n.endswith(suffix))
    with zf.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"), delimiter=";")


def read_names(path: Path) -> tuple[list[dict], list[tuple[str, float, float]], list[dict]]:
    """Targets (LV95), reference places for "bei …" and access points (stops, stations)."""
    groups: dict[str, dict] = {}
    near: list[tuple[str, float, float]] = []
    access: list[dict] = []
    with zipfile.ZipFile(path) as zf:
        for row in _rows(zf, "_PKT.csv"):
            art = row["OBJEKTART"]
            if art in ACCESS_ART and row["STATUS"] in ("offiziell", "ueblich"):
                access.append({"name": row["NAME"], "type": ACCESS_ART[art], "x": float(row["E"]),
                               "y": float(row["N"]), "src": "swissNAMES3D"})
            kind = PKT_KIND.get(art)
            if art in ("Gebaeude", "Offenes Gebaeude"):
                kind = HUT_USE.get(row["GEBAEUDENUTZUNG"])
            if art == "Ort" and row["EINWOHNERKATEGORIE"] in NEAR_POP:
                near.append((row["NAME"], float(row["E"]), float(row["N"])))
            if not kind or row["STATUS"] not in ("offiziell", "ueblich"):
                continue
            _add(groups, row, kind, art)
        for row in _rows(zf, "_PLY.csv"):
            if row["OBJEKTART"] != "See" or row["STATUS"] not in ("offiziell", "ueblich"):
                continue
            _add(groups, row, "lake", "See")
    return list(groups.values()), near, access


def _add(groups: dict, row: dict, kind: str, art: str) -> None:
    key = row["UUID"] if row["UUID"] else f"{row['NAME']}|{row['E']}|{row['N']}"
    z = row.get("Z") or row.get("HOEHE") or ""
    try:
        zf = float(z)
    except ValueError:
        zf = math.nan
    g = groups.get(key)
    if g:  # same object, other language / endonym
        if row["NAME"] not in g["names"]:
            g["names"].append(row["NAME"])
        return
    groups[key] = {"names": [row["NAME"]], "kind": kind, "art": art, "x": float(row["E"]),
                   "y": float(row["N"]), "z": zf, "cross": False}


def osm_summit_crosses() -> list[dict]:
    """OSM natural=peak nodes with summit:cross=yes (name, position); cached per extract."""
    md5_file = PBF_FILE.with_suffix(PBF_FILE.suffix + ".md5")
    if not PBF_FILE.exists() or not md5_file.exists():
        _log("  OSM-Auszug fehlt: Gipfelkreuze übersprungen")
        return []
    checksum = md5_file.read_text().split()[0]
    path = OSM_DIR / f"summitcross_{checksum[:12]}_v1.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    import osmium

    out = []
    fp = osmium.FileProcessor(str(PBF_FILE), osmium.osm.NODE).with_filter(
        osmium.filter.TagFilter(("natural", "peak"))
    )
    for n in fp:
        if n.tags.get("summit:cross") != "yes" or not n.location.valid():
            continue
        out.append({"id": n.id, "name": n.tags.get("name"), "lon": round(n.location.lon, 6),
                    "lat": round(n.location.lat, 6), "ele": n.tags.get("ele")})
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(out, f)
    _log(f"  OSM summit:cross=yes: {len(out)} Gipfel")
    return out


def osm_parkings() -> list[dict]:
    """Public car parks (amenity=parking, no private/customer access) from the OSM extract; ways as
    the mean of their nodes, with the OSM ``fee`` and ``capacity`` as tagged (empty = not tagged,
    DECISIONS Nr. 111). Cached per extract."""
    md5_file = PBF_FILE.with_suffix(PBF_FILE.suffix + ".md5")
    if not PBF_FILE.exists() or not md5_file.exists():
        _log("  OSM-Auszug fehlt: Parkplätze übersprungen")
        return []
    checksum = md5_file.read_text().split()[0]
    path = OSM_DIR / f"parkings_{checksum[:12]}_v2.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            return json.load(f)
    import osmium

    out = []
    fp = (osmium.FileProcessor(str(PBF_FILE), osmium.osm.NODE | osmium.osm.WAY)
          .with_locations().with_filter(osmium.filter.TagFilter(("amenity", "parking"))))
    for o in fp:
        if o.tags.get("access") in NO_PUBLIC_ACCESS:
            continue
        if o.is_node():
            if not o.location.valid():
                continue
            lon, lat = o.location.lon, o.location.lat
        else:
            try:
                cs = [(nd.lon, nd.lat) for nd in o.nodes]
            except osmium.InvalidLocationError:
                continue
            if not cs:
                continue
            lon, lat = sum(c[0] for c in cs) / len(cs), sum(c[1] for c in cs) / len(cs)
        out.append({"name": o.tags.get("name") or "", "lon": round(lon, 6), "lat": round(lat, 6),
                    "fee": o.tags.get("fee") or "", "capacity": o.tags.get("capacity") or ""})
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(out, f)
    _log(f"  OSM-Parkplätze (öffentlich): {len(out)}")
    return out


def build_access(seg_index, near_grid, near, access: list[dict], out_dir: Path) -> dict:
    """Access points snapped to the exported graph: [name, type, lon, lat, edge id, fraction,
    distance m, near] and, for car parks, [fee, capacity] as tagged in OSM ("" = not tagged).
    Only those within ``ACCESS_SNAP_M`` of the network."""
    places_path = DATA / "places.json"
    if places_path.exists():
        places = [p for p in json.loads(places_path.read_text(encoding="utf-8"))
                  if p.get("kind") == "station"]
        xs, ys = _TO_LV95.transform([p["lon"] for p in places], [p["lat"] for p in places])
        osm = [{"name": p["name"], "type": "bahn", "x": x, "y": y, "src": "OSM"}
               for p, x, y in zip(places, xs, ys, strict=True)]
        og = _grid([(a["name"], a["x"], a["y"]) for a in osm], 500.0)
        pts = [(a["name"], a["x"], a["y"]) for a in osm]
        access = [a for a in access if not (
            a["type"] == "bahn"
            and _nearest_name(og, pts, a["x"], a["y"], 500.0, 300.0) == a["name"])] + osm
    parks = osm_parkings()
    if parks:
        xs, ys = _TO_LV95.transform([p["lon"] for p in parks], [p["lat"] for p in parks])
        access += [{"name": p["name"], "type": "parkplatz", "x": x, "y": y, "src": "OSM",
                    "fee": p.get("fee") or "", "capacity": p.get("capacity") or ""}
                   for p, x, y in zip(parks, xs, ys, strict=True)]
    items = []
    seen: set[tuple[str, str, int, int]] = set()
    for a in access:
        hit = seg_index.nearest(a["x"], a["y"], ACCESS_SNAP_M)
        if hit is None:
            continue
        e = seg_index.edges[hit[3]]
        key = (a["name"], a["type"], round(a["x"] / 100), round(a["y"] / 100))
        if key in seen:  # same stop twice (both directions of a road)
            continue
        seen.add(key)
        lon, lat = _TO_WGS.transform(a["x"], a["y"])
        nm = _nearest_name(near_grid, near, a["x"], a["y"], 2000.0, NEAR_MAX_M) or ""
        item = [a["name"], ACCESS_TYPES.index(a["type"]), round(lon, 5), round(lat, 5),
                e.qid, round(hit[4], 4), round(hit[0]), nm if nm != a["name"] else ""]
        if a["type"] == "parkplatz" and (a.get("fee") or a.get("capacity")):
            item += [a.get("fee") or "", a.get("capacity") or ""]
        items.append(item)
    items.sort(key=lambda it: (it[4], it[5]))
    doc = {"format": TARGETS_FORMAT, "types": ACCESS_TYPES,
           "fields": ["name", "type", "lon", "lat", "edge", "frac", "network_m", "near", "fee?",
                      "capacity?"],
           "snap_max_m": ACCESS_SNAP_M, "items": items}
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    (out_dir / "access.json.gz").write_bytes(gz)
    counts = {t: sum(1 for it in items if it[1] == i) for i, t in enumerate(ACCESS_TYPES)}
    _log(f"  Zugänge: {len(items)} {counts}, {len(gz) / 1e6:.2f} MB gzip")
    return {"count": len(items), "types": counts, "bytes": len(gz)}


def _grid(points: list[tuple[str, float, float]], cell: float):
    g: dict[tuple[int, int], list[int]] = {}
    for i, (_, x, y) in enumerate(points):
        g.setdefault((math.floor(x / cell), math.floor(y / cell)), []).append(i)
    return g


def _nearest_name(g, points, x: float, y: float, cell: float, max_m: float) -> str | None:
    best, bn = max_m * max_m, None
    cx, cy = math.floor(x / cell), math.floor(y / cell)
    r = math.ceil(max_m / cell)
    for gx in range(cx - r, cx + r + 1):
        for gy in range(cy - r, cy + r + 1):
            for i in g.get((gx, gy), ()):
                n, px, py = points[i]
                d = (px - x) ** 2 + (py - y) ** 2
                if d < best:
                    best, bn = d, n
    return bn


def build_targets(seg_index, out_dir: Path) -> dict:
    meta = fetch_names()
    targets, near, access = read_names(NAMES_DIR / meta["file"])
    _log(f"  swissNAMES3D: {len(targets)} Ziele")
    # summit crosses (OSM)
    crosses = osm_summit_crosses()
    if crosses:
        xs, ys = _TO_LV95.transform([c["lon"] for c in crosses], [c["lat"] for c in crosses])
        peaks = [(str(i), t["x"], t["y"]) for i, t in enumerate(targets) if t["kind"] == "peak"]
        pg = _grid(peaks, 500.0)
        matched = added = 0
        for c, x, y in zip(crosses, xs, ys, strict=True):
            hit = _nearest_name(pg, peaks, x, y, 500.0, CROSS_MATCH_M)
            if hit is not None:
                targets[int(hit)]["cross"] = True
                matched += 1
            elif c.get("name"):
                try:
                    ele = float(str(c.get("ele") or "").split()[0].replace(",", "."))
                except (ValueError, IndexError):
                    ele = math.nan
                targets.append({"names": [c["name"]], "kind": "peak", "art": "OSM", "x": x,
                                "y": y, "z": ele, "cross": True, "osm": c["id"]})
                added += 1
        _log(f"  Gipfelkreuze: {matched} swissNAMES3D-Gipfeln zugeordnet, {added} aus OSM ergänzt")
    # stations (data/places.json)
    places_path = DATA / "places.json"
    if places_path.exists():
        places = [p for p in json.loads(places_path.read_text(encoding="utf-8"))
                  if p.get("kind") == "station"]
        xs, ys = _TO_LV95.transform([p["lon"] for p in places], [p["lat"] for p in places])
        for p, x, y in zip(places, xs, ys, strict=True):
            targets.append({"names": [p["name"]], "kind": "station", "art": "OSM", "x": x,
                            "y": y, "z": math.nan, "cross": False})
    # drop swissNAMES3D railway stops that duplicate an OSM station of the same name nearby
    osm_st = [(t["names"][0], t["x"], t["y"]) for t in targets
              if t["kind"] == "station" and t["art"] == "OSM"]
    sg = _grid(osm_st, 500.0)
    targets = [t for t in targets if not (
        t["kind"] == "station" and t["art"] != "OSM"
        and _nearest_name(sg, osm_st, t["x"], t["y"], 500.0, 300.0) == t["names"][0])]
    ng = _grid(near, 2000.0)
    access_info = build_access(seg_index, ng, near, access, out_dir)
    lons, lats = _TO_WGS.transform([t["x"] for t in targets], [t["y"] for t in targets])
    items = []
    n_snap = 0
    for t, lon, lat in zip(targets, lons, lats, strict=True):
        lim = LAKE_SNAP_MAX_M if t["kind"] == "lake" else SNAP_MAX_M
        hit = seg_index.nearest(t["x"], t["y"], REPORT_MAX_M)
        dist = -1 if hit is None else round(hit[0])
        nm = _nearest_name(ng, near, t["x"], t["y"], 2000.0, NEAR_MAX_M)
        name = " / ".join(t["names"])
        item = [name, KINDS.index(t["kind"]), round(lon, 5), round(lat, 5),
                None if math.isnan(t["z"]) else round(t["z"]), dist,
                nm if nm and nm != t["names"][0] else "", 1 if t["cross"] else 0]
        if hit is not None and hit[0] <= lim:
            slon, slat = _TO_WGS.transform(hit[1], hit[2])
            item += [round(slon, 6), round(slat, 6)]
            n_snap += 1
        items.append(item)
    items.sort(key=lambda it: (it[1], it[0]))
    doc = {
        "format": TARGETS_FORMAT,
        "kinds": KINDS,
        "fields": ["name", "kind", "lon", "lat", "z", "network_m", "near", "cross", "snap_lon",
                   "snap_lat"],
        "snap_max_m": SNAP_MAX_M,
        "lake_snap_max_m": LAKE_SNAP_MAX_M,
        "sources": {
            "swissnames3d": {k: meta.get(k) for k in ("item", "item_datetime", "sha256", "url")},
            "osm_summit_cross": len(crosses),
            "stations": "data/places.json",
        },
        "items": items,
    }
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    (out_dir / "targets.json.gz").write_bytes(gz)
    _log(f"  Ziele: {len(items)} ({n_snap} am Wegnetz), {len(raw) / 1e6:.1f} MB roh, "
         f"{len(gz) / 1e6:.2f} MB gzip")
    return {"count": len(items), "on_network": n_snap, "bytes": len(gz), "access": access_info}
