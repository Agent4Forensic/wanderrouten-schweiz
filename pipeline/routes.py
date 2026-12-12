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

from . import duration, links
from . import season as season_mod
from .config import DATA, TRACKS
from .elevation import THRESHOLD_M, Profile, fetch_profile, smooth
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
        norm = (dx * dx + dy * dy) ** 0.5 or 1e-9
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / norm
            if d > best:
                best, idx = d, i
        if best > tol_m and idx > 0:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [c for c, k in zip(coords, keep, strict=True) if k]


def _profile_payload(p: Profile, max_points: int = 600) -> dict:
    step = max(1, len(p.ele_m) // max_points)
    idx = list(range(0, len(p.ele_m), step))
    if idx[-1] != len(p.ele_m) - 1:
        idx.append(len(p.ele_m) - 1)
    zs = smooth(p.ele_m)
    return {
        "source": "swisstopo profile.json (COMB: swissALTI3D/DHM25)",
        "retrieved": p.retrieved,
        "sample_step_m": p.step_m,
        "d": [round(p.dist_m[i], 1) for i in idx],
        "z": [round(zs[i], 1) for i in idx],
        "lon": [p.lonlat[i][0] for i in idx],
        "lat": [p.lonlat[i][1] for i in idx],
    }


def build_route(seed: Seed, feature: dict | None, pois_all: list, extract_ts: str) -> dict:
    """One routes.json entry. feature None → open route (unverified, no figures)."""
    if feature is None:
        return {
            "id": seed.id, "name": seed.name, "region": seed.region, "canton": [],
            "start": None, "end": None, "type": seed.type_hint, "sac": None,
            "distance_km": None, "ascent_m": None, "descent_m": None, "duration_h": None,
            "season": None, "family_friendly": None, "highlights": "",
            "notes": "Kein Routenverlauf gefunden – siehe pipeline/report.md.",
            "track": None, "sources": [], "verification": "unverified",
            "track_method": "none", "osm_relation": None, "high_point_m": None,
            "low_point_m": None, "sac_share": {}, "poi_counts": {}, "links": {},
            "checks": ["Kein Track: Route ungeprüft"],
        }
    props = feature["properties"]
    geom = feature["geometry"]
    segments = [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"]
    coords: list[Coord] = [tuple(c) for seg in segments for c in seg]

    profile = fetch_profile(coords)
    up, down = profile.ascent_descent
    zs = smooth(profile.ele_m)
    length_m = sum(line_length_m([tuple(c) for c in seg]) for seg in segments)

    closed = dist_m(coords[0], coords[-1]) <= LOOP_CLOSE_M
    rtype = "loop" if closed else seed.type_hint if seed.type_hint != "loop" else "one-way"
    t_fwd = duration.hiking_time_h(profile.dist_m, zs)
    if rtype == "out-and-back":
        dist_total = 2 * length_m
        t_back = duration.hiking_time_h(
            [profile.dist_m[-1] - d for d in reversed(profile.dist_m)], list(reversed(zs))
        )
        hours = t_fwd + t_back
        up_total = down_total = up + down
    else:
        dist_total, hours, up_total, down_total = length_m, t_fwd, up, down

    places = props.get("places") or {}
    ps, pe = places.get("start") or {}, places.get("end") or {}
    cantons = sorted({c for p in places.values() if p for c in _canton(p.get("label"))})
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
             "routed": "Kürzester Weg im OSM-Wegnetz (Routing, Sichtprüfung offen)",
         }[method]},
        {"field": "distance_km", "url": track_src, "retrieved": extract_ts[:10],
         "note": "geodätisch aus dem Track berechnet (pyproj, WGS84)"
         + (", hin und zurück" if rtype == "out-and-back" else "")},
        {"field": "ascent_m", "url": PROFILE_URL_DOC, "retrieved": profile.retrieved,
         "note": f"swisstopo-Höhenprofil alle {profile.step_m:.0f} m, geglättet (±20 m), "
                 f"Schwelle {THRESHOLD_M:.0f} m"},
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
        "start": {"name": _place_name(ps.get("label"), seed.start),
                  "lat": round(coords[0][1], 6), "lon": round(coords[0][0], 6)},
        "end": {"name": _place_name(pe.get("label"), seed.end),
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
        "links": links.route_links(seed, coords, rel),
        "checks": checks,
    }
    props["profile"] = _profile_payload(profile)
    props["pois"] = pois
    return route


def write_outputs(routes: list[dict], features: dict[str, dict]) -> None:
    import jsonschema

    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    jsonschema.validate(routes, schema)
    (DATA / "routes.json").write_text(
        json.dumps(routes, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    overview = []
    for rid, f in features.items():
        g = f["geometry"]
        segs = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        simp = [[list(c) for c in simplify([tuple(c) for c in s], 15.0)] for s in segs]
        overview.append({
            "type": "Feature",
            "properties": {"id": rid},
            "geometry": ({"type": "LineString", "coordinates": simp[0]} if len(simp) == 1
                         else {"type": "MultiLineString", "coordinates": simp}),
        })
        (TRACKS / f"{rid}.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": [f]}, ensure_ascii=False),
            encoding="utf-8",
        )
    OVERVIEW.write_text(
        json.dumps({"type": "FeatureCollection", "features": overview}, separators=(",", ":")),
        encoding="utf-8",
    )


def load_track(seed_id: str) -> dict | None:
    p: Path = TRACKS / f"{seed_id}.geojson"
    if not p.exists():
        return None
    return json.loads(p.read_text(encoding="utf-8"))["features"][0]
