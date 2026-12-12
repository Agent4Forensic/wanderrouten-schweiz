/**
 * Local database for answers of external services (weather, timetable, car routing, station search),
 * cache-first: an answer stored on this device and still valid is used without asking the server;
 * only when nothing valid is stored, one request goes out – queued per server with a minimum gap,
 * so no service is flooded. Identical requests running at the same time share one download.
 * If the server cannot be reached, an older stored answer is used (marked `stale`).
 *
 * Storage: IndexedDB "wr-api" (falls back to memory only if IndexedDB is unavailable).
 * Map tiles have their own store (map/tilecache.ts, Cache Storage, same principle).
 *
 * Desktop app: the same call goes to the Rust core (cache.db, throttled per server, real User-Agent,
 * conditional requests), see src/platform/api.ts and crates/wr-net.
 */
import { nativeCachedJson } from "../platform/api";
import { isTauri } from "../platform/native";

export interface CacheRule {
  /** how long a stored answer counts as valid */
  ttlMs: number;
}

interface Entry {
  key: string;
  at: number;
  data: unknown;
}

const DB_NAME = "wr-api";
const STORE = "answers";
/** stored answers older than this are removed at start */
const MAX_AGE_MS = 60 * 24 * 3600 * 1000;

/** minimum gap between two requests to the same server */
const HOST_GAP_MS: Record<string, number> = {
  "routing.openstreetmap.de": 1100, // FOSSGIS: max. 1 request/s
  "transport.opendata.ch": 400,
  "api.open-meteo.com": 250,
};
const DEFAULT_GAP_MS = 500;

export const HOUR = 3600 * 1000;
export const DAY = 24 * HOUR;

let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  dbp ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => {
      resolve(req.result);
      void prune(req.result);
    };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbp;
}

const memory = new Map<string, Entry>();

async function read(key: string): Promise<Entry | null> {
  const m = memory.get(key);
  if (m) return m;
  const d = await db();
  if (!d) return null;
  return new Promise((resolve) => {
    const req = d.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => {
      const e = (req.result as Entry | undefined) ?? null;
      if (e) memory.set(key, e);
      resolve(e);
    };
    req.onerror = () => resolve(null);
  });
}

async function write(e: Entry): Promise<void> {
  memory.set(e.key, e);
  const d = await db();
  if (!d) return;
  try {
    d.transaction(STORE, "readwrite").objectStore(STORE).put(e);
  } catch {
    /* storage full: kept in memory for this session */
  }
}

async function prune(d: IDBDatabase): Promise<void> {
  try {
    const store = d.transaction(STORE, "readwrite").objectStore(STORE);
    const req = store.openCursor();
    const limit = Date.now() - MAX_AGE_MS;
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if ((c.value as Entry).at < limit) c.delete();
      c.continue();
    };
  } catch {
    /* ignore */
  }
}

/* ---------- polite request queue per server ---------- */
const nextFree = new Map<string, number>();
function slot(host: string): Promise<void> {
  const gap = HOST_GAP_MS[host] ?? DEFAULT_GAP_MS;
  const now = Date.now();
  const at = Math.max(now, nextFree.get(host) ?? 0);
  nextFree.set(host, at + gap);
  return at > now ? new Promise((r) => setTimeout(r, at - now)) : Promise.resolve();
}

const inflight = new Map<string, Promise<unknown>>();

export interface Cached<T> {
  data: T;
  /** answer taken from the device although outdated, because the server was unreachable */
  stale: boolean;
  /** time the answer was fetched (ms) */
  at: number;
}

/**
 * JSON of `url`, cache-first. `key` defaults to the URL (pass a shorter canonical key if the URL
 * carries volatile parts).
 */
export async function cachedJson<T>(url: string, rule: CacheRule, key = url): Promise<Cached<T>> {
  if (isTauri()) return nativeCachedJson<T>(url, rule.ttlMs, key);
  const hit = await read(key);
  if (hit && Date.now() - hit.at < rule.ttlMs) return { data: hit.data as T, stale: false, at: hit.at };
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    const host = new URL(url).host;
    p = slot(host)
      .then(() => fetch(url))
      .then((r) => {
        if (!r.ok) throw new Error(`${host} ${r.status}`);
        return r.json() as Promise<T>;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    const data = await p;
    const at = Date.now();
    void write({ key, at, data });
    return { data, stale: false, at };
  } catch (err) {
    if (hit) return { data: hit.data as T, stale: true, at: hit.at };
    throw err;
  }
}
