/**
 * Pure helpers for „Offline-Karte Schweiz“ and „Datenstand“ in the settings (desktop app: the Rust
 * loader in crates/wr-net/src/pack.rs; DECISIONS Nr. 83 draft).
 */
import { lonLatToTile } from "./tiles";

/** routes are marked at this tile level (≈ 1,7 km in Switzerland, the finest the servers have) */
export const ROUTE_CELL_Z = 14;
/**
 * margin around a route at the finest level. 1,5 km (as prefetchRoute for the selected route) would
 * cover 81 % of the country at z13 – the catalogue routes are spread everywhere – so 0,5 km:
 * 7'623 of 15'342 z14 tiles (measured with data/tracks-overview.geojson, 2026-12-12)
 */
export const ROUTE_MARGIN_M = 500;

/**
 * Tiles of level `z` within `marginM` of the lines (sampled every ≈ 250 m). Returned sorted, each
 * once, as [x, y].
 */
export function routeCells(
  lines: readonly (readonly [number, number])[][],
  z = ROUTE_CELL_Z,
  marginM = ROUTE_MARGIN_M,
): [number, number][] {
  const set = new Set<string>();
  const add = (lon: number, lat: number) => {
    const dLat = marginM / 111_320;
    const dLon = marginM / (111_320 * Math.cos((lat * Math.PI) / 180));
    const [x0, y0] = lonLatToTile(lon - dLon, lat + dLat, z);
    const [x1, y1] = lonLatToTile(lon + dLon, lat - dLat, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set.add(`${x}/${y}`);
  };
  const STEP_DEG = 0.0025; // ≈ 250 m
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const [lon, lat] = line[i];
      add(lon, lat);
      const next = line[i + 1];
      if (!next) continue;
      const n = Math.floor(Math.hypot(next[0] - lon, next[1] - lat) / STEP_DEG);
      for (let k = 1; k <= n; k++)
        add(lon + ((next[0] - lon) * k) / (n + 1), lat + ((next[1] - lat) * k) / (n + 1));
    }
  }
  return [...set]
    .map((s) => s.split("/").map(Number) as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** All lines of a GeoJSON collection (LineString / MultiLineString), for {@link routeCells}. */
export function linesOf(
  fc: { features?: { geometry?: { type?: string; coordinates?: unknown } | null }[] } | null,
): [number, number][][] {
  const out: [number, number][][] = [];
  for (const f of fc?.features ?? []) {
    const g = f.geometry;
    if (g?.type === "LineString") out.push(g.coordinates as [number, number][]);
    else if (g?.type === "MultiLineString") out.push(...(g.coordinates as [number, number][][]));
  }
  return out;
}

/** "≈ 45 min", "≈ 3 h 20 min", "≈ 2 Tage 4 h" (estimate, rounded) */
export function fmtDuration(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "–";
  if (s < 60) return "< 1 min";
  const min = Math.round(s / 60);
  if (min < 60) return `≈ ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `≈ ${h} h${min % 60 ? ` ${min % 60} min` : ""}`;
  const d = Math.floor(h / 24);
  return `≈ ${d} Tage${h % 24 ? ` ${h % 24} h` : ""}`;
}

export interface PackProgressLike {
  phase: string;
  total: number;
  local: number;
  downloaded: number;
  failed: number;
}

/** Share of the plan handled (already here + loaded + failed), 0…100; unknown total → 0. */
export function packPercent(s: PackProgressLike): number {
  if (!(s.total > 0)) return s.phase === "done" ? 100 : 0;
  return Math.min(100, Math.floor(((s.local + s.downloaded + s.failed) / s.total) * 100));
}

export const PHASE_LABEL: Record<string, string> = {
  idle: "nicht gestartet",
  planning: "prüft, was schon da ist …",
  running: "lädt",
  paused: "wartet, solange die Karte bewegt wird",
  done: "vollständig",
  cancelled: "abgebrochen",
  stopped: "angehalten",
};

/** Name of a tile source (URL template of the Rust store). */
export function sourceLabel(source: string): string {
  if (source === "resources") return "Kachel-Index, Schriften, Symbole";
  if (source.includes("elevation-tiles-prod")) return "Höhen für 3D (AWS Terrain Tiles)";
  if (source.includes("ch.swisstopo.base.vt")) return "Karte (swisstopo Basiskarte)";
  if (source.includes("ch.swisstopo.relief.vt")) return "Reliefschattierung (swisstopo)";
  if (source.includes("hangneigung")) return "Hangneigung über 30° (swisstopo)";
  if (source.includes("swissimage")) return "Luftbild (swisstopo)";
  if (source.includes("pixelkarte")) return "Landeskarte Raster (alt, nicht mehr genutzt)";
  try {
    return new URL(source.replace(/[{}]/g, "")).host;
  } catch {
    return source.slice(0, 60);
  }
}

export type Freshness = "aktuell" | "veraltet" | "abgelaufen" | "noch nicht gültig" | "ungeprüft";

export interface StandRow {
  name: string;
  /** what the data says about its date ("Stand 11.12.2026", "gültig …") */
  stand: string;
  state: Freshness;
  hint: string;
}

const DAY = 86_400_000;
const days = (n: number): string => (n === 1 ? "1 Tag" : `${n} Tage`);
/** own rules of thumb (no official update cycle is promised): OSM extract, network data set */
export const OSM_OUTDATED_DAYS = 90;
export const NETWORK_OUTDATED_DAYS = 400;

const dmy = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
};

/** ISO date/time → ms, invalid → null */
function parseDate(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/** Date-based source (OSM extract, swissTLM3D): outdated after `maxDays`. */
export function datedRow(
  name: string,
  date: string | null | undefined,
  maxDays: number,
  now: number,
  hint: string,
): StandRow {
  const t = parseDate(date);
  if (t === null) return { name, stand: "Stand unbekannt", state: "ungeprüft", hint };
  const age = Math.floor((now - t) / DAY);
  return {
    name,
    stand: `Stand ${dmy(t)}${age >= 1 ? ` (${days(age)} alt)` : ""}`,
    state: age > maxDays ? "veraltet" : "aktuell",
    hint:
      age > maxDays
        ? `${hint} Älter als ${maxDays} Tage (eigene Faustregel): Pipeline neu ausführen.`
        : hint,
  };
}

/** Timetable: validity period from the GTFS feed. */
export function timetableRow(
  src: { year: number | null; valid_from: string | null; valid_to: string | null } | null,
  now: number,
): StandRow {
  const name = "Haltestellen und Linien (Fahrplan)";
  if (!src) return { name, stand: "nicht geladen", state: "ungeprüft", hint: "" };
  const from = parseDate(src.valid_from);
  const to = parseDate(src.valid_to);
  const head = src.year ? `Fahrplan ${src.year}` : "Fahrplan";
  const range = `${from !== null ? dmy(from) : "?"}–${to !== null ? dmy(to) : "?"}`;
  if (to !== null && now > to + DAY)
    return {
      name,
      stand: `${head}, gültig ${range}`,
      state: "abgelaufen",
      hint: "Fahrplan abgelaufen: Pipeline neu ausführen (pipeline.stops).",
    };
  if (from !== null && now < from)
    return {
      name,
      stand: `${head}, gültig ${range}`,
      state: "noch nicht gültig",
      hint: "Gilt erst ab dem Fahrplanwechsel; bis dahin können Linien abweichen.",
    };
  return {
    name,
    stand: `${head}, gültig ${range}`,
    state: from === null && to === null ? "ungeprüft" : "aktuell",
    hint: "Abfahrten kommen nur auf Klick aus dem Netz.",
  };
}

/** Tiles of one source: outdated = older than the validity (checked again online when shown). */
export function tilesRow(
  a: { source: string; tiles: number; oldest: number; newest: number; outdated: number },
  validDays: number,
  now: number,
): StandRow {
  const age = (t: number) => Math.max(0, Math.floor((now - t) / DAY));
  const span =
    age(a.oldest) === age(a.newest)
      ? `${days(age(a.newest))} alt`
      : `${age(a.newest)}–${age(a.oldest)} Tage alt`;
  return {
    name: sourceLabel(a.source),
    stand: `${a.tiles.toLocaleString("de-CH")} Kacheln, ${span}`,
    state: a.outdated > 0 ? "veraltet" : "aktuell",
    hint:
      a.outdated > 0
        ? `${a.outdated.toLocaleString("de-CH")} älter als ${validDays} Tage: online beim Anzeigen neu geprüft, offline mit altem Stand.`
        : `Gültig ${validDays} Tage, danach online neu geprüft.`,
  };
}

/** Stored answers of one server (weather, timetable, car times). */
export function answersRow(
  a: { host: string; entries: number; newest: number; expired: number },
  now: number,
): StandRow {
  const ageMin = Math.max(0, Math.round((now - a.newest) / 60_000));
  const newest =
    ageMin < 60
      ? `${ageMin} min`
      : ageMin < 2880
        ? `${Math.round(ageMin / 60)} h`
        : `${Math.round(ageMin / 1440)} Tage`;
  return {
    name: `Antworten ${a.host}`,
    stand: `${a.entries} gespeichert, neueste vor ${newest}`,
    state: a.expired > 0 ? "veraltet" : "aktuell",
    hint:
      a.expired > 0
        ? `${a.expired} abgelaufen: werden nur offline oder bei Serverfehlern gezeigt, dann mit „älter“-Hinweis.`
        : "",
  };
}
