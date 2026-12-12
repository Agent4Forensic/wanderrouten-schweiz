import type { NetLogRow } from "../logic/settings";
import { invoke } from "./native";

/** Storage and network status of the desktop app (Rust commands in src-tauri/src/commands.rs). */

export interface StorageInfo {
  dataDir: string;
  /** map tile store: number of tiles, used bytes, size cap */
  tiles: { tiles: number; bytes: number; capBytes: number };
  tilesFileBytes: number;
  apiEntries: number;
  apiBytes: number;
  cacheFileBytes: number;
  userFileBytes: number;
  backups: number;
  backupsBytes: number;
}

export interface NetStatus {
  offline: boolean;
  log: NetLogRow[];
}

export const storageInfo = (): Promise<StorageInfo> => invoke<StorageInfo>("storage_info");
export const netStatus = (): Promise<NetStatus> => invoke<NetStatus>("net_status");
export const setOffline = (offline: boolean): Promise<void> =>
  invoke<void>("net_set_offline", { offline });
export const clearTiles = (): Promise<void> => invoke<void>("tiles_clear");
export const clearApiCache = (): Promise<number> => invoke<number>("cache_clear");

export interface BrowserInfo {
  online: boolean;
  /** used / available browser storage in bytes; null when the browser does not tell */
  usage: number | null;
  quota: number | null;
}

/** What a browser can tell: connection state and storage use (no offline switch, no request log). */
export async function browserInfo(): Promise<BrowserInfo> {
  const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  let usage: number | null = null;
  let quota: number | null = null;
  try {
    const e = await navigator.storage?.estimate?.();
    if (e && typeof e.usage === "number") usage = e.usage;
    if (e && typeof e.quota === "number") quota = e.quota;
  } catch {
    /* unknown: stays null */
  }
  return { online, usage, quota };
}
