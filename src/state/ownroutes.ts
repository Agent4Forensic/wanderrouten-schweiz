/**
 * Own routes ("Meine Routen"), planned on the swissTLM3D network. Stored only in this browser /
 * app (localStorage "wr.ownroutes.v1"); separate from the catalogue user data (store.ts).
 */
export const OWN_KEY = "wr.ownroutes.v1";

export interface OwnPoint {
  name: string;
  lon: number;
  lat: number;
}

export interface OwnRoute {
  id: string;
  name: string;
  /** ISO timestamp */
  created: string;
  a: OwnPoint;
  b: OwnPoint;
  /** "back": same way back to A; "other": on to C; "oneway": ends at B */
  mode: "back" | "other" | "oneway";
  c?: OwnPoint;
  avoidAlpine: boolean;
  /** the whole walk [lon, lat, z] (rounded), for GPX, profile and figures */
  walked: [number, number, number][];
  /** drawn once: each stretch a single time */
  drawn: { cat: number; coords: [number, number][] }[];
  /** km of the walk at B (end of the way there) */
  bKm: number;
  km: number;
  minutes: number;
  up: number;
  down: number;
  high: number;
  catKm: { wanderweg: number; bergwanderweg: number; alpinwanderweg: number };
  /** graph source version (swissTLM3D item date) the route was computed on */
  network: string;
}

type Listener = (routes: OwnRoute[]) => void;
const listeners = new Set<Listener>();

function valid(x: unknown): x is OwnRoute {
  const r = x as OwnRoute;
  return (
    !!r &&
    typeof r.id === "string" &&
    typeof r.name === "string" &&
    Array.isArray(r.walked) &&
    Array.isArray(r.drawn) &&
    typeof r.km === "number"
  );
}

export function loadOwnRoutes(): OwnRoute[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OWN_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter(valid) : [];
  } catch {
    return [];
  }
}

function save(list: OwnRoute[]): boolean {
  try {
    localStorage.setItem(OWN_KEY, JSON.stringify(list));
  } catch {
    return false;
  }
  listeners.forEach((l) => l(list));
  return true;
}

/** insert or replace (same id); newest first */
export function saveOwnRoute(r: OwnRoute): boolean {
  const list = loadOwnRoutes().filter((x) => x.id !== r.id);
  return save([r, ...list]);
}

export function deleteOwnRoute(id: string): boolean {
  return save(loadOwnRoutes().filter((x) => x.id !== id));
}

export function onOwnRoutes(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const newOwnId = (): string =>
  `own-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
