import { describe, expect, it } from "vitest";
import {
  boardUrl,
  groupLines,
  indexStops,
  isStopsData,
  lineChip,
  normName,
  primaryMode,
  routeMode,
  stopFeatures,
  stopLines,
  stopModes,
  stopsForRoute,
  stopsNear,
  validityState,
  validityText,
  type StopsData,
} from "../src/logic/stops";

const data: StopsData = {
  version: 1,
  source: {
    name: "Fahrplan Schweiz (GTFS), opentransportdata.swiss",
    url: null,
    terms: "https://opentransportdata.swiss/de/terms-of-use/",
    file: "gtfs_fp2027_20261210.zip",
    year: 2027,
    valid_from: "2026-12-13",
    valid_to: "2027-12-11",
    feed_version: "20261210",
    retrieved: "2026-12-12",
  },
  modes: ["rail", "tram", "metro", "bus", "ship", "aerial", "funicular", "other"],
  types: { "102": "Fernverkehrszug", "109": "S-Bahn", "700": "Bus", "1300": "Luftseilbahn" },
  agencies: ["BLS AG (bls)", "PostAuto AG", "Firstbahn AG"],
  heads: ["Interlaken Ost", "Bern", "Grindelwald, Terminal", "Bussalp", "First"],
  lines: [
    ["IC61", 102, 0, "IC", ""],
    ["S44", 109, 0, "S", ""],
    ["121", 700, 1, "B", ""],
    ["5", 109, 0, "S", ""],
    ["GB", 1300, 2, "GB", "Firstbahn"],
  ],
  stops: [
    [
      "Grindelwald",
      8.0333,
      46.6244,
      (1 << 0) | (1 << 3),
      3,
      [
        [3, [0]],
        [2, [2, 3], 1],
      ],
      "8507380",
    ],
    ["Grindelwald, Terminal", 8.022, 46.626, 1 << 3, 0, [[2, -1]], ""],
    ["Grindelwald First", 8.0386, 46.6264, 1 << 5, 0, [[4, [4]]], "8507999"],
    [
      "Bern",
      7.43913,
      46.94883,
      1 << 0,
      12,
      [
        [0, [0, 1]],
        [1, [0]],
      ],
      "8507000",
    ],
  ],
};

describe("stops data", () => {
  it("recognises the format", () => {
    expect(isStopsData(data)).toBe(true);
    expect(isStopsData({ version: 2 })).toBe(false);
    expect(isStopsData(null)).toBe(false);
  });

  it("modes from the bit mask, symbol by priority", () => {
    expect(stopModes(data, data.stops[0][3])).toEqual(["rail", "bus"]);
    expect(primaryMode(["bus", "rail"])).toBe("rail");
    expect(primaryMode(["aerial"])).toBe("aerial");
    expect(primaryMode([])).toBe("other");
  });

  it("route types incl. extended HVT types", () => {
    expect(routeMode(102)).toBe("rail");
    expect(routeMode(116)).toBe("rail");
    expect(routeMode(700)).toBe("bus");
    expect(routeMode(715)).toBe("bus");
    expect(routeMode(900)).toBe("tram");
    expect(routeMode(1000)).toBe("ship");
    expect(routeMode(1300)).toBe("aerial");
    expect(routeMode(1303)).toBe("other"); // elevator
    expect(routeMode(1400)).toBe("funicular");
    expect(routeMode(3)).toBe("bus");
    expect(routeMode(1500)).toBe("other");
  });

  it("lines of a stop only from the file: number, kind, direction, operator", () => {
    const ls = stopLines(data, data.stops[0]);
    expect(ls.map((l) => l.label)).toEqual(["S 5", "121"]);
    const bus = ls[1];
    expect(bus.kind).toBe("Bus");
    expect(bus.agency).toBe("PostAuto AG");
    expect(bus.dirs).toEqual(["Grindelwald, Terminal", "Bussalp"]);
    expect(bus.more).toBe(1);
    expect(ls[0].kind).toBe("S-Bahn");
    const end = stopLines(data, data.stops[1])[0];
    expect(end.endsHere).toBe(true);
    expect(end.dirs).toEqual([]);
    const lift = stopLines(data, data.stops[2])[0];
    expect(lift.kind).toBe("Gondelbahn");
    expect(lift.longName).toBe("Firstbahn");
  });

  it("line chip: bare numbers of trains get the category", () => {
    expect(lineChip(["5", 109, 0, "S", ""])).toBe("S 5");
    expect(lineChip(["121", 700, 0, "B", ""])).toBe("121");
    expect(lineChip(["IC61", 102, 0, "IC", ""])).toBe("IC61");
    expect(lineChip(["10", 900, 0, "T", ""])).toBe("10");
  });

  it("groups lines by kind, rail first", () => {
    const g = groupLines(stopLines(data, data.stops[0]));
    expect(g.map((x) => x.mode)).toEqual(["rail", "bus"]);
  });

  it("features carry index, symbol mode and major/minor", () => {
    const fc = stopFeatures(data);
    expect(fc.features).toHaveLength(4);
    expect(fc.features[0].properties).toMatchObject({ i: 0, m: "rail", big: 1 });
    expect(fc.features[1].properties).toMatchObject({ m: "bus", big: 0 });
    expect(fc.features[2].properties).toMatchObject({ m: "aerial", big: 0 });
  });

  it("validity text and state", () => {
    expect(validityText(data.source)).toBe("Fahrplan 2027, gültig 13.12.2026–11.12.2027");
    expect(validityState(data.source, new Date(2027, 5, 1))).toBe("ok");
    expect(validityState(data.source, new Date(2027, 11, 12))).toBe("expired");
    expect(validityState(data.source, new Date(2026, 11, 12))).toBe("future");
    expect(validityText({ ...data.source, valid_from: null, valid_to: null })).toBe(
      "Fahrplan 2027, Gültigkeit unbekannt",
    );
  });

  it("stationboard by stop number, none without", () => {
    expect(boardUrl(data.stops[0])).toBe(
      "https://transport.opendata.ch/v1/stationboard?id=8507380&limit=8",
    );
    expect(boardUrl(data.stops[1])).toBeNull();
  });
});

describe("stops at route ends", () => {
  const ix = indexStops(data);

  it("finds stops nearby, nearest first", () => {
    const n = stopsNear(ix, 8.033, 46.6244, 1500);
    expect(n.map((x) => data.stops[x.i][0])).toEqual([
      "Grindelwald",
      "Grindelwald First",
      "Grindelwald, Terminal",
    ]);
  });

  it("normalises spellings", () => {
    expect(normName("Grindelwald, Terminal")).toBe(normName("Grindelwald  Terminal"));
  });

  it("same name as pt_start wins over the nearest stop", () => {
    const r = stopsForRoute(ix, {
      start: { name: "A", lon: 8.033, lat: 46.6244 },
      end: { name: "B", lon: 8.0386, lat: 46.6264 },
      type: "one-way",
      pt_start: "Grindelwald Terminal",
      pt_end: null,
    });
    expect(r.start && data.stops[r.start.i][0]).toBe("Grindelwald, Terminal");
    expect(r.start?.by).toBe("name");
    // no name at the end: the nearest stop within 400 m
    expect(r.end && data.stops[r.end.i][0]).toBe("Grindelwald First");
    expect(r.end?.by).toBe("near");
  });

  it("loops have no separate end; nothing nearby gives null", () => {
    const r = stopsForRoute(ix, {
      start: { name: "A", lon: 7.0, lat: 46.0 },
      end: { name: "B", lon: 7.5, lat: 46.5 },
      type: "loop",
      pt_start: "Bern",
      pt_end: "Bern",
    });
    expect(r).toEqual({ start: null, end: null });
  });
});

// node:fs without @types/node (tests only), as in lifts.test.ts
type Fs = { existsSync(p: string): boolean; readFileSync(p: string, enc: string): string };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const existsSync = (p: string) => fs.existsSync(p);
const readFileSync = (p: string, enc: string) => fs.readFileSync(p, enc);

describe("real file (if built)", () => {
  const path = "data/stops.json";
  it.skipIf(!existsSync(path))("is valid, compact and has lines everywhere", () => {
    const d = JSON.parse(readFileSync(path, "utf-8")) as unknown;
    expect(isStopsData(d)).toBe(true);
    const sd = d as StopsData;
    expect(sd.stops.length).toBeGreaterThan(10000);
    for (const s of sd.stops) {
      expect(s[5].length).toBeGreaterThan(0);
      for (const e of s[5]) expect(sd.lines[e[0]]).toBeTruthy();
    }
    const bern = sd.stops.find((s) => s[0] === "Bern");
    expect(bern && stopModes(sd, bern[3])).toContain("rail");
  });
});
