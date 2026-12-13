"""Phase 3: tracks + swisstopo profile + POIs + walking time → data/routes.json (+ detail files).

Outputs
  data/routes.json                 metadata for all routes (validated against data/routes.schema.json)
  data/tracks/<id>.geojson         full track; properties gain ``profile`` and ``pois``
  data/tracks-overview.geojson     simplified tracks of all routes for the overview map
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

from . import display, duration, links
from . import scenery as scenery_mod
from . import season as season_mod
from .config import DATA, TRACKS
from .elevation import FIGURE_STEP_M, Profile, fetch_profile, subsample
from .geo import Coord, dist_m, line_length_m
from .pois import pois_for_track
from .seed import Seed

SCHEMA = DATA / "routes.schema.json"
OVERVIEW = DATA / "tracks-overview.geojson"
PROFILE_URL_DOC = "https://api3.geo.admin.ch/services/sdiservices.html#profile"
OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright"
SEARCH_DOC = "https://api3.geo.admin.ch/services/sdiservices.html#search"
LOOP_CLOSE_M = 200.0
SAC_TEXT = {
    "T1": "Wandern (gelb markiert)",
    "T2": "Bergwandern (weiss-rot-weiss)",
    "T3": "anspruchsvolles Bergwandern (weiss-rot-weiss)",
    "T4": "Alpinwandern (weiss-blau-weiss)",
    "T5": "anspruchsvolles Alpinwandern (weiss-blau-weiss)",
    "T6": "schwieriges Alpinwandern (weiss-blau-weiss)",
}


def _canton(label: str | None) -> list[str]:
    if not label:
        return []
    m = re.search(r"\(([A-Z]{2}(?:,[A-Z]{2})*)\)", label)
    return m.group(1).split(",") if m else []


def _place_name(label: str | None, fallback: str) -> str:
    """'Gipfel Klingenstock (SZ) - Morschach' → 'Klingenstock'."""
    if not label:
        return fallback.split(":")[-1].strip()
    obj = label.split(" (")[0]
    _, _, name = fallback.partition(":") if ":" in fallback else ("", "", fallback)
    name = name.strip()
    # keep the swisstopo spelling of the searched name where possible
    i = obj.lower().find(name.lower())
    return obj[i:] if i >= 0 else obj


def simplify(coords: list[Coord], tol_m: float) -> list[Coord]:
    """Douglas–Peucker in a local equirectangular projection."""
    if len(coords) < 3:
        return coords
    lat0 = coords[0][1]
    kx = 111_320 * math.cos(math.radians(lat0))
    ky = 110_540
    pts = [(c[0] * kx, c[1] * ky) for c in coords]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        norm = (dx * dx + dy * dy) ** 0.5
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            # closed loops: start == end, so measure the distance to that point instead of a line
            if norm < 1e-6:
                d = math.hypot(px - ax, py - ay)
            else:
                d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, i
        if best > tol_m and idx > 0:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [c for c, k in zip(coords, keep, strict=True) if k]


def _profile_payload(p: Profile) -> dict:
    """The profile as stored with the track: the samples every ``FIGURE_STEP_M`` m that the
    figures are computed from (Nr. 109), so chart, GPX heights and figures agree."""
    idx = [0]
    for i in range(1, len(p.dist_m) - 1):
        if p.dist_m[i] - p.dist_m[idx[-1]] >= FIGURE_STEP_M - 1e-6:
            idx.append(i)
    if len(p.dist_m) > 1:
        idx.append(len(p.dist_m) - 1)
    zs = p.heights  # unsmoothed (Nr. 109): chart, GPX heights and figures from the same heights
    return {
        "source": "swisstopo profile.json (COMB: swissALTI3D/DHM25), Brücken/Tunnel überbrückt",
        "retrieved": p.retrieved,
        "sample_step_m": p.step_m,
        "d": [round(p.dist_m[i]) for i in idx],
        "z": [round(zs[i], 1) for i in idx],
        "lon": [round(p.lonlat[i][0], 5) for i in idx],
        "lat": [round(p.lonlat[i][1], 5) for i in idx],
    }


ASCENT_NOTE = (f"swisstopo-Höhenprofil (swissALTI3D), Höhen alle {FIGURE_STEP_M:.0f} m, jede "
               "Höhenänderung gezählt; Brücken und Tunnel (OpenStreetMap) überbrückt")


def route_figures(profile: Profile, length_m: float, rtype: str) -> dict:
    """Distance, walking time, ascent/descent, high/low point of a route from its profile
    (DECISIONS Nr. 21–23, 109). Out-and-back: the way back is the profile reversed."""
    z = profile.heights
    up, down = profile.ascent_descent
    t = duration.hiking_time_h(profile.dist_m, z)
    if rtype == "out-and-back":
        L = profile.dist_m[-1]
        t += duration.hiking_time_h([L - d for d in reversed(profile.dist_m)], z[::-1])
        dist, up, down = 2 * length_m, up + down, up + down
    else:
        dist = length_m
    zz = subsample(profile.dist_m, z)[1]  # the stored 20-m samples: chart and figures agree
    return {"distance_m": dist, "hours": t, "ascent_m": up, "descent_m": down, "zs": zz,
            "high_m": max(zz), "low_m": min(zz)}


OFFICIAL_CHECK = "Abweichung zur Betreiberangabe"
DIST_TOL, CLIMB_TOL = 0.15, 0.30


def official_checks(r: dict) -> list[str]:
    """Hints where the computed figures and the operator figures (OSM relation) disagree clearly
    (DECISIONS Nr. 109). Nothing is corrected: the figures belong to the track shown; which of the
    two is right is open (``ungeprüft``)."""
    o = r.get("official") or {}
    out = []
    km, okm = r.get("distance_km"), o.get("distance_km")
    if km and okm and abs(km / okm - 1) > DIST_TOL:
        out.append(f"{OFFICIAL_CHECK}: Distanz {km:.1f} km statt {okm:.1f} km ({km / okm - 1:+.0%}) – "
                   "Verlauf evtl. unvollständig (z. B. Teil im Ausland) oder anders geführt; "
                   "alle Werte gelten für den gezeigten Verlauf")
        return out
    up, dn = r.get("ascent_m"), r.get("descent_m")
    oup, odn = o.get("ascent_m"), o.get("descent_m")
    if up is not None and dn is not None and oup and odn:
        rel = (up + dn) / (oup + odn) - 1
        if abs(rel) > CLIMB_TOL:
            out.append(f"{OFFICIAL_CHECK}: Auf-/Abstieg {up:,.0f}/{dn:,.0f} m statt "
                       f"{oup:,.0f}/{odn:,.0f} m ({rel:+.0%}) – ungeprüft, welcher Wert stimmt"
                       .replace(",", "'"))
    return out


SUMMARY_DEFAULTS = {
    "tier": "empfohlen", "network": None, "ref": None, "wikidata": None, "why": None,
    "why_url": None, "official": None, "pt_start": None, "pt_end": None, "status_note": None,
}
DETAIL_KEYS = ("sources", "links", "checks", "highlights", "notes", "sac_share")


def official_figures(tags: dict[str, str]) -> dict | None:
    """Figures published with the OSM relation (operator data, e.g. SchweizMobil): kept separately
    from the computed ones, for comparison only."""
    def num(v: str | None) -> float | None:
        if not v:
            return None
        m = re.match(r"^\s*([0-9]+(?:[.,][0-9]+)?)", v)
        return float(m.group(1).replace(",", ".")) if m else None

    def hours(v: str | None) -> float | None:
        if not v:
            return None
        m = re.match(r"^\s*(\d+):(\d{2})", v)
        if m:
            return int(m.group(1)) + int(m.group(2)) / 60
        return num(v)

    out = {
        "distance_km": num(tags.get("distance")),
        "ascent_m": num(tags.get("ascent")),
        "descent_m": num(tags.get("descent")),
        "duration_h": hours(tags.get("duration") or tags.get("duration:forward")),
    }
    out = {k: (round(v, 2) if v is not None else None) for k, v in out.items()}
    return out if any(v is not None for v in out.values()) else None


def _nearest_pt(pois: list[dict], km: float, also_km: float | None = None) -> str | None:
    """Named stop/station nearest to the position ``km`` (loops: also ``also_km``, the other end)."""
    best = None
    for p in pois:
        if p["kind"] in ("station", "stop") and p["name"]:
            off = abs(p["km"] - km)
            if also_km is not None:
                off = min(off, abs(p["km"] - also_km))
            score = off * 1000 + p["dist_to_track_m"]
            if score <= 600 and (best is None or score < best[0]):
                best = (score, p["name"])
    return best[1] if best else None


def build_route(
    seed: Seed, feature: dict | None, pois_all: list, extract_ts: str, meta: dict | None = None,
    scenery_idx: scenery_mod.SceneryIndex | None = None,
) -> dict:
    """One routes.json entry (summary) – the detail fields go to the track file (props.detail).
    feature None → open route (unverified, no figures). scenery_idx None → lakes/glaciers are not
    checked (tests); the POI-based scenery tags are still set."""
    meta = {**SUMMARY_DEFAULTS, **(meta or {})}
    if feature is None:
        return {
            "id": seed.id, "name": seed.name, "region": seed.region, "canton": [],
            "start": None, "end": None, "type": seed.type_hint, "sac": None,
            "distance_km": None, "ascent_m": None, "descent_m": None, "duration_h": None,
            "season": None, "family_friendly": None,
            "track": None, "verification": "unverified",
            "track_method": "none", "osm_relation": None, "high_point_m": None,
            "low_point_m": None, "poi_counts": {}, "scenery": None,
            **meta,
            "status_note": "Kein Routenverlauf gefunden – siehe pipeline/report.md.",
        }
    props = feature["properties"]
    geom = feature["geometry"]
    segments = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
    coords: list[Coord] = [tuple(c) for seg in segments for c in seg]

    profile = fetch_profile(coords, bulk=meta.get("tier") != "empfohlen")
    length_m = sum(line_length_m([tuple(c) for c in seg]) for seg in segments)

    closed = dist_m(coords[0], coords[-1]) <= LOOP_CLOSE_M
    rtype = "loop" if closed else seed.type_hint if seed.type_hint != "loop" else "one-way"
    fig = route_figures(profile, length_m, rtype)
    dist_total, hours = fig["distance_m"], fig["hours"]
    up_total, down_total, zs = fig["ascent_m"], fig["descent_m"], fig["zs"]

    places = props.get("places") or {}
    ps, pe = places.get("start") or {}, places.get("end") or {}
    cantons = sorted({c for p in places.values() if p for c in _canton(p.get("label"))})
    if not cantons:
        from .cantons import canton_at

        step = max(1, len(coords) // 20)
        cantons = sorted({c for p in coords[::step] + [coords[-1]] if (c := canton_at(p))})
    method = props["method"]
    rel = props.get("osm_relation")
    pois = pois_for_track(coords, pois_all)
    counts: dict[str, int] = {}
    for p in pois:
        counts[p["kind"]] = counts.get(p["kind"], 0) + 1

    sac = props.get("sac_osm_max")
    track_src = rel["url"] if rel else OSM_COPYRIGHT
    sources = [
        {"field": "track", "url": track_src, "retrieved": extract_ts[:10],
         "note": {
             "relation": f"OSM-Relation r{rel['id']} v{rel['version']}" if rel else "",
             "clipped": f"Teilstück der OSM-Relation r{rel['id']}" if rel else "",
             "routed": "Weg im OSM-Wegnetz zwischen den Ortspunkten, Vorrang für das offizielle "
                       "Wanderwegnetz swissTLM3D (Routing, Sichtprüfung offen)",
         }[method]},
        {"field": "distance_km", "url": track_src, "retrieved": extract_ts[:10],
         "note": "geodätisch aus dem Track berechnet (pyproj, WGS84)"
         + (", hin und zurück" if rtype == "out-and-back" else "")},
        {"field": "ascent_m", "url": PROFILE_URL_DOC, "retrieved": profile.retrieved,
         "note": ASCENT_NOTE},
        {"field": "descent_m", "url": PROFILE_URL_DOC, "retrieved": profile.retrieved,
         "note": "wie Aufstieg"},
        {"field": "duration_h", "url": duration.SOURCE_URL, "retrieved": duration.SOURCE_RETRIEVED,
         "note": duration.SOURCE_NOTE},
        {"field": "sac", "url": track_src, "retrieved": extract_ts[:10],
         "note": "höchster OSM-sac_scale der verwendeten Wege" if sac
         else "keine sac_scale-Angabe an den Wegen"},
        {"field": "start", "url": SEARCH_DOC, "retrieved": ps.get("retrieved", ""),
         "note": f"swisstopo-Ortssuche: {ps.get('label', '–')}"},
        {"field": "end", "url": SEARCH_DOC, "retrieved": pe.get("retrieved", ""),
         "note": f"swisstopo-Ortssuche: {pe.get('label', '–')}"},
        {"field": "type", "url": track_src if closed else "pipeline/seed_routes.yaml",
         "retrieved": extract_ts[:10],
         "note": "Rundweg: Track geschlossen" if closed else "Routenform laut Redaktion (Seed)"},
        {"field": "season", "url": "pipeline/season.py", "retrieved": profile.retrieved[:10],
         "note": season_mod.RULE_NOTE},
        {"field": "family_friendly", "url": "pipeline/season.py", "retrieved": profile.retrieved[:10],
         "note": season_mod.FAMILY_NOTE},
    ]
    checks = []
    if method == "routed":
        checks.append("Verlauf geroutet – mit der Wegweisung vor Ort abgleichen")
    if method == "clipped":
        checks.append("Teilstück einer längeren OSM-Route")
    if not sac:
        checks.append("SAC-Grad in OSM nicht erfasst")
    if sac and sac != seed.sac_hint:
        checks.append(f"SAC laut OSM {sac}, redaktionell erwartet {seed.sac_hint}")
    hi, lo = max(zs), min(zs)
    hl = [f"Höchster Punkt {hi:,.0f} m ü. M.".replace(",", "'")]
    names = [p["name"] for p in pois if p["kind"] == "hut" and p["name"]]
    if names:
        hl.append("Hütten: " + ", ".join(dict.fromkeys(names)))
    if counts.get("food"):
        hl.append(f"{counts['food']} Restaurant(s)/Café(s) am Weg")
    near = scenery_idx.near(coords) if scenery_idx is not None else None
    scenery = scenery_mod.scenery_tags(near, pois, hi)
    if lakes := scenery_mod.names(near, "lake"):
        hl.append("Seen: " + ", ".join(lakes))
    if glaciers := scenery_mod.names(near, "glacier"):
        hl.append("Gletscher in Sicht: " + ", ".join(glaciers))
    sources.append({"field": "scenery", "url": "pipeline/scenery.py", "retrieved": extract_ts[:10],
                    "note": scenery_mod.RULE_NOTE if near is not None
                    else "nur Wasserfall/Gipfel/Panorama geprüft (ohne Seen-/Gletscherdaten)"})
    notes = []
    stations = [p["name"] for p in pois if p["kind"] in ("station", "stop") and p["name"]]
    if stations:
        notes.append("ÖV in der Nähe von Start/Ziel: " + ", ".join(dict.fromkeys(stations[:6])))
    if sac in ("T4", "T5", "T6"):
        notes.append(f"{sac}: {SAC_TEXT[sac]} – Trittsicherheit und Schwindelfreiheit nötig")
    notes.append("Sperrungen und Wegzustand: offizielle Quellen prüfen (siehe Links)")

    route = {
        "id": seed.id,
        "name": seed.name,
        "region": seed.region,
        "canton": cantons,
        "start": {"name": meta.pop("start_name", None) or _place_name(ps.get("label"), seed.start),
                  "lat": round(coords[0][1], 6), "lon": round(coords[0][0], 6)},
        "end": {"name": meta.pop("end_name", None) or _place_name(pe.get("label"), seed.end),
                "lat": round(coords[-1][1], 6), "lon": round(coords[-1][0], 6)},
        "type": rtype,
        "sac": sac,
        "distance_km": round(dist_total / 1000, 1),
        "ascent_m": round(up_total),
        "descent_m": round(down_total),
        "duration_h": round(hours, 2),
        "season": season_mod.estimate_season(hi),
        "family_friendly": season_mod.estimate_family(sac, hours, up_total, down_total),
        "highlights": " · ".join(hl),
        "notes": " · ".join(notes),
        "track": f"data/tracks/{seed.id}.geojson",
        "sources": sources,
        "verification": "computed",
        "track_method": method,
        "osm_relation": ({"id": rel["id"], "name": rel["name"], "url": rel["url"],
                          "network": rel.get("network"), "website": rel.get("website")}
                         if rel else None),
        "high_point_m": round(hi),
        "low_point_m": round(lo),
        "sac_share": props.get("sac_osm_share", {}),
        "poi_counts": counts,
        "scenery": scenery,
        "links": links.route_links(seed, coords, rel),
        "checks": checks,
        **{k: v for k, v in meta.items() if k not in ("start_name", "end_name")},
    }
    route["checks"] += official_checks(route)
    # loops end where they start: a stop near the last km is also a stop at the start
    loop_km = length_m / 1000 if route.get("type") != "one-way" else None
    route["pt_start"] = _nearest_pt(pois, 0.0, loop_km)
    route["pt_end"] = _nearest_pt(pois, length_m / 1000, 0.0 if loop_km is not None else None)
    if route.get("why_url"):
        route["sources"].append({"field": "why", "url": route["why_url"], "retrieved": "2026-12-12",
                                 "note": route.get("why") or "redaktionelle Empfehlung"})
    if route.get("official"):
        rel_url = rel["url"] if rel else OSM_COPYRIGHT
        route["sources"].append({"field": "official", "url": rel_url, "retrieved": extract_ts[:10],
                                 "note": "Angaben an der OSM-Relation (Betreiber), nur zum Vergleich"})
    props["detail"] = {k: route.pop(k) for k in DETAIL_KEYS}
    props["profile"] = _profile_payload(profile)
    props["pois"] = pois
    return route


TRACK_TOL_M = 3.0  # stored track: Douglas–Peucker 3 m, 5 decimals (~1 m); figures use full res
POI_TAGS = ("ele", "website", "contact:website", "opening_hours", "wikipedia", "fee", "capacity",
            "park_ride", "phone", "contact:phone", "opening_hours:kitchen", "seasonal",
            "check_date:opening_hours")


def _round_geom(g: dict, nd: int = 5) -> dict:
    def seg(cs):
        return [[round(x, nd), round(y, nd)] for x, y in
                simplify([tuple(c[:2]) for c in cs], TRACK_TOL_M)]

    if g["type"] == "LineString":
        return {"type": "LineString", "coordinates": seg(g["coordinates"])}
    return {"type": "MultiLineString", "coordinates": [seg(s) for s in g["coordinates"]]}


def _compact_props(props: dict) -> dict:
    out = {k: v for k, v in props.items() if k != "osm_way_ids"}
    out["pois"] = [{**p, "tags": {k: v for k, v in p["tags"].items() if k in POI_TAGS}}
                   for p in props.get("pois", [])]
    return out


OVERVIEW_TOL_M = 25.0


def _geom(segs: list) -> dict:
    return ({"type": "LineString", "coordinates": segs[0]} if len(segs) == 1
            else {"type": "MultiLineString", "coordinates": segs})


def display_props(segs: list[list[Coord]], route_type: str | None, props: dict,
                  aerial: dict[int, display.AerialWay] | None) -> tuple[list, dict]:
    """Display geometry (each piece of way once, lifts cut out) and the track properties that
    describe it. Figures and profile stay those of the walked track."""
    ways = [aerial[w] for w in dict.fromkeys(props.get("osm_way_ids") or []) if aerial and w in aerial]
    disp = display.display_geometry(segs, route_type, ways)
    full = _round_geom(_geom(segs))
    shown = _round_geom(_geom(disp.segments)) if disp.changed else full
    def npts(g: dict) -> int:
        return (len(g["coordinates"]) if g["type"] == "LineString"
                else sum(len(s) for s in g["coordinates"]))
    info = {
        "deduplicated": disp.repeat_m > 0,
        "repeat_km": round(disp.repeat_m / 1000, 2),
        "points_walked": npts(full),
        "points_display": npts(shown),
        "start": [round(segs[0][0][0], 5), round(segs[0][0][1], 5)],
        "turnaround": ([round(disp.turnaround[0], 5), round(disp.turnaround[1], 5)]
                       if disp.turnaround else None),
        "note": disp.note,
    }
    return disp.segments if disp.changed else segs, {
        "display": info,
        "aerial_segments": disp.aerial,
        # the walked line (GPX, navigation) when it differs from the drawn geometry
        "walked_geometry": full if disp.changed else None,
    }


def write_outputs(routes: list[dict], features: dict[str, dict],
                  aerial: dict[int, display.AerialWay] | None = None) -> dict[str, int]:
    """routes.json (summaries, all tiers), one track file per route (display geometry + props incl.
    profile, pois, detail) and the simplified overview lines for the map. Returns display stats."""
    import jsonschema

    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    jsonschema.validate(routes, schema)
    (DATA / "routes.json").write_text(
        json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    TRACKS.mkdir(parents=True, exist_ok=True)
    wanted = {f"{rid}.geojson" for rid in features}
    for old in TRACKS.glob("*.geojson"):
        if old.name not in wanted:
            old.unlink()
    types = {r["id"]: r.get("type") for r in routes}
    stats = {"tracks": 0, "dedupliziert": 0, "mit_bahn": 0, "punkte_vorher": 0, "punkte_nachher": 0,
             "umkehrpunkt": 0}
    overview = []
    for rid, f in features.items():
        g = f["geometry"]
        segs = [[tuple(c[:2]) for c in s]
                for s in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"])]
        shown, extra = display_props(segs, types.get(rid), f["properties"], aerial)
        info = extra["display"]
        stats["tracks"] += 1
        stats["dedupliziert"] += info["deduplicated"]
        stats["mit_bahn"] += bool(extra["aerial_segments"])
        stats["umkehrpunkt"] += info["turnaround"] is not None
        stats["punkte_vorher"] += info["points_walked"]
        stats["punkte_nachher"] += info["points_display"]
        simp = [[[round(x, 5), round(y, 5)] for x, y, *_ in simplify(s, OVERVIEW_TOL_M)]
                for s in shown]
        # lifts stay part of the outline (thin overview line; dashed only in the detail view)
        simp += [a["coordinates"] for a in extra["aerial_segments"]]
        simp = [s for s in simp if len(s) >= 2]
        overview.append({"type": "Feature", "properties": {"id": rid}, "geometry": _geom(simp)})
        props = {**_compact_props(f["properties"]), **extra}
        out = {**f, "geometry": _round_geom(_geom(shown)), "properties": props}
        (TRACKS / f"{rid}.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": [out]}, ensure_ascii=False,
                       separators=(",", ":")),
            encoding="utf-8",
        )
    OVERVIEW.write_text(
        json.dumps({"type": "FeatureCollection", "features": overview}, separators=(",", ":")),
        encoding="utf-8",
    )
    return stats


def load_track(seed_id: str) -> dict | None:
    p: Path = TRACKS / f"{seed_id}.geojson"
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))["features"][0]
