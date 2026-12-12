import { describe, expect, it } from "vitest";
import { buildPlaceOptions, searchPlaces } from "../src/logic/places";
import type { Place } from "../src/types";

const places: Place[] = [
  { name: "Zürich HB", kind: "station", lat: 47.378, lon: 8.54 },
  { name: "Bern", kind: "station", lat: 46.949, lon: 7.439 },
  { name: "Bern Wankdorf", kind: "station", lat: 46.968, lon: 7.465 },
  { name: "Ostermundigen", kind: "station", lat: 46.956, lon: 7.487 },
  { name: "Zollikofen", kind: "station", lat: 47.0, lon: 7.46 },
  { name: "Gümligen", kind: "station", lat: 46.933, lon: 7.507 },
  { name: "Bernrain", kind: "station", lat: 47.6, lon: 9.2 },
  { name: "Bern", kind: "station", lat: 46.949, lon: 7.439 }, // duplicate
];
const opts = buildPlaceOptions(places);

describe("places", () => {
  it("lists the 9 big cities first, then stations without duplicates", () => {
    expect(opts.slice(0, 9).every((o) => o.kind === "city")).toBe(true);
    expect(opts[0].name).toBe("Bern");
    expect(opts.filter((o) => o.key === "station:Bern")).toHaveLength(1);
  });
  it("empty query shows the cities", () => {
    expect(searchPlaces(opts, "", 9).map((o) => o.kind)).toEqual(Array(9).fill("city"));
  });
  it("diacritics-insensitive, prefix before word start before substring", () => {
    expect(searchPlaces(opts, "gumligen")[0].name).toBe("Gümligen");
    expect(searchPlaces(opts, "ZURICH").map((o) => o.name)).toEqual(["Zürich", "Zürich HB"]);
    const r = searchPlaces(opts, "wank");
    expect(r[0].name).toBe("Bern Wankdorf");
    const b = searchPlaces(opts, "bern").map((o) => o.name);
    expect(b.slice(0, 4)).toEqual(["Bern", "Bern", "Bern Wankdorf", "Bernrain"]);
    const z = searchPlaces(
      buildPlaceOptions([...places, { name: "Zürchersmühle", kind: "station", lat: 47, lon: 9 }]),
      "zur",
    ).map((o) => o.name);
    expect(z.slice(0, 2)).toEqual(["Zürich", "Zürich HB"]);
  });
  it("respects the limit", () => {
    expect(searchPlaces(opts, "e", 3)).toHaveLength(3);
  });
});
