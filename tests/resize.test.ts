import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calmResize } from "../src/map/resize";

// node test environment: a bare event target stands in for the window
const g = globalThis as { window?: EventTarget };
g.window ??= new EventTarget();

function setup() {
  let w = 800;
  let h = 600;
  const container = {
    get clientWidth() {
      return w;
    },
    get clientHeight() {
      return h;
    },
  };
  const canvas = { style: { width: "800px", height: "600px" } };
  const map = { resize: vi.fn(), redraw: vi.fn(), getCanvas: () => canvas };
  const calm = calmResize(map as never, container as never, 150);
  const size = (nw: number, nh: number): void => {
    w = nw;
    h = nh;
    window.dispatchEvent(new Event("resize"));
  };
  return { map, canvas, calm, size };
}

describe("calmResize", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stretches the last picture while dragging and redraws once when still", () => {
    const { map, canvas, calm, size } = setup();
    size(810, 600);
    size(830, 610);
    vi.advanceTimersByTime(100);
    size(850, 620);
    expect(canvas.style.width).toBe("100%");
    expect(canvas.style.height).toBe("100%");
    expect(map.resize).not.toHaveBeenCalled();
    vi.advanceTimersByTime(150);
    expect(map.resize).toHaveBeenCalledTimes(1);
    expect(map.redraw).toHaveBeenCalledTimes(1);
    calm.dispose();
  });

  it("ignores events without a size change", () => {
    const { map, calm, size } = setup();
    size(800, 600);
    vi.advanceTimersByTime(500);
    expect(map.resize).not.toHaveBeenCalled();
    calm.dispose();
  });
});
