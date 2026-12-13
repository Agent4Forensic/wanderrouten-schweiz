/**
 * The ground as MapLibre draws it (DECISIONS Nr. 110): pure parts, no MapLibre, no WebGL.
 *
 * MapLibre draws the 3D relief per terrain tile as a regular grid of {@link MESH_SIZE}² cells, each
 * cut in two triangles along the diagonal from the top-left to the bottom-right corner; the grid
 * points take the height of the elevation tile (bilinear). Between grid points the surface is flat
 * (the triangle), so at a sharp summit or ridge it lies below the bilinear height that
 * `queryTerrainElevation` gives – the cross stood in the air there. {@link meshHeightIn} gives the
 * height of the drawn triangle itself.
 */

/** grid cells per terrain tile side (MapLibre `Terrain.meshSize`) */
export const MESH_SIZE = 128;
/** tile coordinate extent (MapLibre `EXTENT`) */
export const TILE_EXTENT = 8192;

/** height of a tile's elevation data at tile coordinates (x, y), without exaggeration, m */
export type TileSampler = (x: number, y: number, extent: number) => number;

/** The drawn terrain tiles (MapLibre `TerrainCoverageIndex`, only what is used here). */
export interface CoverageLike {
  /** levels of the drawn tiles, finest first */
  zooms: readonly number[];
  /** "wrap/z/x/y" → sampler; null: drawn, but its elevation data is not loaded yet (flat 0) */
  samplerPerTile: ReadonlyMap<string, TileSampler | null>;
}

/**
 * Height of the drawn mesh at tile coordinates (u, v) of one tile (0…extent), m (without
 * exaggeration): the triangle of the grid cell around the point.
 */
export function meshHeightIn(
  sample: TileSampler,
  u: number,
  v: number,
  meshSize = MESH_SIZE,
  extent = TILE_EXTENT,
): number {
  const d = extent / meshSize;
  const i = Math.max(0, Math.min(meshSize - 1, Math.floor(u / d)));
  const j = Math.max(0, Math.min(meshSize - 1, Math.floor(v / d)));
  const fu = Math.max(0, Math.min(1, u / d - i));
  const fv = Math.max(0, Math.min(1, v / d - j));
  // grid points on the tile's last row/column lie on its edge: sampled just inside
  const edge = extent - 1e-3;
  const h = (a: number, b: number) => sample(Math.min(edge, a * d), Math.min(edge, b * d), extent);
  const tl = h(i, j);
  const br = h(i + 1, j + 1);
  // MapLibre's index order: (x, y), (x, y+1), (x+1, y+1) and (x, y), (x+1, y+1), (x+1, y)
  if (fv >= fu) return tl * (1 - fv) + h(i, j + 1) * (fv - fu) + br * fu;
  return tl * (1 - fu) + h(i + 1, j) * (fu - fv) + br * fv;
}

export interface DrawnHeight {
  /** height as drawn, m, with exaggeration */
  h: number;
  /** level of the drawn tile */
  z: number;
  /** false: the tile is drawn flat at 0 until its elevation data arrives */
  loaded: boolean;
}

/**
 * Height of the terrain as drawn at the Web-Mercator point (x, y) (0…1), m with `exaggeration`;
 * null where no drawn tile covers the point. The finest drawn tile wins, as MapLibre samples it.
 */
export function drawnHeightAt(
  index: CoverageLike,
  exaggeration: number,
  x: number,
  y: number,
): DrawnHeight | null {
  if (!(y >= 0 && y < 1)) return null;
  const wrap = Math.floor(x);
  const wx = x - wrap;
  for (const z of index.zooms) {
    const n = 2 ** z;
    const tx = Math.floor(wx * n);
    const ty = Math.floor(y * n);
    const key = `${wrap}/${z}/${tx}/${ty}`;
    if (!index.samplerPerTile.has(key)) continue;
    const s = index.samplerPerTile.get(key);
    if (!s) return { h: 0, z, loaded: false };
    const u = (wx * n - tx) * TILE_EXTENT;
    const v = (y * n - ty) * TILE_EXTENT;
    return { h: meshHeightIn(s, u, v) * exaggeration, z, loaded: true };
  }
  return null;
}

/* ------------------------------------------------------------------ the foot of a cross */

/** half the diagonal of the cross plinth, as a share of the cross height (logic/summit.ts mesh) */
export const FOOT_SHARE = 0.17;
/** the plinth reaches this far below the lowest ground under it, m (plus 2 % of the cross) */
export const FOOT_MARGIN_M = 0.3;

/**
 * Radius around a cross foot, m, in which the ground is sampled: the plinth's half diagonal,
 * rounded up to a power of two (≥ 1 m) so that a cross that grows or shrinks on screen keeps its
 * samples for a while.
 */
export function footRadiusM(crossM: number): number {
  const r = Math.max(1, FOOT_SHARE * crossM);
  return 2 ** Math.ceil(Math.log2(r) - 1e-9);
}

/**
 * How far the plinth reaches below the ground at the cross point, m: down to the lowest drawn
 * ground under the plinth (`lowest`) and a little more, so that no side of it hangs in the air on a
 * slope or a ridge. 0 m below the point would leave a gap on every downhill side.
 */
export function footDepthM(centre: number, lowest: number, crossM: number): number {
  const drop = Number.isFinite(lowest) ? Math.max(0, centre - lowest) : 0;
  return drop + FOOT_MARGIN_M + 0.02 * crossM;
}

/** n points on a circle of radius `m` metres around (lon, lat), clockwise from north. */
export function circlePoints(lon: number, lat: number, m: number, n: number): [number, number][] {
  const dLat = m / 111_195;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    out.push([lon + dLon * Math.sin(a), lat + dLat * Math.cos(a)]);
  }
  return out;
}

/** Points of a square grid (`stepM`) within `radiusM` around (lon, lat), the centre first. */
export function discGrid(
  lon: number,
  lat: number,
  radiusM: number,
  stepM: number,
): [number, number][] {
  const out: [number, number][] = [[lon, lat]];
  const dLat = stepM / 111_195;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  const n = Math.floor(radiusM / stepM);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      if ((i || j) && (i * i + j * j) * stepM * stepM <= radiusM * radiusM)
        out.push([lon + i * dLon, lat + j * dLat]);
    }
  return out;
}

/** The point `m` metres from (lon, lat) along `bearing` (degrees, clockwise from north). */
export function offsetPoint(
  lon: number,
  lat: number,
  bearing: number,
  m: number,
): [number, number] {
  const b = (bearing * Math.PI) / 180;
  const dLat = (m * Math.cos(b)) / 111_195;
  const dLon = (m * Math.sin(b)) / (111_195 * Math.cos((lat * Math.PI) / 180));
  return [lon + dLon, lat + dLat];
}
