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
  return Math.max(30, Math.min(LOOK_DROP_MAX_M, distM * Math.cos((pitchDeg * Math.PI) / 180)));
}

/**
 * Deepest the centre plane lies below the eye, m (DECISIONS Nr. 110). MapLibre picks the relief
 * detail by the distance to that plane: 8 km ahead while looking down at 40° put it 6 km below the
 * eye, and the ground at your feet came in coarse tiles (level 13 instead of 15). Capped at the
 * depth of the horizon view (80°): the centre comes nearer while looking down, the horizon is out
 * of view then anyway.
 */
export const LOOK_DROP_MAX_M = 1400;

/* ------------------------------------------------------------------ at eye height (Nr. 110) */

/**
 * Nearest near clipping plane at eye height, m. MapLibre puts it at canvas height / 50 in pixels
 * at the view centre: with the centre 8 km ahead that is ≈ 150 m – all ground nearer than that, the
 * cross beside you and the slope at your feet were cut away. It is set for the nearest ground in
 * view ({@link nearFor}), at the least 0.5 m: the ground at your feet stays even looking steeply
 * down (bottom edge of the view at 1.7 m eye height ≥ 1.6 m deep).
 */
export const LOOK_NEAR_M = 0.5;

/** {@link LOOK_NEAR_M} in MapLibre's depth units (pixels at the view centre). */
export function nearPlaneZ(nearM: number, zoom: number, lat: number): number {
  const mPerWorld = 40_075_016.686 * Math.cos((lat * Math.PI) / 180);
  return (nearM * 512 * 2 ** zoom) / mPerWorld;
}

/**
 * The drawn relief (Mapzen, ≈ 30 m source) often has its top some tens of metres from the
 * swisstopo summit point and a few metres higher: beside the cross the slope up to it would fill the
 * view (Niesen: 5 m higher, 37 m away). The eye then stands on the drawn top within this radius, m.
 */
export const TOP_SEARCH_M = 40;

/** standing this far from the summit cross, m */
export const STAND_OFF_M = 4;
/** the cross stands this far right of the first view, degrees (in view, not in the way) */
export const CROSS_SIDE_DEG = 30;
/** a place beside the cross counts as „on top“ if its ground is at most this much lower, m */
export const STAND_LEVEL_M = 1;

/** bearing difference a − b in −180…180 */
function diff(a: number, b: number): number {
  return ((((a - b + 180) % 360) + 360) % 360) - 180;
}

/**
 * Where to stand beside the summit cross: of the places in `dirs` (bearing from the cross, degrees)
 * with their drawn ground (`grounds`, null = unknown) the ones nearly as high as the highest
 * ({@link STAND_LEVEL_M}) – not down the slope or over the cliff; of those the one from which the
 * view with the cross {@link CROSS_SIDE_DEG} to the right turns least from `bearing`.
 * Returns the place's index and that view's bearing; index −1 (stand on the cross point, view
 * `bearing`) when no ground is known.
 */
export function standBeside(
  dirs: readonly number[],
  grounds: readonly (number | null)[],
  bearing: number,
): { k: number; view: number } {
  let top = -Infinity;
  for (const g of grounds) if (g != null && g > top) top = g;
  if (!Number.isFinite(top)) return { k: -1, view: bearing };
  let best = { k: -1, view: bearing, turn: Infinity };
  dirs.forEach((d, k) => {
    const g = grounds[k];
    if (g == null || g < top - STAND_LEVEL_M) return;
    // from the place, the cross lies at d + 180; the view turns CROSS_SIDE_DEG left of it
    let view = d + 180 - CROSS_SIDE_DEG;
    view = (((view % 360) + 540) % 360) - 180;
    const turn = Math.abs(diff(view, bearing));
    if (turn < best.turn) best = { k, view, turn };
  });
  return { k: best.k, view: best.view };
}

/**
 * Stand on the drawn top instead of beside the cross: when the top (within {@link TOP_SEARCH_M})
 * is more than {@link STAND_LEVEL_M} higher than the best place beside the cross.
 */
export function standOnTop(top: number | null, beside: number | null): boolean {
  if (top == null) return false;
  if (beside == null) return true;
  return top - beside > STAND_LEVEL_M;
}

/** the ground is sampled this far around the eye: the camera stays above all of it, m */
export const EYE_CLEAR_M = 1;
/** the eye never comes nearer to the ground under it than this, m (finer relief arriving) */
export const EYE_MIN_M = 0.8;

/**
 * Eye height after the ground changed (finer relief tiles arrived), m: towards `want`
 * smoothly (`tau` s), but never less than {@link EYE_MIN_M} above `ground` – the camera does not
 * dip into a slope that grew, not even for one frame.
 */
export function followEye(cur: number, want: number, ground: number, dt: number, tau = 0.25) {
  const k = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
  const next = Number.isFinite(cur) ? cur + (want - cur) * k : want;
  return Math.max(next, ground + EYE_MIN_M);
}

/**
 * Screen points (−1…1, x right, y up) whose rays find the nearest ground in view: the bottom edge,
 * the middle column and the side middles (a slope rising in front, a wall beside).
 */
export const NEAR_RAYS: readonly [number, number][] = [
  [-1, -1],
  [-0.5, -1],
  [0, -1],
  [0.5, -1],
  [1, -1],
  [-1, -0.4],
  [1, -0.4],
  [0, -0.4],
  [0, 0.2],
];

/**
 * Direction (east, north, up; unit) of the ray through screen point (sx, sy) for a view
 * (MapLibre pitch: 0 = straight down, 90 = horizon) and the cosine to the view axis.
 */
export function rayDir(
  v: LookView,
  aspect: number,
  sx: number,
  sy: number,
): { e: number; n: number; u: number; axis: number } {
  const t = Math.tan((v.fov * Math.PI) / 360);
  // camera frame: forward f, right r, up q
  const p = (v.pitch * Math.PI) / 180;
  const b = (v.bearing * Math.PI) / 180;
  const f = [Math.sin(p) * Math.sin(b), Math.sin(p) * Math.cos(b), -Math.cos(p)];
  const r = [Math.cos(b), -Math.sin(b), 0];
  const q = [Math.cos(p) * Math.sin(b), Math.cos(p) * Math.cos(b), Math.sin(p)];
  const x = sx * t * aspect;
  const y = sy * t;
  const d = [0, 1, 2].map((i) => f[i] + x * r[i] + y * q[i]);
  const len = Math.hypot(d[0], d[1], d[2]);
  return { e: d[0] / len, n: d[1] / len, u: d[2] / len, axis: 1 / len };
}

/**
 * Near plane for the nearest thing in view (`nearestM`, along the view axis): a little in front
 * of it, so nothing visible is cut, but no nearer than needed – MapLibre hides names behind
 * mountains by comparing depths with a fixed margin, which grows with a near plane close to the
 * eye (DECISIONS Nr. 110). Never nearer than {@link LOOK_NEAR_M}, never further than MapLibre's own.
 */
export function nearFor(nearestM: number, ownM: number): number {
  const want = Number.isFinite(nearestM) ? 0.6 * nearestM : ownM;
  return Math.max(LOOK_NEAR_M, Math.min(ownM, want));
}

/** a summit name hides behind the relief when the ground rises this far above the line of sight, m */
export const SIGHT_CLEAR_M = 3;

/**
 * Is the line of sight from the eye to a point blocked by the ground? `ground(f)` gives the drawn
 * ground height at the fraction f (0 = eye, 1 = point) of the way, null where unknown. The first
 * and last {@link SIGHT_CLEAR_M}-ish part of the way is not checked (the ground at your feet,
 * the summit's own slope).
 */
export function sightBlocked(
  eyeAlt: number,
  pointAlt: number,
  lengthM: number,
  ground: (f: number) => number | null,
  stepM = 60,
): boolean {
  if (!(lengthM > 0)) return false;
  const n = Math.min(400, Math.max(8, Math.ceil(lengthM / stepM)));
  const skip = Math.min(0.2, 30 / lengthM);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    if (f < skip || f > 1 - skip) continue;
    const g = ground(f);
    if (g != null && g > eyeAlt + (pointAlt - eyeAlt) * f + SIGHT_CLEAR_M) return true;
  }
  return false;
}
