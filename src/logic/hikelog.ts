import type { Hike, Route, UserData, UserRouteData } from "../types";

/** Pure logic of "Mein Wanderjahr": migration, normalisation, statistics, streaks, badges. No DOM. */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MAX_HIKES_PER_ROUTE = 500;
export const MAX_HIKE_TEXT = 2000;
export const MAX_WITH_WHOM = 200;
export const MAX_DURATION_H = 72;

export function validDate(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Local date as YYYY-MM-DD. */
export function isoDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Drop empty optional fields of a hike; invalid values are removed. Returns null if the date is invalid. */
export function cleanHike(h: Hike): Hike | null {
  if (!validDate(h.date)) return null;
  const out: Hike = { date: h.date };
  const note = h.note?.trim();
  if (note) out.note = note.slice(0, MAX_HIKE_TEXT);
  if (Number.isInteger(h.rating) && h.rating! >= 1 && h.rating! <= 5) out.rating = h.rating;
  const who = h.withWhom?.trim();
  if (who) out.withWhom = who.slice(0, MAX_WITH_WHOM);
  if (typeof h.durationH === "number" && h.durationH > 0 && h.durationH <= MAX_DURATION_H)
    out.durationH = Math.round(h.durationH * 100) / 100;
  return out;
}

const hikeKey = (h: Hike) =>
  [h.date, h.note ?? "", h.rating ?? "", h.withWhom ?? "", h.durationH ?? ""].join("\u0001");

const byDate = (a: Hike, b: Hike) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * Bring one route entry into the current shape: a legacy `doneOn` without hikes becomes one hike,
 * hikes are cleaned and sorted by date, and `doneOn` mirrors the latest hike (or disappears).
 * Pure: returns a new object.
 */
export function normalizeEntry(e: UserRouteData): UserRouteData {
  const out: UserRouteData = { ...e };
  let hikes = (e.hikes ?? []).map(cleanHike).filter((h): h is Hike => h !== null);
  if (!e.hikes && e.doneOn && validDate(e.doneOn)) hikes = [{ date: e.doneOn }];
  hikes.sort(byDate);
  hikes = hikes.slice(-MAX_HIKES_PER_ROUTE);
  if (hikes.length) {
    out.hikes = hikes;
    out.doneOn = hikes[hikes.length - 1].date;
  } else {
    delete out.hikes;
    delete out.doneOn;
  }
  return out;
}

/** Migrate stored data of any version (v1: only `doneOn`) to the current shape. Never throws. */
export function migrateUserData(raw: unknown): UserData {
  const out: UserData = {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
    const e = normalizeEntry(v as UserRouteData);
    if (Object.keys(e).length) out[id] = e;
  }
  return out;
}

export function addHike(e: UserRouteData | undefined, h: Hike): UserRouteData {
  const c = cleanHike(h);
  if (!c) return normalizeEntry(e ?? {});
  const cur = normalizeEntry(e ?? {});
  return normalizeEntry({ ...cur, hikes: [...(cur.hikes ?? []), c] });
}

/** Replace the hike at `index` (index into the date-sorted list). */
export function replaceHike(e: UserRouteData | undefined, index: number, h: Hike): UserRouteData {
  const cur = normalizeEntry(e ?? {});
  const c = cleanHike(h);
  if (!c || !cur.hikes?.[index]) return cur;
  const hikes = cur.hikes.slice();
  hikes[index] = c;
  return normalizeEntry({ ...cur, hikes });
}

export function removeHike(e: UserRouteData | undefined, index: number): UserRouteData {
  const cur = normalizeEntry(e ?? {});
  if (!cur.hikes?.[index]) return cur;
  return normalizeEntry({ ...cur, hikes: cur.hikes.filter((_, i) => i !== index) });
}

/**
 * Legacy write access (route cards use `doneOn`): a date adds a hike on that day (once),
 * `undefined` removes the latest hike.
 */
export function applyDoneOn(
  e: UserRouteData | undefined,
  doneOn: string | undefined,
): UserRouteData {
  const cur = normalizeEntry(e ?? {});
  if (doneOn === undefined) return removeHike(cur, (cur.hikes?.length ?? 1) - 1);
  if (cur.hikes?.some((h) => h.date === doneOn)) return cur;
  return addHike(cur, { date: doneOn });
}

/** Merge imported route entries: the import replaces the entry, only hikes are united, hikes are united (no duplicates). */
export function mergeEntry(cur: UserRouteData | undefined, imp: UserRouteData): UserRouteData {
  const a = normalizeEntry(cur ?? {});
  const b = normalizeEntry(imp);
  const seen = new Set<string>();
  const hikes: Hike[] = [];
  for (const h of [...(a.hikes ?? []), ...(b.hikes ?? [])]) {
    const k = hikeKey(h);
    if (!seen.has(k)) {
      seen.add(k);
      hikes.push(h);
    }
  }
  return normalizeEntry({ ...b, hikes });
}

/* ---------- derived data ---------- */

/**
 * What the log needs of a route. Catalogue routes are `Route`s; own routes (planned on the hiking
 * network, "Meine Routen") have no region, canton or SAC grade – those stay empty instead of guessed.
 */
export type HikedRoute = Pick<
  Route,
  | "id"
  | "name"
  | "region"
  | "canton"
  | "sac"
  | "distance_km"
  | "ascent_m"
  | "duration_h"
  | "high_point_m"
> & { own?: true };

/** An own route as seen by the log (figures computed when it was planned). */
export function ownAsHiked(r: {
  id: string;
  name: string;
  km: number;
  up: number;
  minutes: number;
  high: number;
}): HikedRoute {
  return {
    id: r.id,
    name: r.name,
    region: "",
    canton: [],
    sac: null,
    distance_km: r.km,
    ascent_m: r.up,
    duration_h: r.minutes / 60,
    high_point_m: r.high,
    own: true,
  };
}

export interface LoggedHike {
  routeId: string;
  route: HikedRoute;
  hike: Hike;
  /** index in the route's date-sorted hike list (for edit/delete) */
  index: number;
}

/** All hikes of known routes, newest first. */
export function loggedHikes(
  user: UserData,
  find: (id: string) => HikedRoute | undefined,
): LoggedHike[] {
  const out: LoggedHike[] = [];
  for (const [routeId, u] of Object.entries(user)) {
    const route = find(routeId);
    if (!route) continue;
    (u.hikes ?? []).forEach((hike, index) => out.push({ routeId, route, hike, index }));
  }
  out.sort((a, b) =>
    a.hike.date === b.hike.date
      ? a.routeId.localeCompare(b.routeId)
      : a.hike.date < b.hike.date
        ? 1
        : -1,
  );
  return out;
}

export const yearOf = (h: { hike: Hike }): number => Number(h.hike.date.slice(0, 4));
export const monthOf = (h: { hike: Hike }): number => Number(h.hike.date.slice(5, 7));

/** Years that have hikes, newest first. */
export function yearsWithHikes(list: LoggedHike[]): number[] {
  return [...new Set(list.map(yearOf))].sort((a, b) => b - a);
}

export const inYear = (list: LoggedHike[], year: number | null): LoggedHike[] =>
  year == null ? list : list.filter((h) => yearOf(h) === year);

export interface Stats {
  count: number;
  routes: number;
  km: number;
  ascentM: number;
  /** own time where given, else the route's estimate */
  hours: number;
  /** hikes whose time comes from the route estimate */
  hoursEstimated: number;
  highest: { m: number; route: HikedRoute } | null;
  longest: LoggedHike | null;
  regions: string[];
  cantons: string[];
}

export function statsOf(list: LoggedHike[]): Stats {
  let km = 0;
  let ascentM = 0;
  let hours = 0;
  let hoursEstimated = 0;
  let highest: Stats["highest"] = null;
  let longest: LoggedHike | null = null;
  const regions = new Set<string>();
  const cantons = new Set<string>();
  for (const l of list) {
    const r = l.route;
    km += r.distance_km ?? 0;
    ascentM += r.ascent_m ?? 0;
    if (l.hike.durationH != null) hours += l.hike.durationH;
    else if (r.duration_h != null) {
      hours += r.duration_h;
      hoursEstimated++;
    }
    if (r.high_point_m != null && (!highest || r.high_point_m > highest.m))
      highest = { m: r.high_point_m, route: r };
    if (r.distance_km != null && (!longest || r.distance_km > (longest.route.distance_km ?? 0)))
      longest = l;
    if (r.region) regions.add(r.region);
    r.canton.forEach((c) => cantons.add(c));
  }
  return {
    count: list.length,
    routes: new Set(list.map((l) => l.routeId)).size,
    km,
    ascentM,
    hours,
    hoursEstimated,
    highest,
    longest,
    regions: [...regions].sort((a, b) => a.localeCompare(b, "de")),
    cantons: [...cantons].sort(),
  };
}

export interface MonthBars {
  count: number[];
  km: number[];
}

/** Hikes and km per calendar month (index 0 = Jan); `year` null = all years summed up. */
export function monthly(list: LoggedHike[], year: number | null): MonthBars {
  const count = Array<number>(12).fill(0);
  const km = Array<number>(12).fill(0);
  for (const l of inYear(list, year)) {
    const m = monthOf(l) - 1;
    count[m]++;
    km[m] += l.route.distance_km ?? 0;
  }
  return { count, km };
}

export interface TimelineMonth {
  month: number;
  items: LoggedHike[];
}
export interface TimelineYear {
  year: number;
  months: TimelineMonth[];
}

/** Year → month groups, both newest first; `list` must be sorted newest first (loggedHikes). */
export function timeline(list: LoggedHike[]): TimelineYear[] {
  const years: TimelineYear[] = [];
  for (const l of list) {
    const y = yearOf(l);
    const m = monthOf(l);
    let ye = years[years.length - 1];
    if (!ye || ye.year !== y) years.push((ye = { year: y, months: [] }));
    let mo = ye.months[ye.months.length - 1];
    if (!mo || mo.month !== m) ye.months.push((mo = { month: m, items: [] }));
    mo.items.push(l);
  }
  return years;
}

const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/**
 * Streak of consecutive calendar months with at least one hike.
 * `current` still counts when the last hiked month is this or the previous month.
 */
export function monthStreaks(dates: string[], today: string): { current: number; longest: number } {
  const months = [...new Set(dates.map(monthIndex))].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  let prev = -Infinity;
  for (const m of months) {
    run = m === prev + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = m;
  }
  const now = monthIndex(today);
  const current = months.length && prev >= now - 1 && prev <= now ? run : 0;
  return { current, longest };
}

/** Regions of all routes without a single hike. */
export function neverVisitedRegions(routes: Route[], visited: string[]): string[] {
  const seen = new Set(visited);
  return [...new Set(routes.map((r) => r.region).filter(Boolean))]
    .filter((r) => !seen.has(r))
    .sort((a, b) => a.localeCompare(b, "de"));
}

/** Hikes per region, most first. */
export function regionCounts(list: LoggedHike[]): { region: string; count: number }[] {
  const m = new Map<string, number>();
  for (const l of list) if (l.route.region) m.set(l.route.region, (m.get(l.route.region) ?? 0) + 1);
  return [...m]
    .map(([region, count]) => ({ region, count }))
    .sort((a, b) => b.count - a.count || a.region.localeCompare(b.region, "de"));
}

/* ---------- badges ---------- */

export interface Badge {
  id: string;
  label: string;
  /** how it is earned */
  hint: string;
  /** date it was reached (null = not yet) */
  earnedOn: string | null;
  progress?: { value: number; target: number; unit: string };
}

const SAC_ORDER = ["T1", "T2", "T3", "T4", "T5", "T6"];
const sacAtLeast = (s: string | null, min: string) =>
  s != null && SAC_ORDER.indexOf(s) >= SAC_ORDER.indexOf(min);

/** Milestones derived only from logged hikes (all years). `allRegions`: regions present in the data. */
export function badges(list: LoggedHike[], allRegions: string[]): Badge[] {
  const asc = [...list].sort((a, b) =>
    a.hike.date < b.hike.date ? -1 : a.hike.date > b.hike.date ? 1 : 0,
  );
  const dates: string[] = [];
  const regions = new Set<string>();
  let km = 0;
  let hm = 0;
  const found: Record<string, string> = {};
  const reach = (id: string, date: string) => (found[id] ??= date);
  const nRegions = allRegions.length;
  asc.forEach((l, i) => {
    const d = l.hike.date;
    const r = l.route;
    km += r.distance_km ?? 0;
    hm += r.ascent_m ?? 0;
    dates.push(d);
    if (r.region) regions.add(r.region);
    if (i === 0) reach("first", d);
    if (i + 1 >= 10) reach("n10", d);
    if (i + 1 >= 25) reach("n25", d);
    if (km >= 100) reach("km100", d);
    if (km >= 500) reach("km500", d);
    if (hm >= 10000) reach("hm10000", d);
    if (sacAtLeast(r.sac, "T3")) reach("t3", d);
    if (sacAtLeast(r.sac, "T4")) reach("t4", d);
    if ((r.high_point_m ?? 0) >= 3000) reach("h3000", d);
    if (nRegions > 0 && allRegions.every((x) => regions.has(x))) reach("regions", d);
    if (monthStreaks(dates, d).longest >= 3) reach("streak3", d);
  });
  const prog = (value: number, target: number, unit: string) => ({
    value: Math.min(value, target),
    target,
    unit,
  });
  return [
    {
      id: "first",
      label: "Erste Wanderung",
      hint: "Eine Wanderung eintragen",
      earnedOn: found.first ?? null,
    },
    {
      id: "n10",
      label: "10 Wanderungen",
      hint: "10 Wanderungen insgesamt",
      earnedOn: found.n10 ?? null,
      progress: prog(asc.length, 10, "Wanderungen"),
    },
    {
      id: "n25",
      label: "25 Wanderungen",
      hint: "25 Wanderungen insgesamt",
      earnedOn: found.n25 ?? null,
      progress: prog(asc.length, 25, "Wanderungen"),
    },
    {
      id: "km100",
      label: "100 km",
      hint: "100 km Routenlänge insgesamt",
      earnedOn: found.km100 ?? null,
      progress: prog(Math.round(km), 100, "km"),
    },
    {
      id: "km500",
      label: "500 km",
      hint: "500 km Routenlänge insgesamt",
      earnedOn: found.km500 ?? null,
      progress: prog(Math.round(km), 500, "km"),
    },
    {
      id: "hm10000",
      label: "10’000 Höhenmeter",
      hint: "10’000 m Aufstieg insgesamt",
      earnedOn: found.hm10000 ?? null,
      progress: prog(Math.round(hm), 10000, "m"),
    },
    {
      id: "t3",
      label: "Erste Route ab T3",
      hint: "Eine Route mit SAC-Grad T3 oder höher",
      earnedOn: found.t3 ?? null,
    },
    {
      id: "t4",
      label: "Erste Route ab T4",
      hint: "Eine Route mit SAC-Grad T4 oder höher",
      earnedOn: found.t4 ?? null,
    },
    {
      id: "h3000",
      label: "Über 3000 m",
      hint: "Eine Route mit höchstem Punkt ab 3000 m ü. M.",
      earnedOn: found.h3000 ?? null,
    },
    {
      id: "streak3",
      label: "3 Monate in Folge",
      hint: "In drei aufeinanderfolgenden Monaten gewandert",
      earnedOn: found.streak3 ?? null,
    },
    {
      id: "regions",
      label: `Alle ${nRegions} Regionen`,
      hint: "In jeder Region der Routenliste gewandert",
      earnedOn: found.regions ?? null,
      progress: nRegions ? prog(regions.size, nRegions, "Regionen") : undefined,
    },
  ];
}

/* ---------- similar routes (simple data rule, no recommender) ---------- */

export interface Similar {
  /** route the suggestions are based on (best rated hike on a catalogue route) */
  base: HikedRoute;
  items: Route[];
}

/**
 * Routes similar to the best rated hiked route: same region, same SAC grade, length within ±30 %,
 * not hiked yet. Sorted by app score. No personalisation beyond that.
 */
export function similarRoutes(
  list: LoggedHike[],
  user: UserData,
  routes: Route[],
  limit = 3,
): Similar | null {
  let best: { l: LoggedHike; rating: number } | null = null;
  for (const l of list) {
    if (l.route.own) continue; // own routes have no region / SAC grade to compare
    const rating = l.hike.rating ?? user[l.routeId]?.rating ?? 0;
    if (rating >= 4 && (!best || rating > best.rating)) best = { l, rating }; // list is newest first: ties keep the newest
  }
  if (!best) return null;
  const base = best.l.route;
  const done = new Set(list.map((l) => l.routeId));
  const len = base.distance_km;
  const items = routes
    .filter(
      (r) =>
        !done.has(r.id) &&
        r.region === base.region &&
        r.sac === base.sac &&
        len != null &&
        r.distance_km != null &&
        Math.abs(r.distance_km - len) <= len * 0.3,
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return items.length ? { base, items } : null;
}

/**
 * Parse an own walking time: "4,5", "4.5", "4:30", "4 h 30", "4h30min", "45 min".
 * undefined = empty input, null = not understood.
 */
export function parseDurationH(text: string): number | undefined | null {
  const s = text.trim().toLowerCase().replace(",", ".");
  if (!s) return undefined;
  let h: number | null = null;
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (m) h = Number(m[1]) + Number(m[2]) / 60;
  else if (
    (m = /^(?:(\d{1,2})\s*h)?\s*(?:(\d{1,3})\s*(?:min|m)?)?$/.exec(s)) &&
    (m[1] || m[2]) &&
    /h|min|m/.test(s)
  )
    h = Number(m[1] ?? 0) + Number(m[2] ?? 0) / 60;
  else if (/^\d+(\.\d+)?\s*h?$/.test(s)) h = parseFloat(s);
  if (h == null || !(h > 0) || h > MAX_DURATION_H) return null;
  return Math.round(h * 100) / 100;
}

/** 4.5 → "4:30 h" (own time display). */
export function fmtOwnTime(h: number): string {
  const total = Math.round(h * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} h`;
}
