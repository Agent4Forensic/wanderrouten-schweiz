import type * as maplibregl from "maplibre-gl";

type Layer = maplibregl.LayerSpecification;
type Ring = [number, number][];

/**
 * The map sheet: a clean rectangle around Switzerland. Inside it, everything abroad gets a light
 * grey wash (less detail, the eye stays on Swiss routes); outside it, plain paper.
 * [W, S, E, N] – same as the pan limit of the map.
 */
export const SHEET: [number, number, number, number] = [4.6, 45.2, 11.8, 48.4];
const PAPER = "#eceee9";

const rect = ([w, s, e, n]: [number, number, number, number]): Ring => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];

/**
 * Mask geometry. Without the border (`polys` null) only the paper around the sheet is drawn; the
 * border file is loaded separately ({@link loadMask}) so it does not weigh on the first load.
 */
export function maskSourceData(polys: Ring[][] | null = null): GeoJSON.FeatureCollection {
  const outers = (polys ?? []).map((p) => p[0]);
  const enclaves = (polys ?? []).flatMap((p) => p.slice(1));
  const f = (kind: string, geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
    type: "Feature",
    properties: { kind },
    geometry,
  });
  return {
    type: "FeatureCollection",
    features: [
      // world minus the sheet
      f("paper", {
        type: "Polygon",
        coordinates: [rect([-179, -85, 179, 85]), rect(SHEET).reverse()],
      }),
      // sheet minus Switzerland, plus the foreign enclaves
      ...(polys
        ? [
            f("abroad", {
              type: "MultiPolygon",
              coordinates: [
                [rect(SHEET), ...outers.map((r) => [...r].reverse())],
                ...enclaves.map((r) => [r]),
              ],
            }),
          ]
        : []),
      ...(polys
        ? [f("border", { type: "MultiLineString", coordinates: [...outers, ...enclaves] })]
        : []),
      f("frame", { type: "LineString", coordinates: rect(SHEET) }),
    ],
  };
}

/**
 * Mask layers: wash abroad, paper outside the sheet, lakes redrawn in one piece over the wash
 * (border lakes like Léman or Lago Maggiore would otherwise be cut in two), Swiss border, frame.
 * Insert after the base map and relief, before the overlays and routes.
 */
export function maskLayers(): Layer[] {
  const L = (l: unknown) => l as Layer;
  return [
    L({
      id: "mask-abroad",
      type: "fill",
      source: "mask",
      filter: ["==", ["get", "kind"], "abroad"],
      paint: { "fill-color": "#d8dad6", "fill-opacity": 0.82, "fill-antialias": false },
    }),
    L({
      id: "mask-paper",
      type: "fill",
      source: "mask",
      filter: ["==", ["get", "kind"], "paper"],
      paint: { "fill-color": PAPER, "fill-antialias": false },
    }),
    L({
      id: "lakes",
      type: "fill",
      source: "swissbase",
      "source-layer": "water",
      paint: { "fill-color": "#b9d7ec", "fill-outline-color": "#8fbcdc" },
    }),
    L({
      id: "mask-border",
      type: "line",
      source: "mask",
      filter: ["==", ["get", "kind"], "border"],
      layout: { "line-join": "round" },
      paint: {
        "line-color": "#4f5852",
        "line-opacity": 0.8,
        "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1, 12, 2.2],
      },
    }),
    L({
      id: "mask-frame",
      type: "line",
      source: "mask",
      filter: ["==", ["get", "kind"], "frame"],
      paint: { "line-color": "#9aa29b", "line-width": 1 },
    }),
  ];
}

export const PAPER_COLOR = PAPER;

/** Buildings in 3D from zoom 14 (swisstopo base map heights, `render_height`). */
export function buildingLayer(): Layer {
  return {
    id: "buildings-3d",
    type: "fill-extrusion",
    source: "swissbase",
    "source-layer": "building",
    minzoom: 14,
    paint: {
      "fill-extrusion-color": "#e4ded3",
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 5],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 0.9],
      "fill-extrusion-vertical-gradient": true,
    },
  } as Layer;
}

/** Load the Swiss border and fill in the wash abroad. */
export async function loadMask(map: maplibregl.Map): Promise<void> {
  const { default: outline } = await import("./ch-outline.json");
  const src = map.getSource("mask") as maplibregl.GeoJSONSource | undefined;
  src?.setData(maskSourceData(outline.polygons as unknown as Ring[][]));
}
