import { describe, expect, it } from "vitest";
import { PITCH_PER_PX, ROTATE_PER_PX, rotateDragView } from "../src/map/navigation";

describe("rotateDragView", () => {
  const start = { bearing: 0, pitch: 30 };
  it("turns with horizontal drag", () => {
    expect(rotateDragView(start, 100, 0, 85).bearing).toBeCloseTo(-100 * ROTATE_PER_PX);
    expect(rotateDragView(start, -100, 0, 85).bearing).toBeCloseTo(100 * ROTATE_PER_PX);
  });
  it("tilts towards the horizon when dragging up", () => {
    expect(rotateDragView(start, 0, -40, 85).pitch).toBeCloseTo(30 + 40 * PITCH_PER_PX);
  });
  it("keeps the tilt between flat and the maximum", () => {
    expect(rotateDragView(start, 0, 1000, 85).pitch).toBe(0);
    expect(rotateDragView(start, 0, -1000, 85).pitch).toBe(85);
  });
});
