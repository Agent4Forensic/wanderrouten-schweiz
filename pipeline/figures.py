"""Recompute the figures of all published routes from the cached swisstopo profiles (offline).

DECISIONS Nr. 109: new rule for ascent/descent (heights every 20 m, all counted), 20-m segments
for the walking time and bridges/tunnels bridged. A full ``python -m pipeline.build`` gives the
same numbers (same functions, same cached profiles) but also re-runs matching, routing, snapping
and the ridge analysis. This step changes only what depends on the height profile:
``ascent_m``, ``descent_m``, ``duration_h``, ``high_point_m``, ``low_point_m``, ``season``,
``family_friendly`` in ``data/routes.json`` and ``profile``, the high-point highlight and the
source notes in ``data/tracks/<id>.geojson``. Distance and geometry stay untouched. The selection
score (``catalog.score_route``) is not recomputed, so the selection does not change.

The profile of a route is found in the HTTP cache by its first and last sample (LV95, ≤ 2 m) and
must have as many samples as the stored profile implies; a route without a unique match keeps its
figures and is listed (``ungeprüft``). Run: ``python -m pipeline.figures`` (``--dry-run``: report
only).
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
from collections import defaultdict
from pathlib import Path

from . import duration, season
from .config import DATA, HTTP_CACHE, HTTP_CACHE_BULK, PROFILE_URL
from .elevation import _TO_WGS, COLUMN, Profile, structure_flags, to_lv95
from .routes import ASCENT_NOTE, OFFICIAL_CHECK, official_checks, route_figures

ROOT = DATA.parent
MATCH_M = 2.0


def _load(path: Path) -> dict | None:
    try:
        if path.suffix == ".gz":
            with gzip.open(path, "rt", encoding="utf-8") as f:
                return json.load(f)
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def profile_index() -> dict[tuple[int, int], list[tuple[Path, dict]]]:
    """Cached profile responses keyed by their first sample (50-m cells)."""
    idx: dict[tuple[int, int], list[tuple[Path, dict]]] = defaultdict(list)
    for d in (HTTP_CACHE, HTTP_CACHE_BULK):
        for path in sorted(d.glob("*.json*")):
            e = _load(path)
            if not e or e.get("url") != PROFILE_URL or not isinstance(e.get("body"), list):
                continue
            b = e["body"]
            if len(b) < 2:
                continue
            idx[(int(b[0]["easting"] // 50), int(b[0]["northing"] // 50))].append((path, e))
    return idx


def find_profile(idx, route: dict, step: float, length: float) -> tuple[dict | None, str]:
    sx, sy = to_lv95((route["start"]["lon"], route["start"]["lat"]))
    ex, ey = to_lv95((route["end"]["lon"], route["end"]["lat"]))
    hits = []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for _, e in idx.get((int(sx // 50) + i, int(sy // 50) + j), []):
                b = e["body"]
                if (math.hypot(b[0]["easting"] - sx, b[0]["northing"] - sy) <= MATCH_M
                        and math.hypot(b[-1]["easting"] - ex, b[-1]["northing"] - ey) <= MATCH_M):
                    hits.append(e)
    n_expected = math.ceil(length / step - 1e-9) + 1 if step else None
    exact = [e for e in hits if n_expected and abs(len(e["body"]) - n_expected) <= 1]
    pick = exact or hits
    # several cached versions with the same ends: they must agree, else unclear
    sizes = {len(e["body"]) for e in pick}
    if not pick:
        return None, "kein Profil im Cache"
    if len(sizes) > 1:  # keep the one that gives the published ascent (old or new rule)
        pick = [e for e in pick if _published(e, route, step, length)]
        sizes = {len(e["body"]) for e in pick}
    if not pick:
        return None, "mehrdeutig (mehrere Profile mit gleichen Endpunkten)"
    return pick[-1], ""


def _published(entry: dict, route: dict, step: float, length: float) -> bool:
    from .elevation import ascent_descent, smooth

    z = [float(p["alts"][COLUMN]) for p in entry["body"]]
    oab = route["type"] == "out-and-back"
    old = ascent_descent(smooth(z), 5.0)
    new = route_figures(profile_from_cache(entry, step, length), 1.0, route["type"])
    for up, dn in (old, (new["ascent_m"], new["descent_m"])):
        if oab and (up, dn) == old:
            up = dn = up + dn
        if round(up) == route["ascent_m"] and round(dn) == route["descent_m"]:
            return True
    return False


def profile_from_cache(entry: dict, step: float, length: float) -> Profile:
    body = entry["body"]
    dist = [min(i * step, length) for i in range(len(body) - 1)] + [length]
    ele = [float(p["alts"][COLUMN]) for p in body]
    lon, lat = _TO_WGS.transform([p["easting"] for p in body], [p["northing"] for p in body])
    lonlat = [(round(x, 6), round(y, 6)) for x, y in zip(lon, lat, strict=True)]
    return Profile(dist, ele, lonlat, entry["retrieved"], step,
                   on_structure=structure_flags([(p["easting"], p["northing"]) for p in body]))


def update(dry_run: bool = False) -> dict:
    from .routes import _profile_payload

    routes = json.loads((DATA / "routes.json").read_text(encoding="utf-8"))
    idx = profile_index()
    stats = {"routen": 0, "neu_berechnet": 0, "ungeprueft": [], "bruecken_tunnel_routen": 0}
    changes = []
    for r in routes:
        if not r.get("track"):
            continue
        stats["routen"] += 1
        tpath = ROOT / r["track"]
        fc = json.loads(tpath.read_text(encoding="utf-8"))
        props = fc["features"][0]["properties"]
        old = props["profile"]
        step, length = float(old["sample_step_m"]), float(old["d"][-1])
        entry, why = find_profile(idx, r, step, length)
        if entry is None:
            stats["ungeprueft"].append((r["id"], why))
            continue
        prof = profile_from_cache(entry, step, length)
        length_m = r["distance_km"] * 1000 / (2 if r["type"] == "out-and-back" else 1)
        fig = route_figures(prof, length_m, r["type"])
        stats["neu_berechnet"] += 1
        stats["bruecken_tunnel_routen"] += bool(prof.on_structure and any(prof.on_structure))
        new = {
            "ascent_m": round(fig["ascent_m"]), "descent_m": round(fig["descent_m"]),
            "duration_h": round(fig["hours"], 2), "high_point_m": round(fig["high_m"]),
            "low_point_m": round(fig["low_m"]),
        }
        changes.append((r["id"], {k: r[k] for k in new}, new))
        if dry_run:
            continue
        r.update(new)
        r["season"] = season.estimate_season(fig["high_m"])
        r["family_friendly"] = season.estimate_family(r.get("sac"), fig["hours"], fig["ascent_m"],
                                                      fig["descent_m"])
        props["profile"] = _profile_payload(prof)
        det = props.get("detail") or {}
        det["checks"] = [c for c in det.get("checks", []) if not c.startswith(OFFICIAL_CHECK)]
        det["checks"] += official_checks(r)
        stats["hinweis_betreiber"] = stats.get("hinweis_betreiber", 0) + bool(official_checks(r))
        for s in det.get("sources", []):
            if s["field"] == "ascent_m":
                s["note"] = ASCENT_NOTE
            elif s["field"] == "duration_h":
                s["note"] = duration.SOURCE_NOTE
        hl = det.get("highlights")
        if isinstance(hl, str) and hl.startswith("Höchster Punkt"):
            parts = hl.split(" · ")
            parts[0] = f"Höchster Punkt {fig['high_m']:,.0f} m ü. M.".replace(",", "'")
            det["highlights"] = " · ".join(parts)
        tpath.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if not dry_run:
        import jsonschema

        schema = json.loads((DATA / "routes.schema.json").read_text(encoding="utf-8"))
        jsonschema.validate(routes, schema)
        (DATA / "routes.json").write_text(
            json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    stats["changes"] = changes
    return stats


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    st = update(a.dry_run)
    ch = st.pop("changes")
    unk = st.pop("ungeprueft")
    print(json.dumps(st, ensure_ascii=False))
    for rid, why in unk:
        print(f"  ungeprüft: {rid}: {why}")
    d_up = sorted(n["ascent_m"] - o["ascent_m"] for _, o, n in ch)
    d_t = sorted(n["duration_h"] - o["duration_h"] for _, o, n in ch)
    if ch:
        print(f"  Δ Aufstieg Median {d_up[len(d_up) // 2]:+} m, Δ Gehzeit Median "
              f"{d_t[len(d_t) // 2] * 60:+.0f} min")


if __name__ == "__main__":
    main()
