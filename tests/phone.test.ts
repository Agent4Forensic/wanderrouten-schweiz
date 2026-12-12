import { describe, expect, it } from "vitest";
import { appleToStart, googleAlongRoute, googleToStart, pointsAlong } from "../src/logic/phone";

describe("links to the phone", () => {
  it("Google: to the start by public transport", () => {
    expect(googleToStart(46.9, 6.72, "transit")).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=46.90000,6.72000&travelmode=transit",
    );
  });
  it("Apple: car flag and label", () => {
    const u = appleToStart(46.9, 6.72, "driving", "Noiraigue");
    expect(u).toContain("daddr=46.90000,6.72000");
    expect(u).toContain("dirflg=d");
    expect(u).toContain("q=Noiraigue");
  });
  it("points along the track are real track points, by length", () => {
    const c: [number, number][] = [
      [7, 46],
      [7, 46.1],
      [7, 46.2],
      [7, 46.3],
      [7, 46.4],
    ];
    expect(pointsAlong(c, [0.5])).toEqual([[7, 46.2]]);
  });
  it("Google along the route: start, 3 waypoints, end, walking", () => {
    const c: [number, number][] = Array.from({ length: 9 }, (_, i) => [7 + i * 0.01, 46]);
    const u = googleAlongRoute(c)!;
    expect(u).toContain("origin=46.00000,7.00000");
    expect(u).toContain("destination=46.00000,7.08000");
    expect(decodeURIComponent(u.split("waypoints=")[1].split("&")[0]).split("|")).toHaveLength(3);
    expect(u).toContain("travelmode=walking");
  });
});
