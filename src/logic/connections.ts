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
  /** departure platform at the first stop ("Gleis"/"Kante"), if the API gives one */
  platform?: string | null;
  /** rides and walks in order (only when sections were requested) */
  legs?: Leg[];
}

/** One section of a connection: a ride (train, bus, cable car …) or a walk between stops. */
export interface Leg {
  /** "IR 66", "R 21", "B 429"; null for a walk */
  line: string | null;
  /** direction of the ride (journey/to) */
  direction: string | null;
  from: string;
  departure: string; // ISO
  platform: string | null;
  to: string;
  arrival: string; // ISO
  /** walking minutes for a walk section */
  walkMin: number | null;
}

/** "00d01:14:00" → 74 */
export function durationMinutes(d: string): number {
  const m = /(\d+)d(\d+):(\d+):(\d+)/.exec(d);
  if (!m) return NaN;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]);
}

interface ApiSection {
  journey?: { category?: string | null; number?: string | null; to?: string | null } | null;
  walk?: { duration?: number | null } | null;
  departure?: {
    station?: { name?: string | null } | null;
    departure?: string | null;
    platform?: string | null;
  };
  arrival?: { station?: { name?: string | null } | null; arrival?: string | null };
}
export interface ApiConnection {
  from?: { departure?: string; platform?: string | null };
  to?: { arrival?: string };
  duration?: string;
  transfers?: number;
  products?: string[];
  sections?: ApiSection[];
}

function parseLeg(s: ApiSection): Leg | null {
  const dep = s.departure?.departure;
  const arr = s.arrival?.arrival ?? dep;
  if (!dep || !arr) return null;
  const j = s.journey;
  const line = j?.category ? [j.category, j.number].filter(Boolean).join(" ") : null;
  return {
    line,
    direction: j?.to ?? null,
    from: s.departure?.station?.name ?? "",
    departure: dep,
    platform: s.departure?.platform || null,
    to: s.arrival?.station?.name ?? "",
    arrival: arr,
    walkMin: s.walk && s.walk.duration != null ? Math.round(s.walk.duration / 60) : null,
  };
}

export function parseConnections(j: { connections?: ApiConnection[] }): Connection[] {
  return (j.connections ?? [])
    .filter((c) => c.from?.departure && c.to?.arrival && c.duration)
    .map((c) => {
      const out: Connection = {
        departure: c.from!.departure!,
        arrival: c.to!.arrival!,
        minutes: durationMinutes(c.duration!),
        transfers: c.transfers ?? 0,
        products: c.products ?? [],
        platform: c.from?.platform || null,
      };
      if (c.sections) out.legs = c.sections.map(parseLeg).filter((l): l is Leg => !!l);
      return out;
    });
}

/** First ride of a connection (skips a leading walk). */
export function firstRide(c: Connection): Leg | null {
  return c.legs?.find((l) => l.line) ?? null;
}

const memo = new Map<string, Promise<Connection[]>>();

const FIELDS = [
  "connections/duration",
  "connections/transfers",
  "connections/products",
  "connections/from/departure",
  "connections/from/platform",
  "connections/to/arrival",
  "connections/sections/journey/category",
  "connections/sections/journey/number",
  "connections/sections/journey/to",
  "connections/sections/walk/duration",
  "connections/sections/departure/station/name",
  "connections/sections/departure/departure",
  "connections/sections/departure/platform",
  "connections/sections/arrival/station/name",
  "connections/sections/arrival/arrival",
];

/**
 * Query of /v1/connections. `arrival`: `time` is the latest arrival (isArrivalTime=1, the API then
 * returns connections arriving at or before it); otherwise the earliest departure.
 */
export function connectionsUrl(
  from: string,
  to: string,
  date: string,
  time: string,
  arrival = false,
): string {
  const q = new URLSearchParams({ from, to, date, time, limit: "4" });
  if (arrival) q.set("isArrivalTime", "1");
  for (const f of FIELDS) q.append("fields[]", f);
  return `${API}/connections?${q}`;
}

/**
 * Connections from `from` to `to` on `date` (YYYY-MM-DD): leaving at or after `time` (HH:MM), or
 * with `arrival` arriving at or before it.
 */
export function loadConnections(
  from: string,
  to: string,
  date: string,
  time: string,
  arrival = false,
): Promise<Connection[]> {
  const url = connectionsUrl(from, to, date, time, arrival);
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

/** Epoch ms of an API time; "+0100" gets a colon (WebKit does not parse it without). */
export function isoMs(s: string): number {
  return Date.parse(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
}

/** For "leave at …": the connection arriving first, then the one with fewest changes. */
export function earliestArrival(cs: Connection[]): Connection | null {
  return (
    [...cs].sort((a, b) => isoMs(a.arrival) - isoMs(b.arrival) || a.transfers - b.transfers)[0] ??
    null
  );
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
