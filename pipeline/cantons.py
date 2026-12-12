"""Canton polygons (swissBOUNDARIES3D via api3.geo.admin.ch) for canton/region lookup and the
"inside Switzerland" test of catalogue routes. Fetched once (26 requests), cached like all HTTP."""

from __future__ import annotations

from dataclasses import dataclass

from .geo import Coord
from .http_cache import cached_get_json
from .routes import simplify

LAYER = "ch.swisstopo.swissboundaries3d-kanton-flaeche.fill"
URL = f"https://api3.geo.admin.ch/rest/services/api/MapServer/{LAYER}/{{fid}}"
SOURCE_URL = f"https://api3.geo.admin.ch/rest/services/api/MapServer/{LAYER}"

# Region names used by the app (same set as the curated seeds). Bern is split at the Thun line:
# south = Berner Oberland, north = Mittelland.
REGION = {
    "VS": "Wallis", "GR": "Graubünden", "TI": "Tessin",
    "LU": "Zentralschweiz", "UR": "Zentralschweiz", "SZ": "Zentralschweiz",
    "OW": "Zentralschweiz", "NW": "Zentralschweiz", "ZG": "Zentralschweiz",
    "GL": "Ostschweiz", "SG": "Ostschweiz", "AI": "Ostschweiz", "AR": "Ostschweiz",
    "TG": "Ostschweiz", "SH": "Ostschweiz", "ZH": "Zürich",
    "VD": "Genferseegebiet", "GE": "Genferseegebiet",
    "FR": "Freiburg", "NE": "Jura", "JU": "Jura",
    "SO": "Mittelland", "AG": "Mittelland", "BL": "Basel", "BS": "Basel",
}
BERN_OBERLAND_LAT = 46.78


@dataclass
class Canton:
    code: str
    name: str
    bbox: tuple[float, float, float, float]
    rings: list[list[Coord]]  # outer and inner rings; even-odd rule

    def contains(self, p: Coord) -> bool:
        x, y = p
        w, s, e, n = self.bbox
        if not (w <= x <= e and s <= y <= n):
            return False
        inside = False
        for ring in self.rings:
            j = len(ring) - 1
            for i in range(len(ring)):
                xi, yi = ring[i]
                xj, yj = ring[j]
                if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
                    inside = not inside
                j = i
        return inside


_CACHE: list[Canton] | None = None


def load_cantons() -> list[Canton]:
    global _CACHE
    if _CACHE is not None:
        return _CACHE
    out = []
    for fid in range(1, 27):
        body, _ = cached_get_json(URL.format(fid=fid), {"geometryFormat": "geojson", "sr": "4326"})
        f = body["feature"]
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        rings = []
        for poly in polys:
            for ring in poly:
                pts = [tuple(c[:2]) for c in ring]
                h = len(pts) // 2  # closed ring: simplify both halves (DP needs distinct ends)
                r = simplify(pts[: h + 1], 30.0) + simplify(pts[h:], 30.0)[1:]
                if len(r) >= 4:
                    rings.append(r)
        xs = [c[0] for r in rings for c in r]
        ys = [c[1] for r in rings for c in r]
        attrs = f.get("properties") or f.get("attributes") or {}
        out.append(Canton(attrs["ak"], attrs["name"], (min(xs), min(ys), max(xs), max(ys)), rings))
    _CACHE = out
    return out


def canton_at(p: Coord) -> str | None:
    for c in load_cantons():
        if c.contains(p):
            return c.code
    return None


def region_for(code: str | None, p: Coord) -> str:
    if code == "BE":
        return "Berner Oberland" if p[1] < BERN_OBERLAND_LAT else "Mittelland"
    return REGION.get(code or "", "Ausland/Grenze")
