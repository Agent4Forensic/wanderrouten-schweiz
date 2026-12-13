import type {
  LayerSpecification,
  RasterDEMSourceSpecification,
  StyleSpecification,
} from "maplibre-gl";
import { buildingLayer, maskLayers, maskSourceData, PAPER_COLOR } from "./mask";
import { overlayLayers, SWISS_GLYPHS, SWISSBASE_TILES } from "./overlays";
import { realLayers, RELIEF_TILES } from "./landscape";
import { RELIEF_SRC } from "./tactical";
import { detailSafe, HILLSHADE_TILE, NAMES_SRC } from "./detail";

/** swisstopo WMTS in Web-Mercator (EPSG:3857). Free use under OGD terms, attribution required. */
const WMTS = "https://wmts.geo.admin.ch/1.0.0";
const SWISSTOPO_ATTR =
  '© <a href="https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste" target="_blank" rel="noopener">swisstopo</a>';

/** Area served by swisstopo WMTS; tiles outside answer HTTP 400, so never request them. */
const SWISSTOPO_COVERAGE: [number, number, number, number] = [5.14, 45.4, 11.48, 48.23];

/** Switzerland incl. a small margin, [W, S, E, N]. */
export const SWISS_BOUNDS: [number, number, number, number] = [5.7, 45.7, 10.7, 47.95];

const TERRAIN_ATTR =
  'Relief: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles</a>';

const dem = (maxzoom: number, tileSize = 256): RasterDEMSourceSpecification => ({
  type: "raster-dem",
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  encoding: "terrarium",
  tileSize,
  maxzoom,
  attribution: TERRAIN_ATTR,
});

/**
 * Layers for the detail sources (DECISIONS Nr. 96): names and point marks of the base map move to
 * the source at the normal level, `maxzoom` of fills and lines becomes an opacity (detail.ts).
 */
export function forDetail(layers: LayerSpecification[]): LayerSpecification[] {
  return layers.map((l) => {
    const src = (l as { source?: string }).source;
    if (src === "swissbase" && (l.type === "symbol" || l.type === "circle"))
      return { ...l, source: NAMES_SRC } as LayerSpecification;
    return detailSafe(l);
  });
}

/** `month`: season of the realistic terrain colours (DECISIONS Nr. 84), default this month */
export function createStyle(month = new Date().getMonth() + 1): StyleSpecification {
  return {
    version: 8,
    glyphs: SWISS_GLYPHS,
    sources: {
      luftbild: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        maxzoom: 20,
        attribution: SWISSTOPO_ATTR,
      },
      // "Hangneigung über 30°" (swisstopo, derived from swissALTI3D at 10 m); optional layer
      hangneigung: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.hangneigung-ueber_30/default/current/3857/{z}/{x}/{y}.png`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        minzoom: 6,
        // 10 m data: z15 tiles are fine enough, closer MapLibre over-zooms them
        maxzoom: 15,
        attribution: SWISSTOPO_ATTR,
      },
      // Global terrain-RGB (Terrarium encoding), AWS Open Data "Terrain Tiles", native up to z15; used to z14 (finer levels add no real detail for Switzerland, only downloads)
      // The 3D mesh uses z12 at most (≈ 26 m grid, loaded for the whole country at the first start), so the
      // heights stay the same from z12 inwards: finer levels used to make peaks jump while zooming
      // (Jan, 2026-12-13). The fine shading keeps z14.
      terrain: dem(12),
      // separate source for the hillshade layers (MapLibre advises against sharing it with terrain);
      // tile size 128: two levels finer than the map zoom, the finest heights (z14) from map zoom
      // 11.5 on, so the shading no longer changes when zooming in further (DECISIONS Nr. 96)
      hillshade: dem(14, HILLSHADE_TILE),
      // selected vector content (water, rail, roads, names), styled in overlays.ts; fills and lines
      // drawn from finer tiles than the map zoom (detail.ts, DECISIONS Nr. 96)
      swissbase: {
        type: "vector",
        url: SWISSBASE_TILES,
        attribution: SWISSTOPO_ATTR,
      },
      // the same tiles at the normal level for names and point marks (their density and size
      // follow the map zoom)
      [NAMES_SRC]: { type: "vector", url: SWISSBASE_TILES, attribution: SWISSTOPO_ATTR },
      // swisstopo relief masks (rock, scree) and hachures; the light base map reuses this source
      [RELIEF_SRC]: { type: "vector", url: RELIEF_TILES, attribution: SWISSTOPO_ATTR },
      // grey wash abroad, paper outside the map sheet, Swiss border (swissBOUNDARIES3D)
      mask: { type: "geojson", data: maskSourceData(), attribution: SWISSTOPO_ATTR },
    },
    layers: forDetail([
      { id: "bg", type: "background", paint: { "background-color": PAPER_COLOR } },
      // realistic terrain: ground colour by height and season, materials (DECISIONS Nr. 84)
      ...realLayers(month),
      {
        id: "luftbild",
        type: "raster",
        source: "luftbild",
        layout: { visibility: "none" },
        paint: { "raster-fade-duration": 0 },
      },
      // soft multidirectional shading: ridges and gullies read like a model (2D and 3D)
      {
        id: "relief",
        type: "hillshade",
        source: "hillshade",
        paint: {
          "hillshade-method": "multidirectional",
          // stronger far out (mountains read as mountains), finer close up
          "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 6, 0.6, 9, 0.38, 12, 0.2],
          "hillshade-shadow-color": "rgba(55, 66, 78, 0.38)",
          "hillshade-highlight-color": "rgba(255, 250, 240, 0.12)",
          "hillshade-accent-color": "rgba(20, 24, 30, 0.15)",
        },
      },
      {
        id: "slope30",
        type: "raster",
        source: "hangneigung",
        layout: { visibility: "none" },
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 13, 0.6],
          "raster-fade-duration": 0,
        },
      },
      ...maskLayers(),
      ...overlayLayers(),
      buildingLayer(),
    ]),
    // alpine sky: deep blue zenith, pale hazy horizon, aerial perspective on distant ranges
    sky: {
      "sky-color": "#5f97cf",
      "horizon-color": "#e6edf2",
      "fog-color": "#e4e8e6",
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.55,
      "fog-ground-blend": 0.6,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 6, 1, 10, 0.6, 14, 0.2],
    },
  };
}
