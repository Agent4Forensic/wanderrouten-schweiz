"""Season and family suitability as transparent estimates (rule of thumb, NOT official data).

Decision Jan 2026-12-12: "immer automatisch die Saison mitprüfen". No open source publishes
seasons per route, so the app derives an *estimated* season from the route's highest point
(swisstopo height model) and marks it as "Schätzung" (DECISIONS.md 39). Snow, avalanche danger
and lift operating seasons vary from year to year: the UI always points to official sources.
"""

from __future__ import annotations

RULE_NOTE = "Schätzung nach höchstem Punkt (eigene Faustregel, siehe DECISIONS.md) – Schneelage vor Ort prüfen"
FAMILY_NOTE = (
    "Schätzung: SAC T1/T2, Gehzeit ≤ 3 h, Auf- und Abstieg je ≤ 500 m, kein Grat/T3+ "
    "(eigene Faustregel, siehe DECISIONS.md)"
)

# (max. high point in m, first month, last month) – first matching row wins.
SEASON_BY_HIGH_POINT: list[tuple[float, int, int]] = [
    (1000, 1, 12),   # lowlands, Jura foothills: usually walkable all year
    (1500, 4, 11),   # pre-Alps, Jura heights
    (2000, 6, 10),   # lower alpine pastures
    (2500, 7, 10),   # alpine (snowfields into July)
    (99999, 7, 9),   # high alpine
]


def estimate_season(high_point_m: float | None) -> dict | None:
    if high_point_m is None:
        return None
    for limit, a, b in SEASON_BY_HIGH_POINT:
        if high_point_m <= limit:
            return {"from": a, "to": b}
    return None


def estimate_family(
    sac: str | None, duration_h: float | None, ascent_m: float | None, descent_m: float | None
) -> bool | None:
    if sac is None or duration_h is None or ascent_m is None or descent_m is None:
        return None
    return sac in ("T1", "T2") and duration_h <= 3.0 and ascent_m <= 500 and descent_m <= 500
