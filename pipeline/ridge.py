"""Ridge share per route ("Gratanteil", DECISIONS Nr. 99): which stretches of a route run on a ridge.

Method (only measured heights, nothing estimated by hand):

* Input: the walked line of the route (track file, ``walked_geometry`` or ``geometry``, the same
  line the elevation profile was measured on). Positions are scaled to the profile length, so
  the km match the profile in the app.
* A cross-section every ``SAMPLE_M`` (30 m). Walking direction = chord between the neighbour
  samples (±30 m), so GPS jitter does not turn the cross-section.
* Cross-section: the height model is read at the sample and at ``OFFSETS_M`` (30 m, 60 m) left and right,
  perpendicular to the walking direction (swisstopo profile service, ``distinct_points``, heights
  exactly at the points; cached in ``pipeline/cache/http-bulk``).
* A sample is on a ridge when the terrain falls away on **both** sides: on each side at least
  ``DROP_NEAR_M`` lower at 30 m and at least ``DROP_FAR_M`` lower at 60 m. A slope traverse
  (one side up), a valley floor or a lake shore never qualify; a broad, flat back (Alp plateau)
  does not either, because it does not drop by ``DROP_FAR_M`` within 60 m.
* Smoothing along the route: gaps up to ``GAP_M`` between ridge samples are closed (a saddle,
  a short step off the crest), ridge pieces shorter than ``MIN_RUN_M`` are dropped (a hump, a
  single summit).
* A route counts as "Gratwanderung" with at least ``RIDGE_ROUTE_KM`` (1 km) **and** at least
  ``RIDGE_ROUTE_SHARE`` (10 %) on ridges, or – short routes – at least 0.5 km and 25 %. A long
  Höhenweg with one kilometre of crest among 20 km is not a ridge walk.

Thresholds were calibrated on known ridge walks and on lake/valley walks of the data set
(``python -m pipeline.ridge --calibrate``; values in DECISIONS.md 99).

Known limits: tunnels (the height model shows the mountain above, not the tunnel) and long
bridges are not recognised; the track lies within a few metres of the real path, so a path just
below a sharp crest may lose short pieces.

    python -m pipeline.ridge              # update data/routes.json from data/tracks (heights cached)
    python -m pipeline.ridge --calibrate  # table for the calibration routes
"""

from __future__ import annotations

import argparse
import itertools
import json
import math
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from .config import DATA, HTTP_CACHE_BULK, PROFILE_URL, ROOT

SAMPLE_M = 30.0  # a cross-section every 30 m along the walked line
DIR_HALF = 1  # walking direction from the neighbour samples (chord over ±30 m)
OFFSETS_M = (30.0, 60.0)
DROP_NEAR_M = 4.0
DROP_FAR_M = 12.0
GAP_M = 90.0
MIN_RUN_M = 150.0
# "Gratwanderung": ≥ 1 km and ≥ 10 % on ridges, or a short route mostly on a ridge (≥ 0.5 km, ≥ 25 %)
RIDGE_ROUTE_KM = 1.0
RIDGE_ROUTE_SHARE = 0.10
RIDGE_SHORT_KM = 0.5
RIDGE_SHORT_SHARE = 0.25
HEIGHT_BATCH = 4000  # points per profile request (service limit 5000)
PER_SAMPLE = 1 + 2 * len(OFFSETS_M)  # centre, then left/right per offset

Heights = Callable[[list[tuple[float, float]]], list[float | None]]


@dataclass
class RidgeResult:
    km: float
    share: float
    segments_km: list[tuple[float, float]]
    samples: int
    unknown: int  # samples without a height at one of the cross-section points

    @property
    def is_ridge_route(self) -> bool:
        return is_ridge_route(self.km, self.share)

    def as_json(self) -> dict[str, Any]:
        return {
            "km": round(self.km, 2),
            "share": round(self.share, 3),
            "segments_km": [[round(a, 2), round(b, 2)] for a, b in self.segments_km],
            "walk": self.is_ridge_route,
        }


def is_ridge_route(km: float, share: float) -> bool:
    return (km >= RIDGE_ROUTE_KM and share >= RIDGE_ROUTE_SHARE) or (
        km >= RIDGE_SHORT_KM and share >= RIDGE_SHORT_SHARE)


# ---------------------------------------------------------------------------------------------
# pure geometry and classification (tested with a synthetic height model)
# ---------------------------------------------------------------------------------------------


def resample(xy: Sequence[tuple[float, float]], step: float = SAMPLE_M) -> list[tuple[float, float]]:
    """Points every ``step`` metres along a planar line (last point included)."""
    if not xy:
        return []
    out = [xy[0]]
    carry = 0.0
    for (x0, y0), (x1, y1) in itertools.pairwise(xy):
        seg = math.hypot(x1 - x0, y1 - y0)
        if seg == 0:
            continue
        pos = step - carry
        while pos <= seg:
            t = pos / seg
            out.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
            pos += step
        carry = seg - (pos - step)
    if out[-1] != xy[-1]:
        out.append(xy[-1])
    return out


def section_points(
    pts: Sequence[tuple[float, float]], offsets: Sequence[float] = OFFSETS_M, half: int = DIR_HALF,
) -> list[tuple[float, float] | None]:
    """Per sample: the sample itself, then for each offset the point left and right of it,
    perpendicular to the walking direction (planar LV95 metres). The cross points are None where
    the direction is undefined (standing still)."""
    out: list[tuple[float, float] | None] = []
    n = len(pts)
    for i in range(n):
        a, b = pts[max(0, i - half)], pts[min(n - 1, i + half)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(dx, dy)
        x, y = pts[i]
        out.append((x, y))
        for off in offsets:
            if ln < 1e-6:
                out.extend([None, None])
                continue
            nx, ny = -dy / ln, dx / ln  # left normal
            out.append((x + nx * off, y + ny * off))
            out.append((x - nx * off, y - ny * off))
    return out


def classify(
    h: Sequence[float | None], n_off: int = len(OFFSETS_M), near: float = DROP_NEAR_M,
    far: float = DROP_FAR_M,
) -> list[bool | None]:
    """Per sample: True = ridge, False = not, None = a height is missing. ``h`` holds per sample
    the centre height, then left/right per offset (first offset = near, last = far)."""
    per = 1 + 2 * n_off
    out: list[bool | None] = []
    for k in range(len(h) // per):
        s = h[k * per: (k + 1) * per]
        if any(v is None for v in s):
            out.append(None)
            continue
        zc, nl, nr, fl, fr = s[0], s[1], s[2], s[per - 2], s[per - 1]
        near_drop = min(zc - nl, zc - nr)  # type: ignore[operator]
        far_drop = min(zc - fl, zc - fr)  # type: ignore[operator]
        out.append(near_drop >= near and far_drop >= far)
    return out


def runs(
    d: Sequence[float], flags: Sequence[bool | None], gap_m: float = GAP_M, min_m: float = MIN_RUN_M,
) -> list[tuple[float, float]]:
    """Ridge stretches in route metres: each ridge sample covers half the way to its neighbours;
    gaps ≤ gap_m are closed, stretches < min_m dropped. Unknown samples count as not ridge."""
    n = len(d)
    pieces: list[list[float]] = []
    for k in range(n):
        if not flags[k]:
            continue
        lo = d[k] if k == 0 else (d[k - 1] + d[k]) / 2
        hi = d[k] if k == n - 1 else (d[k] + d[k + 1]) / 2
        if pieces and lo - pieces[-1][1] <= gap_m:
            pieces[-1][1] = hi
        else:
            pieces.append([lo, hi])
    return [(a, b) for a, b in pieces if b - a >= min_m]


def ridge_from_line(
    xy: Sequence[tuple[float, float]], heights: Heights, length_m: float | None = None,
) -> RidgeResult:
    """Ridge stretches of one walked line (planar LV95). ``heights`` reads the height model at
    points (None = no value). Positions are scaled to ``length_m`` (the profile length, so the km
    match the elevation profile of the app); default: the line's own length."""
    pts = resample(xy)
    if len(pts) < 2:
        return RidgeResult(0.0, 0.0, [], len(pts), 0)
    own = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in itertools.pairwise(xy))
    total = length_m if length_m and length_m > 0 else own
    k = total / own if own > 0 else 1.0
    d = [min(i * SAMPLE_M, own) * k for i in range(len(pts) - 1)] + [total]
    sec = section_points(pts)
    query = [p for p in sec if p is not None]
    got = iter(heights(query))
    h = [next(got) if p is not None else None for p in sec]
    flags = classify(h)
    segs = runs(d, flags)
    km = sum(b - a for a, b in segs) / 1000
    share = km * 1000 / total if total > 0 else 0.0
    return RidgeResult(km, min(1.0, share), [(a / 1000, b / 1000) for a, b in segs], len(pts),
                       sum(1 for f in flags if f is None))


# ---------------------------------------------------------------------------------------------
# height model (swisstopo profile service) and data files
# ---------------------------------------------------------------------------------------------


def fetch_heights_lv95(points: list[tuple[float, float]]) -> list[float | None]:
    """swisstopo height model (COMB) exactly at LV95 points; one request per ``HEIGHT_BATCH``,
    cached (gzip) in pipeline/cache/http-bulk. The answer is matched by position (≤ 1 m)."""
    from .elevation import COLUMN
    from .http_cache import cached_post_json

    out: list[float | None] = []
    for i in range(0, len(points), HEIGHT_BATCH):
        lv = [[round(x, 1), round(y, 1)] for x, y in points[i: i + HEIGHT_BATCH]]
        geom = {"type": "LineString", "coordinates": lv}
        body, _ = cached_post_json(
            PROFILE_URL, {"sr": "2056", "distinct_points": "true", "nb_points": len(lv)}, geom,
            cache_dir=HTTP_CACHE_BULK, compress=True, pause_s=0.5,
        )
        j = 0
        for x, y in lv:
            h = None
            for k in range(j, min(len(body), j + 8)):
                p = body[k]
                if abs(p["easting"] - x) <= 1 and abs(p["northing"] - y) <= 1:
                    v = p.get("alts", {}).get(COLUMN)
                    h = float(v) if v is not None else None
                    j = k + 1
                    break
            out.append(h)
    return out


def _to_lv95(c: tuple[float, float]) -> tuple[float, float]:
    from .elevation import to_lv95

    return to_lv95(c)


def walked_lonlat(feature: dict) -> list[tuple[float, float]]:
    """The walked line (``walked_geometry`` if the drawing leaves out repeated pieces), parts of a
    MultiLineString joined in order – the same line the elevation profile was measured on."""
    props = feature.get("properties") or {}
    g = props.get("walked_geometry") or feature.get("geometry") or {}
    if g.get("type") == "LineString":
        return [(c[0], c[1]) for c in g["coordinates"]]
    if g.get("type") == "MultiLineString":
        return [(c[0], c[1]) for part in g["coordinates"] for c in part]
    return []


def ridge_for_feature(feature: dict, heights: Heights = fetch_heights_lv95) -> RidgeResult | None:
    line = walked_lonlat(feature)
    if len(line) < 2:
        return None
    prof = (feature.get("properties") or {}).get("profile") or {}
    length = prof["d"][-1] if prof.get("d") else None
    return ridge_from_line([_to_lv95(c) for c in line], heights, length)


def annotate(routes: list[dict], features: dict[str, dict],
             heights: Heights = fetch_heights_lv95, log: Callable[[str], None] = print) -> dict:
    """Set ``ridge`` on every route (None without track/profile). Returns statistics."""
    t0 = time.time()
    n_ok = n_ridge = 0
    for i, r in enumerate(routes):
        f = features.get(r["id"])
        res = ridge_for_feature(f, heights) if f is not None else None
        if res is None:
            r["ridge"] = None
            continue
        r["ridge"] = res.as_json()
        n_ok += 1
        n_ridge += res.is_ridge_route
        if (i + 1) % 100 == 0:
            log(f"  Grat: {i + 1}/{len(routes)} Routen, {time.time() - t0:.0f}s")
    return {"routes": n_ok, "ridge_routes": n_ridge, "seconds": round(time.time() - t0, 1)}


def _load_features(routes: list[dict]) -> dict[str, dict]:
    feats = {}
    for r in routes:
        if not r.get("track"):
            continue
        path = ROOT / r["track"]
        if path.exists():
            g = json.loads(path.read_text(encoding="utf-8"))
            if g.get("features"):
                feats[r["id"]] = g["features"][0]
    return feats


CALIBRATION_RIDGE = [
    "hardergrat", "brienzergratweg-rothorn-harder-kulm-r11144280", "lisengrat", "stoos-grat",
    "laegern-grat", "kronberg-gratwanderung", "belchenflue", "niederhorn-gemmenalphorn",
    "wilket-gratweg-brunnadern-degersheim-r14727040", "gratweg-riederalp-bettmerhorn-r16315880",
    "albisgrat-hohenweg-uetliberg-buechenegg-r12988848", "moleson-crete", "pizol-5-seen",
    "weissenstein-hasenmatt", "jura-hohenweg-chasseral-vue-des-alpes-r16818785",
]
CALIBRATION_FLAT = [
    "silsersee-uferweg", "hallwilersee", "iseltwald-giessbach", "lauterbrunnen-stechelberg",
    "gasterntal", "zurichsee-rundweg-etappe-7-rapperswil-stafa-r9447301", "kloentalersee",
    "emmenuferweg-etappe-2-sorenberg-schupfheim-r20086014",
    "diemtigtaler-talwanderweg-oey-diemtigen-grimmial-r17392907",
    "flaz-uferweg-pontresina-bahnhof-bever-bahnhof-r19673252", "maerjelensee",
    "schynige-platte-first", "aletsch-panoramaweg", "5-seenweg-zermatt",
]


def update_routes(routes: list[dict] | None = None) -> dict:
    """Set ``ridge`` on the routes (default: data/routes.json) from the stored track files,
    validate against data/routes.schema.json and write data/routes.json."""
    import jsonschema

    path = DATA / "routes.json"
    if routes is None:
        routes = json.loads(path.read_text(encoding="utf-8"))
    stats = annotate(routes, _load_features(routes))
    jsonschema.validate(routes, json.loads((DATA / "routes.schema.json").read_text(encoding="utf-8")))
    path.write_text(json.dumps(routes, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  Grat: {stats['ridge_routes']} Gratwanderungen unter {stats['routes']} Routen mit Track, "
          f"{stats['seconds']:.0f}s → {path.relative_to(ROOT)}")
    return stats


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--calibrate", action="store_true", help="nur Kalibrier-Routen, Tabelle")
    ap.add_argument("--only", nargs="*", help="nur diese Routen-IDs (routes.json bleibt)")
    args = ap.parse_args()
    path = DATA / "routes.json"
    routes = json.loads(path.read_text(encoding="utf-8"))
    if args.calibrate or args.only:
        ids = args.only or (CALIBRATION_RIDGE + CALIBRATION_FLAT)
        by_id = {r["id"]: r for r in routes}
        sel = [by_id[i] for i in ids if i in by_id]
        feats = _load_features(sel)
        for r in sel:
            res = ridge_for_feature(feats[r["id"]]) if r["id"] in feats else None
            if res is None:
                print(f"{r['id']:55s} ohne Track")
                continue
            print(f"{r['id'][:55]:55s} {r['distance_km']:6.1f} km  Grat {res.km:5.2f} km "
                  f"{res.share * 100:5.1f} %  {'GRAT' if res.is_ridge_route else '-':4s} "
                  f"unbek. {res.unknown}")
        return
    update_routes(routes)


if __name__ == "__main__":
    main()

