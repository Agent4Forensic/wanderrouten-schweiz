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

describe("car parks", () => {
  const park = (id: number, lat: number, lon: number, tags = {}) => ({
    kind: "parking" as const,
    name: null,
    lat,
    lon,
    dist_to_track_m: 50,
    km: 0,
    osm: `https://www.openstreetmap.org/node/${id}`,
    tags,
  });
  it("nearest car park within reach of a point", async () => {
    const { parkingNear, parkingFee } = await import("../src/logic/travel");
    const at = { lat: 46.5, lon: 7.5 };
    const near = park(1, 46.5009, 7.5); // ~100 m
    const nearer = park(2, 46.5004, 7.5, { fee: "no" }); // ~45 m
    const far = park(3, 46.51, 7.5); // ~1.1 km
    const got = parkingNear([near, nearer, far], at);
    expect(got?.poi.osm).toMatch(/\/2$/);
    expect(Math.round(got!.distM / 10)).toBe(4);
    expect(parkingNear([far], at)).toBeNull();
    expect(parkingFee(nearer)).toBe("kostenlos");
    expect(parkingFee(near)).toBeNull();
  });
  it("car links go to and from the car parks", () => {
    const r = mkRoute({ id: "x", end: { name: "Ziel", lat: 46.6, lon: 7.9 } });
    const p1 = park(1, 46.501, 7.501);
    const p2 = park(2, 46.601, 7.901);
    const t = travelLinks(r, BERN, { start: p1, end: p2 });
    const car = t.there.find((l) => l.mode === "driving")!;
    expect(new URL(car.url).searchParams.get("destination")).toBe("46.50100,7.50100");
    const ov = t.there.find((l) => l.mode === "transit")!;
    expect(new URL(ov.url).searchParams.get("destination")).toBe("46.50000,7.50000");
    const carBack = t.back.find((l) => l.mode === "driving")!;
    expect(new URL(carBack.url).searchParams.get("origin")).toBe("46.60100,7.90100");
  });
});
