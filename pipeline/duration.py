"""Walking time after the Swiss hiking-time formula (Schweizer Wanderwege / SchweizMobil variant).

Sources (retrieved 2026-12-12):
* ASTRA/Schweizer Wanderwege, Handbuch „Signalisation Wanderwege“ (Vollzugshilfe Langsamverkehr
  Nr. 6, 2013), §3.1.2: times are based on 4.2 km/h on level ground; a uniform formula of the
  Schweizer Wanderwege accounts for slope; computed per GIS on the height model; §2.1.3: signpost
  times rounded to 5 min (from 3 h: x h 05 / x h 55 rounded to the full hour).
  https://swisshiking.ch/de/media/download/d2b3e6921c5476fccc67b4c0f66771f169539373
* The coefficients are published only as code by swisstopo/geo.admin, labelled
  "Constants of the formula (Schweizmobil)":
  https://github.com/geoadmin/web-mapviewer/blob/develop/packages/geoadmin-elevation-profile/src/utils.ts
  (function hikingTime) and service-alti statistics/hikingtime.js.

Formula: per profile segment, slope s = Δh·10 / horizontal distance (tenths, i.e. s=1 ↔ 10 %);
minutes per km = Σ c_i·s^i for -4 < s < 4 (±40 %), else 17·s (uphill) or -9·s (downhill).
At s=0: 14.271 min/km ≈ 4.2 km/h, matching the handbook. Segment time = dist[m]/1000 · min/km.
Like service-alti, all segments are counted.

Check of the coefficients: with ``-1.4026e-6`` for s^15 the polynomial meets the linear
branches at ±40 % (66.8 vs 68 min/km, 36.4 vs 36 min/km); the handbook's diagram (Anhang p. 66,
© 1986 Schweizer Wanderwege) gives the same times, e.g. 1000 m with +100 m → 20 min.

Own choice (DECISIONS Nr. 109, replaces the 50-m segments of Nr. 22): the profile (10 m samples,
bridges/tunnels bridged, unsmoothed) is aggregated to segments of ``SEGMENT_M`` = 20 m before
applying the formula. Checked against 186 operator times (SchweizMobil via OSM): median −2 %,
half within ±5 % (50 m on smoothed heights: median −7 %). Much shorter segments would turn
height-model noise into extra time (the polynomial is convex).
"""

from __future__ import annotations

SOURCE_URL = (
    "https://github.com/geoadmin/web-mapviewer/blob/develop/packages/"
    "geoadmin-elevation-profile/src/utils.ts"
)
SOURCE_RETRIEVED = "2026-12-12"
SOURCE_NOTE = (
    "berechnet mit der Wanderzeit-Formel von SchweizMobil/Schweizer Wanderwege "
    "(4,2 km/h in der Ebene, Steigungspolynom; Koeffizienten aus dem swisstopo-Code), "
    "Abschnitte von 20 m, ohne Pausen; Wegweiser-Rundung auf 5 min erst in der Anzeige"
)

C = (
    14.271, 3.6991, 2.5922, -1.4384, 0.32105, 0.81542, -0.090261, -0.20757, 0.010192,
    0.028588, -0.00057466, -0.0021842, 1.5176e-5, 8.6894e-5, -1.3584e-7, -1.4026e-6,
)
SEGMENT_M = 20.0


def minutes_per_km(s: float) -> float:
    """s = slope in tenths (Δh·10/d)."""
    if -4 < s < 4:
        return sum(c * s**i for i, c in enumerate(C))
    return 17 * s if s > 0 else -9 * s


def segment_minutes(d_m: float, dz_m: float) -> float:
    if d_m <= 0:
        return 0.0
    return d_m / 1000 * minutes_per_km(dz_m * 10 / d_m)


def hiking_time_h(dist_m: list[float], ele_m: list[float], segment_m: float = SEGMENT_M) -> float:
    """Walking time in hours along a profile (cumulative horizontal distances, heights)."""
    if len(dist_m) < 2:
        return 0.0
    minutes = 0.0
    i0 = 0
    for i in range(1, len(dist_m)):
        if dist_m[i] - dist_m[i0] >= segment_m or i == len(dist_m) - 1:
            minutes += segment_minutes(dist_m[i] - dist_m[i0], ele_m[i] - ele_m[i0])
            i0 = i
    return minutes / 60


def signpost_minutes(hours: float) -> int:
    """Rounding of signpost times (Handbuch §2.1.3): 5 min; from 3 h, x:05 / x:55 → full hour."""
    m = int(5 * round(hours * 60 / 5))
    if m >= 180 and m % 60 in (5, 55):
        m = 60 * round(m / 60)
    return m
