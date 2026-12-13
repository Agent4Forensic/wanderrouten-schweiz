/**
 * Summit crosses on the map (src/map/peakcross.ts): pure parts – cross mesh, which summits get a
 * cross, their size on screen, the camera position and picking. No MapLibre, no WebGL.
 */

export const EARTH_CIRC = 40_075_016.686;

/** summit classes of the base map's `mountain_peak` layer (as map/overlays.ts, without passes) */
export const SUMMIT_CLASSES = ["main_peak", "alpine_peak", "peak", "main_hill", "hill", "volcano"];

/** crosses are drawn from this map zoom on */
export const CROSS_MIN_ZOOM = 12.5;
/** real height of a summit cross, m (the smallest it is ever drawn) */
export const CROSS_REAL_M = 4;
/** height on screen near the camera, CSS px */
export const CROSS_PX = 22;
/** crosses further from the camera than this are not drawn, m (see {@link crossReachM}) */
export const CROSS_REACH_M = 9000;
/** most crosses drawn at once (nearest first) */
export const CROSS_MAX = 400;
/** grow-in time of a cross that appears, ms */
export const CROSS_GROW_MS = 450;

export interface Summit {
  /** stable key: name and rounded position */
  key: string;
  name: string;
  lon: number;
  lat: number;
  /** height from the base map (swisstopo), m; null if unknown */
  ele: number | null;
}

/** Feature of the vector tiles as returned by `querySourceFeatures` (only what is used here). */
export interface PeakFeature {
  geometry: { type: string; coordinates?: unknown };
  properties: Record<string, unknown> | null;
}

/** Name and height of a peak feature; null for unnamed points and non-summits (passes). */
export function summitOf(f: PeakFeature): Summit | null {
  if (f.geometry.type !== "Point") return null;
  const c = f.geometry.coordinates as [number, number] | undefined;
  if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return null;
  const p = f.properties ?? {};
  const cls = p.class as string | undefined;
  if (cls != null && !SUMMIT_CLASSES.includes(cls)) return null;
  const raw = (p["name:latin"] as string | undefined) ?? (p.name as string | undefined);
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return null;
  const e = Number(p.ele);
  const [lon, lat] = c;
  return {
    key: `${name}@${lon.toFixed(4)},${lat.toFixed(4)}`,
    name,
    lon,
    lat,
    ele: Number.isFinite(e) && e > 0 ? Math.round(e) : null,
  };
}

/** Summits of many tile features, each once (a point lies in several tiles and zoom levels). */
export function uniqueSummits(fs: Iterable<PeakFeature>): Summit[] {
  const out = new Map<string, Summit>();
  for (const f of fs) {
    const s = summitOf(f);
    if (s && !out.has(s.key)) out.set(s.key, s);
  }
  return [...out.values()];
}

/** Web-Mercator x/y (0..1 from the north-west corner). */
export function mercOf(lon: number, lat: number): [number, number] {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
}

/** metres per mercator unit at a latitude */
export const mPerMerc = (lat: number): number => EARTH_CIRC * Math.cos((lat * Math.PI) / 180);

export interface CameraPos {
  /** mercator x/y */
  x: number;
  y: number;
  /** height above sea level as drawn, m */
  alt: number;
}

/**
 * Camera position of a MapLibre view: `distM` (focal length / pixels per metre) behind the centre,
 * along the view, centre at `elevM`. Same as MapLibre's own camera for pitch < 90°.
 */
export function cameraOf(
  centerLon: number,
  centerLat: number,
  elevM: number,
  distM: number,
  pitchDeg: number,
  bearingDeg: number,
): CameraPos {
  const [mx, my] = mercOf(centerLon, centerLat);
  const p = (pitchDeg * Math.PI) / 180;
  const b = (bearingDeg * Math.PI) / 180;
  const back = (distM * Math.sin(p)) / mPerMerc(centerLat);
  return {
    x: mx - Math.sin(b) * back,
    y: my + Math.cos(b) * back,
    alt: elevM + distM * Math.cos(p),
  };
}

/** crosses on the summits around while standing on a summit reach this far, m */
export const CROSS_REACH_LOOK_M = 15_000;

/**
 * Distance from the camera beyond which no cross is drawn, m: further when the camera is high,
 * and while standing on a summit.
 */
export function crossReachM(cameraAboveGroundM: number, looking = false): number {
  if (looking) return CROSS_REACH_LOOK_M;
  return Math.max(CROSS_REACH_M, 1.6 * cameraAboveGroundM);
}

/**
 * Height of a cross as drawn, m: a fixed size on screen ({@link CROSS_PX}) but never smaller
 * than a real cross; shrinks to 0 over the last 30 % before `reachM`.
 * `pxPerM1` = screen pixels per metre at 1 m distance (focal length in px).
 */
export function crossSizeM(distM: number, pxPerM1: number, reachM: number): number {
  if (distM >= reachM) return 0;
  const screen = (CROSS_PX * distM) / Math.max(1, pxPerM1);
  const base = Math.max(CROSS_REAL_M, screen);
  const t = (reachM - distM) / (0.3 * reachM);
  return t >= 1 ? base : base * t * t * (3 - 2 * t);
}

/**
 * Tilt of the cross away from the viewer (rad): upright in a tilted 3D view, lying towards the
 * top of the screen in a flat map seen from above (else it would show as a dot).
 */
export function crossTilt(pitchDeg: number): number {
  const t = Math.max(0, Math.min(1, (60 - pitchDeg) / 60));
  return (t * Math.PI) / 2;
}

/** Grow-in of a cross that just appeared (0..1, slight overshoot), `t` = ms since it appeared. */
export function growIn(t: number): number {
  if (t <= 0) return 0;
  if (t >= CROSS_GROW_MS) return 1;
  const x = t / CROSS_GROW_MS - 1;
  const c = 1.6;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/**
 * Cross mesh, height 1, standing on (0, 0, 0): post and cross bar as boxes, plus a stone
 * plinth (below z 0.071, half diagonal 0.17 = `FOOT_SHARE` of logic/ground.ts). x = along the bar,
 * y = depth, z = up. Interleaved position (3) + normal (3).
 */
export function crossMesh(): { verts: Float32Array; index: Uint16Array } {
  const boxes: [number, number, number, number, number, number][] = [
    // x0, x1, y0, y1, z0, z1
    [-0.045, 0.045, -0.04, 0.04, 0, 1],
    [-0.27, 0.27, -0.04, 0.04, 0.64, 0.73],
    // stone plinth; its foot (z = 0) is lowered to the lowest ground under it (peakcross.ts)
    [-0.12, 0.12, -0.12, 0.12, 0, 0.07],
  ];
  const v: number[] = [];
  const idx: number[] = [];
  for (const [x0, x1, y0, y1, z0, z1] of boxes) {
    const faces: [number[], number[][]][] = [
      [
        [1, 0, 0],
        [
          [x1, y0, z0],
          [x1, y1, z0],
          [x1, y1, z1],
          [x1, y0, z1],
        ],
      ],
      [
        [-1, 0, 0],
        [
          [x0, y1, z0],
          [x0, y0, z0],
          [x0, y0, z1],
          [x0, y1, z1],
        ],
      ],
      [
        [0, 1, 0],
        [
          [x1, y1, z0],
          [x0, y1, z0],
          [x0, y1, z1],
          [x1, y1, z1],
        ],
      ],
      [
        [0, -1, 0],
        [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y0, z1],
          [x0, y0, z1],
        ],
      ],
      [
        [0, 0, 1],
        [
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z1],
        ],
      ],
    ];
    for (const [n, quad] of faces) {
      const b = v.length / 6;
      for (const p of quad) v.push(p[0], p[1], p[2], n[0], n[1], n[2]);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  return { verts: new Float32Array(v), index: new Uint16Array(idx) };
}

/** Screen segment of a drawn cross (CSS px), for picking. */
export interface CrossOnScreen {
  i: number;
  bx: number;
  by: number;
  tx: number;
  ty: number;
  /** distance from the camera, m (nearer wins on a tie) */
  dist: number;
}

/** Distance (px) of point p to the segment a–b. */
export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * The cross under the mouse: within `tolPx` of its post, the nearest to the camera. Not below
 * the foot (there sits the „Weg zum Gipfel“ mark of map/summitways.ts).
 */
export function pickCross(
  list: readonly CrossOnScreen[],
  x: number,
  y: number,
  tolPx = 9,
): CrossOnScreen | null {
  let best: CrossOnScreen | null = null;
  for (const c of list) {
    if (y > Math.max(c.by, c.ty) + 3) continue;
    if (segDist(x, y, c.bx, c.by, c.tx, c.ty) > tolPx) continue;
    if (!best || c.dist < best.dist) best = c;
  }
  return best;
}

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

/** "Säntis, 2502 m" style title line (de-CH thousands separator). */
export function summitTitle(s: { name: string | null; ele: number | null }): string {
  const name = s.name ?? "Gipfel";
  return s.ele != null ? `${name}, ${nf0.format(s.ele)} m` : name;
}
