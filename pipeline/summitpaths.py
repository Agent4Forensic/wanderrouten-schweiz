"""Does a path lead to the summit? One answer per named summit (DECISIONS.md 101).

Summits: swissNAMES3D points (``Hauptgipfel``, ``Alpiner Gipfel``, ``Gipfel``, ``Haupthuegel``,
``Huegel``; status "offiziell"), © swisstopo. For each summit the nearest line of

* the signed hiking network (swissTLM3D Wanderwege, category and kind of way), and
* every walkable OSM way (``wildpaths.cached_ways``: path, footway, track, steps, via_ferrata …
  with ``sac_scale`` and ``trail_visibility``),

is measured horizontally (LV95). The status says only what these two sources hold:

* ``weg``: a line reaches the summit (≤ ``AT_TOP_M``),
* ``nah``: the nearest line ends or passes ``AT_TOP_M``–``NEAR_M`` from the summit (last stretch
  without a mapped path),
* ``keiner``: no line within ``NEAR_M`` – "kein Weg erfasst", not "kein Weg vorhanden".

Where the approach is an OSM path without ``trail_visibility``, ``aerial.py`` may add an estimate
from SWISSIMAGE ("geschätzt aus Luftbild"); it never replaces data.

Output ``data/summitpaths.json``: compact rows ``[name, ele, lon, lat, status, dist_m, src, …]``
(see ``ROW_FIELDS``) plus sources and counts.
"""

from __future__ import annotations

import csv
import io
import json
import math
import time
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, DATA

NAMES_ZIP = CACHE / "names" / "swissnames3d_2026_2056.csv.zip"
SUMMIT_TYPES = {
    "Hauptgipfel": "Hauptgipfel",
    "Alpiner Gipfel": "Alpiner Gipfel",
    "Gipfel": "Gipfel",
    "Haupthuegel": "Hügel",
    "Huegel": "Hügel",
}
AT_TOP_M = 40.0
NEAR_M = 250.0
AERIAL_MIN_Z = 1200.0  # lower summits are mostly in forest: no path visible from above
OUT = DATA / "summitpaths.json"
ROW_FIELDS = [
    "name",
    "ele",
    "lon",
    "lat",
    "type",
    "status",
    "dist_m",
    "src",  # "tlm" signed network, "osm" OSM way, "" none
    "cat",  # signed: 0–2 (Wanderweg, Bergwanderweg, Alpinwanderweg); osm: 3; none: -1
    "hw",  # OSM highway or swissTLM3D kind ("pfad", "fahrweg", "wegspur", "strasse"), "" none
    "sac",  # OSM sac_scale 1–6, 0 ungeprüft
    "vis",  # OSM trail_visibility 1 gut, 2 mittel, 3 schlecht, 0 ungeprüft
    "osm_dist_m",  # nearest OSM way (also when the signed one is nearer), -1 none
    "aerial",  # SWISSIMAGE estimate: 1 Spur sichtbar, 2 nicht eindeutig, 3 keine Spur erkennbar, 0 none
]

_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)
_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


@dataclass
class Summit:
    name: str
    type: str
    x: float
    y: float
    z: float


def read_summits(path: Path = NAMES_ZIP) -> list[Summit]:
    """One entry per swissNAMES3D object (UUID); several language forms → the first name."""
    out: dict[str, Summit] = {}
    with zipfile.ZipFile(path) as zf, zf.open("swissNAMES3D_PKT.csv") as f:
        rd = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"), delimiter=";")
        for r in rd:
            t = SUMMIT_TYPES.get(r["OBJEKTART"])
            if not t or r["STATUS"] != "offiziell":
                continue
            if r["UUID"] in out:
                continue
            try:
                out[r["UUID"]] = Summit(r["NAME"], t, float(r["E"]), float(r["N"]), float(r["Z"]))
            except ValueError:
                continue
    return list(out.values())


def _seg_d2(px: float, py: float, a: Sequence[float], b: Sequence[float]) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - a[0]) * dx + (py - a[1]) * dy) / L2))
    qx, qy = a[0] + t * dx - px, a[1] + t * dy - py
    return qx * qx + qy * qy


class WayIndex:
    """OSM way segments (LV95) near the given points only (grid of ``cell`` metres)."""

    def __init__(self, ways, points: Sequence[tuple[float, float]], reach: float, cell: float = 100.0):
        self.cell = cell
        want: set[tuple[int, int]] = set()
        r = math.ceil(reach / cell)
        for x, y in points:
            cx, cy = math.floor(x / cell), math.floor(y / cell)
            for gx in range(cx - r, cx + r + 1):
                for gy in range(cy - r, cy + r + 1):
                    want.add((gx, gy))
        self.ways = []
        self.grid: dict[tuple[int, int], list[tuple[int, int]]] = {}
        for w in ways:
            xs, ys = _TO_LV95.transform([c[0] for c in w.coords], [c[1] for c in w.coords])
            hit = False
            wi = len(self.ways)
            for vi in range(len(xs) - 1):
                x0, x1 = sorted((xs[vi], xs[vi + 1]))
                y0, y1 = sorted((ys[vi], ys[vi + 1]))
                for gx in range(math.floor(x0 / cell), math.floor(x1 / cell) + 1):
                    for gy in range(math.floor(y0 / cell), math.floor(y1 / cell) + 1):
                        if (gx, gy) in want:
                            self.grid.setdefault((gx, gy), []).append((wi, vi))
                            hit = True
            if hit:
                self.ways.append((w, list(zip(xs, ys, strict=True))))

    def nearest(self, x: float, y: float, max_m: float):
        """(distance, way, LV95 points) of the nearest way within ``max_m``, else None."""
        c = self.cell
        r = math.ceil(max_m / c)
        cx, cy = math.floor(x / c), math.floor(y / c)
        best = None
        best_d2 = max_m * max_m
        for gx in range(cx - r, cx + r + 1):
            for gy in range(cy - r, cy + r + 1):
                for wi, vi in self.grid.get((gx, gy), ()):
                    pts = self.ways[wi][1]
                    d2 = _seg_d2(x, y, pts[vi], pts[vi + 1])
                    if d2 <= best_d2:
                        best_d2, best = d2, wi
        if best is None:
            return None
        w, pts = self.ways[best]
        return math.sqrt(best_d2), w, pts


TLM_KIND = {1: "pfad", 2: "fahrweg", 3: "strasse", 4: "wegspur"}


def classify(
    summits: Sequence[Summit], net_near, ways_index: WayIndex
) -> tuple[list[list], list[dict]]:
    """Rows (``ROW_FIELDS``) and, for unsigned OSM approaches, the approach candidates for the
    aerial estimate (summit index, way, LV95 points)."""
    from .wildpaths import sac_code, vis_code

    rows: list[list] = []
    approaches: list[dict] = []
    for si, s in enumerate(summits):
        tlm = net_near(s.x, s.y, NEAR_M)  # (dist, category) or None
        osm = ways_index.nearest(s.x, s.y, NEAR_M)
        lon, lat = _TO_WGS.transform(s.x, s.y)
        d_t = tlm[0] if tlm else math.inf
        d_o = osm[0] if osm else math.inf
        aerial = 0
        if d_t == math.inf and d_o == math.inf:
            status, dist, src, cat, hw, sac, vis = "keiner", -1, "", -1, "", 0, 0
        else:
            # the signed network wins on (almost) equal distance: it is the reference data
            use_tlm = d_t <= d_o + 10
            dist = d_t if use_tlm else d_o
            status = "weg" if dist <= AT_TOP_M else "nah"
            if use_tlm:
                src, cat, hw, sac, vis = "tlm", tlm[1], "", 0, 0
            else:
                tags = osm[1].tags
                src, cat, hw = "osm", 3, tags.get("highway", "")
                sac, vis = sac_code(tags), vis_code(tags)
                if not vis and s.type != "Hügel" and s.z >= AERIAL_MIN_Z:
                    approaches.append({"summit": si, "way": osm[1].id, "pts": osm[2]})
        rows.append(
            [
                s.name,
                round(s.z),
                round(lon, 6),
                round(lat, 6),
                s.type,
                status,
                round(dist) if dist >= 0 else -1,
                src,
                cat,
                hw,
                sac,
                vis,
                round(d_o) if osm else -1,
                aerial,
            ]
        )
    return rows, approaches


def build(out: Path = OUT, aerial: bool = True) -> dict:
    from . import wildpaths as wp
    from .osm_extract import pbf_checksum, pbf_timestamp
    from .trail_network import load_network

    t0 = time.time()
    summits = read_summits()
    _log(f"  Gipfel (swissNAMES3D): {len(summits)}")
    net = load_network()

    def net_near(x: float, y: float, tol: float):
        r = net.nearest(x, y, tol)
        return None if r is None else (r[0], net.cats[r[1]])

    ways = wp.cached_ways(pbf_checksum())
    idx = WayIndex(ways, [(s.x, s.y) for s in summits], NEAR_M)
    del ways
    _log(f"  OSM-Wege nahe Gipfeln: {len(idx.ways)} ({time.time() - t0:.0f}s)")
    rows, approaches = classify(summits, net_near, idx)
    aerial_info = None
    if aerial and approaches:
        from . import aerial as ae

        est, aerial_info = ae.estimate_approaches(
            [(summits[a["summit"]].x, summits[a["summit"]].y, a["pts"]) for a in approaches]
        )
        col = ROW_FIELDS.index("aerial")
        for a, e in zip(approaches, est, strict=True):
            rows[a["summit"]][col] = e
    counts: dict[str, int] = {}
    for r in rows:
        counts[r[5]] = counts.get(r[5], 0) + 1
    doc = {
        "format": 1,
        "built": time.strftime("%Y-%m-%d"),
        "fields": ROW_FIELDS,
        "rules": {"at_top_m": AT_TOP_M, "near_m": NEAR_M},
        "sources": {
            "summits": "swissNAMES3D 2026 (© swisstopo)",
            "signed": "swissTLM3D Wanderwege (© swisstopo)",
            "osm": f"OpenStreetMap, Stand {pbf_timestamp()} (© OpenStreetMap-Mitwirkende, ODbL)",
            "aerial": aerial_info,
        },
        "counts": counts,
        "rows": rows,
    }
    out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _log(f"  Gipfelwege: {counts} → {out.name} ({time.time() - t0:.0f}s)")
    return doc


def main(argv: Sequence[str] = ()) -> None:
    build(aerial="--no-aerial" not in argv)


if __name__ == "__main__":
    import sys

    main(sys.argv[1:])
