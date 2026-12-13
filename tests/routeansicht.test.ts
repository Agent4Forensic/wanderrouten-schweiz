/**
 * Routenansicht (DECISIONS Nr. 111): bands under the profile, ridge, network matching, map
 * categories in "Unterwegs", summit crosses, car-park facts, breaks of the own day plan, figures
 * of saved routes, mini profile of the simulator.
 */
import { describe, expect, it } from "vitest";
import {
  WB_EIS,
  WB_FAHRWEG,
  WB_FELS,
  WB_HART,
  WB_NONE,
  WB_PFAD,
  WB_SPUR,
  WB_STRASSE,
  gradeBand,
  gradeClass,
  groundOf,
  kmPerValue,
  onRidge,
  runAt,
  runsOf,
  sampleEvery,
  wayBandClass,
} from "../src/logic/routeband";
import {
  SURF_HART,
  SURF_NATUR,
  WAY_FAHRWEG,
  WAY_PFAD,
  WAY_SPUR,
  WAY_STRASSE,
} from "../src/ownroute/ways";
import { TrailGraph } from "../src/ownroute/graph";
import type { GraphEdge } from "../src/ownroute/graphcodec";
import { crossAt, type CrossRow } from "../src/logic/summitcross";
import { capacityText, feeText, parkingFacts, parkingFee } from "../src/logic/travel";
import { hutIdOfOsm, hutsAlong, poiHut, poiStayFood, type HutRec } from "../src/logic/huts";
import { groupPoisForList, stayFoodOf } from "../src/ui/pois";
import type { Poi } from "../src/types";
import { planDay, type DayInput, type DayServices } from "../src/ownroute/day";
import { storedFigures } from "../src/ownroute/plan";
import { figuresOf, profileOf, type Coord3 } from "../src/ownroute/stats";
import { miniPaths } from "../src/ui/simprofile";
import { airWalk } from "../src/logic/access";

const K = (way: number, surf: number) => way | (surf << 3);

describe("gradient band from the profile", () => {
  it("classes as the planner (ways.ts GRADE_RANGE)", () => {
    expect([0, 4.9, 5, 14.9, 15, 24.9, 25, 39.9, 40, -60].map(gradeClass)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 5, 5,
    ]);
    expect(gradeClass(NaN)).toBe(0);
  });
  it("≈ 100-m windows, equal neighbours merged, covering the whole profile", () => {
    // 0–400 m flat, 400–800 m 20 % up, samples every 20 m
    const d: number[] = [];
    const z: number[] = [];
    for (let m = 0; m <= 800; m += 20) {
      d.push(m);
      z.push(m <= 400 ? 1000 : 1000 + (m - 400) * 0.2);
    }
    const runs = gradeBand(d, z, 100);
    expect(runs).toEqual([
      { from: 0, to: 0.4, v: 1 },
      { from: 0.4, to: 0.8, v: 3 },
    ]);
    expect(runAt(runs, 0.5)?.v).toBe(3);
    expect(kmPerValue(runs, 6)[1]).toBeCloseTo(0.4);
  });
});

describe("kind of way / ground band", () => {
  it("hard surface first, then the kind of way; roads without surface stay unchecked", () => {
    expect(wayBandClass(-1)).toBe(WB_NONE);
    expect(wayBandClass(K(WAY_PFAD, SURF_NATUR))).toBe(WB_PFAD);
    expect(wayBandClass(K(WAY_PFAD, 0))).toBe(WB_PFAD);
    expect(wayBandClass(K(WAY_SPUR, 0))).toBe(WB_SPUR);
    expect(wayBandClass(K(WAY_FAHRWEG, SURF_NATUR))).toBe(WB_FAHRWEG);
    expect(wayBandClass(K(WAY_FAHRWEG, SURF_HART))).toBe(WB_HART);
    expect(wayBandClass(K(WAY_STRASSE, SURF_HART))).toBe(WB_HART);
    expect(wayBandClass(K(WAY_STRASSE, SURF_NATUR))).toBe(WB_FAHRWEG);
    expect(wayBandClass(K(WAY_STRASSE, 0))).toBe(WB_STRASSE);
    expect(wayBandClass(0)).toBe(WB_NONE);
    // origin bits (5–6) do not matter
    expect(wayBandClass(K(WAY_PFAD, SURF_NATUR) | (1 << 5))).toBe(WB_PFAD);
  });
  it("rock/scree and glacier of the way engine (≥ 50 %) win over the kind of way", () => {
    // [f0, f1, fels, geröll, wiese, wald, gletscher, nass, …]
    expect(groundOf([0, 1, 30, 25, 45, 0, 0, 0])).toBe(1);
    expect(groundOf([0, 1, 0, 0, 40, 0, 60, 0])).toBe(2);
    expect(groundOf([0, 1, 20, 20, 60, 0, 0, 0])).toBe(0);
    expect(groundOf(null)).toBe(0);
    expect(wayBandClass(K(WAY_PFAD, SURF_NATUR), 1)).toBe(WB_FELS);
    expect(wayBandClass(K(WAY_PFAD, SURF_NATUR), 2)).toBe(WB_EIS);
    expect(wayBandClass(-1, 1)).toBe(WB_NONE);
  });
  it("runs from samples; a short run at a junction takes the longer neighbour's value", () => {
    const km = [0, 0.025, 0.05, 0.075, 0.1, 0.125, 0.15, 0.175, 0.2];
    const v = [1, 1, 1, 1, 4, 1, 1, 1, 1];
    expect(runsOf(km, v, 0.04)).toEqual([{ from: 0, to: 0.2, v: 1 }]);
    const v2 = [1, 1, 1, 4, 4, 4, 4, 4, 4];
    const r2 = runsOf(km, v2, 0.04);
    expect(r2.map((r) => r.v)).toEqual([1, 4]);
    expect(r2[0].to).toBeCloseTo(0.0625);
    expect(r2[1].to).toBeCloseTo(0.2);
  });
  it("samples about every 25 m, at most `max`, first and last included", () => {
    const d = Array.from({ length: 501 }, (_, i) => i * 10); // 5 km
    const idx = sampleEvery(d, 25);
    expect(idx[0]).toBe(0);
    expect(idx.at(-1)).toBe(500);
    expect(idx.length).toBeGreaterThan(150);
    expect(sampleEvery(d, 25, 11).length).toBeLessThanOrEqual(12);
  });
  it("ridge stretches", () => {
    expect(onRidge([[1, 2]], 1.5)).toBe(true);
    expect(onRidge([[1, 2]], 2.5)).toBe(false);
    expect(onRidge(null, 1)).toBe(false);
  });
});

describe("network edge under the points of a line (TrailGraph.along)", () => {
  const LON0 = 8_000_000;
  const LAT0 = 46_500_000;
  function edge(
    id: number,
    pts: [number, number][],
    kinds: [number, number][],
    attr = 0,
  ): GraphEdge {
    const lon = Int32Array.from(pts.map((p) => LON0 + p[0] * 1000));
    const lat = Int32Array.from(pts.map((p) => LAT0 + p[1] * 1000));
    let len = 0;
    for (let i = 1; i < pts.length; i++)
      len += Math.hypot((pts[i][0] - pts[i - 1][0]) * 76.5, (pts[i][1] - pts[i - 1][1]) * 111.2);
    return {
      id,
      a: id * 10,
      b: id * 10 + 1,
      attr,
      comp: 0,
      len,
      tf: 1,
      tb: 1,
      up: 0,
      down: 0,
      lon,
      lat,
      z: Int32Array.from(pts.map(() => 5000)),
      runLen: Uint32Array.from(kinds.map((k) => k[0])),
      runKind: Uint8Array.from(kinds.map((k) => k[1])),
    };
  }
  it("kind byte at the matched fraction; far points get -1", async () => {
    // edge 1: 0 → 2 km east (≈ 153 m per 1/500°), first half road, second half path
    const e = edge(
      1,
      [
        [0, 0],
        [2, 0],
      ],
      [
        [765, K(WAY_STRASSE, SURF_HART)],
        [765, K(WAY_PFAD, SURF_NATUR)],
      ],
      3,
    );
    const g = new TrailGraph(async () => null);
    g.addTile({ tx: 80, ty: 465, edges: [e] });
    const lon = [0.2, 1.0, 1.8, 1.0].map((x) => (LON0 + x * 1000) / 1e6);
    const lat = [0, 0.05, 0, 1].map((y) => (LAT0 + y * 1000) / 1e6);
    const r = await g.along(lon, lat, 20);
    expect(r.edge).toEqual([1, 1, 1, -1]);
    expect(r.kind[0]).toBe(K(WAY_STRASSE, SURF_HART));
    expect(r.kind[2]).toBe(K(WAY_PFAD, SURF_NATUR));
    expect(r.attr[0]).toBe(3);
    expect(r.frac[1]).toBeCloseTo(0.5, 1);
    expect(r.kind[3]).toBe(-1);
  });
});

describe("summit crosses (OSM summit:cross=yes)", () => {
  const rows: CrossRow[] = [
    ["Pilatus", 8.2541, 46.9792, 2128],
    ["Rigi Kulm", 8.4853, 47.0565, 1797],
  ];
  it("within 150 m, or with the same name within 400 m", () => {
    expect(crossAt(rows, 8.2545, 46.9795)?.[0]).toBe("Pilatus");
    expect(crossAt(rows, 8.2541, 46.9822)).toBeNull(); // ≈ 330 m, no name
    expect(crossAt(rows, 8.2541, 46.9822, "pilatus")?.[0]).toBe("Pilatus");
    expect(crossAt(rows, 8.2541, 46.9822, "Tomlishorn")).toBeNull();
    expect(crossAt(rows, 8.3, 47.0)).toBeNull();
  });
});

describe("car park: fee and capacity only as tagged in OSM", () => {
  it("fee words, verbatim otherwise, null = not tagged", () => {
    expect(feeText("no")).toBe("kostenlos");
    expect(feeText("yes")).toBe("gebührenpflichtig");
    expect(feeText("blue_zone")).toMatch(/Blaue Zone/);
    expect(feeText("Mo-Sa 07:00-19:00")).toBe("Gebühr laut OSM: Mo-Sa 07:00-19:00");
    expect(feeText("")).toBeNull();
    expect(feeText(undefined)).toBeNull();
  });
  it("capacity only as a whole number", () => {
    expect(capacityText("45")).toBe("45 Plätze");
    expect(capacityText("1")).toBe("1 Platz");
    expect(capacityText("1200")).toBe("1'200 Plätze");
    expect(capacityText("ca. 40")).toBeNull();
    expect(capacityText("0")).toBeNull();
    expect(capacityText(undefined)).toBeNull();
  });
  it("one line; unknown fee stays ungeprüft", () => {
    expect(parkingFacts(undefined, undefined)).toBe("Gebühr ungeprüft");
    expect(parkingFacts("yes", "30")).toBe("gebührenpflichtig, 30 Plätze");
    expect(parkingFacts("", "12")).toBe("Gebühr ungeprüft, 12 Plätze");
    const p = { kind: "parking", tags: { fee: "no" } } as unknown as Poi;
    expect(parkingFee(p)).toBe("kostenlos");
  });
});

const poi = (o: Partial<Poi>): Poi => ({
  kind: "hut",
  name: "X",
  lon: 8,
  lat: 46.5,
  dist_to_track_m: 10,
  km: 1,
  osm: "https://www.openstreetmap.org/node/1",
  tags: {},
  ...o,
});
const rec = (o: Partial<HutRec>): HutRec => ({
  id: "n1",
  x: 8,
  y: 46.5,
  c: "stay",
  t: "alpine_hut",
  f: "hut",
  ...o,
});

describe("Unterwegs: the map's categories for huts and restaurants", () => {
  const huts = new Map<string, HutRec>([
    ["n1", rec({ id: "n1", c: "stay", t: "alpine_hut", f: "hut", cap: 40 })],
    ["w2", rec({ id: "w2", c: "food", t: "restaurant", f: "yes" })],
    ["n3", rec({ id: "n3", c: "bare", t: "wilderness_hut", f: "no" })],
  ]);
  it("OSM ids of route POIs", () => {
    expect(hutIdOfOsm("https://www.openstreetmap.org/node/123")).toBe("n123");
    expect(hutIdOfOsm("https://www.openstreetmap.org/way/45")).toBe("w45");
    expect(hutIdOfOsm("https://example.org")).toBeNull();
  });
  it("record decides; restaurant without record = Nur Essen; hut without record = unknown kind", () => {
    expect(poiHut(poi({ osm: "https://www.openstreetmap.org/node/1" }), huts)?.cat).toBe("stay");
    expect(
      poiHut(poi({ kind: "food", osm: "https://www.openstreetmap.org/way/2" }), huts)?.cat,
    ).toBe("food");
    expect(
      poiHut(poi({ kind: "food", osm: "https://www.openstreetmap.org/node/99" }), huts),
    ).toEqual({
      cat: "food",
      rec: null,
    });
    expect(poiHut(poi({ osm: "https://www.openstreetmap.org/node/98" }), huts)?.cat).toBeNull();
    expect(poiHut(poi({ kind: "peak" }), huts)).toBeNull();
    expect(poiStayFood(poi({ kind: "food" })).food.v).toBe("yes");
    expect(poiStayFood(poi({ kind: "hut" })).stay.v).toBe("unknown");
  });
  it("groups in the order of the map legend, then the other kinds; rows from the record", () => {
    const pois = [
      poi({ kind: "station", name: "Bahnhof", km: 0 }),
      poi({ kind: "food", osm: "https://www.openstreetmap.org/way/2", km: 3 }),
      poi({ kind: "hut", osm: "https://www.openstreetmap.org/node/3", km: 2 }),
      poi({ kind: "hut", osm: "https://www.openstreetmap.org/node/1", km: 5 }),
      poi({ kind: "food", osm: "https://www.openstreetmap.org/node/77", km: 1 }),
    ];
    const g = groupPoisForList(pois, huts);
    expect(g.map((x) => x.key)).toEqual(["stay", "food", "bare", "station"]);
    expect(g[1].items.map((x) => x.poi.km)).toEqual([1, 3]);
    expect(g[0].sym).toMatch(/<svg/);
    const sf = stayFoodOf(g[0].items[0].poi, g[0].items[0].hut);
    expect(sf.stay.text).toBe("ja – 40 Plätze");
    // without hut data the route's own kinds stay
    expect(groupPoisForList(pois, null).map((x) => x.key)).toEqual(["hut", "food", "station"]);
  });
  it("huts along a line: within 250 m, km of the nearest sample, no unstaffed huts", () => {
    const prof = { d: [0, 1000, 2000], lon: [8.0, 8.013, 8.026], lat: [46.5, 46.5, 46.5] };
    const out = hutsAlong(
      [
        rec({ id: "n1", x: 8.013, y: 46.501, c: "stay" }), // ≈ 111 m north of km 1
        rec({ id: "n2", x: 8.026, y: 46.504, c: "food", f: "yes" }), // ≈ 445 m away
        rec({ id: "n3", x: 8.0, y: 46.5, c: "bare" }),
      ],
      prof,
    );
    expect(out.map((p) => p.osm)).toEqual(["https://www.openstreetmap.org/node/1"]);
    expect(out[0].km).toBe(1);
    expect(out[0].kind).toBe("hut");
    expect(out[0].dist_to_track_m).toBeGreaterThan(100);
  });
});

describe("own route day plan with breaks (estimate)", () => {
  const sv: DayServices = {
    drive: async () => ({ minutes: 60, km: 50 }),
    connections: async () => [],
    stopNear: async () => null,
    walk: async (a, b) => airWalk(Math.hypot((a.lon - b.lon) * 76_000, (a.lat - b.lat) * 111_000)),
    rideStops: async () => null,
  };
  const base: DayInput = {
    date: "2026-07-14",
    prefs: { mode: "car", anchor: "arrive", time: "09:00" },
    origin: null,
    start: { name: "A", lon: 8, lat: 46.6 },
    end: { name: "C", lon: 8.1, lat: 46.6 },
    park: null,
    parts: [
      { kind: "walk", from: "A", to: "B", minutes: 120, km: 6 },
      { kind: "walk", from: "B", to: "C", minutes: 120, km: 6 },
    ],
  };
  it("without breaks as before", async () => {
    const r = await planDay(base, sv);
    expect(r.breakMin).toBe(0);
    expect(r.hikeEnd - r.hikeStart).toBe(240);
    expect(r.notes.join(" ")).toMatch(/Ohne Pausen gerechnet/);
  });
  it("a break inside a walk splits it; the day gets longer by the break", async () => {
    const r = await planDay(
      {
        ...base,
        breaks: [
          {
            walkMin: 150,
            minutes: 45,
            km: 7.5,
            title: "Mittagspause (Schätzung): Berghaus",
            place: "Berghaus",
            lines: ["bei km 7.5"],
          },
        ],
      },
      sv,
    );
    expect(r.breakMin).toBe(45);
    expect(r.walkMin).toBe(240);
    expect(r.hikeEnd - r.hikeStart).toBe(285);
    const titles = r.steps.map((s) => s.title);
    const i = titles.indexOf("Mittagspause (Schätzung): Berghaus");
    expect(titles[i - 1]).toBe("Zu Fuss bis Berghaus");
    expect(titles[i + 1]).toBe("Zu Fuss bis C");
    expect(r.steps[i].at).toBe(9 * 60 + 150);
    expect(r.steps[i - 1].lines[0]).toMatch(/^30 min · 1.5 km/);
    expect(r.steps[i + 1].lines[0]).toMatch(/^1 h 30 min · 4.5 km|^90 min · 4.5 km/);
    expect(r.notes.join(" ")).toMatch(/Pausen sind eine Schätzung/);
  });
});

describe("saved own routes: figures from the stored walk (current rule)", () => {
  it("recomputed from walked, per walking range", () => {
    const walked: [number, number, number][] = [];
    for (let i = 0; i <= 100; i++)
      walked.push([8 + i * 0.0002, 46.6, 1000 + 5 * Math.sin(i / 3) + i]);
    const f = storedFigures({ walked });
    const ref = figuresOf(profileOf(walked as Coord3[]));
    expect(f?.up).toBeCloseTo(ref.up, 6);
    expect(f?.minutes).toBeCloseTo(ref.minutes, 6);
    // two walking ranges (a ride in between): sum of both
    const two = storedFigures({
      walked,
      legs: [
        { mode: "walk", from: 0, to: 40 },
        { mode: "lift", ride: "x", name: "B", fromName: "a", toName: "b", minutes: 5, lines: [] },
        { mode: "walk", from: 60, to: 100 },
      ],
    });
    const a = figuresOf(profileOf(walked.slice(0, 41) as Coord3[]));
    const b = figuresOf(profileOf(walked.slice(60, 101) as Coord3[]));
    expect(two?.km).toBeCloseTo(a.km + b.km, 6);
    expect(two?.up).toBeCloseTo(a.up + b.up, 6);
    expect(storedFigures({ walked: [] })).toBeNull();
  });
});

describe("simulator mini profile", () => {
  it("paths span the box; a ride breaks the line but not the area", () => {
    const s = [0, 100, 200, 300];
    const z = [1000, 1100, 1050, 1200];
    const p = miniPaths(s, z, [false, true, false, false], 600, 40);
    expect(p.zMin).toBe(1000);
    expect(p.zMax).toBe(1200);
    expect(p.line.startsWith("M0.0,37.0")).toBe(true);
    expect(p.line).toContain("M400.0");
    expect(p.area.endsWith("L600.0,40Z")).toBe(true);
    expect(miniPaths([0], [1]).line).toBe("");
  });
});
