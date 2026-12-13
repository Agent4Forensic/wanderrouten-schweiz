import type { Hike, UserData, UserRouteData } from "../types";
import { validOwnRoute, type OwnRoute } from "../state/ownroutes";
import type { SaveResult } from "../platform/files";
import { downloadText } from "./gpx";
import { sanitizeHome, type Home } from "./home";
import { validateEntries, type SummitEntry } from "../gipfelbuch/book";
import {
  MAX_DURATION_H,
  MAX_HIKES_PER_ROUTE,
  MAX_HIKE_TEXT,
  MAX_WITH_WHOM,
  mergeEntry,
  normalizeEntry,
  validDate,
} from "./hikelog";

export const USER_EXPORT_APP = "wanderrouten-schweiz";
/**
 * v2: `hikes` per route (several hikes, with note/rating/company/time). v1 files (only `doneOn`) still
 * import. Optional `ownRoutes` (own routes, "Meine Routen"); their hikes are in `user` under the
 * route id. Optional `home` ("Mein Zuhause": name, position, kind, station). Older versions of the
 * app ignore `ownRoutes` and `home`, so the version number stays 2. Optional `summits` (Gipfelbuch,
 * schema of gipfelbuch/book.ts, DECISIONS Nr. 104), ignored by older versions as well.
 */
export const USER_EXPORT_VERSION = 2;
const SUPPORTED_VERSIONS = [1, 2];
/** Imports larger than this are rejected (a full export of all routes is a few kB). */
export const MAX_IMPORT_BYTES = 5_000_000;

export interface UserExport {
  app: typeof USER_EXPORT_APP;
  version: typeof USER_EXPORT_VERSION;
  exported: string;
  user: UserData;
  ownRoutes?: OwnRoute[];
  home?: Home;
  summits?: SummitEntry[];
}

export type ImportResult =
  | { ok: true; user: UserData; ownRoutes: OwnRoute[]; home?: Home; summits?: SummitEntry[] }
  | { ok: false; error: string };

/** as MAX_OWN_ROUTES in crates/wr-store/src/ownroutes.rs */
export const MAX_OWN_ROUTES = 2000;

const ID_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const KNOWN_KEYS = new Set(["rating", "doneOn", "hikes", "wish", "bookmarked", "note"]);
const HIKE_KEYS = new Set(["date", "note", "rating", "withWhom", "durationH"]);
const MAX_NOTE = 5000;

export function exportUserData(
  user: UserData,
  now: Date = new Date(),
  ownRoutes: OwnRoute[] = [],
  home: Home | null = null,
  summits: SummitEntry[] = [],
): string {
  const doc: UserExport = {
    app: USER_EXPORT_APP,
    version: USER_EXPORT_VERSION,
    exported: now.toISOString(),
    // `doneOn` is derived from `hikes`: not exported twice
    user: Object.fromEntries(
      Object.entries(user).map(([id, u]) => {
        const e = { ...normalizeEntry(u) };
        delete e.doneOn;
        return [id, e];
      }),
    ),
  };
  if (ownRoutes.length) doc.ownRoutes = ownRoutes;
  if (home) doc.home = home;
  if (summits.length) doc.summits = summits;
  return JSON.stringify(doc, null, 2) + "\n";
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function validateHike(id: string, v: unknown): Hike | string {
  if (!isPlainObject(v)) return `Eintrag «${id}»: Wanderung ist kein Objekt.`;
  for (const k of Object.keys(v))
    if (!HIKE_KEYS.has(k)) return `Eintrag «${id}»: unbekanntes Feld «${k}» in einer Wanderung.`;
  if (!validDate(v.date)) return `Eintrag «${id}»: Datum einer Wanderung muss JJJJ-MM-TT sein.`;
  const h: Hike = { date: v.date };
  if (v.note !== undefined) {
    if (typeof v.note !== "string" || v.note.length > MAX_HIKE_TEXT)
      return `Eintrag «${id}»: Notiz einer Wanderung ungültig oder zu lang.`;
    if (v.note) h.note = v.note;
  }
  if (v.withWhom !== undefined) {
    if (typeof v.withWhom !== "string" || v.withWhom.length > MAX_WITH_WHOM)
      return `Eintrag «${id}»: «Mit wem» ungültig oder zu lang.`;
    if (v.withWhom) h.withWhom = v.withWhom;
  }
  if (v.rating !== undefined) {
    if (!Number.isInteger(v.rating) || (v.rating as number) < 1 || (v.rating as number) > 5)
      return `Eintrag «${id}»: Bewertung einer Wanderung muss 1 bis 5 sein.`;
    h.rating = v.rating as number;
  }
  if (v.durationH !== undefined) {
    if (typeof v.durationH !== "number" || !(v.durationH > 0) || v.durationH > MAX_DURATION_H)
      return `Eintrag «${id}»: Zeit einer Wanderung ungültig.`;
    h.durationH = v.durationH;
  }
  return h;
}

function validateEntry(id: string, v: unknown): UserRouteData | string {
  if (!isPlainObject(v)) return `Eintrag «${id}» ist kein Objekt.`;
  const out: UserRouteData = {};
  for (const [k, val] of Object.entries(v)) {
    if (!KNOWN_KEYS.has(k)) return `Eintrag «${id}»: unbekanntes Feld «${k}».`;
    switch (k) {
      case "rating":
        if (!Number.isInteger(val) || (val as number) < 1 || (val as number) > 5)
          return `Eintrag «${id}»: Bewertung muss 1 bis 5 sein.`;
        out.rating = val as number;
        break;
      case "doneOn":
        if (typeof val !== "string" || !validDate(val))
          return `Eintrag «${id}»: Datum muss JJJJ-MM-TT sein.`;
        out.doneOn = val;
        break;
      case "hikes": {
        if (!Array.isArray(val) || val.length > MAX_HIKES_PER_ROUTE)
          return `Eintrag «${id}»: «hikes» muss eine Liste sein (höchstens ${MAX_HIKES_PER_ROUTE}).`;
        const hikes: Hike[] = [];
        for (const x of val) {
          const h = validateHike(id, x);
          if (typeof h === "string") return h;
          hikes.push(h);
        }
        if (hikes.length) out.hikes = hikes;
        break;
      }
      case "wish":
      case "bookmarked":
        if (typeof val !== "boolean") return `Eintrag «${id}»: «${k}» muss true/false sein.`;
        if (val) out[k] = true;
        break;
      case "note":
        if (typeof val !== "string" || val.length > MAX_NOTE)
          return `Eintrag «${id}»: Notiz ungültig oder zu lang.`;
        if (val) out.note = val;
        break;
    }
  }
  return out;
}

/** Parse and strictly validate an export file. Unknown route ids are kept (the UI ignores them). */
export function parseUserImport(text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: "Datei ist zu gross." };
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return { ok: false, error: "Datei ist kein gültiges JSON." };
  }
  if (!isPlainObject(doc) || doc.app !== USER_EXPORT_APP)
    return { ok: false, error: "Keine Export-Datei von Wanderrouten Schweiz." };
  if (typeof doc.version !== "number" || !SUPPORTED_VERSIONS.includes(doc.version))
    return { ok: false, error: `Nicht unterstützte Version (${String(doc.version)}).` };
  if (typeof doc.exported !== "string" || Number.isNaN(Date.parse(doc.exported)))
    return { ok: false, error: "Exportdatum fehlt oder ist ungültig." };
  if (!isPlainObject(doc.user)) return { ok: false, error: "Feld «user» fehlt oder ist ungültig." };
  const user: UserData = {};
  for (const [id, v] of Object.entries(doc.user)) {
    if (!ID_RE.test(id)) return { ok: false, error: `Ungültige Routen-ID «${id.slice(0, 40)}».` };
    const entry = validateEntry(id, v);
    if (typeof entry === "string") return { ok: false, error: entry };
    // v1 files: a lone `doneOn` becomes one hike
    const norm = normalizeEntry(entry);
    if (Object.keys(norm).length) user[id] = norm;
  }
  const ownRoutes: OwnRoute[] = [];
  if (doc.ownRoutes !== undefined) {
    if (!Array.isArray(doc.ownRoutes) || doc.ownRoutes.length > MAX_OWN_ROUTES)
      return {
        ok: false,
        error: `Feld «ownRoutes» muss eine Liste sein (höchstens ${MAX_OWN_ROUTES}).`,
      };
    const ids = new Set<string>();
    for (const r of doc.ownRoutes as unknown[]) {
      if (!validOwnRoute(r)) return { ok: false, error: "Eine eigene Route ist ungültig." };
      if (ids.has(r.id)) return { ok: false, error: `Eigene Route «${r.id}» doppelt.` };
      ids.add(r.id);
      ownRoutes.push(r);
    }
  }
  let summits: SummitEntry[] | undefined;
  if (doc.summits !== undefined) {
    const s = validateEntries(doc.summits);
    if (typeof s === "string") return { ok: false, error: `Gipfelbuch: ${s}` };
    summits = s;
  }
  const extra = summits ? { summits } : {};
  if (doc.home !== undefined) {
    const home = sanitizeHome(doc.home);
    if (!home) return { ok: false, error: "Feld «home» (Mein Zuhause) ist ungültig." };
    return { ok: true, user, ownRoutes, home, ...extra };
  }
  return { ok: true, user, ownRoutes, ...extra };
}

/** Imported fields override per route; hikes of both sides are united (no duplicates). Other routes stay untouched. */
export function mergeUserData(current: UserData, imported: UserData): UserData {
  const out: UserData = { ...current };
  for (const [id, e] of Object.entries(imported)) out[id] = mergeEntry(current[id], e);
  return out;
}

export function downloadUserData(
  user: UserData,
  ownRoutes: OwnRoute[] = [],
  now: Date = new Date(),
  home: Home | null = null,
  summits: SummitEntry[] = [],
): Promise<SaveResult> {
  const day = now.toISOString().slice(0, 10);
  return downloadText(
    `wanderrouten-meine-daten-${day}.json`,
    exportUserData(user, now, ownRoutes, home, summits),
    "application/json",
  );
}
