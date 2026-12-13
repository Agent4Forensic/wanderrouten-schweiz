import { describe, expect, it } from "vitest";
import { fitBubble } from "../src/map/liftbubble";

describe("fitBubble (DECISIONS Nr. 114)", () => {
  it("keeps a bubble whose station is near the top inside the map", () => {
    // anchor = bottom centre; 250×180 bubble at y 30 would reach 150 px above the map
    expect(fitBubble(400, 30, 250, 180, 1000, 700)).toEqual([400, 188]);
  });
  it("leaves a bubble that already fits where it is", () => {
    expect(fitBubble(500, 400, 250, 180, 1000, 700)).toEqual([500, 400]);
  });
  it("pulls it in from the left, right and bottom edge", () => {
    expect(fitBubble(20, 400, 250, 180, 1000, 700)[0]).toBe(133);
    expect(fitBubble(990, 400, 250, 180, 1000, 700)[0]).toBe(867);
    expect(fitBubble(500, 760, 250, 180, 1000, 700)[1]).toBe(692);
  });
  it("a map smaller than the bubble keeps its top-left part (name, close) visible", () => {
    expect(fitBubble(100, 50, 250, 180, 200, 150)).toEqual([133, 188]);
  });
});
