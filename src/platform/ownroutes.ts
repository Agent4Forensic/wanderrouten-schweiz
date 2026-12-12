import { invoke, isTauri } from "./native";

/**
 * Persistence of own routes ("Meine Routen", src/state/ownroutes.ts) – same scheme as the other
 * personal data (platform/user.ts):
 *
 * - Browser: localStorage `wr.ownroutes.v1`.
 * - Desktop app: user.db (table `own_route`) is the source. At start the localStorage list is
 *   handed over once (one transaction, count verified, then marked as moved). Changes go to Rust
 *   write-behind (only the newest list is sent); localStorage keeps a copy as fallback.
 */
export const OWN_KEY = "wr.ownroutes.v1";
/** set while the newest list is only in localStorage (user.db refused or missed a save) */
const DIRTY_KEY = "wrsys.own-unsaved";

interface OwnBoot {
  routes: unknown[];
  migration: { imported: boolean; count: number };
}

let native = false;
let memory: unknown[] | null = null;

function readLocal(): unknown[] {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(OWN_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeLocal(list: unknown[]): boolean {
  try {
    globalThis.localStorage?.setItem(OWN_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function setDirty(on: boolean): void {
  try {
    if (on) globalThis.localStorage?.setItem(DIRTY_KEY, "1");
    else globalThis.localStorage?.removeItem(DIRTY_KEY);
  } catch {
    /* ignore */
  }
}

/** true when own routes are kept in the Rust database */
export const nativeOwnStore = (): boolean => native;

/**
 * Desktop app: move the localStorage list once, then load the list from user.db. `keep` filters
 * the routes the app can show (src/state/ownroutes.ts `valid`). Errors → localStorage as before.
 */
export async function bootOwnRoutes(keep: (x: unknown) => boolean): Promise<void> {
  if (!isTauri()) return;
  try {
    const legacy = readLocal().filter(keep);
    const boot = await invoke<OwnBoot>("own_routes_boot", { legacy });
    native = true;
    if (globalThis.localStorage?.getItem(DIRTY_KEY)) {
      // the last session could not save its final list to user.db: the localStorage copy is newer
      memory = legacy;
      persistOwnRoutes(legacy);
    } else {
      memory = boot.routes.filter(keep);
      writeLocal(memory);
    }
    if (boot.migration.imported)
      console.info("Eigene Routen in user.db übernommen", boot.migration);
  } catch (err) {
    console.warn("Eigene Routen: lokale Datenbank nicht verfügbar – Browser-Speicher.", err);
  }
}

/** The stored list (user.db in the app, else localStorage). */
export function storedOwnRoutes(): unknown[] {
  return native && memory ? memory : readLocal();
}

let pending: unknown[] | null = null;
let sending = false;

async function pump(): Promise<void> {
  sending = true;
  while (pending) {
    const routes = pending;
    pending = null;
    try {
      await invoke("own_routes_set", { routes });
      if (!pending) setDirty(false);
    } catch (err) {
      // the localStorage copy stays and wins at the next start; the next change tries again
      console.warn("Eigene Routen nicht in user.db gespeichert", err);
    }
  }
  sending = false;
}

/** Save the whole list. false: nowhere stored (browser storage full and no database). */
export function persistOwnRoutes(list: unknown[]): boolean {
  const local = writeLocal(list);
  if (!native) return local;
  memory = list;
  pending = list;
  // a stale copy (localStorage full) must not win at the next start
  setDirty(local);
  if (!sending) void pump();
  return true;
}
