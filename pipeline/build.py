"""Pipeline entry point: ``python -m pipeline.build``.

Phase 2: seeds → geocoding → OSM relation match (or routing fallback) → tracks.
Phase 3: swisstopo elevation profile, walking time, POIs → data/routes.json; report.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import dataclass, field

from . import osm_extract
from . import routes as routes_mod
from .assemble import member_way_ids
from .config import PBF_FILE, REPORT, TRACKS
from .geo import Coord, bbox, dist_m, line_length_m
from .geocode import Place, resolve_together
from .match import MAX_CANDIDATES, Candidate, choose, evaluate, name_candidates
from .pois import cached_pois
from .report import write_report
from .route_graph import WayGraph
from .sac import max_grade, sac_of
from .seed import Seed, load_seeds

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


def run(only: set[str] | None = None) -> list[Outcome]:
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
    graph = WayGraph(ways, hiking_way_ids)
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
            res = graph.route(waypoints)
            if isinstance(res, str):
                o.note = f"{note}; Routing: {res}"
                continue
            o.status = "routed"
            o.segments = [res.coords]
            o.way_ids = res.way_ids
            o.note = f"{note}; kürzester Weg im OSM-Wegnetz über {len(waypoints)} Punkte"
        o.sac_osm, o.sac_share = _sac_stats(o.way_ids, ways)
        _write_track(o, extract_ts)

    print("[5/5] Höhenprofile, Gehzeit, POIs → data/routes.json")
    routes, feats = [], {}
    track_feats = {o.seed.id: routes_mod.load_track(o.seed.id) for o in outcomes}
    all_coords = [
        c for f in track_feats.values() if f
        for c in (f["geometry"]["coordinates"] if f["geometry"]["type"] == "LineString"
                  else [p for seg in f["geometry"]["coordinates"] for p in seg])
    ]
    if only:
        write_report(outcomes, extract_ts, checksum)
        print("--only: routes.json bleibt unverändert (nur Tracks und Report)")
        return outcomes
    pois_all = cached_pois(checksum, _box(all_coords)) if all_coords else []
    for o in outcomes:
        f = track_feats[o.seed.id]
        r = routes_mod.build_route(o.seed, f, pois_all, extract_ts)
        o.route = r
        routes.append(r)
        if f is not None:
            feats[o.seed.id] = f
    routes_mod.write_outputs(routes, feats)
    write_report(outcomes, extract_ts, checksum)
    print(f"fertig in {time.time() - t0:.0f}s → {REPORT.relative_to(REPORT.parent.parent)}")
    return outcomes


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", nargs="*", help="nur diese Routen-IDs")
    args = ap.parse_args()
    run(set(args.only) if args.only else None)


if __name__ == "__main__":
    main()
