import { describe, expect, it } from "vitest";
import {
  emptyPlan,
  filled,
  insertRide,
  insertVia,
  legKey,
  movePoint,
  nextSlot,
  pickVariantRides,
  planFromStored,
  removePoint,
  sections,
  setEnd,
  setPoint,
  setSectionMode,
  sumFigures,
  variantPlans,
  walkOnly,
  walkRanges,
  type Plan,
  type PlanPoint,
} from "../src/ownroute/plan";
import {
  reverseRide,
  rideById,
  rideLine,
  rideNet,
  ridesBetween,
  ridesForList,
  ridesFrom,
  ridesStartingNear,
} from "../src/ownroute/rides";
import type { LiftsData } from "../src/logic/lifts";
import { decodeTile, gunzipIfNeeded, type DecodedTile } from "../src/ownroute/graphcodec";
import { TrailGraph } from "../src/ownroute/graph";
import { figuresOf, profileOf } from "../src/ownroute/stats";

const P = (name: string, lon: number, lat: number, extra: Partial<PlanPoint> = {}): PlanPoint => ({
  id: name,
  name,
  lon,
  lat,
  ...extra,
});
const names = (p: Plan) => p.points.map((x) => x?.name ?? "–");
const secNames = (p: Plan) =>
  sections(p).map((s) => `${s.a.name}${s.spec.mode === "lift" ? "=" : "-"}${s.b.name}`);

/* a small valley: town T (8.00, 46.60), a two-section gondola up to the top G, a summit S */
const lifts: LiftsData = {
  version: 1,
  source: { osm: "OSM", osm_date: null, heights: "", retrieved: "" },
  lifts: [
    {
      id: "w1",
      k: "gondola",
      n: "Testbahn",
      dur: 10,
      len: 2000,
      osm: "way/1",
      st: [
        { n: "Tal", c: [8.005, 46.6], z: 1000 },
        { n: "Mitte", c: [8.005, 46.615], z: 1500 },
      ],
    },
    {
      id: "w2",
      k: "gondola",
      n: "Testbahn",
      dur: 8,
      len: 1500,
      osm: "way/2",
      st: [
        { n: "Mitte", c: [8.0051, 46.6151], z: 1500 },
        { n: "Gipfelstation", c: [8.005, 46.63], z: 2100 },
      ],
    },
    {
      id: "w3",
      k: "chair_lift",
      n: "Ohne Höhe",
      len: 900,
      osm: "way/3",
      st: [
        { n: "A", c: [8.02, 46.6] },
        { n: "B", c: [8.02, 46.61] },
      ],
    },
    {
      id: "w4",
      k: "cable_car",
      n: "Privat",
      priv: 1,
      len: 900,
      osm: "way/4",
      st: [
        { n: "X", c: [8.006, 46.6], z: 1000 },
        { n: "Y", c: [8.006, 46.62], z: 1900 },
      ],
    },
  ],
  geo: {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { id: "w1", k: "gondola" },
        geometry: {
          type: "LineString",
          coordinates: [
            [8.005, 46.6],
            [8.005, 46.607],
            [8.005, 46.615],
          ],
        },
      },
      {
        type: "Feature",
        properties: { id: "w2", k: "gondola" },
        geometry: {
          type: "LineString",
          coordinates: [
            [8.0051, 46.6151],
            [8.005, 46.63],
          ],
        },
      },
    ],
  },
};
const net = rideNet(lifts);

describe("rides (lift chains)", () => {
  it("chains sections of one lift line in the same vertical direction", () => {
    const rs = ridesFrom(net, "w1", 0);
    expect(rs.map((r) => r.to.name)).toEqual(["Mitte", "Gipfelstation"]);
    const top = rs[1];
    expect(top.sections).toHaveLength(2);
    expect(top.rise).toBe(1100);
    expect(top.minutes).toBe(18); // sum of the OSM durations
    expect(top.via).toEqual(["Mitte"]);
    expect(top.name).toBe("Testbahn");
  });
  it("does not chain without station heights and leaves private lifts out", () => {
    expect(ridesFrom(net, "w3", 0).map((r) => r.sections.length)).toEqual([1]);
    expect(ridesFrom(net, "w4", 0)).toEqual([]);
    expect(ridesStartingNear(net, 8.006, 46.6, 50).every((r) => !r.id.startsWith("w4"))).toBe(true);
  });
  it("finds rides between two places and reverses them", () => {
    const r = ridesBetween(net, { lon: 8.0052, lat: 46.6001 }, { lon: 8.005, lat: 46.6301 }, 200);
    expect(r[0].to.name).toBe("Gipfelstation");
    const back = reverseRide(net, r[0]);
    expect(back.from.name).toBe("Gipfelstation");
    expect(back.to.name).toBe("Tal");
    expect(back.rise).toBe(-1100);
    expect(rideById(net, r[0].id)?.id).toBe(r[0].id);
    expect(rideById(net, "w9:0>1")).toBeNull();
  });
  it("draws the OSM line between the stations, in riding order", () => {
    const r = ridesFrom(net, "w1", 0)[1];
    const lines = rideLine(net, r);
    expect(lines).toHaveLength(2);
    expect(lines[0][0][1]).toBeCloseTo(46.6, 4);
    expect(lines[1][lines[1].length - 1][1]).toBeCloseTo(46.63, 4);
    const down = rideLine(net, reverseRide(net, r));
    expect(down[0][0][1]).toBeCloseTo(46.63, 4);
  });
  it("lists the longest ride per lift and direction", () => {
    const list = ridesForList(net, [{ lon: 8.005, lat: 46.6 }], 300);
    const up = list.filter((x) => (x.ride.rise ?? 0) > 0);
    expect(up.map((x) => x.ride.to.name)).toEqual(["Gipfelstation"]);
  });
});

describe("plan: points", () => {
  it("fills Start, then Ziel, then inserts Zwischenpunkte where the detour is least", () => {
    let p = emptyPlan();
    expect(nextSlot(p)).toEqual({ kind: "set", i: 0 });
    p = setPoint(p, 0, P("A", 8, 46));
    expect(nextSlot(p)).toEqual({ kind: "set", i: 1 });
    p = setPoint(p, 1, P("C", 8.1, 46));
    expect(filled(p)?.map((x) => x.name)).toEqual(["A", "C"]);
    p = insertVia(p, P("B", 8.05, 46.001));
    p = insertVia(p, P("B2", 8.08, 46.001));
    expect(names(p)).toEqual(["A", "B", "B2", "C"]);
    expect(secNames(p)).toEqual(["A-B", "B-B2", "B2-C"]);
  });
  it("moves, removes and keeps Start/Ziel rows", () => {
    let p: Plan = {
      points: [P("A", 8, 46), P("B", 8.05, 46), P("C", 8.1, 46)],
      end: "point",
      legs: {},
    };
    p = movePoint(p, 1, 1);
    expect(names(p)).toEqual(["A", "C", "B"]);
    p = movePoint(p, 0, -1); // nothing above the Start
    expect(names(p)).toEqual(["A", "C", "B"]);
    p = removePoint(p, 2); // Ziel row stays, empty
    expect(names(p)).toEqual(["A", "C", "–"]);
    expect(sections(p)).toEqual([]);
    p = removePoint(p, 1);
    expect(names(p)).toEqual(["A", "–"]);
  });
  it("Rundweg: Ziel = Start; gleicher Weg zurück retraces every section", () => {
    let p: Plan = { points: [P("A", 8, 46), P("B", 8.05, 46)], end: "point", legs: {} };
    p = setEnd(p, "loop");
    expect(secNames(p)).toEqual(["A-B", "B-A"]);
    p = setEnd(p, "back");
    const s = sections(p);
    expect(secNames(p)).toEqual(["A-B", "B-A"]);
    expect(s[1].mirror).toBe(0);
    // an empty Ziel row goes when the route ends at the start
    let q: Plan = { points: [P("A", 8, 46), P("B", 8.05, 46), null], end: "point", legs: {} };
    q = setEnd(q, "loop");
    expect(names(q)).toEqual(["A", "B"]);
  });
});

describe("plan: sections with a lift", () => {
  const up = ridesFrom(net, "w1", 0)[1]; // Tal → Gipfelstation
  const T = P("Dorf", 8.0, 46.6);
  const S = P("Gipfel", 8.0, 46.64);
  it("inserts a ride as two station points with a lift section", () => {
    let p: Plan = { points: [T, S], end: "point", legs: {} };
    p = insertRide(p, up);
    expect(names(p)).toEqual(["Dorf", "Tal", "Gipfelstation", "Gipfel"]);
    expect(secNames(p)).toEqual(["Dorf-Tal", "Tal=Gipfelstation", "Gipfelstation-Gipfel"]);
    // removing one station removes the whole ride
    const r = removePoint(p, 1);
    expect(names(r)).toEqual(["Dorf", "Gipfel"]);
    expect(sections(r).every((s) => s.spec.mode === "walk")).toBe(true);
  });
  it("reuses a point that is already at the station", () => {
    const atTal = P("Talstation", 8.0051, 46.6001);
    let p: Plan = { points: [atTal, S], end: "point", legs: {} };
    p = insertRide(p, up, 0);
    expect(names(p)).toEqual(["Talstation", "Gipfelstation", "Gipfel"]);
    expect(p.legs[legKey(atTal, p.points[1]!)]).toEqual({ mode: "lift", ride: up.id });
  });
  it("section mode: on foot again removes the stations; the ride never gets split", () => {
    let p: Plan = { points: [T, S], end: "point", legs: {} };
    p = setSectionMode(p, 0, up);
    expect(secNames(p)[1]).toBe("Tal=Gipfelstation");
    const moved = movePoint(p, 3, -1); // Gipfel above the ride pair
    expect(names(moved)).toEqual(["Dorf", "Gipfel", "Tal", "Gipfelstation"]);
    expect(secNames(moved)).toContain("Tal=Gipfelstation");
    p = setSectionMode(p, 1, null);
    expect(names(p)).toEqual(["Dorf", "Gipfel"]);
  });
  it("a ride on an empty plan becomes Start and next point; the Ziel row stays empty", () => {
    const p = insertRide(emptyPlan(), up);
    expect(names(p)).toEqual(["Tal", "Gipfelstation", "–"]);
    expect(walkOnly(p).points[0]?.name).toBe("Tal"); // the Start stays without the ride
  });
  it("variants: alles zu Fuss / hinauf / hinunter / beides", () => {
    const base: Plan = { points: [T, S], end: "loop", legs: {} };
    const down = reverseRide(net, up);
    const v = variantPlans(base, up, down);
    expect(v.map((x) => x.key)).toEqual(["walk", "up", "down", "both"]);
    expect(secNames(v[0].plan)).toEqual(["Dorf-Gipfel", "Gipfel-Dorf"]);
    expect(secNames(v[1].plan)).toEqual([
      "Dorf-Tal",
      "Tal=Gipfelstation",
      "Gipfelstation-Gipfel",
      "Gipfel-Dorf",
    ]);
    expect(secNames(v[2].plan)).toEqual([
      "Dorf-Gipfel",
      "Gipfel-Gipfelstation",
      "Gipfelstation=Tal",
      "Tal-Dorf",
    ]);
    expect(secNames(v[3].plan).filter((s) => s.includes("="))).toEqual([
      "Tal=Gipfelstation",
      "Gipfelstation=Tal",
    ]);
  });
  it("variants with 'gleicher Weg zurück': up by lift and back retraces it", () => {
    const base: Plan = { points: [T, S], end: "back", legs: {} };
    const v = variantPlans(base, up, reverseRide(net, up));
    const both = v.find((x) => x.key === "both")!;
    expect(both.plan.end).toBe("back");
    expect(secNames(both.plan).filter((s) => s.includes("="))).toEqual([
      "Tal=Gipfelstation",
      "Gipfelstation=Tal",
    ]);
    expect(v.find((x) => x.key === "up")!.plan.end).toBe("loop");
  });
  it("picks only rides that save walking time", async () => {
    // walking time ~ straight line at 4 km/h, plus 1 min per 10 m height (enough for the rule)
    const walk = async (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
      (Math.hypot((a.lon - b.lon) * 76_000, (a.lat - b.lat) * 111_000) / 1000) * 15 +
      Math.max(0, (b.lat - a.lat) * 111_000) / 20;
    const res = await pickVariantRides(
      { a: T, b: S },
      { a: S, b: T },
      (near) => ridesStartingNear(net, near.lon, near.lat, 1500),
      (r) => reverseRide(net, r),
      walk,
    );
    expect(res.up?.ride.to.name).toBe("Gipfelstation");
    expect(res.down?.ride.to.name).toBe("Tal");
    expect(res.up!.saved).toBeGreaterThan(20);
    // a ride far away from the way is never offered
    const none = await pickVariantRides(
      { a: P("x", 9, 47), b: P("y", 9, 47.05) },
      null,
      (near) => ridesStartingNear(net, near.lon, near.lat, 1500),
      (r) => reverseRide(net, r),
      walk,
    );
    expect(none.up).toBeNull();
  });
  it("sums walking figures only", () => {
    const f = sumFigures([
      { km: 1, minutes: 20, up: 100, down: 0, high: 1200 },
      { km: 2, minutes: 40, up: 50, down: 300, high: 2100 },
    ]);
    expect(f).toEqual({ km: 3, minutes: 60, up: 150, down: 300, high: 2100 });
  });
});

describe("stored routes: migration", () => {
  const base = {
    a: { name: "First", lon: 8.0538, lat: 46.6598 },
    b: { name: "Faulhorn", lon: 8.0185, lat: 46.6767 },
    walked: [
      [8.05, 46.66, 2160],
      [8.03, 46.67, 2400],
      [8.05, 46.66, 2160],
    ] as [number, number, number][],
  };
  it("old 'gleicher Weg zurück' → Start, Ziel, back", () => {
    const p = planFromStored({ ...base, mode: "back" });
    expect(names(p)).toEqual(["First", "Faulhorn"]);
    expect(p.end).toBe("back");
  });
  it("old 'anderer Endpunkt' → A, B, C; 'nur Hinweg' → A, B", () => {
    const c = { name: "Bussalp", lon: 8.0, lat: 46.66 };
    expect(names(planFromStored({ ...base, mode: "other", c }))).toEqual([
      "First",
      "Faulhorn",
      "Bussalp",
    ]);
    const one = planFromStored({ ...base, mode: "oneway" });
    expect(one.end).toBe("point");
    expect(names(one)).toEqual(["First", "Faulhorn"]);
  });
  it("format 2 keeps points, end and rides (if the lift still exists)", () => {
    const up = ridesFrom(net, "w1", 0)[1];
    const stored = {
      ...base,
      mode: "oneway" as const,
      v: 2,
      end: "loop" as const,
      points: [
        { name: "Dorf", lon: 8, lat: 46.6 },
        { name: "Tal", lon: 8.005, lat: 46.6, ride: true },
        { name: "Gipfelstation", lon: 8.005, lat: 46.63, ride: true },
        { name: "Gipfel", lon: 8, lat: 46.64 },
      ],
      sectionRides: [null, up.id, null, null],
    };
    const p = planFromStored(stored, (id) => !!rideById(net, id));
    expect(p.end).toBe("loop");
    expect(secNames(p)).toEqual([
      "Dorf-Tal",
      "Tal=Gipfelstation",
      "Gipfelstation-Gipfel",
      "Gipfel-Dorf",
    ]);
    // lift gone from the data: stations are dropped, the walk remains
    const gone = planFromStored(stored, () => false);
    expect(names(gone)).toEqual(["Dorf", "Gipfel"]);
  });
  it("walking ranges: old routes one range, format 2 per section", () => {
    expect(walkRanges({ walked: base.walked })).toEqual([[0, 2]]);
    expect(
      walkRanges({
        walked: base.walked,
        legs: [
          { mode: "walk", from: 0, to: 1 },
          { mode: "lift", ride: "x", name: "", fromName: "", toName: "", minutes: null, lines: [] },
          { mode: "walk", from: 2, to: 2 },
        ],
      }),
    ).toEqual([[0, 1]]);
  });
});

/* ---------- real data: Grindelwald, Firstbahn, Faulhorn ---------- */
type Fs = {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc?: string): Uint8Array & string;
};
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const ROOT = new URL("../data/", import.meta.url).pathname;
const real = fs.existsSync(ROOT + "lifts.json") && fs.existsSync(ROOT + "trailgraph/index.json");

describe.skipIf(!real)("real data: Grindelwald → First (Bahn) → Faulhorn", () => {
  const data = JSON.parse(fs.readFileSync(ROOT + "lifts.json", "utf8")) as LiftsData;
  const rnet = rideNet(data);
  const idx = JSON.parse(fs.readFileSync(ROOT + "trailgraph/index.json", "utf8"));
  const g = new TrailGraph(
    async (key): Promise<DecodedTile | null> => {
      const p = `${ROOT}trailgraph/t/${key}.bin.gz`;
      if (!fs.existsSync(p)) return null;
      return decodeTile(await gunzipIfNeeded(new Uint8Array(fs.readFileSync(p))));
    },
    new Set(Object.keys(idx.tiles)),
  );
  const walk = async (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
    const sa = await g.snap(a.lon, a.lat, 300);
    const sb = await g.snap(b.lon, b.lat, 300);
    if (!sa || !sb) return null;
    const r = await g.route(sa, sb, { avoidAlpine: true });
    return r.ok ? figuresOf(profileOf(r.leg.coords)).minutes : null;
  };
  const grindelwald = { lon: 8.03235, lat: 46.62445 }; // station Grindelwald (BOB)
  const faulhorn = { lon: 8.0185, lat: 46.6767 };

  it("the Firstbahn is one ride of three OSM sections up to First", () => {
    const rides = ridesStartingNear(rnet, grindelwald.lon, grindelwald.lat, 1500);
    const first = rides.find((r) => r.to.name === "First" && r.name === "Firstbahn");
    expect(first).toBeTruthy();
    expect(first!.sections).toHaveLength(3);
    expect(first!.via).toEqual(["Bort", "Schreckfeld"]);
    expect(first!.rise).toBeGreaterThan(1000);
  });
  it("suggests up and down with the Firstbahn for Grindelwald – Faulhorn – Grindelwald", async () => {
    const res = await pickVariantRides(
      { a: grindelwald, b: faulhorn },
      { a: faulhorn, b: grindelwald },
      (near) => ridesStartingNear(rnet, near.lon, near.lat, 1500),
      (r) => reverseRide(rnet, r),
      walk,
    );
    expect(res.up?.ride.name).toBe("Firstbahn");
    expect(res.up?.ride.to.name).toBe("First");
    expect(res.down?.ride.name).toBe("Firstbahn");
    expect(res.down?.ride.to.name).toMatch(/Grindelwald/);
    // saves well over an hour of walking each way
    expect(res.up!.saved).toBeGreaterThan(90);
    console.log(
      `Grindelwald–Faulhorn: hinauf ${res.up!.ride.from.name} → ${res.up!.ride.to.name} spart ${Math.round(res.up!.saved)} min, ` +
        `hinunter ${res.down!.ride.from.name} → ${res.down!.ride.to.name} spart ${Math.round(res.down!.saved)} min`,
    );
  }, 30_000);
});

describe("saved format 2: readers and GPX", async () => {
  const { buildOwnGpx } = await import("../src/ownroute/export");
  const { validOwnRoute } = await import("../src/state/ownroutes");
  const { accessNear } = await import("../src/ownroute/options");
  const walked: [number, number, number][] = [
    [8.0, 46.6, 1000],
    [8.001, 46.601, 1010],
    [8.005, 46.63, 2100],
    [8.0, 46.64, 2300],
  ];
  it("GPX: one track segment per walking part, no straight line over the ride", () => {
    const gpx = buildOwnGpx("Test", walked, [
      [0, 1],
      [2, 3],
    ]);
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx.match(/<trkpt /g)).toHaveLength(4);
    // old routes: a single segment as before
    expect(buildOwnGpx("Test", walked).match(/<trkseg>/g)).toHaveLength(1);
  });
  it("a format-2 route passes the same checks as before (extra fields allowed)", () => {
    const r = {
      id: "own-x1",
      name: "Mit Bahn",
      created: "2026-12-13T08:00:00Z",
      a: { name: "Dorf", lon: 8, lat: 46.6 },
      b: { name: "Gipfel", lon: 8, lat: 46.64 },
      mode: "oneway",
      avoidAlpine: true,
      walked,
      drawn: [],
      bKm: 1,
      km: 2,
      minutes: 60,
      up: 100,
      down: 0,
      high: 2300,
      catKm: { wanderweg: 2, bergwanderweg: 0, alpinwanderweg: 0 },
      network: "x",
      v: 2,
      end: "point",
      points: [{ name: "Dorf", lon: 8, lat: 46.6 }],
      sectionRides: [null],
      legs: [{ mode: "walk", from: 0, to: 1 }],
    };
    expect(validOwnRoute(r)).toBe(true);
  });
  it("car parks near a point: by type, nearest first, within the radius", () => {
    const acc = [
      { name: "P1", type: 4, lon: 8.001, lat: 46.6, edge: 1, frac: 0, dist: 5, near: "" },
      { name: "Bus", type: 1, lon: 8.0, lat: 46.6, edge: 1, frac: 0, dist: 5, near: "" },
      { name: "P2", type: 4, lon: 8.0, lat: 46.6005, edge: 1, frac: 0, dist: 5, near: "" },
      { name: "P3", type: 4, lon: 8.1, lat: 46.6, edge: 1, frac: 0, dist: 5, near: "" },
    ];
    const r = accessNear(acc, 8.0, 46.6, 1500, [4]);
    expect(r.map((x) => x.name)).toEqual(["P2", "P1"]);
    expect(r[0].airM).toBeLessThan(60);
  });
});
