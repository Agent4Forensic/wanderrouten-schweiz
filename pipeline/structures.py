"""Bridges and tunnels on the way network (OSM), for the height profile (DECISIONS Nr. 109).

The swisstopo profile service returns terrain heights (swissALTI3D is a terrain model: bridges
and buildings removed). On a bridge the profile drops into the gully below, in a tunnel or gallery
it climbs over the rock above – both turn into metres of ascent and descent that nobody walks
(e.g. Weg der Schweiz Bauen–Flüelen: galleries along the Urnersee, 659 m instead of 80 m).
Profile samples lying on an OSM way tagged ``bridge=*`` or ``tunnel=*`` (≠ no) are therefore
replaced by a straight line between the last and the next sample off the structure.

Read once from the Geofabrik extract (pyosmium, ~2 min) and cached next to it, keyed by the
PBF checksum like the other OSM caches.
"""

from __future__ import annotations

import math
import time
from collections import defaultdict
from collections.abc import Sequence

from pyproj import Transformer

from . import osm_extract
from .config import PBF_FILE

ON_STRUCTURE_M = 3.0  # sample ↔ bridge/tunnel centre line
CELL_M = 200.0
_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)


def read_structures(path=PBF_FILE) -> list[dict]:
    """Highway ways with bridge/tunnel tags: id, kind, LV95 coordinates (0.1 m)."""
    import osmium

    out = []
    fp = (
        osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    )
    for w in fp:
        if "highway" not in w.tags:
            continue
        tunnel = w.tags.get("tunnel", "no")
        bridge = w.tags.get("bridge", "no")
        if tunnel == "no" and bridge == "no":
            continue
        try:
            ll = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            continue
        if len(ll) < 2:
            continue
        xs, ys = _TO_LV95.transform([c[0] for c in ll], [c[1] for c in ll])
        out.append({"id": w.id, "kind": "tunnel" if tunnel != "no" else "bridge",
                    "xy": [[round(x, 1), round(y, 1)] for x, y in zip(xs, ys, strict=True)]})
    return out


def cached_structures(checksum: str | None = None) -> list[dict]:
    checksum = checksum or osm_extract.pbf_checksum()
    path = osm_extract._cache_path("structures", checksum, "highway bridge|tunnel v1")
    if path.exists():
        return osm_extract._load(path)
    t0 = time.time()
    raw = read_structures()
    osm_extract._save(path, raw)
    print(f"  Brücken/Tunnel: {len(raw)} Wege in {time.time() - t0:.0f}s")
    return raw


class StructureIndex:
    """Grid of bridge/tunnel segments in LV95."""

    def __init__(self, structures: Sequence[dict]):
        self.grid: dict[tuple[int, int], list[tuple[float, float, float, float]]] = defaultdict(list)
        for s in structures:
            for (x0, y0), (x1, y1) in zip(s["xy"], s["xy"][1:], strict=False):
                for cell in _cells(x0, y0, x1, y1):
                    self.grid[cell].append((x0, y0, x1, y1))

    def on_structure(self, x: float, y: float, tol: float = ON_STRUCTURE_M) -> bool:
        for seg in self.grid.get((int(x // CELL_M), int(y // CELL_M)), ()):
            if _dist_seg(x, y, *seg) <= tol:
                return True
        return False


def _cells(x0: float, y0: float, x1: float, y1: float):
    pad = ON_STRUCTURE_M
    for i in range(int((min(x0, x1) - pad) // CELL_M), int((max(x0, x1) + pad) // CELL_M) + 1):
        for j in range(int((min(y0, y1) - pad) // CELL_M), int((max(y0, y1) + pad) // CELL_M) + 1):
            yield (i, j)


def _dist_seg(px: float, py: float, x0: float, y0: float, x1: float, y1: float) -> float:
    dx, dy = x1 - x0, y1 - y0
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - x0) * dx + (py - y0) * dy) / L2))
    return math.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def bridge_heights(z: Sequence[float], dist: Sequence[float], on: Sequence[bool]) -> list[float]:
    """Heights with every run of samples on a structure replaced by a straight line between the
    neighbouring samples off it (at the ends of the profile: the nearest height off it)."""
    out = list(z)
    n = len(z)
    i = 0
    while i < n:
        if not on[i]:
            i += 1
            continue
        j = i
        while j < n and on[j]:
            j += 1
        a, b = i - 1, j  # last before, first after (may be out of range)
        if a < 0 and b >= n:
            return out
        for k in range(i, j):
            if a < 0:
                out[k] = z[b]
            elif b >= n:
                out[k] = z[a]
            else:
                t = (dist[k] - dist[a]) / ((dist[b] - dist[a]) or 1.0)
                out[k] = z[a] + t * (z[b] - z[a])
        i = j
    return out


_INDEX: StructureIndex | None = None
_INDEX_TRIED = False


def structure_index() -> StructureIndex | None:
    """Index of the cached bridges/tunnels; None if neither cache nor OSM extract exist."""
    global _INDEX, _INDEX_TRIED
    if not _INDEX_TRIED:
        _INDEX_TRIED = True
        if PBF_FILE.exists() or PBF_FILE.with_name(PBF_FILE.name + ".md5").exists():
            try:
                _INDEX = StructureIndex(cached_structures())
            except (OSError, ImportError, RuntimeError):  # no extract: no correction
                _INDEX = None
    return _INDEX
