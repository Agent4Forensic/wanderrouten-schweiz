import { describe, expect, it } from "vitest";
import { buildGpx, GPX_ATTRIBUTION } from "../src/logic/gpx";
import type { TrackFeature } from "../src/types";
import { mkDetail, mkRoute } from "./fixtures";

const profile = {
  source: "swisstopo",
  retrieved: "2026-12-12",
  sample_step_m: 10,
  d: [0, 10, 20],
  z: [1500, 1510.26, 1520],
  lon: [7.5, 7.5001, 7.5002],
  lat: [46.5, 46.5001, 46.5002],
};

const multi: TrackFeature = {
  type: "Feature",
  geometry: {
    type: "MultiLineString",
    coordinates: [
      [
        [7.5, 46.5],
        [7.50011, 46.50009],
      ],
      [
        [7.5002, 46.5002],
        [8.5, 47.5], // far away from the profile → no <ele>
        [8.5001, 47.5001],
      ],
    ],
  },
  properties: { id: "x", method: "relation", profile, pois: [], detail: mkDetail() },
};

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("buildGpx", () => {
  const gpx = buildGpx(mkRoute({ id: "x", name: 'Grat & "Gipfel" <T3>' }), multi);

  it("has a GPX 1.1 header and namespace", () => {
    expect(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1"')).toBe(true);
    expect(gpx).toContain('xmlns="http://www.topografix.com/GPX/1/1"');
    expect(gpx.trimEnd().endsWith("</gpx>")).toBe(true);
  });

  it("metadata with name, OSM copyright link and attribution", () => {
    expect(gpx).toMatch(/<metadata>[\s\S]*<name>[^<]+<\/name>[\s\S]*<\/metadata>/);
    expect(gpx).toContain('<link href="https://www.openstreetmap.org/copyright">');
    expect(gpx).toContain(`<text>${GPX_ATTRIBUTION}</text>`);
  });

  it("escapes XML in names", () => {
    expect(gpx).toContain("<name>Grat &amp; &quot;Gipfel&quot; &lt;T3&gt;</name>");
    expect(gpx).not.toContain("<T3>");
  });

  it("one trk, one trkseg per line, one trkpt per coordinate", () => {
    expect(count(gpx, /<trk>/g)).toBe(1);
    expect(count(gpx, /<trkseg>/g)).toBe(2);
    expect(count(gpx, /<trkpt /g)).toBe(5);
  });

  it("takes elevation from the nearest profile sample", () => {
    expect(gpx).toContain('<trkpt lat="46.500000" lon="7.500000"><ele>1500.0</ele></trkpt>');
    expect(gpx).toContain('<trkpt lat="46.500090" lon="7.500110"><ele>1510.3</ele></trkpt>');
    expect(count(gpx, /<\/ele><\/trkpt>/g)).toBe(3);
    expect(gpx).toContain('<trkpt lat="47.500000" lon="8.500000"/>');
  });

  it("LineString without profile → single segment, no ele", () => {
    const line: TrackFeature = {
      ...multi,
      geometry: {
        type: "LineString",
        coordinates: [
          [7, 46],
          [7.1, 46.1],
        ],
      },
      properties: { ...multi.properties, profile: undefined as never },
    };
    const g = buildGpx(mkRoute({ id: "y" }), line);
    expect(count(g, /<trkseg>/g)).toBe(1);
    expect(count(g, /<trkpt /g)).toBe(2);
    expect(g).not.toContain("<ele>");
  });
});

describe("buildGpx – the whole walk with heights along the way", () => {
  // a hairpin: up a slope eastwards, then back westwards 15 m higher on the slope next to it
  const line: [number, number][] = [
    [7.5, 46.5],
    [7.5013, 46.5], // ~100 m east
    [7.5013, 46.50014], // ~15 m north
    [7.5, 46.50014], // ~100 m back west, next to the first leg
  ];
  const lens = [0, 99.7, 115.3, 215.0];
  const d: number[] = [];
  const z: number[] = [];
  for (let s = 0; s <= 215; s += 10) {
    d.push(s);
    z.push(1000 + s * 0.5); // steadily up: 1000 → ~1107 m
  }
  d.push(215);
  z.push(1107.5);
  const prof = { source: "t", retrieved: "t", sample_step_m: 10, d, z, lon: [], lat: [] };
  const feat = (geom: [number, number][]): TrackFeature => ({
    type: "Feature",
    geometry: { type: "LineString", coordinates: geom },
    properties: { id: "h", method: "relation", profile: prof, pois: [], detail: mkDetail() },
  });
  const ele = (g: string) =>
    [...g.matchAll(/<trkpt [^>]*><ele>([\d.]+)<\/ele>/g)].map((m) => +m[1]);

  it("takes heights by distance along the line, not from the nearest leg", () => {
    const g = buildGpx(mkRoute({ id: "h", type: "one-way" }), feat(line));
    const e = ele(g);
    // last point is next to the first one, but 100 m further along: it must be high, not 1000 m
    expect(e[e.length - 1]).toBeGreaterThan(1100);
    // heights only go up (no jumps back to the lower leg)
    for (let i = 1; i < e.length; i++) expect(e[i]).toBeGreaterThanOrEqual(e[i - 1] - 0.01);
    expect(lens.length).toBe(4);
  });

  it("adds the profile samples between the vertices (every ~10 m)", () => {
    const g = buildGpx(mkRoute({ id: "h", type: "one-way" }), feat(line));
    expect(count(g, /<trkpt /g)).toBeGreaterThan(20);
  });

  it("out-and-back without a walked line: the way back is appended and a turning point is set", () => {
    const g = buildGpx(mkRoute({ id: "h", type: "out-and-back" }), feat(line));
    const e = ele(g);
    expect(e[0]).toBeCloseTo(e[e.length - 1], 1); // back at the start height
    expect(Math.max(...e)).toBeGreaterThan(1100);
    expect(g).toContain("<name>Umkehrpunkt</name>");
    expect(g).toMatch(/<name>Start: /);
    expect(g).not.toContain("<name>Ziel: ");
  });

  it("one-way: start and goal waypoints before the track", () => {
    const g = buildGpx(mkRoute({ id: "h", type: "one-way" }), feat(line));
    expect(g.indexOf("<wpt")).toBeLessThan(g.indexOf("<trk>"));
    expect(g).toMatch(/<name>Ziel: /);
  });
});
