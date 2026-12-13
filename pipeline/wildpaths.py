"""Paths outside the signposted hiking network ("nicht signalisiert") – for the map, the planner and
the summit check (DECISIONS.md 101).

Sources, nothing guessed:

* **OpenStreetMap** (Geofabrik extract, local PBF, ODbL): every walkable way – ``highway=path``,
  ``footway``, ``track``, ``steps``, ``bridleway``, ``via_ferrata`` – with ``sac_scale``,
  ``trail_visibility``, ``tracktype``, ``surface``. No Overpass request: the extract is already
  local.
* **swissTLM3D Wanderwege** (the signed network, already used by ``trailgraph.py``): an OSM way
  that runs on a signed line (≤ ``ON_NET_M``) is not repeated; only the stretches **off** the signed
  network are kept and their ends are tied onto the signed line (``tie_points``), so the planner can
  leave and rejoin the network there.
* **Heights** for the OSM lines: AWS Terrain Tiles (Terrarium, Mapzen; for Switzerland EU-DEM /
  SRTM, ≈ 10–20 m) at ``DEM_Z`` – the same tiles the app shows in 3D. These heights are coarser than
  the swissTLM3D 3D lines; walking times and gradients on unsigned stretches are estimates and are
  labelled so.

Run: ``.venv/bin/python -m pipeline.wildpaths`` (one pass over the PBF ≈ minutes, then cached).
"""

from __future__ import annotations

import gzip
import itertools
import json
import math
import time
from array import array
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from pyproj import Transformer

from .config import CACHE, OSM_DIR, PBF_FILE, USER_AGENT

FORMAT = 1  # bump when the extracted OSM cache layout changes
PIECES_FORMAT = 2  # bump when the off-network rules change
WALK_HIGHWAYS = ("path", "footway", "track", "steps", "bridleway", "via_ferrata")
KEEP_TAGS = (
    "highway",
    "sac_scale",
    "trail_visibility",
    "tracktype",
    "surface",
    "name",
    "via_ferrata_scale",
    "informal",
    "bridge",
)
NO_FOOT = {"no", "private", "discouraged"}
# urban bits of the footway network: not useful for hiking, only noise and size
SKIP_FOOTWAY = {"sidewalk", "crossing", "traffic_island", "access_aisle"}

ON_NET_M = 12.0  # an OSM point this close to a signed line counts as "on the signed network"
PARALLEL_M = 25.0  # an off stretch whose points all stay this close is a parallel duplicate
MIN_OFF_M = 15.0  # shorter off stretches (junction offsets) are dropped
DENSIFY_M = 10.0

DEM_Z = 13
DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
DEM_DIR = CACHE / "dem"
DEM_ATTR = "Mapzen Terrain Tiles (AWS Open Data)"

_TO_LV95 = Transformer.from_crs(4326, 2056, always_xy=True)
_TO_WGS = Transformer.from_crs(2056, 4326, always_xy=True)


def _log(msg: str) -> None:
    print(msg, flush=True)


# ---------------------------------------------------------------- OSM extraction


@dataclass
class WildWay:
    id: int
    nodes: list[int]
    coords: list[tuple[float, float]]  # WGS84
    tags: dict[str, str]


def wanted(tags: dict[str, str]) -> bool:
    """Walkable way outside settlements' sidewalk network, foot not forbidden."""
    hw = tags.get("highway")
    if hw not in WALK_HIGHWAYS:
        return False
    if tags.get("area") == "yes" or tags.get("indoor") == "yes" or tags.get("tunnel") in (
        "yes",
        "building_passage",
    ):
        return False
    if hw == "footway" and tags.get("footway") in SKIP_FOOTWAY:
        return False
    if tags.get("foot") in NO_FOOT:
        return False
    return not (tags.get("access") in NO_FOOT and tags.get("foot") not in ("yes", "designated", "permissive"))


def read_ways(path: Path = PBF_FILE) -> list[WildWay]:
    import osmium

    out: list[WildWay] = []
    fp = (
        osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.KeyFilter("highway"))
    )
    for w in fp:
        tags = {t.k: t.v for t in w.tags}
        if not wanted(tags):
            continue
        try:
            coords = [(round(n.lon, 7), round(n.lat, 7)) for n in w.nodes]
        except osmium.InvalidLocationError:
            continue
        if len(coords) < 2:
            continue
        out.append(
            WildWay(
                id=w.id,
                nodes=[n.ref for n in w.nodes],
                coords=coords,
                tags={k: tags[k] for k in KEEP_TAGS if k in tags},
            )
        )
    return out


def cached_ways(checksum: str) -> list[WildWay]:
    path = OSM_DIR / f"wildways_{checksum[:12]}_v{FORMAT}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as f:
            raw = json.load(f)
    else:
        t0 = time.time()
        raw = [w.__dict__ for w in read_ways()]
        path.parent.mkdir(parents=True, exist_ok=True)
        with gzip.open(path, "wt", encoding="utf-8") as f:
            json.dump(raw, f, separators=(",", ":"))
        _log(f"  OSM-Wege gelesen: {len(raw)} in {time.time() - t0:.0f}s → {path.name}")
    return [
        WildWay(id=w["id"], nodes=w["nodes"], coords=[tuple(c) for c in w["coords"]], tags=w["tags"])
        for w in raw
    ]


# ---------------------------------------------------------------- off the signed network


@dataclass
class OffPiece:
    """A stretch of one OSM way off the signed network, LV95 metres (no heights yet)."""

    way: int
    pts: list[tuple[float, float]]
    tags: dict[str, str]
    # ends tied onto a signed line: (x, y) of the projected point, else None
    tie_a: bool = False
    tie_b: bool = False
    length_m: float = 0.0
    z: list[float] = field(default_factory=list)


def densify(pts: Sequence[tuple[float, float]], step: float = DENSIFY_M) -> list[tuple[float, float]]:
    out = [pts[0]]
    for a, b in itertools.pairwise(pts):
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, math.ceil(d / step))
        for k in range(1, n + 1):
            t = k / n
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    return out


def split_at_junctions(ways: Sequence[WildWay]) -> list[tuple[WildWay, list[int]]]:
    """Each way cut at nodes shared with another way (so pieces meet exactly at their ends).
    Returns (way, vertex indices of the cut points incl. both ends)."""
    use: dict[int, int] = {}
    for w in ways:
        for n in set(w.nodes):
            use[n] = use.get(n, 0) + 1
    out = []
    for w in ways:
        cuts = [0] + [i for i in range(1, len(w.nodes) - 1) if use[w.nodes[i]] > 1] + [
            len(w.nodes) - 1
        ]
        out.append((w, cuts))
    return out


def _plen(pts: Sequence[tuple[float, float]]) -> float:
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in itertools.pairwise(pts))


def off_pieces(ways: Sequence[WildWay], near) -> tuple[list[OffPiece], dict]:
    """Stretches of the ways off the signed network.

    ``near(x, y, tol) -> float | None`` gives the distance (m) to the nearest signed line within
    ``tol``. A stretch keeps one "on" point at each end where it leaves / joins the signed network
    (``tie_a`` / ``tie_b``); the graph builder projects those onto the signed line.
    """
    stats = {"ways": len(ways), "km_total": 0.0, "km_off": 0.0, "parallel_dropped": 0, "short": 0}
    out: list[OffPiece] = []
    for w, cuts in split_at_junctions(ways):
        xs, ys = _TO_LV95.transform([c[0] for c in w.coords], [c[1] for c in w.coords])
        xy = list(zip(xs, ys, strict=True))
        for c0, c1 in itertools.pairwise(cuts):
            seg = xy[c0 : c1 + 1]
            if len(seg) < 2:
                continue
            pts = densify(seg)
            stats["km_total"] += _plen(seg) / 1000
            # interior vertices of the original way stay exact (junction ends are pts[0]/pts[-1])
            on = [near(x, y, ON_NET_M) is not None for x, y in pts]
            n = len(pts)
            i = 0
            while i < n:
                if on[i]:
                    i += 1
                    continue
                j = i  # off run pts[i..j]
                while j + 1 < n and not on[j + 1]:
                    j += 1
                tie_a = i > 0  # the point before is on the signed network
                tie_b = j + 1 < n
                run = pts[i - 1 if tie_a else i : j + 2 if tie_b else j + 1]
                off = pts[i : j + 1]
                i = j + 1
                L = _plen(run)
                # only a detour that leaves and rejoins the signed line can be a junction offset or
                # a parallel duplicate; stretches between OSM junctions stay (connectivity)
                both = tie_a and tie_b
                if both and L < MIN_OFF_M:
                    stats["short"] += 1
                    continue
                if both and all(near(x, y, PARALLEL_M) is not None for x, y in off):
                    stats["parallel_dropped"] += 1
                    continue
                out.append(OffPiece(w.id, run, w.tags, tie_a=tie_a, tie_b=tie_b, length_m=L))
                stats["km_off"] += L / 1000
    return out, stats


# ---------------------------------------------------------------- heights (Terrarium DEM)


def _tile_xy(lon: float, lat: float, z: int) -> tuple[float, float]:
    n = 2**z
    x = (lon + 180) / 360 * n
    lr = math.radians(lat)
    y = (1 - math.log(math.tan(lr) + 1 / math.cos(lr)) / math.pi) / 2 * n
    return x, y


class Dem:
    """Terrarium tiles (256 px) at one zoom, fetched once into ``DEM_DIR`` and kept decoded as
    whole metres (``array('i')``, 256 KB per tile)."""

    def __init__(self, z: int = DEM_Z, cache: Path = DEM_DIR) -> None:
        self.z = z
        self.cache = cache
        self.tiles: dict[tuple[int, int], array | None] = {}
        self.fetched = 0

    def _path(self, x: int, y: int) -> Path:
        return self.cache / str(self.z) / str(x) / f"{y}.png"

    def _download(self, x: int, y: int) -> bool:
        p = self._path(x, y)
        if p.exists():
            return True
        import os

        if os.environ.get("WANDER_OFFLINE") == "1":
            return False
        import requests

        r = None
        for attempt in range(4):
            r = requests.get(
                DEM_URL.format(z=self.z, x=x, y=y), headers={"User-Agent": USER_AGENT}, timeout=60
            )
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(2**attempt)
                continue
            break
        if r is None or r.status_code != 200:
            return False
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".part")
        tmp.write_bytes(r.content)
        tmp.replace(p)
        self.fetched += 1
        return True

    def prefetch(self, keys: Iterable[tuple[int, int]], workers: int = 4) -> None:
        """Download missing tiles, a few at a time (AWS Open Data, no rate limit published)."""
        from concurrent.futures import ThreadPoolExecutor

        todo = [k for k in keys if not self._path(*k).exists()]
        _log(f"    DEM: {len(todo)} Kacheln zu laden")
        with ThreadPoolExecutor(workers) as ex:
            for i, _ in enumerate(ex.map(lambda k: self._download(*k), todo)):
                if i % 500 == 0:
                    _log(f"    DEM {i}/{len(todo)}")

    def _load(self, x: int, y: int) -> array | None:
        if not self._download(x, y):
            return None
        from PIL import Image, ImageMath

        with Image.open(self._path(x, y)) as im:
            r, g, _b = im.convert("RGB").split()
            h = ImageMath.lambda_eval(
                lambda a: a["r"] * 256 + a["g"] - 32768, r=r.convert("I"), g=g.convert("I")
            )
            return array("i", h.tobytes())

    def tile(self, x: int, y: int) -> list[float] | None:
        k = (x, y)
        if k not in self.tiles:
            self.tiles[k] = self._load(x, y)
        return self.tiles[k]

    def height(self, lon: float, lat: float) -> float:
        """Bilinear height in metres (NaN where no tile)."""
        fx, fy = _tile_xy(lon, lat, self.z)
        px, py = fx * 256 - 0.5, fy * 256 - 0.5
        x0, y0 = math.floor(px), math.floor(py)
        tx, ty = px - x0, py - y0

        def h(ix: int, iy: int) -> float:
            t = self.tile(ix // 256, iy // 256)
            if t is None:
                return math.nan
            return t[(iy % 256) * 256 + ix % 256]

        a, b = h(x0, y0), h(x0 + 1, y0)
        c, d = h(x0, y0 + 1), h(x0 + 1, y0 + 1)
        return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


# ---------------------------------------------------------------- attributes for the graph

CAT_UNSIGNED = 3  # category bits 0–1 of the graph attribute byte (0–2 = signed categories)
FLAG_KLETTER = 4
SAC_SHIFT = 3  # bits 3–5: OSM sac_scale 1–6 (T1–T6), 0 = ungeprüft
VIS_SHIFT = 6  # bits 6–7: OSM trail_visibility 1 gut, 2 mittel, 3 schlecht, 0 = ungeprüft
SAC_SCALE = {
    "hiking": 1,
    "strolling": 1,
    "mountain_hiking": 2,
    "demanding_mountain_hiking": 3,
    "alpine_hiking": 4,
    "demanding_alpine_hiking": 5,
    "difficult_alpine_hiking": 6,
}
VISIBILITY = {
    "excellent": 1,
    "good": 1,
    "intermediate": 2,
    "bad": 3,
    "horrible": 3,
    "no": 3,
}
HARD_SURFACES = {"asphalt", "paved", "concrete", "paving_stones", "sett", "concrete:plates"}
NATURAL_SURFACES = {
    "unpaved", "gravel", "fine_gravel", "compacted", "dirt", "earth", "ground", "grass", "rock",
    "stone", "pebblestone", "mud", "sand", "wood", "woodchips", "scree",
}


def sac_code(tags: dict[str, str]) -> int:
    return SAC_SCALE.get((tags.get("sac_scale") or "").split(";")[0].strip(), 0)


def vis_code(tags: dict[str, str]) -> int:
    return VISIBILITY.get((tags.get("trail_visibility") or "").split(";")[0].strip(), 0)


def attr_of(tags: dict[str, str]) -> int:
    a = CAT_UNSIGNED | sac_code(tags) << SAC_SHIFT | vis_code(tags) << VIS_SHIFT
    if tags.get("highway") == "via_ferrata":
        a |= FLAG_KLETTER
    return a


def kind_of(tags: dict[str, str]) -> int:
    """Same codes as trailgraph.kind_of (way | surface << 3)."""
    from .trailgraph import SURF_HART, SURF_NATUR, SURF_SHIFT, WAY_FAHRWEG, WAY_PFAD, WAY_SPUR

    hw = tags.get("highway")
    way = WAY_FAHRWEG if hw == "track" else WAY_SPUR if hw == "via_ferrata" else WAY_PFAD
    s = tags.get("surface")
    surf = SURF_HART if s in HARD_SURFACES else SURF_NATUR if s in NATURAL_SURFACES else 0
    return way | surf << SURF_SHIFT


@dataclass
class GraphPiece:
    pts: list[tuple[float, float, float]]  # LV95 + DEM height
    attr: int
    kind: int
    tie_a: bool
    tie_b: bool


def heights(pieces: Sequence[OffPiece], dem: Dem) -> None:
    """DEM height per point (bilinear); points without a tile get the neighbour's height."""
    for k, p in enumerate(pieces):
        lon, lat = _TO_WGS.transform([q[0] for q in p.pts], [q[1] for q in p.pts])
        z = [dem.height(a, b) for a, b in zip(lon, lat, strict=True)]
        good = [v for v in z if not math.isnan(v)]
        fill = good[0] if good else 0.0
        for i, v in enumerate(z):
            if math.isnan(v):
                z[i] = fill
            else:
                fill = v
        p.z = z
        if k % 50_000 == 0:
            _log(f"    Höhen {k}/{len(pieces)} (neu geladen: {dem.fetched} Kacheln)")


def graph_pieces(pieces: Sequence[OffPiece]) -> list[GraphPiece]:
    return [
        GraphPiece(
            [(x, y, z) for (x, y), z in zip(p.pts, p.z, strict=True)],
            attr_of(p.tags),
            kind_of(p.tags),
            p.tie_a,
            p.tie_b,
        )
        for p in pieces
    ]


def cached_graph_pieces(checksum: str, near) -> tuple[list[GraphPiece], dict]:
    """Off-network OSM stretches with heights, cached per PBF and network version."""
    import pickle

    path = CACHE / "wild" / f"pieces_{checksum[:12]}_v{PIECES_FORMAT}.pkl.gz"
    if path.exists():
        with gzip.open(path, "rb") as f:
            rows, stats = pickle.load(f)
        return [GraphPiece(*r) for r in rows], stats
    t0 = time.time()
    ways = cached_ways(checksum)
    pieces, stats = off_pieces(ways, near)
    _log(f"  abseits des Wanderwegnetzes: {len(pieces)} Stücke, {stats} ({time.time() - t0:.0f}s)")
    dem = Dem()
    keys: set[tuple[int, int]] = set()
    for p in pieces:
        lon, lat = _TO_WGS.transform([q[0] for q in p.pts[:: max(1, len(p.pts) // 4)]],
                                     [q[1] for q in p.pts[:: max(1, len(p.pts) // 4)]])
        for a, b in zip(lon, lat, strict=True):
            fx, fy = _tile_xy(a, b, dem.z)
            keys.add((int(fx), int(fy)))
    dem.prefetch(sorted(keys))
    heights(pieces, dem)
    stats["dem_tiles"] = len(dem.tiles)
    stats["dem_missing"] = sum(1 for t in dem.tiles.values() if t is None)
    gp = graph_pieces(pieces)
    path.parent.mkdir(parents=True, exist_ok=True)
    # plain tuples: the cache must not depend on the module name it was written from
    with gzip.open(path, "wb", compresslevel=5) as f:
        pickle.dump(
            ([(g.pts, g.attr, g.kind, g.tie_a, g.tie_b) for g in gp], stats),
            f,
            protocol=pickle.HIGHEST_PROTOCOL,
        )
    out = (gp, stats)
    _log(f"  Höhen fertig ({time.time() - t0:.0f}s), {stats['dem_tiles']} DEM-Kacheln")
    return out


def network_near():
    """``near(x, y, tol)`` on the signed swissTLM3D network (distance in m or None)."""
    from .trail_network import load_network

    net = load_network()

    def near(x: float, y: float, tol: float) -> float | None:
        r = net.nearest(x, y, tol)
        return None if r is None else r[0]

    return near


def main() -> None:
    from .osm_extract import pbf_checksum

    pieces, stats = cached_graph_pieces(pbf_checksum(), network_near())
    _log(f"  {len(pieces)} Stücke, {stats}")


if __name__ == "__main__":
    main()
