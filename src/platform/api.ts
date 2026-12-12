import type { Cached } from "../data/apicache";
import { invoke } from "./native";

/**
 * `cachedJson` in the desktop app: Rust answers from cache.db or asks the server once (throttled
 * per server, conditional request, stored answer as fallback). Only known services are allowed.
 */
export function nativeCachedJson<T>(url: string, ttlMs: number, key: string): Promise<Cached<T>> {
  return invoke<Cached<T>>("api_cached_json", {
    url,
    ttlMs: Math.max(0, Math.round(ttlMs)),
    key: key === url ? null : key,
  });
}
