"""Swiss national border for the map mask (grey wash outside Switzerland).

Source: swisstopo swissBOUNDARIES3D "Landesgrenzen" via the geo.admin.ch REST API (OGD, free with
attribution). Simplified with Douglas–Peucker so the app ships a few dozen kB instead of 1.2 MB.

    PYTHONPATH=. .venv/bin/python -m pipeline.outline
"""

import json
from datetime import date
from pathlib import Path

import requests

from pipeline.routes import simplify

URL = (
    "https://api3.geo.admin.ch/rest/services/api/MapServer/"
    "ch.swisstopo.swissboundaries3d-land-flaeche.fill/CH?geometryFormat=geojson&sr=4326"
)
UA = "wanderrouten-schweiz-pipeline/0.1 (+local, non-commercial)"
OUT = Path(__file__).resolve().parent.parent / "src" / "map" / "ch-outline.json"
TOL_M = 40.0


def ring(coords: list[list[float]]) -> list[list[float]]:
    pts = simplify([(c[0], c[1]) for c in coords], TOL_M)
    return [[round(x, 5), round(y, 5)] for x, y in pts]


def main() -> None:
    res = requests.get(URL, headers={"User-Agent": UA}, timeout=60)
    res.raise_for_status()
    geom = res.json()["feature"]["geometry"]
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    rings = [[ring(r) for r in poly] for poly in polys]
    OUT.write_text(
        json.dumps(
            {
                "source": "swisstopo swissBOUNDARIES3D Landesgrenzen (geo.admin.ch API), "
                f"vereinfacht {TOL_M:.0f} m",
                "retrieved": date.today().isoformat(),
                "polygons": rings,
            },
            separators=(",", ":"),
        )
        + "\n"
    )
    print(f"{OUT.name}: {sum(len(r) for p in rings for r in p)} Punkte, {OUT.stat().st_size} Bytes")


if __name__ == "__main__":
    main()
