/**
 * Wandersimulator (Wunsch Jan, 2026-12-13, DECISIONS Nr. 107): pure logic, no map.
 *
 * 1. „Ablaufen“: a planned route is walked automatically at eye height. The track is resampled to
 *    equal steps, each step gets its walking time (Swiss hiking-time formula, as the route figures),
 *    so 1× is walking pace and the camera slows down uphill by itself. The view direction looks at
 *    the mean of the points ahead (no jerk at corners) and is smoothed in time once more.
 * 2. „Figur absetzen“: walking freely with the keys; the speed follows the slope (same formula),
 *    too steep stops.
 *
 * The map side is src/map/simulator.ts, the controls src/ui/simulator.ts.
 */
import { minutesPerKm } from "./hikingtime";

const R_EARTH = 6_371_008.8;
const RAD = Math.PI / 180;

/** resampling step along the track, m */
export const SIM_STEP_M = 5;
/** tempo choices: 1× = walking pace (hiking-time formula) */
export const SIM_SPEEDS = [1, 2, 5, 10, 20, 50, 100, 200] as const;
/** tempo at the start */
export const SIM_SPEED_START = 20;
/** looking slightly down to the horizon (MapLibre pitch: 90° = horizontal) */
export const SIM_PITCH = 83;
export const SIM_PITCH_MIN = 70;
export const SIM_PITCH_MAX = 85;

export interface SimTrack {
  lon: number[];
  lat: number[];
  /** height of the track (m), from the route data; NaN where unknown */
  z: number[];
  /** distance from the start, m */
  s: number[];
  /** walking time from the start, s (0 across rides) */
  t: number[];
  /** a ride starts after this index (no walking to the next point) */
  gap: boolean[];
}

export interface SimWaypoint {
  name: string;
  kind: string;
  lon: number;
  lat: number;
}

/** distance between two points, m (equirectangular, exact enough for steps of metres) */
export function distM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const x = (lon2 - lon1) * RAD * Math.cos(((lat1 + lat2) / 2) * RAD);
  const y = (lat2 - lat1) * RAD;
  return Math.hypot(x, y) * R_EARTH;
}

/** bearing from point 1 to point 2, degrees clockwise from north (−180…180) */
export function bearingTo(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const x = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * RAD);
  const y = lat2 - lat1;
  return Math.atan2(x, y) / RAD;
}

/** point `m` metres from (lon, lat) towards `bearing` */
export function offsetM(lon: number, lat: number, bearing: number, m: number): [number, number] {
  const b = bearing * RAD;
  const dLat = (m * Math.cos(b)) / R_EARTH / RAD;
  const dLon = (m * Math.sin(b)) / (R_EARTH * Math.cos(lat * RAD)) / RAD;
  return [lon + dLon, lat + dLat];
}

/** angle difference b − a in −180…180 */
export function angleDiff(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

export const wrap180 = (a: number): number => angleDiff(0, a);

/**
 * Build the track from coordinates [lon, lat] or [lon, lat, z]: resampled every `step` metres
 * (vertices are kept, so corners stay where they are). `rides`: indices of `coords` after which a
 * ride follows (lift between two walks of an own route): not walked, not resampled.
 */
export function buildTrack(
  coords: ArrayLike<ArrayLike<number>>,
  step = SIM_STEP_M,
  rides: ReadonlySet<number> = new Set(),
): SimTrack {
  const tr: SimTrack = { lon: [], lat: [], z: [], s: [], t: [], gap: [] };
  const push = (lon: number, lat: number, z: number, s: number) => {
    tr.lon.push(lon);
    tr.lat.push(lat);
    tr.z.push(z);
    tr.s.push(s);
    tr.gap.push(false);
  };
  let s = 0;
  let prev: ArrayLike<number> | null = null;
  let ride = false;
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    const z = c.length > 2 && Number.isFinite(c[2]) ? c[2] : NaN;
    if (!prev) {
      push(c[0], c[1], z, 0);
      prev = c;
      ride = rides.has(i);
      continue;
    }
    const d = distM(prev[0], prev[1], c[0], c[1]);
    if (d < 0.01) {
      // the same point again: a ride of no length ends here, or one starts here
      ride = rides.has(i);
      continue;
    }
    if (ride) {
      tr.gap[tr.gap.length - 1] = true;
    } else {
      const pz = prev.length > 2 && Number.isFinite(prev[2]) ? prev[2] : NaN;
      const n = Math.floor(d / step);
      for (let k = 1; k <= n; k++) {
        const f = (k * step) / d;
        if (f >= 1 - 1e-9) break;
        push(
          prev[0] + (c[0] - prev[0]) * f,
          prev[1] + (c[1] - prev[1]) * f,
          pz + (z - pz) * f,
          s + k * step,
        );
      }
    }
    s += d;
    push(c[0], c[1], z, s);
    prev = c;
    ride = rides.has(i);
  }
  fillHeights(tr.z);
  tr.t = walkTimes(tr);
  return tr;
}

/** missing heights: from the neighbours (NaN stays where nothing is known) */
function fillHeights(z: number[]): void {
  let last = NaN;
  for (let i = 0; i < z.length; i++)
    if (Number.isFinite(z[i])) last = z[i];
    else z[i] = last;
  last = NaN;
  for (let i = z.length - 1; i >= 0; i--)
    if (Number.isFinite(z[i])) last = z[i];
    else z[i] = last;
}

/**
 * Walking time from the start at every point, s: Swiss hiking-time formula over ≈ 50 m pieces
 * (as hikingtime.ts), spread evenly over the points of each piece; 0 across rides. Without
 * heights the flat pace.
 */
export function walkTimes(tr: Pick<SimTrack, "s" | "z" | "gap">, piece = 50): number[] {
  const n = tr.s.length;
  const t = new Array<number>(n).fill(0);
  let i0 = 0;
  let total = 0;
  for (let i = 1; i < n; i++) {
    if (tr.gap[i - 1]) {
      // ride: close the piece before it, no time for the ride itself
      total = spread(tr, t, i0, i - 1, total);
      t[i] = total;
      i0 = i;
      continue;
    }
    if (tr.s[i] - tr.s[i0] >= piece || i === n - 1) {
      total = spread(tr, t, i0, i, total);
      i0 = i;
    }
  }
  return t;
}

function spread(
  tr: Pick<SimTrack, "s" | "z">,
  t: number[],
  i0: number,
  i1: number,
  total: number,
): number {
  const dd = tr.s[i1] - tr.s[i0];
  if (dd <= 0) return total;
  const dz = tr.z[i1] - tr.z[i0];
  const grade = Number.isFinite(dz) ? dz / dd : 0;
  const sec = (dd / 1000) * minutesPerKm(grade * 10) * 60;
  for (let k = i0 + 1; k <= i1; k++) t[k] = total + (sec * (tr.s[k] - tr.s[i0])) / dd;
  return total + sec;
}

/** the same track walked the other way (top → bottom), with its own walking times */
export function reverseTrack(tr: SimTrack): SimTrack {
  const n = tr.s.length;
  const L = tr.s[n - 1] ?? 0;
  const r: SimTrack = {
    lon: [...tr.lon].reverse(),
    lat: [...tr.lat].reverse(),
    z: [...tr.z].reverse(),
    s: tr.s.map((s) => L - s).reverse(),
    t: [],
    // a ride between i and i+1 lies between n−2−i and n−1−i reversed
    gap: tr.gap.map((_, i) => (i < n - 1 ? tr.gap[n - 2 - i] : false)),
  };
  r.t = walkTimes(r);
  return r;
}

export const trackLength = (tr: SimTrack): number => tr.s[tr.s.length - 1] ?? 0;
export const trackTime = (tr: SimTrack): number => tr.t[tr.t.length - 1] ?? 0;

/** index i with a[i] ≤ v < a[i+1] (clamped) in an ascending array */
function seek(a: number[], v: number): number {
  let lo = 0;
  let hi = a.length - 1;
  if (v <= a[0]) return 0;
  if (v >= a[hi]) return Math.max(0, hi - 1);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (a[mid] <= v) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface TrackPoint {
  lon: number;
  lat: number;
  z: number;
  /** index before the point */
  i: number;
}

/** point at distance `s` along the track */
export function pointAt(tr: SimTrack, s: number): TrackPoint {
  const n = tr.s.length;
  if (n === 1) return { lon: tr.lon[0], lat: tr.lat[0], z: tr.z[0], i: 0 };
  const i = seek(tr.s, s);
  const d = tr.s[i + 1] - tr.s[i];
  const f = d > 0 ? Math.max(0, Math.min(1, (s - tr.s[i]) / d)) : 0;
  // across a ride: stay at its start until it is passed
  const g = tr.gap[i] ? (f < 1 ? 0 : 1) : f;
  return {
    lon: tr.lon[i] + (tr.lon[i + 1] - tr.lon[i]) * g,
    lat: tr.lat[i] + (tr.lat[i + 1] - tr.lat[i]) * g,
    z: tr.z[i] + (tr.z[i + 1] - tr.z[i]) * g,
    i,
  };
}

/** distance along the track after `sec` seconds of walking time */
export function sAtTime(tr: SimTrack, sec: number): number {
  const n = tr.t.length;
  if (n < 2) return 0;
  if (sec >= tr.t[n - 1]) return tr.s[n - 1];
  const i = seek(tr.t, sec);
  const dt = tr.t[i + 1] - tr.t[i];
  // a ride takes no time: its end
  if (dt <= 0) return tr.s[i + 1];
  return tr.s[i] + ((tr.s[i + 1] - tr.s[i]) * (sec - tr.t[i])) / dt;
}

/** walking time at distance `s` */
export function timeAtS(tr: SimTrack, s: number): number {
  const n = tr.s.length;
  if (n < 2) return 0;
  const i = seek(tr.s, s);
  const d = tr.s[i + 1] - tr.s[i];
  const f = d > 0 ? Math.max(0, Math.min(1, (s - tr.s[i]) / d)) : 0;
  return tr.t[i] + (tr.t[i + 1] - tr.t[i]) * f;
}

/** how far ahead the view looks along the track, m: further when faster (calmer at high tempo) */
export function lookAheadM(speed: number): number {
  return Math.max(35, Math.min(400, 35 * Math.sqrt(Math.max(1, speed))));
}

/**
 * View direction at `s`: towards the mean of `n` points spread over the next `ahead` metres (a
 * corner turns the view gradually over `ahead` metres, never at once). A ride ends the look ahead.
 * At the very end the last direction of the track.
 */
export function headingAt(tr: SimTrack, s: number, ahead: number, n = 8): number {
  const L = trackLength(tr);
  const p = pointAt(tr, s);
  let x = 0;
  let y = 0;
  let w = 0;
  const cosLat = Math.cos(p.lat * RAD);
  // a ride ahead: look only up to its start
  let end = Math.min(L, s + ahead);
  for (let i = p.i; i < tr.s.length - 1 && tr.s[i] < end; i++)
    if (tr.gap[i]) {
      end = Math.min(end, tr.s[i]);
      break;
    }
  for (let k = 1; k <= n; k++) {
    const q = pointAt(tr, s + ((end - s) * k) / n);
    const dx = (q.lon - p.lon) * cosLat;
    const dy = q.lat - p.lat;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    // nearer points count a little more: the view follows the next few metres first
    const wk = 1 / Math.sqrt(k);
    x += (dx / len) * wk;
    y += (dy / len) * wk;
    w += wk;
  }
  if (w === 0 || Math.hypot(x, y) < 1e-6) {
    // at the end (or right before a ride): the direction of the last ≥ 10 m walked
    const n1 = tr.s.length - 1;
    const base = tr.gap[p.i] ? p.i : Math.min(p.i + 1, n1);
    let j = base - 1;
    while (j > 0 && !tr.gap[j - 1] && distM(tr.lon[j], tr.lat[j], tr.lon[base], tr.lat[base]) < 10)
      j--;
    if (j < 0) return 0;
    return bearingTo(tr.lon[j], tr.lat[j], tr.lon[base], tr.lat[base]);
  }
  return Math.atan2(x, y) / RAD;
}

/** slope of the track at `s` (rise per metre, + uphill in walking direction), over ± `w` m */
export function gradeAt(tr: SimTrack, s: number, w = 25): number {
  const L = trackLength(tr);
  const a = Math.max(0, s - w);
  const b = Math.min(L, s + w);
  if (b - a < 1) return 0;
  const za = pointAt(tr, a).z;
  const zb = pointAt(tr, b).z;
  if (!Number.isFinite(za) || !Number.isFinite(zb)) return 0;
  return (zb - za) / (b - a);
}

/**
 * Smooth an angle towards `target` with time constant `tau` (s), the shorter way round; at most
 * `maxRate` degrees per second (no whip at hairpins even at high tempo).
 */
export function smoothAngle(
  cur: number,
  target: number,
  dt: number,
  tau: number,
  maxRate = 120,
): number {
  const d = angleDiff(cur, target);
  const k = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
  let step = d * k;
  const lim = maxRate * dt;
  if (Math.abs(step) > lim) step = Math.sign(step) * lim;
  return wrap180(cur + step);
}

/** Smooth a value towards `target` with time constant `tau` (s). */
export function smoothValue(cur: number, target: number, dt: number, tau: number): number {
  if (!Number.isFinite(cur)) return target;
  const k = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
  return cur + (target - cur) * k;
}

/** view tilt for a slope: a little up when the way rises, a little down when it falls */
export function pitchForGrade(grade: number): number {
  const deg = Math.atan(grade) / RAD;
  return Math.max(SIM_PITCH_MIN, Math.min(SIM_PITCH_MAX - 1, SIM_PITCH + deg * 0.5));
}

/** where each waypoint lies along the track (nearest point), m; only those ≤ `maxM` from it */
export function placeWaypoints(
  tr: SimTrack,
  wps: SimWaypoint[],
  maxM = 150,
): (SimWaypoint & { s: number })[] {
  const out: (SimWaypoint & { s: number })[] = [];
  for (const w of wps) {
    let best = Infinity;
    let bs = 0;
    for (let i = 0; i < tr.s.length; i++) {
      const d = distM(w.lon, w.lat, tr.lon[i], tr.lat[i]);
      if (d < best) {
        best = d;
        bs = tr.s[i];
      }
    }
    if (best <= maxM) out.push({ ...w, s: bs });
  }
  return out.sort((a, b) => a.s - b.s);
}

/** the next waypoint ahead of `s` (more than `pastM` ahead), or null */
export function nextWaypoint<T extends { s: number }>(wps: T[], s: number, pastM = 15): T | null {
  for (const w of wps) if (w.s > s + pastM) return w;
  return null;
}

/* ------------------------------------------------------------------ walking freely */

/** what a key does while walking freely (KeyboardEvent.code: the same keys on QWERTZ and QWERTY) */
export type WalkKey = "fwd" | "back" | "left" | "right" | "turnL" | "turnR";

export function walkKeyOf(code: string): WalkKey | null {
  switch (code) {
    case "KeyW":
    case "ArrowUp":
      return "fwd";
    case "KeyS":
    case "ArrowDown":
      return "back";
    case "KeyA":
      return "left";
    case "KeyD":
      return "right";
    case "ArrowLeft":
    case "KeyQ":
      return "turnL";
    case "ArrowRight":
    case "KeyE":
      return "turnR";
    default:
      return null;
  }
}

/** shift: this many times faster (jogging down a meadow) */
export const WALK_FAST = 3;
/** steeper than this (rise per metre, ≈ 50°) nobody walks: stop */
export const WALK_MAX_GRADE = 1.2;
/** turning with the keys, degrees per second */
export const WALK_TURN_DEG_S = 70;

/** flat walking pace of the hiking-time formula, m/s (≈ 4.2 km/h) */
export const WALK_FLAT_MS = 1000 / (minutesPerKm(0) * 60);

/**
 * Walking speed on a slope (rise per metre in walking direction), m/s: as the hiking-time formula
 * (uphill and steep downhill slower), 0 when too steep.
 */
export function walkSpeed(grade: number, fast = false): number {
  if (!Number.isFinite(grade)) grade = 0;
  if (Math.abs(grade) > WALK_MAX_GRADE) return 0;
  const minKm = minutesPerKm(grade * 10);
  // horizontal speed: the formula counts the horizontal distance
  const v = 1000 / (Math.max(1, minKm) * 60);
  return v * (fast ? WALK_FAST : 1);
}

export interface WalkState {
  lon: number;
  lat: number;
  /** view direction */
  bearing: number;
}

/**
 * One step of free walking: held keys, `dt` seconds, `heightAt` (ground height, m, or null) for
 * the slope in the direction of the step. Returns the new state and whether the slope stopped it.
 */
export function walkStep(
  st: WalkState,
  keys: ReadonlySet<WalkKey>,
  dt: number,
  fast: boolean,
  heightAt: (lon: number, lat: number) => number | null,
): { state: WalkState; steep: boolean; speed: number } {
  let bearing = st.bearing;
  if (keys.has("turnL")) bearing -= WALK_TURN_DEG_S * dt;
  if (keys.has("turnR")) bearing += WALK_TURN_DEG_S * dt;
  bearing = wrap180(bearing);
  let fx = 0;
  let fy = 0;
  if (keys.has("fwd")) fy += 1;
  if (keys.has("back")) fy -= 1;
  if (keys.has("right")) fx += 1;
  if (keys.has("left")) fx -= 1;
  if (!fx && !fy) return { state: { ...st, bearing }, steep: false, speed: 0 };
  // direction of the step: forward/back along the view, sideways across
  const dir = wrap180(bearing + Math.atan2(fx, fy) / RAD);
  const probe = 3;
  const h0 = heightAt(st.lon, st.lat);
  const [plon, plat] = offsetM(st.lon, st.lat, dir, probe);
  const h1 = heightAt(plon, plat);
  const grade = h0 != null && h1 != null ? (h1 - h0) / probe : 0;
  // backwards and sideways a little slower
  const k = fy < 0 ? 0.6 : fy === 0 ? 0.8 : 1;
  const v = walkSpeed(grade, fast) * k;
  if (v <= 0) return { state: { ...st, bearing }, steep: true, speed: 0 };
  const [lon, lat] = offsetM(st.lon, st.lat, dir, v * dt);
  return { state: { lon, lat, bearing }, steep: false, speed: v };
}

/* ------------------------------------------------------------------ formatting */

/** „1 h 05 min“, „12 min“ */
export function fmtWalkTime(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** „2,4 km“ / „350 m“ */
export function fmtDist(m: number): string {
  if (m < 950) return `${Math.max(0, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

/** „+12 %“, „−3 %“ */
export function fmtGrade(g: number): string {
  const p = Math.round(g * 100);
  if (p === 0) return "0 %";
  return `${p > 0 ? "+" : "−"}${Math.abs(p)} %`;
}

/* ------------------------------------------------------------------ loading ahead */

/** camera of a planned view, as src/logic/sphere.ts plans them (world units 0…1) */
export interface AheadCam {
  cx: number;
  cy: number;
  zoom: number;
  pitch: number;
  bearing: number;
  /** vertical field of view, degrees */
  fov: number;
}

/** seconds ahead (real time) the views along the track are loaded for: near first */
export const AHEAD_SECONDS = [1, 2.5, 5, 9, 15];
/** but at least this far ahead along the track, m (slow tempo: the next corner) */
export const AHEAD_MIN_M = [40, 100, 200, 350, 600];

export function worldXY(lon: number, lat: number): [number, number] {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
}

/**
 * Map camera (centre, zoom) for an eye at (lon, lat) looking along bearing/pitch, with the centre
 * `centerM` metres ahead along the view (as map/lookaround.ts places it), for a canvas `height` px
 * high and vertical field of view `fov`.
 */
export function eyeCamera(
  lon: number,
  lat: number,
  bearing: number,
  pitch: number,
  fov: number,
  height: number,
  centerM: number,
): AheadCam {
  const ground = centerM * Math.sin(pitch * RAD);
  const [clon, clat] = offsetM(lon, lat, bearing, ground);
  const [cx, cy] = worldXY(clon, clat);
  const focal = (0.5 * height) / Math.tan((fov / 2) * RAD);
  const mpm = 40_075_016.686 * Math.cos(clat * RAD);
  const zoom = Math.log2((focal * mpm) / (512 * centerM));
  return { cx, cy, zoom, pitch, bearing, fov };
}

/**
 * The views to load ahead while walking the track: where the camera will be in
 * {@link AHEAD_SECONDS} at `speed` (at least {@link AHEAD_MIN_M}), each looking along the track.
 */
export function aheadViews(
  tr: SimTrack,
  s: number,
  speed: number,
  opts: { fov: number; height: number; centerM: number; dir?: number },
): AheadCam[] {
  const L = trackLength(tr);
  const t0 = timeAtS(tr, s);
  const out: AheadCam[] = [];
  let lastS = s;
  AHEAD_SECONDS.forEach((sec, k) => {
    const byTime = sAtTime(tr, t0 + sec * speed);
    const sk = Math.min(L, Math.max(byTime, s + AHEAD_MIN_M[k]));
    if (sk <= lastS + 1 && out.length) return;
    lastS = sk;
    const p = pointAt(tr, sk);
    const b = headingAt(tr, sk, lookAheadM(speed));
    const pitch = pitchForGrade(gradeAt(tr, sk));
    out.push(eyeCamera(p.lon, p.lat, b, pitch, opts.fov, opts.height, opts.centerM));
  });
  return out;
}
