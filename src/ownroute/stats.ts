/**
 * Figures of an own route from its geometry (swissTLM3D 3D lines): profile every 10 m, heights
 * unsmoothed; ascent/descent from the heights every 20 m, every rise and fall counted – the same
 * rule as the catalogue (pipeline/elevation.py, DECISIONS Nr. 109) – walking time with the Swiss
 * formula on 20-m segments (logic/hikingtime.ts).
 */
import { cumulativeMinutes } from "../logic/hikingtime";

export type Coord3 = [lon: number, lat: number, z: number];

export const STEP_M = 10;
const SMOOTH_WINDOW = 5;
/** Nr. 109: no hysteresis; heights every FIGURE_STEP_M metres */
const THRESHOLD_M = 0;
export const FIGURE_STEP_M = 20;

/** metres per degree (WGS84 ellipsoid series) at a latitude */
export function metersPerDeg(lat: number): { kx: number; ky: number } {
  const p = (lat * Math.PI) / 180;
  return {
    kx: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p),
    ky: 111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p),
  };
}

/** horizontal distance in metres (local plane; error ≪ 0.1 % over a few km) */
export function distM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const { kx, ky } = metersPerDeg((lat1 + lat2) / 2);
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * ky);
}

export interface SimpleProfile {
  d: number[];
  z: number[];
  lon: number[];
  lat: number[];
}

export function smooth(z: number[], window = SMOOTH_WINDOW): number[] {
  const h = Math.floor(window / 2);
  return z.map((_, i) => {
    const lo = Math.max(0, i - h);
    const hi = Math.min(z.length, i + h + 1);
    let s = 0;
    for (let k = lo; k < hi; k++) s += z[k];
    return s / (hi - lo);
  });
}

/** Points every `step` metres along the line (heights interpolated), last point included. */
export function profileOf(coords: Coord3[], step = STEP_M): SimpleProfile {
  const d: number[] = [];
  const z: number[] = [];
  const lon: number[] = [];
  const lat: number[] = [];
  if (!coords.length) return { d, z: [], lon, lat };
  d.push(0);
  z.push(coords[0][2]);
  lon.push(coords[0][0]);
  lat.push(coords[0][1]);
  let run = 0;
  let next = step;
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0, z0] = coords[i - 1];
    const [x1, y1, z1] = coords[i];
    const L = distM(x0, y0, x1, y1);
    if (L === 0) continue;
    while (next < run + L - 1e-9) {
      const t = (next - run) / L;
      d.push(next);
      z.push(z0 + t * (z1 - z0));
      lon.push(x0 + t * (x1 - x0));
      lat.push(y0 + t * (y1 - y0));
      next += step;
    }
    run += L;
  }
  const last = coords[coords.length - 1];
  if (run > d[d.length - 1] || d.length === 1) {
    d.push(run);
    z.push(last[2]);
    lon.push(last[0]);
    lat.push(last[1]);
  }
  return { d, z, lon, lat };
}

/** Every sample at least `step` m after the previously kept one, last sample included. */
export function subsample(d: number[], z: number[], step = FIGURE_STEP_M): number[] {
  if (!d.length) return [];
  const out = [z[0]];
  let last = d[0];
  for (let i = 1; i < d.length - 1; i++) {
    if (d[i] - last >= step - 1e-6) {
      out.push(z[i]);
      last = d[i];
    }
  }
  if (d.length > 1) out.push(z[z.length - 1]);
  return out;
}

/** Ascent and descent after the catalogue rule (Nr. 109): heights every 20 m, all counted. */
export function climb(d: number[], z: number[]): { up: number; down: number } {
  return ascentDescent(subsample(d, z), 0);
}

export function ascentDescent(z: number[], threshold = THRESHOLD_M): { up: number; down: number } {
  let up = 0;
  let down = 0;
  if (z.length < 2) return { up, down };
  let ref = z[0];
  for (let i = 1; i < z.length; i++) {
    const dz = z[i] - ref;
    if (dz >= threshold) {
      up += dz;
      ref = z[i];
    } else if (dz <= -threshold) {
      down -= dz;
      ref = z[i];
    }
  }
  return { up, down };
}

/** Steepest stretch of `win` metres in walking direction: grade in % (signed) and its start km. */
export function steepest(p: SimpleProfile, win = 100): { grade: number; km: number } | null {
  const n = p.d.length;
  let best: { grade: number; km: number } | null = null;
  let j = 0;
  for (let i = 0; i < n; i++) {
    while (j < n && p.d[j] - p.d[i] < win) j++;
    if (j >= n) break;
    const g = ((p.z[j] - p.z[i]) / (p.d[j] - p.d[i])) * 100;
    if (!best || Math.abs(g) > Math.abs(best.grade)) best = { grade: g, km: p.d[i] / 1000 };
  }
  return best;
}

export interface Figures {
  km: number;
  minutes: number;
  up: number;
  down: number;
  high: number;
  low: number;
}

export function figuresOf(p: SimpleProfile): Figures {
  const n = p.d.length;
  if (n < 2) return { km: 0, minutes: 0, up: 0, down: 0, high: p.z[0] ?? 0, low: p.z[0] ?? 0 };
  const cum = cumulativeMinutes(p.d, p.z);
  const { up, down } = climb(p.d, p.z);
  let high = -Infinity;
  let low = Infinity;
  for (const v of p.z) {
    if (v > high) high = v;
    if (v < low) low = v;
  }
  return { km: p.d[n - 1] / 1000, minutes: cum[n - 1], up, down, high, low };
}

/** Same profile walked backwards (way back on the same path: real data, reversed). */
export function reversedProfile(p: SimpleProfile): SimpleProfile {
  const L = p.d[p.d.length - 1] ?? 0;
  return {
    d: [...p.d].reverse().map((v) => L - v),
    z: [...p.z].reverse(),
    lon: [...p.lon].reverse(),
    lat: [...p.lat].reverse(),
  };
}

/**
 * Profiles of several walking parts joined end to end (a ride in between adds no distance: the
 * height jumps there). For the chart of a route with mountain transport.
 */
export function joinProfiles(parts: SimpleProfile[]): SimpleProfile {
  const out: SimpleProfile = { d: [], z: [], lon: [], lat: [] };
  let off = 0;
  for (const p of parts) {
    if (!p.d.length) continue;
    for (let i = 0; i < p.d.length; i++) {
      out.d.push(off + p.d[i]);
      out.z.push(p.z[i]);
      out.lon.push(p.lon[i]);
      out.lat.push(p.lat[i]);
    }
    off += p.d[p.d.length - 1];
  }
  return out;
}
