import type { Route } from "../types";

/**
 * App stars (3–5 in half steps) from the rank of the selection score among all routes.
 *
 * Not a user rating: no open data source carries public hiking ratings for Switzerland. The
 * stars only translate the documented selection criteria (pipeline/catalog.py score_route:
 * source, fame, views, relief, public transport, day length) into a familiar scale. All 1'000
 * routes are already a top selection, so the scale starts at 3.
 *
 * Shares of routes per step (by rank, ties get the better step):
 * top 10 % → 5, next 20 % → 4.5, next 30 % → 4, next 25 % → 3.5, rest → 3.
 */
const STEPS: [share: number, stars: number][] = [
  [0.1, 5],
  [0.3, 4.5],
  [0.6, 4],
  [0.85, 3.5],
  [1, 3],
];

export const STAR_OPTIONS = [3.5, 4, 4.5, 5];

export function computeStars(routes: Route[]): Map<string, number> {
  const scored = routes.filter((r) => Number.isFinite(r.score));
  const sorted = scored.map((r) => r.score).sort((a, b) => b - a);
  const n = sorted.length;
  const out = new Map<string, number>();
  for (const r of scored) {
    // number of routes with a strictly higher score → rank share (ties share the better step)
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] > r.score) lo = mid + 1;
      else hi = mid;
    }
    const share = n ? lo / n : 0;
    out.set(r.id, STEPS.find(([s]) => share < s)?.[1] ?? 3);
  }
  return out;
}

/** Routes with their app stars set (copies; routes without score get null). */
export function withStars(routes: Route[]): Route[] {
  const m = computeStars(routes);
  return routes.map((r) => ({ ...r, stars: m.get(r.id) ?? null }));
}
