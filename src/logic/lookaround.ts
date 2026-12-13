/** Settings of „Hinspringen und umschauen“ (src/map/lookaround.ts). */

/** camera height above the drawn ground at the summit, m (eye height plus a margin against clipping) */
export const LOOK_EYE_M = 60;
/** looking slightly down to the horizon */
export const LOOK_PITCH = 80;
/** one full turn, ms (≈ 10° per second) */
export const LOOK_TURN_MS = 36_000;

/** Bearings of a stepwise turn (reduced motion): start, start + 360/n, …, back at start + 360. */
export function lookAroundBearings(start: number, n: number): number[] {
  const out: number[] = [];
  for (let k = 0; k <= n; k++) out.push(start + (360 * k) / n);
  return out;
}

/** ground is sampled this far around the summit point, m */
export const LOOK_RING_M = 120;

/** n points on a circle of radius `m` metres around (lon, lat). */
export function ringPoints(lon: number, lat: number, m: number, n: number): [number, number][] {
  const dLat = m / 111_195;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    out.push([lon + dLon * Math.sin(a), lat + dLat * Math.cos(a)]);
  }
  return out;
}
