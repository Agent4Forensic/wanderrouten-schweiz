import { describe, expect, it } from "vitest";
import { createStyle, SWISS_BOUNDS } from "../src/map/basemap";

describe("basemap style", () => {
  it("uses swisstopo WMTS in EPSG:3857 with attribution", () => {
    const style = createStyle();
    // one tactical map (Nr. 78): WMTS only for the check image and the slope layer
    for (const id of ["luftbild", "hangneigung"]) {
      const src = style.sources[id] as { tiles: string[]; attribution: string };
      expect(src.tiles[0]).toContain("wmts.geo.admin.ch");
      expect(src.tiles[0]).toContain("/3857/");
      expect(src.attribution).toContain("swisstopo");
    }
  });
  it("bounds cover Bern", () => {
    const [w, s, e, n] = SWISS_BOUNDS;
    expect(7.4386).toBeGreaterThan(w);
    expect(7.4386).toBeLessThan(e);
    expect(46.9511).toBeGreaterThan(s);
    expect(46.9511).toBeLessThan(n);
  });
});
