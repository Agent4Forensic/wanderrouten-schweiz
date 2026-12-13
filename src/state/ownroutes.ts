import { persistOwnRoutes, storedOwnRoutes } from "../platform/ownroutes";
import type { EndMode, StoredLeg, StoredPoint } from "../ownroute/plan";

/**
 * Own routes ("Meine Routen"), planned on the swissTLM3D network. Stored like the other personal
 * data: localStorage "wr.ownroutes.v1" in the browser, user.db in the desktop app
 * (platform/ownroutes.ts). Hikes on an own route are kept in the user data (store.ts) under the
 * route's id, like hikes on catalogue routes.
 */
export { OWN_KEY } from "../platform/ownroutes";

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
  catKm: {
    wanderweg: number;
    bergwanderweg: number;
    alpinwanderweg: number;
    /** km on paths outside the signed network (OSM, DECISIONS Nr. 101); missing in older saves */
    nicht_signalisiert?: number;
  };
  /** graph source version (swissTLM3D item date) the route was computed on */
  network: string;
  /**
   * Format 2 (DECISIONS Nr. 93, optional – older readers ignore it): the point list, how the route
   * ends, the ride per section and the sections (walking ranges in `walked`, rides with drawing).
   * Without `v` the route is format 1 (A, B, C, mode) and is migrated when opened (plan.ts).
   */
  v?: 2;
  points?: StoredPoint[];
  end?: EndMode;
  sectionRides?: (string | null)[];
  legs?: StoredLeg[];
}

type Listener = (routes: OwnRoute[]) => void;
const listeners = new Set<Listener>();

const OWN_ID_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Shape every reader relies on (same rules as `check_own_route` in crates/wr-store/src/ownroutes.rs). */
export function validOwnRoute(x: unknown): x is OwnRoute {
  const r = x as OwnRoute;
  return (
    !!r &&
    typeof r === "object" &&
    typeof r.id === "string" &&
    OWN_ID_RE.test(r.id) &&
    typeof r.name === "string" &&
    r.name.trim() !== "" &&
    r.name.length <= 200 &&
    Array.isArray(r.walked) &&
    r.walked.every((p) => Array.isArray(p) && p.length === 3 && p.every(isNum)) &&
    Array.isArray(r.drawn) &&
    isNum(r.km)
  );
}

export function loadOwnRoutes(): OwnRoute[] {
  return storedOwnRoutes().filter(validOwnRoute);
}

/** true when an id belongs to an own route (not a catalogue route) */
export const isOwnId = (id: string): boolean => id.startsWith("own-");

export function ownRouteById(id: string): OwnRoute | undefined {
  return isOwnId(id) ? loadOwnRoutes().find((r) => r.id === id) : undefined;
}

function save(list: OwnRoute[]): boolean {
  if (!persistOwnRoutes(list)) return false;
  listeners.forEach((l) => l(list));
  return true;
}

/** Imported routes replace those with the same id and come first; the others keep their order. */
export function mergeOwnRoutes(current: OwnRoute[], imported: OwnRoute[]): OwnRoute[] {
  const ids = new Set(imported.map((r) => r.id));
  return [...imported, ...current.filter((r) => !ids.has(r.id))];
}

/** Add or replace routes from an import file. */
export function importOwnRoutes(imported: OwnRoute[]): boolean {
  return imported.length ? save(mergeOwnRoutes(loadOwnRoutes(), imported)) : true;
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
