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
}
