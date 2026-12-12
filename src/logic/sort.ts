import type { Filters, Route, Sac, SortKey } from "../types";
import { distanceFromCity } from "./geo";

const collator = new Intl.Collator("de-CH", { sensitivity: "base", numeric: true });
const SAC_RANK: Record<Sac, number> = { T1: 1, T2: 2, T3: 3, T4: 4, T5: 5, T6: 6 };

export const byName = (a: Route, b: Route): number => collator.compare(a.name, b.name);

/** true when "distance" is requested but no start city is set (UI shows a hint). */
export const distanceSortFallsBack = (key: SortKey, filters: Filters): boolean =>
  key === "distance" && !filters.fromCity;

/** Sorted copy. "distance" = air-line distance from filters.fromCity (falls back to name).
 * Null values always last; ties by name. */
export function sortRoutes(routes: Route[], key: SortKey, filters: Filters): Route[] {
  let value: ((r: Route) => number | null) | null = null;
  switch (key) {
    case "distance":
      if (filters.fromCity) value = (r) => distanceFromCity(r, filters.fromCity);
      break;
    case "duration":
      value = (r) => r.duration_h;
      break;
    case "difficulty":
      value = (r) => (r.sac ? SAC_RANK[r.sac] : null);
      break;
    case "ascent":
      value = (r) => r.ascent_m;
      break;
    case "name":
      break;
  }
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
