"""Read the needed pieces out of the Geofabrik Switzerland extract (pyosmium).

Pass 1 (relations only): all ``route=hiking`` relations with tags, members, version, timestamp.
Pass 2 (ways with node locations): geometry + selected tags for
  a) member ways of the relations matched to a seed, and
  b) the walkable way network inside the seed bounding boxes (routing fallback).

The result is cached as gzipped JSON next to the PBF, keyed by the PBF's checksum and the request,
so later runs (and tests) need neither the network nor the 550 MB file pass.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import time
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from .config import OSM_DIR, PBF_FILE

KEEP_WAY_TAGS = ("highway", "sac_scale", "name", "trail_visibility", "surface", "foot", "access")

# Walkable network for the routing fallback. The Swiss hiking network also runs on small roads,
# so minor roads are included with a cost penalty (see route_graph.py, DECISIONS.md).
NETWORK_HIGHWAYS = {
    "path", "footway", "track", "steps", "bridleway", "pedestrian",
    "living_street", "residential", "unclassified", "service", "cycleway",
    "tertiary", "tertiary_link", "secondary", "secondary_link",
}
NO_FOOT = {"no", "private"}


@dataclass
class OsmRelation:
    id: int
    tags: dict[str, str]
    members: list[tuple[str, int, str]]  # (type n/w/r, ref, role)
    version: int
    timestamp: str


@dataclass
class OsmWay:
    id: int
    nodes: list[int]
    coords: list[tuple[float, float]]
    tags: dict[str, str]


def pbf_checksum(path: Path = PBF_FILE) -> str:
    md5 = path.with_name(path.name + ".md5")
    if md5.exists():
        return md5.read_text().split()[0]
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            h.update(chunk)
    return h.hexdigest()


def pbf_timestamp(path: Path = PBF_FILE) -> str:
    """osmosis_replication_timestamp from the PBF header (data state of the extract)."""
    import osmium

    reader = osmium.io.Reader(str(path), osmium.osm.osm_entity_bits.NOTHING)
    try:
        return reader.header().get("osmosis_replication_timestamp", "")
    finally:
        reader.close()


def read_hiking_relations(path: Path = PBF_FILE) -> dict[int, OsmRelation]:
    import osmium

    rels: dict[int, OsmRelation] = {}
    fp = osmium.FileProcessor(str(path), osmium.osm.RELATION).with_filter(
        osmium.filter.TagFilter(("route", "hiking"), ("route", "foot"))
    )
    for r in fp:
        rels[r.id] = OsmRelation(
            id=r.id,
            tags={t.k: t.v for t in r.tags},
            members=[(m.type, m.ref, m.role) for m in r.members],
            version=r.version,
            timestamp=r.timestamp.strftime("%Y-%m-%dT%H:%M:%SZ"),
        )
    return rels


def _bbox_hit(coords: list[tuple[float, float]], boxes: list[tuple[float, float, float, float]]) -> bool:
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    w, s, e, n = min(xs), min(ys), max(xs), max(ys)
    return any(not (e < bw or w > be or n < bs or s > bn) for bw, bs, be, bn in boxes)


def read_ways(
    way_ids: set[int],
    boxes: list[tuple[float, float, float, float]],
    path: Path = PBF_FILE,
) -> dict[int, OsmWay]:
    """Ways listed in way_ids (any tags) plus walkable network ways touching any box."""
    import osmium

    ways: dict[int, OsmWay] = {}
    fp = (
        osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    )
    for w in fp:
        wanted = w.id in way_ids
        if not wanted:
            hw = w.tags.get("highway")
            if hw not in NETWORK_HIGHWAYS:
                continue
            if w.tags.get("foot") in NO_FOOT or (
                w.tags.get("access") in NO_FOOT and w.tags.get("foot") not in ("yes", "designated")
            ):
                continue
        try:
            coords = [(n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError:
            continue
        if len(coords) < 2:
            continue
        if not wanted and not _bbox_hit(coords, boxes):
            continue
        ways[w.id] = OsmWay(
            id=w.id,
            nodes=[n.ref for n in w.nodes],
            coords=[(round(x, 7), round(y, 7)) for x, y in coords],
            tags={k: w.tags[k] for k in KEEP_WAY_TAGS if k in w.tags},
        )
    return ways


# ---------------------------------------------------------------- cache


def _cache_path(kind: str, checksum: str, request: object) -> Path:
    key = hashlib.sha256(json.dumps(request, sort_keys=True).encode()).hexdigest()[:16]
    return OSM_DIR / f"{kind}_{checksum[:12]}_{key}.json.gz"


def _load(path: Path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return json.load(f)


def _save(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"))


def cached_relations(checksum: str) -> dict[int, OsmRelation]:
    path = _cache_path("relations", checksum, "route=hiking|foot")
    if path.exists():
        raw = _load(path)
    else:
        t0 = time.time()
        rels = read_hiking_relations()
        raw = [r.__dict__ for r in rels.values()]
        _save(path, raw)
        print(f"  pass 1: {len(raw)} relations in {time.time() - t0:.0f}s")
    return {
        r["id"]: OsmRelation(
            id=r["id"], tags=r["tags"], members=[tuple(m) for m in r["members"]],
            version=r["version"], timestamp=r["timestamp"],
        )
        for r in raw
    }


def cached_ways(
    checksum: str, way_ids: Iterable[int], boxes: list[tuple[float, float, float, float]]
) -> dict[int, OsmWay]:
    ids = sorted(set(way_ids))
    req = {"ids": ids, "boxes": [list(b) for b in boxes]}
    path = _cache_path("ways", checksum, req)
    if path.exists():
        raw = _load(path)
    else:
        t0 = time.time()
        ways = read_ways(set(ids), boxes)
        raw = [w.__dict__ for w in ways.values()]
        _save(path, raw)
        print(f"  pass 2: {len(raw)} ways in {time.time() - t0:.0f}s")
    return {
        w["id"]: OsmWay(
            id=w["id"], nodes=w["nodes"], coords=[tuple(c) for c in w["coords"]], tags=w["tags"]
        )
        for w in raw
    }
