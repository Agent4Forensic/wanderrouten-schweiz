/**
 * Camera that shows all given points in a tilted (3D) map. MapLibre's `fitBounds` computes the zoom
 * as if the map were flat (pitch 0) and only then tilts it: in 3D the near half of the box is
 * magnified and runs off the bottom edge ("Wege hierher" with all ascent options). Here the points
 * are projected with the real perspective (pinhole camera of MapLibre: distance to the centre
 * = H / 2 / tan(fov / 2), scale 1 at the centre) and the largest zoom is searched at which all of
 * them lie inside the padded viewport. Pure – tested in tests/ownroute.test.ts.
 */

export interface FitInput {
  /** [lon, lat] */
  points: [number, number][];
  width: number;
  height: number;
  padding: { top: number; bottom: number; left: number; right: number };
  /** degrees */
  pitch: number;
  /** degrees */
  bearing: number;
  /** vertical field of view in degrees (map.getVerticalFieldOfView()) */
  fov: number;
  minZoom?: number;
  maxZoom: number;
}

export interface FitCamera {
  center: [number, number];
  zoom: number;
}

const TILE = 512;
const RAD = Math.PI / 180;

/** Web Mercator at zoom 0 (world = 512 px) */
function merc([lon, lat]: [number, number]): [number, number] {
  const s = Math.sin(lat * RAD);
  return [((lon + 180) / 360) * TILE, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE];
}

function unmerc([x, y]: [number, number]): [number, number] {
  const lon = (x / TILE) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / TILE;
  return [lon, Math.atan(Math.sinh(n)) / RAD];
}

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** false: a point lies at or behind the horizon */
  ok: boolean;
}

/** Screen box of the points (relative to the screen centre) for a camera at `c` (zoom-0 px). */
function screenBox(
  pts: [number, number][],
  c: [number, number],
  scale: number,
  sinB: number,
  cosB: number,
  sinP: number,
  cosP: number,
  dist: number,
): Box {
  const box: Box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, ok: true };
  for (const [px, py] of pts) {
    const dx = (px - c[0]) * scale;
    const dy = (py - c[1]) * scale;
    // into the screen frame (map rotated by the bearing): x to the right, `ahead` = up the screen
    const x = dx * cosB + dy * sinB;
    const ahead = dx * sinB - dy * cosB;
    const depth = dist + ahead * sinP;
    if (depth < dist * 0.05) {
      box.ok = false;
      continue;
    }
    const sx = (dist * x) / depth;
    const sy = (-dist * ahead * cosP) / depth;
    if (sx < box.minX) box.minX = sx;
    if (sx > box.maxX) box.maxX = sx;
    if (sy < box.minY) box.minY = sy;
    if (sy > box.maxY) box.maxY = sy;
  }
  return box;
}

/** Largest zoom (≤ maxZoom) at which all points fit; centre chosen so the margins are even. */
export function fitCamera(inp: FitInput): FitCamera | null {
  if (!inp.points.length || inp.width <= 0 || inp.height <= 0) return null;
  const pts = inp.points.map(merc);
  const { top, bottom, left, right } = inp.padding;
  const availW = Math.max(1, inp.width - left - right);
  const availH = Math.max(1, inp.height - top - bottom);
  // where the middle of the padded area lies, relative to the screen centre
  const midX = (left - right) / 2;
  const midY = (top - bottom) / 2;
  const p = Math.min(Math.max(inp.pitch, 0), 85) * RAD;
  const b = inp.bearing * RAD;
  const [sinP, cosP, sinB, cosB] = [Math.sin(p), Math.cos(p), Math.sin(b), Math.cos(b)];
  const dist = inp.height / 2 / Math.tan((inp.fov * RAD) / 2);

  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }

  /** centre for zoom z with even margins (a few corrections in the screen frame), and whether it fits */
  const place = (z: number): { c: [number, number]; fits: boolean } => {
    const scale = 2 ** z;
    let c: [number, number] = [(x0 + x1) / 2, (y0 + y1) / 2];
    let box = screenBox(pts, c, scale, sinB, cosB, sinP, cosP, dist);
    for (let i = 0; i < 8 && box.ok; i++) {
      const ex = midX - (box.minX + box.maxX) / 2; // screen offset still needed
      const ey = midY - (box.minY + box.maxY) / 2;
      if (Math.abs(ex) < 0.5 && Math.abs(ey) < 0.5) break;
      // move the camera the other way: screen → ground at the centre (x: 1, y: cos p)
      const gx = -ex;
      const gAhead = ey / Math.max(cosP, 0.05);
      const dx = (gx * cosB + gAhead * sinB) / scale;
      const dy = (gx * sinB - gAhead * cosB) / scale;
      c = [c[0] + dx, c[1] + dy];
      box = screenBox(pts, c, scale, sinB, cosB, sinP, cosP, dist);
    }
    const fits =
      box.ok && box.maxX - box.minX <= availW + 0.5 && box.maxY - box.minY <= availH + 0.5;
    return { c, fits };
  };

  let lo = inp.minZoom ?? 0;
  let hi = inp.maxZoom;
  let best = place(lo);
  const top_ = place(hi);
  if (top_.fits) return { center: unmerc(top_.c), zoom: hi };
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const r = place(mid);
    if (r.fits) {
      lo = mid;
      best = r;
    } else hi = mid;
  }
  return { center: unmerc(best.c), zoom: lo };
}
