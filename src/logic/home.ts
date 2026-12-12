/**
 * "Mein Zuhause": a home place set once; every route then shows the straight-line distance, the
 * driving time and the typical travel time by bus and train from there. Pure logic (no DOM, no
 * storage) – state and requests are in src/state/home.ts.
 *
 * - Straight line: local, at once (haversine to the route start).
 * - Car: OSRM table service on the public FOSSGIS server (the same service the trip planner uses
 *   for single routes, logic/car.ts): one source (home), up to TABLE_CHUNK destinations per request,
 *   so ~900 distinct route starts need ~10 requests. Computed once per home and kept.
 * - Bus and train: transport.opendata.ch for the opened route only, on the next ordinary weekday
 *   (Tue–Thu) leaving from 07:00 – labelled "typische Reisezeit (Werktag morgens)".
 *
 * Privacy: requests only carry the home coordinates rounded to 3 decimals (~100 m) and the name of
 * the home station; the search text of an address is only sent on an explicit click.
 */
import type { Route } from "../types";
import type { Connection } from "./connections";
import { haversineKm } from "./geo";

export type HomeKind = "station" | "city" | "address" | "geo";

export interface Home {
  /** shown name ("Bern", "Bern, Bundesplatz 3", "Mein Standort") */
  name: string;
  lat: number;
  lon: number;
  kind: HomeKind;
  /** station used for bus and train (name as transport.opendata.ch knows it); null = unknown yet */
  station: string | null;
}

export const HOME_KIND_LABEL: Record<HomeKind, string> = {
  station: "Haltestelle",
  city: "Ort",
  address: "Adresse",
  geo: "Standort",
};

const KINDS = new Set<HomeKind>(["station", "city", "address", "geo"]);
const MAX_NAME = 200;

/** Rough box around Switzerland (with border areas): a home far outside is refused. */
export function nearSwitzerland(lat: number, lon: number): boolean {
  return lat > 45.4 && lat < 48.2 && lon > 5.5 && lon < 11.0;
}

/** Strict check of a stored or imported home (null if invalid). */
export function sanitizeHome(v: unknown): Home | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const { name, lat, lon, kind, station } = o;
  if (typeof name !== "string" || !name.trim() || name.length > MAX_NAME) return null;
  if (typeof lat !== "number" || typeof lon !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !nearSwitzerland(lat, lon)) return null;
  if (typeof kind !== "string" || !KINDS.has(kind as HomeKind)) return null;
  if (station != null && (typeof station !== "string" || station.length > MAX_NAME)) return null;
  return {
    name: name.trim(),
    lat,
    lon,
    kind: kind as HomeKind,
    station: typeof station === "string" && station.trim() ? station.trim() : null,
  };
}

/** Coordinates as sent to servers: 3 decimals (~100 m) – enough for travel times, not a doorstep. */
export const roundCoord = (x: number): number => Math.round(x * 1000) / 1000;

/** Identity of a home for stored results: a new home (other rounded position) means new values. */
export const homeKey = (h: Pick<Home, "lat" | "lon">): string =>
  `${roundCoord(h.lat).toFixed(3)},${roundCoord(h.lon).toFixed(3)}`;

/** Straight-line distance home → route start in km (null without start). */
export function crowKm(home: Pick<Home, "lat" | "lon"> | null, r: Route): number | null {
  if (!home || !r.start) return null;
  return haversineKm(home.lat, home.lon, r.start.lat, r.start.lon);
}

/* ---------- car: OSRM table ---------- */

const TABLE_API = "https://routing.openstreetmap.de/routed-car/table/v1/driving";
/**
 * Destinations per request. The FOSSGIS server answered 200 (tested 2026-12-12); 100 keeps each
 * request moderate while ~900 starts still need only ~10 requests.
 */
export const TABLE_CHUNK = 100;

/** Key of a route start for the car table (5 decimals, ~1 m: routes sharing a start share it). */
export const startKey = (p: { lat: number; lon: number }): string =>
  `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

/** Distinct route starts, in a stable order (sorted keys), so chunks – and cached URLs – repeat. */
export function driveTargets(routes: Route[]): string[] {
  const s = new Set<string>();
  for (const r of routes) if (r.start) s.add(startKey(r.start));
  return [...s].sort();
}

export function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

/** Table request: source 0 = home (rounded), destinations = the given start keys. */
export function tableUrl(home: Pick<Home, "lat" | "lon">, targets: string[]): string {
  const h = `${roundCoord(home.lon).toFixed(3)},${roundCoord(home.lat).toFixed(3)}`;
  return `${TABLE_API}/${[h, ...targets].join(";")}?sources=0&annotations=duration,distance`;
}

/** Driving result for one route start. */
export interface DriveCell {
  /** minutes without traffic */
  min: number;
  km: number;
  /** distance from the route start to the nearest road OSRM snapped to (m) */
  snapM: number;
}

export interface OsrmTable {
  code?: string;
  durations?: (number | null)[][];
  distances?: (number | null)[][];
  destinations?: { distance?: number | null }[];
}

/**
 * Cells of a table answer for `n` destinations (index 1..n in the answer, 0 is home).
 * null = no road route found; throws if the answer is not usable at all.
 */
export function parseTable(j: OsrmTable, n: number): (DriveCell | null)[] {
  if (j.code !== "Ok" || !j.durations?.[0]) throw new Error(`OSRM: ${j.code ?? "keine Antwort"}`);
  const dur = j.durations[0];
  const dist = j.distances?.[0] ?? [];
  if (dur.length !== n + 1) throw new Error("OSRM: unerwartete Grösse der Tabelle");
  const out: (DriveCell | null)[] = [];
  for (let i = 1; i <= n; i++) {
    const d = dur[i];
    const m = dist[i];
    const snap = j.destinations?.[i]?.distance;
    out.push(
      d == null || m == null || !Number.isFinite(d) || !Number.isFinite(m)
        ? null
        : { min: d / 60, km: m / 1000, snapM: snap != null && Number.isFinite(snap) ? snap : 0 },
    );
  }
  return out;
}

/** A road this far from the start means the drive ends before the trailhead (cable car, path). */
export const FAR_SNAP_M = 1000;

/* ---------- bus and train: typical weekday morning ---------- */

/** Departure time used for the "typical" connection. */
export const PT_TIME = "07:00";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Next ordinary weekday after today: the first Tuesday, Wednesday or Thursday (no Monday/Friday
 * timetable peculiarities). Public holidays are not checked.
 */
export function typicalWeekday(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() < 2 || d.getDay() > 4);
  return iso(d);
}

/** Stored result of the typical connection home station → route start station. */
export interface PtCell {
  /** minutes of the fastest connection, station to station (walks to/from stations not included) */
  min: number;
  transfers: number;
  /** date the connection was looked up for (YYYY-MM-DD) */
  date: string;
  from: string;
  to: string;
}

/** Fastest connection (fewest minutes, then fewest changes) → stored cell; null if none. */
export function ptCell(cs: Connection[], date: string, from: string, to: string): PtCell | null {
  const best = [...cs]
    .filter((c) => Number.isFinite(c.minutes))
    .sort((a, b) => a.minutes - b.minutes || a.transfers - b.transfers)[0];
  return best ? { min: best.minutes, transfers: best.transfers, date, from, to } : null;
}

/* ---------- formatting ---------- */

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

/** "8 km", "<1 km" */
export function fmtCrow(km: number): string {
  return km < 1 ? "<1 km" : `${nf0.format(km)} km`;
}

/** "45 min", "1 h 05 min" (rounded to 5 min: these are estimates) */
export function fmtTravel(min: number): string {
  const t = Math.max(5, Math.round(min / 5) * 5);
  const h = Math.floor(t / 60);
  const m = t % 60;
  return h ? (m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`) : `${m} min`;
}

/* ---------- address search (only on explicit click) ---------- */

const LOCATIONS_API = "https://transport.opendata.ch/v1/locations";

/** Address search at transport.opendata.ch (the search text is sent – the UI says so). */
export function addressSearchUrl(query: string): string {
  return `${LOCATIONS_API}?${new URLSearchParams({ query: query.trim().slice(0, 120), type: "address" })}`;
}

export interface LocationsAnswer {
  stations?: {
    name?: string | null;
    coordinate?: { x?: number | null; y?: number | null } | null;
  }[];
}

/** Address hits as homes (x = latitude, y = longitude in this API); duplicates by name dropped. */
export function parseAddresses(j: LocationsAnswer, limit = 8): Home[] {
  const out: Home[] = [];
  const seen = new Set<string>();
  for (const s of j.stations ?? []) {
    const h = sanitizeHome({
      name: s.name ?? "",
      lat: s.coordinate?.x,
      lon: s.coordinate?.y,
      kind: "address",
      station: null,
    });
    if (!h || seen.has(h.name)) continue;
    seen.add(h.name);
    out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}
