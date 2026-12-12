/**
 * Walk between a stop (train/bus/cable car) and the trailhead – and back from the finish. Only real
 * data: the stop's position (OSM, from the route's POIs) and
 * 1. the path over the local hiking network (swissTLM3D, same search as "Eigene Route"), timed with
 *    the Swiss hiking-time formula – parts between the stop/trailhead and the network (≤ 150 m,
 *    streets, not in the network) count as straight line with the factor below; or
 * 2. when the network does not connect the two: straight line × detour factor, labelled
 *    "Luftlinie, Schätzung" in the UI.
 * Under MIN_WALK_M nothing is shown or added (DECISIONS Nr. 77).
 */
import type { Poi } from "../types";
import { cumulativeMinutes } from "./hikingtime";
import { distM, profileOf, type Coord3 } from "../ownroute/stats";

/** shorter walks are left out (no row, no time) */
export const MIN_WALK_M = 50;
/** streets and paths wind: a real way is longer than the straight line (conservative rule of thumb) */
export const DETOUR = 1.3;
/** flat pace for estimates, km/h (below the Swiss formula's ≈ 4.2 km/h: pavement with luggage, crossings) */
export const EST_KMH = 4;
/** max. distance stop/trailhead → network that still counts as "on the network" */
export const SNAP_M = 150;

export interface StopWalk {
  /** walk length, metres */
  m: number;
  /** whole minutes, rounded up */
  min: number;
  basis: "network" | "air";
  /** straight line between the two points, metres */
  airM: number;
}

type P = { lon: number; lat: number };

export const airDistance = (a: P, b: P): number => distM(a.lon, a.lat, b.lon, b.lat);

/** Straight line × detour at flat pace (estimate). */
export function airWalk(airM: number): StopWalk {
  const m = airM * DETOUR;
  return { m, min: Math.ceil((m / 1000 / EST_KMH) * 60), basis: "air", airM };
}

/**
 * Walk along a network path (3D coordinates) plus the off-network ends (straight line, metres).
 * Time: Swiss formula on the path's elevation profile + ends at estimate pace.
 */
export function networkWalk(coords: Coord3[], offM: number, airM: number): StopWalk {
  const prof = profileOf(coords);
  const cum = cumulativeMinutes(prof.d, prof.z);
  const pathM = prof.d[prof.d.length - 1] ?? 0;
  const off = offM * DETOUR;
  const min = (cum[cum.length - 1] ?? 0) + (off / 1000 / EST_KMH) * 60;
  return { m: pathM + off, min: Math.ceil(min), basis: "network", airM };
}

/** the walk, or null when too short to count */
export const countsAsWalk = (w: StopWalk | null): w is StopWalk => !!w && w.m >= MIN_WALK_M;

/** The stop `name` among the route's POIs; with several of that name the one closest to `near`. */
export function findStop(pois: Poi[], name: string | null | undefined, near: P | null): Poi | null {
  if (!name) return null;
  const c = pois.filter((p) => (p.kind === "station" || p.kind === "stop") && p.name === name);
  if (!c.length) return null;
  if (!near) return c[0];
  return c.sort((a, b) => airDistance(a, near) - airDistance(b, near))[0];
}

/** "ca. 12 min · 0,8 km" */
export function walkMeta(w: StopWalk): string {
  const km = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dist = w.m < 950 ? `${Math.round(w.m / 10) * 10} m` : `${km.format(w.m / 1000)} km`;
  return `ca. ${w.min} min · ${dist}`;
}

/** where the figure comes from – shown with every walk row */
export const walkBasis = (w: StopWalk): string =>
  w.basis === "network"
    ? "Weg über das Wanderwegnetz (swissTLM3D), Gehzeit nach Schweizer Formel"
    : "Luftlinie, Schätzung (Faktor 1,3, 4 km/h) – Weg nicht im Wanderwegnetz";
