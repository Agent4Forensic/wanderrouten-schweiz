import { describe, expect, it } from "vitest";
import {
  circleRing,
  distanceFromPlace,
  fmtLv95,
  haversineKm,
  mapGeoAdminUrl,
  wgs84ToLv95,
} from "../src/logic/geo";
import { mkRoute } from "./fixtures";

describe("geo", () => {
  it("LV95 of the Bern reference point", () => {
    const { E, N } = wgs84ToLv95(46.9511, 7.4386);
    expect(Math.abs(E - 2_600_000)).toBeLessThan(50);
    expect(Math.abs(N - 1_200_000)).toBeLessThan(50);
  });
  it("LV95 of the exact old Bern observatory (sexagesimal) within 2 m", () => {
    // 46°57'03.9" N, 7°26'19.1" E → 2'600'000 / 1'200'000 (swisstopo reference)
    const { E, N } = wgs84ToLv95(46 + 57 / 60 + 3.9 / 3600, 7 + 26 / 60 + 19.1 / 3600);
    expect(Math.abs(E - 2_600_000)).toBeLessThan(2);
    expect(Math.abs(N - 1_200_000)).toBeLessThan(2);
  });
  it("formats LV95 with Swiss apostrophes", () => {
    expect(fmtLv95(2600000.4)).toBe("2'600'000");
    expect(fmtLv95(1199999.6)).toBe("1'200'000");
  });
  it("haversine: Bern–Zürich ≈ 95 km, zero for same point", () => {
    const d = haversineKm(46.949, 7.43713, 47.38395, 8.53015);
    expect(d).toBeGreaterThan(93);
    expect(d).toBeLessThan(97);
    expect(haversineKm(46, 7, 46, 7)).toBe(0);
  });
  it("haversine: 1° latitude ≈ 111.2 km", () => {
    expect(haversineKm(46, 8, 47, 8)).toBeCloseTo(111.2, 0);
  });
  it("distanceFromPlace", () => {
    const r = mkRoute({ id: "x", start: { name: "Zürich HB", lat: 47.378, lon: 8.54 } });
    expect(distanceFromPlace(r, { lat: 47.38395, lon: 8.53015 })!).toBeLessThan(2);
    expect(distanceFromPlace(r, null)).toBeNull();
    expect(distanceFromPlace(mkRoute({ id: "y", start: null }), { lat: 46, lon: 7 })).toBeNull();
  });
  it("circleRing is closed and every vertex lies on the radius", () => {
    const ring = circleRing(46.949, 7.437, 20, 64);
    expect(ring).toHaveLength(65);
    expect(ring[0]).toEqual(ring[64]);
    for (const [lon, lat] of ring) expect(haversineKm(46.949, 7.437, lat, lon)).toBeCloseTo(20, 3);
  });
  it("map.geo.admin.ch link uses LV95", () => {
    const m = /center=(\d+),(\d+)&z=8/.exec(mapGeoAdminUrl(46.9511, 7.4386))!;
    expect(Math.abs(Number(m[1]) - 2_600_000)).toBeLessThan(50);
    expect(Math.abs(Number(m[2]) - 1_200_000)).toBeLessThan(50);
  });
});
