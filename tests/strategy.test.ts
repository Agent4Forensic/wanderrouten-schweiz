import { describe, expect, it } from "vitest";
import {
  climb,
  recommend,
  reverseMinutes,
  reversePois,
  reverseProfile,
} from "../src/logic/strategy";
import type { Poi } from "../src/types";

const up = {
  d: [0, 1000, 2000, 3000],
  z: [500, 800, 1100, 1400],
  lon: [7, 7.01, 7.02, 7.03],
  lat: [46, 46, 46, 46],
};
const base = {
  oneWay: true,
  car: false,
  profile: up,
  ptStart: "Tal",
  ptEnd: "Berg",
  parkNearStart: true,
  parkNearEnd: true,
};

describe("smart variant for point-to-point hikes", () => {
  it("climb counts up and down", () => {
    expect(climb(up)).toEqual({ up: 900, down: 0 });
  });
  it("walks the other way when that saves ≥ 200 m of ascent", () => {
    const s = recommend(base);
    expect(s.reverse).toBe(true);
    expect(s.reasons[0]).toMatch(/Andersherum/);
  });
  it("keeps the direction when it is already downhill", () => {
    expect(recommend({ ...base, profile: reverseProfile(up) }).reverse).toBe(false);
  });
  it("by car: parks at the finish and goes to the start by train when possible", () => {
    expect(recommend({ ...base, car: true }).park).toBe("finish");
  });
  it("by car without parking at the finish: parks at the start", () => {
    // walking reversed → finish is the route start
    expect(recommend({ ...base, car: true, parkNearStart: false }).park).toBe("begin");
  });
  it("loops get no variant", () => {
    expect(recommend({ ...base, oneWay: false, car: true })).toEqual({
      reverse: false,
      park: null,
      reasons: [],
    });
  });
  it("reverse profile and POIs measure from the other end", () => {
    const r = reverseProfile(up);
    expect(r.d).toEqual([0, 1000, 2000, 3000]);
    expect(r.z).toEqual([1400, 1100, 800, 500]);
    const p = reversePois([{ km: 0.5 } as Poi, { km: 2.5 } as Poi], 3);
    expect(p.map((x) => x.km)).toEqual([0.5, 2.5]);
  });
  it("downhill is faster by the Swiss formula", () => {
    expect(reverseMinutes(up, 120)!).toBeLessThan(120);
  });
});
