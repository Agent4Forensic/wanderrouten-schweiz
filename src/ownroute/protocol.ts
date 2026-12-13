import type { AccessPoint, RouteOptions, RouteResult, SnapPoint } from "./graph";
import type { WayOption } from "./options";
import type { Target } from "./search";

export type WorkerRequest = { id: number } & (
  | { type: "init"; base: string }
  | { type: "search"; query: string; center: [number, number] | null; limit?: number }
  | { type: "snap"; lon: number; lat: number; maxM: number; signedOnly?: boolean }
  | { type: "route"; from: SnapPoint; to: SnapPoint; opts: RouteOptions }
  | { type: "options"; target: SnapPoint; dir: "up" | "down"; opts: RouteOptions }
  | { type: "near"; lon: number; lat: number; radiusM: number; types: number[]; limit?: number }
  /** network edge under each point of a line (route band under the profile, Nr. 111) */
  | { type: "along"; lon: number[]; lat: number[]; maxM: number }
  /** OSM summit crosses of the targets file (Gipfel-Infofenster, Nr. 111) */
  | { type: "crosses" }
);

export interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
  /** time spent in the worker */
  ms: number;
  tiles: number;
}

export interface ResultTypes {
  init: boolean;
  search: Target[];
  snap: SnapPoint | null;
  route: RouteResult;
  options: WayOption[];
  /** access points (stops, car parks …) with the straight-line distance to the query point */
  near: (AccessPoint & { airM: number })[];
  /** per point: edge id (-1 = none), fraction along it, kind byte (-1 = none), attribute byte */
  along: { edge: number[]; frac: number[]; kind: number[]; attr: number[] };
  /** [name, lon, lat, height m or null] of every summit with `summit:cross=yes` */
  crosses: [string, number, number, number | null][];
}
