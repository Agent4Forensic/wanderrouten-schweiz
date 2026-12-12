/**
 * Mountain transport (data/lifts.json, pipeline/lifts.py): aerial lifts, funiculars and rack
 * railways from OpenStreetMap. Pure logic only – map layers in map/lifts.ts, texts in ui/lifts.ts.
 *
 * Nothing here estimates a value: what OSM (or the height model for station heights) does not
 * give stays empty and is shown as "ungeprüft" / "nicht erfasst".
 */
import type { Route } from "../types";

export type LiftKind =
  "cable_car" | "gondola" | "chair_lift" | "mixed_lift" | "funitel" | "funicular" | "rack";

export const LIFT_KIND_LABEL: Record<LiftKind, string> = {
  cable_car: "Luftseilbahn",
  gondola: "Gondelbahn",
  chair_lift: "Sesselbahn",
  mixed_lift: "Kombibahn (Gondeln und Sessel)",
  funitel: "Funitel",
  funicular: "Standseilbahn",
  rack: "Zahnradbahn",
};

/** Kinds that hang on a cable (drawn in the air in 3D); the others run on rails on the ground. */
export const AERIAL: ReadonlySet<LiftKind> = new Set([
  "cable_car",
  "gondola",
  "chair_lift",
  "mixed_lift",
  "funitel",
]);
export const isAerial = (k: LiftKind): boolean => AERIAL.has(k);

export interface LiftStation {
  /** name from OSM (station node/area nearby); missing = not named in OSM */
  n?: string;
  c: [number, number];
  /** height m ü. M.; zs says where it comes from */
  z?: number;
  zs?: "osm" | "swisstopo";
  osm?: string;
}

export interface LiftRecord {
  id: string;
  k: LiftKind;
  n?: string;
  op?: string;
  ref?: string;
  /** OSM opening_hours, verbatim */
  oh?: string;
  wd?: string;
  web?: string;
  /** travel time in minutes (OSM duration) */
  dur?: number;
  /** persons per hour (OSM aerialway:capacity) */
  cap?: number;
  /** persons per cabin/chair (OSM aerialway:occupancy) */
  occ?: number;
  /** rack system (OSM rack=…) */
  rack?: string;
  /** horizontal length of the mapped line, m */
  len: number;
  /** "way/…" or "relation/…" */
  osm: string;
  /** access=private|no in OSM */
  priv?: 1;
  st: LiftStation[];
}

export interface LiftLineProps {
  id: string;
  k: LiftKind;
  tun?: 1;
  /** vertex indices of pylons (aerial lifts) */
  py?: number[];
  /** vertex indices of intermediate stations (aerial lifts) */
  ms?: number[];
  /** pylon height by vertex index, only where OSM has `height` */
  h?: Record<string, number>;
}

export type LiftLine = GeoJSON.Feature<GeoJSON.LineString, LiftLineProps>;

export interface LiftsData {
  version: number;
  source: { osm: string; osm_date: string | null; heights: string; retrieved: string };
  lifts: LiftRecord[];
  geo: { type: "FeatureCollection"; features: LiftLine[] };
}

export function isLiftsData(d: unknown): d is LiftsData {
  const o = d as Partial<LiftsData> | null;
  return (
    !!o &&
    o.version === 1 &&
    Array.isArray(o.lifts) &&
    !!o.geo &&
    Array.isArray(o.geo.features) &&
    !!o.source
  );
}

export const liftName = (r: LiftRecord): string =>
  r.n ?? `${LIFT_KIND_LABEL[r.k] ?? "Bahn"} (ohne Namen in OSM)`;

export const stationName = (s: LiftStation): string => s.n ?? "Station ohne Namen in OSM";

/** Valley and top station by height (needs two stations with a known, different height). */
export function valleyTop(
  r: LiftRecord,
): { valley: LiftStation; top: LiftStation; rise: number } | null {
  const withZ = r.st.filter((s) => s.z != null);
  if (withZ.length < 2) return null;
  let valley = withZ[0];
  let top = withZ[0];
  for (const s of withZ) {
    if (s.z! < valley.z!) valley = s;
    if (s.z! > top.z!) top = s;
  }
  if (valley === top || top.z! - valley.z! < 1) return null;
  return { valley, top, rise: top.z! - valley.z! };
}

/** Planar distance in metres (equirectangular; error < 0.1 % over a few km). */
export function distM(a: [number, number], b: [number, number]): number {
  const kx = 111_320 * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * 110_540);
}

/** Support vertices of an aerial line: both ends, pylons and intermediate stations (sorted). */
export function supportIndices(p: LiftLineProps, n: number): number[] {
  const s = new Set<number>([0, n - 1, ...(p.py ?? []), ...(p.ms ?? [])]);
  return [...s].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
}

/**
 * Height of the cable at every vertex of an aerial line: at a support the ground height plus the
 * tagged pylon height (none tagged → on the ground), between supports a straight line (a cable
 * between two supports is physically close to a straight line; its sag is not drawn).
 * `ground(i)` returns the terrain height at vertex i, or null when unknown – then the whole line
 * is null (no guessed heights).
 */
export function cableHeights(
  coords: [number, number][],
  p: LiftLineProps,
  ground: (i: number) => number | null,
): number[] | null {
  const n = coords.length;
  if (n < 2) return null;
  const sup = supportIndices(p, n);
  const along = [0];
  for (let i = 1; i < n; i++) along.push(along[i - 1] + distM(coords[i - 1], coords[i]));
  const z = new Array<number>(n);
  for (const i of sup) {
    const g = ground(i);
    if (g == null || !Number.isFinite(g)) return null;
    z[i] = g + (p.h?.[String(i)] ?? 0);
  }
  for (let k = 1; k < sup.length; k++) {
    const a = sup[k - 1];
    const b = sup[k];
    const span = along[b] - along[a];
    for (let i = a + 1; i < b; i++) {
      const t = span > 0 ? (along[i] - along[a]) / span : 0;
      z[i] = z[a] + t * (z[b] - z[a]);
    }
  }
  return z;
}

// ------------------------------------------------------------------------------------------
// stations near a place
// ------------------------------------------------------------------------------------------

/** grid cell size in degrees (≈ 1.1 km north–south) */
const CELL = 0.01;

export interface LiftIndex {
  byId: Map<string, LiftRecord>;
  cells: Map<string, { lift: LiftRecord; si: number }[]>;
}

const cellKey = (lon: number, lat: number) => `${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`;

export function indexLifts(data: LiftsData): LiftIndex {
  const byId = new Map<string, LiftRecord>();
  const cells = new Map<string, { lift: LiftRecord; si: number }[]>();
  for (const lift of data.lifts) {
    byId.set(lift.id, lift);
    lift.st.forEach((s, si) => {
      const k = cellKey(s.c[0], s.c[1]);
      let list = cells.get(k);
      if (!list) cells.set(k, (list = []));
      list.push({ lift, si });
    });
  }
  return { byId, cells };
}

export interface NearLift {
  lift: LiftRecord;
  /** index of the closest station in lift.st */
  si: number;
  distM: number;
}

/** Lifts with a station within `radiusM` of a point (closest station per lift, nearest first). */
export function liftsNear(ix: LiftIndex, lon: number, lat: number, radiusM: number): NearLift[] {
  const best = new Map<string, NearLift>();
  const r = Math.ceil(radiusM / 700) + 1; // cells to search (≥ 0.7 km wide at Swiss latitudes)
  const cx = Math.floor(lon / CELL);
  const cy = Math.floor(lat / CELL);
  for (let dx = -r; dx <= r; dx++)
    for (let dy = -r; dy <= r; dy++)
      for (const { lift, si } of ix.cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
        const d = distM([lon, lat], lift.st[si].c);
        if (d > radiusM) continue;
        const prev = best.get(lift.id);
        if (!prev || d < prev.distM) best.set(lift.id, { lift, si, distM: d });
      }
  return [...best.values()].sort((a, b) => a.distM - b.distM || a.lift.id.localeCompare(b.lift.id));
}

/** Distance from start/end of a route within which a station counts as "an der Route". */
export const ROUTE_LIFT_RADIUS_M = 300;

export interface RouteLifts {
  start: NearLift[];
  /** empty for loops and there-and-back routes (end = start) */
  end: NearLift[];
}

/** Lifts that lead to or away from a route: a station ≤ 300 m (air-line) from start or end. */
export function liftsForRoute(
  ix: LiftIndex,
  route: Pick<Route, "start" | "end" | "type">,
  radiusM = ROUTE_LIFT_RADIUS_M,
): RouteLifts {
  const start = route.start ? liftsNear(ix, route.start.lon, route.start.lat, radiusM) : [];
  const sameEnd =
    !route.end ||
    route.type !== "one-way" ||
    (route.start && distM([route.start.lon, route.start.lat], [route.end.lon, route.end.lat]) < 50);
  const end = sameEnd || !route.end ? [] : liftsNear(ix, route.end.lon, route.end.lat, radiusM);
  return { start, end };
}

export function routeLiftIds(rl: RouteLifts): string[] {
  return [...new Set([...rl.start, ...rl.end].map((n) => n.lift.id))];
}

// ------------------------------------------------------------------------------------------
// facts for the info window
// ------------------------------------------------------------------------------------------

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });

export const fmtHeight = (s: LiftStation): string | null =>
  s.z != null
    ? `${nf0.format(s.z)} m ü. M.${s.zs === "swisstopo" ? " (Höhenmodell swisstopo)" : ""}`
    : null;

export interface Fact {
  label: string;
  value: string;
  /** shown muted: value not known */
  unknown?: boolean;
}

/** Rows of the info window. Unknown values stay visible as "nicht erfasst" / "ungeprüft". */
export function liftFacts(r: LiftRecord): Fact[] {
  const out: Fact[] = [];
  const add = (label: string, value: string | null | undefined, missing?: string) => {
    if (value) out.push({ label, value });
    else if (missing) out.push({ label, value: missing, unknown: true });
  };
  add("Art", LIFT_KIND_LABEL[r.k] + (r.rack ? ` (Zahnstange ${r.rack})` : ""));
  add("Betreiber", r.op, "nicht erfasst");
  const vt = valleyTop(r);
  if (vt) {
    add("Talstation", `${stationName(vt.valley)} · ${fmtHeight(vt.valley)}`);
    add("Bergstation", `${stationName(vt.top)} · ${fmtHeight(vt.top)}`);
    add("Höhendifferenz", `${nf0.format(vt.rise)} m`);
    const mids = r.st.filter((s) => s !== vt.valley && s !== vt.top);
    if (mids.length)
      add(
        r.k === "rack" ? "Weitere Halte" : "Zwischenstation",
        mids.map((s) => stationName(s) + (s.z != null ? ` (${nf0.format(s.z)} m)` : "")).join(", "),
      );
  } else {
    r.st.forEach((s, i) =>
      add(i === 0 ? "Stationen" : "", [stationName(s), fmtHeight(s)].filter(Boolean).join(" · ")),
    );
    if (!r.st.length) add("Stationen", null, "nicht erfasst");
  }
  add(
    isAerial(r.k) ? "Länge (horizontal)" : "Streckenlänge",
    r.len >= 1000 ? `${nf1.format(r.len / 1000)} km` : `${nf0.format(r.len)} m`,
  );
  add("Fahrzeit", r.dur != null ? `${nf1.format(r.dur)} min` : null, "nicht erfasst");
  if (isAerial(r.k)) {
    add("Kapazität", r.cap != null ? `${nf0.format(r.cap)} Personen pro Stunde` : null);
    add("Plätze pro Kabine/Sessel", r.occ != null ? nf0.format(r.occ) : null);
  }
  add("Betriebszeiten", r.oh ? `${r.oh} (Angabe OSM)` : null, "ungeprüft");
  if (r.priv) add("Zugang", "privat (laut OSM)");
  return out.filter((f) => f.label || f.value);
}

// ------------------------------------------------------------------------------------------
// timetable (transport.opendata.ch)
// ------------------------------------------------------------------------------------------

export const TRANSPORT_API = "https://transport.opendata.ch/v1";
/** a timetable stop counts for a lift station only this close (air-line) */
export const STOP_MATCH_M = 150;

export interface ApiLocation {
  id?: string | null;
  name?: string | null;
  coordinate?: { x?: number | null; y?: number | null } | null;
}

export function locationsUrl(s: LiftStation): string {
  return `${TRANSPORT_API}/locations?x=${s.c[1].toFixed(5)}&y=${s.c[0].toFixed(5)}&type=station`;
}

/** Closest timetable stop within STOP_MATCH_M of the station (x = lat, y = lon in this API). */
export function pickStop(
  s: LiftStation,
  stations: ApiLocation[] | null | undefined,
): { id: string; name: string; distM: number } | null {
  let best: { id: string; name: string; distM: number } | null = null;
  for (const l of stations ?? []) {
    const x = l.coordinate?.x;
    const y = l.coordinate?.y;
    if (!l.id || !l.name || x == null || y == null) continue;
    const d = distM(s.c, [y, x]);
    if (d <= STOP_MATCH_M && (!best || d < best.distM)) best = { id: l.id, name: l.name, distM: d };
  }
  return best;
}

export function stationboardUrl(stopId: string, limit = 6): string {
  return `${TRANSPORT_API}/stationboard?id=${encodeURIComponent(stopId)}&limit=${limit}`;
}

export interface Departure {
  time: string; // ISO
  line: string;
  to: string;
}

interface ApiBoardEntry {
  stop?: { departure?: string | null } | null;
  category?: string | null;
  number?: string | null;
  to?: string | null;
}

export function parseDepartures(j: { stationboard?: ApiBoardEntry[] } | null): Departure[] {
  const out: Departure[] = [];
  for (const e of j?.stationboard ?? []) {
    const t = e.stop?.departure;
    if (!t) continue;
    out.push({
      time: t,
      line: [e.category, e.number].filter(Boolean).join(" ").trim(),
      to: e.to ?? "",
    });
  }
  return out;
}
