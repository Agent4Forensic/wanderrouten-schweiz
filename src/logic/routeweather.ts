/**
 * Weather along the planned hike (TODO „Wetter entlang der geplanten Wanderung“, DECISIONS Nr. 80).
 *
 * Source: Open-Meteo forecast API (CC BY 4.0, non-commercial free use), model
 * `meteoswiss_icon_seamless` = MeteoSwiss ICON-CH1 (1 km, 33 h) followed by ICON-CH2 (2 km, 120 h);
 * UV index is not an ICON-CH output and comes from Open-Meteo `best_match` (same request). Beyond the
 * ICON-CH horizon the whole day is taken from `best_match` and labelled as the coarser model.
 *
 * The route is cut into sections of ~2.5 km (at most 12); each section is queried at its highest
 * sample with that height (`elevation`, Open-Meteo corrects the temperature with the lapse rate).
 * All sections go into ONE request for the one planned day. The walking schedule (Swiss formula,
 * breaks) gives the clock window of each section, and the hourly values in that window are rated
 * with the thresholds below (rules of thumb, not official warnings).
 *
 * Pure logic except `loadRouteForecast`/`loadModelRuns` (cache-first via apicache, 1 h).
 */
import { cachedJson, HOUR } from "../data/apicache";
import type { Profile } from "../types";
import { hikeOnClock, minutesAtKm, type BreakStop } from "./trip";

/* ---------- sections and query points ---------- */

export const SECTION_KM = 2.5;
export const MAX_SECTIONS = 12;

export interface Section {
  i: number;
  /** km along the walking direction */
  fromKm: number;
  toKm: number;
  /** query point: highest sample of the section (thunder, wind and cold are worst up there) */
  lat: number;
  lon: number;
  z: number;
  zMin: number;
  /** walking minutes from the start (without breaks) at the section's start and end */
  w0: number;
  w1: number;
  /** track of the section [lon, lat] (for the map) */
  coords: [number, number][];
}

type Prof = Pick<Profile, "d" | "z" | "lon" | "lat">;

/**
 * Sections of about `sectionKm` (equal lengths), at most `maxN` – longer routes get longer sections,
 * so one request never carries more than `maxN` points.
 */
export function makeSections(
  p: Prof,
  cum: number[],
  sectionKm = SECTION_KM,
  maxN = MAX_SECTIONS,
): Section[] {
  const n = p.d.length;
  if (n < 2) return [];
  const L = p.d[n - 1];
  const count = Math.max(1, Math.min(maxN, Math.round(L / 1000 / sectionKm)));
  const out: Section[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const a = (L * k) / count;
    const b = (L * (k + 1)) / count;
    let best = -1;
    let zMin = Infinity;
    const coords: [number, number][] = [];
    while (j < n && p.d[j] < a) j++;
    // map line from the last sample at/before `a` to the first at/after `b`: sections join up
    let i = j < n && p.d[j] === a ? j : Math.max(0, j - 1);
    for (; i < n && p.d[i] <= b; i++) {
      coords.push([p.lon[i], p.lat[i]]);
      if (p.d[i] < a) continue;
      if (best < 0 || p.z[i] > p.z[best]) best = i;
      zMin = Math.min(zMin, p.z[i]);
    }
    if (i < n && p.d[i - 1] < b) coords.push([p.lon[i], p.lat[i]]);
    if (best < 0) {
      // sparse profile: nearest sample to the middle
      const mid = (a + b) / 2;
      best = p.d.reduce((bi, d, ii) => (Math.abs(d - mid) < Math.abs(p.d[bi] - mid) ? ii : bi), 0);
      zMin = p.z[best];
    }
    out.push({
      i: k,
      fromKm: a / 1000,
      toKm: b / 1000,
      lat: p.lat[best],
      lon: p.lon[best],
      z: p.z[best],
      zMin,
      w0: minutesAtKm(p.d, cum, a / 1000),
      w1: minutesAtKm(p.d, cum, b / 1000),
      coords,
    });
  }
  return out;
}

/* ---------- section times on the clock ---------- */

export interface Timed {
  start: number;
  breaks: Pick<BreakStop, "walkMin" | "minutes">[];
}

/** Clock minute at walking minute `w`; breaks at or before `w` are included (rest done). */
export function clockAtWalk(h: Timed, w: number): number {
  let c = h.start + w;
  for (const b of h.breaks) if (b.walkMin <= w) c += b.minutes;
  return c;
}

/** [enter, leave] of each section on the clock; a break on a boundary counts to the earlier one. */
export function sectionWindows(secs: Section[], h: Timed): { from: number; to: number }[] {
  return secs.map((s, k) => {
    const from = k === 0 ? h.start : clockAtWalk(h, s.w0);
    return { from, to: Math.max(from, clockAtWalk(h, s.w1)) };
  });
}

/* ---------- forecast request ---------- */

export const OM_API = "https://api.open-meteo.com/v1/forecast";
export const OM_MODEL = "meteoswiss_icon_seamless";
const FALLBACK = "best_match";
export const HOURLY_VARS = [
  "temperature_2m",
  "apparent_temperature",
  "precipitation",
  "precipitation_probability",
  "weather_code",
  "cape",
  "wind_gusts_10m",
  "uv_index",
  "sunshine_duration",
] as const;
type Var = (typeof HOURLY_VARS)[number];

/** Rounded query point: ~100 m and 10 m height, so neighbouring plans share a cached answer. */
export function queryPoint(s: Pick<Section, "lat" | "lon" | "z">): {
  lat: string;
  lon: string;
  z: string;
} {
  return {
    lat: s.lat.toFixed(3),
    lon: s.lon.toFixed(3),
    z: String(Math.round(s.z / 10) * 10),
  };
}

/** One request for all sections and the one planned day (YYYY-MM-DD, local Swiss time). */
export function routeForecastUrl(secs: Pick<Section, "lat" | "lon" | "z">[], date: string): string {
  const pts = secs.map(queryPoint);
  const q = new URLSearchParams({
    latitude: pts.map((p) => p.lat).join(","),
    longitude: pts.map((p) => p.lon).join(","),
    elevation: pts.map((p) => p.z).join(","),
    hourly: HOURLY_VARS.join(","),
    models: `${OM_MODEL},${FALLBACK}`,
    timezone: "Europe/Zurich",
    start_date: date,
    end_date: date,
  });
  return `${OM_API}?${q}`;
}

export interface Hour {
  /** clock hour 0–23 of the planned day */
  h: number;
  temp: number | null;
  feels: number | null;
  mm: number | null;
  prob: number | null;
  code: number | null;
  cape: number | null;
  gust: number | null;
  uv: number | null;
  /** sunshine in this hour, minutes */
  sunMin: number | null;
}

export interface PointForecast {
  /** height Open-Meteo used (= the one we sent) */
  elevation: number | null;
  hours: Hour[];
}

/** "icon-ch": MeteoSwiss ICON-CH1/CH2; "global": Open-Meteo best_match (ICON-CH does not reach the day) */
export type ModelKind = "icon-ch" | "global";

export interface RouteForecast {
  date: string;
  model: ModelKind;
  points: PointForecast[];
}

type OmPoint = {
  elevation?: number;
  hourly?: Record<string, (number | string | null)[] | undefined>;
};

/** hours of the hike day that must be in the model for it to count (05:00–21:00) */
const CORE_HOURS = [5, 21] as const;

/**
 * Parse the answer (one object or an array, one per point). Takes ICON-CH where it covers the core
 * hours of the day at every point, else the whole day from `best_match`. Null when neither has data.
 */
export function parseRouteForecast(json: unknown, date: string): RouteForecast | null {
  const arr = (Array.isArray(json) ? json : [json]) as OmPoint[];
  if (!arr.length || !arr.every((p) => p && typeof p === "object" && p.hourly)) return null;
  const col = (p: OmPoint, v: Var, m: string) =>
    (p.hourly?.[`${v}_${m}`] ?? p.hourly?.[v]) as (number | null)[] | undefined;
  const covers = (m: string) =>
    arr.every((p) => {
      const t = col(p, "temperature_2m", m);
      if (!t) return false;
      for (let h = CORE_HOURS[0]; h <= CORE_HOURS[1]; h++) if (t[h] == null) return false;
      return true;
    });
  const model: ModelKind | null = covers(OM_MODEL) ? "icon-ch" : covers(FALLBACK) ? "global" : null;
  if (!model) return null;
  const m = model === "icon-ch" ? OM_MODEL : FALLBACK;
  const points = arr.map((p): PointForecast => {
    const times = (p.hourly?.time ?? []) as string[];
    const get = (v: Var, i: number, mm = m): number | null => {
      const x = col(p, v, mm)?.[i];
      return typeof x === "number" && Number.isFinite(x) ? x : null;
    };
    const hours: Hour[] = [];
    times.forEach((t, i) => {
      if (typeof t !== "string" || t.slice(0, 10) !== date) return;
      const sun = get("sunshine_duration", i);
      hours.push({
        h: Number(t.slice(11, 13)),
        temp: get("temperature_2m", i),
        feels: get("apparent_temperature", i),
        mm: get("precipitation", i),
        prob: get("precipitation_probability", i),
        code: get("weather_code", i),
        cape: get("cape", i),
        gust: get("wind_gusts_10m", i),
        // ICON-CH has no UV index: always from best_match
        uv: get("uv_index", i, model === "icon-ch" ? FALLBACK : m),
        sunMin: sun == null ? null : Math.round(sun / 60),
      });
    });
    return { elevation: typeof p.elevation === "number" ? p.elevation : null, hours };
  });
  return { date, model, points };
}

/* ---------- rating ---------- */

export type Level = 0 | 1 | 2;
export type Hazard = "thunder" | "rain" | "snow" | "wind" | "heat" | "cold" | "uv";

/**
 * Thresholds (rules of thumb, DECISIONS Nr. 80):
 * - thunder: WMO code 95–99 → 2; CAPE ≥ 1000 J/kg with rain ≥ 30 % → 2; CAPE ≥ 400 J/kg with rain
 *   ≥ 20 %, or CAPE ≥ 1500 J/kg → 1 (CAPE = energy for rising air; it needs a trigger/showers)
 * - rain: ≥ 2.5 mm/h (WMO "moderate") or ≥ 70 % with ≥ 0.5 mm/h → 2; ≥ 40 % or ≥ 0.3 mm/h → 1
 * - snow (codes 71–77, 85, 86): ≥ 1 mm/h water → 2, else 1
 * - gusts: ≥ 70 km/h → 2 (Bft 8–9, unsafe on ridges), ≥ 50 km/h → 1 (Bft 7); as in rateDay
 * - heat (felt temperature): ≥ 30 °C → 2, ≥ 26 °C → 1; cold: ≤ −20 °C → 2, ≤ −10 °C → 1
 * - UV index ≥ 6 (WHO "high") → 1; never 2 – sun protection helps
 */
export const LIMITS = {
  thunderCape2: 1000,
  thunderProb2: 30,
  thunderCape1: 400,
  thunderProb1: 20,
  thunderCapeAlone: 1500,
  rainMm2: 2.5,
  rainProb2: 70,
  rainProbMm2: 0.5,
  rainProb1: 40,
  rainMm1: 0.3,
  snowMm2: 1,
  gust2: 70,
  gust1: 50,
  heat2: 30,
  heat1: 26,
  cold2: -20,
  cold1: -10,
  uv1: 6,
} as const;

const isSnow = (c: number | null) => c != null && ((c >= 71 && c <= 77) || c === 85 || c === 86);

export function rateHour(x: Hour): Partial<Record<Hazard, Level>> {
  const L = LIMITS;
  const r: Partial<Record<Hazard, Level>> = {};
  const prob = x.prob ?? 0;
  const mm = x.mm ?? 0;
  const cape = x.cape ?? 0;
  if ((x.code ?? 0) >= 95 || (cape >= L.thunderCape2 && prob >= L.thunderProb2)) r.thunder = 2;
  else if ((cape >= L.thunderCape1 && prob >= L.thunderProb1) || cape >= L.thunderCapeAlone)
    r.thunder = 1;
  if (isSnow(x.code)) r.snow = mm >= L.snowMm2 ? 2 : 1;
  else if (mm >= L.rainMm2 || (prob >= L.rainProb2 && mm >= L.rainProbMm2)) r.rain = 2;
  else if (prob >= L.rainProb1 || mm >= L.rainMm1) r.rain = 1;
  if (x.gust != null) {
    if (x.gust >= L.gust2) r.wind = 2;
    else if (x.gust >= L.gust1) r.wind = 1;
  }
  const f = x.feels ?? x.temp;
  if (f != null) {
    if (f >= L.heat2) r.heat = 2;
    else if (f >= L.heat1) r.heat = 1;
    else if (f <= L.cold2) r.cold = 2;
    else if (f <= L.cold1) r.cold = 1;
  }
  if (x.uv != null && x.uv >= L.uv1) r.uv = 1;
  return r;
}

export interface Finding {
  hazard: Hazard;
  level: Level;
  /** first hour with this level */
  hour: number;
}

export interface SectionWx {
  /** null = no forecast for the time there */
  level: Level | null;
  findings: Finding[];
  /** hours used (the clock hours the hiker is in this section) */
  hours: Hour[];
  from: number;
  to: number;
}

/** clock hours touched by [from, to] (at least the hour of `from`) */
export function hoursIn(from: number, to: number): number[] {
  const a = Math.floor(from / 60);
  const b = Math.max(a, Math.ceil(to / 60) - 1);
  const out: number[] = [];
  for (let h = a; h <= b; h++) out.push(h);
  return out;
}

const ORDER: Hazard[] = ["thunder", "wind", "rain", "snow", "heat", "cold", "uv"];

export function rateSection(pf: PointForecast | undefined, from: number, to: number): SectionWx {
  const want = hoursIn(from, to);
  const hours = want.map((h) => pf?.hours.find((x) => x.h === h)).filter((x): x is Hour => !!x);
  if (!pf || hours.length < want.length) return { level: null, findings: [], hours: [], from, to };
  const worst = new Map<Hazard, Finding>();
  for (const x of hours) {
    const r = rateHour(x);
    for (const k of ORDER) {
      const lv = r[k];
      if (!lv) continue;
      const cur = worst.get(k);
      if (!cur || lv > cur.level) worst.set(k, { hazard: k, level: lv, hour: x.h });
    }
  }
  const findings = ORDER.filter((k) => worst.has(k)).map((k) => worst.get(k)!);
  findings.sort((a, b) => b.level - a.level || ORDER.indexOf(a.hazard) - ORDER.indexOf(b.hazard));
  const level = findings.reduce<Level>((m, f) => (f.level > m ? f.level : m), 0);
  return { level, findings, hours, from, to };
}

/* ---------- risk score and start-time recommendation ---------- */

/** weight per hour spent in a hazard, by level (index 1 / 2) */
export const WEIGHT: Record<Hazard, [number, number]> = {
  thunder: [3, 10],
  wind: [2, 6],
  rain: [1, 4],
  snow: [1, 4],
  heat: [1, 3],
  cold: [0.5, 2],
  uv: [0.5, 0.5],
};

/** Minutes-weighted risk of one walk on the clock; null if any hour has no forecast. */
export function riskScore(
  secs: Section[],
  fc: RouteForecast,
  h: Timed,
): {
  score: number;
  top: { hazard: Hazard; sec: number; hour: number; part: number } | null;
} | null {
  let score = 0;
  let top: { hazard: Hazard; sec: number; hour: number; part: number } | null = null;
  const wins = sectionWindows(secs, h);
  for (const [k, w] of wins.entries()) {
    const pf = fc.points[k];
    if (!pf) return null;
    for (const hh of hoursIn(w.from, w.to)) {
      const x = pf.hours.find((y) => y.h === hh);
      if (!x) return null;
      const overlap = Math.max(0, Math.min(w.to, (hh + 1) * 60) - Math.max(w.from, hh * 60));
      if (!overlap) continue;
      const r = rateHour(x);
      for (const z of ORDER) {
        const lv = r[z];
        if (!lv) continue;
        const part = (WEIGHT[z][lv - 1] * overlap) / 60;
        score += part;
        if (!top || part > top.part) top = { hazard: z, sec: k, hour: hh, part };
      }
    }
  }
  return { score, top };
}

export interface StartAdvice {
  /** suggested trailhead time (clock minutes) */
  start: number;
  current: number;
  /** range searched (dawn-limited) */
  earliest: number;
  latest: number;
  score: number;
  currentScore: number;
  /** what is avoided (from the current plan) */
  hazard: Hazard;
  sec: number;
  hour: number;
}

export interface AdviceInput {
  secs: Section[];
  fc: RouteForecast;
  walkMin: number;
  breaks: BreakStop[];
  current: number;
  /** sunset as clock minutes, or null */
  sunset: number | null;
  /** sunrise as clock minutes: no suggested start before dawn (sunrise − 30 min) */
  sunrise?: number | null;
  from?: number;
  to?: number;
  step?: number;
}

/** first light: civil twilight begins roughly this long before sunrise in Switzerland */
export const DAWN_MIN = 30;
/** reserve before sunset for a suggested start */
export const SUNSET_RESERVE = 30;

/**
 * Lowest-risk trailhead time between 05:00 and 12:00 (10-min steps), not before dawn (sunrise − 30
 * min). Only a suggestion when it lowers
 * the risk clearly (at least 1 point and 30 %), the end stays ≥ 30 min before sunset and the
 * forecast covers the whole walk. Ties: the time closest to the current one.
 */
export function adviseStart(a: AdviceInput): StartAdvice | null {
  const { to = 720, step = 10 } = a;
  const dawn = a.sunrise != null ? Math.ceil((a.sunrise - DAWN_MIN) / step) * step : 0;
  const from = Math.max(a.from ?? 300, dawn);
  const at = (s: number) => {
    const hk = hikeOnClock(s, a.walkMin, a.breaks);
    if (a.sunset != null && hk.end > a.sunset - SUNSET_RESERVE) return null;
    return riskScore(a.secs, a.fc, { start: s, breaks: a.breaks });
  };
  const cur = riskScore(a.secs, a.fc, { start: a.current, breaks: a.breaks });
  if (!cur || !cur.top || cur.score <= 0) return null;
  let best: { s: number; score: number } | null = null;
  for (let s = from; s <= to; s += step) {
    const r = at(s);
    if (!r) continue;
    if (
      !best ||
      r.score < best.score - 1e-9 ||
      (Math.abs(r.score - best.score) < 1e-9 &&
        Math.abs(s - a.current) < Math.abs(best.s - a.current))
    )
      best = { s, score: r.score };
  }
  if (!best || Math.abs(best.s - a.current) < step) return null;
  const gain = cur.score - best.score;
  if (gain < 1 || gain < cur.score * 0.3) return null;
  return {
    start: best.s,
    current: a.current,
    earliest: from,
    latest: to,
    score: best.score,
    currentScore: cur.score,
    hazard: cur.top.hazard,
    sec: cur.top.sec,
    hour: cur.top.hour,
  };
}

/* ---------- texts ---------- */

export const HAZARD_TEXT: Record<Hazard, [string, string]> = {
  thunder: ["Gewitter möglich", "Gewitterrisiko"],
  rain: ["Regen möglich", "Regen"],
  snow: ["Schneefall möglich", "Schneefall"],
  wind: ["Böig", "Sturmböen"],
  heat: ["Warm", "Hitze"],
  cold: ["Kalt", "Sehr kalt"],
  uv: ["Starke Sonne (UV)", "Starke Sonne (UV)"],
};

/** "Gewitterrisiko ab 14 Uhr" */
export function findingText(f: Finding): string {
  return `${HAZARD_TEXT[f.hazard][f.level - 1]} ab ${f.hour} Uhr`;
}

/* ---------- loading ---------- */

export interface LoadedForecast extends RouteForecast {
  /** fetch time (ms) */
  at: number;
  /** older stored answer, the server was not reachable */
  stale: boolean;
}

/** Forecast for the sections on `date`, cache-first (1 h). Null when there is no forecast data. */
export async function loadRouteForecast(
  secs: Section[],
  date: string,
): Promise<LoadedForecast | null> {
  if (!secs.length) return null;
  const r = await cachedJson<unknown>(routeForecastUrl(secs, date), { ttlMs: HOUR });
  const fc = parseRouteForecast(r.data, date);
  return fc ? { ...fc, at: r.at, stale: r.stale } : null;
}

export interface ModelRun {
  model: "ICON-CH1" | "ICON-CH2";
  /** model start (initialisation), unix ms */
  init: number;
  /** last forecast time of this run, unix ms */
  end: number;
}

interface OmMeta {
  last_run_initialisation_time?: number;
  data_end_time?: number;
}

export function parseMeta(model: ModelRun["model"], j: OmMeta): ModelRun | null {
  const init = j.last_run_initialisation_time;
  const end = j.data_end_time;
  return typeof init === "number" && typeof end === "number"
    ? { model, init: init * 1000, end: end * 1000 }
    : null;
}

/** Runs of ICON-CH1 and ICON-CH2 (Open-Meteo model status, cache 1 h); missing ones left out. */
export async function loadModelRuns(): Promise<ModelRun[]> {
  const one = (id: string, model: ModelRun["model"]) =>
    cachedJson<OmMeta>(`https://api.open-meteo.com/data/${id}/static/meta.json`, { ttlMs: HOUR })
      .then((r) => parseMeta(model, r.data))
      .catch(() => null);
  const runs = await Promise.all([
    one("meteoswiss_icon_ch1", "ICON-CH1"),
    one("meteoswiss_icon_ch2", "ICON-CH2"),
  ]);
  return runs.filter((x): x is ModelRun => !!x);
}

/**
 * The run that delivered the hike's hours: ICON-CH1 when its run reaches the end of the walk, else
 * ICON-CH2 (the seamless model switches there). `endMs` = end of the walk as unix ms.
 */
export function runFor(runs: ModelRun[], endMs: number): ModelRun | null {
  const ch1 = runs.find((r) => r.model === "ICON-CH1");
  if (ch1 && ch1.end >= endMs) return ch1;
  return runs.find((r) => r.model === "ICON-CH2") ?? null;
}

/**
 * Unix ms of a clock minute on `date` in Europe/Zurich (CET/CEST: last Sunday of March/October,
 * switch at 01:00 UTC).
 */
export function zurichMs(date: string, min: number): number {
  const y = Number(date.slice(0, 4));
  const lastSun = (m: number) => {
    const d = new Date(Date.UTC(y, m + 1, 0));
    return Date.UTC(y, m, d.getUTCDate() - d.getUTCDay(), 1);
  };
  const base = Date.parse(`${date}T00:00:00Z`) + min * 60_000;
  const guessUtc = base - 3600_000;
  const summer = guessUtc >= lastSun(2) && guessUtc < lastSun(9);
  return base - (summer ? 2 : 1) * 3600_000;
}
