/**
 * Public transport stops with every line that stops there (data/stops.json, pipeline/stops.py):
 * from the official Swiss timetable (GTFS, opentransportdata.swiss). Pure logic only – map layers
 * in map/stops.ts, texts in ui/stops.ts.
 *
 * Lines and directions come only from the timetable; nothing is guessed. The data is local – the
 * app needs no network for it. Only "Abfahrten …" asks transport.opendata.ch, on a click.
 */
import type { Route } from "../types";
import { distM, TRANSPORT_API } from "./lifts";

export type StopMode =
  "rail" | "tram" | "metro" | "bus" | "ship" | "aerial" | "funicular" | "other";

export const MODE_LABEL: Record<StopMode, string> = {
  rail: "Bahn",
  tram: "Tram",
  metro: "Metro",
  bus: "Bus",
  ship: "Schiff",
  aerial: "Seilbahn",
  funicular: "Standseilbahn",
  other: "Übrige",
};

/** symbol priority: the first mode a stop has decides its symbol */
export const MODE_ORDER: StopMode[] = [
  "rail",
  "metro",
  "ship",
  "tram",
  "funicular",
  "aerial",
  "bus",
  "other",
];

/** "major" stops appear early (rail, metro, ship), the rest close up */
export const MAJOR_MODES: ReadonlySet<StopMode> = new Set(["rail", "metro", "ship"]);
export const STOP_ZOOM = { major: 10.5, minor: 13, majorLabel: 12, minorLabel: 15 };

export interface StopsSource {
  name: string;
  url: string | null;
  terms: string;
  file: string | null;
  year: number | null;
  valid_from: string | null;
  valid_to: string | null;
  feed_version: string | null;
  retrieved: string;
}

/** [label, route_type, agency index, category (route_desc), long name or ""] */
export type LineRow = [string, number, number, string, string];
/** [line index, head sign indexes, more directions] or [line index, -1] = ends here */
export type StopLineRow = [number, number[], number?] | [number, -1];
/** [name, lon, lat, mode bits, platforms, lines, UIC/DiDok number or ""] */
export type StopRow = [string, number, number, number, number, StopLineRow[], string];

export interface StopsData {
  version: 1;
  source: StopsSource;
  modes: StopMode[];
  types: Record<string, string>;
  agencies: string[];
  heads: string[];
  lines: LineRow[];
  stops: StopRow[];
}

export function isStopsData(d: unknown): d is StopsData {
  if (!d || typeof d !== "object") return false;
  const o = d as Partial<StopsData>;
  return (
    o.version === 1 &&
    !!o.source &&
    Array.isArray(o.modes) &&
    Array.isArray(o.lines) &&
    Array.isArray(o.stops) &&
    Array.isArray(o.heads) &&
    Array.isArray(o.agencies)
  );
}

// ------------------------------------------------------------------------------------------
// modes and lines
// ------------------------------------------------------------------------------------------

export function stopModes(d: StopsData, bits: number): StopMode[] {
  return d.modes.filter((_, i) => bits & (1 << i));
}

export function primaryMode(modes: StopMode[]): StopMode {
  return MODE_ORDER.find((m) => modes.includes(m)) ?? "other";
}

/** Same grouping as pipeline/stops.py `route_mode` (basic GTFS + extended HVT types). */
export function routeMode(rt: number): StopMode {
  const basic: Record<number, StopMode> = {
    0: "tram",
    1: "metro",
    2: "rail",
    3: "bus",
    4: "ship",
    5: "funicular",
    6: "aerial",
    7: "funicular",
    11: "bus",
    12: "rail",
  };
  if (rt in basic) return basic[rt];
  if (rt >= 100 && rt < 200) return "rail";
  if ((rt >= 200 && rt < 300) || (rt >= 700 && rt < 900)) return "bus";
  if (rt >= 400 && rt < 500) return "metro";
  if (rt >= 900 && rt < 1000) return "tram";
  if ((rt >= 1000 && rt < 1100) || (rt >= 1200 && rt < 1300)) return "ship";
  if (rt === 1303) return "other";
  if ((rt >= 1300 && rt < 1400) || rt === 1701) return "aerial";
  if (rt >= 1400 && rt < 1500) return "funicular";
  return "other";
}

/**
 * Transport categories of the Swiss timetable (route_desc). Only well-known codes are spelled
 * out; any other code shows the GTFS route type label instead.
 */
export const CATEGORY_LABEL: Record<string, string> = {
  B: "Bus",
  BN: "Nachtbus",
  EXB: "Expressbus",
  RUB: "Rufbus",
  EV: "Ersatzverkehr",
  T: "Tram",
  M: "Metro",
  S: "S-Bahn",
  SN: "Nacht-S-Bahn",
  R: "Regio",
  RB: "Regionalbahn",
  RE: "RegioExpress",
  IR: "InterRegio",
  IC: "InterCity",
  EC: "EuroCity",
  ICE: "ICE",
  TGV: "TGV",
  RJX: "Railjet Xpress",
  NJ: "Nightjet",
  TER: "TER",
  PE: "Panorama Express",
  EXT: "Extrazug",
  CC: "Zahnradbahn",
  BAT: "Schiff",
  FAE: "Fähre",
  FUN: "Standseilbahn",
  GB: "Gondelbahn",
  PB: "Luftseilbahn",
  SL: "Sesselbahn",
  ASC: "Aufzug",
  TX: "Taxi",
};

export interface StopLine {
  index: number;
  label: string;
  mode: StopMode;
  /** category in words (S-Bahn, Bus, Gondelbahn …) */
  kind: string;
  category: string;
  agency: string;
  /** directions of the departing trips, most frequent first */
  dirs: string[];
  /** directions not listed */
  more: number;
  /** the line only ends here (no departures) */
  endsHere: boolean;
  longName: string;
}

export function lineKind(d: StopsData, row: LineRow): string {
  return CATEGORY_LABEL[row[3]] ?? d.types[String(row[1])] ?? MODE_LABEL[routeMode(row[1])];
}

/** Text on the line chip: bare train numbers get their category ("5" → "S 5"); buses, trams and
 * all other labels stay as in the timetable. */
export function lineChip(row: LineRow): string {
  const [label, , , cat] = row;
  if (/^\d+$/.test(label) && cat && !["B", "BN", "T", "M", "EXB", "RUB"].includes(cat))
    return `${cat} ${label}`;
  return label;
}

export function stopLines(d: StopsData, s: StopRow): StopLine[] {
  const out: StopLine[] = [];
  for (const e of s[5]) {
    const row = d.lines[e[0]];
    if (!row) continue;
    const ends = e[1] === -1;
    const heads = ends ? [] : (e[1] as number[]);
    out.push({
      index: e[0],
      label: lineChip(row),
      mode: routeMode(row[1]),
      kind: lineKind(d, row),
      category: row[3],
      agency: d.agencies[row[2]] ?? "",
      dirs: heads.map((h) => d.heads[h]).filter((x): x is string => !!x),
      more: ends ? 0 : (e[2] ?? 0),
      endsHere: ends,
      longName: row[4],
    });
  }
  return out;
}

/** Lines grouped by mode in symbol order (rail first). */
export function groupLines(lines: StopLine[]): { mode: StopMode; lines: StopLine[] }[] {
  return MODE_ORDER.map((mode) => ({ mode, lines: lines.filter((l) => l.mode === mode) })).filter(
    (g) => g.lines.length,
  );
}

// ------------------------------------------------------------------------------------------
// validity
// ------------------------------------------------------------------------------------------

const dmy = (iso: string | null): string | null => {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
};

/** "Fahrplan 2027, gültig 13.12.2026–11.12.2027" */
export function validityText(src: StopsSource): string {
  const head = src.year ? `Fahrplan ${src.year}` : "Fahrplan";
  const a = dmy(src.valid_from);
  const b = dmy(src.valid_to);
  if (a && b) return `${head}, gültig ${a}–${b}`;
  if (b) return `${head}, gültig bis ${b}`;
  return `${head}, Gültigkeit unbekannt`;
}

/** "expired" after the last day, "future" before the first day, else "ok" */
export function validityState(src: StopsSource, today: Date): "ok" | "expired" | "future" {
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(
    today.getDate(),
  ).padStart(2, "0")}`;
  if (src.valid_to && iso > src.valid_to) return "expired";
  if (src.valid_from && iso < src.valid_from) return "future";
  return "ok";
}

// ------------------------------------------------------------------------------------------
// map features
// ------------------------------------------------------------------------------------------

export interface StopProps {
  i: number;
  /** symbol mode */
  m: StopMode;
  /** 1 = major (rail, metro, ship), 0 = the rest */
  big: 0 | 1;
  n: string;
}

export function stopFeatures(d: StopsData): GeoJSON.FeatureCollection<GeoJSON.Point, StopProps> {
  return {
    type: "FeatureCollection",
    features: d.stops.map((s, i) => {
      const m = primaryMode(stopModes(d, s[3]));
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [s[1], s[2]] },
        properties: { i, m, big: MAJOR_MODES.has(m) ? 1 : 0, n: s[0] },
      };
    }),
  };
}

// ------------------------------------------------------------------------------------------
// spatial index and route ends
// ------------------------------------------------------------------------------------------

const CELL = 0.01; // degrees (≈ 0.8 × 1.1 km)

export interface StopIndex {
  data: StopsData;
  grid: Map<string, number[]>;
}

const cellKey = (x: number, y: number) => `${x},${y}`;

export function indexStops(d: StopsData): StopIndex {
  const grid = new Map<string, number[]>();
  d.stops.forEach((s, i) => {
    const k = cellKey(Math.floor(s[1] / CELL), Math.floor(s[2] / CELL));
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(i);
  });
  return { data: d, grid };
}

export function stopsNear(
  ix: StopIndex,
  lon: number,
  lat: number,
  radiusM: number,
): { i: number; distM: number }[] {
  const r = Math.ceil(radiusM / 700) + 1;
  const cx = Math.floor(lon / CELL);
  const cy = Math.floor(lat / CELL);
  const out: { i: number; distM: number }[] = [];
  for (let x = cx - r; x <= cx + r; x++)
    for (let y = cy - r; y <= cy + r; y++)
      for (const i of ix.grid.get(cellKey(x, y)) ?? []) {
        const s = ix.data.stops[i];
        const dm = distM([lon, lat], [s[1], s[2]]);
        if (dm <= radiusM) out.push({ i, distM: dm });
      }
  return out.sort((a, b) => a.distM - b.distM);
}

/** Name for comparing OSM and timetable spellings ("Grindelwald, Terminal" = "Grindelwald Terminal"). */
export function normName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.,;:()\-–/'’"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** a stop of the same name counts up to this far from the route end */
export const ROUTE_STOP_NAME_M = 1500;
/** without a name match: the nearest timetable stop up to this far */
export const ROUTE_STOP_NEAR_M = 400;

export interface RouteStop {
  i: number;
  distM: number;
  /** "name" = same name as pt_start/pt_end; "near" = nearest stop to the route end */
  by: "name" | "near";
}

function endStop(ix: StopIndex, lon: number, lat: number, name: string | null): RouteStop | null {
  if (name) {
    const want = normName(name);
    const hit = stopsNear(ix, lon, lat, ROUTE_STOP_NAME_M).find(
      (c) => normName(ix.data.stops[c.i][0]) === want,
    );
    if (hit) return { ...hit, by: "name" };
  }
  const near = stopsNear(ix, lon, lat, ROUTE_STOP_NEAR_M)[0];
  return near ? { ...near, by: "near" } : null;
}

/** Timetable stops at start and end of a route (end empty for loops and there-and-back). */
export function stopsForRoute(
  ix: StopIndex,
  route: Pick<Route, "start" | "end" | "type" | "pt_start" | "pt_end">,
): { start: RouteStop | null; end: RouteStop | null } {
  const start = route.start ? endStop(ix, route.start.lon, route.start.lat, route.pt_start) : null;
  const sameEnd =
    !route.end ||
    route.type !== "one-way" ||
    (route.start && distM([route.start.lon, route.start.lat], [route.end.lon, route.end.lat]) < 50);
  const end =
    sameEnd || !route.end ? null : endStop(ix, route.end.lon, route.end.lat, route.pt_end);
  return { start, end };
}

// ------------------------------------------------------------------------------------------
// departures (transport.opendata.ch, on request only)
// ------------------------------------------------------------------------------------------

/** stationboard by the stop number from the timetable; null without a number */
export function boardUrl(s: StopRow, limit = 8): string | null {
  return /^\d{7}$/.test(s[6]) ? `${TRANSPORT_API}/stationboard?id=${s[6]}&limit=${limit}` : null;
}

/** fallback: stop search by position (no number in the timetable) */
export function stopLocationsUrl(s: StopRow): string {
  return `${TRANSPORT_API}/locations?x=${s[2].toFixed(5)}&y=${s[1].toFixed(5)}&type=station`;
}
