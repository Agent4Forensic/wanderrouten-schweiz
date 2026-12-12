/**
 * State of "Mein Zuhause": the home place, the driving times to all route starts (computed once per
 * home in the background) and the typical bus/train times of routes opened so far.
 *
 * Storage like the other settings: localStorage keys `wr.home.v1`, `wr.homedrive.v1`,
 * `wr.homept.v1`; the desktop app mirrors `wr.*` keys into user.db (platform/user.ts). The answers
 * of the servers additionally sit in the local answer store (data/apicache.ts: IndexedDB in the
 * browser, cache.db in the desktop app), so a lost setting is rebuilt without new requests.
 */
import { cachedJson, DAY } from "../data/apicache";
import { loadConnections, nearestStation } from "../logic/connections";
import {
  chunks,
  driveTargets,
  homeKey,
  parseTable,
  ptCell,
  PT_TIME,
  roundCoord,
  sanitizeHome,
  startKey,
  tableUrl,
  TABLE_CHUNK,
  typicalWeekday,
  type DriveCell,
  type Home,
  type OsrmTable,
  type PtCell,
} from "../logic/home";
import { loadJson, saveJson } from "../logic/storage";
import { settingsChanged } from "../platform/user";
import type { Route } from "../types";

export const HOME_KEY = "wr.home.v1";
const DRIVE_KEY = "wr.homedrive.v1";
const PT_KEY = "wr.homept.v1";
/** typical connections kept per home (oldest dropped) */
const MAX_PT = 400;
/** road routes hardly change: a stored table answer stays valid for a year */
const TABLE_TTL = 365 * DAY;

/** [minutes, km, snap m] – compact for storage */
type DriveRow = [number, number, number] | null;
interface DriveStore {
  key: string;
  v: Record<string, DriveRow>;
}
interface PtStore {
  key: string;
  v: Record<string, PtCell | null>;
}

export interface DriveProgress {
  done: number;
  total: number;
  running: boolean;
  /** last error text (German), null if fine */
  error: string | null;
}

export interface HomeState {
  home: Home | null;
  progress: DriveProgress;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let home: Home | null = null;
let drive: DriveStore | null = null;
let pt: PtStore | null = null;
let progress: DriveProgress = { done: 0, total: 0, running: false, error: null };
let loaded = false;
let routesRef: Route[] = [];
let runToken = 0;

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  home = sanitizeHome(loadJson<unknown>(HOME_KEY, null));
  const k = home ? homeKey(home) : null;
  const d = loadJson<DriveStore | null>(DRIVE_KEY, null);
  drive = d && d.key === k && typeof d.v === "object" && d.v ? d : null;
  const p = loadJson<PtStore | null>(PT_KEY, null);
  pt = p && p.key === k && typeof p.v === "object" && p.v ? p : null;
}

const emit = () => listeners.forEach((l) => l());

export function subscribeHome(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getHome(): Home | null {
  ensureLoaded();
  return home;
}

export function homeProgress(): DriveProgress {
  return progress;
}

/** Driving result to a route start: undefined = not computed (yet), null = no road route. */
export function driveFor(r: Route): DriveCell | null | undefined {
  ensureLoaded();
  if (!home || !r.start || !drive) return undefined;
  const row = drive.v[startKey(r.start)];
  if (row === undefined) return undefined;
  return row ? { min: row[0], km: row[1], snapM: row[2] } : null;
}

/** Typical bus/train result of a route: undefined = not looked up, null = no connection found. */
export function ptFor(r: Route): PtCell | null | undefined {
  ensureLoaded();
  if (!home || !pt) return undefined;
  const c = pt.v[r.id];
  // looked up from another station (home changed its station): not valid any more
  return c && c.from !== home.station ? undefined : c;
}

function saveDrive(): void {
  if (drive) saveJson(DRIVE_KEY, drive);
  settingsChanged();
}

function savePt(): void {
  if (!pt) return;
  const ids = Object.keys(pt.v);
  // insertion order = lookup order: drop the oldest
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_PT))) delete pt.v[id];
  saveJson(PT_KEY, pt);
  settingsChanged();
}

/**
 * Set (or with null: delete) the home. A different position drops the stored times and starts the
 * car table in the background; the station for bus and train is looked up if not given.
 */
export function setHome(next: Home | null): void {
  ensureLoaded();
  const clean = next ? sanitizeHome(next) : null;
  if (next && !clean) throw new Error("Ungültiges Zuhause");
  const changed = (home ? homeKey(home) : null) !== (clean ? homeKey(clean) : null);
  home = clean;
  if (changed) {
    drive = null;
    pt = null;
    try {
      globalThis.localStorage?.removeItem(DRIVE_KEY);
      globalThis.localStorage?.removeItem(PT_KEY);
    } catch {
      /* ignore */
    }
    runToken++;
    progress = { done: 0, total: 0, running: false, error: null };
  }
  if (clean) saveJson(HOME_KEY, clean);
  else
    try {
      globalThis.localStorage?.removeItem(HOME_KEY);
    } catch {
      /* ignore */
    }
  settingsChanged();
  emit();
  if (clean && !clean.station) void findStation(clean);
  if (clean && changed) void computeDrives();
}

async function findStation(h: Home): Promise<void> {
  try {
    const st = await nearestStation(roundCoord(h.lat), roundCoord(h.lon));
    if (st && home && homeKey(home) === homeKey(h) && !home.station) {
      home = { ...home, station: st };
      saveJson(HOME_KEY, home);
      settingsChanged();
      emit();
    }
  } catch {
    /* stays unknown; the detail view says so */
  }
}

/** Remember the route list (needed for the car table); starts missing computations. */
export function homeRoutes(routes: Route[]): void {
  routesRef = routes;
  ensureLoaded();
  if (home && !home.station) void findStation(home);
  if (home) void computeDrives();
}

/**
 * Car table for all route starts not yet known, in chunks of TABLE_CHUNK, one after the other
 * (the answer store queues them at most one per 1.1 s for this server). Never awaited by the UI.
 */
export async function computeDrives(): Promise<void> {
  ensureLoaded();
  const h = home;
  if (!h || !routesRef.length || progress.running) return;
  const my = ++runToken;
  const key = homeKey(h);
  drive ??= { key, v: {} };
  const targets = driveTargets(routesRef);
  const parts = chunks(targets, TABLE_CHUNK);
  const known = () => targets.filter((t) => drive!.v[t] !== undefined).length;
  progress = { done: known(), total: targets.length, running: true, error: null };
  emit();
  for (const part of parts) {
    if (part.every((t) => drive!.v[t] !== undefined)) continue;
    try {
      const r = await cachedJson<OsrmTable>(tableUrl(h, part), { ttlMs: TABLE_TTL });
      if (my !== runToken) return; // home changed meanwhile
      const cells = parseTable(r.data, part.length);
      part.forEach((t, i) => {
        const c = cells[i];
        drive!.v[t] = c
          ? [Math.round(c.min * 10) / 10, Math.round(c.km * 10) / 10, Math.round(c.snapM)]
          : null;
      });
      saveDrive();
      progress = { ...progress, done: known() };
      emit();
    } catch (err) {
      if (my !== runToken) return;
      progress = {
        ...progress,
        running: false,
        error: `Fahrzeiten unvollständig (${err instanceof Error ? err.message : "Server nicht erreichbar"}).`,
      };
      emit();
      return;
    }
  }
  if (my !== runToken) return;
  progress = { ...progress, done: known(), running: false };
  emit();
}

/**
 * Typical bus/train time home station → station at the route start (next Tue–Thu, from 07:00),
 * cache-first (timetable answers 12 h in the answer store; the result is kept per home).
 */
export async function loadPtFor(r: Route, force = false): Promise<PtCell | null | undefined> {
  ensureLoaded();
  const h = home;
  if (!h || !h.station || !r.pt_start) return undefined;
  if (!force && ptFor(r) !== undefined) return ptFor(r);
  const date = typicalWeekday();
  const cs = await loadConnections(h.station, r.pt_start, date, PT_TIME);
  if (!home || homeKey(home) !== homeKey(h)) return undefined;
  const cell = ptCell(cs, date, h.station, r.pt_start);
  pt ??= { key: homeKey(h), v: {} };
  delete pt.v[r.id];
  pt.v[r.id] = cell;
  savePt();
  emit();
  return cell;
}

/** For tests: forget the in-memory state (re-read from storage on next use). */
export function resetHomeForTests(): void {
  loaded = false;
  home = null;
  drive = null;
  pt = null;
  routesRef = [];
  runToken++;
  progress = { done: 0, total: 0, running: false, error: null };
  listeners.clear();
}
