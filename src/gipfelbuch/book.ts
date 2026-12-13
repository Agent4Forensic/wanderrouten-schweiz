/**
 * Gipfelbuch (DECISIONS Nr. 104): climbed summits with date, kept only on this device. Pure part:
 * schema, validation, storage, import/export, figures. No backend, no tracking.
 *
 * Storage: localStorage `wr.summits.v1`. In the desktop app every `wr.*` key is mirrored into the
 * local database (user.db, platform/user.ts), so the book survives there as well.
 * Height: only from the data (swissNAMES3D or the swisstopo base map), never estimated; `ele: null`
 * is shown as „Höhe ungeprüft“.
 */
import { validDate } from "../logic/hikelog";
import { loadJson, saveJson } from "../logic/storage";

export const BOOK_KEY = "wr.summits.v1";
export const BOOK_VERSION = 1;
export const BOOK_APP = "wanderrouten-schweiz";
export const BOOK_KIND = "gipfelbuch";
/** keeps the mirrored setting below the 200 000 characters of platform/user.ts */
export const MAX_ENTRIES = 500;
export const MAX_NAME = 120;
export const MAX_NOTE = 500;
export const MAX_WITH = 120;
/** Highest point of Switzerland is 4634 m; the data hold nothing above 4700 m. */
const MAX_ELE = 4900;

/** where name and height come from */
export type SummitSource = "swissnames3d" | "basemap" | "own";
export const SOURCE_LABEL: Record<SummitSource, string> = {
  swissnames3d: "swisstopo (swissNAMES3D)",
  basemap: "swisstopo (Basiskarte)",
  own: "eigener Eintrag",
};

export interface SummitEntry {
  id: string;
  name: string;
  /** m ü. M. from the data; null = ungeprüft */
  ele: number | null;
  lon: number | null;
  lat: number | null;
  /** day of the ascent, JJJJ-MM-TT */
  date: string;
  note?: string;
  withWhom?: string;
  src: SummitSource;
  /** when the entry was made (ISO) */
  added: string;
}

interface StoredBook {
  version: typeof BOOK_VERSION;
  entries: SummitEntry[];
}

export interface BookExport {
  app: typeof BOOK_APP;
  kind: typeof BOOK_KIND;
  version: typeof BOOK_VERSION;
  exported: string;
  entries: SummitEntry[];
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ENTRY_KEYS = new Set([
  "id",
  "name",
  "ele",
  "lon",
  "lat",
  "date",
  "note",
  "withWhom",
  "src",
  "added",
]);
const SOURCES = new Set<string>(["swissnames3d", "basemap", "own"]);

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** New entry id: time plus random part (unique enough for one person's book). */
export function newId(now: number = Date.now(), rnd: () => number = Math.random): string {
  return `g${now.toString(36)}-${Math.floor(rnd() * 36 ** 6)
    .toString(36)
    .padStart(6, "0")}`;
}

/** Validate one entry strictly; returns the clean entry or a German error. */
export function validateEntry(v: unknown): SummitEntry | string {
  if (!isObj(v)) return "Ein Eintrag ist kein Objekt.";
  for (const k of Object.keys(v)) if (!ENTRY_KEYS.has(k)) return `Unbekanntes Feld «${k}».`;
  if (typeof v.id !== "string" || !ID_RE.test(v.id)) return "Ungültige Eintrags-ID.";
  const tag = `Eintrag «${v.id}»`;
  if (typeof v.name !== "string" || !v.name.trim() || v.name.length > MAX_NAME)
    return `${tag}: Name fehlt oder ist zu lang.`;
  if (!validDate(v.date)) return `${tag}: Datum muss JJJJ-MM-TT sein.`;
  if (v.ele !== null && (typeof v.ele !== "number" || !(v.ele > -500) || v.ele > MAX_ELE))
    return `${tag}: Höhe ungültig.`;
  const coordOk =
    (v.lon === null && v.lat === null) ||
    (typeof v.lon === "number" &&
      typeof v.lat === "number" &&
      Math.abs(v.lon) <= 180 &&
      Math.abs(v.lat) <= 90);
  if (!coordOk) return `${tag}: Koordinaten ungültig.`;
  if (typeof v.src !== "string" || !SOURCES.has(v.src)) return `${tag}: Quelle ungültig.`;
  if (typeof v.added !== "string" || Number.isNaN(Date.parse(v.added)))
    return `${tag}: Eintragsdatum ungültig.`;
  const e: SummitEntry = {
    id: v.id,
    name: v.name.trim(),
    ele: v.ele as number | null,
    lon: v.lon as number | null,
    lat: v.lat as number | null,
    date: v.date,
    src: v.src as SummitSource,
    added: v.added,
  };
  if (v.note !== undefined) {
    if (typeof v.note !== "string" || v.note.length > MAX_NOTE)
      return `${tag}: Notiz ungültig oder zu lang.`;
    if (v.note.trim()) e.note = v.note.trim();
  }
  if (v.withWhom !== undefined) {
    if (typeof v.withWhom !== "string" || v.withWhom.length > MAX_WITH)
      return `${tag}: Begleitung ungültig oder zu lang.`;
    if (v.withWhom.trim()) e.withWhom = v.withWhom.trim();
  }
  return e;
}

/** A list of entries (import or storage): all valid, ids unique, at most {@link MAX_ENTRIES}. */
export function validateEntries(v: unknown): SummitEntry[] | string {
  if (!Array.isArray(v)) return "Die Gipfel müssen eine Liste sein.";
  if (v.length > MAX_ENTRIES) return `Höchstens ${MAX_ENTRIES} Gipfel.`;
  const out: SummitEntry[] = [];
  const ids = new Set<string>();
  for (const x of v) {
    const e = validateEntry(x);
    if (typeof e === "string") return e;
    if (ids.has(e.id)) return `Eintrag «${e.id}» doppelt.`;
    ids.add(e.id);
    out.push(e);
  }
  return out;
}

/** Oldest first; same day by time of entry. */
export function sortEntries(list: SummitEntry[]): SummitEntry[] {
  return [...list].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || a.added.localeCompare(b.added) || (a.id < b.id ? -1 : 1),
  );
}

/* ---------- storage ---------- */

/** Entries from localStorage; a damaged store gives an empty book (invalid entries are skipped). */
export function loadBook(): SummitEntry[] {
  const doc = loadJson<unknown>(BOOK_KEY, null);
  if (!isObj(doc) || doc.version !== BOOK_VERSION || !Array.isArray(doc.entries)) return [];
  const out: SummitEntry[] = [];
  const ids = new Set<string>();
  for (const x of doc.entries) {
    const e = validateEntry(x);
    if (typeof e === "string" || ids.has(e.id)) continue;
    ids.add(e.id);
    out.push(e);
  }
  return sortEntries(out);
}

export function saveBook(list: SummitEntry[]): boolean {
  const doc: StoredBook = { version: BOOK_VERSION, entries: sortEntries(list) };
  return saveJson(BOOK_KEY, doc);
}

/* ---------- import / export ---------- */

export function exportBook(list: SummitEntry[], now: Date = new Date()): string {
  const doc: BookExport = {
    app: BOOK_APP,
    kind: BOOK_KIND,
    version: BOOK_VERSION,
    exported: now.toISOString(),
    entries: sortEntries(list),
  };
  return JSON.stringify(doc, null, 2) + "\n";
}

export type BookImport = { ok: true; entries: SummitEntry[] } | { ok: false; error: string };

/**
 * Read a Gipfelbuch file, or a full "Meine Daten" export of the app (its field `summits`).
 */
export function parseBookImport(text: string, maxBytes = 5_000_000): BookImport {
  if (text.length > maxBytes) return { ok: false, error: "Datei ist zu gross." };
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return { ok: false, error: "Datei ist kein gültiges JSON." };
  }
  if (!isObj(doc) || doc.app !== BOOK_APP)
    return { ok: false, error: "Keine Datei von Wanderrouten Schweiz." };
  let list: unknown;
  if (doc.kind === BOOK_KIND) {
    if (doc.version !== BOOK_VERSION)
      return { ok: false, error: `Nicht unterstützte Version (${String(doc.version)}).` };
    list = doc.entries;
  } else if (doc.summits !== undefined) list = doc.summits;
  else return { ok: false, error: "Die Datei enthält kein Gipfelbuch." };
  const entries = validateEntries(list);
  if (typeof entries === "string") return { ok: false, error: entries };
  return { ok: true, entries };
}

/** same summit on the same day (name, date and – if known – position within ~100 m) */
export function sameAscent(a: SummitEntry, b: SummitEntry): boolean {
  if (a.date !== b.date || a.name.toLowerCase() !== b.name.toLowerCase()) return false;
  if (a.lon == null || b.lon == null || a.lat == null || b.lat == null) return true;
  return Math.abs(a.lon - b.lon) < 0.0015 && Math.abs(a.lat - b.lat) < 0.001;
}

/**
 * Imported entries join the book: same id → the imported one wins; same ascent under another id
 * → kept once. Returns the merged book and how many entries are new.
 */
export function mergeBook(
  current: SummitEntry[],
  imported: SummitEntry[],
): { entries: SummitEntry[]; added: number; updated: number } {
  const byId = new Map(current.map((e) => [e.id, e]));
  let added = 0;
  let updated = 0;
  for (const e of imported) {
    if (byId.has(e.id)) {
      byId.set(e.id, e);
      updated++;
      continue;
    }
    if ([...byId.values()].some((x) => sameAscent(x, e))) continue;
    byId.set(e.id, e);
    added++;
  }
  return { entries: sortEntries([...byId.values()]).slice(-MAX_ENTRIES), added, updated };
}

/* ---------- figures ---------- */

export interface BookStats {
  count: number;
  /** different summits (name + position) */
  distinct: number;
  highest: SummitEntry | null;
  /** sum of the checked summit heights, m */
  sumEle: number;
  /** entries without checked height (not in the sum) */
  unverified: number;
  first: string | null;
  last: string | null;
}

const summitKey = (e: SummitEntry) =>
  e.lon != null && e.lat != null
    ? `${e.name.toLowerCase()}|${e.lon.toFixed(3)}|${e.lat.toFixed(3)}`
    : e.name.toLowerCase();

export function bookStats(list: SummitEntry[]): BookStats {
  const s = sortEntries(list);
  let highest: SummitEntry | null = null;
  let sumEle = 0;
  let unverified = 0;
  for (const e of s) {
    if (e.ele == null) {
      unverified++;
      continue;
    }
    sumEle += e.ele;
    if (!highest || e.ele > (highest.ele ?? -Infinity)) highest = e;
  }
  return {
    count: s.length,
    distinct: new Set(s.map(summitKey)).size,
    highest,
    sumEle: Math.round(sumEle),
    unverified,
    first: s[0]?.date ?? null,
    last: s.at(-1)?.date ?? null,
  };
}

export const yearOf = (e: SummitEntry): number => Number(e.date.slice(0, 4));

/** Years with entries, newest first. */
export function yearsOf(list: SummitEntry[]): number[] {
  return [...new Set(list.map(yearOf))].sort((a, b) => b - a);
}

/** Entries grouped by year, newest year and newest ascent first. */
export function groupByYear(list: SummitEntry[]): { year: number; entries: SummitEntry[] }[] {
  return yearsOf(list).map((year) => ({
    year,
    entries: sortEntries(list.filter((e) => yearOf(e) === year)).reverse(),
  }));
}

/** today as JJJJ-MM-TT in local time */
export function today(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const MONTH_LONG = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];

/** "2025-08-12" → "12. August 2025" */
export function fmtDateLong(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day}. ${MONTH_LONG[m - 1]} ${y}`;
}

/** "2025-08-12" → "12.8.2025" */
export function fmtDateShort(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day}.${m}.${y}`;
}

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
/** 4478 → "4’478 m"; null → "Höhe ungeprüft" */
export const fmtEle = (ele: number | null): string =>
  ele == null ? "Höhe ungeprüft" : `${nf0.format(Math.round(ele))} m`;
export const fmtInt = (n: number): string => nf0.format(n);
