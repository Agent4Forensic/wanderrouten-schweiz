import { describe, expect, it } from "vitest";
import {
  CAT_DASH,
  fromLegacy,
  hiddenPieces,
  indexOverview,
  isOverviewData,
  routesOnPiece,
  selectedLines,
  type OverviewData,
} from "../src/map/overview";
import type { TrackFeature } from "../src/types";

const line = (x0: number, x1: number): GeoJSON.LineString => ({
  type: "LineString",
  coordinates: [
    [x0, 46.5],
    [x1, 46.5],
  ],
});

// routes a and b share piece 1; piece 0 only a, piece 2 only b (unchecked)
const data: OverviewData = {
  type: "FeatureCollection",
  routes: ["a", "b"],
  groups: [[0], [0, 1], [1]],
  features: [
    { type: "Feature", properties: { i: 0, c: 0, g: 0 }, geometry: line(7.0, 7.1) },
    { type: "Feature", properties: { i: 1, c: 1, g: 1 }, geometry: line(7.1, 7.2) },
    { type: "Feature", properties: { i: 2, c: -1, g: 2 }, geometry: line(7.2, 7.3) },
  ],
};

describe("overview of snapped routes", () => {
  it("indexes the pieces of every route", () => {
    const ix = indexOverview(data);
    expect(ix.piecesOfRoute[ix.routeIndex.get("a")!]).toEqual([0, 1]);
    expect(ix.piecesOfRoute[ix.routeIndex.get("b")!]).toEqual([1, 2]);
  });

  it("hides a shared stretch only when none of its routes is visible", () => {
    const ix = indexOverview(data);
    expect([...hiddenPieces(ix, new Set(["a"]))]).toEqual([2]);
    expect([...hiddenPieces(ix, new Set(["b"]))]).toEqual([0]);
    expect([...hiddenPieces(ix, new Set())].sort()).toEqual([0, 1, 2]);
  });

  it("lists the (visible) routes on a stretch", () => {
    const ix = indexOverview(data);
    expect(routesOnPiece(ix, 1)).toEqual(["a", "b"]);
    expect(routesOnPiece(ix, 1, new Set(["b"]))).toEqual(["b"]);
  });

  it("turns the old per-route file into unchecked pieces", () => {
    const old = fromLegacy({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { id: "x" },
          geometry: {
            type: "MultiLineString",
            coordinates: [line(7, 7.1).coordinates, line(7.2, 7.3).coordinates],
          },
        },
      ],
    });
    expect(isOverviewData(old)).toBe(true);
    expect(old.features.map((f) => f.properties)).toEqual([
      { i: 0, c: -1, g: 0 },
      { i: 1, c: -1, g: 0 },
    ]);
  });

  it("draws the selected route from its snapped pieces, with category", () => {
    const track = {
      type: "Feature",
      geometry: line(7, 7.3),
      properties: {
        snapped: {
          pieces: [
            { c: 0, g: line(7, 7.1).coordinates },
            { c: 1, k: 1, g: line(7.1, 7.2).coordinates },
            { c: -1, g: [[7.3, 46.5]] }, // degenerate: dropped
          ],
        },
      },
    } as unknown as TrackFeature;
    const fc = selectedLines(track);
    expect(fc.features.map((f) => f.properties)).toEqual([{ c: 0 }, { c: 1, k: 1 }]);
  });

  it("falls back to the drawn track as one unchecked line", () => {
    const track = {
      type: "Feature",
      geometry: line(7, 7.3),
      properties: {},
    } as unknown as TrackFeature;
    const fc = selectedLines(track);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].properties).toEqual({ c: -1 });
  });

  it("dashes Berg- and Alpinwanderweg, Wanderweg stays solid", () => {
    expect(CAT_DASH[0]).toBeNull();
    expect(CAT_DASH[1]).not.toBeNull();
    expect(CAT_DASH[2]).not.toBeNull();
  });
});

// node:fs without @types/node (tests only), as in ownroute.test.ts
type Fs = { existsSync(p: string): boolean; readFileSync(p: string, enc: string): string };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const REAL = new URL("../data/overview-coarse.geojson", import.meta.url).pathname;
const existsSync = (p: string) => fs.existsSync(p);
const readFileSync = (p: string, enc: string) => fs.readFileSync(p, enc);

describe.runIf(existsSync(REAL))("real overview data", () => {
  it("covers every route and draws shared stretches once", () => {
    const d = JSON.parse(readFileSync(REAL, "utf8")) as OverviewData;
    expect(isOverviewData(d)).toBe(true);
    const ix = indexOverview(d);
    expect(ix.piecesOfRoute.every((p) => p.length > 0)).toBe(true);
    const shared = d.features.filter((f) => d.groups[f.properties.g].length > 1);
    expect(shared.length).toBeGreaterThan(100);
    expect(d.features.every((f, k) => f.properties.i === k)).toBe(true);
  });
});
