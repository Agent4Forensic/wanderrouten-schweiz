import { describe, expect, it } from "vitest";
import {
  detailLevels,
  detailSafe,
  detailTileSize,
  hideFrom,
  NAMES_SRC,
  preferDetail,
} from "../src/map/detail";
import { createStyle } from "../src/map/basemap";
import { contourFadeIn } from "../src/map/overlays";
import type { LayerSpecification } from "maplibre-gl";

describe("finest map detail at every zoom (Nr. 96)", () => {
  it("draws fills and lines two levels finer in 2D, one in 3D", () => {
    expect(detailLevels(false)).toBe(2);
    expect(detailLevels(true)).toBe(1);
    expect(detailTileSize(false)).toBe(128);
    expect(detailTileSize(true)).toBe(256);
  });

  it("keeps names and point marks at the normal level", () => {
    const st = createStyle(7);
    expect(st.sources[NAMES_SRC]).toBeDefined();
    const onBase = st.layers.filter((l) => (l as { source?: string }).source === "swissbase");
    expect(onBase.length).toBeGreaterThan(0);
    expect(onBase.some((l) => l.type === "symbol" || l.type === "circle")).toBe(false);
    const names = st.layers.filter((l) => (l as { source?: string }).source === NAMES_SRC);
    expect(names.some((l) => l.id === "ov-peak")).toBe(true);
    expect(names.some((l) => l.id === "ov-peak-label")).toBe(true);
  });

  it("relief shading two levels finer (tile size 128)", () => {
    expect((createStyle(7).sources.hillshade as { tileSize?: number }).tileSize).toBe(128);
  });

  it("turns maxzoom of a detail layer into an opacity", () => {
    const st = createStyle(7);
    const c = st.layers.find((l) => l.id === "tk-contour") as LayerSpecification & {
      maxzoom?: number;
      paint: Record<string, unknown>;
    };
    expect(c.maxzoom).toBeUndefined();
    expect(c.paint["line-opacity"]).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      11,
      0.25,
      12.5,
      0.4,
      13,
      0,
    ]);
    // labels keep their maxzoom (normal level)
    const label = { id: "x", type: "symbol", source: NAMES_SRC, maxzoom: 14 } as LayerSpecification;
    expect(detailSafe(label)).toBe(label);
  });

  it("hides a curve from a zoom on", () => {
    expect(hideFrom(0.5, 13)).toEqual(["step", ["zoom"], 0.5, 13, 0]);
    const v = hideFrom(["interpolate", ["linear"], ["zoom"], 11, 0, 12, 0.2, 14, 0.25], 13);
    expect(v).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      11,
      0,
      12,
      0.2,
      12.99,
      expect.closeTo(0.22475, 6),
      13,
      0,
    ]);
  });

  it("fades the base map contours in from 12.5", () => {
    const l = contourFadeIn({
      id: "plan-contour_line",
      type: "line",
      source: "swissbase",
      "source-layer": "contour_line",
      minzoom: 13,
      paint: { "line-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.45, 14, 0.55] },
    } as LayerSpecification) as LayerSpecification & {
      minzoom: number;
      paint: Record<string, unknown>;
    };
    expect(l.minzoom).toBe(12.5);
    expect(l.paint["line-opacity"]).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      12.5,
      0,
      13,
      0.45,
      14,
      0.55,
    ]);
  });

  it("changes nothing when MapLibre's internals differ", () => {
    const map = { style: { tileManagers: {} }, getTerrain: () => null, triggerRepaint() {} };
    expect(preferDetail(map as never)).toBe(false);
  });

  it("chooses the level with the smaller size, creates tiles with 512", () => {
    const seen: number[] = [];
    const mk = () => {
      const tm = {
        _source: { tileSize: 512, reparseOverscaled: true },
        update() {
          seen.push(tm._source.tileSize);
          tm._updateRetainedTiles();
        },
        _updateRetainedTiles() {
          seen.push(tm._source.tileSize);
        },
      };
      return tm;
    };
    const map = {
      style: { tileManagers: { swissbase: mk(), swissrelief: mk() } },
      getTerrain: () => null,
      triggerRepaint() {},
      _zoomLevelsToOverscale: 4,
    };
    expect(preferDetail(map as never)).toBe(true);
    const tm = map.style.tileManagers.swissbase;
    tm.update();
    expect(seen).toEqual([128, 512]);
    expect(tm._source.tileSize).toBe(512);
    expect(tm._source.reparseOverscaled).toBe(false);
    expect(map._zoomLevelsToOverscale).toBe(4);
    // a second call changes nothing
    expect(preferDetail(map as never)).toBe(true);
    tm.update();
    expect(seen).toEqual([128, 512, 128, 512]);
  });
});
