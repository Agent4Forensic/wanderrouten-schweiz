import type { UserData } from "../types";
import { migrateUserData } from "../logic/hikelog";
import { loadJson, saveJson } from "../logic/storage";
import { exportUserData } from "../logic/userio";
import { invoke, isTauri } from "./native";
import { OWN_KEY } from "./ownroutes";

/**
 * Persistence of personal data (lists, hikes, rating, notes) and settings.
 *
 * - Browser: localStorage, as before.
 * - Desktop app: user.db (SQLite) in the Rust core is the source. At start, the localStorage content
 *   is handed over once (Rust imports it in one transaction, checks the counts, marks it as moved).
 *   Every change goes to Rust write-behind (the UI never waits); localStorage keeps a copy as
 *   fallback. Settings (`wr.*` keys) are mirrored into user.db and restored from there at start.
 */

// v2: hikes per route. v1 (only doneOn) is migrated on load; the v1 key stays untouched as a backup.
export const USER_KEY = "wr.user.v2";
export const USER_KEY_V1 = "wr.user.v1";
/** personal data with its own tables in user.db: not mirrored as settings */
const USER_KEYS = new Set([USER_KEY, USER_KEY_V1, OWN_KEY]);
/** set while the newest personal data is only in localStorage (user.db refused or missed a save) */
const DIRTY_KEY = "wrsys.user-unsaved";
const MAX_SETTING_CHARS = 200_000;

interface Boot {
  user: unknown;
  settings: Record<string, string>;
  migration: { imported: boolean; counts: { routes: number; listEntries: number; hikes: number } };
}

let native = false;
let bootUser: UserData | null = null;

const legacyUser = (): unknown =>
  loadJson<unknown>(USER_KEY, null) ?? loadJson<unknown>(USER_KEY_V1, null);

/** Personal data at start: from user.db in the desktop app, else from localStorage. */
export function initialUser(): UserData {
  return bootUser ?? migrateUserData(legacyUser());
}

/** true when personal data is kept in the Rust database */
export const nativeUserStore = (): boolean => native;

/**
 * Desktop app: move localStorage data once, then load user data and settings from user.db.
 * Must finish before the store is created (see main.ts). Errors → localStorage as before.
 */
export async function bootUserData(): Promise<void> {
  if (!isTauri()) return;
  try {
    const legacy = exportUserData(migrateUserData(legacyUser()));
    const boot = await invoke<Boot>("user_boot", { legacy });
    for (const [k, v] of Object.entries(boot.settings)) {
      if (USER_KEYS.has(k)) continue; // older versions mirrored own routes as a setting
      try {
        globalThis.localStorage?.setItem(k, v);
      } catch {
        /* storage full: the setting stays in user.db */
      }
    }
    native = true;
    if (loadJson<unknown>(DIRTY_KEY, null)) {
      // the last session could not save its final state to user.db: the localStorage copy is newer
      bootUser = migrateUserData(legacyUser());
      persistUser(bootUser);
    } else bootUser = migrateUserData(boot.user);
    if (boot.migration.imported) console.info("Nutzerdaten in user.db übernommen", boot.migration);
    lastSettings = JSON.stringify(collectSettings());
    watchSettings();
  } catch (err) {
    console.warn("Lokale Datenbank nicht verfügbar – Daten bleiben im Browser-Speicher.", err);
  }
}

/* ---------- personal data: write-behind ---------- */

let pending: UserData | null = null;
let sending = false;

async function pump(): Promise<void> {
  sending = true;
  while (pending) {
    const user = pending;
    pending = null;
    try {
      await invoke("user_set", { user });
      if (!pending) clearDirty();
    } catch (err) {
      // the copy in localStorage stays and wins at the next start; the next change tries again
      console.warn("Nutzerdaten nicht in user.db gespeichert", err);
    }
  }
  sending = false;
}

/** Save personal data: localStorage always (browser; fallback copy in the app), user.db in the app. */
export function persistUser(user: UserData): void {
  saveJson(USER_KEY, user);
  if (!native) return;
  // only the newest state is sent; changes during a running save are merged into one
  pending = user;
  saveJson(DIRTY_KEY, 1);
  if (!sending) void pump();
}

function clearDirty(): void {
  try {
    globalThis.localStorage?.removeItem(DIRTY_KEY);
  } catch {
    /* ignore */
  }
}

/* ---------- settings mirror ---------- */

let lastSettings = "";
let timer: ReturnType<typeof setTimeout> | null = null;

function collectSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  const ls = globalThis.localStorage;
  if (!ls) return out;
  const keys: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k && k.startsWith("wr.") && k.length <= 100 && !USER_KEYS.has(k)) keys.push(k);
  }
  for (const k of keys.sort()) {
    const v = ls.getItem(k);
    if (v !== null && v.length <= MAX_SETTING_CHARS) out[k] = v;
  }
  return out;
}

/** Send changed settings to user.db now (desktop app only). */
export function syncSettings(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!native) return;
  const settings = collectSettings();
  const json = JSON.stringify(settings);
  if (json === lastSettings) return;
  lastSettings = json;
  invoke("settings_set", { settings }).catch((err: unknown) => {
    lastSettings = "";
    console.warn("Einstellungen nicht in user.db gespeichert", err);
  });
}

/** A setting changed: mirror it soon (bundles quick changes). */
export function settingsChanged(): void {
  if (!native || timer) return;
  timer = setTimeout(syncSettings, 1000);
}

function watchSettings(): void {
  // some UI modules write their settings straight to localStorage: check regularly and on leaving
  setInterval(syncSettings, 15_000);
  globalThis.addEventListener?.("pagehide", syncSettings);
  globalThis.document?.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") syncSettings();
  });
}
