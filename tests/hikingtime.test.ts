import { describe, expect, it } from "vitest";
import { cumulativeMinutes, hourMarks, minutesPerKm } from "../src/logic/hikingtime";

describe("hiking time", () => {
  it("is 4.2 km/h on level ground", () => {
    expect(minutesPerKm(0)).toBeCloseTo(14.271, 3);
  });
  it("adds up along a flat 10 km profile to about 2 h 23 min", () => {
    const d = Array.from({ length: 1001 }, (_, i) => i * 10);
    const z = d.map(() => 500);
    const cum = cumulativeMinutes(d, z);
    expect(cum[cum.length - 1]).toBeCloseTo(142.7, 0);
  });
  it("places half-hour marks on short and hour marks on long routes", () => {
    const mk = (km: number) => {
      const d = Array.from({ length: km * 100 + 1 }, (_, i) => i * 10);
      return { d, z: d.map(() => 0), lon: d.map((x) => 7 + x / 100000), lat: d.map(() => 46) };
    };
    expect(hourMarks(mk(8)).map((m) => m.hours)).toEqual([0.5, 1, 1.5]);
    expect(hourMarks(mk(20)).map((m) => m.hours)).toEqual([1, 2, 3, 4]);
  });
});
