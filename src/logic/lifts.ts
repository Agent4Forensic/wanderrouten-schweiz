/**
 * Mountain transport (data/lifts.json, pipeline/lifts.py): aerial lifts, funiculars and rack
 * railways from OpenStreetMap. Pure logic only – map layers in map/lifts.ts, texts in ui/lifts.ts.
 *
 * Nothing here estimates a value: what OSM (or the height model for station heights) does not
 * give stays empty and is shown as "ungeprüft" / "nicht erfasst".
 */
import type { Route } from "../types";
import { fmtMin, outOfSeason, parseOpeningHours, spansOn, spansText } from "./openinghours";

export type SkiLiftKind = "drag_lift" | "t-bar" | "j-bar" | "platter" | "rope_tow" | "magic_carpet";

export type LiftKind =
  | "cable_car"
  | "gondola"
  | "chair_lift"
  | "mixed_lift"
  | "funitel"
  | "funicular"
  | "rack"
  | SkiLiftKind;

export const LIFT_KIND_LABEL: Record<LiftKind, string> = {
  cable_car: "Luftseilbahn",
  gondola: "Gondelbahn",
  chair_lift: "Sesselbahn",
  mixed_lift: "Kombibahn (Gondeln und Sessel)",
  funitel: "Funitel",
  funicular: "Standseilbahn",
  rack: "Zahnradbahn",
  drag_lift: "Skilift",
  "t-bar": "Skilift (Bügel)",
  "j-bar": "Skilift (Anker)",
  platter: "Skilift (Teller)",
  rope_tow: "Seillift",
  magic_carpet: "Förderband",
};

/**
 * Surface lifts of ski areas (DECISIONS Nr. 106): drawn only with the ski layer ("Pisten und
 * Skigebiete"), on the ground, never offered as a ride or as a lift at a hiking route.
 */
export const SKI_KINDS: ReadonlySet<LiftKind> = new Set<LiftKind>([
  "drag_lift",
  "t-bar",
  "j-bar",
  "platter",
  "rope_tow",
  "magic_carpet",
]);
export const isSkiLift = (k: LiftKind): boolean => SKI_KINDS.has(k);

/**
 * A lift a hiker can plan with: not a ski lift, not out of service per swisstopo, not a works or
 * goods lift without a public stop (`pub: 0`). Private lifts (OSM access) are left out by the caller.
 */
export const isRideable = (r: Pick<LiftRecord, "k" | "oos" | "pub">): boolean =>
  !isSkiLift(r.k) && !r.oos && r.pub !== 0;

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
  /** "bav": name of the official stop (BAV list) nearby, OSM had none */
  ns?: "bav";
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
  /** "swisstopo": lift missing in OSM, taken from swissTLM3D (DECISIONS Nr. 106) */
  src?: "swisstopo";
  /** "swisstopo": pylons and cable heights from swissTLM3D */
  gs?: "swisstopo";
  /** swissTLM3D class when it does not fit the OSM kind (e.g. "Luftseilbahn") */
  kt?: string;
  /** 0: works or goods lift per swissTLM3D, no public stop in the BAV list */
  pub?: 0;
  /** out of service per swissTLM3D, but OSM and the BAV list still have it */
  oos?: 1;
  /** how the lift got into the data when not plainly from OSM */
  note?: string;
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
  /**
   * height of the cable above the ground by vertex index (m): OSM `height` of a pylon, or with
   * `gs: "swisstopo"` the swissTLM3D cable height minus the swisstopo height model (also at the ends)
   */
  h?: Record<string, number>;
}

export type LiftLine = GeoJSON.Feature<GeoJSON.LineString, LiftLineProps>;

export interface LiftsData {
  version: number;
  source: {
    osm: string;
    osm_date: string | null;
    heights: string;
    retrieved: string;
    tlm?: string;
    bav?: string;
  };
  lifts: LiftRecord[];
  geo: { type: "FeatureCollection"; features: LiftLine[] };
}

export function isLiftsData(d: unknown): d is LiftsData {
  const o = d as Partial<LiftsData> | null;
  return (
    !!o &&
    o.version === 2 &&
    Array.isArray(o.lifts) &&
    !!o.geo &&
    Array.isArray(o.geo.features) &&
    !!o.source
  );
}

export const liftName = (r: LiftRecord): string =>
  r.n ??
  `${LIFT_KIND_LABEL[r.k] ?? "Bahn"} (ohne Namen in ${r.src === "swisstopo" ? "swissTLM3D" : "OSM"})`;

export const stationName = (s: LiftStation): string => s.n ?? "Station ohne Namen in OSM";

/** Remarks from the check against swissTLM3D and the BAV list (DECISIONS Nr. 106), for the info window. */
export function liftRemarks(r: LiftRecord): string[] {
  const out: string[] = [];
  if (r.oos) out.push("Laut swisstopo ausser Betrieb – Betrieb ungeprüft.");
  if (r.pub === 0)
    out.push(
      "Laut swisstopo Betriebs- oder Materialbahn, keine Fahrplan-Haltestelle (BAV) – Mitfahrt ungeprüft.",
    );
  if (r.kt) out.push(`Art laut swisstopo: ${r.kt}.`);
  if (r.note) out.push(r.note.charAt(0).toUpperCase() + r.note.slice(1) + ".");
  if (r.gs === "swisstopo") out.push("Masten und Seilhöhe: swissTLM3D (swisstopo).");
  return out;
}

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

/** sample step (m) along a cable when checking it against the relief */
export const CLAMP_STEP_M = 25;
/** clearance (m) of a cable drawn at the relief where the straight span would cut into it */
export const CLAMP_CLEAR_M = 1;

/**
 * Cable points for drawing: every vertex, plus samples every `CLAMP_STEP_M` between them. A sample
 * whose straight-line height (`g·ex + h`) lies below the drawn relief (`terrain`, exaggerated like
 * `map.queryTerrainElevation`) is lifted to the relief plus `CLAMP_CLEAR_M` – a real cable cannot
 * run through rock, and this is the lowest place it can be. Returns [lon, lat, ground (raw), h].
 * Samples without relief data keep the straight line.
 */
export function clampToRelief(
  coords: [number, number][],
  gz: number[],
  hz: number[],
  terrain: (c: [number, number]) => number | null | undefined,
  ex: number,
  step = CLAMP_STEP_M,
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < coords.length; i++) {
    out.push([coords[i][0], coords[i][1], gz[i], hz[i]]);
    if (i + 1 >= coords.length) break;
    const a = coords[i];
    const b = coords[i + 1];
    const n = Math.min(80, Math.floor(distM(a, b) / step));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const c: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      let g = gz[i] + (gz[i + 1] - gz[i]) * t;
      let h = hz[i] + (hz[i + 1] - hz[i]) * t;
      const r = terrain(c);
      if (r != null && r !== 0 && Number.isFinite(r) && g * ex + h < r + CLAMP_CLEAR_M) {
        g = r / ex;
        h = CLAMP_CLEAR_M;
      }
      out.push([c[0], c[1], g, h]);
    }
  }
  return out;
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
    // ski lifts and lifts without passengers are not offered at a hiking route
    if (!isRideable(lift)) continue;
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
  const dur = plausibleDur(r);
  add("Fahrzeit", dur != null ? `${nf1.format(dur)} min` : null, "nicht erfasst");
  if (isAerial(r.k)) {
    add("Kapazität", r.cap != null ? `${nf0.format(r.cap)} Personen pro Stunde` : null);
    add("Plätze pro Kabine/Sessel", r.occ != null ? nf0.format(r.occ) : null);
  }
  add("Betriebszeiten", r.oh ? `${r.oh} (Angabe OSM)` : null, "ungeprüft");
  if (r.priv) add("Zugang", "privat (laut OSM)");
  for (const t of liftRemarks(r)) add("Hinweis", t);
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
  /** timetable category (FUN, PB, GB, SL, LB, CC, R …) */
  cat?: string;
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
      ...(e.category ? { cat: e.category } : {}),
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------
// operating status for the info bubble (Jan 2026-12-13: "intelligent, ob die Bahn aktiv ist")
// ------------------------------------------------------------------------------------------

/** Timetable categories of mountain transport (opentransportdata / HAFAS), by lift kind. */
const CABLE_CATS = new Set(["FUN", "PB", "GB", "SL", "LB", "SB", "ASC", "CC", "BAV", "TRO"]);

/** stationboard of one stop, only the means of transport of this lift */
export function stationboardLiftUrl(stopId: string, k: LiftKind, limit = 20): string {
  const tr = k === "rack" ? "train" : "cableway";
  return `${TRANSPORT_API}/stationboard?id=${encodeURIComponent(stopId)}&limit=${limit}&transportations[]=${tr}`;
}

/** Departures that belong to a lift of kind `k` (a rack railway runs as a train, the rest as cableway). */
export function liftDepartures(deps: Departure[], k: LiftKind): Departure[] {
  if (k === "rack") return deps;
  return deps.filter((d) => !d.cat || CABLE_CATS.has(d.cat.toUpperCase()));
}

export type LiftStatusKind = "running" | "later" | "notToday" | "none" | "hours" | "unknown";

export interface LiftStatus {
  kind: LiftStatusKind;
  /** one short line, e.g. "In Betrieb – nächste Fahrt 14:20" */
  text: string;
  /** source in words, e.g. "Fahrplan" */
  source: string;
}

const hhmm = (d: Date): string =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

const isoDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const parseApiTime = (t: string): Date => new Date(t.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

/**
 * Status from the next departures of the lift (timetable): running = a ride within 60 min, later = a
 * ride later today, notToday = the next ride is on another day, none = no ride in the answer.
 */
export function statusFromDepartures(deps: Departure[], now: Date): LiftStatus {
  const next = deps
    .map((d) => parseApiTime(d.time))
    .filter((t) => !Number.isNaN(t.getTime()) && t.getTime() >= now.getTime() - 60_000)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const source = "Fahrplan";
  if (!next)
    return { kind: "none", text: "Keine Fahrten im Fahrplan – vermutlich ausser Betrieb", source };
  if (isoDate(next) !== isoDate(now)) {
    const day = next.toLocaleDateString("de-CH", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    return {
      kind: "notToday",
      text: `Heute keine Fahrten mehr – nächste ${day}, ${hhmm(next)}`,
      source,
    };
  }
  if (next.getTime() - now.getTime() <= 60 * 60_000)
    return { kind: "running", text: `In Betrieb – nächste Fahrt ${hhmm(next)}`, source };
  return { kind: "later", text: `Heute ab ${hhmm(next)}`, source };
}

/** Status from OSM opening_hours (when no timetable stop is known). */
export function statusFromHours(oh: string | undefined, now: Date): LiftStatus | null {
  const p = parseOpeningHours(oh);
  if (!p) return null;
  const iso = isoDate(now);
  const min = now.getHours() * 60 + now.getMinutes();
  const source = "Betriebszeiten laut OpenStreetMap";
  if (outOfSeason(p, iso)) return { kind: "notToday", text: "Ausserhalb der Saison", source };
  const sp = spansOn(p, iso);
  if (!sp.length) return { kind: "notToday", text: "Heute geschlossen", source };
  const cur = sp.find((s) => s.from <= min && min < s.to);
  if (cur) return { kind: "running", text: `In Betrieb bis ${fmtMin(cur.to)}`, source };
  const later = sp.find((s) => s.from > min);
  if (later) return { kind: "later", text: `Heute ${spansText(sp)}`, source };
  return { kind: "notToday", text: `Heute geschlossen (war ${spansText(sp)})`, source };
}

/**
 * Travel time shown only if it fits the line (speed 0.5–15 m/s, like pipeline/lifts.py); otherwise
 * null ("nicht erfasst") – Jan 2026-12-13: a wrong travel time is worse than none.
 */
export function plausibleDur(r: Pick<LiftRecord, "dur" | "len">): number | null {
  if (r.dur == null || !(r.dur > 0) || !(r.len > 0)) return null;
  const v = r.len / (r.dur * 60);
  return v >= 0.5 && v <= 15 ? r.dur : null;
}
