"""Load and validate the seed list (search hints only)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .config import SEED_FILE

TYPES = {"loop", "one-way", "out-and-back"}
SAC = {"T1", "T2", "T3", "T4", "T5", "T6"}


@dataclass(frozen=True)
class Seed:
    id: str
    name: str
    region: str
    start: str
    end: str
    osm_name: str
    type_hint: str
    sac_hint: str
    via: tuple[str, ...] = field(default_factory=tuple)
    osm_relation: int | None = None  # editorial pin after manual review (see report)
    why: str | None = None  # short reason for the recommendation (German)
    source_url: str | None = None  # public source naming it a recommended/classic hike

    @property
    def name_re(self) -> re.Pattern[str]:
        return re.compile(self.osm_name, re.IGNORECASE)


def load_seeds(path: Path | None = None) -> list[Seed]:
    """Curated seeds: seed_routes.yaml plus seed_routes_more.yaml (if present), or one given file."""
    paths = [path] if path else [SEED_FILE, SEED_FILE.with_name("seed_routes_more.yaml")]
    raw = []
    for p in paths:
        if p.exists():
            raw += yaml.safe_load(p.read_text(encoding="utf-8"))["routes"]
    seeds: list[Seed] = []
    seen: set[str] = set()
    for r in raw:
        if r["id"] in seen:
            raise ValueError(f"duplicate seed id {r['id']}")
        seen.add(r["id"])
        if not re.fullmatch(r"[a-z0-9-]+", r["id"]):
            raise ValueError(f"bad id {r['id']}")
        if r["type_hint"] not in TYPES or r["sac_hint"] not in SAC:
            raise ValueError(f"bad type/sac hint in {r['id']}")
        re.compile(r["osm_name"])
        seeds.append(
            Seed(
                id=r["id"], name=r["name"], region=r["region"], start=r["start"], end=r["end"],
                osm_name=r["osm_name"], type_hint=r["type_hint"], sac_hint=r["sac_hint"],
                via=tuple(r.get("via") or ()),
                osm_relation=r.get("osm_relation"),
                why=r.get("why"),
                source_url=r.get("source_url"),
            )
        )
    return seeds
