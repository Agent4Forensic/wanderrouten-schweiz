import { describe, expect, it } from "vitest";
import { readMvt } from "../src/logic/mvt";
import {
  blockSize,
  branchFrame,
  buildTreeMask,
  buildTrees,
  cameraOf,
  countBelow,
  FAR_END_M,
  FLOATS_PER_TREE,
  FREE_R,
  fullDensityM,
  keepAt,
  KIND_INDEX,
  LEVEL_CAP,
  levelReachM,
  MASK_BLOCK,
  MASK_CODE,
  MASK_SCREE,
  MIN_ROOM_M,
  M_PER_MERC,
  roomField,
  treeMesh,
  vegLookupAbove,
  zoomedCamera,
  type SrcFeature,
  type SrcTile,
  type VegTile,
} from "../src/logic/vegetation";

/* ---- a tiny vector tile writer for the reader test ---- */
const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const field = (f: number, wire: number) => varint((f << 3) | wire);
const bytes = (f: number, b: number[]) => [...field(f, 2), ...varint(b.length), ...b];
const str = (f: number, s: string) => bytes(f, [...new TextEncoder().encode(s)]);
const zz = (n: number) => (n << 1) ^ (n >> 31);
const packed = (f: number, xs: number[]) => bytes(f, xs.flatMap(varint));
/** square ring polygon feature with tags */
const polygon = (x0: number, y0: number, s: number, tags: number[]) => {
  const geom = [
    (1 << 3) | 1,
    zz(x0),
    zz(y0),
    (3 << 3) | 2,
    zz(s),
    zz(0),
    zz(0),
    zz(s),
    zz(-s),
    zz(0),
    (1 << 3) | 7,
  ];
  return bytes(2, [...packed(2, tags), ...field(3, 0), ...varint(3), ...packed(4, geom)]);
};
function tile(): Uint8Array {
  const water = [
    ...str(1, "water"),
    ...polygon(100, 100, 50, [0, 0]),
    ...str(3, "class"),
    ...bytes(4, str(1, "lake")),
    ...field(5, 0),
    ...varint(4096),
    ...field(15, 0),
    ...varint(2),
  ];
  const other = [...str(1, "poi"), ...field(5, 0), ...varint(4096)];
  return new Uint8Array([...bytes(3, other), ...bytes(3, water)]);
}

describe("vector tile reader", () => {
  it("reads the asked layers: properties and polygon rings", () => {
    const t = readMvt(tile(), ["water", "building"]);
    expect(t.building).toEqual([]);
    expect(t.water).toHaveLength(1);
    const f = t.water[0];
    expect(f.type).toBe(3);
    expect(f.extent).toBe(4096);
    expect(f.properties).toEqual({ class: "lake" });
    expect(f.geometry[0]).toEqual([
      { x: 100, y: 100 },
      { x: 150, y: 100 },
      { x: 150, y: 150 },
      { x: 100, y: 150 },
      { x: 100, y: 100 },
    ]);
  });
});

/* ---- masks: no tree in water or on a building ---- */
const square = (x0: number, y0: number, s: number, props: Record<string, unknown>): SrcFeature => ({
  type: 3,
  properties: props,
  extent: 4096,
  geometry: [
    [
      { x: x0, y: y0 },
      { x: x0 + s, y: y0 },
      { x: x0 + s, y: y0 + s },
      { x: x0, y: y0 + s },
      { x: x0, y: y0 },
    ],
  ],
});
const src = (part: Partial<SrcTile>): SrcTile => ({
  z: 14,
  x: 8557,
  y: 5788,
  area: [],
  water: [],
  building: [],
  lines: [],
  pts: [],
  ...part,
});
const N = 128;

describe("trees stop at water and buildings (Nr. 97)", () => {
  const forest = square(0, 0, 4096, { subclass: "forest" });
  const lake = square(1024, 1024, 2048, { class: "lake" });
  const house = square(200, 3000, 300, {});
  const { mask } = buildTreeMask(
    [src({ area: [forest], water: [lake], building: [house] })],
    14,
    8557,
    5788,
    N,
  );
  const t = buildTrees({ z: 14, x: 8557, y: 5788, mask, n: N });
  const trees = Array.from({ length: t.count }, (_, i) =>
    t.data.slice(i * FLOATS_PER_TREE, (i + 1) * FLOATS_PER_TREE),
  );
  it("water and buildings win over the forest area", () => {
    expect(mask[64 * N + 64]).toBe(MASK_BLOCK);
    expect(mask[Math.floor((3150 / 4096) * N) * N + Math.floor((350 / 4096) * N)]).toBe(MASK_BLOCK);
    expect(mask[5 * N + 120]).toBe(MASK_CODE.forest);
  });
  it("no stem in the lake or the house, crowns kept off them", () => {
    const tileM = M_PER_MERC / 2 ** 14;
    expect(t.count).toBeGreaterThan(1000);
    for (const r of trees) {
      const [u, v, , , , , , , , , room] = r;
      const inLake = u > 0.25 && u < 0.75 && v > 0.25 && v < 0.75;
      const inHouse = u > 200 / 4096 && u < 500 / 4096 && v > 3000 / 4096 && v < 3300 / 4096;
      expect(inLake || inHouse).toBe(false);
      expect(room).toBeGreaterThanOrEqual(MIN_ROOM_M);
      // the crown radius never reaches the lake edge
      const dx = Math.max(0.25 - u, 0, u - 0.75) * tileM;
      const dy = Math.max(0.25 - v, 0, v - 0.75) * tileM;
      expect(room).toBeLessThanOrEqual(Math.hypot(dx, dy) + 0.01);
    }
    const free = trees.filter((r) => r[10] === FREE_R).length;
    expect(free).toBeGreaterThan(t.count / 4);
  });
  it("room field: distance to the nearest blocked cell", () => {
    const m = new Uint8Array(16 * 16);
    m[8 * 16 + 8] = MASK_BLOCK;
    const d = roomField(m, 16, 2)!;
    expect(d[8 * 16 + 8]).toBe(0);
    expect(d[8 * 16 + 12]).toBeCloseTo((4 - 0.75) * 2);
    expect(roomField(new Uint8Array(16), 4, 1)).toBeNull();
  });
});

describe("rock blocks in scree", () => {
  it("blocks only in the scree mask, larger below rock", () => {
    const scree = square(0, 0, 2048, { mask: "scree" });
    const rockF = square(2048, 0, 2048, { mask: "rock" });
    const { mask, rock } = buildTreeMask([src({ relief: [scree, rockF] })], 14, 8557, 5788, N);
    expect(mask[10 * N + 10]).toBe(MASK_SCREE);
    const t = buildTrees({ z: 14, x: 8557, y: 5788, mask, n: N, rock });
    expect(t.count).toBeGreaterThan(1000);
    const near: number[] = [];
    const far: number[] = [];
    for (let i = 0; i < t.count; i++) {
      const u = t.data[i * FLOATS_PER_TREE];
      expect(t.data[i * FLOATS_PER_TREE + 4]).toBe(KIND_INDEX.block);
      expect(u).toBeLessThan(0.5);
      (u > 0.48 ? near : u < 0.3 ? far : []).push(t.data[i * FLOATS_PER_TREE + 2]);
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(near)).toBeGreaterThan(mean(far) * 1.5);
    expect(blockSize(0, 999)).toBeCloseTo(0.35);
    expect(blockSize(1, 0)).toBeCloseTo(1.85 * 2.3);
  });
});

/* ---- levels: coarse tiles hold a prefix of the same trees ---- */
const uniformVeg = (): VegTile => {
  const n = 8;
  return {
    n,
    mix: new Uint8Array(n * n).fill(40),
    height: new Uint8Array(n * n).fill(25 * 4),
    cover: new Uint8Array(n * n).fill(255),
    photo: new Uint8Array(n * n * 3).fill(80),
  };
};

describe("levels of detail without popping", () => {
  it("the trees of a z13 tile are exactly the z14 trees with a key below the cap", () => {
    const full = new Uint8Array(N * N).fill(MASK_CODE.forest);
    const veg = uniformVeg();
    const z13 = buildTrees({
      z: 13,
      x: 4278,
      y: 2894,
      mask: full,
      n: N,
      cap: LEVEL_CAP[13],
      buckets: 8,
      veg: vegLookupAbove(13, 4278, 2894, () => veg),
    });
    // world position (m, 1 cm) of a tree
    const key = (d: Float32Array, i: number, z: number, x: number, y: number) =>
      `${Math.round(((d[i * FLOATS_PER_TREE] + x) / 2 ** z) * M_PER_MERC * 100)}/${Math.round(((d[i * FLOATS_PER_TREE + 1] + y) / 2 ** z) * M_PER_MERC * 100)}`;
    const fromZ13 = new Map<string, number>();
    for (let i = 0; i < z13.count; i++)
      fromZ13.set(key(z13.data, i, 13, 4278, 2894), z13.data[i * FLOATS_PER_TREE + 2]);
    let shared = 0;
    let below = 0;
    for (const [x, y] of [
      [8556, 5788],
      [8557, 5788],
      [8556, 5789],
      [8557, 5789],
    ]) {
      const z14 = buildTrees({
        z: 14,
        x,
        y,
        mask: full,
        n: N,
        veg: vegLookupAbove(14, x, y, () => veg),
      });
      for (let i = 0; i < z14.count; i++) {
        if (z14.data[i * FLOATS_PER_TREE + 9] >= LEVEL_CAP[13]) continue;
        below++;
        const h = fromZ13.get(key(z14.data, i, 14, x, y));
        if (h !== undefined) {
          shared++;
          expect(h).toBeCloseTo(z14.data[i * FLOATS_PER_TREE + 2], 4);
        }
      }
    }
    expect(below).toBeGreaterThan(1000);
    expect(shared / below).toBeGreaterThan(0.99);
    // the rest: positions rounded to 1 cm in float32 at both zooms
    expect(shared / z13.count).toBeGreaterThan(0.99);
  });
  it("keys rise inside a square: a count is a prefix", () => {
    const t = buildTrees({ z: 14, x: 1, y: 1, mask: new Uint8Array(N * N).fill(1), n: N });
    expect(countBelow(t, 5, 0)).toBe(0);
    expect(countBelow(t, 5, 1)).toBe(t.buckets[6] - t.buckets[5]);
    const half = countBelow(t, 5, 0.5);
    expect(half / (t.buckets[6] - t.buckets[5])).toBeGreaterThan(0.4);
    expect(half / (t.buckets[6] - t.buckets[5])).toBeLessThan(0.6);
  });
  it("same number of trees per screen area far away, a soft end", () => {
    const f = 900;
    const d1 = fullDensityM(f);
    expect(keepAt(d1 * 0.5, f)).toBe(1);
    expect(keepAt(2 * d1, f)).toBeCloseTo(0.25);
    expect(keepAt(FAR_END_M, f)).toBe(0);
    for (let d = 100; d < FAR_END_M; d += 50)
      expect(keepAt(d + 50, f)).toBeLessThanOrEqual(keepAt(d, f) + 1e-9);
    // a level reaches as far as the next coarser one holds fewer trees than wanted
    expect(keepAt(levelReachM(14, f), f)).toBeCloseTo(LEVEL_CAP[13]);
    expect(keepAt(levelReachM(13, f), f)).toBeCloseTo(LEVEL_CAP[12]);
    expect(levelReachM(12, f)).toBe(FAR_END_M);
  });
});

describe("camera of the view", () => {
  it("behind the centre, opposite the bearing; zooming in halves the distance", () => {
    const c = cameraOf(0.5, 0.5, 1000, 2000, 60, 0, 0);
    // bearing 0 looks north: camera south of the centre (larger y)
    expect(c.y).toBeGreaterThan(0.5);
    expect(c.x).toBeCloseTo(0.5);
    expect(c.alt).toBeCloseTo(1000 + 2000 * 0.5);
    const z = zoomedCamera(c, 0.5, 0.5, 1000, 1);
    expect(z.alt).toBeCloseTo(1000 + 500);
    expect(z.y - 0.5).toBeCloseTo((c.y - 0.5) / 2);
    const east = cameraOf(0.5, 0.5, 0, 1000, 45, 90, 0);
    expect(east.x).toBeLessThan(0.5);
  });
});

describe("tree shapes", () => {
  it("mesh: closed crown (top and bottom centre) and a trunk", () => {
    const m = treeMesh(8, [0, 0.5], 4);
    const parts = new Set<number>();
    for (let i = 2; i < m.verts.length; i += 3) parts.add(m.verts[i]);
    expect(parts).toEqual(new Set([0, 1, 2]));
    // 8 sides × 1 band × 2 + 8 top + 8 bottom + 4 × 2 trunk triangles
    expect(m.index.length / 3).toBe(16 + 8 + 8 + 8);
    expect(Math.max(...m.index)).toBe(m.verts.length / 3 - 1);
  });
  it("branch frames: line pairs, broadleaf and larch, within the tree", () => {
    const f = branchFrame();
    expect(f.length % 8).toBe(0);
    const types = new Set<number>();
    for (let i = 0; i < f.length; i += 4) {
      types.add(f[i + 3]);
      expect(f[i + 2]).toBeGreaterThanOrEqual(0);
      expect(f[i + 2]).toBeLessThanOrEqual(1.05);
      expect(Math.hypot(f[i], f[i + 1])).toBeLessThan(0.7);
    }
    expect(types).toEqual(new Set([0, 1]));
  });
});
