"""External links per route (formats verified 2026-12-12, see DECISIONS.md).

* map.geo.admin.ch (web-mapviewer): center=E,N (LV95), z, layers, bgLayer – parameters from the
  web-mapviewer source (router/storeSync) and its URL-parameter ADR.
* SchweizMobil map: E, N (LV95), resolution (m/px), layers=wanderland, bgLayer=pk – read from the
  map application's JavaScript; not officially documented.
* OpenStreetMap: /relation/<id> and ?mlat/mlon marker (OSM wiki "Browsing").
SBB and MeteoSwiss deep links were not added: their formats could not be confirmed for a
destination-only link or for arbitrary places (MeteoSwiss needs an undocumented place slug).
"""

from __future__ import annotations

from .elevation import to_lv95
from .geo import Coord
from .seed import Seed


def route_links(seed: Seed, coords: list[Coord], rel: dict | None) -> dict[str, str]:
    del seed
    mid = coords[len(coords) // 2]
    e, n = to_lv95(mid)
    s_lon, s_lat = coords[0]
    out = {
        "map_geo_admin": (
            "https://map.geo.admin.ch/#/map?lang=de"
            f"&center={e:.0f},{n:.0f}&z=8&layers=ch.swisstopo.swisstlm3d-wanderwege"
            "&bgLayer=ch.swisstopo.pixelkarte-farbe"
        ),
        "schweizmobil": (
            f"https://map.schweizmobil.ch/?lang=de&E={e:.0f}&N={n:.0f}"
            "&resolution=5&layers=wanderland&bgLayer=pk"
        ),
        "osm": f"https://www.openstreetmap.org/?mlat={s_lat:.5f}&mlon={s_lon:.5f}#map=14/{s_lat:.5f}/{s_lon:.5f}",
    }
    if rel:
        out["osm_relation"] = rel["url"]
        if rel.get("website"):
            out["website"] = rel["website"]
    return out
