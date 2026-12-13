import { describe, expect, it } from "vitest";
import {
  circlePoints,
  discGrid,
  drawnHeightAt,
  FOOT_MARGIN_M,
  footDepthM,
  footRadiusM,
  meshHeightIn,
  MESH_SIZE,
  offsetPoint,
  TILE_EXTENT,
  type CoverageLike,
  type TileSampler,
} from "../src/logic/ground";
import {
  centerDrop,
  CROSS_SIDE_DEG,
  EYE_MIN_M,
  followEye,
  LOOK_DROP_MAX_M,
  LOOK_NEAR_M,
  nearPlaneZ,
  STAND_LEVEL_M,
  standBeside,
  sightBlocked,
  standOnTop,
} from "../src/logic/lookaround";
import { crossMesh } from "../src/logic/summit";

const CELL = TILE_EXTENT / MESH_SIZE;

/** a sharp summit: 100 m at the tile centre, falling 1 m per tile unit (cone) */
const cone: TileSampler = (x, y) => 100 - Math.hypot(x - 4096, y - 4096);
/** a plane rising to the east */
const plane: TileSampler = (x) => 0.01 * x;

describe("ground as MapLibre draws it (mesh triangles)", () => {
  it("is exact at the grid points and linear on a plane", () => {
    expect(meshHeightIn(cone, 4096, 4096)).toBeCloseTo(100, 9);
    expect(meshHeightIn(plane, 1234.5, 777)).toBeCloseTo(12.345, 9);
  });

  it("lies below the bilinear height between grid points of a summit", () => {
    // half a cell off the top: the drawn triangle is lower than the summit's own height there
    const u = 4096 + CELL / 2;
    const v = 4096 + CELL / 4;
    const drawn = meshHeightIn(cone, u, v);
    expect(drawn).toBeLessThan(cone(u, v, TILE_EXTENT));
    expect(drawn).toBeGreaterThan(100 - CELL);
  });

  it("splits each cell along the top-left → bottom-right diagonal (MapLibre's index order)", () => {
    // heights only at the cell's corners: TL 0, TR 10, BL 20, BR 30 (cell 0,0)
    const corners: TileSampler = (x, y) => {
      const i = Math.round(x / CELL);
      const j = Math.round(y / CELL);
      return [0, 10][Math.min(1, i)] + [0, 20][Math.min(1, j)];
    };
    // below the diagonal (fv > fu): triangle TL, BL, BR
    expect(meshHeightIn(corners, CELL * 0.2, CELL * 0.6)).toBeCloseTo(0.4 * 20 + 0.2 * 30, 9);
    // above it (fu > fv): triangle TL, BR, TR
    expect(meshHeightIn(corners, CELL * 0.6, CELL * 0.2)).toBeCloseTo(0.4 * 10 + 0.2 * 30, 9);
  });

  it("samples the finest drawn tile and knows tiles still without data", () => {
    const index: CoverageLike = {
      zooms: [15, 13],
      samplerPerTile: new Map<string, TileSampler | null>([
        ["0/13/1/1", () => 50],
        ["0/15/4/4", () => 80],
        ["0/15/5/4", null],
      ]),
    };
    const at = (tx: number, ty: number, z: number) => [(tx + 0.5) / 2 ** z, (ty + 0.5) / 2 ** z];
    const [x1, y1] = at(4, 4, 15);
    expect(drawnHeightAt(index, 1.5, x1, y1)).toEqual({ h: 120, z: 15, loaded: true });
    const [x2, y2] = at(5, 4, 15);
    expect(drawnHeightAt(index, 1, x2, y2)).toEqual({ h: 0, z: 15, loaded: false });
    const [x3, y3] = at(7, 7, 15);
    expect(drawnHeightAt(index, 1, x3, y3)).toEqual({ h: 50, z: 13, loaded: true });
    expect(drawnHeightAt(index, 1, 0.9, 0.9)).toBeNull();
  });
});

describe("foot of the summit cross", () => {
  it("samples a radius that covers the plinth, in steps", () => {
    const m = crossMesh();
    let r = 0;
    for (let i = 0; i < m.verts.length; i += 6)
      if (m.verts[i + 2] < 0.08) r = Math.max(r, Math.hypot(m.verts[i], m.verts[i + 1]));
    for (const size of [4, 13, 36, 101, 300]) {
      expect(footRadiusM(size)).toBeGreaterThanOrEqual(r * size);
      expect(footRadiusM(size)).toBeLessThan(2 * Math.max(1, r * size) + 1e-9);
    }
    expect(footRadiusM(4)).toBe(1);
    expect(footRadiusM(36)).toBe(8);
  });

  it("reaches below the lowest ground under the plinth", () => {
    expect(footDepthM(2040, 2032, 36)).toBeCloseTo(8 + FOOT_MARGIN_M + 0.72, 9);
    // flat ground: only the margin
    expect(footDepthM(500, 500, 4)).toBeCloseTo(FOOT_MARGIN_M + 0.08, 9);
    // unknown ground around: the margin, never negative
    expect(footDepthM(500, NaN, 4)).toBeGreaterThan(0);
  });

  it("places points on circles, grids and bearings in metres", () => {
    const [lon, lat] = [7.65, 46.65];
    for (const [plon, plat] of circlePoints(lon, lat, 10, 8)) {
      const d = Math.hypot((plon - lon) * Math.cos((lat * Math.PI) / 180), plat - lat) * 111_195;
      expect(d).toBeCloseTo(10, 6);
    }
    const g = discGrid(lon, lat, 40, 3);
    expect(g[0]).toEqual([lon, lat]);
    expect(g.length).toBeGreaterThan(500);
    for (const [plon, plat] of g) {
      const d = Math.hypot((plon - lon) * Math.cos((lat * Math.PI) / 180), plat - lat) * 111_195;
      expect(d).toBeLessThanOrEqual(40 + 1e-6);
    }
    const [elon, elat] = offsetPoint(lon, lat, 90, 4);
    expect(elat).toBeCloseTo(lat, 12);
    expect((elon - lon) * Math.cos((lat * Math.PI) / 180) * 111_195).toBeCloseTo(4, 6);
  });
});

describe("eye height: near plane, where to stand, following the ground", () => {
  it("puts the near plane 0.5 m ahead in MapLibre's units (pixels at the centre)", () => {
    // zoom 12.5 at 46.65°: ≈ 0.115 px per metre
    const z = nearPlaneZ(LOOK_NEAR_M, 12.5, 46.65);
    const ppm = (512 * 2 ** 12.5) / (40_075_016.686 * Math.cos((46.65 * Math.PI) / 180));
    expect(z).toBeCloseTo(0.5 * ppm, 9);
    expect(nearPlaneZ(1, 13.5, 46.65)).toBeCloseTo(2 * nearPlaneZ(1, 12.5, 46.65), 9);
  });

  it("keeps the centre plane at most the horizon view's depth below the eye", () => {
    expect(centerDrop(80)).toBeCloseTo(8000 * Math.cos((80 * Math.PI) / 180));
    expect(centerDrop(40)).toBe(LOOK_DROP_MAX_M);
    expect(centerDrop(60)).toBe(LOOK_DROP_MAX_M);
    expect(centerDrop(89.9)).toBe(30);
  });

  it("stands beside the cross on the high side, the cross a little right of the view", () => {
    const dirs = [0, 45, 90, 135, 180, 225, 270, 315];
    // a ridge east–west: north and south fall away
    const grounds = [90, 96, 100, 96, 90, 96, 100, 96];
    const r = standBeside(dirs, grounds, 0);
    expect([2, 6]).toContain(r.k);
    // from the place, the cross lies CROSS_SIDE_DEG right of the view
    const toCross = (dirs[r.k] + 180) % 360;
    expect((((toCross - r.view) % 360) + 360) % 360).toBeCloseTo(CROSS_SIDE_DEG, 9);
    // of the two high places the one that turns the view least
    expect(standBeside(dirs, grounds, 100).k).toBe(6);
    expect(standBeside(dirs, grounds, -80).k).toBe(2);
    // a place a little lower than the highest still counts
    const g2 = [100 - STAND_LEVEL_M / 2, 90, 100, 90, 90, 90, 90, 90];
    expect(standBeside(dirs, g2, 160).k).toBe(0);
    expect(standBeside(dirs, [null, null, null, null, null, null, null, null], 33)).toEqual({
      k: -1,
      view: 33,
    });
  });

  it("goes up to the drawn top only when it is clearly higher", () => {
    expect(standOnTop(2323, 2318)).toBe(true);
    expect(standOnTop(2318.5, 2318)).toBe(false);
    expect(standOnTop(null, 2318)).toBe(false);
    expect(standOnTop(2300, null)).toBe(true);
  });

  it("follows finer ground smoothly but never dips under it", () => {
    // ground fell by 2 m: the eye comes down over a few frames
    let eye = 101.7;
    for (let i = 0; i < 3; i++) eye = followEye(eye, 99.7, 98, 1 / 60);
    expect(eye).toBeLessThan(101.7);
    expect(eye).toBeGreaterThan(99.7);
    // ground rose above the eye: at once above it
    expect(followEye(101.7, 105.7, 104, 1 / 60)).toBeGreaterThanOrEqual(104 + EYE_MIN_M);
    // settled after a second
    let e = 101.7;
    for (let i = 0; i < 60; i++) e = followEye(e, 99.7, 98, 1 / 60);
    expect(e).toBeCloseTo(99.7, 1);
  });
});

describe("summit names behind mountains", () => {
  it("finds a ridge in the line of sight and ignores the ground at both ends", () => {
    // eye 2000 m, summit 2500 m 10 km away; a ridge of 2400 m at 4 km
    const ridge = (f: number) => (Math.abs(f - 0.4) < 0.02 ? 2400 : 1500);
    expect(sightBlocked(2000, 2500, 10_000, ridge)).toBe(true);
    // the same ridge 100 m lower: the line passes above it (2200 m there)
    expect(sightBlocked(2000, 2500, 10_000, (f) => ridge(f) - 300)).toBe(false);
    // the summit's own slope, right below the point, does not count
    expect(sightBlocked(2000, 2500, 10_000, (f) => (f > 0.999 ? 2600 : 1500))).toBe(false);
    // unknown ground hides nothing
    expect(sightBlocked(2000, 2500, 10_000, () => null)).toBe(false);
    expect(sightBlocked(2000, 2500, 0, () => 9999)).toBe(false);
  });
});
