/**
 * Public transport connections from transport.opendata.ch (Swiss timetable data, free, no key).
 * Only called when a route is opened and a "Start ab" place is set.
 */
const API = "https://transport.opendata.ch/v1";

export interface Connection {
  departure: string; // ISO
  arrival: string; // ISO
  minutes: number;
  transfers: number;
  products: string[];
}

/** "00d01:14:00" → 74 */
export function durationMinutes(d: string): number {
  const m = /(\d+)d(\d+):(\d+):(\d+)/.exec(d);
  if (!m) return NaN;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

interface ApiConnection {
  from?: { departure?: string };
  to?: { arrival?: string };
  duration?: string;
  transfers?: number;
  products?: string[];
}

export function parseConnections(j: { connections?: ApiConnection[] }): Connection[] {
  return (j.connections ?? [])
    .filter((c) => c.from?.departure && c.to?.arrival && c.duration)
    .map((c) => ({
      departure: c.from!.departure!,
      arrival: c.to!.arrival!,
      minutes: durationMinutes(c.duration!),
      transfers: c.transfers ?? 0,
      products: c.products ?? [],
    }));
}

const memo = new Map<string, Promise<Connection[]>>();

/** Connections leaving `from` for `to` at or after `date` (YYYY-MM-DD) `time` (HH:MM). */
export function loadConnections(
  from: string,
  to: string,
  date: string,
  time: string,
): Promise<Connection[]> {
  const q = new URLSearchParams({ from, to, date, time, limit: "3" });
  for (const f of [
    "connections/duration",
    "connections/transfers",
    "connections/products",
    "connections/from/departure",
    "connections/to/arrival",
  ])
    q.append("fields[]", f);
  const url = `${API}/connections?${q}`;
  let p = memo.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Fahrplan ${r.status}`);
        return r.json() as Promise<{ connections?: ApiConnection[] }>;
      })
      .then(parseConnections);
    p.catch(() => memo.delete(url));
    memo.set(url, p);
  }
  return p;
}

/** Nearest station name to a position (for "Mein Standort"). */
export async function nearestStation(lat: number, lon: number): Promise<string | null> {
  const r = await fetch(`${API}/locations?x=${lat}&y=${lon}&type=station`);
  if (!r.ok) return null;
  const j = (await r.json()) as { stations?: { name?: string; id?: string | null }[] };
  return j.stations?.find((s) => s.id && s.name)?.name ?? null;
}

/** Fastest connection (fewest minutes, then fewest changes). */
export function fastest(cs: Connection[]): Connection | null {
  return [...cs].sort((a, b) => a.minutes - b.minutes || a.transfers - b.transfers)[0] ?? null;
}

/** "1 h 14 min" */
export function fmtMinutes(min: number): string {
  if (!Number.isFinite(min)) return "–";
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
}

/** Start of the return trip: arrival + walking time + breaks (¼ of walking time, at least 30 min). */
export function returnTime(arrivalIso: string, walkHours: number): Date {
  const t = new Date(arrivalIso);
  const walkMin = walkHours * 60;
  return new Date(t.getTime() + (walkMin + Math.max(30, walkMin / 4)) * 60_000);
}
