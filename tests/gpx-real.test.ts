import { describe, expect, it } from "vitest";
import { buildGpx } from "../src/logic/gpx";
import type { Route, TrackFeature } from "../src/types";

// node:fs without @types/node (tests only), as in overview.test.ts
type Fs = { readFileSync(p: string, enc: string): string };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const root = new URL("../", import.meta.url).pathname;
const read = (p: string) => fs.readFileSync(root + p, "utf8");

/** What a hiking watch receives: GPX of every real route, checked against the route's own numbers. */
const routes: Route[] = (() => {
  const raw = JSON.parse(read("data/routes.json"));
  return Array.isArray(raw) ? raw : raw.routes;
})();

function hav(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(s));
}

interface Pt {
  lon: number;
  lat: number;
  ele: number | null;
}
function points(gpx: string): Pt[][] {
  return gpx
    .split("<trkseg>")
    .slice(1)
    .map((seg) =>
      [
        ...seg.matchAll(
          /<trkpt lat="([-\d.]+)" lon="([-\d.]+)"(?:\/>|><ele>([-\d.]+)<\/ele><\/trkpt>)/g,
        ),
      ].map((m) => ({ lat: +m[1], lon: +m[2], ele: m[3] == null ? null : +m[3] })),
    );
}

/**
 * Ascent of all track points, every rise counted. The heights are the profile samples every 20 m
 * (points between them are interpolated), so this is the pipeline's rule (Nr. 109).
 */
function ascent(pts: Pt[]): number {
  let up = 0;
  let ref: number | null = null;
  for (const p of pts) {
    if (p.ele == null) continue;
    if (ref != null && p.ele > ref) up += p.ele - ref;
    ref = p.ele;
  }
  return up;
}

describe("GPX export on the real routes (watch upload)", () => {
  const rows = routes
    .filter((r) => r.track)
    .map((r) => {
      const t = JSON.parse(read(r.track!));
      const feat = (t.type === "FeatureCollection" ? t.features[0] : t) as TrackFeature;
      const gpx = buildGpx(r, feat);
      const segs = points(gpx);
      return { r, gpx, segs, pts: segs.flat() };
    });

  it("covers the routes with tracks", () => {
    expect(rows.length).toBeGreaterThan(990);
  });

  it("every point is parsed, has an elevation, and the file stays small enough for watches", () => {
    for (const { gpx, pts } of rows) {
      expect(gpx.split("<trkpt").length - 1).toBe(pts.length);
      expect(pts.every((p) => p.ele != null)).toBe(true);
      expect(pts.length).toBeLessThan(10_000);
    }
  });

  it("starts at the route's start point", () => {
    for (const { r, pts } of rows) {
      if (!r.start) continue;
      expect(hav([pts[0].lon, pts[0].lat], [r.start.lon, r.start.lat])).toBeLessThan(300);
    }
  });

  it("length matches the route (out-and-back includes the way back)", () => {
    const off = rows.filter(({ r, segs }) => {
      if (!r.distance_km) return false;
      let len = 0;
      for (const s of segs)
        for (let i = 1; i < s.length; i++)
          len += hav([s[i - 1].lon, s[i - 1].lat], [s[i].lon, s[i].lat]);
      return Math.abs(len / 1000 / r.distance_km - 1) > 0.05;
    });
    expect(off.map(({ r }) => r.id)).toEqual([]);
  });

  it("ascent matches the route's ascent (within 5 %) for nearly all routes", () => {
    const off = rows.filter(
      ({ r, pts }) => (r.ascent_m ?? 0) > 100 && Math.abs(ascent(pts) / r.ascent_m! - 1) > 0.05,
    );
    expect(off.length).toBeLessThanOrEqual(3);
  });

  it("waypoints: start always; goal on one-way routes; turning point on out-and-back", () => {
    for (const { r, gpx } of rows) {
      expect(gpx).toContain("<name>Start: ");
      if (r.type === "one-way") expect(gpx).toContain("<name>Ziel: ");
      if (r.type === "out-and-back") expect(gpx).toContain("<name>Umkehrpunkt</name>");
    }
  });
});
