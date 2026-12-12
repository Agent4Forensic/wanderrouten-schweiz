import { describe, expect, it } from "vitest";
import {
  interpolateAt,
  nearestIndex,
  niceDomain,
  niceStep,
  niceTicks,
  sampleIndices,
} from "../src/ui/profile";
import { groupPois, poiDistText } from "../src/ui/pois";
import { fieldValue, safeUrl, sourcesHtml } from "../src/ui/sources";
import type { Poi, Route } from "../src/types";

describe("niceStep / niceTicks", () => {
  it("picks 1-2-2.5-5 steps", () => {
    expect(niceStep(10, 5)).toBe(2);
    expect(niceStep(100, 4)).toBe(25);
    expect(niceStep(700, 4)).toBe(200);
    expect(niceStep(0.9, 4)).toBe(0.25);
  });
  it("returns round ticks inside the range", () => {
    expect(niceTicks(0, 6.3, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(niceTicks(0, 6.3, 3)).toEqual([0, 2.5, 5]);
    expect(niceTicks(1617, 2308, 4)).toEqual([1800, 2000, 2200]);
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });
  it("avoids float noise", () => {
    for (const t of niceTicks(0, 0.7, 7)) expect(String(t).length).toBeLessThanOrEqual(3);
  });
  it("handles degenerate and swapped input", () => {
    expect(niceTicks(5, 5, 4).length).toBeGreaterThan(1);
    expect(niceTicks(10, 0, 5)).toEqual(niceTicks(0, 10, 5));
    expect(niceTicks(NaN, 1)).toEqual([]);
  });
});

describe("niceDomain", () => {
  it("expands outward to round values that include the data", () => {
    const d = niceDomain(1590, 2335, 4);
    expect(d.lo).toBeLessThanOrEqual(1590);
    expect(d.hi).toBeGreaterThanOrEqual(2335);
    expect(d.ticks[0]).toBe(d.lo);
    expect(d.ticks[d.ticks.length - 1]).toBe(d.hi);
    expect(d.lo % 200).toBe(0);
  });
});

describe("nearestIndex", () => {
  const d = [0, 10, 20, 30, 45];
  it("finds the closest sample", () => {
    expect(nearestIndex(d, 0)).toBe(0);
    expect(nearestIndex(d, 14)).toBe(1);
    expect(nearestIndex(d, 16)).toBe(2);
    expect(nearestIndex(d, 40)).toBe(4);
  });
  it("clamps outside the range and handles empty input", () => {
    expect(nearestIndex(d, -5)).toBe(0);
    expect(nearestIndex(d, 999)).toBe(4);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});

describe("interpolateAt", () => {
  const p = { d: [0, 100, 200], z: [1000, 1100, 1050], lon: [7, 7.01, 7.02], lat: [46, 46, 46.01] };
  it("interpolates linearly between samples", () => {
    const r = interpolateAt(p, 50)!;
    expect(r.z).toBeCloseTo(1050);
    expect(r.lon).toBeCloseTo(7.005);
    expect(r.lat).toBeCloseTo(46);
    expect(interpolateAt(p, 150)!.lat).toBeCloseTo(46.005);
  });
  it("hits samples exactly and clamps the ends", () => {
    expect(interpolateAt(p, 100)!.z).toBe(1100);
    expect(interpolateAt(p, -10)).toEqual({ lon: 7, lat: 46, z: 1000 });
    expect(interpolateAt(p, 1e6)).toEqual({ lon: 7.02, lat: 46.01, z: 1050 });
  });
  it("returns null for an empty profile", () => {
    expect(interpolateAt({ d: [], z: [], lon: [], lat: [] }, 0)).toBeNull();
  });
});

describe("sampleIndices", () => {
  it("keeps all points when few, first and last when downsampling", () => {
    expect(sampleIndices(4, 10)).toEqual([0, 1, 2, 3]);
    const s = sampleIndices(1000, 50);
    expect(s).toHaveLength(50);
    expect(s[0]).toBe(0);
    expect(s[49]).toBe(999);
  });
});

const poi = (kind: Poi["kind"], km: number, dist = 50): Poi => ({
  kind,
  name: null,
  lon: 7,
  lat: 46,
  dist_to_track_m: dist,
  km,
  osm: "https://www.openstreetmap.org/node/1",
  tags: {},
});

describe("POI helpers", () => {
  it("groups by kind in fixed order, sorted by km, keeping indices", () => {
    const g = groupPois([poi("station", 1), poi("hut", 5), poi("hut", 2)]);
    expect(g.map((x) => x.kind)).toEqual(["hut", "station"]);
    expect(g[0].items.map((x) => x.index)).toEqual([2, 1]);
  });
  it("describes the distance to the track", () => {
    expect(poiDistText(poi("hut", 0, 5))).toBe("direkt am Weg");
    expect(poiDistText(poi("hut", 0, 160))).toBe("160 m neben dem Weg");
  });
});

describe("sources", () => {
  it("only allows http(s) links", () => {
    expect(safeUrl("https://example.ch/a")).toBe("https://example.ch/a");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("pipeline/seed_routes.yaml")).toBeNull();
    expect(safeUrl("")).toBeNull();
  });
  const route = {
    id: "x",
    name: "X",
    region: "R",
    canton: [],
    start: { name: "A", lat: 46, lon: 7 },
    end: { name: "B", lat: 46, lon: 7 },
    type: "one-way",
    sac: null,
    distance_km: 6.3,
    ascent_m: 88,
    descent_m: 779,
    duration_h: 1.94,
    season: null,
    family_friendly: null,
    highlights: "",
    notes: "",
    track: "t",
    sources: [
      { field: "track", url: "https://www.openstreetmap.org/relation/1", retrieved: "2026-12-11" },
      { field: "type", url: "pipeline/seed_routes.yaml", retrieved: "2026-12-11", note: "<b>" },
    ],
    verification: "computed",
    track_method: "relation",
    osm_relation: null,
    high_point_m: null,
    low_point_m: null,
    sac_share: {},
    poi_counts: {},
    links: {},
    checks: [],
  } as Route;
  it("formats field values", () => {
    expect(fieldValue(route, "distance_km")).toMatch(/^6.3 km$/);
    expect(fieldValue(route, "sac")).toBe("ohne Angabe");
    expect(fieldValue(route, "season")).toBe("ungeprüft");
  });
  it("lists season and family as unchecked and escapes data", () => {
    const html = sourcesHtml(route);
    expect(html).toContain("Saison");
    expect(html).toContain("Familientauglich");
    expect(html.match(/tag-unchecked/g)).toHaveLength(2);
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("<code>pipeline/seed_routes.yaml</code>");
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
