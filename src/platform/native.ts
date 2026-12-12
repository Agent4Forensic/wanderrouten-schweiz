/**
 * Platform switch: in the desktop app (Tauri) data, storage and network go through the Rust core
 * (local SQLite databases, polite network module, see docs/PLAN-desktop-rust.md); in the browser
 * everything stays as before (IndexedDB, Cache Storage, localStorage).
 */
import { convertFileSrc, invoke as tauriInvoke } from "@tauri-apps/api/core";

/** true inside the Tauri desktop app */
export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Call a Rust command (desktop app only). */
export function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return tauriInvoke<T>(cmd, args);
}

/** URL scheme of the Rust tile store (src-tauri/src/tiles.rs). */
export const TILE_SCHEME = "wrtile";

/**
 * Address of a map tile in the Rust tile store. The original URL travels encoded in the path:
 * macOS/Linux `wrtile://localhost/<url>`, Windows `http://wrtile.localhost/<url>`.
 */
export function tileSchemeUrl(url: string): string {
  return convertFileSrc(url, TILE_SCHEME);
}
