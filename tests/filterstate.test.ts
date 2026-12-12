import { describe, expect, it } from "vitest";
import {
  currentSeason,
  persistableFilters,
  sanitizeFilters,
  sanitizeSort,
} from "../src/logic/filterstate";
import { filterChips, removeChip, seasonLabel } from "../src/logic/chips";
import { DEFAULT_FILTERS } from "../src/types";

describe("persisted filters", () => {
  it("garbage → defaults, season = current season", () => {
    const now = { ...DEFAULT_FILTERS, months: currentSeason() };
    expect(sanitizeFilters(null)).toEqual(now);
    expect(sanitizeFilters("x")).toEqual(now);
    expect(
      sanitizeFilters({ sac: ["T9", "T2"], months: [13, 2, 2, "x", 1], tiers: [], list: "?" }),
    ).toEqual({ ...DEFAULT_FILTERS, sac: ["T2"], months: [1, 2] });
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
  it("is not stored and starts with the current season", () => {
    const stored = JSON.parse(
      JSON.stringify(persistableFilters({ ...DEFAULT_FILTERS, months: [3, 4] })),
    );
    expect("months" in stored).toBe(false);
    expect(sanitizeFilters(stored).months).toEqual(currentSeason());
  });
  it("current season = this month and the next two, across the year end", () => {
    expect(currentSeason(new Date(2026, 11, 12))).toEqual([12, 1, 2]);
    expect(currentSeason(new Date(2026, 5, 1))).toEqual([6, 7, 8]);
  });
  it("empty list or the old null means all months", () => {
    expect(sanitizeFilters({ months: [] }).months).toEqual([]);
    expect(sanitizeFilters({ month: null }).months).toEqual([]);
  });
  it("chip label joins runs, also across the year end", () => {
    expect(seasonLabel([12, 1, 2])).toBe("Dez–Feb");
    expect(seasonLabel([1, 2, 7, 12])).toBe("Dez–Feb, Jul");
    expect(seasonLabel([5])).toBe("Mai");
    expect(seasonLabel([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe("ganzes Jahr");
    expect(removeChip({ ...DEFAULT_FILTERS, months: [6] }, "months").months).toEqual([]);
  });
});
