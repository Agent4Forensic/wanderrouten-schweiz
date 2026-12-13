/**
 * "Beste Route" among the planner's variants (Jan, 2026-12-13): automatically take the best of
 * alles zu Fuss / hinauf / hinunter / beides mit Bahn. Best = least total effort in minutes:
 * walking time + a surcharge for steep walking + the rides (ride time and waiting) + a surcharge for
 * a start or end without good bus and train connection. Pure logic, tests in tests/best.test.ts.
 */
import type { SimpleProfile } from "./stats";

/** grade from which walking counts as steep / very steep (rise per horizontal distance) */
export const STEEP = 0.25;
export const VERY_STEEP = 0.4;
/** surcharge per km of steep / very steep walking, in minutes (on top of the walking time) */
export const STEEP_MIN_PER_KM = 20;
export const VERY_STEEP_MIN_PER_KM = 45;
/** grade window along the profile, m (short steps are not a steep path) */
export const GRADE_WINDOW_M = 50;
/** per ride: waiting and boarding, and the ride time when none is known, minutes */
export const RIDE_WAIT_MIN = 10;
export const RIDE_UNKNOWN_MIN = 10;

export interface Steepness {
  /** km with grade ≥ STEEP (very steep included) */
  steepKm: number;
  /** km with grade ≥ VERY_STEEP */
  veryKm: number;
  /** steepest grade over GRADE_WINDOW_M, 0..; null for a profile without heights */
  maxGrade: number | null;
}

/** Steep parts of a walked profile (both directions count: steep down is as hard on the knees). */
export function steepness(p: SimpleProfile, windowM = GRADE_WINDOW_M): Steepness {
  let steep = 0;
  let very = 0;
  let max: number | null = null;
  const n = p.d.length;
  let j = 0;
  for (let i = 0; i < n - 1; i++) {
    // window [i, j] of at least windowM (or the rest of the profile)
    if (j < i + 1) j = i + 1;
    while (j < n - 1 && p.d[j] - p.d[i] < windowM) j++;
    const run = p.d[j] - p.d[i];
    const step = p.d[i + 1] - p.d[i];
    if (!(run > 0) || !(step > 0) || !Number.isFinite(p.z[i]) || !Number.isFinite(p.z[j])) continue;
    const g = Math.abs(p.z[j] - p.z[i]) / run;
    if (max == null || g > max) max = g;
    if (g >= STEEP) steep += step;
    if (g >= VERY_STEEP) very += step;
  }
  return { steepKm: steep / 1000, veryKm: very / 1000, maxGrade: max };
}

export function addSteepness(parts: Steepness[]): Steepness {
  return parts.reduce<Steepness>(
    (s, x) => ({
      steepKm: s.steepKm + x.steepKm,
      veryKm: s.veryKm + x.veryKm,
      maxGrade:
        s.maxGrade == null
          ? x.maxGrade
          : x.maxGrade == null
            ? s.maxGrade
            : Math.max(s.maxGrade, x.maxGrade),
    }),
    { steepKm: 0, veryKm: 0, maxGrade: null },
  );
}

/* ---------- bus and train ---------- */

/** stops this close count for the start / end (walk to the stop, m) */
export const ACCESS_M = 600;

export type AccessLevel = "good" | "ok" | "poor" | "none" | "unknown";

export interface Access {
  level: AccessLevel;
  /** distinct lines at the stops within ACCESS_M */
  lines: number;
  /** a train, metro or boat stops there */
  rail: boolean;
  /** nearest stop, m; null if none */
  nearestM: number | null;
  /** nearest stop's name */
  stop: string | null;
}

/** surcharge in minutes for a start or end by its connection */
export const ACCESS_PENALTY: Record<AccessLevel, number> = {
  good: 0,
  ok: 15,
  poor: 40,
  none: 90,
  unknown: 0,
};

/**
 * Level from the stops near a point: good = train/boat or ≥ 3 lines, ok = 2 lines, poor = 1 line,
 * none = no stop within ACCESS_M. (Lines, not departures: the local timetable data has the lines
 * of each stop, not their frequency – a line with 2 buses a day counts like one every 10 min.)
 */
export function accessLevel(
  near: { distM: number; name: string; lines: string[]; rail: boolean }[],
): Access {
  if (!near.length) return { level: "none", lines: 0, rail: false, nearestM: null, stop: null };
  const lines = new Set(near.flatMap((s) => s.lines)).size;
  const rail = near.some((s) => s.rail);
  const level: AccessLevel = rail || lines >= 3 ? "good" : lines === 2 ? "ok" : "poor";
  return { level, lines, rail, nearestM: Math.round(near[0].distM), stop: near[0].name };
}

export const ACCESS_LABEL: Record<AccessLevel, string> = {
  good: "gut",
  ok: "mittel",
  poor: "schwach",
  none: "keine Haltestelle in der Nähe",
  unknown: "ungeprüft",
};

/* ---------- score ---------- */

export interface VariantFacts {
  walkMin: number;
  steep: Steepness;
  /** ride times in minutes, null = not known */
  rides: (number | null)[];
  start: Access;
  end: Access;
}

export interface Score {
  /** total effort, minutes (lower = better) */
  total: number;
  parts: { walk: number; steep: number; rides: number; access: number };
}

export function scoreVariant(f: VariantFacts): Score {
  const steep =
    (f.steep.steepKm - f.steep.veryKm) * STEEP_MIN_PER_KM + f.steep.veryKm * VERY_STEEP_MIN_PER_KM;
  const rides = f.rides.reduce<number>((s, m) => s + (m ?? RIDE_UNKNOWN_MIN) + RIDE_WAIT_MIN, 0);
  const access = ACCESS_PENALTY[f.start.level] + ACCESS_PENALTY[f.end.level];
  return {
    total: f.walkMin + steep + rides + access,
    parts: { walk: f.walkMin, steep, rides, access },
  };
}

/** Index of the best variant (lowest total; on a tie the earlier one); -1 if none is scored. */
export function bestIndex(scores: (Score | null)[]): number {
  let best = -1;
  for (let i = 0; i < scores.length; i++) {
    const s = scores[i];
    if (s && (best < 0 || s.total < scores[best]!.total - 0.5)) best = i;
  }
  return best;
}

/** Short reasons why `best` beats the others, for the card ("spart 1 h 20 Gehzeit, weniger steil"). */
export function bestReasons(best: Score, others: Score[], fmtMin: (m: number) => string): string[] {
  if (!others.length) return [];
  const minOf = (k: keyof Score["parts"]) => Math.min(...others.map((o) => o.parts[k]));
  const out: string[] = [];
  const walkSaved = minOf("walk") - best.parts.walk;
  if (walkSaved >= 10) out.push(`${fmtMin(walkSaved)} weniger Gehzeit`);
  if (minOf("steep") - best.parts.steep >= 10) out.push("weniger steile Abschnitte");
  if (minOf("access") - best.parts.access >= 15) out.push("bessere Anbindung mit Bus und Bahn");
  if (!out.length) out.push("geringster Gesamtaufwand");
  return out;
}
