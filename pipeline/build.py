"""Pipeline entry point: ``python -m pipeline.build``.

Phase 2: seeds → geocoding → OSM relation match (or routing fallback) → tracks.
Phase 3: swisstopo elevation profile, walking time, POIs → data/routes.json; report.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from dataclasses import dataclass, field

from . import catalog, osm_extract, ridge, scenery, snap, trail_network
from . import routes as routes_mod
from .assemble import member_way_ids
from .cantons import canton_at, region_for
from .config import PBF_FILE, REPORT, TRACKS
from .display import AerialWay
from .geo import Coord, bbox, dist_m, line_length_m
from .geocode import Place, resolve_together
from .http_cache import OfflineCacheMiss
from .match import MAX_CANDIDATES, Candidate, choose, evaluate, name_candidates
from .pois import PoiGrid, cached_pois
from .report import write_report
from .route_graph import ROUTING_ALGO, RouteResult, WayGraph, choose_route
from .sac import max_grade, sac_of
from .seed import Seed, load_seeds

CH_BOX = (5.85, 45.75, 10.55, 47.85)  # POI pass for the whole country (catalogue)
BOX_BUFFER_DEG = 0.03  # ~2-3 km around waypoints for the routing network


@dataclass
class Outcome:
    seed: Seed
    places: dict[str, Place | None]
    status: str  # "relation" | "clipped" | "routed" | "open"
    note: str = ""
    coords: list[Coord] = field(default_factory=list)
    segments: list[list[Coord]] = field(default_factory=list)
    relation: dict | None = None
    way_ids: list[int] = field(default_factory=list)
    candidates: list[Candidate] = field(default_factory=list)
    sac_osm: str | None = None
    sac_share: dict[str, float] = field(default_factory=dict)
    route: dict | None = None

    @property
    def length_m(self) -> float:
        return sum(line_length_m(s) for s in self.segments) if self.segments else 0.0


def _geocode_seed(seed: Seed) -> dict[str, Place | None]:
    keys = ["start", "end"] + [f"via{i + 1}" for i in range(len(seed.via))]
    found = resolve_together([seed.start, seed.end, *seed.via])
    return dict(zip(keys, found))


def _pt(p: Place) -> Coord:
    return (p.lon, p.lat)


def _box(points: list[Coord]) -> tuple[float, float, float, float]:
    w, s, e, n = bbox(points)
    b = BOX_BUFFER_DEG
    return (w - b, s - b, e + b, n + b)


def _sac_stats(way_ids: list[int], ways: dict[int, osm_extract.OsmWay]):
    share: dict[str, float] = {}
    for wid in dict.fromkeys(way_ids):
        w = ways.get(wid)
        if w is None:
            continue
        g = sac_of(w.tags.get("sac_scale")) or "ohne Angabe"
        share[g] = share.get(g, 0.0) + line_length_m(w.coords)
    total = sum(share.values()) or 1.0
    share = {k: round(v / total, 3) for k, v in sorted(share.items())}
    return max_grade(k for k in share if k.startswith("T")), share


def _write_track(o: Outcome, extract_ts: str) -> None:
    geom = (
        {"type": "LineString", "coordinates": o.segments[0]}
        if len(o.segments) == 1
        else {"type": "MultiLineString", "coordinates": o.segments}
    )
    props = {
        "id": o.seed.id,
        "method": o.status,
        "osm_relation": o.relation,
        "osm_way_ids": list(dict.fromkeys(o.way_ids)),
        "osm_extract": {"url": osm_extract.PBF_FILE.name, "timestamp": extract_ts},
        "sac_osm_max": o.sac_osm,
        "sac_osm_share": o.sac_share,
        "length_m": round(o.length_m, 1),
        "places": {
            k: (None if p is None else {"query": p.query, "label": p.label, "lat": p.lat,
                                        "lon": p.lon, "retrieved": p.retrieved})
            for k, p in o.places.items()
        },
        "note": o.note,
    }
    feature = {"type": "Feature", "properties": props, "geometry": geom}
    TRACKS.mkdir(parents=True, exist_ok=True)
    (TRACKS / f"{o.seed.id}.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": [feature]}, ensure_ascii=False),
        encoding="utf-8",
    )


def _rel_meta(rel: dict | None, tags: dict[str, str] | None) -> dict:
    tags = tags or {}
    net = tags.get("network")
    return {
        "network": net if net in catalog.NETWORKS else None,
        "ref": tags.get("ref"),
        "wikidata": tags.get("wikidata") if re.fullmatch(r"Q\d+", tags.get("wikidata", "")) else None,
        "official": routes_mod.official_figures(tags) if rel else None,
    }


def run_catalog(checksum: str, extract_ts: str, skip_ids: set[int], grid: PoiGrid,
                limit: int | None = None, scen: scenery.SceneryIndex | None = None) -> tuple[list[dict], dict[str, dict], dict[str, int]]:
    print("[6/6] Katalog: SchweizMobil- und OSM-Wanderrouten")
    rels, ways = catalog.load(checksum)
    items, stats = catalog.select(rels, ways, skip_ids)
    if limit:
        items = items[:limit]
    print(f"  {len(items)} Routen ausgewählt: {stats}")
    routes, feats = [], {}
    t0 = time.time()
    seen_ids: set[str] = set()
    for i, it in enumerate(items, 1):
        rid = it.id
        if rid in seen_ids:
            rid = f"{rid}-{i}"
        seen_ids.add(rid)
        tags = it.rel.tags
        coords = it.coords
        sac, share = _sac_stats(it.asm.way_ids, ways)
        rel = {
            "id": it.rel.id, "version": it.rel.version, "timestamp": it.rel.timestamp,
            "name": tags.get("name"), "network": tags.get("network"), "ref": tags.get("ref"),
            "operator": tags.get("operator"), "website": tags.get("website") or tags.get("url"),
            "url": f"https://www.openstreetmap.org/relation/{it.rel.id}",
        }
        feature = {
            "type": "Feature",
            "geometry": ({"type": "LineString", "coordinates": it.asm.segments[0]}
                         if len(it.asm.segments) == 1
                         else {"type": "MultiLineString", "coordinates": it.asm.segments}),
            "properties": {
                "id": rid, "method": "relation", "osm_relation": rel,
                "osm_way_ids": list(dict.fromkeys(it.asm.way_ids)),
                "osm_extract": {"url": PBF_FILE.name, "timestamp": extract_ts},
                "sac_osm_max": sac, "sac_osm_share": share, "length_m": round(it.length_m, 1),
                "places": {}, "note": f"Katalog ({it.tier})",
            },
        }
        start = coords[0]
        # region from the canton most of the route lies in (start may be just across the border)
        step = max(1, len(coords) // 15)
        hits = [(c, p) for p in coords[::step] if (c := canton_at(p))]
        # most frequent canton; ties → the one reached first along the track (deterministic: a max
        # over a set depended on PYTHONHASHSEED and flipped regions between runs)
        seq = [c for c, _ in hits]
        major = max(dict.fromkeys(seq), key=lambda c: (seq.count(c), -seq.index(c))) if hits else None
        anchor = next((p for c, p in hits if c == major), start)
        seed = Seed(id=rid, name=catalog.display_name(tags), region=region_for(major, anchor),
                    start="", end="", osm_name="", type_hint="one-way", sac_hint="T1")
        meta = {"tier": it.tier, **_rel_meta(rel, tags),
                "start_name": tags.get("from") or None, "end_name": tags.get("to") or None}
        try:
            r = routes_mod.build_route(seed, feature, grid.near(coords), extract_ts, meta, scen)
        except OfflineCacheMiss:
            stats["offline_uebersprungen"] = stats.get("offline_uebersprungen", 0) + 1
            continue
        except Exception as exc:  # noqa: BLE001 – one bad relation must not stop the catalogue
            stats["fehler"] = stats.get("fehler", 0) + 1
            print(f"  ! {rid}: {exc}")
            continue
        for end, pt in (("start", "pt_start"), ("end", "pt_end")):
            if not meta.get(f"{end}_name"):
                r[end]["name"] = r[pt] or ("Start" if end == "start" else "Ziel")
        routes.append(r)
        feats[rid] = feature
        if i % 50 == 0 or i == len(items):
            el = time.time() - t0
            print(f"  {i}/{len(items)} Routen, {el / 60:.1f} min, Rest ≈ "
                  f"{el / i * (len(items) - i) / 60:.0f} min", flush=True)
    return routes, feats, stats


def run(only: set[str] | None = None, with_catalog: bool = True,
        catalog_limit: int | None = None) -> list[Outcome]:
    t0 = time.time()
    if not PBF_FILE.exists():
        sys.exit(f"OSM-Auszug fehlt: {PBF_FILE}. Erst `python -m pipeline.fetch_osm` ausführen.")
    checksum = osm_extract.pbf_checksum()
    extract_ts = osm_extract.pbf_timestamp()
    seeds = [s for s in load_seeds() if not only or s.id in only]

    print(f"[1/4] Geocoding {len(seeds)} Routen (swisstopo SearchServer)")
    places = {s.id: _geocode_seed(s) for s in seeds}

    print("[2/4] OSM-Relationen (Pass 1)")
    rels = osm_extract.cached_relations(checksum)
    hiking_way_ids = {
        ref for r in rels.values() for typ, ref, _ in r.members if typ == "w"
    }
    cand_rels = {
        s.id: (
            [rels[s.osm_relation]]
            if s.osm_relation in rels
            else name_candidates(s, rels)[:MAX_CANDIDATES]
        )
        for s in seeds
    }

    print("[3/4] Wege mit Geometrie (Pass 2)")
    need_ids: set[int] = set()
    for lst in cand_rels.values():
        for r in lst:
            need_ids.update(member_way_ids(r, rels))
    boxes = []
    for s in seeds:
        pts = [_pt(p) for p in places[s.id].values() if p is not None]
        if pts:
            boxes.append(_box(pts))
    ways = osm_extract.cached_ways(checksum, need_ids, boxes)

    print("[4/4] Abgleich und Tracks")
    net = trail_network.load_network()
    graph = WayGraph(ways, hiking_way_ids, trail_network.cached_edge_flags(ways, net, checksum))
    route_cache = trail_network.ResultCache(trail_network.TLM_DIR / "routing_results.json.gz")
    ways_key = hashlib.sha256(",".join(map(str, sorted(ways))).encode()).hexdigest()[:16]
    route_keys: set[str] = set()
    outcomes: list[Outcome] = []
    for s in seeds:
        pl = places[s.id]
        o = Outcome(seed=s, places=pl, status="open")
        outcomes.append(o)
        if pl["start"] is None or pl["end"] is None:
            o.note = "Start oder Ziel bei swisstopo nicht gefunden"
            continue
        start, end = _pt(pl["start"]), _pt(pl["end"])
        vias = tuple(_pt(p) for k, p in pl.items() if k.startswith("via") and p is not None)
        pinned = s.osm_relation is not None
        o.candidates = [
            evaluate(s, r, rels, ways, start, end, graph, vias, pinned) for r in cand_rels[s.id]
        ]
        win, note = choose(o.candidates)
        if win is not None:
            o.status = "relation" if win.verdict == "full" else "clipped"
            o.segments = win.segments
            if win.bridged_m:
                note = (note + "; " if note else "") + (
                    f"Lücken der Relation über das Wegnetz geschlossen ({win.bridged_m:.0f} m)"
                )
            o.way_ids = win.asm.way_ids
            o.relation = {
                "id": win.rel.id,
                "version": win.rel.version,
                "timestamp": win.rel.timestamp,
                "name": win.rel.tags.get("name"),
                "network": win.rel.tags.get("network"),
                "ref": win.rel.tags.get("ref"),
                "operator": win.rel.tags.get("operator"),
                "website": win.rel.tags.get("website"),
                "url": f"https://www.openstreetmap.org/relation/{win.rel.id}",
            }
            if pinned:
                note = (note + "; " if note else "") + "Relation redaktionell festgelegt (Seed)"
            o.note = note
        else:
            waypoints = [start] + [
                _pt(p) for k, p in pl.items() if k.startswith("via") and p is not None
            ] + [end]
            if s.type_hint == "loop" and dist_m(start, end) < 50 and len(waypoints) < 3:
                o.note = f"{note}; Rundweg ohne Zwischenpunkte nicht routbar"
                continue
            res, rnote = _cached_route(graph, waypoints, route_cache,
                                       (checksum, ways_key, net.version), route_keys)
            if isinstance(res, str):
                o.note = f"{note}; Routing: {res}"
                continue
            o.status = "routed"
            o.segments = [res.coords]
            o.way_ids = res.way_ids
            o.note = (f"{note}; Weg im OSM-Wegnetz über {len(waypoints)} Punkte, Vorrang für das "
                      "offizielle Wanderwegnetz (swissTLM3D)" + (f"; {rnote}" if rnote else ""))
        o.sac_osm, o.sac_share = _sac_stats(o.way_ids, ways)
        _write_track(o, extract_ts)
    if not only:
        route_cache.save(route_keys)
    else:
        route_cache.save()
    print(f"  Routing (Vorrang offizielles Wanderwegnetz): {route_cache.hits} aus Cache, "
          f"{route_cache.misses} neu berechnet")

    print("[5/5] Höhenprofile, Gehzeit, POIs → data/routes.json")
    routes, feats = [], {}
    # open routes: no track written in this run – never reuse a stale (display) file
    track_feats = {o.seed.id: routes_mod.load_track(o.seed.id) if o.status != "open" else None
                   for o in outcomes}
    if only:
        write_report(outcomes, extract_ts, checksum)
        print("--only: routes.json bleibt unverändert (nur Tracks und Report)")
        return outcomes
    pois_all = cached_pois(checksum, CH_BOX)
    grid = PoiGrid(pois_all)
    scen_data = scenery.cached_scenery(checksum)
    scen = scenery.SceneryIndex(scen_data["areas"])
    aerial = {w["id"]: AerialWay(w["id"], w["kind"], w["name"], [tuple(c) for c in w["coords"]])
              for w in scen_data["lifts"]}
    for o in outcomes:
        f = track_feats[o.seed.id]
        coords_o = [tuple(c) for c in (f["geometry"]["coordinates"] if f and f["geometry"]["type"] ==
                    "LineString" else [p for seg in (f["geometry"]["coordinates"] if f else [])
                                       for p in seg])]
        meta = {"tier": "empfohlen", "why": o.seed.why, "why_url": o.seed.source_url,
                **_rel_meta(o.relation, (rels.get(o.relation["id"]).tags
                                         if o.relation and o.relation["id"] in rels else None))}
        r = routes_mod.build_route(o.seed, f, grid.near(coords_o) if coords_o else [], extract_ts,
                                   meta, scen)
        o.route = r
        routes.append(r)
        if f is not None:
            feats[o.seed.id] = f
    cat_stats: dict[str, int] = {}
    if with_catalog:
        skip = {o.relation["id"] for o in outcomes if o.relation}
        c_routes, c_feats, cat_stats = run_catalog(checksum, extract_ts, skip, grid, catalog_limit,
                                                   scen)
        routes += c_routes
        feats.update(c_feats)
    routes, sel = catalog.select_top(routes)
    keep = {r["id"] for r in routes}
    feats = {k: v for k, v in feats.items() if k in keep}
    cat_stats.update({f"top_{k}": v for k, v in sel.items()})
    print(f"  Auswahl: {sel}")
    print("  Abgleich mit dem offiziellen Wanderwegnetz (swissTLM3D)")
    tn_found = trail_network.annotate(routes, feats, net)
    disp_stats = routes_mod.write_outputs(routes, feats, aerial)
    print(f"  Anzeige-Geometrie: {disp_stats}")
    cat_stats.update({f"anzeige_{k}": v for k, v in disp_stats.items()})
    print("  Einrasten auf das Wanderwegnetz (swissTLM3D-Graph, DECISIONS Nr. 72)")
    snap_stats = snap.run()
    for k in ("snapped", "full", "matched_share_km", "share_median"):
        if k in snap_stats:
            cat_stats[f"eingerastet_{k}"] = snap_stats[k]
    # on the stored walked line, so the standalone run (python -m pipeline.ridge) hits the same cache
    print("  Gratanteil aus dem Höhenmodell (DECISIONS Nr. 99)")
    ridge_stats = ridge.update_routes(routes)
    cat_stats["gratwanderungen"] = ridge_stats["ridge_routes"]
    for tag in scenery.TAGS:
        cat_stats[f"landschaft_{tag}"] = sum(1 for r in routes if tag in (r.get("scenery") or []))
    write_places(pois_all)
    write_report(outcomes, extract_ts, checksum, cat_stats, routes,
                 trail_network.report_lines(routes, tn_found, net))
    print(f"fertig in {time.time() - t0:.0f}s → {REPORT.relative_to(REPORT.parent.parent)}")
    return outcomes


def _cached_route(graph: WayGraph, waypoints: list[Coord], cache: trail_network.ResultCache,
                  inputs: tuple, used: set[str]) -> tuple[RouteResult | str, str]:
    """graph.route with a per-route result cache (key: waypoints, OSM extract and way set,
    swissTLM3D version, routing algorithm)."""
    key = cache.key("route", [[round(x, 7), round(y, 7)] for x, y in waypoints], *inputs,
                    ROUTING_ALGO)
    used.add(key)
    hit = cache.get(key)
    if hit is not None:
        if "error" in hit:
            return hit["error"], hit.get("note", "")
        return (RouteResult([tuple(c) for c in hit["coords"]], hit["way_ids"], hit["snap_m"]),
                hit.get("note", ""))
    res, note = choose_route(graph, waypoints)
    cache.put(key, {"error": res, "note": note} if isinstance(res, str) else
              {"coords": res.coords, "way_ids": res.way_ids, "snap_m": res.snap_m, "note": note})
    return res, note


def write_places(pois_all: list) -> None:
    """data/places.json: start places for the "Start ab" filter – railway stations in Switzerland
    (OSM railway=station/halt with a name), plus the canton of each."""
    seen: dict[str, dict] = {}
    for p in pois_all:
        if p.kind != "station" or not p.tags.get("name"):
            continue
        if p.tags.get("aerialway") or not p.tags.get("railway"):
            continue
        name = p.tags["name"]
        if name in seen or not canton_at((p.lon, p.lat)):
            continue
        seen[name] = {"name": name, "kind": "station", "lat": round(p.lat, 5), "lon": round(p.lon, 5)}
    out = sorted(seen.values(), key=lambda x: x["name"])
    (TRACKS.parent / "places.json").write_text(
        json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  places.json: {len(out)} Bahnhöfe/Haltestellen")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", nargs="*", help="nur diese Routen-IDs")
    ap.add_argument("--no-catalog", action="store_true", help="nur kuratierte Routen")
    ap.add_argument("--catalog-limit", type=int, help="höchstens N Katalogrouten (Test)")
    args = ap.parse_args()
    run(set(args.only) if args.only else None, not args.no_catalog, args.catalog_limit)


if __name__ == "__main__":
    main()
