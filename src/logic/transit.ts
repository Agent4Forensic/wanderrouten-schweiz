/**
 * Rough reach by public transport: how far (straight line) you get in a given travel time.
 * Rule of thumb, NOT a timetable: ~10 min to get going (walk, wait), then on average ~40 km/h
 * straight-line progress incl. changes (Bern–Zürich 95 km in ~1 h by IC, Bern–Noiraigue 50 km in
 * 1 h 10 with one change, mountain valleys slower). The exact connection is shown per route.
 */
export const TRANSIT_MINUTES = [30, 60, 90, 120, 180] as const;
const START_MIN = 10;
const KM_PER_MIN = 40 / 60;

export function transitKm(minutes: number): number {
  return Math.max(1, Math.round((minutes - START_MIN) * KM_PER_MIN));
}

/** travel time preset whose radius equals `km`, if any */
export function transitPresetFor(km: number): number | null {
  return TRANSIT_MINUTES.find((m) => transitKm(m) === km) ?? null;
}
