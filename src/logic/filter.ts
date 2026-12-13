import type { Filters, NetLevel, Route, Tier, UserData } from "../types";
import { ALL_TIERS } from "../types";
import { haversineKm } from "./geo";
import { normalizeText } from "./text";

export { normalizeText };

/** true if month (1–12) lies in season; handles wrap-around (Nov–Apr). null season = unknown → true. */
export function seasonCovers(season: Route["season"], month: number): boolean {
  if (!season) return true;
  const { from, to } = season;
  return from <= to ? month >= from && month <= to : month >= from || month <= to;
}

export const NET_LEVEL: Record<NonNullable<Route["network"]>, NetLevel> = {
  iwn: "national",
  nwn: "national",
  rwn: "regional",
  lwn: "lokal",
};

/** Viewpoints + named peaks along the route. */
export const viewCount = (r: Route): number =>
  (r.poi_counts?.viewpoint ?? 0) + (r.poi_counts?.peak ?? 0);

/** "Gratwanderung": enough of the route on a ridge (threshold set by the pipeline, ridge.walk). */
export const isRidgeWalk = (r: Route): boolean => r.ridge?.walk === true;

/** "Bekannt": encyclopedia coverage (Wikidata) or curated classic. */
export const isKnown = (r: Route): boolean => r.wikidata != null || r.tier === "empfohlen";

// Precomputed once per route object (routes are immutable after loading).
const searchCache = new WeakMap<Route, string>();

/** Normalized search text of a route (name, region, cantons, start/end, PT stops, ref, relation). */
export function searchText(r: Route): string {
  let t = searchCache.get(r);
  if (t === undefined) {
    t = normalizeText(
      [
        r.name,
        r.region,
        r.canton.join(" "),
        r.start?.name ?? "",
        r.end?.name ?? "",
        r.pt_start ?? "",
        r.pt_end ?? "",
        r.ref ?? "",
        r.osm_relation?.name ?? "",
        r.why ?? "",
      ].join(" \u0001 "),
    );
    searchCache.set(r, t);
  }
  return t;
}

const queryTerms = (query: string): string[] => normalizeText(query).split(/\s+/).filter(Boolean);

/** Full-text match: every whitespace-separated term must occur (case/diacritics-insensitive). */
export function matchesQuery(r: Route, query: string): boolean {
  const terms = queryTerms(query);
  if (!terms.length) return true;
  const hay = searchText(r);
  return terms.every((t) => hay.includes(t));
}

const tiersActive = (f: Filters): boolean => ALL_TIERS.some((t) => !f.tiers.includes(t));

/** Number of active filters (excluding the full-text query). */
export function activeFilterCount(f: Filters): number {
  return (
    (f.sac.length ? 1 : 0) +
    (f.maxDurationH != null ? 1 : 0) +
    (f.minDistanceKm != null || f.maxDistanceKm != null ? 1 : 0) +
    (f.minStars != null ? 1 : 0) +
    (f.maxAscentM != null ? 1 : 0) +
    (f.minHighM != null || f.maxHighM != null ? 1 : 0) +
    (f.region ? 1 : 0) +
    (f.months.length ? 1 : 0) +
    (f.start ? 1 : 0) +
    (tiersActive(f) ? 1 : 0) +
    (f.types.length ? 1 : 0) +
    (f.networks.length ? 1 : 0) +
    (f.view ? 1 : 0) +
    (f.scenery.length ? 1 : 0) +
    (f.ptStart ? 1 : 0) +
    (f.known ? 1 : 0) +
    (f.family ? 1 : 0) +
    (f.ridge ? 1 : 0) +
    (f.list !== "all" ? 1 : 0)
  );
}

/**
 * Predicate for all filters. `ignoreTier` skips the source-tier filter (used for the per-tier
 * counts in the UI). Unknown values (null) never satisfy an active numeric limit – except season,
 * which is an estimate and unknown means "no information" (never hides a route).
 */
export function routePredicate(
  f: Filters,
  user: UserData,
  ignoreTier = false,
): (r: Route) => boolean {
  const terms = queryTerms(f.query);
  const tierSet = ignoreTier || !tiersActive(f) ? null : new Set<Tier>(f.tiers);
  const sacSet = f.sac.length ? new Set(f.sac) : null;
  const typeSet = f.types.length ? new Set(f.types) : null;
  const netSet = f.networks.length ? new Set(f.networks) : null;
  const st = f.start;
  // cheap bounding box before the haversine (1° lat ≈ 111 km; lon scaled by cos(lat))
  const dLat = st ? f.radiusKm / 110 : 0;
  const dLon = st ? f.radiusKm / (110 * Math.max(0.2, Math.cos((st.lat * Math.PI) / 180))) : 0;
  return (r) => {
    if (tierSet && !tierSet.has(r.tier)) return false;
    if (sacSet && (r.sac == null || !sacSet.has(r.sac))) return false;
    if (f.maxDurationH != null && (r.duration_h == null || r.duration_h > f.maxDurationH))
      return false;
    if (f.maxDistanceKm != null && (r.distance_km == null || r.distance_km > f.maxDistanceKm))
      return false;
    if (f.minDistanceKm != null && (r.distance_km == null || r.distance_km < f.minDistanceKm))
      return false;
    if (f.minStars != null && (r.stars == null || r.stars < f.minStars)) return false;
    if (f.maxAscentM != null && (r.ascent_m == null || r.ascent_m > f.maxAscentM)) return false;
    if (f.minHighM != null && (r.high_point_m == null || r.high_point_m < f.minHighM)) return false;
    if (f.maxHighM != null && (r.high_point_m == null || r.high_point_m > f.maxHighM)) return false;
    if (f.region && r.region !== f.region) return false;
    if (f.months.length && !f.months.some((m) => seasonCovers(r.season, m))) return false;
    if (st) {
      const s = r.start;
      if (!s || Math.abs(s.lat - st.lat) > dLat || Math.abs(s.lon - st.lon) > dLon) return false;
      if (haversineKm(st.lat, st.lon, s.lat, s.lon) > f.radiusKm) return false;
    }
    if (typeSet && !typeSet.has(r.type)) return false;
    if (netSet && (r.network == null || !netSet.has(NET_LEVEL[r.network]))) return false;
    if (f.view && viewCount(r) < 1) return false;
    if (f.scenery.length && !f.scenery.every((t) => r.scenery?.includes(t))) return false;
    if (f.ptStart && r.pt_start == null) return false;
    if (f.known && !isKnown(r)) return false;
    if (f.family && r.family_friendly !== true) return false;
    if (f.ridge && !isRidgeWalk(r)) return false;
    if (f.list !== "all") {
      const u = user[r.id];
      switch (f.list) {
        case "bookmarked":
          if (!u?.bookmarked) return false;
          break;
        case "wish":
          if (!u?.wish) return false;
          break;
        case "done":
          if (!u?.doneOn) return false;
          break;
        case "open":
          if (u?.doneOn) return false;
          break;
      }
    }
    if (terms.length) {
      const hay = searchText(r);
      for (const t of terms) if (!hay.includes(t)) return false;
    }
    return true;
  };
}

/** Routes passing all filters (pure, no side effects). */
export function filterRoutes(routes: Route[], filters: Filters, user: UserData): Route[] {
  return routes.filter(routePredicate(filters, user));
}

/** Per tier: how many routes would pass all other filters (shown next to the tier toggles). */
export function tierCounts(
  routes: Route[],
  filters: Filters,
  user: UserData,
): Record<Tier, number> {
  const out: Record<Tier, number> = { empfohlen: 0, schweizmobil: 0, osm: 0 };
  const pass = routePredicate(filters, user, true);
  for (const r of routes) if (pass(r)) out[r.tier]++;
  return out;
}
