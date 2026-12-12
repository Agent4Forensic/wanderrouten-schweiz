import type { Filters, Route, Sac, SortKey } from "../types";
import { distanceFromPlace } from "./geo";

const collator = new Intl.Collator("de-CH", { sensitivity: "base", numeric: true });
const SAC_RANK: Record<Sac, number> = { T1: 1, T2: 2, T3: 3, T4: 4, T5: 5, T6: 6 };

export const byName = (a: Route, b: Route): number => collator.compare(a.name, b.name);

/** Values from "Mein Zuhause" (state/home.ts); absent = no home set. */
export interface HomeSort {
  /** driving minutes, null = not (yet) known */
  car: (r: Route) => number | null;
  /** straight-line km, null = route without start */
  crow: (r: Route) => number | null;
}

/** true when "near" is requested but no start place is set (falls back to relevance). */
export const nearSortFallsBack = (key: SortKey, filters: Filters): boolean =>
  key === "near" && !filters.start;

/** true when a "from home" order is requested but no home is set (falls back to relevance). */
export const homeSortFallsBack = (key: SortKey, home: HomeSort | null | undefined): boolean =>
  (key === "homeCar" || key === "homeCrow") && !home;

/** Sort value per key (lower first); null = unknown (always last). */
function valueFn(
  key: SortKey,
  filters: Filters,
  home?: HomeSort | null,
): ((r: Route) => number | null) | null {
  switch (key) {
    case "homeCar":
      // driving time not known yet for some starts: those follow, ordered by straight line
      return home
        ? (r) => {
            const car = home.car(r);
            if (car != null) return car;
            const crow = home.crow(r);
            return crow == null ? null : 1e6 + crow;
          }
        : valueFn("relevance", filters);
    case "homeCrow":
      return home ? (r) => home.crow(r) : valueFn("relevance", filters);
    case "near":
      return filters.start
        ? (r) => distanceFromPlace(r, filters.start)
        : valueFn("relevance", filters);
    case "relevance":
      // selection score, higher = better → negate
      return (r) => (Number.isFinite(r.score) ? -r.score : null);
    case "duration":
      return (r) => r.duration_h;
    case "difficulty":
      return (r) => (r.sac ? SAC_RANK[r.sac] : null);
    case "ascent":
      return (r) => r.ascent_m;
    case "length":
      return (r) => r.distance_km;
    case "highDesc":
      return (r) => (r.high_point_m == null ? null : -r.high_point_m);
    case "highAsc":
      return (r) => r.high_point_m;
    case "name":
      return null;
  }
}

/** Sorted copy. Null values always last; ties by name (de-CH collation). */
export function sortRoutes(
  routes: Route[],
  key: SortKey,
  filters: Filters,
  home?: HomeSort | null,
): Route[] {
  const value = valueFn(key, filters, home);
  if (!value) return [...routes].sort(byName);
  const keyed = routes.map((r) => ({ r, v: value(r) }));
  keyed.sort((a, b) => {
    if (a.v == null && b.v == null) return byName(a.r, b.r);
    if (a.v == null) return 1;
    if (b.v == null) return -1;
    return a.v - b.v || byName(a.r, b.r);
  });
  return keyed.map((k) => k.r);
}
