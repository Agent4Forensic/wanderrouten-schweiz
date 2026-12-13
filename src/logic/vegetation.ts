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
/** water area (lake, river, stream area, pool) or building, with a small margin: never a tree (Nr. 97) */
export const MASK_BLOCK = 5;
/** scree (swisstopo relief mask): rock blocks, no trees (Nr. 97) */
export const MASK_SCREE = 6;
const KIND_OF_CODE: (AreaKind | null)[] = [null, "forest", "loose", "scrub", null, null, null];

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
/**
 * Floats per tree: the nine of Nr. 90, then the thinning key (0…1, the order inside a square; a
 * tree is drawn while its key is below the share kept at its distance) and the largest crown
 * radius in m (distance to water or a building, Nr. 97; 99 = free).
 */
export const FLOATS_PER_TREE = 11;
/** free crown radius when no water or building is near (m) */
export const FREE_R = 99;
/** a tree needs at least this much room to the next water area or building (m) */
export const MIN_ROOM_M = 1.5;
export const KIND_INDEX: Record<AreaKind | "single" | "block", number> = {
  forest: 0,
  loose: 1,
  scrub: 2,
  single: 3,
  block: 4,
};
/** grid of rock blocks in scree (m) and the share of grid cells with a block */
export const BLOCK_SPACING_M = 6;
const BLOCK_SHARE = 0.6;
/** blocks grow towards the foot of a rock face within this distance (m) */
const BLOCK_ROCK_M = 60;

/**
 * Size (m) of a rock block in scree: mostly small, a few large (hash `h` 0…1), larger near the foot
 * of a rock face (`rockM` = distance to the swisstopo rock mask): fallen blocks lie below the
 * walls. Own design within the real scree areas, not measured blocks (Nr. 97).
 */
export function blockSize(h: number, rockM: number): number {
  const base = 0.35 + 1.5 * h ** 3;
  const near = 1 + 1.3 * Math.max(0, 1 - rockM / BLOCK_ROCK_M);
  return base * near;
}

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

/** Values of one vegetation cell, or null where there are no data (see {@link vegAt}). */
export type VegCell = ReturnType<typeof vegAt>;
/** Vegetation data at (u, v) of a tree tile (0…1), null = none there. */
export type VegLookup = (u: number, v: number) => VegCell | null;

/** Lookup in the data of one z14 tile. */
export const vegLookup = (veg: VegTile | null): VegLookup | null =>
  veg ? (u, v) => vegAt(veg, u, v) : null;

/**
 * Lookup for a coarser tree tile (z12/z13) from the z14 tiles below it: `child(x, y)` gives the
 * data of z14 tile (x, y) or null.
 */
export function vegLookupAbove(
  z: number,
  x: number,
  y: number,
  child: (x: number, y: number) => VegTile | null,
): VegLookup {
  const f = 2 ** (TREE_ZOOM - z);
  return (u, v) => {
    const cx = Math.min(f - 1, Math.floor(u * f));
    const cy = Math.min(f - 1, Math.floor(v * f));
    const t = child(x * f + cx, y * f + cy);
    return t ? vegAt(t, u * f - cx, v * f - cy) : null;
  };
}

/**
 * Room for a crown in metres per mask cell: distance from the cell centre to the nearest blocked
 * cell (water, building), {@link FREE_R} where none is within reach. Two-pass chamfer distance.
 * Null when the mask has no blocked cell.
 */
export function roomField(mask: Uint8Array, n: number, cellM: number): Float32Array | null {
  let any = false;
  for (let i = 0; i < mask.length; i++)
    if (mask[i] === MASK_BLOCK) {
      any = true;
      break;
    }
  if (!any) return null;
  const BIG = 1e9;
  const d = new Float32Array(n * n);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] === MASK_BLOCK ? 0 : BIG;
  const a = 1;
  const b = Math.SQRT2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let v = d[k];
      if (!v) continue;
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - n] + a);
        if (i > 0) v = Math.min(v, d[k - n - 1] + b);
        if (i < n - 1) v = Math.min(v, d[k - n + 1] + b);
      }
      d[k] = v;
    }
  for (let j = n - 1; j >= 0; j--)
    for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      let v = d[k];
      if (!v) continue;
      if (i < n - 1) v = Math.min(v, d[k + 1] + a);
      if (j < n - 1) {
        v = Math.min(v, d[k + n] + a);
        if (i < n - 1) v = Math.min(v, d[k + n + 1] + b);
        if (i > 0) v = Math.min(v, d[k + n - 1] + b);
      }
      d[k] = v;
    }
  // from cell centre to the edge of the blocked cell: minus half a cell, and a quarter cell for the
  // rasterised edge
  for (let i = 0; i < d.length; i++)
    d[i] = d[i] >= BIG ? FREE_R : Math.min(FREE_R, Math.max(0, (d[i] - 0.75) * cellM));
  return d;
}

/** What a tree tile is built from (any zoom 12…14, see {@link buildTrees}). */
export interface TreeBuild {
  z: number;
  x: number;
  y: number;
  /** n × n mask codes {@link MASK_CODE}, {@link MASK_AISLE}, {@link MASK_BLOCK} */
  mask: Uint8Array;
  n: number;
  singles?: readonly Pt[];
  extent?: number;
  veg?: VegLookup | null;
  /** only trees with a thinning key below this share (coarser levels keep a prefix, Nr. 97) */
  cap?: number;
  /** squares per tile edge */
  buckets?: number;
  /** n × n: 1 where the swisstopo relief marks rock (for the size of the blocks below it) */
  rock?: Uint8Array | null;
}

/**
 * Trees of one tile, step by step (yields now and then, so a large tile can be built over several
 * frames). Same world grid, keys and values at every zoom: the trees of a z13 tile are exactly the
 * trees of its z14 tiles whose key is below `cap` (up to the mask, which comes from the vector tile
 * of that zoom).
 */
export function* buildTreesSteps(b: TreeBuild): Generator<void, TreeInstances> {
  const { z, x: tx, y: ty, mask, n } = b;
  const extent = b.extent ?? 4096;
  const cap = b.cap ?? 1;
  const nb = b.buckets ?? BUCKETS;
  const veg = b.veg ?? null;
  const tileM = M_PER_MERC / 2 ** z; // tile edge in metres
  const room = roomField(mask, n, tileM / n);
  const roomAt = (u: number, v: number) =>
    room ? room[Math.floor(v * n) * n + Math.floor(u * n)] : FREE_R;
  const rows: number[][] = [];
  const push = (row: number[]) => rows.push(row);
  const noPhoto = [-1, -1, -1];
  let work = 0;
  const grid = function* (
    step: number,
    salt: number,
    keySalt: number,
    visit: (u: number, v: number, gx: number, gy: number, key: number) => void,
  ): Generator<void> {
    // global grid cells covering this tile (world metres from the tile grid origin)
    const gx0 = Math.floor((tx * tileM) / step) - 1;
    const gy0 = Math.floor((ty * tileM) / step) - 1;
    const gx1 = Math.ceil(((tx + 1) * tileM) / step) + 1;
    const gy1 = Math.ceil(((ty + 1) * tileM) / step) + 1;
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = hash01(gx, gy, keySalt);
        if (key >= cap) continue;
        // jitter within 80 % of the cell: no regular rows
        const wx = (gx + 0.1 + 0.8 * hash01(gx, gy, salt)) * step;
        const wy = (gy + 0.1 + 0.8 * hash01(gx, gy, salt + 1)) * step;
        const u = wx / tileM - tx;
        const v = wy / tileM - ty;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        visit(u, v, gx, gy, key);
      }
      work += gx1 - gx0;
      if (work > 60000) {
        work = 0;
        yield;
      }
    }
  };
  const kinds: AreaKind[] = ["forest", "loose", "scrub"];
  for (const kind of kinds) {
    const code = MASK_CODE[kind];
    const salt = code * 7;
    yield* grid(SPACING_M[kind], salt, salt + 9, (u, v, gx, gy, key) => {
      const m = mask[Math.floor(v * n) * n + Math.floor(u * n)];
      if (KIND_OF_CODE[m] !== kind) return;
      const r = roomAt(u, v);
      if (r < MIN_ROOM_M) return;
      const seed = hash01(gx, gy, salt + 2);
      const [h0, h1] = HEIGHT[KIND_INDEX[kind]];
      let height = h0 + (h1 - h0) * hash01(gx, gy, salt + 3);
      let k = KIND_INDEX[kind];
      let mix = -1;
      let photo = noPhoto;
      const c = veg?.(u, v);
      if (c) {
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
      push([u, v, height, seed, k, mix, ...photo, key, r]);
    });
  }
  // rock blocks in scree (swisstopo relief mask), larger below rock faces
  let rockDist: Float32Array | null | undefined;
  for (let i = 0; i < mask.length && rockDist === undefined; i++)
    if (mask[i] === MASK_SCREE)
      rockDist = b.rock
        ? roomField(
            b.rock.map((v) => (v ? MASK_BLOCK : 0)),
            n,
            tileM / n,
          )
        : null;
  if (rockDist !== undefined)
    yield* grid(BLOCK_SPACING_M, 81, 89, (u, v, gx, gy, key) => {
      const cell = Math.floor(v * n) * n + Math.floor(u * n);
      if (mask[cell] !== MASK_SCREE || hash01(gx, gy, 83) > BLOCK_SHARE) return;
      const size = blockSize(hash01(gx, gy, 84), rockDist ? rockDist[cell] : FREE_R);
      push([u, v, size, hash01(gx, gy, 85), KIND_INDEX.block, -1, ...noPhoto, key, FREE_R]);
    });
  // outside the forest polygons: field trees, hedges and riverside wood where both LFI data sets
  // show a stand (mix map covers all stands; the height model alone has edges on rock faces)
  if (veg)
    yield* grid(OUTSIDE_SPACING_M, 61, 69, (u, v, gx, gy, key) => {
      if (mask[Math.floor(v * n) * n + Math.floor(u * n)] !== MASK_NONE) return;
      const c = veg(u, v);
      if (!c || c.mix < 0 || c.height < OUTSIDE_MIN_H || c.cover < OUTSIDE_MIN_COVER) return;
      const r = roomAt(u, v);
      if (r < MIN_ROOM_M) return;
      const jitter = 0.82 + 0.18 * hash01(gx, gy, 64);
      push([
        u,
        v,
        Math.min(45, c.height * jitter),
        hash01(gx, gy, 63),
        KIND_INDEX.single,
        c.mix,
        ...(c.photo ?? noPhoto),
        key,
        r,
      ]);
    });
  for (const p of b.singles ?? []) {
    const u = p.x / extent;
    const v = p.y / extent;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
    const key = hash01(Math.round(p.x), Math.round(p.y), 98);
    if (key >= cap) continue;
    if (mask[Math.floor(v * n) * n + Math.floor(u * n)] === MASK_BLOCK) continue;
    const r = roomAt(u, v);
    const seed = hash01(Math.round(p.x), Math.round(p.y), 99);
    const [h0, h1] = HEIGHT[3];
    let height = h0 + (h1 - h0) * seed;
    let mix = -1;
    let photo = noPhoto;
    const c = veg?.(u, v);
    if (c) {
      mix = c.mix;
      if (c.photo) photo = c.photo;
      if (c.height >= 3) height = Math.min(40, c.height);
    }
    push([u, v, height, seed, 3, mix, ...photo, key, Math.max(r, MIN_ROOM_M)]);
  }
  // by square, inside a square in random order (fixed per tree): a prefix is an even thinning
  const sq = rows.map(
    (r) => Math.min(nb - 1, Math.floor(r[1] * nb)) * nb + Math.min(nb - 1, Math.floor(r[0] * nb)),
  );
  const order = rows.map((_, i) => i).sort((a, b) => sq[a] - sq[b] || rows[a][9] - rows[b][9]);
  const data = new Float32Array(rows.length * FLOATS_PER_TREE);
  const buckets = new Uint32Array(nb * nb + 1);
  for (const q of sq) buckets[q + 1]++;
  for (let i = 1; i < buckets.length; i++) buckets[i] += buckets[i - 1];
  order.forEach((r, i) => data.set(rows[r], i * FLOATS_PER_TREE));
  return { data, count: rows.length, buckets };
}

/** {@link buildTreesSteps} in one go. */
export function buildTrees(b: TreeBuild): TreeInstances {
  const it = buildTreesSteps(b);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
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
  return buildTrees({ z: TREE_ZOOM, x: tx, y: ty, mask, n, singles, extent, veg: vegLookup(veg) });
}

/** Number of trees of square `q` whose key is below `share` (keys rise inside a square). */
export function countBelow(t: TreeInstances, q: number, share: number): number {
  const s0 = t.buckets[q];
  let lo = s0;
  let hi = t.buckets[q + 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t.data[mid * FLOATS_PER_TREE + 9] < share) lo = mid + 1;
    else hi = mid;
  }
  return lo - s0;
}

/** A feature of a source vector tile (MapLibre or {@link readMvt}): type, properties, geometry. */
export interface SrcFeature {
  type: number;
  properties: Record<string, unknown>;
  geometry: readonly (readonly Pt[])[];
  extent: number;
}
/** Features of one source vector tile, by what the trees need. */
export interface SrcTile {
  z: number;
  x: number;
  y: number;
  area: SrcFeature[];
  water: SrcFeature[];
  building: SrcFeature[];
  lines: SrcFeature[];
  pts: SrcFeature[];
  /** swisstopo relief `hillshade` polygons with `mask` rock / scree (optional) */
  relief?: SrcFeature[];
}
/** vector tile layers read for the trees */
export const TREE_LAYERS = ["landcover", "landcover_pt", "transportation", "water", "building"];

/** roads and paths keep an aisle through the forest (half width in m) */
export const AISLE_M: Record<string, number> = {
  motorway: 14,
  trunk: 12,
  primary: 9,
  secondary: 8,
  tertiary: 6,
  minor: 5,
  service: 4,
  track: 3.5,
  path: 2.5,
  footway: 2.5,
  trail: 2,
  rail: 6,
};
/** typical crown radius (m) added to the aisles along paths and roads */
const CROWN_M = 3;
/** margin around water areas (stem never at the waterline, m) and buildings (m) – Nr. 97 */
export const WATER_MARGIN_M = 1.5;
export const BUILDING_MARGIN_M = 1;

/**
 * Mask of a tree tile (zoom z, n × n cells) from the features of the source tiles that cover it:
 * forest/wood kinds, aisles along roads and paths, and blocked cells (water areas and buildings
 * with a margin – never a tree there, and the room field keeps crowns off them). Single trees
 * (tile coordinates 0…4096 of the tree tile) are returned and take their spot.
 */
export function buildTreeMask(
  sources: readonly SrcTile[],
  z: number,
  x: number,
  y: number,
  n: number,
): { mask: Uint8Array; singles: Pt[]; rock: Uint8Array | null } {
  const mask = new Uint8Array(n * n);
  let rock: Uint8Array | null = null;
  const tileM =
    (EARTH_CIRC * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))))) /
    2 ** z;
  const singles: Pt[] = [];
  const geomOf = (src: SrcTile, f: SrcFeature) =>
    f.geometry.map((r) => r.map((p) => toLevelTile(p, src.z, src.x, src.y, f.extent, z, x, y)));
  // scree first: a wood area on it wins
  for (const src of sources)
    for (const f of src.relief ?? []) {
      if (f.type !== 3) continue;
      if (f.properties.mask === "scree") rasterizeRings(mask, n, geomOf(src, f), 4096, MASK_SCREE);
      else if (f.properties.mask === "rock")
        rasterizeRings((rock ??= new Uint8Array(n * n)), n, geomOf(src, f), 4096, 1);
    }
  for (const src of sources)
    for (const f of src.area) {
      const kind = AREA_KIND[String(f.properties.subclass)];
      if (!kind || f.type !== 3) continue;
      rasterizeRings(mask, n, geomOf(src, f), 4096, MASK_CODE[kind]);
    }
  for (const src of sources)
    for (const f of src.lines) {
      // signed hiking trails get a wider lane, so the route stays visible from above
      const half = f.properties.sac_scale
        ? Math.max(5, AISLE_M[String(f.properties.class)] ?? 0)
        : AISLE_M[String(f.properties.class)];
      if (!half || f.type !== 2 || f.properties.brunnel === "tunnel") continue;
      // aisle plus a crown radius, so the path stays visible between the trees
      const cells = ((half + CROWN_M) / tileM) * n;
      for (const line of geomOf(src, f)) clearLine(mask, n, line, 4096, cells, MASK_AISLE);
    }
  for (const src of sources)
    for (const f of src.pts) {
      if (f.properties.class !== "tree") continue;
      for (const ring of geomOf(src, f)) for (const p of ring) singles.push(p);
    }
  // a swisstopo single tree takes its spot: no second tree from the height model next to it
  const spot = (6 / tileM) * n;
  for (const p of singles) {
    const cx = (p.x / 4096) * n;
    const cy = (p.y / 4096) * n;
    for (let j = Math.floor(cy - spot); j <= Math.ceil(cy + spot); j++)
      for (let i = Math.floor(cx - spot); i <= Math.ceil(cx + spot); i++)
        if (i >= 0 && j >= 0 && i < n && j < n && mask[j * n + i] === MASK_NONE)
          mask[j * n + i] = MASK_AISLE;
  }
  // water areas and buildings last: they win over every wood area, with a margin along the edge
  const block = (fs: SrcFeature[], src: SrcTile, marginM: number) => {
    for (const f of fs) {
      if (f.type !== 3 || f.properties.class === "underground") continue;
      const rings = geomOf(src, f);
      rasterizeRings(mask, n, rings, 4096, MASK_BLOCK);
      const cells = Math.max(0.5, (marginM / tileM) * n);
      for (const r of rings) clearLine(mask, n, r, 4096, cells, MASK_BLOCK);
    }
  };
  for (const src of sources) {
    block(src.water, src, WATER_MARGIN_M);
    block(src.building, src, BUILDING_MARGIN_M);
  }
  return { mask, singles, rock };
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

/** Point of a source tile (z/x/y, 0…extent) in the tile (tz, tx, ty) of any zoom, extent 4096. */
export function toLevelTile(
  p: Pt,
  z: number,
  sx: number,
  sy: number,
  extent: number,
  tz: number,
  tx: number,
  ty: number,
): Pt {
  const f = 2 ** (tz - z);
  return {
    x: ((sx + p.x / extent) * f - tx) * 4096,
    y: ((sy + p.y / extent) * f - ty) * 4096,
  };
}

/**
 * Loaded vector tiles ("z/x/y") that together cover the tile (tz, tx, ty) of any zoom: the tile
 * itself, all of its finer children (up to `maxZ`), or the nearest loaded ancestor down to `minZ`.
 */
export function coverForLevel(
  tz: number,
  tx: number,
  ty: number,
  loaded: ReadonlySet<string>,
  minZ: number,
  maxZ = 16,
): string[] | null {
  const own = `${tz}/${tx}/${ty}`;
  if (loaded.has(own)) return [own];
  const children = (z: number, x: number, y: number): string[] | null => {
    if (z >= maxZ) return null;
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
  const fine = children(tz, tx, ty);
  if (fine) return fine;
  for (let z = tz - 1; z >= minZ; z--) {
    const id = `${z}/${tx >> (tz - z)}/${ty >> (tz - z)}`;
    if (loaded.has(id)) return [id];
  }
  return null;
}

/* ---------- Levels of detail to the horizon (DECISIONS Nr. 97) ---------- */

/**
 * Tree tiles exist on three zooms: z14 (all trees, near), z13 and z12 (only the trees whose key
 * is below the cap: the same trees, thinned for the distance). A coarse tile is never a different
 * forest, only fewer of the same trees, so switching levels changes nothing on screen.
 */
export const TREE_LEVELS = [12, 13, 14] as const;
export type TreeLevel = (typeof TREE_LEVELS)[number];
export const LEVEL_CAP: Record<TreeLevel, number> = { 12: 0.05, 13: 0.2, 14: 1 };
export const LEVEL_BUCKETS: Record<TreeLevel, number> = { 12: 8, 13: 8, 14: BUCKETS };
/** grid spacing (m) of closed forest: the reference for the screen density */
export const REF_SPACING_M = SPACING_M.forest;
/** wanted distance between drawn trees on screen (px): far trees are thinned to this */
export const SCREEN_SPACING_PX = 7;
/** trees end at this camera distance (m), fading out from {@link FAR_FADE_M} */
export const FAR_END_M = 14000;
export const FAR_FADE_M = 10000;

/** Distance (m) up to which all trees are drawn, for a focal length of `focalPx` px. */
export const fullDensityM = (focalPx: number): number =>
  (REF_SPACING_M * focalPx) / SCREEN_SPACING_PX;

/**
 * Share of the trees drawn at camera distance `d` (m): all up to {@link fullDensityM}, then
 * falling with the square of the distance (the same number of trees per screen area), ending
 * softly between {@link FAR_FADE_M} and {@link FAR_END_M}. Same formula as the shader.
 */
export function keepAt(d: number, focalPx: number): number {
  const d1 = fullDensityM(focalPx);
  const k = Math.min(1, (d1 / Math.max(d, 1)) ** 2);
  const t = Math.max(0, Math.min(1, (d - FAR_FADE_M) / (FAR_END_M - FAR_FADE_M)));
  return k * (1 - t * t * (3 - 2 * t));
}

/**
 * Camera distance (m) beyond which a level is enough: z14 is needed while more trees are kept than
 * z13 holds, z13 while more than z12 holds, z12 to the end.
 */
export function levelReachM(level: TreeLevel, focalPx: number): number {
  if (level === 12) return FAR_END_M;
  const next = LEVEL_CAP[(level - 1) as TreeLevel];
  return fullDensityM(focalPx) / Math.sqrt(next);
}

/** Camera position: Mercator x, y (0…1) and altitude (m). */
export interface CamPos {
  x: number;
  y: number;
  alt: number;
}

/**
 * Camera of a MapLibre view (Mercator projection, no padding): it looks at the centre (mx, my at
 * elevation `elev` m) from `distM` metres away, tilted by `pitch`, turned by `bearing` (degrees).
 */
export function cameraOf(
  mx: number,
  my: number,
  elev: number,
  distM: number,
  pitch: number,
  bearing: number,
  lat: number,
): CamPos {
  const p = (pitch * Math.PI) / 180;
  const b = (bearing * Math.PI) / 180;
  const mPerMerc = EARTH_CIRC * Math.cos((lat * Math.PI) / 180);
  const h = (distM * Math.sin(p)) / mPerMerc;
  return { x: mx - Math.sin(b) * h, y: my + Math.cos(b) * h, alt: elev + distM * Math.cos(p) };
}

/**
 * Cameras of the same view zoomed by `k` levels (k > 0 in, k < 0 out): MapLibre keeps centre,
 * pitch and bearing and halves the camera distance per level.
 */
export function zoomedCamera(cam: CamPos, mx: number, my: number, elev: number, k: number): CamPos {
  const s = 2 ** -k;
  return { x: mx + (cam.x - mx) * s, y: my + (cam.y - my) * s, alt: elev + (cam.alt - elev) * s };
}

/** Tiles of zoom `z` whose area lies within `radiusM` (ground) of the point (Mercator x, y). */
export function tilesAroundZ(
  z: number,
  mx: number,
  my: number,
  radiusM: number,
): [number, number][] {
  const n = 2 ** z;
  const r = radiusM / M_PER_MERC;
  const out: [number, number][] = [];
  const x0 = Math.floor((mx - r) * n);
  const x1 = Math.floor((mx + r) * n);
  const y0 = Math.floor((my - r) * n);
  const y1 = Math.floor((my + r) * n);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const nx = Math.max(x / n, Math.min((x + 1) / n, mx));
      const ny = Math.max(y / n, Math.min((y + 1) / n, my));
      if (Math.hypot(nx - mx, ny - my) <= r) out.push([x, y]);
    }
  return out;
}

/**
 * Tree mesh: crown as a lathe (`rings` × `sides` plus top point and bottom centre, so the crown is
 * closed below) and optionally a trunk (`trunkSides` × 2). Per vertex: t (0…1 along the part),
 * angle (rad), part (0 crown, 1 trunk, 2 bottom centre). The shader shapes it per species.
 */
export function treeMesh(
  sides: number,
  rings: readonly number[],
  trunkSides = 0,
): { verts: Float32Array; index: Uint16Array } {
  const v: number[] = [];
  for (const t of rings) for (let s = 0; s < sides; s++) v.push(t, (s / sides) * Math.PI * 2, 0);
  const top = v.length / 3;
  v.push(1, 0, 0);
  const bottom = v.length / 3;
  v.push(0, 0, 2);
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
  for (let s = 0; s < sides; s++) idx.push(bottom, (s + 1) % sides, s);
  if (trunkSides > 0) {
    const t0 = v.length / 3;
    for (const t of [0, 1])
      for (let s = 0; s < trunkSides; s++) v.push(t, (s / trunkSides) * Math.PI * 2, 1);
    for (let s = 0; s < trunkSides; s++) {
      const a = t0 + s;
      const b = t0 + ((s + 1) % trunkSides);
      idx.push(a, b, b + trunkSides, a, b + trunkSides, a + trunkSides);
    }
  }
  return { verts: new Float32Array(v), index: new Uint16Array(idx) };
}

/**
 * Bare branch frame for winter as line segments (pairs of points x, y, z in units of the tree
 * height, then a type: 0 broadleaf, 1 larch). Broadleaf: trunk, four limbs forking twice into
 * twigs, spreading up and out like a lime or beech. Larch: straight stem with whorls of short,
 * slightly drooping branches, shorter towards the top. Fixed shape (own design, not data); the
 * shader turns, stretches and sizes it per tree.
 */
export function branchFrame(): Float32Array {
  const out: number[] = [];
  const seg = (a: number[], b: number[], type: number) => out.push(...a, type, ...b, type);
  // broadleaf
  const rnd = (i: number) => hash01(i, 7, 311);
  const trunkTop = [0, 0, 0.36];
  seg([0, 0, 0], trunkTop, 0);
  const grow = (
    from: number[],
    ang: number,
    lean: number,
    len: number,
    depth: number,
    id: number,
  ) => {
    const to = [
      from[0] + Math.cos(ang) * Math.sin(lean) * len,
      from[1] + Math.sin(ang) * Math.sin(lean) * len,
      from[2] + Math.cos(lean) * len,
    ];
    seg(from, to, 0);
    if (depth === 0) return;
    for (let k = 0; k < 2; k++) {
      const da = (k ? 1 : -1) * (0.45 + 0.35 * rnd(id * 3 + k));
      grow(
        to,
        ang + da,
        Math.min(1.35, lean + 0.25 + 0.2 * rnd(id * 5 + k)),
        len * 0.62,
        depth - 1,
        id * 4 + k + 1,
      );
    }
  };
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + 0.6 * rnd(i);
    const start = [0, 0, 0.3 + 0.08 * rnd(i + 10)];
    grow(start, ang, 0.45 + 0.25 * rnd(i + 20), 0.34, 2, i + 1);
  }
  // larch
  seg([0, 0, 0], [0, 0, 0.55], 1);
  seg([0, 0, 0.55], [0, 0, 1], 1);
  for (let w = 0; w < 8; w++) {
    const z = 0.14 + (w / 8) * 0.8;
    const len = 0.2 * (1 - (z - 0.1) / 0.95) + 0.03;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + w * 1.1;
      seg([0, 0, z], [Math.cos(a) * len, Math.sin(a) * len, z - 0.25 * len], 1);
    }
  }
  return new Float32Array(out);
}
