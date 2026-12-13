import { describe, expect, it } from "vitest";
import { planDay, rideHoursLines, type DayInput, type DayServices } from "../src/ownroute/day";
import type { Connection } from "../src/logic/connections";
import type { Ride } from "../src/ownroute/rides";
import { airWalk } from "../src/logic/access";

const ride: Ride = {
  id: "w1:0>1",
  sections: [{ liftId: "w1", from: 0, to: 1 }],
  from: { name: "Grindelwald (Firstbahn)", lon: 8.0418, lat: 46.625, z: 1067 },
  to: { name: "First", lon: 8.0538, lat: 46.6599, z: 2166 },
  name: "Firstbahn",
  kinds: ["gondola"],
  minutes: 25,
  rise: 1099,
  via: [],
};

const conn = (dep: string, arr: string, min: number): Connection => ({
  departure: `2026-07-14T${dep}:00+0200`,
  arrival: `2026-07-14T${arr}:00+0200`,
  minutes: min,
  transfers: 0,
  products: ["GB"],
  legs: [
    {
      line: "GB",
      direction: "First",
      from: "x",
      departure: `2026-07-14T${dep}:00+0200`,
      platform: null,
      to: "y",
      arrival: `2026-07-14T${arr}:00+0200`,
      walkMin: null,
    },
  ],
});

function services(over: Partial<DayServices> = {}): DayServices & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    drive: async () => {
      calls.push("drive");
      return { minutes: 92, km: 80 };
    },
    connections: async (from, to) => {
      calls.push(`conn ${from}→${to}`);
      if (from === "Grindelwald, Firstbahn") return [conn("09:15", "09:40", 25)];
      return [];
    },
    stopNear: async () => null,
    walk: async (a, b) => airWalk(Math.hypot((a.lon - b.lon) * 76_000, (a.lat - b.lat) * 111_000)),
    rideStops: async () => null,
    ...over,
  };
}

const base: DayInput = {
  date: "2026-07-14",
  prefs: { mode: "car", anchor: "arrive", time: "09:00" },
  origin: { name: "Bern", lon: 7.439, lat: 46.949, station: "Bern" },
  start: { name: "Grindelwald (Firstbahn)", lon: 8.0418, lat: 46.625 },
  end: { name: "Grindelwald (Firstbahn)", lon: 8.0418, lat: 46.625 },
  park: { name: "Parkplatz Firstbahn", lon: 8.0423, lat: 46.6245 },
  parts: [
    { kind: "ride", ride, hours: [{ name: "Firstbahn", oh: null }] },
    { kind: "walk", from: "First", to: "Faulhorn", minutes: 125, km: 5.6 },
    { kind: "walk", from: "Faulhorn", to: "First", minutes: 90, km: 5.6 },
    { kind: "ride", ride: { ...ride, from: ride.to, to: ride.from, rise: -1099 }, hours: [] },
  ],
};

describe("day plan of an own route (Auto → Parkplatz → Bahn hinauf → Wanderung → Bahn hinunter)", () => {
  it("rides count on the clock, not as walking time; OSM time without timetable is labelled", async () => {
    const r = await planDay(base, services());
    expect(r.walkMin).toBe(215);
    expect(r.rideMin).toBe(50); // 2 × 25 min (OSM), no timetable
    const rides = r.steps.filter((s) => s.cls === "is-ride");
    expect(rides).toHaveLength(2);
    expect(rides[0].lines.join(" ")).toMatch(/Fahrzeit laut OSM 25 min · Abfahrtszeiten ungeprüft/);
    expect(rides[0].lines.join(" ")).toMatch(/Betriebszeiten ungeprüft/);
    // start 09:00, ride 25, walk 215, ride 25 → 13:25
    expect(r.hikeStart).toBe(9 * 60);
    expect(r.hikeEnd).toBe(9 * 60 + 25 + 215 + 25);
  });
  it("by car: leave home so the car park and the walk to the start fit; back to the same car park", async () => {
    const sv = services();
    const r = await planDay(base, sv);
    const first = r.steps[0];
    expect(first.title).toBe("Losfahren ab Bern");
    expect(first.lines[0]).toMatch(/Parkplatz Firstbahn/);
    // 92 min drive + walk from the car park, rounded down to 5 min
    expect(r.leave).toBeLessThanOrEqual(9 * 60 - 92);
    expect(r.leave! % 5).toBe(0);
    expect(r.steps.some((s) => s.title === "Fussweg Parkplatz → Grindelwald (Firstbahn)")).toBe(
      true,
    );
    expect(r.home).not.toBeNull();
    expect(r.steps.at(-1)?.title).toBe("Zurück in Bern");
    expect(sv.calls.filter((c) => c === "drive")).toHaveLength(2);
  });
  it("uses the timetable of the lift when both stations have a stop (waiting counted)", async () => {
    const r = await planDay(
      base,
      services({
        rideStops: async (rd) =>
          rd.from.name.startsWith("Grindelwald")
            ? { from: "Grindelwald, Firstbahn", to: "First" }
            : null,
      }),
    );
    const up = r.steps.find((s) => s.cls === "is-ride")!;
    expect(up.at).toBe(9 * 60 + 15);
    expect(up.until).toBe(9 * 60 + 40);
    expect(up.lines[0]).toMatch(/Abfahrt 09:15, an 09:40 \(Fahrplan/);
    expect(r.waitMin).toBe(15);
  });
  it("no ride time at all: nothing invented, flagged", async () => {
    const r = await planDay(
      { ...base, parts: [{ kind: "ride", ride: { ...ride, minutes: null }, hours: [] }] },
      services(),
    );
    expect(r.ridesUnknown).toBe(1);
    expect(r.steps.find((s) => s.cls === "is-ride")!.lines[0]).toMatch(/nicht erfasst/);
    expect(r.notes.join(" ")).toMatch(/keine erfasste Fahrzeit/);
  });
  it("without a home: the plan starts at the trailhead and says why", async () => {
    const r = await planDay({ ...base, origin: null }, services());
    expect(r.leave).toBeNull();
    expect(r.notes[0]).toMatch(/Mein Zuhause/);
  });
  it("by train/bus: nearest stops, connection there and back", async () => {
    const sv = services({
      stopNear: async (pt) =>
        pt.lat > 46.9
          ? { name: "Bern", lon: 7.439, lat: 46.949 }
          : { name: "Grindelwald", lon: 8.0324, lat: 46.6245 },
      connections: async (from, to) =>
        from === "Bern" && to === "Grindelwald"
          ? [conn("06:34", "08:39", 125)]
          : from === "Grindelwald" && to === "Bern"
            ? [conn("15:20", "17:26", 126)]
            : [],
    });
    const r = await planDay({ ...base, prefs: { ...base.prefs, mode: "pt" } }, sv);
    expect(r.leave).toBe(6 * 60 + 34);
    expect(r.steps.some((s) => s.title.startsWith("Fussweg Grindelwald →"))).toBe(true);
    expect(r.home).toBe(17 * 60 + 26);
  });
  it("opening hours from OSM: evaluated where possible, else verbatim; closed is a warning", () => {
    const open = rideHoursLines([{ name: "A", oh: "Jun-Oct 08:00-17:30" }], "2026-07-14", 9 * 60);
    expect(open.closed).toBe(false);
    expect(open.lines[0]).toMatch(/laut OSM in Betrieb \(08:00–17:30\)/);
    const shut = rideHoursLines([{ name: "A", oh: "Jun-Oct 08:00-17:30" }], "2026-12-14", 9 * 60);
    expect(shut.closed).toBe(true);
    const raw = rideHoursLines([{ name: "A", oh: "Mo-Su sunrise-sunset" }], "2026-07-14", 600);
    expect(raw.lines[0]).toMatch(/nicht ausgewertet/);
  });
});

describe("opening hours of a chained lift", () => {
  it("one line per lift name, not per OSM way", () => {
    const r = rideHoursLines(
      [
        { name: "Firstbahn", oh: null },
        { name: "Firstbahn", oh: null },
        { name: "Firstbahn", oh: null },
      ],
      "2026-07-14",
      600,
    );
    expect(r.lines).toEqual(["Betriebszeiten ungeprüft (nicht in OSM erfasst)"]);
  });
});
