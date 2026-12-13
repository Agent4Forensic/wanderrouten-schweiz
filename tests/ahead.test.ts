import { describe, expect, it } from "vitest";
import { aheadUrls, tileZoom, type AheadLayer, type AheadView } from "../src/logic/ahead";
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
  });

  it("goes down to the finest level, next level first", () => {
    const urls = aheadUrls(view(), [VT, DEM], CH);
    expect(levels(urls, "v/")).toEqual([10, 11, 12, 13, 14]);
    expect(levels(urls, "d/")).toEqual([11, 12, 13, 14]);
    // the very first tile: one level in, where the centre is
    const [z, x, y] = parse(urls[0]);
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
    expect(aheadUrls(view({ pitch: 60 }), [VT, VT, DEM], CH).length).toBeLessThanOrEqual(800);
  });
});
