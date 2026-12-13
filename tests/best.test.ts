import { describe, expect, it } from "vitest";
import {
  accessLevel,
  bestIndex,
  bestReasons,
  scoreVariant,
  steepness,
  type Access,
} from "../src/ownroute/best";

const prof = (grade: number, km: number) => {
  const d: number[] = [];
  const z: number[] = [];
  for (let m = 0; m <= km * 1000; m += 10) {
    d.push(m);
    z.push(1000 + m * grade);
  }
  return { d, z, lon: d.map(() => 8), lat: d.map(() => 46) };
};
const good: Access = { level: "good", lines: 4, rail: true, nearestM: 100, stop: "Bahnhof" };
const none: Access = { level: "none", lines: 0, rail: false, nearestM: null, stop: null };

describe("steepness", () => {
  it("counts steep km, both directions", () => {
    expect(steepness(prof(0.1, 2)).steepKm).toBe(0);
    const s = steepness(prof(0.3, 1));
    expect(s.steepKm).toBeGreaterThan(0.9);
    expect(s.veryKm).toBe(0);
    expect(steepness(prof(-0.5, 1)).veryKm).toBeGreaterThan(0.9);
  });
});

describe("access", () => {
  it("levels from lines near a point", () => {
    expect(accessLevel([]).level).toBe("none");
    expect(accessLevel([{ distM: 50, name: "A", lines: ["1"], rail: false }]).level).toBe("poor");
    expect(
      accessLevel([
        { distM: 50, name: "A", lines: ["1"], rail: false },
        { distM: 300, name: "B", lines: ["2"], rail: false },
      ]).level,
    ).toBe("ok");
    expect(accessLevel([{ distM: 400, name: "Bf", lines: ["9"], rail: true }]).level).toBe("good");
  });
});

describe("best variant", () => {
  const flat = { steepKm: 0, veryKm: 0, maxGrade: 0.05 };
  it("a ride that saves 2 h of walking wins", () => {
    const walk = scoreVariant({ walkMin: 300, steep: flat, rides: [], start: good, end: good });
    const up = scoreVariant({ walkMin: 180, steep: flat, rides: [12], start: good, end: good });
    expect(bestIndex([walk, up])).toBe(1);
    expect(bestReasons(up, [walk], (m) => `${m} min`)[0]).toContain("weniger Gehzeit");
  });
  it("steep walking and a start in the middle of nowhere count against a variant", () => {
    const steep = { steepKm: 2, veryKm: 1, maxGrade: 0.5 };
    const a = scoreVariant({ walkMin: 200, steep, rides: [], start: good, end: good });
    const b = scoreVariant({ walkMin: 230, steep: flat, rides: [], start: good, end: good });
    expect(bestIndex([a, b])).toBe(1);
    const c = scoreVariant({ walkMin: 200, steep: flat, rides: [], start: none, end: good });
    expect(bestIndex([c, b])).toBe(1);
  });
  it("unknown ride time counts as 10 min plus waiting; nothing scored → -1", () => {
    expect(
      scoreVariant({ walkMin: 0, steep: flat, rides: [null], start: good, end: good }).total,
    ).toBe(20);
    expect(bestIndex([null, null])).toBe(-1);
  });
});
