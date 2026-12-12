"""OSM ``sac_scale`` → SAC hiking grade (T1–T6), see https://wiki.openstreetmap.org/wiki/Key:sac_scale."""

from __future__ import annotations

from collections.abc import Iterable

OSM_TO_SAC = {
    "hiking": "T1",
    "mountain_hiking": "T2",
    "demanding_mountain_hiking": "T3",
    "alpine_hiking": "T4",
    "demanding_alpine_hiking": "T5",
    "difficult_alpine_hiking": "T6",
}
ORDER = ["T1", "T2", "T3", "T4", "T5", "T6"]


def sac_of(tag: str | None) -> str | None:
    return OSM_TO_SAC.get((tag or "").strip())


def max_grade(grades: Iterable[str | None]) -> str | None:
    known = [g for g in grades if g]
    return max(known, key=ORDER.index) if known else None
