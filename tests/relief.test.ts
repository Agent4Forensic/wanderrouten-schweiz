import { describe, expect, it } from "vitest";
import { EXAGGERATION_3D, maxPitchFor } from "../src/map/createMap";
import { createStyle } from "../src/map/basemap";

describe("relief by zoom", () => {
  it("is true to scale at every zoom", () => {
    expect(EXAGGERATION_3D).toBe(1);
  });
  it("uses one fixed mesh level from z12 inwards", () => {
    const t = createStyle().sources.terrain as { maxzoom?: number };
    expect(t.maxzoom).toBe(12);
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
