import { describe, expect, it } from "vitest";
import { computeStars, withStars } from "../src/logic/stars";
import { filterRoutes } from "../src/logic/filter";
import { filterChips, removeChip } from "../src/logic/chips";
import { sanitizeFilters } from "../src/logic/filterstate";
import { DEFAULT_FILTERS, type Filters } from "../src/types";
import { mkRoute } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();

describe("app stars", () => {
  // scores 100, 99, …, 1 → ranks 0..99
  const routes = Array.from({ length: 100 }, (_, i) => mkRoute({ id: `r${i}`, score: 100 - i }));
  const m = computeStars(routes);

  it("maps rank shares to 5 / 4.5 / 4 / 3.5 / 3", () => {
    expect(m.get("r0")).toBe(5);
    expect(m.get("r9")).toBe(5);
    expect(m.get("r10")).toBe(4.5);
    expect(m.get("r29")).toBe(4.5);
    expect(m.get("r30")).toBe(4);
    expect(m.get("r59")).toBe(4);
    expect(m.get("r60")).toBe(3.5);
    expect(m.get("r84")).toBe(3.5);
    expect(m.get("r85")).toBe(3);
    expect(m.get("r99")).toBe(3);
  });
  it("counts per step", () => {
    const c = new Map<number, number>();
    for (const v of m.values()) c.set(v, (c.get(v) ?? 0) + 1);
    expect(Object.fromEntries(c)).toEqual({ 5: 10, 4.5: 20, 4: 30, 3.5: 25, 3: 15 });
  });
  it("ties share the better step; missing score → null", () => {
    const rs = [
      mkRoute({ id: "a", score: 50 }),
      mkRoute({ id: "b", score: 50 }),
      mkRoute({ id: "c", score: 10 }),
      mkRoute({ id: "x", score: Number.NaN }),
    ];
    const s = withStars(rs);
    expect(s.find((r) => r.id === "a")!.stars).toBe(5);
    expect(s.find((r) => r.id === "b")!.stars).toBe(5);
    expect(s.find((r) => r.id === "c")!.stars).toBe(3.5);
    expect(s.find((r) => r.id === "x")!.stars).toBeNull();
  });
});

describe("length range and min stars", () => {
  const rs = [
    mkRoute({ id: "short", distance_km: 4, stars: 3 }),
    mkRoute({ id: "mid", distance_km: 12, stars: 4.5 }),
    mkRoute({ id: "long", distance_km: 25, stars: 5 }),
    mkRoute({ id: "nolen", distance_km: null, stars: null }),
  ];
  it("filters by min and max length (unknown length excluded when active)", () => {
    expect(ids(filterRoutes(rs, f({ minDistanceKm: 10 }), {}))).toEqual(["long", "mid"]);
    expect(ids(filterRoutes(rs, f({ minDistanceKm: 5, maxDistanceKm: 20 }), {}))).toEqual(["mid"]);
  });
  it("filters by minimum stars", () => {
    expect(ids(filterRoutes(rs, f({ minStars: 4.5 }), {}))).toEqual(["long", "mid"]);
  });
  it("chips for length and stars, removable", () => {
    const g = f({ minDistanceKm: 5, maxDistanceKm: 20, minStars: 4 });
    const labels = filterChips(g).map((c) => c.label);
    expect(labels).toContain("Länge 5–20 km");
    expect(labels).toContain("ab 4 Sterne");
    const cleared = removeChip(g, "length");
    expect(cleared.minDistanceKm).toBeNull();
    expect(cleared.maxDistanceKm).toBeNull();
    expect(removeChip(g, "minStars").minStars).toBeNull();
  });
  it("persisted radius accepts any whole km 1–150; min stars only known steps", () => {
    expect(sanitizeFilters({ radiusKm: 37 }).radiusKm).toBe(37);
    expect(sanitizeFilters({ radiusKm: 12.6 }).radiusKm).toBe(13);
    expect(sanitizeFilters({ radiusKm: 500 }).radiusKm).toBe(20);
    expect(sanitizeFilters({ minStars: 4.5 }).minStars).toBe(4.5);
    expect(sanitizeFilters({ minStars: 2 }).minStars).toBeNull();
    expect(sanitizeFilters({ minDistanceKm: 30, maxDistanceKm: 10 }).minDistanceKm).toBeNull();
  });
});
