/**
 * Trip planner ("Tag planen"), pure logic: settings, break suggestions from real POIs on the
 * route, and the clock arithmetic of the day (leave home → trailhead → hike with breaks → end →
 * home). Times are minutes since midnight of the chosen day (local Swiss time, as the timetable
 * API returns it); no Date objects, so the result does not depend on the device's time zone.
 *
 * Estimates (rules of thumb, labelled as such in the UI): break lengths, walking from the car park,
 * and the order of break places. Data: walking time (Swiss formula on the elevation profile), POI
 * positions (OSM), timetable (transport.opendata.ch), driving time (OSRM on OSM).
 */
import type { Poi, Profile } from "../types";
import { cumulativeMinutes } from "./hikingtime";
import { loadJson, saveJson } from "./storage";
import type { Connection } from "./connections";

export type TripMode = "pt" | "car";
/** "arrive": be at the trailhead at `time`; "depart": leave home at `time` */
export type AnchorKind = "arrive" | "depart";

export interface TripPrefs {
  mode: TripMode;
  anchor: AnchorKind;
  /** "HH:MM" */
  time: string;
}

export const PREFS_KEY = "wr.trip.v1";
export const DEFAULT_PREFS: TripPrefs = { mode: "pt", anchor: "arrive", time: "08:30" };

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizePrefs(p: Partial<TripPrefs> | null | undefined): TripPrefs {
  return {
    mode: p?.mode === "car" ? "car" : "pt",
    anchor: p?.anchor === "depart" ? "depart" : "arrive",
    time: typeof p?.time === "string" && HM.test(p.time) ? p.time : DEFAULT_PREFS.time,
  };
}
export function loadPrefs(): TripPrefs {
  return normalizePrefs(loadJson<Partial<TripPrefs> | null>(PREFS_KEY, null));
}
export function savePrefs(p: TripPrefs): void {
  saveJson(PREFS_KEY, p);
}

/* ---------- clock ---------- */

/** "08:30" → 510 */
export function hmToMin(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(hm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

/** 510 → "08:30"; past midnight "00:15 (+1)" */
export function minToHm(min: number): string {
  const r = Math.round(min);
  const day = Math.floor(r / 1440);
  const m = ((r % 1440) + 1440) % 1440;
  const s = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return day > 0 ? `${s} (+${day})` : day < 0 ? `${s} (Vortag)` : s;
}

/** minutes since midnight of `date` (YYYY-MM-DD) for an API time "2026-12-14T07:34:00+0100" */
export function isoToDayMin(iso: string, date: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return NaN;
  const days = Math.round(
    (Date.parse(`${m[1]}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000,
  );
  return days * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

/** date + HH:MM for a minute value that may run past midnight */
export function dayMinToQuery(date: string, min: number): { date: string; time: string } {
  const day = Math.floor(min / 1440);
  const d = new Date(Date.parse(`${date}T00:00:00Z`) + day * 86_400_000);
  return { date: d.toISOString().slice(0, 10), time: minToHm(min - day * 1440) };
}

/**
 * Parameters for the timetable query of the way there: with "arrive" the API searches backwards from
 * the trailhead time (isArrivalTime=1), with "depart" forwards from the departure time.
 */
export function outboundQuery(p: TripPrefs): { time: string; arrival: boolean } {
  return { time: p.time, arrival: p.anchor === "arrive" };
}

/**
 * The connection for the way there. "arrive": arriving last but by the wanted time, then leaving
 * last (least waiting at home); "depart": leaving at/after the time and arriving first, then
 * fewest changes.
 */
export function pickOutbound(cs: Connection[], date: string, p: TripPrefs): Connection | null {
  const at = hmToMin(p.time);
  const arr = (c: Connection) => isoToDayMin(c.arrival, date);
  const dep = (c: Connection) => isoToDayMin(c.departure, date);
  if (p.anchor === "arrive")
    return (
      // same day only: before the first connection of the day the API also lists last night's
      cs
        .filter((c) => arr(c) <= at && dep(c) >= 0)
        .sort((a, b) => arr(b) - arr(a) || dep(b) - dep(a))[0] ?? null
    );
  return (
    cs
      .filter((c) => dep(c) >= at)
      .sort((a, b) => arr(a) - arr(b) || a.transfers - b.transfers)[0] ?? null
  );
}

/** The connection back: leaving at/after `fromMin`, arriving first, then fewest changes. */
export function pickReturn(cs: Connection[], date: string, fromMin: number): Connection | null {
  const arr = (c: Connection) => isoToDayMin(c.arrival, date);
  return (
    cs
      .filter((c) => isoToDayMin(c.departure, date) >= fromMin)
      .sort((a, b) => arr(a) - arr(b) || a.transfers - b.transfers)[0] ?? null
  );
}

/* ---------- walking time along the route ---------- */

/**
 * Walking minutes at each profile sample, scaled so that the end matches the route's stated
 * walking time (`totalMin`, from the pipeline) – the profile sum differs by a few minutes.
 */
export function walkProfile(p: Pick<Profile, "d" | "z">, totalMin: number | null): number[] {
  const cum = cumulativeMinutes(p.d, p.z);
  const end = cum[cum.length - 1] ?? 0;
  const k = totalMin != null && end > 0 ? totalMin / end : 1;
  return cum.map((c) => c * k);
}

/** walking minutes at `km` along the track (linear between samples) */
export function minutesAtKm(d: number[], cum: number[], km: number): number {
  const m = km * 1000;
  if (!d.length) return 0;
  if (m <= d[0]) return cum[0];
  for (let i = 1; i < d.length; i++)
    if (d[i] >= m) {
      const f = (m - d[i - 1]) / (d[i] - d[i - 1] || 1);
      return cum[i - 1] + (cum[i] - cum[i - 1]) * f;
    }
  return cum[cum.length - 1];
}

/** km along the track where the walking time reaches `min` (inverse of minutesAtKm) */
export function kmAtMinutes(d: number[], cum: number[], min: number): number {
  if (!d.length) return 0;
  if (min <= cum[0]) return d[0] / 1000;
  for (let i = 1; i < cum.length; i++)
    if (cum[i] >= min) {
      const f = (min - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return (d[i - 1] + (d[i] - d[i - 1]) * f) / 1000;
    }
  return d[d.length - 1] / 1000;
}

/* ---------- breaks ---------- */

/** Rules of thumb for break lengths (minutes). */
export const BREAK_MIN = { lunch: 45, picnic: 30, short: 15 } as const;
/** a lunch break only on hikes of at least this walking time */
export const LUNCH_FROM_MIN = 150;
/** max. distance from the track for a POI to count as "on the way" */
const NEAR_M: Record<string, number> = {
  food: 250,
  hut: 250,
  viewpoint: 150,
  peak: 150,
  water: 60,
};

export type BreakKind = "lunch" | "picnic" | "short";

export interface BreakStop {
  kind: BreakKind;
  /** the place (real POI), null = no POI there (picnic at about half time) */
  poi: Poi | null;
  /** walking minutes from the start to the break */
  walkMin: number;
  /** km along the track */
  km: number;
  minutes: number;
}

export interface BreakPlan {
  breaks: BreakStop[];
  /** food or hut somewhere along the way (not only at start/end) */
  foodOnWay: boolean;
  /** food/hut at the end of the route (for after the hike) */
  foodAtEnd: Poi | null;
}

interface Cand {
  poi: Poi;
  t: number;
}

const POI_NAME: Record<string, string> = {
  food: "Restaurant",
  hut: "Hütte",
  viewpoint: "Aussichtspunkt",
  peak: "Gipfel",
  water: "Brunnen",
};
export function poiLabel(p: Poi | null): string {
  if (!p) return "unterwegs";
  return p.name || POI_NAME[p.kind] || "Ort";
}

/**
 * Break suggestions from the POIs on the route:
 * - lunch (45 min) at the hut/restaurant closest to half of the walking time (window 20–85 %), on
 *   hikes ≥ 2½ h; without one a picnic (30 min) at a viewpoint/summit near half time, else at half
 *   time without a place;
 * - short breaks (15 min) at viewpoints, summits, then fountains, at least 45 min apart from each
 *   other, from the lunch, from start and end; about one per 2 h of walking (max. 3).
 */
export function planBreaks(pois: Poi[], d: number[], cum: number[]): BreakPlan {
  const total = cum[cum.length - 1] ?? 0;
  const cands: Cand[] = pois
    .filter((p) => NEAR_M[p.kind] != null && p.dist_to_track_m <= NEAR_M[p.kind])
    .map((p) => ({ poi: p, t: minutesAtKm(d, cum, p.km) }))
    .sort((a, b) => a.t - b.t);
  const isFood = (c: Cand) => c.poi.kind === "food" || c.poi.kind === "hut";
  const inWindow = (c: Cand, lo: number, hi: number) => c.t >= total * lo && c.t <= total * hi;
  const foodOnWay = cands.some((c) => isFood(c) && inWindow(c, 0.05, 0.95));
  const atEnd = cands.filter((c) => isFood(c) && c.t > total * 0.95);
  const foodAtEnd = atEnd.length ? atEnd[atEnd.length - 1].poi : null;

  const breaks: BreakStop[] = [];
  const closestToMid = (cs: Cand[]) =>
    [...cs].sort(
      (a, b) =>
        Math.abs(a.t - total / 2) - Math.abs(b.t - total / 2) ||
        Number(!!b.poi.name) - Number(!!a.poi.name),
    )[0];
  if (total >= LUNCH_FROM_MIN) {
    const food = closestToMid(cands.filter((c) => isFood(c) && inWindow(c, 0.2, 0.85)));
    if (food)
      breaks.push({
        kind: "lunch",
        poi: food.poi,
        walkMin: food.t,
        km: food.poi.km,
        minutes: BREAK_MIN.lunch,
      });
    else {
      const view = closestToMid(
        cands.filter(
          (c) => (c.poi.kind === "viewpoint" || c.poi.kind === "peak") && inWindow(c, 0.3, 0.75),
        ),
      );
      breaks.push({
        kind: "picnic",
        poi: view?.poi ?? null,
        walkMin: view ? view.t : total / 2,
        km: view ? view.poi.km : kmAtMinutes(d, cum, total / 2),
        minutes: BREAK_MIN.picnic,
      });
    }
  }
  const nShort = total < 60 ? 0 : total < LUNCH_FROM_MIN ? 1 : Math.min(3, Math.floor(total / 120));
  const rank = (p: Poi) =>
    (p.kind === "viewpoint" || p.kind === "peak" ? 0 : p.kind === "water" ? 2 : 1) +
    (p.name ? 0 : 0.5);
  const shortCands = cands
    .filter((c) => c.t >= 30 && c.t <= total - 20)
    .filter((c) => !breaks.some((b) => b.poi === c.poi))
    .sort(
      (a, b) => rank(a.poi) - rank(b.poi) || Math.abs(a.t - total / 2) - Math.abs(b.t - total / 2),
    );
  for (const c of shortCands) {
    if (breaks.filter((b) => b.kind === "short").length >= nShort) break;
    if (breaks.some((b) => Math.abs(b.walkMin - c.t) < 45)) continue;
    breaks.push({
      kind: "short",
      poi: c.poi,
      walkMin: c.t,
      km: c.poi.km,
      minutes: BREAK_MIN.short,
    });
  }
  breaks.sort((a, b) => a.walkMin - b.walkMin);
  return { breaks, foodOnWay, foodAtEnd };
}

/* ---------- the hike on the clock ---------- */

export interface TimedBreak extends BreakStop {
  /** clock minutes: arrive / leave the break place */
  at: number;
  until: number;
}

export interface Hike {
  start: number;
  breaks: TimedBreak[];
  end: number;
  walkMin: number;
  breakMin: number;
}

/** Clock times of the hike: walking time runs on, each break shifts the rest. */
export function hikeOnClock(start: number, walkMin: number, breaks: BreakStop[]): Hike {
  let shift = 0;
  const timed = [...breaks]
    .sort((a, b) => a.walkMin - b.walkMin)
    .map((b) => {
      const at = start + b.walkMin + shift;
      shift += b.minutes;
      return { ...b, at, until: at + b.minutes };
    });
  return { start, breaks: timed, end: start + walkMin + shift, walkMin, breakMin: shift };
}

/** Latest trailhead time to reach the end by sunset (null without sunset). */
export function latestStart(hike: Hike, sunset: string | null): number | null {
  const s = sunset ? hmToMin(sunset) : NaN;
  return Number.isFinite(s) ? s - (hike.end - hike.start) : null;
}

/** Sunset check: "late" = end after sunset, "tight" = less than 45 min before it. */
export function daylight(end: number, sunset: string | null): "ok" | "tight" | "late" | null {
  if (!sunset) return null;
  const s = hmToMin(sunset);
  if (!Number.isFinite(s)) return null;
  if (end > s) return "late";
  return end > s - 45 ? "tight" : "ok";
}

/** Day overview from leaving home to being back (null where unknown). Travel includes waiting. */
export interface DayTotals {
  leave: number | null;
  home: number | null;
  /** way there + way back, incl. changes and waiting for the return connection */
  travelMin: number | null;
  walkMin: number;
  breakMin: number;
}

export function dayTotals(hike: Hike, leave: number | null, home: number | null): DayTotals {
  return {
    leave,
    home,
    travelMin: leave != null && home != null ? hike.start - leave + (home - hike.end) : null,
    walkMin: hike.walkMin,
    breakMin: hike.breakMin,
  };
}
