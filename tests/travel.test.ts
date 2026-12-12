import { describe, expect, it } from "vitest";
import { directionsUrl, travelLinks } from "../src/logic/travel";
import { mkRoute } from "./fixtures";

const BERN = { name: "Bern", lat: 46.949, lon: 7.43713, kind: "city" as const };

describe("travel links", () => {
  it("documented Google Maps directions format", () => {
    const u = new URL(directionsUrl(BERN, { lat: 46.5, lon: 7.5 }, "transit"));
    expect(u.origin + u.pathname).toBe("https://www.google.com/maps/dir/");
    expect(u.searchParams.get("api")).toBe("1");
    expect(u.searchParams.get("origin")).toBe("46.94900,7.43713");
    expect(u.searchParams.get("destination")).toBe("46.50000,7.50000");
    expect(u.searchParams.get("travelmode")).toBe("transit");
  });
  it("without start place: no origin, no return links", () => {
    const t = travelLinks(mkRoute({ id: "x" }), null);
    expect(t.there).toHaveLength(2);
    expect(new URL(t.there[0].url).searchParams.has("origin")).toBe(false);
    expect(t.back).toHaveLength(0);
  });
  it("with start place: return from the route end", () => {
    const r = mkRoute({ id: "x", end: { name: "Ziel", lat: 46.6, lon: 7.9 } });
    const t = travelLinks(r, BERN);
    const back = new URL(t.back[0].url);
    expect(back.searchParams.get("origin")).toBe("46.60000,7.90000");
    expect(back.searchParams.get("destination")).toBe("46.94900,7.43713");
    expect(t.back.map((l) => l.mode)).toEqual(["transit", "driving"]);
  });
  it("route without start: no links", () => {
    const t = travelLinks(mkRoute({ id: "x", start: null, end: null }), BERN);
    expect(t.there).toHaveLength(0);
    expect(t.back).toHaveLength(0);
  });
});
