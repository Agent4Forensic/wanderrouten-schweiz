import { describe, expect, it } from "vitest";
import { persistableFilters, sanitizeFilters, sanitizeSort } from "../src/logic/filterstate";
import { filterChips, removeChip } from "../src/logic/chips";
import { DEFAULT_FILTERS } from "../src/types";

describe("persisted filters", () => {
  it("garbage → defaults, season = current month", () => {
    const now = { ...DEFAULT_FILTERS, month: new Date().getMonth() + 1 };
    expect(sanitizeFilters(null)).toEqual(now);
    expect(sanitizeFilters("x")).toEqual(now);
    expect(sanitizeFilters({ sac: ["T9", "T2"], month: 13, tiers: [], list: "?" })).toEqual({
      ...DEFAULT_FILTERS,
      sac: ["T2"],
    });
  });
  it("migrates v1 fromCity/maxCityKm to start place + radius", () => {
    const f = sanitizeFilters({ fromCity: "bern", maxCityKm: 25, sac: ["T1"] });
    expect(f.start).toMatchObject({ name: "Bern", kind: "city" });
    expect(f.radiusKm).toBe(30);
    expect(f.sac).toEqual(["T1"]);
    expect(sanitizeFilters({ fromCity: "bern" }).radiusKm).toBe(20);
  });
  it("never restores or persists the own position", () => {
    const geo = { name: "Mein Standort", lat: 46.9, lon: 7.4, kind: "geo" as const };
    expect(sanitizeFilters({ start: geo }).start).toBeNull();
    expect(persistableFilters({ ...DEFAULT_FILTERS, start: geo }).start).toBeNull();
  });
  it("sort migration", () => {
    expect(sanitizeSort("distance")).toBe("near");
    expect(sanitizeSort("duration")).toBe("duration");
    expect(sanitizeSort(undefined)).toBe("relevance");
  });
});

describe("filter chips", () => {
  it("one chip per active filter, removable to default", () => {
    const f = {
      ...DEFAULT_FILTERS,
      start: { name: "Bern", lat: 46.9, lon: 7.4, kind: "city" as const },
      tiers: ["empfohlen" as const],
      view: true,
      query: "grat",
    };
    const chips = filterChips(f);
    expect(chips.map((c) => c.key)).toEqual(["start", "tiers", "view", "query"]);
    expect(chips[0].label).toBe("Start ab Bern · 20 km");
    const g = removeChip(f, "tiers");
    expect(g.tiers).toEqual(DEFAULT_FILTERS.tiers);
    expect(g.tiers).not.toBe(DEFAULT_FILTERS.tiers);
    expect(removeChip(f, "start").start).toBeNull();
    expect(filterChips(DEFAULT_FILTERS)).toEqual([]);
  });
});

describe("season filter", () => {
  it("is not stored and starts with the current month", () => {
    const stored = JSON.parse(JSON.stringify(persistableFilters({ ...DEFAULT_FILTERS, month: 3 })));
    expect("month" in stored).toBe(false);
    expect(sanitizeFilters(stored).month).toBe(new Date().getMonth() + 1);
  });
  it("explicit null means all months", () => {
    expect(sanitizeFilters({ month: null }).month).toBeNull();
  });
});
