import { describe, expect, it } from "vitest";
import type { Poi } from "../src/types";
import {
  connectionsUrl,
  earliestArrival,
  firstRide,
  isoMs,
  parseConnections,
  type ApiConnection,
} from "../src/logic/connections";
import { driveUrl, parkWalkMinutes, parseDrive } from "../src/logic/car";
import {
  BREAK_MIN,
  dayMinToQuery,
  dayTotals,
  daylight,
  hikeOnClock,
  hmToMin,
  isoToDayMin,
  kmAtMinutes,
  latestStart,
  minToHm,
  minutesAtKm,
  normalizePrefs,
  outboundQuery,
  pickOutbound,
  pickReturn,
  planBreaks,
  walkProfile,
} from "../src/logic/trip";

/* Recorded answers (shortened), transport.opendata.ch 2026-12-12:
   /v1/connections?from=Bern&to=Noiraigue&date=2026-12-14&time=08:30&isArrivalTime=1 */
const leg = (
  cat: string | null,
  num: string | null,
  to: string | null,
  from: string,
  dep: string,
  plat: string | null,
  arrSt: string,
  arr: string,
  walk: number | null = null,
) => ({
  journey: cat ? { category: cat, number: num, to } : null,
  walk: walk != null ? { duration: walk } : null,
  departure: { station: { name: from }, departure: dep, platform: plat },
  arrival: { station: { name: arrSt }, arrival: arr },
});
const D = "2026-12-14T";
const ARRIVAL_SAMPLE: { connections: ApiConnection[] } = {
  connections: [
    {
      from: { departure: `${D}05:53:00+0100`, platform: "7" },
      to: { arrival: `${D}07:03:00+0100` },
      duration: "00d01:10:00",
      transfers: 1,
      products: ["IR 66", "R"],
      sections: [
        leg(
          "IR",
          "66",
          "La Chaux-de-Fonds",
          "Bern",
          `${D}05:53:00+0100`,
          "7",
          "Neuchâtel",
          `${D}06:28:00+0100`,
        ),
        leg(
          "R",
          "21",
          "Buttes",
          "Neuchâtel",
          `${D}06:41:00+0100`,
          "1",
          "Noiraigue",
          `${D}07:03:00+0100`,
        ),
      ],
    },
    {
      from: { departure: `${D}06:12:00+0100`, platform: "49" },
      to: { arrival: `${D}07:34:00+0100` },
      duration: "00d01:22:00",
      transfers: 2,
      products: ["IR 65", "IC 51", "R"],
      sections: [],
    },
    {
      from: { departure: `${D}06:08:00+0100`, platform: "13A-C" },
      to: { arrival: `${D}07:34:00+0100` },
      duration: "00d01:26:00",
      transfers: 1,
      products: ["S5", "R"],
      sections: [],
    },
    {
      from: { departure: `${D}06:53:00+0100`, platform: "6" },
      to: { arrival: `${D}08:03:00+0100` },
      duration: "00d01:10:00",
      transfers: 1,
      products: ["IR 66", "R"],
      sections: [
        leg(
          "IR",
          "66",
          "La Chaux-de-Fonds",
          "Bern",
          `${D}06:53:00+0100`,
          "6",
          "Neuchâtel",
          `${D}07:28:00+0100`,
        ),
        leg(
          "R",
          "21",
          "Buttes",
          "Neuchâtel",
          `${D}07:41:00+0100`,
          "2",
          "Noiraigue",
          `${D}08:03:00+0100`,
        ),
      ],
    },
  ],
};
/* from=Ausserberg, Dorf (a connection that starts with a walk, journey null, walk in seconds) */
const WALK_SAMPLE: { connections: ApiConnection[] } = {
  connections: [
    {
      from: { departure: `${D}17:51:00+0100`, platform: null },
      to: { arrival: `${D}19:07:00+0100` },
      duration: "00d01:16:00",
      transfers: 2,
      products: ["RE 1", "R 91", "B 592"],
      sections: [
        leg(
          null,
          null,
          null,
          "Ausserberg, Dorf",
          `${D}17:51:00+0100`,
          null,
          "Ausserberg",
          `${D}18:04:00+0100`,
          780,
        ),
        leg(
          "RE",
          "1",
          "Domodossola (I)",
          "Ausserberg",
          `${D}18:10:00+0100`,
          "2",
          "Visp",
          `${D}18:20:00+0100`,
        ),
      ],
    },
  ],
};
/* routing.openstreetmap.de/routed-car/route/v1/driving/7.4391,46.9488;6.7247,46.9306 */
const OSRM_SAMPLE = {
  code: "Ok",
  routes: [{ legs: [], weight: 4694.7, duration: 4680.8, distance: 75791.3 }],
  waypoints: [],
};

const flat = (km: number) => {
  const d = Array.from({ length: km * 100 + 1 }, (_, i) => i * 10);
  return { d, z: d.map(() => 500) };
};
const poi = (kind: Poi["kind"], km: number, name: string | null = null, dist = 10): Poi => ({
  kind,
  km,
  name,
  dist_to_track_m: dist,
  lat: 46,
  lon: 7,
  osm: "",
  tags: {},
});

describe("trip settings", () => {
  it("falls back to defaults for missing or broken values", () => {
    expect(normalizePrefs(null)).toEqual({ mode: "pt", anchor: "arrive", time: "08:30" });
    expect(normalizePrefs({ mode: "car", anchor: "depart", time: "7:5" })).toEqual({
      mode: "car",
      anchor: "depart",
      time: "08:30",
    });
  });
  it("asks the timetable for arrival-based search when the trailhead time is given", () => {
    expect(outboundQuery({ mode: "pt", anchor: "arrive", time: "08:30" })).toEqual({
      time: "08:30",
      arrival: true,
    });
    expect(outboundQuery({ mode: "pt", anchor: "depart", time: "07:00" }).arrival).toBe(false);
    const u = new URL(connectionsUrl("Bern", "Noiraigue", "2026-12-14", "08:30", true));
    expect(u.searchParams.get("isArrivalTime")).toBe("1");
    expect(u.searchParams.getAll("fields[]")).toContain("connections/sections/departure/platform");
    expect(
      new URL(connectionsUrl("Bern", "Noiraigue", "2026-12-14", "08:30")).searchParams.has(
        "isArrivalTime",
      ),
    ).toBe(false);
  });
});

describe("clock arithmetic", () => {
  it("converts between HH:MM, minutes and API times", () => {
    expect(hmToMin("08:30")).toBe(510);
    expect(minToHm(510)).toBe("08:30");
    expect(minToHm(1440 + 15)).toBe("00:15 (+1)");
    expect(isoToDayMin("2026-12-14T07:34:00+0100", "2026-12-14")).toBe(454);
    expect(isoToDayMin("2026-12-15T00:10:00+0100", "2026-12-14")).toBe(1450);
    expect(dayMinToQuery("2026-12-31", 1450)).toEqual({ date: "2027-01-01", time: "00:10" });
    expect(isoMs("2026-12-14T07:34:00+0100")).toBe(Date.parse("2026-12-14T07:34:00+01:00"));
  });
  it("shifts the rest of the hike by each break", () => {
    const h = hikeOnClock(510, 240, [
      { kind: "short", poi: null, walkMin: 60, km: 4, minutes: 15 },
      { kind: "lunch", poi: null, walkMin: 120, km: 8, minutes: 45 },
    ]);
    expect(h.breaks.map((b) => [b.at, b.until])).toEqual([
      [570, 585],
      [645, 690],
    ]);
    expect(h.end).toBe(510 + 240 + 60);
    expect(h.breakMin).toBe(60);
    expect(latestStart(h, "16:45")).toBe(1005 - 300);
    const t = dayTotals(h, 450, 900);
    expect(t.travelMin).toBe(60 + 90);
    expect(dayTotals(h, null, 900).travelMin).toBeNull();
  });
  it("checks the end against sunset", () => {
    expect(daylight(16 * 60 + 10, "16:45")).toBe("tight");
    expect(daylight(15 * 60, "16:45")).toBe("ok");
    expect(daylight(17 * 60, "16:45")).toBe("late");
    expect(daylight(17 * 60, null)).toBeNull();
  });
});

describe("break suggestions", () => {
  const p = flat(16); // 16 km flat ≈ 3 h 48 min
  const cum = walkProfile(p, 240);
  it("scales the profile to the route's walking time and maps km ↔ minutes", () => {
    expect(cum[cum.length - 1]).toBeCloseTo(240, 5);
    expect(minutesAtKm(p.d, cum, 8)).toBeCloseTo(120, 0);
    expect(kmAtMinutes(p.d, cum, 120)).toBeCloseTo(8, 1);
  });
  it("puts lunch at the restaurant closest to half time and short breaks at viewpoints", () => {
    const plan = planBreaks(
      [
        poi("food", 3, "Beizli früh"),
        poi("hut", 7.5, "Hütte Mitte"),
        poi("viewpoint", 12, "Aussicht"),
        poi("viewpoint", 8, "Zu nah am Mittag"),
        poi("water", 2, null),
        poi("food", 15.9, "Restaurant am Ziel"),
        poi("viewpoint", 10, "Zu weit weg", 500),
      ],
      p.d,
      cum,
    );
    const lunch = plan.breaks.find((b) => b.kind === "lunch")!;
    expect(lunch.poi?.name).toBe("Hütte Mitte");
    expect(lunch.minutes).toBe(BREAK_MIN.lunch);
    const short = plan.breaks.filter((b) => b.kind === "short");
    expect(short.map((b) => b.poi?.name)).toEqual(["Beizli früh", "Aussicht"]);
    expect(plan.foodOnWay).toBe(true);
    expect(plan.foodAtEnd?.name).toBe("Restaurant am Ziel");
    // sorted by walking time
    expect(plan.breaks.map((b) => b.walkMin)).toEqual(
      [...plan.breaks.map((b) => b.walkMin)].sort((a, b) => a - b),
    );
  });
  it("suggests a picnic and provisions when there is no place to eat", () => {
    const plan = planBreaks([poi("viewpoint", 7, "Grat")], p.d, cum);
    expect(plan.foodOnWay).toBe(false);
    expect(plan.breaks[0]).toMatchObject({ kind: "picnic", minutes: BREAK_MIN.picnic });
    expect(plan.breaks[0].poi?.name).toBe("Grat");
    const bare = planBreaks([], p.d, cum);
    expect(bare.breaks).toHaveLength(1);
    expect(bare.breaks[0].poi).toBeNull();
    expect(bare.breaks[0].km).toBeCloseTo(8, 1);
  });
  it("has no lunch on short hikes", () => {
    const s = flat(5);
    const c = walkProfile(s, 75);
    const plan = planBreaks([poi("food", 2.5, "Beiz"), poi("viewpoint", 3, "Blick")], s.d, c);
    expect(plan.breaks.map((b) => b.kind)).toEqual(["short"]);
    expect(plan.breaks[0].poi?.name).toBe("Blick");
  });
});

describe("parsing API answers", () => {
  it("reads lines, platforms and walks from transport.opendata.ch", () => {
    const cs = parseConnections(ARRIVAL_SAMPLE);
    expect(cs).toHaveLength(4);
    expect(cs[3].platform).toBe("6");
    expect(firstRide(cs[3])).toMatchObject({
      line: "IR 66",
      direction: "La Chaux-de-Fonds",
      from: "Bern",
      platform: "6",
    });
    const w = parseConnections(WALK_SAMPLE)[0];
    expect(w.legs?.[0]).toMatchObject({ line: null, walkMin: 13 });
    expect(firstRide(w)?.line).toBe("RE 1");
  });
  it("picks the latest connection that is still in time, or the earliest arrival", () => {
    const cs = parseConnections(ARRIVAL_SAMPLE);
    const date = "2026-12-14";
    const arrive = pickOutbound(cs, date, { mode: "pt", anchor: "arrive", time: "08:30" });
    expect(arrive?.departure).toBe(`${D}06:53:00+0100`);
    // two arrive 07:34: take the one leaving later
    const a2 = pickOutbound(cs, date, { mode: "pt", anchor: "arrive", time: "07:40" });
    expect(a2?.departure).toBe(`${D}06:12:00+0100`);
    expect(pickOutbound(cs, date, { mode: "pt", anchor: "arrive", time: "06:00" })).toBeNull();
    const dep = pickOutbound(cs, date, { mode: "pt", anchor: "depart", time: "06:00" });
    expect(dep?.arrival).toBe(`${D}07:34:00+0100`);
    expect(dep?.transfers).toBe(1);
    expect(pickReturn(cs, date, 6 * 60 + 30)?.departure).toBe(`${D}06:53:00+0100`);
    expect(earliestArrival(cs)?.arrival).toBe(`${D}07:03:00+0100`);
  });
  it("reads driving time and distance from OSRM", () => {
    expect(parseDrive(OSRM_SAMPLE)).toEqual({ minutes: 4680.8 / 60, km: 75.7913 });
    expect(parseDrive({ code: "NoRoute", routes: [] })).toBeNull();
    expect(driveUrl({ lat: 46.9488, lon: 7.4391 }, { lat: 46.9306, lon: 6.7247 })).toContain(
      "/driving/7.43910,46.94880;6.72470,46.93060?",
    );
    expect(parkWalkMinutes(150)).toBe(2);
    expect(parkWalkMinutes(5)).toBe(1);
  });
});
