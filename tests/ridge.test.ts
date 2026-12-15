import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, type Filters, type RouteRidge } from "../src/types";
import { activeFilterCount, filterRoutes, isRidgeWalk } from "../src/logic/filter";
import { persistableFilters, sanitizeFilters } from "../src/logic/filterstate";
import { filterChips, removeChip } from "../src/logic/chips";
import { ridgeLines, ridgeText } from "../src/logic/ridge";
import { mkRoute } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();
const ridge = (p: Partial<RouteRidge>): RouteRidge => ({
  km: 0,
  share: 0,
  segments_km: [],
  walk: false,
  ...p,
});

const routes = [
  mkRoute({ id: "grat", ridge: ridge({ km: 16, share: 0.8, segments_km: [[1, 17]], walk: true }) }),
  mkRoute({ id: "etwas", ridge: ridge({ km: 0.4, share: 0.05, segments_km: [[2, 2.4]] }) }),
  mkRoute({ id: "tal", ridge: ridge({}) }),
  mkRoute({ id: "ohne", ridge: null }),
  mkRoute({ id: "alt" }), // older data without the field
];

describe("Gratwanderung filter", () => {
  it("keeps only ridge walks; unknown data never passes", () => {
    expect(ids(filterRoutes(routes, f({ ridge: true }), {}))).toEqual(["grat"]);
    expect(filterRoutes(routes, f({ ridge: false }), {})).toHaveLength(routes.length);
  });

  it("isRidgeWalk follows the pipeline flag", () => {
    expect(routes.map(isRidgeWalk)).toEqual([true, false, false, false, false]);
  });

  it("counts as active filter, shows a chip, chip removes it", () => {
    expect(activeFilterCount(f({ ridge: true }))).toBe(1);
    const chip = filterChips(f({ ridge: true })).find((c) => c.key === "ridge");
    expect(chip?.label).toBe("Gratwanderung");
    expect(removeChip(f({ ridge: true }), "ridge").ridge).toBe(false);
  });

  it("is persisted like the other filters (wr.filters.v2), garbage → off", () => {
    expect(sanitizeFilters({ ridge: true }).ridge).toBe(true);
    expect(sanitizeFilters({ ridge: "ja" }).ridge).toBe(false);
    expect(sanitizeFilters({}).ridge).toBe(false);
    expect(persistableFilters(f({ ridge: true })).ridge).toBe(true);
  });
});

describe("ridgeText (Gratanteil im Detail)", () => {
  it("km and share, ridge walk and stretches", () => {
    expect(
      ridgeText({
        ridge: ridge({ km: 2.31, share: 0.183, segments_km: [[3.1, 5.4]], walk: true }),
      }),
    ).toEqual({ value: "2.3 km (18 %)", note: "Gratwanderung · km 3.1–5.4" });
  });

  it("lists at most four stretches", () => {
    const segs: [number, number][] = [
      [1, 1.2],
      [2, 2.2],
      [3, 3.2],
      [4, 4.2],
      [5, 5.2],
    ];
    const t = ridgeText({ ridge: ridge({ km: 1, share: 0.1, segments_km: segs, walk: true }) });
    expect(t?.note).toBe("Gratwanderung · km 1.0–1.2, km 2.0–2.2, km 3.0–3.2, km 4.0–4.2 …");
  });

  it("no ridge, tiny share, no data", () => {
    expect(ridgeText({ ridge: ridge({}) })).toEqual({ value: "kein Grat", note: "" });
    expect(
      ridgeText({ ridge: ridge({ km: 0.2, share: 0.004, segments_km: [[1, 1.2]] }) })?.value,
    ).toBe("0.2 km (< 1 %)");
    expect(ridgeText({ ridge: null })).toBeNull();
    expect(ridgeText({})).toBeNull();
  });
});

describe("ridgeLines", () => {
  const p = { d: [0, 1000, 2000, 3000], lon: [0, 1, 2, 3], lat: [0, 0, 0, 0] };
  it("cuts a km range with interpolated ends", () => {
    expect(ridgeLines(p, [[0.5, 2.5]])).toEqual([
      [
        [0.5, 0],
        [1, 0],
        [2, 0],
        [2.5, 0],
      ],
    ]);
  });
  it("handles a range inside one piece, beyond the end and empty", () => {
    expect(ridgeLines(p, [[1.2, 1.4]])).toEqual([
      [
        [1.2, 0],
        [1.4, 0],
      ],
    ]);
    expect(ridgeLines(p, [[2.5, 9]])[0].at(-1)).toEqual([3, 0]);
    expect(ridgeLines(p, [[5, 6]])).toEqual([]);
  });
});
