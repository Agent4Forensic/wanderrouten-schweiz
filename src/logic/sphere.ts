/**
 * "Welt im Speicher" (DECISIONS Nr. 105): which tiles the map should already hold in memory, decoded,
 * around the current camera – before panning, turning, tilting or zooming asks for them.
 * Pure (no map): the map side is src/map/sphere.ts.
 *
 * Measured (Nr. 105): in the desktop web view (WebKit) a tile that arrives while the map moves costs the
 * main thread its decoding and upload; with the tiles already in MapLibre's memory the same motion runs
 * at 60 frames per second. So the plan lists, most urgent first, the tiles of the views one is about to
 * see, as MapLibre would choose them ({@link tiltedTiles}, the same level rules as the map):
 *
 * 1. ahead in the direction of the current motion (0.5, 1, 2 s at the current speed);
 * 2. the near neighbourhood at the current zoom: a quarter and half a view in 8 directions, in 3D a
 *    turn by ± 45°;
 * 3. in 3D the whole turn (± 90°, ± 135°, 180°) and the tilt up to the horizon and down to 30°;
 * 4. one level in and out; 5. two levels in and out.
 *
 * Each source gets its own list (its own tile size, level rule, finest level) and at most `max`
 * tiles: the memory cap ({@link sphereBudget}).
 */
import { tiltedTiles, type Lod } from "./ahead";

export interface SphereSource {
  id: string;
  /** tile size MapLibre chooses the level with (512 = map zoom; each halving one level finer) */
  tileSize: number;
  /** level rounded (raster images) instead of floored (vector, terrain) */
  round: boolean;
  minzoom: number;
  /** finest level of the source; finer views use (cut or stretch) this level */
  maxzoom: number;
  /** finer than maxzoom: MapLibre cuts the tile per level (true: own tile per level) or stretches it */
  reparse: boolean;
  /** MapLibre level-of-detail parameters of the source (`setSourceTileLodParams`) */
  lod?: Lod;
}

export interface SphereView {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  /** map size in CSS pixels */
  width: number;
  height: number;
  /** 3D relief on: MapLibre varies the level with the distance */
  terrain: boolean;
  /** current motion per second: screen pixels, degrees, levels (none at rest) */
  velocity?: { dx: number; dy: number; bearing: number; zoom: number; pitch: number };
  /** limits of the map */
  minZoom?: number;
  maxZoom?: number;
  maxPitch?: number;
}

/** a tile as MapLibre keys it: level drawn at (`oz`) and the tile itself */
export interface SphereTile {
  oz: number;
  z: number;
  x: number;
  y: number;
}

export const tileKeyOf = (t: SphereTile): string => `${t.oz}/${t.z}/${t.x}/${t.y}`;

interface Cam {
  cx: number;
  cy: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

/** steepest tilt the sphere plans for (the horizon view) */
export const SPHERE_PITCH_MAX = 80;
/** MapLibre: the level varies with the distance when relief is on or the view is this steep */
const VARIABLE_FROM = 60;
/** relief above / below the centre for the tilted view (as ahead.ts) */
const RAISE_M = 3000;
const LOW_M = 1500;
const EARTH_M = 40_075_016.686;
/** margin around each planned view (share of the screen on each side) */
const GROW = 1.1;

function world(lon: number, lat: number): [number, number] {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
}

/** move the centre by screen pixels (x right, y down) of the rotated map */
function shifted(c: Cam, dx: number, dy: number): Cam {
  const scale = 512 * 2 ** c.zoom;
  const b = (c.bearing * Math.PI) / 180;
  // screen right = (cos b, sin b), screen down = (−sin b, cos b) in world units (y south)
  const wx = (dx * Math.cos(b) - dy * Math.sin(b)) / scale;
  const wy = (dx * Math.sin(b) + dy * Math.cos(b)) / scale;
  // tilted: a screen pixel up covers more ground; stretch the forward part a little
  const k = dy < 0 ? 1 / Math.max(0.35, Math.cos((c.pitch * Math.PI) / 180)) : 1;
  return { ...c, cx: c.cx + wx * k, cy: c.cy + wy * k };
}

/**
 * The views to have in memory, most urgent first (see the module comment). Each entry is a group:
 * views of one group are interleaved per source.
 */
export function sphereCameras(v: SphereView): Cam[][] {
  const [cx, cy] = world(...v.center);
  const minZ = v.minZoom ?? 0;
  const maxZ = v.maxZoom ?? 22;
  const maxPitch = Math.min(v.maxPitch ?? 85, SPHERE_PITCH_MAX);
  const base: Cam = { cx, cy, zoom: v.zoom, pitch: v.pitch, bearing: v.bearing };
  const z = (c: Cam, dz: number): Cam => ({
    ...c,
    zoom: Math.max(minZ, Math.min(maxZ, c.zoom + dz)),
  });
  const groups: Cam[][] = [];
  // 1. ahead of the motion
  const vel = v.velocity;
  if (vel && (vel.dx || vel.dy || vel.bearing || vel.zoom || vel.pitch)) {
    const ahead: Cam[] = [];
    for (const t of [0.5, 1, 2]) {
      const c = shifted(base, vel.dx * t, vel.dy * t);
      ahead.push({
        ...z(c, vel.zoom * t),
        bearing: c.bearing + vel.bearing * t,
        pitch: Math.max(0, Math.min(maxPitch, c.pitch + vel.pitch * t)),
      });
    }
    groups.push(ahead);
  }
  // 2. the near neighbourhood at this zoom: half a view each way, a small turn (3D)
  // a quarter and half a view each way: near the camera (finest tiles) the view moves through
  // tiles quickly, the steps in between are needed there
  const ring: Cam[] = [base];
  for (const f of [0.25, 0.5]) {
    const hx = v.width * f;
    const hy = v.height * f;
    for (const [dx, dy] of [
      [hx, 0],
      [-hx, 0],
      [0, -hy],
      [0, hy],
      [hx, -hy],
      [-hx, -hy],
      [hx, hy],
      [-hx, hy],
    ])
      ring.push(shifted(base, dx, dy));
  }
  const tilted = v.terrain || v.pitch > 0;
  if (tilted) for (const db of [45, -45]) ring.push({ ...base, bearing: base.bearing + db });
  groups.push(ring);
  // 3. the whole turn and the tilt up to the horizon (3D)
  if (tilted) {
    const turn: Cam[] = [];
    for (const db of [90, -90, 135, -135, 180]) turn.push({ ...base, bearing: base.bearing + db });
    if (v.pitch < maxPitch) turn.push({ ...base, pitch: maxPitch });
    if (v.pitch > 30) turn.push({ ...base, pitch: 30 });
    groups.push(turn);
  }
  // 3./4. one and two levels in and out (in: the view around the centre)
  for (const dz of [1, 2]) {
    const g: Cam[] = [];
    if (v.zoom + dz <= maxZ + 0.5) g.push(z(base, dz));
    if (v.zoom - dz >= minZ - 0.5) g.push(z(base, -dz));
    if (tilted && dz === 1)
      for (const db of [90, -90, 180]) g.push({ ...z(base, -1), bearing: base.bearing + db });
    if (g.length) groups.push(g);
  }
  return groups;
}

/** Tiles of `src` MapLibre shows for camera `c` (keys as MapLibre: level drawn at and tile). */
export function camTiles(
  c: Cam,
  v: SphereView,
  src: SphereSource,
  relief: { raise: number; low: number; grow: number; under?: boolean } = {
    raise: RAISE_M,
    low: LOW_M,
    grow: GROW,
    under: false,
  },
): SphereTile[] {
  const variable = v.terrain || c.pitch > VARIABLE_FROM;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * c.cy))) * 180) / Math.PI;
  const m = EARTH_M * Math.cos((lat * Math.PI) / 180);
  const raw = tiltedTiles(
    { ...c, width: v.width, height: v.height },
    { tileSize: src.tileSize, vector: !src.round, maxzoom: 24, lod: src.lod },
    {
      minzoom: src.minzoom,
      grow: relief.grow,
      raise: v.terrain ? relief.raise / m : 0,
      low: v.terrain ? relief.low / m : 0,
      under: relief.under ?? false,
      variable,
    },
  );
  const out: SphereTile[] = [];
  const seen = new Set<string>();
  for (const [tz, x, y] of raw) {
    let t: SphereTile;
    if (tz > src.maxzoom) {
      const d = tz - src.maxzoom;
      t = { oz: src.reparse ? tz : src.maxzoom, z: src.maxzoom, x: x >> d, y: y >> d };
    } else t = { oz: tz, z: tz, x, y };
    const k = tileKeyOf(t);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/**
 * The sphere for one source: tiles of all planned views, most urgent first, at most `max`.
 * `area` limits the tiles to a region (world units [x0, y0, x1, y1]); outside there is no data.
 */
export function sphereTiles(
  v: SphereView,
  src: SphereSource,
  max: number,
  area?: [number, number, number, number],
): SphereTile[] {
  return collect(
    sphereCameras(v).map((group) => group.map((c) => camTiles(c, v, src))),
    max,
    area,
  );
}

/**
 * Walking simulator (DECISIONS Nr. 107): the tiles of views along a track, in the given order (the
 * nearest view first), at most `max`. `cams` carry their own field of view; the relief may rise far
 * above the centre plane (the eye stands on the ground, the centre lies kilometres ahead below it).
 */
export function alongTiles(
  cams: (Cam & { fov?: number })[],
  v: SphereView,
  src: SphereSource,
  max: number,
  area?: [number, number, number, number],
): SphereTile[] {
  const relief = { raise: 5000, low: 1500, grow: GROW, under: true };
  return collect(
    cams.map((c) => [camTiles(c, v, src, relief)]),
    max,
    area,
  );
}

/** the tiles of groups of views: per group interleaved, each tile once, inside `area`, at most `max` */
function collect(
  groups: SphereTile[][][],
  max: number,
  area?: [number, number, number, number],
): SphereTile[] {
  const out: SphereTile[] = [];
  const seen = new Set<string>();
  const inArea = (t: SphereTile) => {
    if (!area) return true;
    const n = 2 ** t.z;
    return (
      (t.x + 1) / n >= area[0] &&
      t.x / n <= area[2] &&
      (t.y + 1) / n >= area[1] &&
      t.y / n <= area[3]
    );
  };
  for (const lists of groups) {
    // interleave the views of a group: nearest tiles of every view first
    const longest = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < longest; i++)
      for (const l of lists) {
        const t = l[i];
        if (!t) continue;
        const k = tileKeyOf(t);
        if (seen.has(k) || !inArea(t)) continue;
        seen.add(k);
        out.push(t);
        if (out.length >= max) return out;
      }
  }
  return out;
}

/**
 * memory of one decoded tile in the web view (CPU + graphics memory), bytes (Nr. 105). Counted in the
 * tiles at Grindelwald, 3D, zoom 12.5: map 1.39 MB, relief 0.93 MB, heights 0.31–0.53 MB, names
 * 0.33 MB, own GeoJSON layers 0.004–0.15 MB; the process grew by 1.8 times that (feature index, raw
 * data, objects), so the values here include that factor.
 */
export const TILE_BYTES = {
  /** swisstopo vector tiles, fills and lines (z11–14: 0.3–2.9 MB counted) */
  vector: 2.2e6,
  /** relief heights (256 px + border, hillshade texture) */
  dem: 0.9e6,
  /** names and point marks */
  light: 0.6e6,
  /** own GeoJSON layers (routes, stops, lifts; most are empty most of the time) */
  tiny: 0.09e6,
};

/**
 * memory the sphere may fill, bytes (Nr. 105). The tile memory outside the view (sphere and tiles seen
 * a moment ago, one store per source) is capped at {@link CACHE_SHARE} times this, ≈ 1.9 GB. Measured
 * in the web view (WebKit): + 2 to 3.5 GB process memory with 2 GB here; the process grows by itself
 * as well (1.9 → 8.5 GB over the 18 test motions without the sphere); the computer has 30 GB.
 */
export const SPHERE_BYTES = 1.5e9;
/** room in the tile memory outside the view for tiles just seen, on top of the sphere */
export const CACHE_SHARE = 1.25;

export type SphereKind = keyof typeof TILE_BYTES;

/**
 * Tiles per source within the memory cap: the cap is shared by weight (vector detail sources need
 * the most tiles, light sources few), each at least `min`.
 */
export function sphereBudget(
  sources: { id: string; kind: SphereKind; weight: number }[],
  bytes = SPHERE_BYTES,
  min = 60,
): Record<string, number> {
  const total = sources.reduce((a, s) => a + s.weight * TILE_BYTES[s.kind], 0);
  const out: Record<string, number> = {};
  for (const s of sources)
    out[s.id] = Math.max(min, Math.floor((bytes * s.weight) / Math.max(1, total)));
  return out;
}
