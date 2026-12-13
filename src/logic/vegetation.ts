/**
 * 3D trees: where they stand and how they look (DECISIONS Nr. 84). Pure logic, no WebGL.
 *
 * Positions come only from real data: forest and wood areas (`landcover` of the swisstopo vector
 * tiles, from swissTLM3D) and single trees (`landcover_pt` class `tree`, swissTLM3D single trees).
 * Inside an area the trees sit on a fixed world grid (same tree at every zoom and in every tile, no
 * popping), jittered by a hash.
 *
 * Where the prepared vegetation tiles exist (`data/veg`, pipeline/vegetation.py, DECISIONS Nr. 90),
 * each grid tree also takes from its 13-m cell: canopy height and cover from the LFI vegetation
 * height model (gaps stay open, tree height = canopy height, low growth becomes a bush), the
 * broadleaf share from the LFI forest mix map and the summer colour from SWISSIMAGE. Trees outside
 * the forest polygons only where both LFI data sets show a tree stand. Without these tiles: density
 * per area kind and species by height belt (marked derivation, Nr. 84).
 */

/** Size of a z14 tile edge in metres at 46.8° N (fixed for Switzerland; ±1 % across the country). */
export const EARTH_CIRC = 40075016.686;
export const REF_LAT = 46.8;
export const M_PER_MERC = EARTH_CIRC * Math.cos((REF_LAT * Math.PI) / 180);
export const TREE_ZOOM = 14;

export type AreaKind = "forest" | "loose" | "scrub";
export const AREA_KIND: Record<string, AreaKind> = {
  forest: "forest",
  loose_forest: "loose",
  woody_plant: "scrub",
  scrub: "scrub",
};

/**
 * Grid spacing in metres per area kind (drawn density, not the real stem count – crowns are drawn a
 * bit larger so the canopy closes). Closed forest 9 m, open forest 15 m, scrub (green alder, mountain
 * pine, bushes) 8 m.
 */
export const SPACING_M: Record<AreaKind, number> = { forest: 9, loose: 15, scrub: 8 };

/** mask codes */
export const MASK_NONE = 0;
/** cleared aisle along a path or road, or the spot of a swisstopo single tree: no tree from data */
export const MASK_AISLE = 4;
export const MASK_CODE: Record<AreaKind, number> = { forest: 1, loose: 2, scrub: 3 };
const KIND_OF_CODE: (AreaKind | null)[] = [null, "forest", "loose", "scrub", null];

export interface Pt {
  x: number;
  y: number;
}

/**
 * Fill polygon rings (tile coordinates 0…extent, several rings with holes, even–odd rule) into a
 * square mask of n × n cells with `code`. Scanline at cell centres.
 */
export function rasterizeRings(
  mask: Uint8Array,
  n: number,
  rings: readonly (readonly Pt[])[],
  extent: number,
  code: number,
): void {
  const s = n / extent;
  const edges: number[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings)
    for (let i = 0; i + 1 < r.length; i++) {
      const y0 = r[i].y * s;
      const y1 = r[i + 1].y * s;
      edges.push(r[i].x * s, y0, r[i + 1].x * s, y1);
      minY = Math.min(minY, y0, y1);
      maxY = Math.max(maxY, y0, y1);
    }
  const r0 = Math.max(0, Math.floor(minY));
  const r1 = Math.min(n - 1, Math.ceil(maxY));
  const xs: number[] = [];
  for (let row = r0; row <= r1; row++) {
    const yc = row + 0.5;
    xs.length = 0;
    for (let i = 0; i < edges.length; i += 4) {
      const y0 = edges[i + 1];
      const y1 = edges[i + 3];
      if (y0 <= yc !== y1 <= yc)
        xs.push(edges[i] + ((yc - y0) / (y1 - y0)) * (edges[i + 2] - edges[i]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil(xs[k] - 0.5));
      const b = Math.min(n - 1, Math.floor(xs[k + 1] - 0.5));
      for (let c = a; c <= b; c++) mask[row * n + c] = code;
    }
  }
}

/** Clear a corridor of `halfWidth` cells along a line (paths and roads: forest aisles stay open). */
export function clearLine(
  mask: Uint8Array,
  n: number,
  line: readonly Pt[],
  extent: number,
  halfWidth: number,
  value = MASK_NONE,
): void {
  const s = n / extent;
  const r = Math.max(0, halfWidth);
  const ri = Math.ceil(r);
  for (let i = 0; i + 1 < line.length; i++) {
    const x0 = line[i].x * s;
    const y0 = line[i].y * s;
    const x1 = line[i + 1].x * s;
    const y1 = line[i + 1].y * s;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(len / 0.75));
    for (let k = 0; k <= steps; k++) {
      const cx = x0 + ((x1 - x0) * k) / steps;
      const cy = y0 + ((y1 - y0) * k) / steps;
      for (let dy = -ri; dy <= ri; dy++) {
        const row = Math.floor(cy + dy);
        if (row < 0 || row >= n) continue;
        for (let dx = -ri; dx <= ri; dx++) {
          const col = Math.floor(cx + dx);
          if (col < 0 || col >= n) continue;
          if ((col + 0.5 - cx) ** 2 + (row + 0.5 - cy) ** 2 <= r * r + 0.25)
            mask[row * n + col] = value;
        }
      }
    }
  }
}

/** Integer hash → [0, 1) (deterministic, same everywhere). */
export function hash01(ix: number, iy: number, salt = 0): number {
  let h =
    Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Trees of one tile: per tree x, y (tile 0…1), height (m), seed (0…1), kind (0 forest, 1 open,
 * 2 scrub/bush, 3 single), broadleaf share (0…1, −1 = no data → height belt), aerial-photo colour
 * r, g, b (0…1, r = −1 = none). Trees are grouped in {@link BUCKETS} × {@link BUCKETS} squares of
 * the tile (`buckets[i]` = first tree of square i, row-major, last entry = count), each square in a
 * random order: drawing only the first part of a square gives an even thinning, and every square
 * gets its own detail level by its distance.
 */
export interface TreeInstances {
  data: Float32Array;
  count: number;
  buckets: Uint32Array;
}
/** squares per tile edge for the detail levels (≈ 420 m at z14) */
export const BUCKETS = 4;
export const FLOATS_PER_TREE = 9;
export const KIND_INDEX: Record<AreaKind | "single", number> = {
  forest: 0,
  loose: 1,
  scrub: 2,
  single: 3,
};

/** Drawn tree height range per kind (m): forest 18–34, open forest 12–26, scrub 2–4.5, single 10–22. */
const HEIGHT: [number, number][] = [
  [18, 34],
  [12, 26],
  [2, 4.5],
  [10, 22],
];

/**
 * Vegetation data of one z14 tile (`n` × `n` cells, row-major from the north-west), decoded from a
 * block of `data/veg` (pipeline/vegetation.py): broadleaf share in % (255 = no data), height in
 * 0.25 m (255 = no data), canopy cover 0–255, aerial colour RGB (0, 0, 0 = none).
 */
export interface VegTile {
  n: number;
  mix: Uint8Array;
  height: Uint8Array;
  cover: Uint8Array;
  photo: Uint8Array;
}
export const VEG_NODATA = 255;
/** grid of trees from data outside the forest polygons (field trees, hedges, riverside wood), m */
export const OUTSIDE_SPACING_M = 10;
/** outside the forest polygons a tree needs at least this canopy height (m) and cover */
const OUTSIDE_MIN_H = 5;
const OUTSIDE_MIN_COVER = 0.5;
/** below this canopy height (m) a forest cell is a gap; below BUSH_H a bush */
const GAP_H = 1.5;
const BUSH_H = 4;

/**
 * Cut the z14 tile (quarter qx, qy of the z13 block) out of a decoded block (RGBA, `cells` × `cells`;
 * layout of pipeline/vegetation.py): data image (R share, G height, B cover) and photo (or null).
 */
export function vegTileFromBlock(
  data: ArrayLike<number>,
  photo: ArrayLike<number> | null,
  cells: number,
  qx: number,
  qy: number,
): VegTile {
  const n = cells / 2;
  const t: VegTile = {
    n,
    mix: new Uint8Array(n * n),
    height: new Uint8Array(n * n),
    cover: new Uint8Array(n * n),
    photo: new Uint8Array(n * n * 3),
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const at = ((qy * n + j) * cells + qx * n + i) * 4;
      t.mix[k] = data[at];
      t.height[k] = data[at + 1];
      t.cover[k] = data[at + 2];
      if (!photo) continue;
      // JPEG: near-black = no photo there
      const r = photo[at];
      const g = photo[at + 1];
      const b = photo[at + 2];
      if (r + g + b < 8) continue;
      t.photo[k * 3] = r;
      t.photo[k * 3 + 1] = g;
      t.photo[k * 3 + 2] = b;
    }
  return t;
}

/** Values of the cell at (u, v) of the tile: share 0…1 or −1, height m or −1, cover 0…1, photo. */
export function vegAt(
  veg: VegTile,
  u: number,
  v: number,
): { mix: number; height: number; cover: number; photo: [number, number, number] | null } {
  const i = Math.min(veg.n - 1, Math.max(0, Math.floor(u * veg.n)));
  const j = Math.min(veg.n - 1, Math.max(0, Math.floor(v * veg.n)));
  const k = j * veg.n + i;
  const m = veg.mix[k];
  const h = veg.height[k];
  const r = veg.photo[k * 3];
  const g = veg.photo[k * 3 + 1];
  const b = veg.photo[k * 3 + 2];
  return {
    mix: m === VEG_NODATA ? -1 : Math.min(100, m) / 100,
    height: h === VEG_NODATA ? -1 : h / 4,
    cover: veg.cover[k] / 255,
    photo: r || g || b ? [r / 255, g / 255, b / 255] : null,
  };
}

/**
 * Trees of one z14 tile from its mask (n × n, codes {@link MASK_CODE}), single-tree points
 * (tile coordinates 0…extent) and, if present, the vegetation data of the tile. Grid per kind in
 * world metres, so neighbouring tiles join seamlessly and the same tree appears at every zoom.
 */
export function buildTileTrees(
  tx: number,
  ty: number,
  mask: Uint8Array,
  n: number,
  singles: readonly Pt[] = [],
  extent = 4096,
  veg: VegTile | null = null,
): TreeInstances {
  const tileM = M_PER_MERC / 2 ** TREE_ZOOM; // tile edge in metres
  const rows: number[][] = [];
  const keys: number[] = [];
  const push = (key: number, row: number[]) => {
    rows.push(row);
    keys.push(key);
  };
  const noPhoto = [-1, -1, -1];
  const grid = (
    step: number,
    salt: number,
    visit: (u: number, v: number, gx: number, gy: number) => void,
  ) => {
    // global grid cells covering this tile (world metres from the tile grid origin)
    const gx0 = Math.floor((tx * tileM) / step) - 1;
    const gy0 = Math.floor((ty * tileM) / step) - 1;
    const gx1 = Math.ceil(((tx + 1) * tileM) / step) + 1;
    const gy1 = Math.ceil(((ty + 1) * tileM) / step) + 1;
    for (let gy = gy0; gy <= gy1; gy++)
      for (let gx = gx0; gx <= gx1; gx++) {
        // jitter within 80 % of the cell: no regular rows
        const wx = (gx + 0.1 + 0.8 * hash01(gx, gy, salt)) * step;
        const wy = (gy + 0.1 + 0.8 * hash01(gx, gy, salt + 1)) * step;
        const u = wx / tileM - tx;
        const v = wy / tileM - ty;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        visit(u, v, gx, gy);
      }
  };
  const kinds: AreaKind[] = ["forest", "loose", "scrub"];
  for (const kind of kinds) {
    const code = MASK_CODE[kind];
    const salt = code * 7;
    grid(SPACING_M[kind], salt, (u, v, gx, gy) => {
      const m = mask[Math.floor(v * n) * n + Math.floor(u * n)];
      if (KIND_OF_CODE[m] !== kind) return;
      const seed = hash01(gx, gy, salt + 2);
      const [h0, h1] = HEIGHT[KIND_INDEX[kind]];
      let height = h0 + (h1 - h0) * hash01(gx, gy, salt + 3);
      let k = KIND_INDEX[kind];
      let mix = -1;
      let photo = noPhoto;
      if (veg) {
        const c = vegAt(veg, u, v);
        mix = c.mix;
        if (c.photo) photo = c.photo;
        if (c.height >= 0) {
          const jitter = 0.82 + 0.18 * hash01(gx, gy, salt + 3);
          if (kind === "scrub") {
            // dwarf mountain pine, green alder, bushes: height from the model
            if (c.height < 0.5) return;
            height = Math.min(8, Math.max(0.8, c.height * jitter));
            if (c.height >= 6) k = KIND_INDEX.loose;
          } else {
            // forest: gaps stay open, the canopy cover thins the grid, height = canopy height
            if (c.height < GAP_H) return;
            if (hash01(gx, gy, salt + 4) > Math.max(c.cover, 0.25) * 1.1) return;
            height = Math.min(50, Math.max(1.2, c.height * jitter));
            if (c.height < BUSH_H) k = KIND_INDEX.scrub;
          }
        }
      }
      push(hash01(gx, gy, salt + 9), [u, v, height, seed, k, mix, ...photo]);
    });
  }
  // outside the forest polygons: field trees, hedges and riverside wood where both LFI data sets
  // show a stand (mix map covers all stands; the height model alone has edges on rock faces)
  if (veg)
    grid(OUTSIDE_SPACING_M, 61, (u, v, gx, gy) => {
      if (mask[Math.floor(v * n) * n + Math.floor(u * n)] !== MASK_NONE) return;
      const c = vegAt(veg, u, v);
      if (c.mix < 0 || c.height < OUTSIDE_MIN_H || c.cover < OUTSIDE_MIN_COVER) return;
      const jitter = 0.82 + 0.18 * hash01(gx, gy, 64);
      push(hash01(gx, gy, 69), [
        u,
        v,
        Math.min(45, c.height * jitter),
        hash01(gx, gy, 63),
        KIND_INDEX.single,
        c.mix,
        ...(c.photo ?? noPhoto),
      ]);
    });
  for (const p of singles) {
    const u = p.x / extent;
    const v = p.y / extent;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const seed = hash01(Math.round(p.x), Math.round(p.y), 99);
    const [h0, h1] = HEIGHT[3];
    let height = h0 + (h1 - h0) * seed;
    let mix = -1;
    let photo = noPhoto;
    if (veg) {
      const c = vegAt(veg, u, v);
      mix = c.mix;
      if (c.photo) photo = c.photo;
      if (c.height >= 3) height = Math.min(40, c.height);
    }
    push(hash01(Math.round(p.x), Math.round(p.y), 98), [u, v, height, seed, 3, mix, ...photo]);
  }
  // by square, inside a square in random order (fixed per tree): a prefix is an even thinning
  const sq = rows.map(
    (r) =>
      Math.min(BUCKETS - 1, Math.floor(r[1] * BUCKETS)) * BUCKETS +
      Math.min(BUCKETS - 1, Math.floor(r[0] * BUCKETS)),
  );
  const order = keys.map((_, i) => i).sort((a, b) => sq[a] - sq[b] || keys[a] - keys[b]);
  const data = new Float32Array(rows.length * FLOATS_PER_TREE);
  const buckets = new Uint32Array(BUCKETS * BUCKETS + 1);
  for (const q of sq) buckets[q + 1]++;
  for (let i = 1; i < buckets.length; i++) buckets[i] += buckets[i - 1];
  order.forEach((r, i) => data.set(rows[r], i * FLOATS_PER_TREE));
  return { data, count: rows.length, buckets };
}

/**
 * Share of tree types by height (m) – marked derivation from the Swiss altitudinal belts (colline,
 * montane, subalpine; NaiS, Frehner et al. 2005) and the conifer share of the national forest
 * inventory (LFI: ≈ two thirds conifers, more in the Alps): broadleaf low down, spruce/fir in the
 * montane belt, larch and stone pine near the tree line. Without species data on the map, a tree
 * gets its type from this share and its seed.
 */
export function speciesShare(e: number): { broadleaf: number; conifer: number; larch: number } {
  const ss = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const larch = 0.3 * ss(1300, 1800, e) * (1 - 0.4 * ss(2200, 2500, e));
  const broadleaf = (1 - larch) * (0.55 - 0.5 * ss(700, 1500, e));
  return { broadleaf, conifer: 1 - larch - broadleaf, larch };
}

/**
 * Species of one tree (same formula as the shader). `mix`: broadleaf share from the LFI mix map
 * (0…1), −1 = none → height belt. The mix map counts larches as conifers, so the larch share among
 * the conifers always comes from the height belt (derivation, Nr. 90).
 */
export function speciesOf(e: number, seed: number, mix = -1): "broadleaf" | "conifer" | "larch" {
  const s = speciesShare(e);
  if (seed < (mix >= 0 ? mix : s.broadleaf)) return "broadleaf";
  const larchOfCon = s.larch / Math.max(1 - s.broadleaf, 0.001);
  const r = (seed * 37.17) % 1;
  return r < larchOfCon ? "larch" : "conifer";
}

/** Crown colours by month (sRGB 0–1): conifer, broadleaf, larch; derived, see DECISIONS Nr. 84. */
export interface TreeColors {
  conifer: [number, number, number];
  broadleaf: [number, number, number];
  larch: [number, number, number];
  /** 0–1: broadleaf (and larch) without leaves */
  bare: number;
  larchBare: number;
}

const c = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

export function treeColors(month: number): TreeColors {
  const m = Math.min(12, Math.max(1, Math.round(month)));
  const bareMonths = [1, 1, 0.9, 0.4, 0, 0, 0, 0, 0, 0.1, 0.7, 1];
  const larchBare = [1, 1, 1, 0.6, 0.1, 0, 0, 0, 0, 0, 0.6, 1];
  const broadleaf: Record<number, string> = {
    4: "#8fb35a",
    5: "#6f9a45",
    9: "#5f7a3c",
    10: "#b07a32",
    11: "#8a6a3e",
  };
  const larch: Record<number, string> = {
    4: "#9cc46a",
    5: "#83ac55",
    9: "#8a9a4a",
    10: "#d4a83a",
    11: "#b98d3c",
  };
  return {
    conifer: c(m >= 12 || m <= 2 ? "#2f4430" : "#33502f"),
    broadleaf: c(broadleaf[m] ?? (m >= 6 && m <= 8 ? "#55803c" : "#7a6e5c")),
    larch: c(larch[m] ?? (m >= 6 && m <= 8 ? "#6d9442" : "#8a7a62")),
    bare: bareMonths[m - 1],
    larchBare: larchBare[m - 1],
  };
}

/** largest drawing radius (m); tiles are prepared for it, so zooming in needs no new tile */
export const TREE_RADIUS_MAX = 2200;

/**
 * Radius (m) inside which trees are drawn around the map centre, by zoom (closer = smaller):
 * 2.2 km up to z14.5, then gliding to 1 km at z16 (no jump while zooming, Nr. 90).
 */
export function treeRadiusM(zoom: number): number {
  if (zoom < TREE_ZOOM) return 0;
  const t = Math.max(0, Math.min(1, (zoom - 14.5) / 1.5));
  return TREE_RADIUS_MAX + (1000 - TREE_RADIUS_MAX) * t;
}

/** trees up to this distance (m) from the map centre: all of them, detailed crowns */
export const NEAR_M = 500;
/** from here (m) on, 35 % of the trees, simple crowns */
export const FAR_M = 1600;
/**
 * Share of the trees drawn at a distance (m) from the map centre: all within {@link NEAR_M}, then
 * evenly thinned to 35 % at {@link FAR_M} (the remaining crowns grow wider, the canopy stays
 * closed). Same formula as the shader.
 */
export function keepShare(distM: number): number {
  const t = Math.max(0, Math.min(1, (distM - NEAR_M) / (FAR_M - NEAR_M)));
  const s = t * t * (3 - 2 * t);
  return 1 - 0.65 * s;
}

/** Fade-in of a newly built tile (0…1) after `ms` milliseconds: trees grow in, nothing pops. */
export const TILE_FADE_MS = 700;
export function tileFade(ms: number): number {
  const t = Math.max(0, Math.min(1, ms / TILE_FADE_MS));
  return t * t * (3 - 2 * t);
}

/**
 * Season weight of the summer aerial colour (SWISSIMAGE is flown with leaves, May–October):
 * conifers keep it all year, broadleaf trees and larches only while green.
 */
export function leafOn(month: number): number {
  const m = Math.min(12, Math.max(1, Math.round(month)));
  return [0, 0, 0, 0.2, 0.7, 1, 1, 1, 0.8, 0.2, 0, 0][m - 1];
}

/** z14 tiles whose area lies within `radiusM` of the point (Mercator x, y in 0…1). */
export function tilesAround(mx: number, my: number, radiusM: number): [number, number][] {
  const n = 2 ** TREE_ZOOM;
  const r = radiusM / M_PER_MERC;
  const out: [number, number][] = [];
  const x0 = Math.floor((mx - r) * n);
  const x1 = Math.floor((mx + r) * n);
  const y0 = Math.floor((my - r) * n);
  const y1 = Math.floor((my + r) * n);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      // nearest point of the tile to the centre
      const nx = Math.max(x / n, Math.min((x + 1) / n, mx));
      const ny = Math.max(y / n, Math.min((y + 1) / n, my));
      if (Math.hypot(nx - mx, ny - my) <= r) out.push([x, y]);
    }
  return out;
}

/**
 * Crown mesh as a lathe: `rings` height fractions (0 = crown base, 1 = top) × `sides` around, plus
 * the top point. Per vertex: height fraction t and angle (rad); the shader shapes it per species.
 * Triangles wind counter-clockwise seen from outside.
 */
export function crownMesh(
  sides: number,
  rings: readonly number[],
): { verts: Float32Array; index: Uint16Array } {
  const v: number[] = [];
  for (const t of rings) for (let s = 0; s < sides; s++) v.push(t, (s / sides) * Math.PI * 2);
  const top = v.length / 2;
  v.push(1, 0);
  const idx: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++)
    for (let s = 0; s < sides; s++) {
      const a = r * sides + s;
      const b = r * sides + ((s + 1) % sides);
      const c2 = (r + 1) * sides + s;
      const d = (r + 1) * sides + ((s + 1) % sides);
      idx.push(a, b, d, a, d, c2);
    }
  const last = (rings.length - 1) * sides;
  for (let s = 0; s < sides; s++) idx.push(last + s, last + ((s + 1) % sides), top);
  return { verts: new Float32Array(v), index: new Uint16Array(idx) };
}

/**
 * Loaded vector tiles ("z/x/y") that together cover the z14 tile (tx, ty), or null. The map loads
 * z14, finer tiles near the camera and coarser ones farther out; trees are always placed per z14
 * tile on the same world grid, so the source zoom only changes the forest outline slightly.
 * Preference: the z14 tile, all of its finer children (down to z16), the z13 parent.
 */
export function coverFor(tx: number, ty: number, loaded: ReadonlySet<string>): string[] | null {
  const own = `${TREE_ZOOM}/${tx}/${ty}`;
  if (loaded.has(own)) return [own];
  const children = (z: number, x: number, y: number): string[] | null => {
    if (z > 16) return null;
    const out: string[] = [];
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const cz = z + 1;
      const cx = 2 * x + dx;
      const cy = 2 * y + dy;
      const id = `${cz}/${cx}/${cy}`;
      if (loaded.has(id)) out.push(id);
      else {
        const sub = children(cz, cx, cy);
        if (!sub) return null;
        out.push(...sub);
      }
    }
    return out;
  };
  const fine = children(TREE_ZOOM, tx, ty);
  if (fine) return fine;
  const parent = `${TREE_ZOOM - 1}/${tx >> 1}/${ty >> 1}`;
  return loaded.has(parent) ? [parent] : null;
}

/** Point of a source tile (z/x/y, coordinates 0…extent) in the z14 tile (tx, ty), extent 4096. */
export function toTreeTile(
  p: Pt,
  z: number,
  sx: number,
  sy: number,
  extent: number,
  tx: number,
  ty: number,
): Pt {
  const f = 2 ** (TREE_ZOOM - z);
  return {
    x: ((sx + p.x / extent) * f - tx) * 4096,
    y: ((sy + p.y / extent) * f - ty) * 4096,
  };
}
