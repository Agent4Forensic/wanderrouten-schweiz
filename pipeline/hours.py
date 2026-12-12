"""Opening hours of huts and restaurants/cafés: add the OSM tags to the POIs already in the tracks.

Source: the same Geofabrik extract as everything else (``pipeline/cache/osm``), read once with
pyosmium; the POIs are matched by their OSM object (``node/123`` / ``way/456`` from the ``osm``
link every POI carries). Only tags that are set in OSM are copied, nothing is derived or guessed:

* ``opening_hours`` and ``opening_hours:kitchen`` (evaluated in the app, see src/logic/openinghours.ts)
* ``seasonal`` and ``check_date:opening_hours`` (when OSM users last checked the hours)
* ``phone`` / ``contact:phone`` and ``website`` / ``contact:website`` (to ask the business)

Only the ``tags`` of POIs of the kinds hut and food are touched; geometry, ``snapped``, profile and
all other properties of ``data/tracks/*.geojson`` stay byte-for-byte as they were.

Run: ``python -m pipeline.hours`` (≈ 1–2 min for the extract pass; ``--dry`` only counts).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Iterable
from pathlib import Path

from .config import PBF_FILE, TRACKS

HOURS_KINDS = ("hut", "food")
HOURS_TAGS = (
    "opening_hours", "opening_hours:kitchen", "seasonal", "check_date:opening_hours",
    "phone", "contact:phone", "website", "contact:website",
)
_OSM_RE = re.compile(r"^https://www\.openstreetmap\.org/(node|way)/(\d+)$")


def poi_key(osm_url: str | None) -> str | None:
    """``node/123`` / ``way/456`` from a POI's OSM link, None for anything else."""
    m = _OSM_RE.match(osm_url or "")
    return f"{m.group(1)}/{m.group(2)}" if m else None


def wanted_keys(files: Iterable[Path]) -> set[str]:
    """OSM objects of all hut/food POIs in the track files."""
    keys: set[str] = set()
    for f in files:
        for feat in json.loads(f.read_text(encoding="utf-8"))["features"]:
            for p in feat["properties"].get("pois", []):
                k = poi_key(p.get("osm"))
                if k and p.get("kind") in HOURS_KINDS:
                    keys.add(k)
    return keys


def read_hours_tags(wanted: set[str], pbf: Path = PBF_FILE) -> dict[str, dict[str, str]]:
    """``{"node/1": {"opening_hours": …}}`` for the wanted objects that carry any of HOURS_TAGS."""
    import osmium

    filt = osmium.filter.TagFilter(
        ("tourism", "alpine_hut"), ("tourism", "wilderness_hut"),
        ("amenity", "restaurant"), ("amenity", "cafe"), ("amenity", "biergarten"),
    )
    fp = osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY).with_filter(filt)
    out: dict[str, dict[str, str]] = {}
    for obj in fp:
        key = f"{'node' if obj.is_node() else 'way'}/{obj.id}"
        if key not in wanted:
            continue
        tags = {t.k: t.v for t in obj.tags}
        sel = {k: tags[k] for k in HOURS_TAGS if k in tags}
        if sel:
            out[key] = sel
    return out


def patch_pois(pois: list[dict], table: dict[str, dict[str, str]]) -> int:
    """Add the hours tags to hut/food POIs in place; returns how many POIs changed."""
    changed = 0
    for p in pois:
        if p.get("kind") not in HOURS_KINDS:
            continue
        add = table.get(poi_key(p.get("osm")) or "", {})
        tags = p.setdefault("tags", {})
        new = {k: v for k, v in add.items() if tags.get(k) != v}
        if new:
            tags.update(new)
            changed += 1
    return changed


def patch_track_text(text: str, table: dict[str, dict[str, str]]) -> tuple[str, int]:
    """Patched file text and number of changed POIs; the text is only re-serialised if needed."""
    doc = json.loads(text)
    n = sum(patch_pois(f["properties"].get("pois", []), table) for f in doc["features"])
    if n == 0:
        return text, 0
    return json.dumps(doc, ensure_ascii=False), n


def summary(files: Iterable[Path]) -> dict[str, int]:
    """Counts over the track files (POIs counted per route, as shown in the app)."""
    c = {"hut": 0, "food": 0, "hut_oh": 0, "food_oh": 0, "hut_phone_web": 0, "food_phone_web": 0}
    for f in files:
        for feat in json.loads(f.read_text(encoding="utf-8"))["features"]:
            for p in feat["properties"].get("pois", []):
                k = p.get("kind")
                if k not in HOURS_KINDS:
                    continue
                t = p.get("tags", {})
                c[k] += 1
                c[f"{k}_oh"] += "opening_hours" in t
                c[f"{k}_phone_web"] += any(x in t for x in ("phone", "contact:phone", "website", "contact:website"))
    return c


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry", action="store_true", help="count only, write nothing")
    args = ap.parse_args(argv)
    files = sorted(TRACKS.glob("*.geojson"))
    wanted = wanted_keys(files)
    print(f"{len(files)} Tracks, {len(wanted)} Hütten/Gastro-Objekte")
    table = read_hours_tags(wanted)
    print(f"{len(table)} davon mit Öffnungszeiten-/Kontakt-Tags im Auszug")
    changed_pois = changed_files = 0
    for f in files:
        text = f.read_text(encoding="utf-8")
        new, n = patch_track_text(text, table)
        if n:
            changed_pois += n
            changed_files += 1
            if not args.dry:
                f.write_text(new, encoding="utf-8")
    print(f"{changed_pois} POI-Einträge in {changed_files} Dateien ergänzt{' (Trockenlauf)' if args.dry else ''}")
    print(summary(files))
    return 0


if __name__ == "__main__":
    sys.exit(main())
