/** Settings of „Hinstellen und umschauen“ (src/map/lookaround.ts). */

/** eye height above the drawn ground at the summit, m (Wunsch Jan, 2026-12-13: „hinstellen“) */
export const LOOK_EYE_M = 1.7;
/** first view: slightly down to the horizon */
export const LOOK_PITCH = 80;
/** free look: steepest down and highest up (MapLibre allows at most 85°) */
export const LOOK_PITCH_MIN = 40;
export const LOOK_PITCH_MAX = 85;
/** field of view (wheel), degrees: tele … wide */
export const LOOK_FOV_MIN = 15;
export const LOOK_FOV_MAX = 75;
/** field of view at the start, degrees (a little wider than the map's 36.87°) */
export const LOOK_FOV = 50;
/** highest map zoom while standing (MapLibre clamps at 18.5 and would move the camera) */
export const LOOK_MAX_ZOOM = 18;
/** one full turn of the old automatic look-around, ms (≈ 10° per second) */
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

export interface LookView {
  bearing: number;
  pitch: number;
  fov: number;
}

/**
 * Drag by (dx, dy) CSS px on a canvas `h` px high: the landscape follows the pointer (drag left →
 * turn right, drag down → look up), one screen height = one field of view.
 */
export function dragLook(v: LookView, dx: number, dy: number, h: number): LookView {
  const k = v.fov / Math.max(1, h);
  const pitch = Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, v.pitch + dy * k));
  let bearing = (v.bearing - dx * k) % 360;
  if (bearing > 180) bearing -= 360;
  if (bearing <= -180) bearing += 360;
  return { ...v, bearing, pitch };
}

/** Wheel: zoom in = narrower field of view (tele), out = wider. `deltaY` as in WheelEvent (px). */
export function wheelFov(fov: number, deltaY: number): number {
  const f = fov * Math.exp(Math.max(-200, Math.min(200, deltaY)) * 0.002);
  return Math.max(LOOK_FOV_MIN, Math.min(LOOK_FOV_MAX, f));
}

/**
 * MapLibre places the view centre on a plane at the centre elevation: from 1.7 m above the summit
 * that centre would be a few metres away (zoom far over the limit). The centre plane is put this
 * far below the eye so it lies ≈ `distM` ahead along the view. Far: MapLibre hides labels more
 * than 5 × the centre distance away (perspective cut-off 0.6), so 8 km keeps names up to ≈ 40 km;
 * the terrain near the eye still gets its finest tiles (tile detail follows the distance).
 */
export const LOOK_CENTER_M = 8000;

export function centerDrop(pitchDeg: number, distM = LOOK_CENTER_M): number {
  return Math.max(30, distM * Math.cos((pitchDeg * Math.PI) / 180));
}
