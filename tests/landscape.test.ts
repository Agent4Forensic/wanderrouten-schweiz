import { describe, expect, it } from "vitest";
import {
  areaLook,
  colorReliefExpression,
  groundColor,
  groundRamp,
  hexToRgb,
  landscapeMonth,
  monthLook,
  OPEN_SUMMER,
  seasonName,
  sunPosition,
} from "../src/logic/landscape";
import {
  buildTileTrees,
  clearLine,
  crownMesh,
  FLOATS_PER_TREE,
  hash01,
  M_PER_MERC,
  MASK_CODE,
  rasterizeRings,
  speciesOf,
  speciesShare,
  tilesAround,
  treeColors,
  treeRadiusM,
  TREE_ZOOM,
} from "../src/logic/vegetation";
import { createStyle } from "../src/map/basemap";
import { PAPER_LAYERS, REAL_LAYERS, landscapeLegendHtml, realLayers } from "../src/map/landscape";
import { DEFAULT_OVERLAYS } from "../src/map/overlays";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";

const lum = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const isGreen = (hex: string) => {
  const [r, g, b] = hexToRgb(hex);
  return g > r && g > b;
};

describe("season of the map from the season filter", () => {
  const dec = new Date(2026, 11, 12);
  it("uses today's month when it is chosen or nothing is chosen", () => {
    expect(landscapeMonth([], dec)).toBe(12);
    expect(landscapeMonth([12, 1, 2], dec)).toBe(12);
  });
  it("otherwise the middle of the chosen run, also across the year end", () => {
    expect(landscapeMonth([7], dec)).toBe(7);
    expect(landscapeMonth([6, 7, 8], dec)).toBe(7);
    expect(landscapeMonth([9, 10], dec)).toBe(9);
    expect(landscapeMonth([1, 2, 11], new Date(2026, 6, 1))).toBe(1); // run Nov–Feb? Nov, Jan, Feb: Jan–Feb longest
    expect(landscapeMonth([11, 12, 1], new Date(2026, 6, 1))).toBe(12);
  });
  it("ignores invalid months", () => {
    expect(landscapeMonth([0, 13, 3.5], dec)).toBe(12);
  });
  it("names the season", () => {
    expect([1, 4, 7, 10, 12].map(seasonName)).toEqual([
      "Winter",
      "Frühling",
      "Sommer",
      "Herbst",
      "Winter",
    ]);
  });
});

describe("ground colours by height and season", () => {
  it("summer ramp follows the SWISSIMAGE samples: green valleys, grey above 2500 m", () => {
    const jul = monthLook(7);
    expect(isGreen(rgb(groundColor(500, jul)))).toBe(true);
    expect(isGreen(rgb(groundColor(1500, jul)))).toBe(true);
    const high = rgb(groundColor(2700, jul));
    const [r, g, b] = hexToRgb(high);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(25); // greyish
    expect(OPEN_SUMMER.every(([h], i) => i === 0 || h > OPEN_SUMMER[i - 1][0])).toBe(true);
  });
  it("snow line moves with the month: white valleys of 1200 m in January, none at 2000 m in July", () => {
    expect(lum(rgb(groundColor(1300, monthLook(1))))).toBeGreaterThan(235);
    expect(lum(rgb(groundColor(2000, monthLook(7))))).toBeLessThan(180);
    expect(lum(rgb(groundColor(3600, monthLook(7))))).toBeGreaterThan(235);
    // Bern (540 m) stays snow-free in the typical January
    expect(lum(rgb(groundColor(540, monthLook(1))))).toBeLessThan(200);
  });
  it("snow line rises from winter to summer and falls in autumn", () => {
    const s = [1, 3, 5, 7, 9, 11].map((m) => monthLook(m).snow0);
    expect(s[0]).toBeLessThan(s[1]);
    expect(s[1]).toBeLessThan(s[2]);
    expect(s[2]).toBeLessThan(s[3]);
    expect(s[4]).toBeGreaterThan(s[5]);
    for (let m = 1; m <= 12; m++) expect(monthLook(m).snow1).toBeGreaterThan(monthLook(m).snow0);
  });
  it("autumn turns the alpine meadows tawny, spring leaves them straw-coloured", () => {
    const oct = hexToRgb(rgb(groundColor(1900, monthLook(10))));
    const jul = hexToRgb(rgb(groundColor(1900, monthLook(7))));
    expect(oct[0] - oct[2]).toBeGreaterThan(jul[0] - jul[2]); // warmer
    const apr = hexToRgb(rgb(groundColor(1400, monthLook(4))));
    expect(isGreen(rgb(groundColor(600, monthLook(4))))).toBe(true);
    expect(apr[0]).toBeGreaterThan(apr[1] - 15); // brownish, not lush green
  });
  it("ramp is sorted, contains the snow line and is a valid colour-relief expression", () => {
    for (let m = 1; m <= 12; m++) {
      const r = groundRamp(m);
      for (let i = 1; i < r.length; i++) expect(r[i][0]).toBeGreaterThan(r[i - 1][0]);
      expect(r.map(([h]) => h)).toContain(monthLook(m).snow0);
      expect(r.every(([, c]) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    }
    const e = colorReliefExpression(groundRamp(7));
    expect(e.slice(0, 3)).toEqual(["interpolate", ["linear"], ["elevation"]]);
  });
  it("forest is darker than meadow and frosted in winter (more transparent)", () => {
    expect(lum(areaLook(7).forest)).toBeLessThan(lum(rgb(groundColor(800, monthLook(7)))));
    expect(areaLook(1).forestOpacity).toBeLessThan(areaLook(7).forestOpacity);
    expect(lum(areaLook(1).scree)).toBeGreaterThan(lum(areaLook(7).scree));
  });
});

const rgb = (c: [number, number, number]) =>
  "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

describe("sun position for the shading", () => {
  it("noon altitude: ≈ 66.6° at midsummer, ≈ 19.8° at midwinter (46.8° N)", () => {
    expect(sunPosition(6, 12).altitude).toBeCloseTo(66.6, 0);
    expect(sunPosition(12, 12).altitude).toBeCloseTo(19.8, 0);
    expect(sunPosition(6, 12).azimuth).toBeCloseTo(180, 0);
  });
  it("afternoon sun stands in the south-west", () => {
    const s = sunPosition(7, 14);
    expect(s.azimuth).toBeGreaterThan(200);
    expect(s.azimuth).toBeLessThan(260);
  });
});

describe("style with the realistic terrain", () => {
  const style = createStyle(10);
  it("stays a valid MapLibre style and keeps the realistic layers right above the paper", () => {
    expect(validateStyleMin(style)).toEqual([]);
    const ids = style.layers.map((l) => l.id);
    expect(ids.slice(1, 1 + REAL_LAYERS.length)).toEqual(REAL_LAYERS);
    expect(ids.indexOf("real-rock")).toBeLessThan(ids.indexOf("relief"));
    expect(style.sources.swissrelief).toBeDefined();
  });
  it("colours the ground from the terrain model, not from an image", () => {
    const g = realLayers(10).find((l) => l.id === "real-ground")!;
    expect(g.type).toBe("color-relief");
    expect((g as { source: string }).source).toBe("hillshade");
    expect(Object.values(style.sources).filter((s) => s.type === "raster")).toHaveLength(2);
  });
  it("realistic on by default; trees are a separate switch; paper fills known", () => {
    expect(DEFAULT_OVERLAYS.realistic).toBe(true);
    expect(typeof DEFAULT_OVERLAYS.trees).toBe("boolean");
    expect(PAPER_LAYERS).toContain("plan-landcover");
  });
  it("legend names season, snow line as typical value and the data", () => {
    const html = landscapeLegendHtml(1);
    expect(html).toContain("Winter");
    expect(html).toContain("typischer Wert");
    expect(html).toContain("swisstopo");
  });
});

describe("3D trees: positions only from the map data", () => {
  const N = 64;
  const square = (x0: number, y0: number, x1: number, y1: number) => [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
      { x: x0, y: y0 },
    ],
  ];
  it("rasterises polygons with holes (even–odd)", () => {
    const m = new Uint8Array(N * N);
    rasterizeRings(m, N, [...square(0, 0, 4096, 4096), ...square(1024, 1024, 3072, 3072)], 4096, 1);
    expect(m[2 * N + 2]).toBe(1);
    expect(m[32 * N + 32]).toBe(0); // hole
    expect(m.reduce((a, v) => a + v, 0)).toBe(N * N - 32 * 32);
  });
  it("clears aisles along paths", () => {
    const m = new Uint8Array(N * N).fill(1);
    clearLine(
      m,
      N,
      [
        { x: 0, y: 2048 },
        { x: 4096, y: 2048 },
      ],
      4096,
      1.5,
    );
    expect(m[32 * N + 10]).toBe(0);
    expect(m[20 * N + 10]).toBe(1);
  });
  it("no forest, no trees; forest gives trees on a fixed world grid", () => {
    const empty = buildTileTrees(8557, 5788, new Uint8Array(N * N), N);
    expect(empty.count).toBe(0);
    const m = new Uint8Array(N * N).fill(MASK_CODE.forest);
    const t = buildTileTrees(8557, 5788, m, N);
    const tileM = M_PER_MERC / 2 ** TREE_ZOOM;
    // ≈ one tree per 9 m × 9 m
    expect(t.count).toBeGreaterThan(0.85 * (tileM / 9) ** 2);
    expect(t.count).toBeLessThan(1.15 * (tileM / 9) ** 2);
    expect(t.data.length).toBe(t.count * FLOATS_PER_TREE);
    // same input → same trees (no popping when the tile is built again)
    expect(buildTileTrees(8557, 5788, m, N).data).toEqual(t.data);
  });
  it("neighbouring tiles join without gaps or doubles", () => {
    const m = new Uint8Array(N * N).fill(MASK_CODE.forest);
    const a = buildTileTrees(100, 100, m, N);
    const b = buildTileTrees(101, 100, m, N);
    const tileM = M_PER_MERC / 2 ** TREE_ZOOM;
    // trees closest to the shared edge: gaps under one grid cell on both sides
    let maxA = 0;
    let minB = 1;
    for (let i = 0; i < a.count; i++) maxA = Math.max(maxA, a.data[i * FLOATS_PER_TREE]);
    for (let i = 0; i < b.count; i++) minB = Math.min(minB, b.data[i * FLOATS_PER_TREE]);
    expect((1 - maxA + minB) * tileM).toBeLessThan(9 * 1.9);
    expect(maxA).toBeLessThan(1);
    expect(minB).toBeGreaterThanOrEqual(0);
  });
  it("single trees stand exactly at their swisstopo point", () => {
    const t = buildTileTrees(1, 1, new Uint8Array(N * N), N, [{ x: 1024, y: 2048 }], 4096);
    expect(t.count).toBe(1);
    expect(Array.from(t.data.slice(0, 2))).toEqual([0.25, 0.5]);
    expect(t.data[4]).toBe(3);
  });
  it("tree heights by kind: forest taller than scrub", () => {
    const f = buildTileTrees(5, 5, new Uint8Array(N * N).fill(MASK_CODE.forest), N);
    const s = buildTileTrees(5, 5, new Uint8Array(N * N).fill(MASK_CODE.scrub), N);
    const max = (t: typeof f) =>
      Math.max(...Array.from({ length: t.count }, (_, i) => t.data[i * FLOATS_PER_TREE + 2]));
    expect(max(s)).toBeLessThanOrEqual(4.5);
    expect(max(f)).toBeGreaterThan(18);
  });
  it("hash is deterministic and spread", () => {
    expect(hash01(3, 4)).toBe(hash01(3, 4));
    const v = Array.from({ length: 1000 }, (_, i) => hash01(i, 7));
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});

describe("tree species by height belt (derivation)", () => {
  it("broadleaf low, conifers montane, larch near the tree line", () => {
    expect(speciesShare(500).broadleaf).toBeGreaterThan(0.5);
    expect(speciesShare(1500).conifer).toBeGreaterThan(0.7);
    expect(speciesShare(1900).larch).toBeGreaterThan(0.25);
    expect(speciesShare(600).larch).toBe(0);
    for (const e of [300, 1000, 1800, 2400]) {
      const s = speciesShare(e);
      expect(s.broadleaf + s.conifer + s.larch).toBeCloseTo(1, 6);
    }
    expect(speciesOf(500, 0.1)).toBe("broadleaf");
    expect(speciesOf(1900, 0.99)).toBe("conifer");
  });
  it("season colours: golden larches in October, bare broadleaf in winter, green in summer", () => {
    const oct = treeColors(10);
    expect(oct.larch[0]).toBeGreaterThan(oct.larch[2] + 0.3);
    expect(treeColors(1).bare).toBe(1);
    expect(treeColors(7).bare).toBe(0);
    const jul = treeColors(7).broadleaf;
    expect(jul[1]).toBeGreaterThan(jul[0]);
  });
});

describe("tree drawing range and mesh", () => {
  it("only from zoom 14, smaller radius closer in", () => {
    expect(treeRadiusM(13.9)).toBe(0);
    expect(treeRadiusM(14)).toBeGreaterThan(treeRadiusM(16));
  });
  it("tiles around a point are within the radius", () => {
    const mx = (8.04 + 180) / 360;
    const t = tilesAround(mx, 0.3533, 2000);
    expect(t.length).toBeGreaterThanOrEqual(4);
    expect(t.length).toBeLessThan(30);
  });
  it("crown mesh: rings × sides + top, indices in range", () => {
    const m = crownMesh(7, [0, 0.5]);
    expect(m.verts.length / 2).toBe(15);
    expect(m.index.length).toBe(7 * 6 + 7 * 3);
    expect(Math.max(...m.index)).toBe(14);
  });
});

describe("tree tiles from vector tiles of any zoom", () => {
  it("prefers the z14 tile, then all finer children, then the z13 parent", async () => {
    const { coverFor } = await import("../src/logic/vegetation");
    expect(coverFor(10, 20, new Set(["14/10/20", "13/5/10"]))).toEqual(["14/10/20"]);
    const kids = ["15/20/40", "15/21/40", "15/20/41", "15/21/41"];
    expect(coverFor(10, 20, new Set(kids))?.sort()).toEqual([...kids].sort());
    expect(coverFor(10, 20, new Set(kids.slice(0, 3)))).toBeNull();
    expect(coverFor(10, 20, new Set([...kids.slice(0, 3), "13/5/10"]))).toEqual(["13/5/10"]);
    expect(coverFor(10, 20, new Set(["12/2/5"]))).toBeNull();
  });
  it("maps points of a child or parent tile into the z14 tile", async () => {
    const { toTreeTile } = await import("../src/logic/vegetation");
    // z15 child (21, 41) = lower right quarter of z14 (10, 20)
    expect(toTreeTile({ x: 0, y: 0 }, 15, 21, 41, 4096, 10, 20)).toEqual({ x: 2048, y: 2048 });
    // z13 parent (5, 10): its centre is the lower right corner of z14 (10, 20)
    expect(toTreeTile({ x: 2048, y: 2048 }, 13, 5, 10, 4096, 10, 20)).toEqual({ x: 4096, y: 4096 });
  });
});
