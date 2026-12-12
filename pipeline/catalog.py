"""Catalogue import: every suitable hiking relation in Switzerland, in addition to the curated seeds.

Tiers (field ``tier``):
  empfohlen     curated seeds (pipeline/seed_routes*.yaml) – editorial selection with sources
  schweizmobil  OSM relations of the official signposted network "Wanderland Schweiz"/SchweizMobil
                (operator/website mentions Wanderland or SchweizMobil): national, regional, local
  osm           other named hiking relations (network nwn/rwn/lwn/iwn) inside Switzerland

Acceptance (all tiers from OSM): type=route, assembled main route 2–45 km (tier osm: 4–45 km), gaps ≤ max(300 m, 5 %),
≥ 80 % of the track inside Switzerland (swisstopo canton polygons). Near-duplicates (same ends within
300 m and length ±10 %) are dropped, keeping the higher tier. Relations already used by a curated
route are skipped.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from . import osm_extract
from .assemble import Assembled, assemble, member_way_ids
from .cantons import canton_at
from .geo import Coord, dist_m, line_length_m
from .osm_extract import OsmRelation

MIN_LEN_M = 2_000
MIN_LEN_OSM_M = 4_000  # tier osm: shorter relations are mostly signpost-to-signpost segments
MAX_LEN_M = 45_000
GAP_ABS_M = 300.0
GAP_SHARE = 0.05
MIN_CH_SHARE = 0.8
DUP_END_M = 300.0
DUP_LEN = 0.10
NETWORKS = {"nwn", "rwn", "lwn", "iwn"}
TIER_RANK = {"empfohlen": 0, "schweizmobil": 1, "osm": 2}


def tier_of(tags: dict[str, str]) -> str | None:
    if tags.get("type") != "route" or tags.get("route") not in ("hiking", "foot"):
        return None
    blob = " ".join(tags.get(k, "") for k in ("operator", "website", "url", "network:type")).lower()
    if "wanderland" in blob or "schweizmobil" in blob:
        return "schweizmobil"
    if tags.get("network") in NETWORKS and (tags.get("name") or tags.get("name:de")):
        return "osm"
    return None


def display_name(tags: dict[str, str]) -> str:
    name = tags.get("name:de") or tags.get("name") or ""
    ref = tags.get("ref")
    if not name and ref:
        name = f"Route {ref}"
    fr, to = tags.get("from"), tags.get("to")
    # stage relations often share one name ("Trans Swiss Trail"): add the stage ends
    stage = tags.get("stage") or tags.get("description", "")
    if fr and to and fr not in name and to not in name:
        name = f"{name}: {fr} – {to}" if name else f"{fr} – {to}"
    elif stage and re.match(r"(?i)^(etappe|stage|étape|tappa)?\s*\d+", stage) and stage not in name:
        name = f"{name} ({stage})"
    return name.strip() or "Wanderroute"


def slug(text: str) -> str:
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:48].strip("-")


@dataclass
class CatalogItem:
    rel: OsmRelation
    tier: str
    asm: Assembled
    length_m: float
    ch_share: float

    @property
    def coords(self) -> list[Coord]:
        return self.asm.coords

    @property
    def id(self) -> str:
        return f"{slug(display_name(self.rel.tags))}-r{self.rel.id}"


def ch_share(coords: list[Coord], samples: int = 25) -> float:
    if not coords:
        return 0.0
    step = max(1, len(coords) // samples)
    pts = coords[::step] + [coords[-1]]
    return sum(1 for p in pts if canton_at(p)) / len(pts)


def select(
    rels: dict[int, OsmRelation], ways: dict, skip_ids: set[int], log=print
) -> tuple[list[CatalogItem], dict[str, int]]:
    stats: dict[str, int] = {}

    def count(k: str) -> None:
        stats[k] = stats.get(k, 0) + 1

    items: list[CatalogItem] = []
    for rel in rels.values():
        tier = tier_of(rel.tags)
        if tier is None:
            continue
        count(f"kandidat_{tier}")
        if rel.id in skip_ids:
            count("bereits_kuratiert")
            continue
        asm = assemble(rel, rels, ways, None)
        if not asm.segments:
            count("ohne_geometrie")
            continue
        length = sum(line_length_m(s) for s in asm.segments)
        if not (MIN_LEN_M if tier == "schweizmobil" else MIN_LEN_OSM_M) <= length <= MAX_LEN_M:
            count("laenge_ausserhalb")
            continue
        gaps = sum(asm.gaps_m)
        if gaps > max(GAP_ABS_M, GAP_SHARE * length):
            count("luecken")
            continue
        share = ch_share(asm.coords)
        if share < MIN_CH_SHARE:
            count("ausserhalb_schweiz")
            continue
        items.append(CatalogItem(rel, tier, asm, length, share))
    items.sort(key=lambda it: (TIER_RANK[it.tier], -it.length_m))
    kept: list[CatalogItem] = []
    grid: dict[tuple[int, int], list[CatalogItem]] = {}

    def cell(p: Coord) -> tuple[int, int]:
        return (int(p[0] * 200), int(p[1] * 300))  # ~400 m cells

    for it in items:
        a, b = it.coords[0], it.coords[-1]
        dup = False
        cx, cy = cell(a)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for o in grid.get((cx + dx, cy + dy), []):
                    oa, ob = o.coords[0], o.coords[-1]
                    same = (dist_m(a, oa) < DUP_END_M and dist_m(b, ob) < DUP_END_M) or (
                        dist_m(a, ob) < DUP_END_M and dist_m(b, oa) < DUP_END_M
                    )
                    if same and abs(o.length_m - it.length_m) <= DUP_LEN * o.length_m:
                        dup = True
        if dup:
            count("duplikat")
            continue
        grid.setdefault(cell(a), []).append(it)
        grid.setdefault(cell(b), []).append(it)
        kept.append(it)
        count(f"aufgenommen_{it.tier}")
    return kept, stats


def all_member_ways(rels: dict[int, OsmRelation]) -> set[int]:
    ids: set[int] = set()
    for rel in rels.values():
        if tier_of(rel.tags):
            ids.update(member_way_ids(rel, rels))
    return ids


def load(checksum: str, log=print):
    rels = osm_extract.cached_relations(checksum)
    ids = all_member_ways(rels)
    log(f"  Katalog: {len(ids)} Wege aus den Relationen")
    ways = osm_extract.cached_ways(checksum, ids, [])
    return rels, ways


# ---------------------------------------------------------------- selection of the top routes

MAX_ROUTES = 1000  # Jan 2026-12-12: "nur die absoluten Spitzen … bis maximal 1000 Stück"
MIN_PER_REGION = 25  # keep every region represented before filling up by score


def score_route(r: dict) -> float:
    """Selection score 0–100 from sourced/computed signals only (no ratings exist in open data):
    tier, network level, Wikidata entry, viewpoints/peaks along the way, altitude and relief,
    public transport at start/end and a day-hike length. Documented in DECISIONS.md (46)."""
    if r.get("distance_km") is None:
        return 0.0
    pc = r.get("poi_counts") or {}
    s = 0.0
    s += {"empfohlen": 30, "schweizmobil": 12, "osm": 0}[r["tier"]]
    s += {"nwn": 6, "rwn": 5, "iwn": 3, "lwn": 2}.get(r.get("network") or "", 0)
    s += 10 if r.get("wikidata") else 0
    s += min((pc.get("viewpoint", 0) + pc.get("peak", 0)), 5) * 3
    hi = r.get("high_point_m") or 0
    s += 10 if hi >= 2000 else 7 if hi >= 1500 else 4 if hi >= 1000 else 0
    relief = (r.get("high_point_m") or 0) - (r.get("low_point_m") or 0)
    s += 6 if relief >= 800 else 4 if relief >= 400 else 2 if relief >= 150 else 0
    s += 5 if r.get("pt_start") else 0
    s += 3 if r.get("pt_end") else 0
    km = r["distance_km"]
    s += 8 if 6 <= km <= 22 else 4 if 4 <= km <= 30 else 0
    s += 2 if pc.get("hut") or pc.get("food") else 0
    s += 1 if r.get("sac") else 0
    return round(min(s, 100.0), 1)


def select_top(routes: list[dict], max_routes: int = MAX_ROUTES) -> tuple[list[dict], dict]:
    """All curated routes, then the best catalogue routes by score with a minimum per region."""
    for r in routes:
        r["score"] = score_route(r)
    curated = [r for r in routes if r["tier"] == "empfohlen"]
    rest = sorted((r for r in routes if r["tier"] != "empfohlen" and r.get("track")),
                  key=lambda r: -r["score"])
    room = max(0, max_routes - len(curated))
    chosen: list[dict] = []
    ids: set[str] = set()
    per_region: dict[str, int] = {}
    for r in curated:
        per_region[r["region"]] = per_region.get(r["region"], 0) + 1
    # pass 1: regional minimum (regions outside CH excluded)
    for r in rest:
        reg = r["region"]
        if reg != "Ausland/Grenze" and per_region.get(reg, 0) < MIN_PER_REGION and len(chosen) < room:
            chosen.append(r)
            ids.add(r["id"])
            per_region[reg] = per_region.get(reg, 0) + 1
    # pass 2: fill by score
    for r in rest:
        if len(chosen) >= room:
            break
        if r["id"] not in ids:
            chosen.append(r)
            ids.add(r["id"])
    out = curated + chosen
    cutoff = min((r["score"] for r in chosen), default=0)
    return out, {"ausgewaehlt": len(out), "kandidaten": len(routes), "score_min": cutoff}
