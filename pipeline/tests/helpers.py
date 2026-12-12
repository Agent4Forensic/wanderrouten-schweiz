from pipeline.osm_extract import OsmRelation, OsmWay

# ~111 m per 0.001° latitude; lon at 46.5° N: ~76.5 m per 0.001°.
BASE = (7.5, 46.5)


def pt(i: float, j: float = 0.0) -> tuple[float, float]:
    """Point i*0.001° east and j*0.001° north of BASE."""
    return (round(BASE[0] + i * 0.001, 7), round(BASE[1] + j * 0.001, 7))


def way(wid: int, nodes: list[int], coords: list[tuple[float, float]], **tags: str) -> OsmWay:
    return OsmWay(id=wid, nodes=nodes, coords=coords, tags=dict(tags) or {"highway": "path"})


def rel(rid: int, members: list[tuple[str, int, str]], **tags: str) -> OsmRelation:
    return OsmRelation(id=rid, tags=dict(tags), members=members, version=1, timestamp="2026-01-01T00:00:00Z")


def straight_ways(n: int, start_node: int = 1, start_way: int = 100) -> dict[int, OsmWay]:
    """n consecutive ways along latitude BASE, each 1 km long (≈13 steps of 0.001°)."""
    ways = {}
    node = start_node
    x = 0.0
    for k in range(n):
        nodes = [node, node + 1]
        coords = [pt(x), pt(x + 13)]
        ways[start_way + k] = way(start_way + k, nodes, coords)
        node += 1
        x += 13
    return ways
