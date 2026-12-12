import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS } from "../src/types";
import { nearSortFallsBack, sortRoutes } from "../src/logic/sort";
import { mkRoute } from "./fixtures";

const BERN = { name: "Bern", lat: 46.949, lon: 7.43713, kind: "city" as const };
const routes = [
  mkRoute({
    id: "b",
    name: "Bergweg",
    sac: "T3",
    duration_h: 4,
    ascent_m: 800,
    distance_km: 12,
    score: 70,
  }),
  mkRoute({
    id: "u",
    name: "Unbekannt",
    sac: null,
    duration_h: null,
    ascent_m: null,
    distance_km: null,
    start: null,
    score: 10,
  }),
  mkRoute({
    id: "a",
    name: "Älggi-Alp",
    sac: "T1",
    duration_h: 2,
    ascent_m: 200,
    distance_km: 5,
    score: 90,
  }),
  mkRoute({
    id: "c",
    name: "Chaumont",
    sac: "T2",
    duration_h: 2,
    ascent_m: 300,
    distance_km: 8,
    score: 70,
    start: { name: "Gurten", lat: 46.92, lon: 7.44 },
  }),
];
const order = (key: Parameters<typeof sortRoutes>[1], filters = DEFAULT_FILTERS) =>
  sortRoutes(routes, key, filters).map((r) => r.id);

describe("sortRoutes", () => {
  it("name uses de-CH collation (Ä next to A)", () => {
    expect(order("name")).toEqual(["a", "b", "c", "u"]);
  });
  it("relevance = score descending, ties by name", () => {
    expect(order("relevance")).toEqual(["a", "b", "c", "u"]);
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
  it("length (route km), null last", () => {
    expect(order("length")).toEqual(["a", "c", "b", "u"]);
  });
  it("near: distance from the start place, null start last", () => {
    const fl = { ...DEFAULT_FILTERS, start: BERN };
    expect(order("near", fl)[0]).toBe("c");
    expect(order("near", fl).at(-1)).toBe("u");
  });
  it("near without start place falls back to relevance", () => {
    expect(order("near")).toEqual(order("relevance"));
    expect(nearSortFallsBack("near", DEFAULT_FILTERS)).toBe(true);
    expect(nearSortFallsBack("near", { ...DEFAULT_FILTERS, start: BERN })).toBe(false);
  });
  it("does not mutate input", () => {
    const copy = [...routes];
    sortRoutes(routes, "ascent", DEFAULT_FILTERS);
    expect(routes).toEqual(copy);
  });
});
