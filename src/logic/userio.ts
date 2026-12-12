import type { UserData, UserRouteData } from "../types";
import { downloadText } from "./gpx";

export const USER_EXPORT_APP = "wanderrouten-schweiz";
export const USER_EXPORT_VERSION = 1;
/** Imports larger than this are rejected (a full export of all routes is a few kB). */
export const MAX_IMPORT_BYTES = 1_000_000;

export interface UserExport {
  app: typeof USER_EXPORT_APP;
  version: typeof USER_EXPORT_VERSION;
  exported: string;
  user: UserData;
}

export type ImportResult = { ok: true; user: UserData } | { ok: false; error: string };

const ID_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const KNOWN_KEYS = new Set(["rating", "doneOn", "wish", "bookmarked", "note"]);
const MAX_NOTE = 5000;

export function exportUserData(user: UserData, now: Date = new Date()): string {
  const doc: UserExport = {
    app: USER_EXPORT_APP,
    version: USER_EXPORT_VERSION,
    exported: now.toISOString(),
    user,
  };
  return JSON.stringify(doc, null, 2) + "\n";
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function validDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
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
  if (doc.version !== USER_EXPORT_VERSION)
    return { ok: false, error: `Nicht unterstützte Version (${String(doc.version)}).` };
  if (typeof doc.exported !== "string" || Number.isNaN(Date.parse(doc.exported)))
    return { ok: false, error: "Exportdatum fehlt oder ist ungültig." };
  if (!isPlainObject(doc.user)) return { ok: false, error: "Feld «user» fehlt oder ist ungültig." };
  const user: UserData = {};
  for (const [id, v] of Object.entries(doc.user)) {
    if (!ID_RE.test(id)) return { ok: false, error: `Ungültige Routen-ID «${id.slice(0, 40)}».` };
    const entry = validateEntry(id, v);
    if (typeof entry === "string") return { ok: false, error: entry };
    if (Object.keys(entry).length) user[id] = entry;
  }
  return { ok: true, user };
}

/** Imported entries replace existing entries of the same route; other routes stay untouched. */
export function mergeUserData(current: UserData, imported: UserData): UserData {
  return { ...current, ...imported };
}

export function downloadUserData(user: UserData, now: Date = new Date()): void {
  const day = now.toISOString().slice(0, 10);
  downloadText(
    `wanderrouten-meine-daten-${day}.json`,
    exportUserData(user, now),
    "application/json",
  );
}
