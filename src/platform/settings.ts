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

/* ---------- offline pack and data status (src-tauri/src/pack.rs, crates/wr-net/src/pack.rs) ---------- */

export interface PackOptions {
  /** whole country up to this zoom level (5–14) */
  zAll: number;
  /** along the routes up to this level (zAll–14) */
  zRoutes: number;
  /** tiles at level `routeCellZ` the routes pass through */
  routeCells: [number, number][];
  routeCellZ: number;
  layerZMax?: Record<string, number>;
}

export interface PackEstimateRow {
  layer: string;
  label: string;
  z: number;
  all: boolean;
  tiles: number;
  local: number;
  avgBytes: number;
  /** "gemessen" | "Zoom n" | "Referenz" | "Annahme" */
  avgFrom: string;
  missingBytes: number;
}

export interface PackEstimate {
  rows: PackEstimateRow[];
  tiles: number;
  local: number;
  missing: number;
  totalBytes: number;
  missingBytes: number;
  ratePerS: number;
  etaS: number;
  usedBytes: number;
  capBytes: number;
  fits: boolean;
  neededCapBytes: number;
}

export type PackPhase =
  "idle" | "planning" | "running" | "paused" | "done" | "cancelled" | "stopped";

export interface PackStatus {
  phase: PackPhase;
  kind: string;
  options: PackOptions | null;
  total: number;
  local: number;
  downloaded: number;
  failed: number;
  bytes: number;
  startedAt: number;
  finishedAt: number | null;
  zoom: number | null;
  message: string | null;
  ratePerS: number;
}

export interface SourceAge {
  source: string;
  tiles: number;
  bytes: number;
  oldest: number;
  newest: number;
  outdated: number;
}

export interface HostAge {
  host: string;
  entries: number;
  bytes: number;
  oldest: number;
  newest: number;
  expired: number;
}

export interface DataStatus {
  now: number;
  tiles: SourceAge[];
  tileValidDays: number;
  resourceValidDays: number;
  api: HostAge[];
  pack: { options: PackOptions | null; doneAt: number | null; baseDoneAt: number | null };
}

export const packEstimate = (options: PackOptions): Promise<PackEstimate> =>
  invoke<PackEstimate>("pack_estimate", { options });
export const packStart = (options: PackOptions): Promise<PackStatus> =>
  invoke<PackStatus>("pack_start", { options });
export const packBase = (): Promise<PackStatus> => invoke<PackStatus>("pack_base");
export const packCancel = (): Promise<void> => invoke<void>("pack_cancel");
export const packStatus = (): Promise<PackStatus> => invoke<PackStatus>("pack_status");
export const packMapBusy = (busy: boolean): Promise<void> =>
  invoke<void>("pack_map_busy", { busy });
/** of these tile URLs, the ones not stored yet (loading ahead around the view, DECISIONS Nr. 91) */
export const tilesMissing = (urls: string[]): Promise<string[]> =>
  invoke<string[]>("tiles_missing", { urls });
export const dataStatus = (): Promise<DataStatus> => invoke<DataStatus>("data_status");
/** new size cap of the tile store in bytes; returns the cap in force (min. 50 MB) */
export const setTileCap = (bytes: number): Promise<number> =>
  invoke<number>("tiles_set_cap", { bytes });

/* ---------- vegetation pack of the 3D trees (src-tauri/src/veg.rs, DECISIONS Nr. 94) ---------- */

export interface VegStatus {
  phase: "missing" | "loading" | "ready" | "failed" | "cancelled";
  blocks: number;
  bytesDone: number;
  bytesTotal: number | null;
  fileBytes: number;
  message: string | null;
  url: string;
}

export const vegStatus = (): Promise<VegStatus> => invoke<VegStatus>("veg_status");
export const vegDownload = (): Promise<VegStatus> => invoke<VegStatus>("veg_download");
export const vegCancel = (): Promise<void> => invoke<void>("veg_cancel");
export const vegImport = (): Promise<VegStatus> => invoke<VegStatus>("veg_import");
