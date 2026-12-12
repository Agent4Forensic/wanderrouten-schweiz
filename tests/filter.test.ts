import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, type Filters, type UserData } from "../src/types";
import { activeFilterCount, filterRoutes, seasonCovers } from "../src/logic/filter";
import { mkRoute } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();

const routes = [
  mkRoute({ id: "a", sac: "T1", duration_h: 2, region: "Wallis" }),
  mkRoute({ id: "b", sac: "T3", duration_h: 5, region: "Tessin" }),
  mkRoute({ id: "c", sac: null, duration_h: null, start: null, region: "Wallis" }),
  mkRoute({ id: "d", sac: "T2", duration_h: 4, season: { from: 6, to: 9 } }),
  mkRoute({ id: "e", sac: "T2", duration_h: 3, season: { from: 11, to: 4 } }),
];

describe("filterRoutes", () => {
  it("returns all with default filters", () => {
    expect(filterRoutes(routes, DEFAULT_FILTERS, {})).toHaveLength(routes.length);
  });

  it("SAC multi-select; null SAC only without SAC filter", () => {
    expect(ids(filterRoutes(routes, f({ sac: ["T1", "T3"] }), {}))).toEqual(["a", "b"]);
    expect(ids(filterRoutes(routes, f({ sac: [] }), {}))).toContain("c");
  });

  it("max walking time excludes longer and unknown durations", () => {
    expect(ids(filterRoutes(routes, f({ maxDurationH: 3 }), {}))).toEqual(["a", "e"]);
  });

  it("region", () => {
    expect(ids(filterRoutes(routes, f({ region: "Tessin" }), {}))).toEqual(["b"]);
  });

  it("month: plain range, wrap-around and null season", () => {
    expect(ids(filterRoutes(routes, f({ month: 7 }), {}))).toEqual(["a", "b", "c", "d"]);
    expect(ids(filterRoutes(routes, f({ month: 1 }), {}))).toEqual(["a", "b", "c", "e"]);
    expect(ids(filterRoutes(routes, f({ month: 5 }), {}))).toEqual(["a", "b", "c"]);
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

  it("start city + max air-line distance; unknown start excluded", () => {
    const rs = [
      mkRoute({ id: "near", start: { name: "Gurten", lat: 46.92, lon: 7.44 } }),
      mkRoute({ id: "far", start: { name: "Lugano", lat: 46.0, lon: 8.95 } }),
      mkRoute({ id: "none", start: null }),
    ];
    expect(ids(filterRoutes(rs, f({ fromCity: "bern", maxCityKm: 25 }), {}))).toEqual(["near"]);
    // city without radius does not filter
    expect(filterRoutes(rs, f({ fromCity: "bern" }), {})).toHaveLength(3);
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
      mkRoute({ id: "g", name: "Grat", highlights: "Hütten: Grünsee" }),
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
    expect(activeFilterCount(f({ sac: ["T1"], month: 3, fromCity: "bern" }))).toBe(2);
  });
});
