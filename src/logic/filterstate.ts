import {
  ALL_TIERS,
  DEFAULT_FILTERS,
  RADII_KM,
  RADIUS_RANGE,
  SCENERY_TAGS,
  type Filters,
  type SortKey,
} from "../types";
import { STAR_OPTIONS } from "./stars";
import type { NetLevel, RouteType, Sac, StartPlace } from "../types";
import { START_CITIES } from "./cities";

const SACS: Sac[] = ["T1", "T2", "T3", "T4", "T5", "T6"];
const TYPES: RouteType[] = ["loop", "one-way", "out-and-back"];
const NETS: NetLevel[] = ["national", "regional", "lokal"];
const LISTS: Filters["list"][] = ["all", "bookmarked", "wish", "done", "open"];
const SORTS: SortKey[] = [
  "relevance",
  "near",
  "duration",
  "difficulty",
  "ascent",
  "length",
  "highDesc",
  "highAsc",
  "name",
  "homeCar",
  "homeCrow",
];

const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
const pick = <T>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : [];

function sanitizeStart(v: unknown): StartPlace | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.name !== "string" || typeof o.lat !== "number" || typeof o.lon !== "number")
    return null;
  if (!Number.isFinite(o.lat) || !Number.isFinite(o.lon)) return null;
  // own position is never persisted; ignore if it slipped in
  if (o.kind !== "city" && o.kind !== "station") return null;
  return { name: o.name, lat: o.lat, lon: o.lon, kind: o.kind };
}

/** The current month and the next two (what you can plan for now), e.g. Dec → [12, 1, 2]. */
export function currentSeason(now = new Date()): number[] {
  const m = now.getMonth();
  return [0, 1, 2].map((d) => ((m + d) % 12) + 1);
}

/** Valid, unique months 1–12 in calendar order. */
export function sanitizeMonths(v: unknown[]): number[] {
  const ok = v.filter(
    (x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 12,
  );
  return [...new Set(ok)].sort((a, b) => a - b);
}

/**
 * Persisted filters → valid Filters. Accepts the current format (wr.filters.v2) and migrates the
 * old one (v1: fromCity id + maxCityKm). Unknown or broken values fall back to the defaults.
 */
export function sanitizeFilters(raw: unknown): Filters {
  const f: Filters = { ...DEFAULT_FILTERS, tiers: [...ALL_TIERS] };
  // first start (nothing stored): current season
  if (!raw || typeof raw !== "object") return { ...f, months: currentSeason() };
  const o = raw as Record<string, unknown>;
  f.sac = pick(o.sac, SACS);
  f.maxDurationH = numOrNull(o.maxDurationH);
  f.maxDistanceKm = numOrNull(o.maxDistanceKm);
  f.minDistanceKm = numOrNull(o.minDistanceKm);
  if (f.minDistanceKm != null && f.maxDistanceKm != null && f.minDistanceKm > f.maxDistanceKm)
    f.minDistanceKm = null;
  const ms = numOrNull(o.minStars);
  f.minStars = ms != null && STAR_OPTIONS.includes(ms) ? ms : null;
  f.maxAscentM = numOrNull(o.maxAscentM);
  f.minHighM = numOrNull(o.minHighM);
  f.maxHighM = numOrNull(o.maxHighM);
  if (f.minHighM != null && f.maxHighM != null && f.minHighM > f.maxHighM) f.minHighM = null;
  f.region = typeof o.region === "string" && o.region ? o.region : null;
  // season: not stored – every start begins with the current season (explicit [] = all months)
  if (Array.isArray(o.months)) f.months = sanitizeMonths(o.months);
  else if (o.month === null)
    f.months = []; // older format: null meant all months
  else f.months = currentSeason();
  f.start = sanitizeStart(o.start);
  const radius = numOrNull(o.radiusKm);
  f.radiusKm =
    radius != null && radius >= RADIUS_RANGE[0] && radius <= RADIUS_RANGE[1]
      ? Math.round(radius)
      : DEFAULT_FILTERS.radiusKm;
  // v1 migration: start city + radius
  if (!f.start && typeof o.fromCity === "string") {
    const c = START_CITIES.find((x) => x.id === o.fromCity);
    if (c) {
      f.start = { name: c.name, lat: c.lat, lon: c.lon, kind: "city" };
      const km = numOrNull(o.maxCityKm);
      if (km != null) f.radiusKm = RADII_KM.find((r) => r >= km) ?? RADII_KM[RADII_KM.length - 1];
    }
  }
  if (Array.isArray(o.tiers)) {
    const t = pick(o.tiers, ALL_TIERS);
    f.tiers = t.length ? t : [...ALL_TIERS];
  }
  f.types = pick(o.types, TYPES);
  f.networks = pick(o.networks, NETS);
  f.view = o.view === true;
  f.scenery = pick(o.scenery, SCENERY_TAGS);
  f.ptStart = o.ptStart === true;
  f.known = o.known === true;
  f.family = o.family === true;
  f.ridge = o.ridge === true;
  f.list = LISTS.includes(o.list as Filters["list"]) ? (o.list as Filters["list"]) : "all";
  f.query = typeof o.query === "string" ? o.query : "";
  return f;
}

/** Filters as stored: without the own position (privacy, it is only valid for the moment). */
export function persistableFilters(f: Filters): Filters {
  // months are left out on purpose: the app always opens with the current season
  const { months: _months, ...rest } = f;
  void _months;
  return (f.start?.kind === "geo" ? { ...rest, start: null } : rest) as Filters;
}

/** Persisted sort → SortKey (v1 "distance" meant "from city" → "near"). */
export function sanitizeSort(raw: unknown): SortKey {
  if (raw === "distance") return "near";
  return SORTS.includes(raw as SortKey) ? (raw as SortKey) : "relevance";
}
