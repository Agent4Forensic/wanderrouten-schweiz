import type { Filters, Route, UserData } from "../types";
import { distanceFromCity } from "./geo";

/** Lower-case, strip diacritics ("Zürich" → "zurich"). */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** true if month (1–12) lies in season; handles wrap-around (Nov–Apr). null season = unknown → true. */
export function seasonCovers(season: Route["season"], month: number): boolean {
  if (!season) return true;
  const { from, to } = season;
  return from <= to ? month >= from && month <= to : month >= from || month <= to;
}

const searchCache = new WeakMap<Route, string>();

function searchText(r: Route): string {
  let t = searchCache.get(r);
  if (t === undefined) {
    t = normalizeText(
      [
        r.name,
        r.region,
        r.canton.join(" "),
        r.start?.name ?? "",
        r.end?.name ?? "",
        r.highlights,
        r.notes,
        r.osm_relation?.name ?? "",
      ].join(" \u0001 "),
    );
    searchCache.set(r, t);
  }
  return t;
}

/** Full-text match: every whitespace-separated term must occur (case/diacritics-insensitive). */
export function matchesQuery(r: Route, query: string): boolean {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = searchText(r);
  return terms.every((t) => hay.includes(t));
}

/** Number of active filters (excluding the full-text query). */
export function activeFilterCount(f: Filters): number {
  return (
    (f.sac.length ? 1 : 0) +
    (f.maxDurationH != null ? 1 : 0) +
    (f.region ? 1 : 0) +
    (f.month != null ? 1 : 0) +
    (f.fromCity && f.maxCityKm != null ? 1 : 0) +
    (f.family ? 1 : 0) +
    (f.list !== "all" ? 1 : 0)
  );
}

/**
 * Routes passing all filters (pure, no side effects).
 * Unknown values (null) never satisfy an active numeric limit – except season, which is
 * unknown for all routes in open data and therefore never hides a route.
 */
export function filterRoutes(routes: Route[], filters: Filters, user: UserData): Route[] {
  const f = filters;
  const cityActive = !!f.fromCity && f.maxCityKm != null;
  return routes.filter((r) => {
    if (f.sac.length && (r.sac == null || !f.sac.includes(r.sac))) return false;
    if (f.maxDurationH != null && (r.duration_h == null || r.duration_h > f.maxDurationH))
      return false;
    if (f.region && r.region !== f.region) return false;
    if (f.month != null && !seasonCovers(r.season, f.month)) return false;
    if (cityActive) {
      const d = distanceFromCity(r, f.fromCity);
      if (d == null || d > f.maxCityKm!) return false;
    }
    if (f.family && r.family_friendly !== true) return false;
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
    return matchesQuery(r, f.query);
  });
}
