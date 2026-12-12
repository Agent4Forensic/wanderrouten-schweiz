import { describe, expect, it } from "vitest";
import { filterRoutes } from "../src/logic/filter";
import { sortRoutes } from "../src/logic/sort";
import { filterChips, removeChip } from "../src/logic/chips";
import { sanitizeFilters, sanitizeSort } from "../src/logic/filterstate";
import { DEFAULT_FILTERS, type Filters } from "../src/types";
import { mkRoute } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id);

const rs = [
  mkRoute({ id: "tal", high_point_m: 650 }),
  mkRoute({ id: "voralpen", high_point_m: 1500 }),
  mkRoute({ id: "hochalpin", high_point_m: 2800 }),
  mkRoute({ id: "unbekannt", high_point_m: null }),
];

describe("height filter and sort", () => {
  it("filters by highest point from / to (unknown excluded when active)", () => {
    expect(ids(filterRoutes(rs, f({ minHighM: 1000 }), {})).sort()).toEqual([
      "hochalpin",
      "voralpen",
    ]);
    expect(ids(filterRoutes(rs, f({ maxHighM: 1500 }), {})).sort()).toEqual(["tal", "voralpen"]);
    expect(ids(filterRoutes(rs, f({ minHighM: 1000, maxHighM: 2000 }), {}))).toEqual(["voralpen"]);
  });
  it("sorts by highest point both ways, unknown last", () => {
    expect(ids(sortRoutes(rs, "highDesc", DEFAULT_FILTERS))).toEqual([
      "hochalpin",
      "voralpen",
      "tal",
      "unbekannt",
    ]);
    expect(ids(sortRoutes(rs, "highAsc", DEFAULT_FILTERS))).toEqual([
      "tal",
      "voralpen",
      "hochalpin",
      "unbekannt",
    ]);
  });
  it("chip, removal and persistence", () => {
    const g = f({ minHighM: 1000, maxHighM: 2000 });
    expect(
      filterChips(g)
        .map((c) => c.label)
        .join("|"),
    ).toMatch(/Höchster Punkt 1.000–2.000 m/);
    const r = removeChip(g, "high");
    expect([r.minHighM, r.maxHighM]).toEqual([null, null]);
    expect(sanitizeFilters({ minHighM: 1500, maxHighM: 2500 })).toMatchObject({
      minHighM: 1500,
      maxHighM: 2500,
    });
    expect(sanitizeFilters({ minHighM: 3000, maxHighM: 1000 }).minHighM).toBeNull();
    expect(sanitizeSort("highDesc")).toBe("highDesc");
  });
});
