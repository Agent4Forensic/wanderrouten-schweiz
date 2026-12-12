/** Pure helpers of the settings dialog (storage sizes, outside requests per day and server). */

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** "12’345" (Swiss thousands separator) */
export function fmtCount(n: number): string {
  if (!Number.isFinite(n)) return "–";
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "’");
}

/** Byte size for people: "0 B", "512 KB", "37,4 MB", "1,25 GB" (decimal comma as in the app texts). */
export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "–";
  const num = (v: number, d: number) => v.toFixed(d).replace(".", ",");
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < GB) return `${num(bytes / MB, bytes < 10 * MB ? 1 : 0)} MB`;
  return `${num(bytes / GB, 2)} GB`;
}

/** Share of `cap` used, 0…100 (whole percent); unknown cap → null. */
export function percentOf(used: number, cap: number): number | null {
  if (!(cap > 0) || !Number.isFinite(used) || used < 0) return null;
  return Math.min(100, Math.round((used / cap) * 100));
}

export interface NetLogRow {
  day: string;
  host: string;
  requests: number;
  notModified: number;
  errors: number;
  bytes: number;
}

export interface NetDay {
  day: string;
  hosts: NetLogRow[];
  requests: number;
  bytes: number;
}

const DAY_MS = 86_400_000;
const ymdUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * Requests of the last `days` days (today included), grouped per day (newest first), per day sorted by
 * requests. Days are UTC dates as written by the Rust log.
 */
export function groupNetLog(rows: readonly NetLogRow[], now: number, days = 7): NetDay[] {
  const first = ymdUtc(now - (days - 1) * DAY_MS);
  const byDay = new Map<string, NetLogRow[]>();
  for (const r of rows) {
    if (r.day < first) continue;
    const list = byDay.get(r.day) ?? [];
    list.push(r);
    byDay.set(r.day, list);
  }
  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, hosts]) => {
      hosts.sort((a, b) => b.requests - a.requests || a.host.localeCompare(b.host));
      return {
        day,
        hosts,
        requests: hosts.reduce((s, h) => s + h.requests, 0),
        bytes: hosts.reduce((s, h) => s + h.bytes, 0),
      };
    });
}

/** "2026-12-11" → "11.12.2026" */
export function fmtDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : day;
}
