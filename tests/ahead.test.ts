import { describe, expect, it } from "vitest";
import {
  aheadUrls,
  MAX_AHEAD,
  MAX_AHEAD_TILTED,
  tiltedTiles,
  tileZoom,
  tileZoomAt,
  type AheadLayer,
  viewPlanes,
  type AheadView,
} from "../src/logic/ahead";
import { lonLatToTile } from "../src/logic/tiles";

const CH: [number, number, number, number] = [5.9, 45.78, 10.55, 47.85];
const VT: AheadLayer = { template: "v/{z}/{x}/{y}.pbf", tileSize: 512, maxzoom: 14 };
const DEM: AheadLayer = { template: "d/{z}/{x}/{y}.png", tileSize: 256, maxzoom: 14 };
const zermatt: [number, number] = [7.7491, 46.0207];
const view = (o: Partial<AheadView> = {}): AheadView => ({
  center: zermatt,
  focus: zermatt,
  zoom: 10,
  width: 1280,
  height: 800,
  pitch: 0,
  ...o,
});
const parse = (u: string) => u.split(/[/.]/).slice(1, 4).map(Number) as [number, number, number];
const levels = (urls: string[], prefix: string) =>
  [...new Set(urls.filter((u) => u.startsWith(prefix)).map((u) => parse(u)[0]))].sort(
    (a, b) => a - b,
  );

describe("loading ahead around the view", () => {
  it("uses the tile zoom MapLibre uses", () => {
    expect(tileZoom(10.7, 512)).toBe(10);
    expect(tileZoom(10.4, 256)).toBe(11);
    expect(tileZoom(10.6, 256)).toBe(12);
    // Nr. 96: finer levels (detail vector sources floor, relief shading 128 rounded)
    expect(tileZoom(10.7, 128, true)).toBe(12);
    expect(tileZoom(10.4, 128)).toBe(12);
    expect(tileZoom(10.6, 128)).toBe(13);
    expect(tileZoom(11.9, 256, true)).toBe(12);
  });

  it("plans the detail levels two levels finer than the map zoom (Nr. 96)", () => {
    const fine: AheadLayer = { ...VT, tileSize: 128, vector: true };
    const urls = aheadUrls(view({ zoom: 10.3 }), [fine], CH);
    // the view itself is level 12 (stored), zooming in needs 13 and 14
    expect(levels(urls, "v/")).toEqual([12, 13, 14]);
    expect(parse(urls[0])[0]).toBe(13);
    // from map zoom 12 on level 14 in and around the view; 13 only for zooming out to 11
    const at12 = aheadUrls(view({ zoom: 12.4 }), [fine], CH);
    expect(levels(at12, "v/")).toEqual([13, 14]);
    expect(parse(at12[0])[0]).toBe(14);
  });

  it("goes down to the finest level, next level first", () => {
    const urls = aheadUrls(view(), [VT, DEM], CH);
    expect(levels(urls, "v/")).toEqual([10, 11, 12, 13, 14]);
    expect(levels(urls, "d/")).toEqual([11, 12, 13, 14]);
    // the very first vector tile: one level in, where the centre is
    const [z, x, y] = parse(aheadUrls(view(), [VT], CH)[0]);
    expect(z).toBe(11);
    expect([x, y]).toEqual(lonLatToTile(...zermatt, 11));
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("stops at the finest level of the server", () => {
    const urls = aheadUrls(view({ zoom: 13.2 }), [VT, DEM], CH);
    expect(levels(urls, "v/")).toEqual([13, 14]);
    // relief images: 14 here, 13 one level out (above the stored 12)
    expect(levels(urls, "d/")).toEqual([13, 14]);
    // closer than the finest level: only the levels out (above the stored zoom 12)
    const close = aheadUrls(view({ zoom: 15 }), [VT, DEM], CH);
    expect(levels(close, "v/")).toEqual([13, 14]);
    expect(levels(close, "d/")).toEqual([14]);
    expect(aheadUrls(view({ zoom: 18 }), [VT, DEM], CH)).toEqual([]);
  });

  it("follows the mouse pointer when zooming there", () => {
    const focus: [number, number] = [7.85, 46.07];
    const urls = aheadUrls(view({ focus }), [VT], CH);
    const [fx, fy] = lonLatToTile(...focus, 14);
    const [cx, cy] = lonLatToTile(...zermatt, 14);
    expect(urls).toContain(`v/14/${fx}/${fy}.pbf`);
    expect(urls).toContain(`v/14/${cx}/${cy}.pbf`);
  });

  it("stays in Switzerland and below the cap", () => {
    const torino = aheadUrls(view({ center: [7.68, 45.07], focus: [7.68, 45.07] }), [VT, DEM], CH);
    expect(torino).toEqual([]);
    const capped = aheadUrls(view({ zoom: 8 }), [VT, DEM], CH, 50);
    expect(capped).toHaveLength(50);
    // a full stop costs a few hundred tiles at most (stored ones are skipped later)
    expect(aheadUrls(view(), [VT, VT, DEM], CH).length).toBeLessThanOrEqual(MAX_AHEAD);
    expect(aheadUrls(view({ pitch: 60 }), [VT, VT, DEM], CH).length).toBeLessThanOrEqual(
      MAX_AHEAD_TILTED,
    );
  });
});

const world = (lon: number, lat: number): [number, number] => {
  const r = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
};

describe("tilted 3D view (Nr. 94)", () => {
  it("wants finer tiles near the camera and coarser ones far away (as MapLibre)", () => {
    // camera distance 1, pitch 60°: the centre itself
    const p = (60 * Math.PI) / 180;
    const centre = tileZoomAt(12, Math.sin(p), Math.cos(p), 1);
    const near = tileZoomAt(12, 0.2, Math.cos(p), 1);
    const far = tileZoomAt(12, 3, Math.cos(p), 1);
    expect(near).toBeGreaterThan(centre + 1);
    expect(far).toBeLessThan(centre - 1);
    // looking straight down, the centre gets about the zoom of the map
    expect(tileZoomAt(12, 0, 1, 1)).toBeCloseTo(12.08, 1);
  });

  it("sees the screen from straight above, and more far away when tilted", () => {
    const [cx, cy] = world(...zermatt);
    const cam = { cx, cy, zoom: 12, pitch: 0, bearing: 0, width: 1024, height: 512 };
    const scale = 512 * 2 ** 12;
    const inside = (planes: ReturnType<typeof viewPlanes>, x: number, y: number) =>
      planes.every(([a, b, c, d]) => a * x + b * y + c * 0 + d >= 0);
    const flat = viewPlanes(cam);
    expect(inside(flat, cx, cy)).toBe(true);
    // half the screen is 512 px across and 256 px up and down
    expect(inside(flat, cx + 500 / scale, cy + 250 / scale)).toBe(true);
    expect(inside(flat, cx + 530 / scale, cy)).toBe(false);
    expect(inside(flat, cx, cy - 270 / scale)).toBe(false);
    // tilted towards north: far to the north is in view, the same distance south is not
    const t = viewPlanes({ ...cam, pitch: 60 });
    expect(inside(t, cx, cy - 1000 / scale)).toBe(true);
    expect(inside(t, cx, cy + 1500 / scale)).toBe(false);
  });

  it("counts a summit beside the camera as seen, as MapLibre's box test", () => {
    const [cx, cy] = world(...zermatt);
    const cam = { cx, cy, zoom: 15, pitch: 60, bearing: 0, width: 840, height: 695 };
    const flat = tiltedTiles(cam, DEM, { minzoom: 12 });
    const m = 3000 / (40_075_016.686 * Math.cos((zermatt[1] * Math.PI) / 180));
    const tall = tiltedTiles(cam, DEM, { minzoom: 12, raise: m });
    expect(tall.length).toBeGreaterThan(flat.length);
    const keys = new Set(tall.map((t) => t.join("/")));
    for (const t of flat) expect(keys.has(t.join("/"))).toBe(true);
  });

  it("covers the foreground one level finer than the centre", () => {
    const [cx, cy] = world(...zermatt);
    const tiles = tiltedTiles(
      { cx, cy, zoom: 12, pitch: 75, bearing: 0, width: 1280, height: 800 },
      VT,
    );
    const zs = tiles.map((t) => t[0]);
    const atCentre = tiles.find(
      ([z, x, y]) => x === Math.floor(cx * 2 ** z) && y === Math.floor(cy * 2 ** z),
    )!;
    expect(Math.max(...zs)).toBe(atCentre[0] + 1);
    expect(Math.min(...zs)).toBeLessThan(atCentre[0]);
    // nearest to the camera first: the finest level
    expect(tiles[0][0]).toBe(Math.max(...zs));
    // no tile overlaps another of the same set (a quadtree cut, as MapLibre)
    const keys = new Set(tiles.map((t) => t.join("/")));
    for (const [z, x, y] of tiles)
      for (let k = 1; k <= z; k++) expect(keys.has(`${z - k}/${x >> k}/${y >> k}`)).toBe(false);
  });

  it("loads ahead what MapLibre fetched from the network before (measured 13.12.2026)", () => {
    const L: AheadLayer[] = [VT, DEM];
    // window of the measurement 840 × 695, pitch 60; tiles that came from the network while zooming
    const grindelwald = aheadUrls(
      {
        center: [8.0414, 46.6242],
        focus: [8.0414, 46.6242],
        zoom: 10,
        width: 840,
        height: 695,
        pitch: 60,
        bearing: -15,
      },
      L,
      CH,
    );
    expect(grindelwald).toContain("v/14/8558/5791.pbf");
    const z = aheadUrls(
      {
        center: zermatt,
        focus: zermatt,
        zoom: 10,
        width: 840,
        height: 695,
        pitch: 60,
        bearing: -20,
      },
      L,
      CH,
    );
    expect(z).toContain("v/14/8542/5826.pbf");
    for (const t of ["d/13/4272/2918.png", "d/13/4273/2918.png", "d/13/4272/2919.png"])
      expect(z).toContain(t);
  });

  it("keeps the flat plan and only adds to it when tilted", () => {
    const flat = aheadUrls(view(), [VT, DEM], CH);
    const tilted = new Set(aheadUrls(view({ pitch: 60 }), [VT, DEM], CH));
    // the flat view of a tilted map is taken ×2 around the centre: the ×1.5 boxes are inside
    expect(flat.filter((u) => !tilted.has(u))).toEqual([]);
    // below 20° nothing changes
    expect(aheadUrls(view({ pitch: 15, bearing: 30 }), [VT, DEM], CH)).toEqual(flat);
  });
});
