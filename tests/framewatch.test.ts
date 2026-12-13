import { describe, expect, it } from "vitest";
import { moveStats } from "../src/map/framewatch";

describe("moveStats", () => {
  it("summarises frame intervals", () => {
    const s = moveStats([16, 17, 16, 120, 16, 18, 16, 60, 16, 16]);
    expect(s).toEqual({ frames: 10, medianMs: 16, p90Ms: 120, maxMs: 120, over50: 2 });
  });
  it("needs a few frames", () => {
    expect(moveStats([16, 17])).toBeNull();
  });
});
