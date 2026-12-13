/**
 * Loading ahead around the view (DECISIONS Nr. 91): which map tiles to have on this device before
 * they are needed, so zooming in shows the finer tiles at once instead of loading them visibly.
 * Pure (no map, no network): the map side is in src/map/tilecache.ts.
 *
 * - the next finer levels down to the finest level of each source, where you are about to zoom:
 *   around the mouse pointer (wheel zoom keeps the point under the pointer) and around the centre
 *   (keys, buttons), each the size of the view at that level plus a margin;
 * - the neighbourhood of the current level (panning);
 * - one and two levels out, but only above zoom 12: below, the whole country is stored (Nr. 83).
 * - tilted 3D view (Nr. 94): MapLibre shows finer tiles in the foreground (near the camera) and
 *   coarser ones towards the horizon. For every half level in, the tiles of that tilted view are
 *   worked out like MapLibre does (camera footprint on the ground, zoom per tile by its distance to
 *   the camera, see {@link tiltedTiles}), with a margin for the relief rising towards the camera.
 */

export type Bbox = [number, number, number, number];

export interface AheadLayer {
  /** tile URL with {z}/{x}/{y} */
  template: string;
  /**
   * Tile size MapLibre chooses the level with: 512 = the map zoom, each halving one level finer
   * (relief images 256 or 128; the detail vector sources 128, DECISIONS Nr. 96)
   */
  tileSize: number;
  /** vector tiles: level = whole zoom (floor); images: rounded. Default: vector when 512 */
  vector?: boolean;
  /** finest level the server has; closer, the map stretches this level */
  maxzoom: number;
}

const isVector = (l: { tileSize: number; vector?: boolean }) => l.vector ?? l.tileSize === 512;

export interface AheadView {
  /** map centre and the point the zoom will keep in place (mouse pointer), [lon, lat] */
  center: [number, number];
  focus: [number, number];
  zoom: number;
  /** size of the map in CSS pixels */
  width: number;
  height: number;
  /** tilted 3D view: more of the surroundings is in sight */
  pitch: number;
  /** map rotation in degrees (0 = north up); only matters for a tilted view */
  bearing?: number;
  /** 3D relief on: MapLibre then always varies the level with the distance (and the relief
   * rises into view); without, only when tilted steeply (as `allowVariableZoom`) */
  terrain?: boolean;
}

/** at most this many tiles per stop of the map (all layers); stored ones are skipped anyway */
export const MAX_AHEAD = 800;
/** a tilted view needs more (foreground one or two levels finer, see {@link tiltedTiles}) */
export const MAX_AHEAD_TILTED = 1600;
/** from this tilt on the foreground gets finer tiles than the centre (MapLibre: variable zoom) */
export const TILT_MIN = 20;
/** margin around the tilted view (share of the screen on each side) */
const TILT_GROW = 1.2;
/** also the next finer level where the wanted zoom is this close to it (rounding, pointer) */
const TILT_SLACK = 0.25;
/** relief around the centre, metres above and below it (Alps: valley to summit) */
const TILT_RELIEF_M = 3000;
const TILT_LOW_M = 1500;
/** a tilted view is worked out down to this map zoom (foreground at the finest level up to there) */
const TILT_TOP = 16;
/** metres per world unit at the equator (Web Mercator) */
const EARTH_M = 40_075_016.686;
/** levels below the current one */
export const AHEAD_LEVELS = 4;
/** the whole country is stored up to this tile level (Nr. 83): zooming out below it needs nothing */
export const STORED_UP_TO = 12;

/**
 * Tile zoom MapLibre uses for a layer at map zoom `zoom`: zoom + log2(512 / tileSize), whole
 * (vector, default for 512) or rounded (images).
 */
export function tileZoom(zoom: number, tileSize: number, vector = tileSize === 512): number {
  const z = zoom + Math.log2(512 / tileSize);
  return vector ? Math.floor(z) : Math.round(z);
}

/** Web-Mercator position in world units 0…1 */
function world(lon: number, lat: number): [number, number] {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
}

interface Box {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

/** tiles of level `z` inside `box` (world units) and `clip`, nearest to the box centre first */
function boxTiles(box: Box, z: number, clip: Box): [number, number][] {
  const n = 2 ** z;
  const x0 = Math.max(box.cx - box.hw, clip.cx - clip.hw);
  const x1 = Math.min(box.cx + box.hw, clip.cx + clip.hw);
  const y0 = Math.max(box.cy - box.hh, clip.cy - clip.hh);
  const y1 = Math.min(box.cy + box.hh, clip.cy + clip.hh);
  if (x0 > x1 || y0 > y1) return [];
  const out: [number, number][] = [];
  for (let x = Math.floor(x0 * n); x <= Math.min(n - 1, Math.floor(x1 * n)); x++)
    for (let y = Math.floor(y0 * n); y <= Math.min(n - 1, Math.floor(y1 * n)); y++)
      out.push([x, y]);
  const d = ([x, y]: [number, number]) =>
    ((x + 0.5) / n - box.cx) ** 2 + ((y + 0.5) / n - box.cy) ** 2;
  return out.sort((a, b) => d(a) - d(b));
}

/* ---------- tilted view: the tiles MapLibre shows (Nr. 94) ---------- */

/** MapLibre's vertical field of view (`fovInRadians` 0.6435 = 36.87°) */
const FOV_DEG = 36.87;
/** steepest view ray MapLibre still draws (its `maxMercatorHorizonAngle`) */
const HORIZON_DEG = 89.25;
const rad = (d: number) => (d * Math.PI) / 180;

/**
 * MapLibre's level-of-detail parameters of a source: levels on screen at most, ratio of tile counts
 * (`setSourceTileLodParams`); default 9.314 and 3
 */
export type Lod = [number, number];
export const DEFAULT_LOD: Lod = [9.314, 3];

/** ∫ cos(x)^p dx from x1 to x2 (numerically, as MapLibre) */
function cosIntegral(p: number, x1: number, x2: number): number {
  const n = 10;
  const dx = (x2 - x1) / n;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += dx * Math.cos(x1 + (i + 0.5) * dx) ** p;
  return sum;
}

/**
 * Zoom MapLibre wants for a tile at a distance from the camera (copy of its default
 * `createCalculateTileZoomFunction(9.314, 3)`, maplibre-gl 6.22): finer in front, coarser behind.
 */
export function tileZoomAt(
  centerZoom: number,
  dist2d: number,
  distZ: number,
  distCenter3d: number,
  fovDeg = FOV_DEG,
  lod: Lod = DEFAULT_LOD,
): number {
  const [maxLevels, ratio] = lod;
  const behaviour =
    2 *
    ((maxLevels - 1) / Math.log2(Math.cos(rad(HORIZON_DEG - fovDeg)) / Math.cos(rad(HORIZON_DEG))) -
      1);
  const centerPitch = Math.acos(Math.min(1, distZ / distCenter3d));
  const count0 = 2 * cosIntegral(behaviour - 1, 0, rad(fovDeg / 2));
  const hi = Math.min(rad(HORIZON_DEG), centerPitch + rad(fovDeg / 2));
  const lo = Math.min(hi, centerPitch - rad(fovDeg / 2));
  const count = cosIntegral(behaviour - 1, lo, hi);
  const tilePitch = Math.atan(dist2d / distZ);
  const dist3d = Math.hypot(dist2d, distZ);
  let z = centerZoom + Math.log2(distCenter3d / dist3d / Math.max(0.5, Math.cos(rad(fovDeg / 2))));
  z += (behaviour * Math.log2(Math.cos(tilePitch))) / 2;
  z -= Math.log2(Math.max(1, count / count0 / ratio)) / 2;
  return z;
}

export interface TiltedCamera {
  /** centre in world units 0…1 (Web Mercator) */
  cx: number;
  cy: number;
  zoom: number;
  pitch: number;
  bearing: number;
  width: number;
  height: number;
  /** vertical field of view, degrees (default: the map's 36.87°; walking simulator: wider) */
  fov?: number;
}

/** camera position (world units, z = height above the ground at the centre) and distance */
function cameraOf(c: TiltedCamera): { x: number; y: number; z: number; dist: number } {
  const worldPx = 512 * 2 ** c.zoom;
  const dist = ((0.5 / Math.tan(rad((c.fov ?? FOV_DEG) / 2))) * c.height) / worldPx;
  const h = Math.sin(rad(c.pitch));
  return {
    x: c.cx - dist * h * Math.sin(rad(c.bearing)),
    y: c.cy + dist * h * Math.cos(rad(c.bearing)),
    z: dist * Math.cos(rad(c.pitch)),
    dist,
  };
}

/** from this tilt on, tiles around and below the camera count as seen (measured at 60°, not at 30°) */
const UNDER_PITCH = 45;

/** a plane as a·x + b·y + c·z + d ≥ 0 inside */
type Plane = [number, number, number, number];

/**
 * The view as planes (world units, z = height above the centre): left, right, top, bottom, near;
 * the screen grown by `grow` on each side.
 */
export function viewPlanes(c: TiltedCamera, grow = 1): Plane[] {
  const cam = cameraOf(c);
  const p = rad(c.pitch);
  const b = rad(c.bearing);
  // forward (to the centre), right and up of the screen (y grows to the south)
  const f = [Math.sin(p) * Math.sin(b), -Math.sin(p) * Math.cos(b), -Math.cos(p)];
  const r = [Math.cos(b), Math.sin(b), 0];
  const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const focal = (0.5 * c.height) / Math.tan(rad((c.fov ?? FOV_DEG) / 2));
  const th = ((c.width / 2) * grow) / focal;
  const tv = ((c.height / 2) * grow) / focal;
  const o = [cam.x, cam.y, cam.z];
  // g(v) = k·(v·f) ± (v·e) with v = X − camera
  const plane = (k: number, e: number[], sign: number): Plane => {
    const n = [0, 1, 2].map((i) => k * f[i] + sign * e[i]);
    return [n[0], n[1], n[2], -(n[0] * o[0] + n[1] * o[1] + n[2] * o[2])];
  };
  return [
    plane(th, r, 1),
    plane(th, r, -1),
    plane(tv, u, 1),
    plane(tv, u, -1),
    // in front of the camera
    [f[0], f[1], f[2], -(f[0] * o[0] + f[1] * o[1] + f[2] * o[2]) - cam.dist * 1e-3],
  ];
}

/**
 * Is the box x0…x1, y0…y1, z0…z1 possibly in view? As MapLibre's culling: outside only if all eight
 * corners lie outside one plane (tall boxes near the camera count as seen, as there).
 */
function boxInView(
  planes: Plane[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z0: number,
  z1: number,
): boolean {
  for (const [a, b, c, d] of planes) {
    // the corner furthest inside: if even that one is outside, the whole box is
    const v = a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + d;
    if (v < 0) return false;
  }
  return true;
}

/**
 * Tiles MapLibre shows for a tilted camera (as its `coveringTiles` with variable zoom): from the
 * whole world down, a tile is kept if its box (ground from `low` below to `raise` above the centre,
 * world units; MapLibre takes the height range of each tile) may be in view, and split while the
 * camera wants a finer level there. `slack` adds the next finer level where the wanted zoom is
 * within `slack` of it. Returns [z, x, y], nearest to the camera first, only levels
 * `minzoom`…`maxzoom`.
 */
export function tiltedTiles(
  c: TiltedCamera,
  layer: { tileSize: number; vector?: boolean; maxzoom: number; lod?: Lod },
  opts: {
    minzoom?: number;
    grow?: number;
    slack?: number;
    raise?: number;
    low?: number;
    /** false: one level for the whole view (MapLibre without relief and not steeply tilted) */
    variable?: boolean;
    /** false: no extra square around the point below the camera (see below) */
    under?: boolean;
  } = {},
): [number, number, number][] {
  const cam = cameraOf(c);
  const planes = viewPlanes(c, opts.grow ?? 1);
  const centerZoom = c.zoom + Math.log2(512 / layer.tileSize);
  const round = !isVector(layer);
  const slack = opts.slack ?? 0;
  const minz = opts.minzoom ?? 0;
  const z0 = -(opts.low ?? 0);
  const z1 = opts.raise ?? 0;
  const near = z1 > 0 && c.pitch >= UNDER_PITCH && opts.under !== false ? cam.z : 0;
  const level = (v: number) =>
    Math.min(layer.maxzoom, Math.max(0, round ? Math.round(v) : Math.floor(v)));
  const out: { t: [number, number, number]; d: number }[] = [];
  const visit = (z: number, x: number, y: number) => {
    const n = 2 ** z;
    const x0 = x / n;
    const y0 = y / n;
    const x1 = (x + 1) / n;
    const y1 = (y + 1) / n;
    // around and below the camera MapLibre keeps more than its view (camera held above the
    // relief, tall boxes): measured up to a few tiles behind it; taken as a square of the camera
    // height around the point below it
    const under =
      near > 0 &&
      x1 >= cam.x - near &&
      x0 <= cam.x + near &&
      y1 >= cam.y - near &&
      y0 <= cam.y + near;
    if (!under && !boxInView(planes, x0, y0, x1, y1, z0, z1)) return;
    const dx = Math.max(0, x0 - cam.x, cam.x - x1);
    const dy = Math.max(0, y0 - cam.y, cam.y - y1);
    const d2 = Math.hypot(dx, dy);
    const want =
      opts.variable === false
        ? centerZoom
        : tileZoomAt(centerZoom, d2, cam.z, cam.dist, c.fov ?? FOV_DEG, layer.lod);
    // far away only coarse levels: nothing of the wanted levels below
    if (level(want + slack) < minz) return;
    if (z >= level(want - slack) && z >= minz) out.push({ t: [z, x, y], d: d2 });
    if (z < level(want + slack))
      for (let i = 0; i < 4; i++) visit(z + 1, x * 2 + (i & 1), y * 2 + (i >> 1));
  };
  visit(0, 0, 0);
  return out.sort((a, b) => a.d - b.d).map((o) => o.t);
}

const url = (t: string, z: number, x: number, y: number) =>
  t.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));

/**
 * URLs to load ahead for `view`, most urgent first: the levels in (next one first), then the
 * neighbourhood of the current level and the levels out. Only inside `area` (Switzerland), at most
 * `max`; levels out only above `stored`.
 */
export function aheadUrls(
  view: AheadView,
  layers: AheadLayer[],
  area: Bbox,
  max?: number,
  stored = STORED_UP_TO,
): string[] {
  const tilted = view.pitch >= TILT_MIN;
  // without terrain the map is flat, and MapLibre varies the level only when steeply tilted
  // (its `allowVariableZoom`: 78.5° − half the field of view, at most 60°)
  const relief = view.terrain ?? true;
  const variableFrom = Math.min(60, 78.5 - FOV_DEG / 2);
  max ??= tilted ? MAX_AHEAD_TILTED : MAX_AHEAD;
  const [cx, cy] = world(...view.center);
  const [fx, fy] = world(...view.focus);
  const [ax0, ay1] = world(area[0], area[1]);
  const [ax1, ay0] = world(area[2], area[3]);
  const clip: Box = {
    cx: (ax0 + ax1) / 2,
    cy: (ay0 + ay1) / 2,
    hw: (ax1 - ax0) / 2,
    hh: (ay1 - ay0) / 2,
  };
  // half the view in world units at the current zoom (MapLibre: 512 px per world at zoom 0)
  const scale = 512 * 2 ** view.zoom;
  const hw = view.width / 2 / scale;
  const hh = view.height / 2 / scale;
  // a tilted view shows more around the centre (towards the horizon coarser levels take over)
  const near = tilted ? 2 : 1.5;
  /** centres of the view after zooming `k` levels in (or out) at the pointer and at the centre */
  const centres = (k: number): [number, number][] => {
    const f = 2 ** k;
    const out: [number, number][] = [[fx + (cx - fx) / f, fy + (cy - fy) / f]];
    if (fx !== cx || fy !== cy) out.push([cx, cy]);
    return out;
  };
  // zooming in first (Jan: nothing may load visibly when zooming in), level by level; then the
  // surroundings and the levels out
  // tilted: the foreground keeps getting finer tiles until well past the finest level at the centre
  const levelsIn = tilted ? Math.max(AHEAD_LEVELS, Math.ceil(TILT_TOP - view.zoom)) : AHEAD_LEVELS;
  const order: number[] = [];
  for (let k = 1; k <= levelsIn; k++) order.push(k);
  order.push(0, -1, -2);
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (l: AheadLayer, z: number, x: number, y: number): boolean => {
    const u = url(l.template, z, x, y);
    if (!seen.has(u)) {
      seen.add(u);
      out.push(u);
    }
    return out.length >= max;
  };
  const inArea = (z: number, x: number, y: number) => {
    const n = 2 ** z;
    return (
      (x + 1) / n >= clip.cx - clip.hw &&
      x / n <= clip.cx + clip.hw &&
      (y + 1) / n >= clip.cy - clip.hh &&
      y / n <= clip.cy + clip.hh
    );
  };
  const variable = relief || view.pitch > variableFrom;
  const tiltOpts = {
    minzoom: stored,
    grow: TILT_GROW,
    slack: TILT_SLACK,
    raise: relief ? TILT_RELIEF_M / (EARTH_M * Math.cos(rad(view.center[1]))) : 0,
    low: relief ? TILT_LOW_M / (EARTH_M * Math.cos(rad(view.center[1]))) : 0,
    variable,
  };
  /** the tilted views on the way to `k` levels in (half levels), as MapLibre will cover them */
  const addTilted = (k: number, l: AheadLayer): boolean => {
    const steps = k < -1 ? [] : k > 0 ? [k - 0.5, k] : [k];
    for (const t of steps)
      for (const [tx, ty] of centres(t))
        for (const [tz, x, y] of tiltedTiles(
          {
            cx: tx,
            cy: ty,
            zoom: view.zoom + t,
            pitch: view.pitch,
            bearing: view.bearing ?? 0,
            width: view.width,
            height: view.height,
          },
          l,
          tiltOpts,
        ))
          if (inArea(tz, x, y) && add(l, tz, x, y)) return true;
    return false;
  };
  for (const k of order) {
    const boxes: Box[] = centres(k).map(([bx, by]) => ({
      cx: bx,
      cy: by,
      hw: (hw * near) / 2 ** k,
      hh: (hh * near) / 2 ** k,
    }));
    for (const l of layers) {
      const z = tileZoom(view.zoom + k, l.tileSize, isVector(l));
      // past the finest level the map stretches tiles it already has; coarse levels are stored;
      // beyond the levels of the flat plan only the tilted view
      if (z <= l.maxzoom && k <= AHEAD_LEVELS && !(k < 0 && z <= stored))
        for (const b of boxes)
          for (const [x, y] of boxTiles(b, z, clip)) if (add(l, z, x, y)) return out;
      // relief on (or steep): the foreground is one or two levels finer, as urgent as the view
      if (tilted && variable && addTilted(k, l)) return out;
    }
  }
  // flat map, gently tilted: one level for the view, only the far edge lies outside the boxes
  if (tilted && !variable)
    for (const k of order) for (const l of layers) if (addTilted(k, l)) return out;
  return out;
}
