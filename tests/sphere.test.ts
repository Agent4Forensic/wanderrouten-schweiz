import { describe, expect, it } from "vitest";
import {
  camTiles,
  SPHERE_BYTES,
  sphereBudget,
  sphereCameras,
  sphereTiles,
  TILE_BYTES,
  tileKeyOf,
  type SphereSource,
  type SphereView,
} from "../src/logic/sphere";
import { tileZoomAt } from "../src/logic/ahead";
import { behind } from "../src/map/occlusion";
import { emptyGeojson } from "../src/map/sphere";

const grindelwald: [number, number] = [8.0414, 46.6242];
const view = (o: Partial<SphereView> = {}): SphereView => ({
  center: grindelwald,
  zoom: 12.5,
  pitch: 60,
  bearing: -15,
  width: 1600,
  height: 1000,
  terrain: true,
  ...o,
});
const DETAIL: SphereSource = {
  id: "swissbase",
  tileSize: 256,
  round: false,
  minzoom: 0,
  maxzoom: 14,
  reparse: false,
};
const NAMES: SphereSource = { ...DETAIL, id: "names", tileSize: 512, reparse: true };
const HILL: SphereSource = { ...DETAIL, id: "hill", tileSize: 128, round: true, reparse: true };
const world = (lon: number, lat: number): [number, number] => {
  const r = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
};
const cam = (v: SphereView) => {
  const [cx, cy] = world(...v.center);
  return { cx, cy, zoom: v.zoom, pitch: v.pitch, bearing: v.bearing };
};
const keys = (l: { oz: number; z: number; x: number; y: number }[]) => new Set(l.map(tileKeyOf));

describe("sphere: tiles held in memory around the camera", () => {
  it("plans the current view, the whole turn and the levels in and out (3D)", () => {
    const g = sphereCameras(view());
    // near: the view, 2 × 8 pans, ±45°; then the rest of the turn, horizon and flat tilt
    expect(g[0]).toHaveLength(19);
    expect(g[1]).toHaveLength(7);
    const bearings = new Set(
      [...g[0], ...g[1]].map((c) => ((Math.round(c.bearing) % 360) + 360) % 360),
    );
    expect(bearings.size).toBe(8);
    expect(g[1].some((c) => c.pitch === 80)).toBe(true);
    // levels: +1/−1 (−1 also turned), then +2/−2
    expect(g[2].map((c) => c.zoom).sort()).toEqual([11.5, 11.5, 11.5, 11.5, 13.5]);
    expect(g[3].map((c) => c.zoom).sort()).toEqual([10.5, 14.5]);
  });

  it("2D: pans and levels only, no turning", () => {
    const g = sphereCameras(view({ pitch: 0, bearing: 0, terrain: false, zoom: 13 }));
    expect(g).toHaveLength(3);
    expect(g[0]).toHaveLength(17);
    expect(g[0].every((c) => c.bearing === 0 && c.pitch === 0)).toBe(true);
  });

  it("puts the tiles ahead of the motion first", () => {
    const v = view({ velocity: { dx: 800, dy: 0, bearing: 0, zoom: 0, pitch: 0 } });
    const g = sphereCameras(v);
    expect(g).toHaveLength(5);
    // ahead: 0.5, 1 and 2 s at 800 px/s to the right of the screen = east-ish (bearing −15°)
    const [cx] = world(...grindelwald);
    expect(g[0].map((c) => c.cx > cx)).toEqual([true, true, true]);
    expect(g[0][2].cx - cx).toBeGreaterThan(g[0][0].cx - cx);
    const tiles = sphereTiles(v, DETAIL, 50);
    const ahead = keys(g[0].flatMap((c) => camTiles(c, v, DETAIL)));
    // the first tiles of the plan are those of the views ahead (nearest of each first)
    expect(tiles.slice(0, 30).every((t) => ahead.has(tileKeyOf(t)))).toBe(true);
  });

  it("covers the current view first, then turns (each tile once)", () => {
    const v = view();
    const now = camTiles(cam(v), v, DETAIL);
    const all = sphereTiles(v, DETAIL, 100_000);
    expect(new Set(all.map(tileKeyOf)).size).toBe(all.length);
    const allKeys = keys(all);
    expect(now.every((t) => allKeys.has(tileKeyOf(t)))).toBe(true);
    // turned by 180°: other tiles, all in the plan
    const back = camTiles({ ...cam(v), bearing: v.bearing + 180 }, v, DETAIL);
    expect(back.filter((t) => !keys(now).has(tileKeyOf(t))).length).toBeGreaterThan(10);
    expect(back.every((t) => allKeys.has(tileKeyOf(t)))).toBe(true);
    // many more than one view, but bounded
    expect(all.length).toBeGreaterThan(now.length * 4);
    expect(all.length).toBeLessThan(3000);
  });

  it("keeps to the cap", () => {
    expect(sphereTiles(view(), HILL, 200)).toHaveLength(200);
  });

  it("names the levels as MapLibre keys them (finer than the source: drawn level)", () => {
    const v = view({ zoom: 15.2, pitch: 0, terrain: false, bearing: 0 });
    // names: tile z14 drawn at z15 (cut per level); detail: z14 stretched (drawn at 14)
    const n = camTiles(cam(v), v, NAMES);
    expect(n.every((t) => t.z === 14 && t.oz === 15)).toBe(true);
    const d = camTiles(cam(v), v, DETAIL);
    expect(d.every((t) => t.z === 14 && t.oz === 14)).toBe(true);
    // raster heights rounded: 15.2 + 2 → 17 → capped at 14, drawn at 17
    const h = camTiles(cam(v), v, HILL);
    expect(h.every((t) => t.z === 14 && t.oz === 17)).toBe(true);
  });

  it("stays inside the area", () => {
    const [x0, y0] = world(8.0, 46.65);
    const [x1, y1] = world(8.1, 46.6);
    const inside = sphereTiles(view(), DETAIL, 100_000, [x0, y0, x1, y1]);
    for (const t of inside) {
      const n = 2 ** t.z;
      expect((t.x + 1) / n).toBeGreaterThanOrEqual(x0);
      expect(t.x / n).toBeLessThanOrEqual(x1);
    }
    expect(inside.length).toBeLessThan(sphereTiles(view(), DETAIL, 100_000).length);
  });

  it("shares the memory cap by tile size and need", () => {
    const b = sphereBudget(
      [
        { id: "base", kind: "vector", weight: 37 },
        { id: "hill", kind: "dem", weight: 94 },
        { id: "names", kind: "light", weight: 19 },
        { id: "routes", kind: "tiny", weight: 19 },
      ],
      SPHERE_BYTES,
    );
    const bytes =
      b.base * TILE_BYTES.vector +
      b.hill * TILE_BYTES.dem +
      b.names * TILE_BYTES.light +
      b.routes * TILE_BYTES.tiny;
    expect(bytes).toBeLessThanOrEqual(SPHERE_BYTES);
    expect(bytes).toBeGreaterThan(SPHERE_BYTES * 0.99);
    // more height tiles than vector tiles (smaller, more needed), every source at least the minimum
    expect(b.hill).toBeGreaterThan(b.base);
    expect(sphereBudget([{ id: "x", kind: "light", weight: 0 }], 1e6, 60).x).toBe(60);
  });
});

describe("level of detail parameters (terrain: 5 levels, ratio 4)", () => {
  it("defaults to MapLibre's 9.314 / 3", () => {
    const p = (60 * Math.PI) / 180;
    expect(tileZoomAt(12, 3, Math.cos(p), 1)).toBe(
      tileZoomAt(12, 3, Math.cos(p), 1, 36.87, [9.314, 3]),
    );
    // fewer levels on screen: far tiles less coarse than with the default
    expect(tileZoomAt(12, 3, Math.cos(p), 1, 36.87, [5, 4])).toBeGreaterThan(
      tileZoomAt(12, 3, Math.cos(p), 1),
    );
  });
});

describe("relief is solid", () => {
  it("hides a point the view ray meets the relief before", () => {
    expect(behind(10_000, 6_000)).toBe(true);
    // the point itself is the first relief (summit, slope in view): seen
    expect(behind(10_000, 9_990)).toBe(false);
    expect(behind(10_000, 10_200)).toBe(false);
  });
});

describe("empty GeoJSON sources make no tiles", () => {
  const src = (data: unknown) =>
    ({ type: "geojson", tileSize: 512, loadTile: async () => undefined, _data: data }) as never;
  it("knows an empty source", () => {
    expect(emptyGeojson(src({ geojson: { type: "FeatureCollection", features: [] } }))).toBe(true);
    expect(emptyGeojson(src({ updateable: new Map() }))).toBe(true);
    expect(emptyGeojson(src({ geojson: { type: "Feature", geometry: null } }))).toBe(true);
  });
  it("leaves sources with data, from a URL or of another type alone", () => {
    expect(
      emptyGeojson(
        src({ geojson: { type: "FeatureCollection", features: [{ type: "Feature" }] } }),
      ),
    ).toBe(false);
    expect(emptyGeojson(src({ url: "data/lifts.json" }))).toBe(false);
    expect(emptyGeojson(src(undefined))).toBe(false);
    expect(
      emptyGeojson({
        type: "vector",
        tileSize: 512,
        loadTile: async () => undefined,
        _data: { geojson: { type: "FeatureCollection", features: [] } },
      } as never),
    ).toBe(false);
  });
});
