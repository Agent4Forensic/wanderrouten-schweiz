import { describe, expect, it } from "vitest";
import { EXAGGERATION_3D, exaggerationFor, maxPitchFor } from "../src/map/createMap";

describe("relief by zoom", () => {
  it("is strong far out and true to scale close up", () => {
    expect(exaggerationFor(6.5)).toBe(2.6);
    expect(exaggerationFor(10)).toBeCloseTo(1.675);
    expect(exaggerationFor(15)).toBe(EXAGGERATION_3D);
  });
  it("keeps the view flatter far out", () => {
    expect(maxPitchFor(7)).toBe(50);
    expect(maxPitchFor(12)).toBe(85);
  });
});

import { profileSplit } from "../src/ui/profile";

describe("profile split: way there and way back", () => {
  const p = {
    d: [0, 1000, 2000, 3000, 4000],
    z: [500, 800, 1200, 800, 500],
    lon: [7, 7.01, 7.02, 7.01, 7],
    lat: [46, 46, 46, 46, 46],
  };
  it("uses the turnaround point when the route has one", () => {
    expect(profileSplit(p, [7.02, 46])).toEqual({ km: 2, z: 1200, kind: "turnaround" });
  });
  it("falls back to the highest point", () => {
    expect(profileSplit(p, null)).toEqual({ km: 2, z: 1200, kind: "summit" });
  });
  it("no split for a route that only climbs", () => {
    expect(profileSplit({ ...p, z: [500, 600, 700, 800, 900] }, null)).toBeNull();
  });
});
