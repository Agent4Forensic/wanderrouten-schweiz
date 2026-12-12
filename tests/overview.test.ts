import { describe, expect, it } from "vitest";
import { expression, validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import {
  IS_HOLLOW,
  KIND_DASH,
  KIND_DASH_EXPR,
  KIND_LABEL,
  LINE_KIND_EXPR,
  SOLID_FILTER,
  fromLegacy,
  lineKindOf,
  pieceLabel,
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

  it("keeps the kind of way of the snapped pieces", () => {
    const track = {
      type: "Feature",
      geometry: line(7, 7.3),
      properties: {
        snapped: {
          pieces: [
            { c: 1, w: 1, g: line(7, 7.1).coordinates },
            { c: 0, w: 3, k: 1, g: line(7.1, 7.2).coordinates },
          ],
        },
      },
    } as unknown as TrackFeature;
    expect(selectedLines(track).features.map((f) => f.properties)).toEqual([
      { c: 1, w: 1 },
      { c: 0, k: 1, w: 3 },
    ]);
  });
});

describe("line kind by swissTLM3D kind of way (Nr. 85)", () => {
  it("Pfad dashed, Fahrweg solid, Strasse hollow, Wegspur dotted, off-network unchecked", () => {
    expect(lineKindOf(1, 1)).toBe("dashed");
    expect(lineKindOf(0, 2)).toBe("solid");
    expect(lineKindOf(2, 3)).toBe("hollow");
    expect(lineKindOf(1, 4)).toBe("dotted");
    expect(lineKindOf(0, 5)).toBe("solid"); // Platz
    expect(lineKindOf(0, 6)).toBe("solid"); // Verbindung
    expect(lineKindOf(-1, 2)).toBe("unchecked");
    // unknown kind (old data): never drawn as an easy road
    expect(lineKindOf(0)).toBe("dashed");
    expect(lineKindOf(0, 0)).toBe("dashed");
  });

  it("solid and hollow have no dash, the others do", () => {
    expect(KIND_DASH.solid).toBeNull();
    expect(KIND_DASH.hollow).toBeNull();
    for (const k of ["dashed", "dotted", "unchecked"] as const)
      expect(KIND_DASH[k]?.length).toBe(2);
    expect(KIND_LABEL.hollow).toContain("Strasse");
  });

  it("labels a piece with category and kind of way", () => {
    expect(pieceLabel(1, 1)).toBe("Bergwanderweg · Pfad");
    expect(pieceLabel(0)).toBe("Wanderweg");
    expect(pieceLabel(-1, 2)).toContain("ungeprüft");
  });

  it("the map expressions agree with lineKindOf", () => {
    const kind = expression.createExpression(LINE_KIND_EXPR, "test");
    const solid = expression.createExpression(SOLID_FILTER, "test");
    const hollow = expression.createExpression(IS_HOLLOW, "test");
    const dash = expression.createExpression(KIND_DASH_EXPR, "test");
    for (const e of [kind, solid, hollow, dash]) expect(e.result).toBe("success");
    if (
      kind.result !== "success" ||
      solid.result !== "success" ||
      hollow.result !== "success" ||
      dash.result !== "success"
    )
      return;
    for (const [c, w] of [
      [0, 1],
      [1, 2],
      [2, 3],
      [0, 4],
      [0, 5],
      [-1, undefined],
      [1, undefined],
    ] as [number, number | undefined][]) {
      const f = { type: "LineString", properties: w == null ? { c } : { c, w } };
      const want = lineKindOf(c, w);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ev = (x: { evaluate: (...a: any[]) => unknown }) => x.evaluate({ zoom: 12 }, f);
      expect(ev(kind.value)).toBe(want);
      expect(ev(solid.value)).toBe(want === "solid" || want === "hollow");
      expect(ev(hollow.value)).toBe(want === "hollow");
      if (want !== "solid" && want !== "hollow") expect(ev(dash.value)).toEqual(KIND_DASH[want]);
    }
  });

  it("is valid in a line layer with gap width (MapLibre style spec)", () => {
    const style = {
      version: 8,
      sources: { r: { type: "geojson", data: { type: "FeatureCollection", features: [] } } },
      layers: [
        {
          id: "solid",
          type: "line",
          source: "r",
          filter: SOLID_FILTER,
          paint: {
            "line-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              7,
              2,
              11,
              ["case", IS_HOLLOW, 1.2, 4],
            ],
            "line-gap-width": [
              "interpolate",
              ["linear"],
              ["zoom"],
              7,
              0,
              11,
              ["case", IS_HOLLOW, 2, 0],
            ],
          },
        },
        {
          id: "dashed",
          type: "line",
          source: "r",
          filter: ["!", SOLID_FILTER],
          paint: { "line-dasharray": KIND_DASH_EXPR },
        },
      ],
    };
    expect(validateStyleMin(style as never)).toEqual([]);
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
    // kind of way on (almost) every piece on the network (Nr. 85)
    const onNet = d.features.filter((f) => f.properties.c >= 0);
    const withWay = onNet.filter((f) => f.properties.w);
    expect(withWay.length / onNet.length).toBeGreaterThan(0.99);
  });
});
