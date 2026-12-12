import { describe, expect, it } from "vitest";
import {
  addHike,
  applyDoneOn,
  badges,
  inYear,
  loggedHikes,
  ownAsHiked,
  mergeEntry,
  migrateUserData,
  monthStreaks,
  monthly,
  neverVisitedRegions,
  normalizeEntry,
  removeHike,
  replaceHike,
  similarRoutes,
  statsOf,
  timeline,
  yearsWithHikes,
} from "../src/logic/hikelog";
import { exportUserData, mergeUserData, parseUserImport } from "../src/logic/userio";
import type { UserData } from "../src/types";
import { mkRoute } from "./fixtures";

const routes = [
  mkRoute({
    id: "a",
    region: "Wallis",
    canton: ["VS"],
    distance_km: 10,
    ascent_m: 500,
    duration_h: 3,
    high_point_m: 2000,
    sac: "T2",
  }),
  mkRoute({
    id: "b",
    region: "Tessin",
    canton: ["TI"],
    distance_km: 20,
    ascent_m: 1200,
    duration_h: 6,
    high_point_m: 3100,
    sac: "T4",
  }),
  mkRoute({
    id: "c",
    region: "Jura",
    canton: ["JU", "NE"],
    distance_km: 5,
    ascent_m: 100,
    duration_h: 1.5,
    high_point_m: 900,
    sac: "T1",
  }),
  mkRoute({
    id: "d",
    region: "Wallis",
    canton: ["VS"],
    distance_km: 11,
    ascent_m: 450,
    high_point_m: 2100,
    sac: "T2",
    score: 90,
  }),
  mkRoute({ id: "e", region: "Wallis", canton: ["VS"], distance_km: 30, sac: "T2", score: 95 }),
];
const find = (id: string) => routes.find((r) => r.id === id);

const user: UserData = {
  a: { hikes: [{ date: "2026-03-01" }, { date: "2025-12-24", rating: 5 }] },
  b: { hikes: [{ date: "2026-04-10", durationH: 7.5, note: "Nebel" }] },
  c: { doneOn: "2026-05-02" },
  zzz: { hikes: [{ date: "2026-05-03" }] },
};
const list = loggedHikes(migrateUserData(user), find);

describe("migration", () => {
  it("legacy doneOn becomes one hike and stays mirrored", () => {
    expect(normalizeEntry({ doneOn: "2026-05-02", rating: 3 })).toEqual({
      rating: 3,
      doneOn: "2026-05-02",
      hikes: [{ date: "2026-05-02" }],
    });
  });
  it("sorts hikes, doneOn = latest, drops invalid entries", () => {
    const e = normalizeEntry({
      hikes: [{ date: "2026-06-01" }, { date: "2026-02-30" }, { date: "2025-01-01", rating: 9 }],
    });
    expect(e.hikes).toEqual([{ date: "2025-01-01" }, { date: "2026-06-01" }]);
    expect(e.doneOn).toBe("2026-06-01");
  });
  it("migrateUserData tolerates garbage and empty entries", () => {
    expect(migrateUserData(null)).toEqual({});
    expect(migrateUserData({ a: "x", b: {}, c: { doneOn: "kaputt" } })).toEqual({});
  });
  it("add / replace / remove keep doneOn in sync", () => {
    let e = addHike(undefined, { date: "2026-01-02", note: "  hi  " });
    e = addHike(e, { date: "2026-03-04" });
    expect(e.doneOn).toBe("2026-03-04");
    expect(e.hikes![0].note).toBe("hi");
    e = replaceHike(e, 1, { date: "2025-01-01" });
    expect(e.hikes!.map((h) => h.date)).toEqual(["2025-01-01", "2026-01-02"]);
    e = removeHike(e, 1);
    expect(e.doneOn).toBe("2025-01-01");
    e = removeHike(e, 0);
    expect(e).toEqual({});
  });
  it("applyDoneOn (route cards): set once, undefined removes the latest", () => {
    let e = applyDoneOn(undefined, "2026-05-05");
    e = applyDoneOn(e, "2026-05-05");
    expect(e.hikes).toHaveLength(1);
    e = applyDoneOn(addHike(e, { date: "2026-06-06" }), undefined);
    expect(e.doneOn).toBe("2026-05-05");
  });
  it("old v1 export file still imports", () => {
    const text = JSON.stringify({
      app: "wanderrouten-schweiz",
      version: 1,
      exported: "2026-12-12T10:00:00Z",
      user: { a: { doneOn: "2026-08-14", rating: 4 } },
    });
    const res = parseUserImport(text);
    expect(res).toEqual({
      ok: true,
      user: { a: { rating: 4, doneOn: "2026-08-14", hikes: [{ date: "2026-08-14" }] } },
      ownRoutes: [],
    });
  });
  it("v2 export roundtrip, no duplicate doneOn in the file", () => {
    const u = migrateUserData(user);
    const text = exportUserData(u, new Date("2026-12-12T10:00:00Z"));
    expect(JSON.parse(text).version).toBe(2);
    expect(text).not.toContain("doneOn");
    expect(parseUserImport(text)).toEqual({ ok: true, user: u, ownRoutes: [] });
  });
  it("rejects broken hikes and unknown versions", () => {
    const wrap = (hikes: unknown, version = 2) =>
      JSON.stringify({
        app: "wanderrouten-schweiz",
        version,
        exported: "2026-12-12T10:00:00Z",
        user: { a: { hikes } },
      });
    expect(parseUserImport(wrap([{ date: "2026-13-01" }])).ok).toBe(false);
    expect(parseUserImport(wrap([{ date: "2026-01-01", rating: 7 }])).ok).toBe(false);
    expect(parseUserImport(wrap([{ date: "2026-01-01", x: 1 }])).ok).toBe(false);
    expect(parseUserImport(wrap("nope")).ok).toBe(false);
    expect(parseUserImport(wrap([], 3)).ok).toBe(false);
  });
  it("import merges hikes instead of overwriting the local log", () => {
    const cur: UserData = { a: { hikes: [{ date: "2026-01-01" }, { date: "2026-02-02" }] } };
    const imp: UserData = {
      a: { hikes: [{ date: "2026-02-02" }, { date: "2026-03-03" }], rating: 4 },
    };
    const m = mergeUserData(cur, imp);
    expect(m.a.hikes!.map((h) => h.date)).toEqual(["2026-01-01", "2026-02-02", "2026-03-03"]);
    expect(m.a.rating).toBe(4);
    expect(mergeEntry(undefined, imp.a).doneOn).toBe("2026-03-03");
  });
});

describe("stats", () => {
  it("lists only known routes, newest first", () => {
    expect(list.map((l) => l.routeId)).toEqual(["c", "b", "a", "a"]);
    expect(yearsWithHikes(list)).toEqual([2026, 2025]);
  });
  it("sums per year; own time beats the route estimate", () => {
    const s = statsOf(inYear(list, 2026));
    expect(s.count).toBe(3);
    expect(s.routes).toBe(3);
    expect(s.km).toBe(35);
    expect(s.ascentM).toBe(1800);
    expect(s.hours).toBe(3 + 7.5 + 1.5);
    expect(s.hoursEstimated).toBe(2);
    expect(s.highest?.m).toBe(3100);
    expect(s.longest?.routeId).toBe("b");
    expect(s.regions).toEqual(["Jura", "Tessin", "Wallis"]);
    expect(s.cantons).toEqual(["JU", "NE", "TI", "VS"]);
  });
  it("all years and empty list", () => {
    expect(statsOf(list).count).toBe(4);
    expect(statsOf([])).toMatchObject({ count: 0, km: 0, highest: null, longest: null });
  });
  it("repeats count again (km of each hike)", () => {
    const u = migrateUserData({ a: { hikes: [{ date: "2026-01-01" }, { date: "2026-01-02" }] } });
    expect(statsOf(loggedHikes(u, find)).km).toBe(20);
  });
  it("monthly bars", () => {
    const m = monthly(list, 2026);
    expect(m.count).toEqual([0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(m.km[3]).toBe(20);
    expect(monthly(list, null).count[11]).toBe(1);
    expect(monthly(list, 1999).count.every((x) => x === 0)).toBe(true);
  });
  it("timeline groups year → month, newest first", () => {
    const t = timeline(list);
    expect(t.map((y) => y.year)).toEqual([2026, 2025]);
    expect(t[0].months.map((m) => m.month)).toEqual([5, 4, 3]);
    expect(t[1].months[0].items[0].routeId).toBe("a");
  });
  it("regions never visited", () => {
    expect(neverVisitedRegions(routes, ["Wallis"])).toEqual(["Jura", "Tessin"]);
  });
});

describe("streaks", () => {
  it("counts consecutive months, across year end", () => {
    expect(
      monthStreaks(["2025-11-03", "2025-12-24", "2026-01-05", "2026-03-01"], "2026-03-15"),
    ).toEqual({
      current: 1,
      longest: 3,
    });
  });
  it("current streak survives while the previous month counts", () => {
    expect(monthStreaks(["2026-09-01", "2026-10-01", "2026-11-30"], "2026-12-12").current).toBe(3);
    expect(monthStreaks(["2026-09-01", "2026-10-01"], "2026-12-12")).toEqual({
      current: 0,
      longest: 2,
    });
    expect(monthStreaks([], "2026-12-12")).toEqual({ current: 0, longest: 0 });
  });
  it("several hikes in a month count once", () => {
    expect(monthStreaks(["2026-05-01", "2026-05-02", "2026-05-03"], "2026-05-10").longest).toBe(1);
  });
});

describe("badges", () => {
  const regions = ["Wallis", "Tessin", "Jura"];
  const get = (l: typeof list, id: string) => badges(l, regions).find((b) => b.id === id)!;
  it("derives milestones with the date they were reached", () => {
    expect(get(list, "first").earnedOn).toBe("2025-12-24");
    expect(get(list, "t4").earnedOn).toBe("2026-04-10");
    expect(get(list, "t3").earnedOn).toBe("2026-04-10");
    expect(get(list, "h3000").earnedOn).toBe("2026-04-10");
    expect(get(list, "regions").earnedOn).toBe("2026-05-02");
    expect(get(list, "km100").earnedOn).toBeNull();
    expect(get(list, "km100").progress).toEqual({ value: 45, target: 100, unit: "km" });
    expect(get(list, "n10").progress?.value).toBe(4);
  });
  it("3-month streak badge", () => {
    expect(get(list, "streak3").earnedOn).toBe("2026-05-02");
  });
  it("nothing earned without hikes", () => {
    expect(badges([], regions).every((b) => b.earnedOn === null)).toBe(true);
  });
});

describe("similar routes", () => {
  it("same region + SAC + length ±30 %, not hiked, by score", () => {
    const s = similarRoutes(list, migrateUserData(user), routes)!;
    expect(s.base.id).toBe("a");
    expect(s.items.map((r) => r.id)).toEqual(["d"]);
  });
  it("needs a well rated hike", () => {
    const u = migrateUserData({ a: { hikes: [{ date: "2026-01-01", rating: 2 }] } });
    expect(similarRoutes(loggedHikes(u, find), u, routes)).toBeNull();
  });
});

describe("own time", () => {
  it("parses common spellings", async () => {
    const { parseDurationH, fmtOwnTime } = await import("../src/logic/hikelog");
    expect(parseDurationH("")).toBeUndefined();
    expect(parseDurationH("4,5")).toBe(4.5);
    expect(parseDurationH("4:30")).toBe(4.5);
    expect(parseDurationH("4 h 30")).toBe(4.5);
    expect(parseDurationH("45 min")).toBe(0.75);
    expect(parseDurationH("6h")).toBe(6);
    expect(parseDurationH("abc")).toBeNull();
    expect(parseDurationH("0")).toBeNull();
    expect(parseDurationH("99")).toBeNull();
    expect(fmtOwnTime(4.5)).toBe("4:30 h");
  });
});

describe("own routes in the log", () => {
  it("count like catalogue routes, without region, canton or SAC grade", () => {
    const own = ownAsHiked({
      id: "own-a",
      name: "Eigene",
      km: 11.2,
      up: 535,
      minutes: 215,
      high: 2681,
    });
    expect(own).toMatchObject({
      region: "",
      canton: [],
      sac: null,
      duration_h: 215 / 60,
      own: true,
    });
    const list = loggedHikes({ "own-a": { hikes: [{ date: "2026-08-01", rating: 5 }] } }, (id) =>
      id === "own-a" ? own : undefined,
    );
    expect(list).toHaveLength(1);
    const s = statsOf(list);
    expect(s).toMatchObject({ count: 1, km: 11.2, ascentM: 535, regions: [], cantons: [] });
    expect(s.highest?.m).toBe(2681);
    // not a base for "similar routes" (no region / SAC grade to compare)
    expect(similarRoutes(list, {}, [])).toBeNull();
  });
});
