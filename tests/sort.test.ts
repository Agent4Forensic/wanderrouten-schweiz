import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS } from "../src/types";
import { distanceSortFallsBack, sortRoutes } from "../src/logic/sort";
import { mkRoute } from "./fixtures";

const routes = [
  mkRoute({ id: "b", name: "Bergweg", sac: "T3", duration_h: 4, ascent_m: 800 }),
  mkRoute({ id: "u", name: "Unbekannt", sac: null, duration_h: null, ascent_m: null, start: null }),
  mkRoute({ id: "a", name: "Älggi-Alp", sac: "T1", duration_h: 2, ascent_m: 200 }),
  mkRoute({
    id: "c",
    name: "Chaumont",
    sac: "T2",
    duration_h: 2,
    ascent_m: 300,
    start: { name: "Gurten", lat: 46.92, lon: 7.44 },
  }),
];
const order = (key: Parameters<typeof sortRoutes>[1], filters = DEFAULT_FILTERS) =>
  sortRoutes(routes, key, filters).map((r) => r.id);

describe("sortRoutes", () => {
  it("name uses de-CH collation (Ä next to A)", () => {
    expect(order("name")).toEqual(["a", "b", "c", "u"]);
  });
  it("duration, nulls last, ties by name", () => {
    expect(order("duration")).toEqual(["a", "c", "b", "u"]);
  });
  it("difficulty by SAC rank, null last", () => {
    expect(order("difficulty")).toEqual(["a", "c", "b", "u"]);
  });
  it("ascent, null last", () => {
    expect(order("ascent")).toEqual(["a", "c", "b", "u"]);
  });
  it("distance from city, null start last", () => {
    expect(order("distance", { ...DEFAULT_FILTERS, fromCity: "bern" })[0]).toBe("c");
    expect(order("distance", { ...DEFAULT_FILTERS, fromCity: "bern" }).at(-1)).toBe("u");
  });
  it("distance without city falls back to name", () => {
    expect(order("distance")).toEqual(order("name"));
    expect(distanceSortFallsBack("distance", DEFAULT_FILTERS)).toBe(true);
    expect(distanceSortFallsBack("distance", { ...DEFAULT_FILTERS, fromCity: "bern" })).toBe(false);
  });
  it("does not mutate input", () => {
    const copy = [...routes];
    sortRoutes(routes, "ascent", DEFAULT_FILTERS);
    expect(routes).toEqual(copy);
  });
});
