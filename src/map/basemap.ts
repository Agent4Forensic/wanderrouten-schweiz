import type { RasterDEMSourceSpecification, StyleSpecification } from "maplibre-gl";
import { buildingLayer, maskLayers, maskSourceData, PAPER_COLOR } from "./mask";
import { overlayLayers, SWISS_GLYPHS, SWISSBASE_TILES } from "./overlays";

/** swisstopo WMTS in Web-Mercator (EPSG:3857). Free use under OGD terms, attribution required. */
const WMTS = "https://wmts.geo.admin.ch/1.0.0";
const SWISSTOPO_ATTR =
  '© <a href="https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste" target="_blank" rel="noopener">swisstopo</a>';

/** Area served by swisstopo WMTS; tiles outside answer HTTP 400, so never request them. */
const SWISSTOPO_COVERAGE: [number, number, number, number] = [5.14, 45.4, 11.48, 48.23];

export type { BaseKind } from "./overlays";

/** Switzerland incl. a small margin, [W, S, E, N]. */
export const SWISS_BOUNDS: [number, number, number, number] = [5.7, 45.7, 10.7, 47.95];

const TERRAIN_ATTR =
  'Relief: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles</a>';

const dem = (maxzoom: number): RasterDEMSourceSpecification => ({
  type: "raster-dem",
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  encoding: "terrarium",
  tileSize: 256,
  maxzoom,
  attribution: TERRAIN_ATTR,
});

export function createStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: SWISS_GLYPHS,
    sources: {
      landeskarte: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        minzoom: 0,
        // native up to z18 (1:10'000 detail); above, MapLibre over-zooms the z18 tiles
        maxzoom: 18,
        attribution: SWISSTOPO_ATTR,
      },
      luftbild: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        maxzoom: 20,
        attribution: SWISSTOPO_ATTR,
      },
      wanderwege: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.swisstlm3d-wanderwege/default/current/3857/{z}/{x}/{y}.png`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        minzoom: 7,
        maxzoom: 18,
        attribution: SWISSTOPO_ATTR,
      },
      // Global terrain-RGB (Terrarium encoding), AWS Open Data "Terrain Tiles", native up to z15; used to z14 (finer levels add no real detail for Switzerland, only downloads)
      // (≈ 3–5 m/px grid; real accuracy depends on Mapzen's source data): zooming in loads finer meshes.
      terrain: dem(14),
      // separate source for the hillshade layers (MapLibre advises against sharing it with terrain)
      hillshade: dem(14),
      // selected vector content (water, rail, roads, names), styled in overlays.ts
      swissbase: {
        type: "vector",
        url: SWISSBASE_TILES,
        attribution: SWISSTOPO_ATTR,
      },
      // grey wash abroad, paper outside the map sheet, Swiss border (swissBOUNDARIES3D)
      mask: { type: "geojson", data: maskSourceData(), attribution: SWISSTOPO_ATTR },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": PAPER_COLOR } },
      {
        id: "landeskarte",
        type: "raster",
        source: "landeskarte",
        layout: { visibility: "none" },
        // switching looks: tiles appear at once instead of fading in
        paint: { "raster-fade-duration": 0 },
      },
      {
        id: "luftbild",
        type: "raster",
        source: "luftbild",
        layout: { visibility: "none" },
        paint: { "raster-fade-duration": 0 },
      },
      {
        id: "wanderwege",
        type: "raster",
        source: "wanderwege",
        minzoom: 7,
        // off by default: its red/yellow lines compete with the route colours (layer "Wanderwegnetz")
        layout: { visibility: "none" },
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.3, 10, 0.55, 13, 0.8],
        },
      },
      // soft multidirectional shading on the aerial image – ridges and gullies read like a model
      // instead of a flat photo (view "Gelände", 2D and 3D)
      {
        id: "relief",
        type: "hillshade",
        source: "hillshade",
        paint: {
          "hillshade-method": "multidirectional",
          "hillshade-exaggeration": 0.25,
          "hillshade-shadow-color": "rgba(20, 24, 30, 0.45)",
          "hillshade-highlight-color": "rgba(255, 250, 240, 0.12)",
          "hillshade-accent-color": "rgba(20, 24, 30, 0.15)",
        },
      },
      ...maskLayers(),
      ...overlayLayers(),
      buildingLayer(),
    ],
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
