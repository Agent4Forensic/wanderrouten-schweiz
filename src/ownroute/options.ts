/**
 * "Wege hierher": from all access points reachable on the network, pick a few distinct, sensible
 * ways to a target (or down from it). Rules (shown in the UI, DECISIONS.md 70):
 *
 * - Order by score = walking time (Swiss formula) with Bergwanderweg stretches +15 % and
 *   Alpinwanderweg / secured climbing stretches +60 % – lower is better.
 * - Distinct: an option is dropped if more than 70 % of its length is shared with an option
 *   already chosen; ways scoring more than 2.5× the best and more than 4 h above it are not
 *   listed (so a mountain station next to the summit does not hide the ways on foot).
 * - Computed from data (swissTLM3D, swissNAMES3D, OSM) – not a safety recommendation.
 */
import {
  CAT_MASK,
  CAT_UNSIGNED,
  FLAG_KLETTER,
  CATEGORY_KEYS,
  sacOf,
  type CategoryKey,
} from "./graphcodec";
import { piecesLength, sharedLength, type AccessPoint, type Leg, type Piece } from "./graph";
import {
  figuresOf,
  profileOf,
  reversedProfile,
  steepest,
  type Figures,
  type SimpleProfile,
} from "./stats";
import { summarize, type WaySummary } from "./ways";

/** [3] = not signed (OSM, DECISIONS Nr. 101): marking and condition unchecked */
export const CAT_FACTOR = [1, 1.15, 1.6, 1.3];
export const MAX_OVERLAP = 0.7;
export const MAX_SCORE_RATIO = 2.5;
/** …but never cut ways less than 4 h longer (e.g. a mountain station right at the summit) */
export const MAX_EXTRA_MIN = 240;
export const MAX_OPTIONS = 6;

export interface Candidate {
  access: number;
  leg: Leg;
}

export interface WayOption {
  access: AccessPoint;
  /** other access points at (nearly) the same trailhead, e.g. car park next to the bus stop */
  also: AccessPoint[];
  leg: Leg;
  profile: SimpleProfile;
  fig: Figures;
  /** walking time of the same way in the other direction (minutes) */
  minutesReverse: number;
  score: number;
  catKm: Record<CategoryKey, number>;
  hardest: CategoryKey;
  kletter: boolean;
  steepest: { grade: number; km: number } | null;
  /** kind of way, surface, gradient (graph format 2) */
  ways: WaySummary;
}

export function catKmOf(pieces: Piece[]): Record<CategoryKey, number> {
  const out: Record<CategoryKey, number> = {
    wanderweg: 0,
    bergwanderweg: 0,
    alpinwanderweg: 0,
    nicht_signalisiert: 0,
  };
  for (const p of pieces) out[CATEGORY_KEYS[p.attr & CAT_MASK]] += Math.abs(p.to - p.from) / 1000;
  return out;
}

/** Hardest signed category; an unsigned stretch counts by its OSM `sac_scale` (T4+ alpine, T2–T3
 * mountain, else as a Wanderweg), "ungeprüft" ones as a Bergwanderweg. */
export function hardestOf(pieces: Piece[]): CategoryKey {
  let h = 0;
  for (const p of pieces) h = Math.max(h, levelOf(p.attr));
  return CATEGORY_KEYS[h];
}

/** difficulty level 0–2 of an edge attribute (signed category, or OSM sac_scale for unsigned) */
export function levelOf(attr: number): number {
  const cat = attr & CAT_MASK;
  if (cat !== CAT_UNSIGNED) return cat;
  const sac = sacOf(attr);
  return sac >= 4 ? 2 : sac === 1 ? 0 : 1;
}

/** walking minutes weighted by category (the transparent ordering rule) */
export function scoreOf(minutes: number, pieces: Piece[]): number {
  const total = piecesLength(pieces) || 1;
  let w = 0;
  for (const p of pieces) {
    const cat = p.attr & FLAG_KLETTER ? 2 : p.attr & CAT_MASK;
    // unsigned: its own factor, the alpine one for T4+
    const f = cat === CAT_UNSIGNED && sacOf(p.attr) >= 4 ? CAT_FACTOR[2] : CAT_FACTOR[cat];
    w += (Math.abs(p.to - p.from) / total) * f;
  }
  return minutes * (pieces.length ? w : 1);
}

/** Choose distinct options (see module doc). `dir` decides which way the walking time counts. */
export function chooseOptions(
  cands: Candidate[],
  access: AccessPoint[],
  max = MAX_OPTIONS,
): WayOption[] {
  const scored = cands
    .filter((c) => c.leg.coords.length >= 2)
    .map((c) => {
      const profile = profileOf(c.leg.coords);
      const fig = figuresOf(profile);
      return { c, profile, fig, score: scoreOf(fig.minutes, c.leg.pieces) };
    })
    .sort((a, b) => a.score - b.score);
  if (!scored.length) return [];
  const bestScore = scored[0].score;
  const chosen: (typeof scored)[number][] = [];
  const also = new Map<number, AccessPoint[]>();
  for (const s of scored) {
    if (s.score > Math.max(bestScore * MAX_SCORE_RATIO, bestScore + MAX_EXTRA_MIN)) break;
    const len = piecesLength(s.c.leg.pieces);
    let dup = -1;
    for (const [i, ch] of chosen.entries()) {
      const other = piecesLength(ch.c.leg.pieces);
      const shared = sharedLength(ch.c.leg.pieces, s.c.leg.pieces);
      if (shared > MAX_OVERLAP * Math.min(len, other) || (len < 1 && other < 1)) {
        dup = i;
        break;
      }
    }
    if (dup >= 0) {
      // same trailhead (start within ~300 m, same way): list as an alternative access
      const ch = chosen[dup];
      const a = access[s.c.access];
      const b = access[ch.c.access];
      const near =
        Math.abs(a.lon - b.lon) * 76_000 < 300 && Math.abs(a.lat - b.lat) * 111_000 < 300;
      if (near && a.type !== b.type) {
        const l = also.get(dup) ?? [];
        if (!l.some((x) => x.type === a.type)) l.push(a);
        also.set(dup, l);
      }
      continue;
    }
    if (chosen.length < max) chosen.push(s);
  }
  return chosen.map((s, i) => {
    const pieces = s.c.leg.pieces;
    return {
      access: access[s.c.access],
      also: also.get(i) ?? [],
      leg: s.c.leg,
      profile: s.profile,
      fig: s.fig,
      minutesReverse: figuresOf(reversedProfile(s.profile)).minutes,
      score: s.score,
      catKm: catKmOf(pieces),
      hardest: hardestOf(pieces),
      kletter: pieces.some((p) => p.attr & FLAG_KLETTER),
      steepest: steepest(s.profile),
      ways: summarize(s.c.leg.ways ?? []),
    };
  });
}

/**
 * Access points of the given types (ACCESS_TYPES indices) within radiusM of a point, nearest first
 * (straight line). Used for car parks and stops of the day plan (DECISIONS Nr. 93).
 */
export function accessNear(
  access: AccessPoint[],
  lon: number,
  lat: number,
  radiusM: number,
  types: number[],
  limit = 6,
): (AccessPoint & { airM: number })[] {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const out: (AccessPoint & { airM: number })[] = [];
  for (const a of access) {
    if (!types.includes(a.type)) continue;
    const d = Math.hypot((a.lon - lon) * kx, (a.lat - lat) * 110_540);
    if (d <= radiusM) out.push({ ...a, airM: d });
  }
  return out.sort((a, b) => a.airM - b.airM).slice(0, limit);
}
