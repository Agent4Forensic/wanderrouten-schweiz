import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DAY_MAX,
  debounce,
  dialRange,
  keyStep,
  stepLabel,
  stepTime,
  STEPS,
} from "../src/logic/startdial";

describe("start-time control", () => {
  it("steps of 5, 10 and 60 minutes on the 5-min grid, within the day", () => {
    expect(STEPS).toEqual([-60, -10, -5, 5, 10, 60]);
    expect(stepTime(510, 5)).toBe(515);
    expect(stepTime(510, -10)).toBe(500);
    expect(stepTime(510, 60)).toBe(570);
    expect(stepTime(512, 0)).toBe(510);
    expect(stepTime(20, -60)).toBe(0);
    expect(stepTime(DAY_MAX, 60)).toBe(DAY_MAX);
  });
  it("slider range includes a stored time outside 04:00–16:00", () => {
    expect(dialRange(510)).toEqual({ lo: 240, hi: 960 });
    expect(dialRange(18 * 60)).toEqual({ lo: 240, hi: 1080 });
    expect(dialRange(180)).toEqual({ lo: 180, hi: 960 });
  });
  it("keyboard: arrows ±5, Shift ±10, PageUp/Down ±1 h, Home/End", () => {
    expect(keyStep("ArrowRight", false)).toBe(5);
    expect(keyStep("ArrowUp", true)).toBe(10);
    expect(keyStep("ArrowLeft", false)).toBe(-5);
    expect(keyStep("ArrowDown", true)).toBe(-10);
    expect(keyStep("PageUp", false)).toBe(60);
    expect(keyStep("PageDown", false)).toBe(-60);
    expect(keyStep("Home", false)).toBe("lo");
    expect(keyStep("End", false)).toBe("hi");
    expect(keyStep("a", false)).toBeNull();
  });
  it("labels", () => {
    expect(stepLabel(-60)).toBe("−1 h");
    expect(stepLabel(10)).toBe("+10 min");
    expect(stepLabel(-5)).toBe("−5 min");
  });
});

describe("debounce", () => {
  afterEach(() => vi.useRealTimers());
  it("runs once with the last value after the pause; flush and cancel", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 400);
    d("08:30");
    d("08:35");
    vi.advanceTimersByTime(399);
    expect(fn).not.toHaveBeenCalled();
    d("08:40");
    vi.advanceTimersByTime(400);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith("08:40");
    d("09:00");
    d.flush();
    expect(fn).toHaveBeenLastCalledWith("09:00");
    d("10:00");
    d.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
