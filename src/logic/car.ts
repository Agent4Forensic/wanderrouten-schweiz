/**
 * Driving time and distance by car on OpenStreetMap data: OSRM (Open Source Routing Machine) on the
 * public routing server of FOSSGIS e.V. (https://routing.openstreetmap.de/about.html). Free, no
 * key, CORS open. Its usage policy asks for: attribution (© OpenStreetMap contributors, OSRM) with a
 * "fix the map" link, at most one request per second, no scraping or heavy use. We send one or two
 * requests when the person opens the trip planner of a route (way there, way back), cache them per
 * session and space them at least 1.1 s apart. The time is a free-flow estimate: no traffic, no
 * parking search.
 */
const API = "https://routing.openstreetmap.de/routed-car/route/v1/driving";

export interface Drive {
  minutes: number;
  km: number;
}

interface OsrmResponse {
  code?: string;
  routes?: { duration?: number; distance?: number }[];
}

type LonLat = { lat: number; lon: number };
const ll = (p: LonLat) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

export function driveUrl(from: LonLat, to: LonLat): string {
  return `${API}/${ll(from)};${ll(to)}?overview=false&alternatives=false&steps=false`;
}

/** null if OSRM found no route (e.g. no road near a point) */
export function parseDrive(j: OsrmResponse): Drive | null {
  const r = j.code === "Ok" ? j.routes?.[0] : undefined;
  if (!r || r.duration == null || r.distance == null) return null;
  return { minutes: r.duration / 60, km: r.distance / 1000 };
}

const memo = new Map<string, Promise<Drive | null>>();
let nextSlot = 0;
const GAP_MS = 1100;

/** Wait for the next free slot so that requests are at least GAP_MS apart. */
function slot(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + GAP_MS;
  return at > now ? new Promise((res) => setTimeout(res, at - now)) : Promise.resolve();
}

export function loadDrive(from: LonLat, to: LonLat): Promise<Drive | null> {
  const url = driveUrl(from, to);
  let p = memo.get(url);
  if (!p) {
    p = slot()
      .then(() => fetch(url))
      .then((r) => {
        if (!r.ok) throw new Error(`Routing ${r.status}`);
        return r.json() as Promise<OsrmResponse>;
      })
      .then(parseDrive);
    p.catch(() => memo.delete(url));
    memo.set(url, p);
  }
  return p;
}

/** Walk from the car park to the trailhead at 4 km/h (rule of thumb), whole minutes, at least 1. */
export function parkWalkMinutes(distM: number): number {
  return Math.max(1, Math.round(distM / 67));
}
