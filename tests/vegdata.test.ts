import { describe, expect, it } from "vitest";
import {
  BUCKETS,
  buildTileTrees,
  FLOATS_PER_TREE,
  keepShare,
  leafOn,
  MASK_AISLE,
  MASK_CODE,
  M_PER_MERC,
  speciesOf,
  tileFade,
  treeRadiusM,
  TREE_RADIUS_MAX,
  TREE_ZOOM,
  vegAt,
  vegTileFromBlock,
  VEG_NODATA,
  type VegTile,
} from "../src/logic/vegetation";

/** vegetation data of one tile, every cell the same (layout of pipeline/vegetation.py) */
const uniform = (
  mix: number,
  height: number | null,
  cover: number,
  photo: [number, number, number] = [60, 70, 50],
): VegTile => {
  const n = 8;
  return {
    n,
    mix: new Uint8Array(n * n).fill(mix),
    height: new Uint8Array(n * n).fill(height === null ? VEG_NODATA : Math.round(height * 4)),
    cover: new Uint8Array(n * n).fill(cover),
    photo: new Uint8Array(n * n * 3).map((_, i) => photo[i % 3]),
  };
};
const N = 64;
const forest = () => new Uint8Array(N * N).fill(MASK_CODE.forest);
const col = (t: { data: Float32Array; count: number }, k: number) =>
  Array.from({ length: t.count }, (_, i) => t.data[i * FLOATS_PER_TREE + k]);

describe("vegetation tiles: decoding the pipeline blocks", () => {
  it("cuts the z14 quarter out of the z13 block: data image and photo", () => {
    const cells = 4; // block 4 × 4 pixels, quarters of 2 × 2 cells
    const data = new Uint8Array(cells * cells * 4);
    const photo = new Uint8Array(cells * cells * 4);
    // quarter (1, 0), its cell (0, 1) = block pixel (2, 1)
    data.set([40, 80, 255, 255], (1 * cells + 2) * 4);
    photo.set([10, 20, 30, 255], (1 * cells + 2) * 4);
    const t = vegTileFromBlock(data, photo, cells, 1, 0);
    expect(t.n).toBe(2);
    const c = vegAt(t, 0.25, 0.75);
    expect(c.mix).toBeCloseTo(0.4);
    expect(c.height).toBe(20);
    expect(c.cover).toBe(1);
    expect(c.photo).toEqual([10 / 255, 20 / 255, 30 / 255]);
    // black photo pixels (JPEG: no photo there) and a missing photo give no colour
    expect(vegAt(t, 0.75, 0.25).photo).toBeNull();
    expect(vegAt(vegTileFromBlock(data, null, cells, 1, 0), 0.25, 0.75).photo).toBeNull();
  });
  it("no data stays no data", () => {
    const c = vegAt(uniform(VEG_NODATA, null, 0), 0.5, 0.5);
    expect(c.mix).toBe(-1);
    expect(c.height).toBe(-1);
  });
});

describe("trees from the LFI data", () => {
  const tileM = M_PER_MERC / 2 ** TREE_ZOOM;
  it("closed canopy keeps the full grid; tree height = canopy height", () => {
    const t = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 28, 255));
    expect(t.count).toBeGreaterThan(0.85 * (tileM / 9) ** 2);
    const h = col(t, 2);
    expect(Math.max(...h)).toBeLessThanOrEqual(28.01);
    expect(Math.min(...h)).toBeGreaterThan(28 * 0.8);
    expect(new Set(col(t, 5))).toEqual(new Set([Math.fround(0.3)]));
    expect(col(t, 6)[0]).toBeCloseTo(60 / 255);
  });
  it("gaps in the height model stay open, half cover thins the forest", () => {
    expect(buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 0.5, 0)).count).toBe(0);
    const full = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 25, 255)).count;
    const half = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 25, 128)).count;
    expect(half / full).toBeGreaterThan(0.45);
    expect(half / full).toBeLessThan(0.65);
  });
  it("low growth in the forest becomes a bush", () => {
    const t = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 2.5, 255));
    expect(new Set(col(t, 4))).toEqual(new Set([2]));
  });
  it("outside the forest only where both LFI data sets show a stand, never in an aisle", () => {
    const open = new Uint8Array(N * N);
    const stand = buildTileTrees(8557, 5788, open, N, [], 4096, uniform(50, 12, 255));
    expect(stand.count).toBeGreaterThan(0.85 * (tileM / 10) ** 2);
    expect(new Set(col(stand, 4))).toEqual(new Set([3]));
    // height model alone (no mix value, e.g. a rock face): nothing
    const rock = buildTileTrees(8557, 5788, open, N, [], 4096, uniform(VEG_NODATA, 12, 255));
    expect(rock.count).toBe(0);
    const aisle = new Uint8Array(N * N).fill(MASK_AISLE);
    expect(buildTileTrees(8557, 5788, aisle, N, [], 4096, uniform(50, 12, 255)).count).toBe(0);
  });
  it("without data the derivation of Nr. 84 stays", () => {
    const t = buildTileTrees(8557, 5788, forest(), N);
    expect(new Set(col(t, 5))).toEqual(new Set([-1]));
    expect(new Set(col(t, 6))).toEqual(new Set([-1]));
  });
  it("squares in random order: same trees, a prefix of a square is spread over the square", () => {
    const a = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 25, 255));
    const b = buildTileTrees(8557, 5788, forest(), N, [], 4096, uniform(30, 25, 255));
    expect(a.data).toEqual(b.data);
    expect(a.buckets.length).toBe(BUCKETS * BUCKETS + 1);
    expect(a.buckets[BUCKETS * BUCKETS]).toBe(a.count);
    const q = 5; // square (1, 1)
    const [s0, s1] = [a.buckets[q], a.buckets[q + 1]];
    expect(s1 - s0).toBeGreaterThan(100);
    const xs = col(a, 0).slice(s0, s1);
    const ys = col(a, 1).slice(s0, s1);
    for (const v of [xs, ys]) {
      expect(Math.min(...v)).toBeGreaterThanOrEqual(1 / BUCKETS);
      expect(Math.max(...v)).toBeLessThan(2 / BUCKETS);
      const pre = v.slice(0, Math.floor(v.length * 0.4));
      const mean = pre.reduce((s, x) => s + x, 0) / pre.length;
      expect(mean).toBeGreaterThan(1.4 / BUCKETS);
      expect(mean).toBeLessThan(1.6 / BUCKETS);
    }
  });
});

describe("species with the LFI mix map", () => {
  it("broadleaf share from the data; larches only among conifers, high up", () => {
    const n = 4000;
    const share = (e: number, mix: number, kind: string) =>
      Array.from({ length: n }, (_, i) => speciesOf(e, (i + 0.5) / n, mix)).filter(
        (s) => s === kind,
      ).length / n;
    expect(share(600, 0.8, "broadleaf")).toBeCloseTo(0.8, 2);
    expect(share(600, 0.1, "broadleaf")).toBeCloseTo(0.1, 2);
    expect(share(600, 0.1, "larch")).toBe(0);
    expect(share(1900, 0.05, "larch")).toBeGreaterThan(0.2);
    expect(share(1900, 0.05, "broadleaf")).toBeCloseTo(0.05, 2);
  });
});

describe("nothing pops while zooming", () => {
  it("radius glides with the zoom, no steps", () => {
    expect(treeRadiusM(14)).toBe(TREE_RADIUS_MAX);
    for (let z = 14; z < 16.5; z += 0.05)
      expect(Math.abs(treeRadiusM(z + 0.05) - treeRadiusM(z))).toBeLessThan(60);
    expect(treeRadiusM(16)).toBe(1000);
  });
  it("far trees thin smoothly, near ones all stay", () => {
    expect(keepShare(0)).toBe(1);
    expect(keepShare(500)).toBe(1);
    expect(keepShare(1600)).toBeCloseTo(0.35);
    expect(keepShare(3000)).toBeCloseTo(0.35);
    for (let d = 0; d < 2500; d += 20)
      expect(Math.abs(keepShare(d + 20) - keepShare(d))).toBeLessThan(0.03);
  });
  it("a new tile grows in over 0.7 s", () => {
    expect(tileFade(0)).toBe(0);
    expect(tileFade(350)).toBeCloseTo(0.5);
    expect(tileFade(700)).toBe(1);
  });
  it("summer photo colour only while broadleaf trees are green", () => {
    expect(leafOn(7)).toBe(1);
    expect(leafOn(1)).toBe(0);
    expect(leafOn(10)).toBeLessThan(0.5);
  });
});
