import { describe, expect, it } from "vitest";
import {
  fadeMs,
  releaseDecision,
  screensApart,
  shouldCover,
  TIMEOUT_MS,
  type ViewPoint,
} from "../src/logic/atomic";

const bern: ViewPoint = { lng: 7.44, lat: 46.95, zoom: 12 };
const zermatt: ViewPoint = { lng: 7.75, lat: 46.02, zoom: 12 };

describe("shouldCover", () => {
  it("covers a far jump", () => expect(shouldCover(bern, zermatt, 1200, false)).toBe(true));
  it("covers a big zoom step on the same spot", () =>
    expect(shouldCover(bern, { ...bern, zoom: 8 }, 1200, false)).toBe(true));
  it("leaves small moves alone", () => {
    expect(shouldCover(bern, { ...bern, lng: 7.441 }, 1200, false)).toBe(false);
    expect(shouldCover(bern, { ...bern, zoom: 13 }, 1200, false)).toBe(false);
  });
  it("never covers gestures or when switched off", () => {
    expect(shouldCover(bern, zermatt, 1200, true)).toBe(false);
    expect(shouldCover(bern, zermatt, 1200, false, false)).toBe(false);
  });
  it("ignores garbage input", () =>
    expect(shouldCover(bern, { ...zermatt, zoom: NaN }, 1200, false)).toBe(false));
  it("measures in screen widths", () => {
    expect(screensApart(bern, bern, 1200)).toBe(0);
    expect(screensApart(bern, zermatt, 600)).toBeCloseTo(2 * screensApart(bern, zermatt, 1200), 5);
  });
});

describe("releaseDecision", () => {
  const ok = { elapsedMs: 300, moving: false, tilesLoaded: true, renders: 3 };
  it("releases when loaded", () => expect(releaseDecision(ok)).toBe("loaded"));
  it("waits while moving, too early, too few frames or not loaded", () => {
    expect(releaseDecision({ ...ok, moving: true })).toBe("wait");
    expect(releaseDecision({ ...ok, elapsedMs: 50 })).toBe("wait");
    expect(releaseDecision({ ...ok, renders: 1 })).toBe("wait");
    expect(releaseDecision({ ...ok, tilesLoaded: false })).toBe("wait");
  });
  it("never hangs", () =>
    expect(
      releaseDecision({ ...ok, elapsedMs: TIMEOUT_MS, moving: true, tilesLoaded: false }),
    ).toBe("timeout"));
  it("no fade for reduced motion", () => {
    expect(fadeMs(true)).toBe(0);
    expect(fadeMs(false)).toBeGreaterThan(0);
  });
});
