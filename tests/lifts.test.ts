import { describe, expect, it } from "vitest";
import {
  cableHeights,
  clampToRelief,
  distM,
  indexLifts,
  isLiftsData,
  isRideable,
  isSkiLift,
  liftRemarks,
  liftFacts,
  liftsForRoute,
  liftsNear,
  parseDepartures,
  pickStop,
  routeLiftIds,
  supportIndices,
  valleyTop,
  type LiftRecord,
  type LiftsData,
} from "../src/logic/lifts";

const gondola: LiftRecord = {
  id: "w1",
  k: "gondola",
  n: "Testbahn",
  len: 1200,
  osm: "way/1",
  st: [
    { n: "Tal", c: [8.0, 46.0], z: 1000, zs: "osm" },
    { n: "Berg", c: [8.01, 46.01], z: 1800, zs: "swisstopo" },
  ],
};
const funi: LiftRecord = {
  id: "w2",
  k: "funicular",
  len: 800,
  osm: "relation/9",
  st: [{ c: [8.1, 46.1] }],
};
const data: LiftsData = {
  version: 2,
  source: {
    osm: "OSM ODbL",
    osm_date: "2026-12-11T21:21:20Z",
    heights: "",
    retrieved: "2026-12-12",
  },
  lifts: [gondola, funi],
  geo: { type: "FeatureCollection", features: [] },
};

describe("cable heights", () => {
  const cs: [number, number][] = [
    [8.0, 46.0],
    [8.001, 46.0],
    [8.002, 46.0],
    [8.004, 46.0],
  ];
  it("supports: ends, pylons, mid stations", () => {
    expect(supportIndices({ id: "x", k: "gondola", py: [2], ms: [1] }, 4)).toEqual([0, 1, 2, 3]);
    expect(supportIndices({ id: "x", k: "gondola" }, 4)).toEqual([0, 3]);
  });
  it("straight between supports, ground at supports, pylon height only if tagged", () => {
    const ground = [1000, 5000, 1100, 1300]; // vertex 1 is no support: its ground does not count
    const z = cableHeights(
      cs,
      { id: "x", k: "gondola", py: [2], h: { "2": 20 } },
      (i) => ground[i],
    )!;
    expect(z[0]).toBe(1000);
    expect(z[2]).toBe(1120);
    expect(z[3]).toBe(1300);
    expect(z[1]).toBeCloseTo(1060, 0); // halfway between 1000 and 1120
  });
  it("unknown ground → no line instead of a guess", () => {
    expect(cableHeights(cs, { id: "x", k: "gondola" }, (i) => (i === 3 ? null : 1))).toBeNull();
  });
});

describe("stations near a route", () => {
  const ix = indexLifts(data);
  it("finds stations within the radius, nearest first", () => {
    const n = liftsNear(ix, 8.0, 46.0015, 300);
    expect(n.map((x) => x.lift.id)).toEqual(["w1"]);
    expect(n[0].si).toBe(0);
    expect(n[0].distM).toBeCloseTo(distM([8, 46.0015], [8, 46]), 3);
    expect(liftsNear(ix, 8.0, 46.005, 300)).toEqual([]);
  });
  it("start and end of a one-way route; loops only the start", () => {
    const route = {
      type: "one-way" as const,
      start: { name: "A", lat: 46.001, lon: 8.0 },
      end: { name: "B", lat: 46.1, lon: 8.1005 },
    };
    const rl = liftsForRoute(ix, route as never);
    expect(rl.start.map((x) => x.lift.id)).toEqual(["w1"]);
    expect(rl.end.map((x) => x.lift.id)).toEqual(["w2"]);
    expect(routeLiftIds(rl)).toEqual(["w1", "w2"]);
    const loop = liftsForRoute(ix, { ...route, type: "loop" } as never);
    expect(loop.end).toEqual([]);
  });
});

describe("facts", () => {
  it("valley/top by height, unknown values marked", () => {
    const vt = valleyTop(gondola)!;
    expect(vt.valley.n).toBe("Tal");
    expect(vt.rise).toBe(800);
    expect(valleyTop(funi)).toBeNull();
    const f = liftFacts(gondola);
    const get = (l: string) => f.find((x) => x.label === l);
    expect(get("Betriebszeiten")).toEqual({
      label: "Betriebszeiten",
      value: "ungeprüft",
      unknown: true,
    });
    expect(get("Fahrzeit")?.unknown).toBe(true);
    expect(get("Betreiber")?.value).toBe("nicht erfasst");
    expect(get("Bergstation")?.value).toContain("Höhenmodell swisstopo");
    expect(get("Kapazität")).toBeUndefined(); // not tagged: not shown
  });
  it("tagged values shown as given", () => {
    const f = liftFacts({ ...gondola, oh: "Jun-Oct 08:00-17:00", dur: 8, cap: 1200 });
    expect(f.find((x) => x.label === "Betriebszeiten")?.value).toBe(
      "Jun-Oct 08:00-17:00 (Angabe OSM)",
    );
    expect(f.find((x) => x.label === "Fahrzeit")?.value).toBe("8 min");
    expect(f.find((x) => x.label === "Kapazität")?.value).toContain("1");
  });
});

describe("timetable", () => {
  const st = { c: [8.0, 46.0] as [number, number] };
  it("only a stop within 150 m counts", () => {
    expect(
      pickStop(st, [
        { id: "1", name: "Weit", coordinate: { x: 46.003, y: 8.0 } },
        { id: "2", name: "Nah", coordinate: { x: 46.0005, y: 8.0 } },
      ]),
    ).toMatchObject({ id: "2", name: "Nah" });
    expect(pickStop(st, [{ id: "1", name: "Weit", coordinate: { x: 46.003, y: 8.0 } }])).toBeNull();
    expect(pickStop(st, null)).toBeNull();
  });
  it("parses departures", () => {
    expect(
      parseDepartures({
        stationboard: [
          {
            stop: { departure: "2026-12-13T08:00:00+0100" },
            category: "PB",
            number: "1",
            to: "Berg",
          },
          { stop: { departure: null } },
        ],
      }),
    ).toEqual([{ time: "2026-12-13T08:00:00+0100", line: "PB 1", to: "Berg", cat: "PB" }]);
  });
});

describe("check against swissTLM3D / BAV (Nr. 106)", () => {
  const cs: [number, number][] = [
    [8.0, 46.0],
    [8.002, 46.0],
  ];
  it("a straight span that would cut into the relief is drawn just above it", () => {
    // supports at 1000 m and 1000 m, a ridge of 1050 m in the middle (exaggeration 1)
    const ridge = (c: [number, number]) => (Math.abs(c[0] - 8.001) < 0.0003 ? 1050 : 990);
    const pts = clampToRelief(cs, [1000, 1000], [0, 0], ridge, 1);
    expect(pts.length).toBeGreaterThan(4);
    expect(pts[0]).toEqual([8.0, 46.0, 1000, 0]);
    expect(pts[pts.length - 1]).toEqual([8.002, 46.0, 1000, 0]);
    for (const [lon, , g, h] of pts) {
      const drawn = g + h;
      if (Math.abs(lon - 8.001) < 0.0003) expect(drawn).toBeCloseTo(1051, 6);
      else expect(drawn).toBeCloseTo(1000, 6); // above the relief: straight, untouched
    }
  });
  it("relief exaggeration: compared in drawn metres, ground kept raw", () => {
    const pts = clampToRelief(cs, [1000, 1000], [10, 10], () => 2100, 2);
    for (const [, , g, h] of pts.slice(1, -1)) {
      expect(g).toBeCloseTo(1050, 6);
      expect(h).toBe(1);
    }
  });
  it("no relief data: the straight line stays", () => {
    const pts = clampToRelief(cs, [1000, 1200], [0, 0], () => null, 1);
    expect(pts[1][2]).toBeGreaterThan(1000);
    expect(pts[1][3]).toBe(0);
  });
  it("ski lifts and lifts without passengers are not offered at a route or as a ride", () => {
    expect(isSkiLift("t-bar")).toBe(true);
    expect(isSkiLift("chair_lift")).toBe(false);
    expect(isRideable({ k: "t-bar" })).toBe(false);
    expect(isRideable({ k: "cable_car", pub: 0 })).toBe(false);
    expect(isRideable({ k: "cable_car", oos: 1 })).toBe(false);
    expect(isRideable({ k: "gondola" })).toBe(true);
    const ski: LiftRecord = { ...gondola, id: "w9", k: "t-bar", n: "Bügel" };
    const ix = indexLifts({ ...data, lifts: [gondola, ski] });
    expect(ix.byId.has("w9")).toBe(true); // still found by id (bubble)
    expect(liftsNear(ix, 8.0, 46.0, 300).map((n) => n.lift.id)).toEqual(["w1"]);
  });
  it("remarks name the source and the doubts", () => {
    expect(liftRemarks(gondola)).toEqual([]);
    const r: LiftRecord = { ...gondola, kt: "Luftseilbahn", pub: 0, gs: "swisstopo" };
    const t = liftRemarks(r).join(" ");
    expect(t).toContain("Mitfahrt ungeprüft");
    expect(t).toContain("Art laut swisstopo: Luftseilbahn");
    expect(t).toContain("swissTLM3D");
    expect(liftFacts(r).some((f) => f.label === "Hinweis")).toBe(true);
  });
});

// node:fs without @types/node (tests only), as in overview.test.ts
type Fs = { existsSync(p: string): boolean; readFileSync(p: string, enc: string): string };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const existsSync = (p: string) => fs.existsSync(p);
const readFileSync = (p: string, enc: string) => fs.readFileSync(p, enc);

describe("real data", () => {
  const path = new URL("../data/lifts.json", import.meta.url).pathname;
  it.skipIf(!existsSync(path))("data/lifts.json is valid", () => {
    const d = JSON.parse(readFileSync(path, "utf8")) as unknown;
    expect(isLiftsData(d)).toBe(true);
    const ld = d as LiftsData;
    const ids = new Set(ld.lifts.map((l) => l.id));
    expect(ids.size).toBe(ld.lifts.length);
    for (const f of ld.geo.features) expect(ids.has(f.properties.id)).toBe(true);
    // Gornergrat area: the route detail finds lifts near Zermatt
    const near = liftsNear(indexLifts(ld), 7.7486, 46.0237, 300);
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((n) => isRideable(n.lift))).toBe(true);
    // ski lifts are in the data (ski layer), cables with swissTLM3D heights have them at both ends
    expect(ld.lifts.filter((l) => isSkiLift(l.k)).length).toBeGreaterThan(900);
    const byId = new Map(ld.lifts.map((l) => [l.id, l]));
    for (const f of ld.geo.features) {
      if (byId.get(f.properties.id)?.gs !== "swisstopo") continue;
      const n = f.geometry.coordinates.length;
      for (const [i, h] of Object.entries(f.properties.h ?? {})) {
        expect(Number(i)).toBeLessThan(n);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(200);
      }
    }
  });
});
