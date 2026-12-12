"""Resolve place names to WGS84 points via the swisstopo SearchServer (swissNAMES3D gazetteer).

Seed place syntax: ``"Name"`` or ``"Kind: Name"``. ``Kind`` must match the start of the swisstopo
label, e.g. ``"Gipfel: Klingenstock"`` → "Gipfel Klingenstock (SZ) - Morschach",
``"See: Bachsee"``, ``"Ort: Kandersteg"``, ``"Pass: Hohtürli"``.

The search is fuzzy (``Bachalpsee`` returns "Jaggisbachau"), so a hit is only accepted if the
label contains the searched name. Infrastructure objects are skipped.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from .config import SEARCH_URL
from .geo import dist_m
from .http_cache import cached_get_json

ORIGIN_RANK = {"gazetteer": 0, "haltestellen": 1, "gg25": 2, "zipcode": 3}
SKIP_LABEL_PREFIX = (
    "Abwasserreinigungsareal", "Strasse", "Verladestation", "Grossregion",
    "Schul- und Hochschulareal", "Campingplatzareal", "Kehrichtverbrennungsareal",
)
RANK_PENALTY_M = 500.0  # one place lower in the hit list costs as much as 500 m of spread


@dataclass(frozen=True)
class Place:
    query: str
    label: str
    lat: float
    lon: float
    origin: str
    retrieved: str
    url: str


def _clean(label: str) -> str:
    return re.sub(r"<[^>]+>", "", label).strip()


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(ch for ch in t if not unicodedata.combining(ch))
    t = re.sub(r"\bsaint(e)?\b", "st", t)
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def parse_query(q: str) -> tuple[str | None, str]:
    if ":" in q:
        kind, name = q.split(":", 1)
        return kind.strip(), name.strip()
    return None, q.strip()


def label_matches(label: str, name: str, kind: str | None) -> bool:
    if any(label.startswith(p) for p in SKIP_LABEL_PREFIX):
        return False
    if kind and not label.startswith(kind + " "):
        return False
    # Only the object part counts ("Ort Varusch (GR) - S-chanf" must not match "S-chanf").
    obj = label.split(" (")[0]
    return f" {norm(name)} " in f" {norm(obj)} "


def candidates(query: str) -> list[Place]:
    """Accepted search hits, best origin first (server order within an origin)."""
    kind, name = parse_query(query)
    params = {"searchText": name, "type": "locations", "sr": "4326", "limit": 30}
    body, retrieved = cached_get_json(SEARCH_URL, params)
    ranked = sorted(
        enumerate(body.get("results", [])),
        key=lambda ir: (ORIGIN_RANK.get(ir[1]["attrs"].get("origin", ""), 9), ir[0]),
    )
    out = []
    for _, hit in ranked:
        a = hit["attrs"]
        if a.get("origin") not in ORIGIN_RANK:
            continue
        label = _clean(a["label"])
        if not label_matches(label, name, kind):
            continue
        out.append(
            Place(
                query=query, label=label, lat=float(a["lat"]), lon=float(a["lon"]),
                origin=a.get("origin", ""), retrieved=retrieved,
                url=f"{SEARCH_URL}?searchText={name}&type=locations",
            )
        )
    return out


def choose_combo(cands: list[list[Place]]) -> list[Place | None]:
    """Pick one hit per query so the places lie close together, preferring top-ranked hits.

    Every hit of the first query is tried as anchor; each other query takes the hit minimising
    distance to the anchor + rank penalty. The cheapest total wins.
    """
    if not cands or not cands[0]:
        return [None] + [c[0] if c else None for c in cands[1:]]
    best: tuple[float, list[Place | None]] | None = None
    for ai, anchor in enumerate(cands[0]):
        a = (anchor.lon, anchor.lat)
        combo: list[Place | None] = [anchor]
        total = ai * RANK_PENALTY_M
        for c in cands[1:]:
            if not c:
                combo.append(None)
                continue
            j, near = min(
                enumerate(c),
                key=lambda jp: dist_m(a, (jp[1].lon, jp[1].lat)) + jp[0] * RANK_PENALTY_M,
            )
            total += dist_m(a, (near.lon, near.lat)) + j * RANK_PENALTY_M
            combo.append(near)
        if best is None or total < best[0]:
            best = (total, combo)
    assert best is not None
    return best[1]


def resolve_together(queries: list[str]) -> list[Place | None]:
    return choose_combo([candidates(q) for q in queries])
