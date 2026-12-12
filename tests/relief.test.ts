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
