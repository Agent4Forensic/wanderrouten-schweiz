import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, type Filters, type UserData } from "../src/types";
import { activeFilterCount, filterRoutes, seasonCovers, tierCounts } from "../src/logic/filter";
import { sortRoutes } from "../src/logic/sort";
import { mkRoute, syntheticRoutes } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();
const BERN = { name: "Bern", lat: 46.949, lon: 7.43713, kind: "city" as const };

const routes = [
  mkRoute({ id: "a", sac: "T1", duration_h: 2, region: "Wallis" }),
  mkRoute({ id: "b", sac: "T3", duration_h: 5, region: "Tessin" }),
  mkRoute({ id: "c", sac: null, duration_h: null, start: null, region: "Wallis" }),
  mkRoute({ id: "d", sac: "T2", duration_h: 4, season: { from: 6, to: 9 } }),
  mkRoute({ id: "e", sac: "T2", duration_h: 3, season: { from: 11, to: 4 } }),
];

describe("filterRoutes", () => {
  it("returns all with default filters (all tiers on)", () => {
    expect(filterRoutes(routes, DEFAULT_FILTERS, {})).toHaveLength(routes.length);
    expect(DEFAULT_FILTERS.tiers).toEqual(["empfohlen", "schweizmobil", "osm"]);
  });

  it("SAC multi-select; null SAC only without SAC filter", () => {
    expect(ids(filterRoutes(routes, f({ sac: ["T1", "T3"] }), {}))).toEqual(["a", "b"]);
    expect(ids(filterRoutes(routes, f({ sac: [] }), {}))).toContain("c");
  });

  it("max walking time excludes longer and unknown durations", () => {
    expect(ids(filterRoutes(routes, f({ maxDurationH: 3 }), {}))).toEqual(["a", "e"]);
  });

  it("max distance and max ascent; unknown values excluded", () => {
    const rs = [
      mkRoute({ id: "s", distance_km: 8, ascent_m: 300 }),
      mkRoute({ id: "l", distance_km: 25, ascent_m: 1500 }),
      mkRoute({ id: "n", distance_km: null, ascent_m: null }),
    ];
    expect(ids(filterRoutes(rs, f({ maxDistanceKm: 10 }), {}))).toEqual(["s"]);
    expect(ids(filterRoutes(rs, f({ maxAscentM: 1500 }), {}))).toEqual(["l", "s"]);
  });

  it("region", () => {
    expect(ids(filterRoutes(routes, f({ region: "Tessin" }), {}))).toEqual(["b"]);
  });

  it("month: plain range, wrap-around and null season", () => {
    expect(ids(filterRoutes(routes, f({ months: [7] }), {}))).toEqual(["a", "b", "c", "d"]);
    expect(ids(filterRoutes(routes, f({ months: [1] }), {}))).toEqual(["a", "b", "c", "e"]);
    expect(ids(filterRoutes(routes, f({ months: [5] }), {}))).toEqual(["a", "b", "c"]);
    // several months: in season in any of them
    expect(ids(filterRoutes(routes, f({ months: [1, 7] }), {}))).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("seasonCovers handles wrap-around boundaries", () => {
    const s = { from: 11, to: 4 };
    expect(seasonCovers(s, 11)).toBe(true);
    expect(seasonCovers(s, 4)).toBe(true);
    expect(seasonCovers(s, 12)).toBe(true);
    expect(seasonCovers(s, 5)).toBe(false);
    expect(seasonCovers(s, 10)).toBe(false);
    expect(seasonCovers(null, 5)).toBe(true);
  });

  it("start place + radius (air-line to the route start); unknown start excluded", () => {
    const rs = [
      mkRoute({ id: "near", start: { name: "Gurten", lat: 46.92, lon: 7.44 } }),
      mkRoute({ id: "mid", start: { name: "Thun", lat: 46.758, lon: 7.628 } }),
      mkRoute({ id: "far", start: { name: "Lugano", lat: 46.0, lon: 8.95 } }),
      mkRoute({ id: "none", start: null }),
    ];
    expect(ids(filterRoutes(rs, f({ start: BERN, radiusKm: 5 }), {}))).toEqual(["near"]);
    expect(ids(filterRoutes(rs, f({ start: BERN, radiusKm: 30 }), {}))).toEqual(["mid", "near"]);
    expect(filterRoutes(rs, f({ start: BERN, radiusKm: 200 }), {})).toHaveLength(3);
  });

  it("source tiers and per-tier counts", () => {
    const rs = [
      mkRoute({ id: "e1", tier: "empfohlen" }),
      mkRoute({ id: "s1", tier: "schweizmobil" }),
      mkRoute({ id: "o1", tier: "osm" }),
      mkRoute({ id: "o2", tier: "osm", sac: "T5" }),
    ];
    const ff = f({ tiers: ["empfohlen", "schweizmobil"] });
    expect(ids(filterRoutes(rs, ff, {}))).toEqual(["e1", "s1"]);
    expect(tierCounts(rs, ff, {})).toEqual({ empfohlen: 1, schweizmobil: 1, osm: 2 });
    expect(tierCounts(rs, { ...ff, sac: ["T5"] }, {})).toEqual({
      empfohlen: 0,
      schweizmobil: 0,
      osm: 1,
    });
  });

  it("route form, network level, view, PT at start, known", () => {
    const rs = [
      mkRoute({ id: "loop", type: "loop", network: "nwn", poi_counts: { peak: 1 } }),
      mkRoute({ id: "oab", type: "out-and-back", network: "lwn", pt_start: "Bahnhof" }),
      mkRoute({ id: "ow", type: "one-way", network: null, tier: "empfohlen" }),
      mkRoute({ id: "wd", network: "iwn", wikidata: "Q1", poi_counts: { viewpoint: 2 } }),
    ];
    expect(ids(filterRoutes(rs, f({ types: ["loop", "out-and-back"] }), {}))).toEqual([
      "loop",
      "oab",
    ]);
    expect(ids(filterRoutes(rs, f({ networks: ["national"] }), {}))).toEqual(["loop", "wd"]);
    expect(ids(filterRoutes(rs, f({ networks: ["lokal"] }), {}))).toEqual(["oab"]);
    expect(ids(filterRoutes(rs, f({ view: true }), {}))).toEqual(["loop", "wd"]);
    expect(ids(filterRoutes(rs, f({ ptStart: true }), {}))).toEqual(["oab"]);
    expect(ids(filterRoutes(rs, f({ known: true }), {}))).toEqual(["ow", "wd"]);
  });

  it("family filter only keeps family_friendly === true", () => {
    const rs = [mkRoute({ id: "x", family_friendly: true }), mkRoute({ id: "y" })];
    expect(ids(filterRoutes(rs, f({ family: true }), {}))).toEqual(["x"]);
  });

  it("list filters use user data", () => {
    const user: UserData = {
      a: { bookmarked: true },
      b: { wish: true },
      d: { doneOn: "2026-08-01" },
    };
    expect(ids(filterRoutes(routes, f({ list: "bookmarked" }), user))).toEqual(["a"]);
    expect(ids(filterRoutes(routes, f({ list: "wish" }), user))).toEqual(["b"]);
    expect(ids(filterRoutes(routes, f({ list: "done" }), user))).toEqual(["d"]);
    expect(ids(filterRoutes(routes, f({ list: "open" }), user))).toEqual(["a", "b", "c", "e"]);
  });

  it("search is case- and diacritics-insensitive over several fields", () => {
    const rs = [
      mkRoute({ id: "z", name: "Uetliberg", region: "Zürich", canton: ["ZH"] }),
      mkRoute({ id: "g", name: "Grat", pt_start: "Grünsee" }),
      mkRoute({
        id: "o",
        name: "X",
        osm_relation: { id: 1, name: "Via Alpina Étape 5", url: "" },
      }),
      mkRoute({ id: "s", name: "Y", start: { name: "Göschenen", lat: 46.6, lon: 8.6 } }),
    ];
    expect(ids(filterRoutes(rs, f({ query: "zurich" }), {}))).toEqual(["z"]);
    expect(ids(filterRoutes(rs, f({ query: "ZÜRICH" }), {}))).toEqual(["z"]);
    expect(ids(filterRoutes(rs, f({ query: "grunsee" }), {}))).toEqual(["g"]);
    expect(ids(filterRoutes(rs, f({ query: "etape alpina" }), {}))).toEqual(["o"]);
    expect(ids(filterRoutes(rs, f({ query: "goschenen" }), {}))).toEqual(["s"]);
    expect(ids(filterRoutes(rs, f({ query: "zh" }), {}))).toEqual(["z"]);
    expect(filterRoutes(rs, f({ query: "nirgendwo" }), {})).toHaveLength(0);
    expect(filterRoutes(rs, f({ query: "   " }), {})).toHaveLength(4);
  });

  it("filters combine", () => {
    expect(ids(filterRoutes(routes, f({ sac: ["T2"], maxDurationH: 3 }), {}))).toEqual(["e"]);
  });

  it("activeFilterCount", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount(f({ sac: ["T1"], months: [3], start: BERN }))).toBe(3);
    expect(activeFilterCount(f({ tiers: ["empfohlen"], view: true }))).toBe(2);
  });
});

describe("performance (5'000 synthetic routes)", () => {
  const big = syntheticRoutes(5000);
  it("filter + sort stay well below the budget", () => {
    // warm-up builds the search-text cache once (as on first render in the app)
    filterRoutes(big, f({ query: "alpli" }), {});
    const t0 = performance.now();
    const cases: Partial<Filters>[] = [
      {},
      { query: "wallis alpli" },
      { start: BERN, radiusKm: 50 },
      { sac: ["T2", "T3"], maxDurationH: 5, view: true, ptStart: true, tiers: ["schweizmobil"] },
    ];
    let n = 0;
    for (const c of cases) {
      const ff = f(c);
      const shown = sortRoutes(filterRoutes(big, ff, {}), c.start ? "near" : "relevance", ff);
      tierCounts(big, ff, {});
      n += shown.length;
    }
    const ms = performance.now() - t0;
    expect(n).toBeGreaterThan(0);
    // generous limit against CI flakiness; typical is ~10–30 ms for all four cases
    expect(ms).toBeLessThan(500);
  });
});
