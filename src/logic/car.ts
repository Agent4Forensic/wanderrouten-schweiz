import { cachedJson, DAY } from "../data/apicache";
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

/**
 * Driving time, cache-first from the local database (apicache.ts): road routes hardly change, so a
 * stored answer stays valid for 30 days; the server is asked at most once per second.
 */
export async function loadDrive(from: LonLat, to: LonLat): Promise<Drive | null> {
  const r = await cachedJson<OsrmResponse>(driveUrl(from, to), { ttlMs: 30 * DAY });
  return parseDrive(r.data);
}

/** Walk from the car park to the trailhead at 4 km/h (rule of thumb), whole minutes, at least 1. */
export function parkWalkMinutes(distM: number): number {
  return Math.max(1, Math.round(distM / 67));
}
