import type { RasterDEMSourceSpecification, StyleSpecification } from "maplibre-gl";

/** swisstopo WMTS in Web-Mercator (EPSG:3857). Free use under OGD terms, attribution required. */
const WMTS = "https://wmts.geo.admin.ch/1.0.0";
const SWISSTOPO_ATTR =
  '© <a href="https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste" target="_blank" rel="noopener">swisstopo</a>';

/** Area served by swisstopo WMTS; tiles outside answer HTTP 400, so never request them. */
const SWISSTOPO_COVERAGE: [number, number, number, number] = [5.14, 45.4, 11.48, 48.23];

export type BaseLayer = "landeskarte" | "luftbild";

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
      // Global terrain-RGB (Terrarium encoding), AWS Open Data "Terrain Tiles", native up to z15
      // (≈ 3–5 m/px grid; real accuracy depends on Mapzen's source data): zooming in loads finer meshes.
      terrain: dem(15),
      // separate source for the hillshade layers (MapLibre advises against sharing it with terrain)
      hillshade: dem(14),
      // swissNAMES3D place, summit and lake names as a transparent overlay for the aerial image
      namen: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.swissnames3d/default/current/3857/{z}/{x}/{y}.png`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        minzoom: 8,
        maxzoom: 18,
        attribution: SWISSTOPO_ATTR,
      },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#e9ece6" } },
      { id: "landeskarte", type: "raster", source: "landeskarte" },
      {
        id: "luftbild",
        type: "raster",
        source: "luftbild",
        layout: { visibility: "none" },
      },
      {
        id: "wanderwege",
        type: "raster",
        source: "wanderwege",
        minzoom: 7,
        // off by default: its red/yellow lines compete with the route colours (toggle "Wanderwege")
        layout: { visibility: "none" },
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.3, 10, 0.55, 13, 0.8],
        },
      },
      // 3D: soft multidirectional shading on top of the aerial image – ridges and gullies read
      // like a model instead of a flat photo (shown automatically in 3D, see setTerrainOn)
      {
        id: "relief3d",
        type: "hillshade",
        source: "hillshade",
        layout: { visibility: "none" },
        paint: {
          "hillshade-method": "multidirectional",
          "hillshade-exaggeration": 0.25,
          "hillshade-shadow-color": "rgba(20, 24, 30, 0.45)",
          "hillshade-highlight-color": "rgba(255, 250, 240, 0.12)",
          "hillshade-accent-color": "rgba(20, 24, 30, 0.15)",
        },
      },
      {
        id: "namen",
        type: "raster",
        source: "namen",
        minzoom: 8,
        layout: { visibility: "none" },
        paint: { "raster-opacity": 0.9 },
      },
      // subtle 2D relief shading (toggle "Schattierung"); mainly useful on the aerial image
      {
        id: "hillshade",
        type: "hillshade",
        source: "hillshade",
        layout: { visibility: "none" },
        paint: {
          "hillshade-exaggeration": 0.35,
          "hillshade-shadow-color": "rgba(40, 40, 30, 0.55)",
          "hillshade-highlight-color": "rgba(255, 255, 255, 0.25)",
          "hillshade-accent-color": "rgba(40, 40, 30, 0.2)",
        },
      },
    ],
    // horizon and haze for the 3D view (only visible when the map is tilted)
    // alpine sky: deep blue zenith, pale hazy horizon, aerial perspective on distant ranges
    sky: {
      "sky-color": "#5f97cf",
      "horizon-color": "#dfe9f2",
      "fog-color": "#d9e3ea",
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.55,
      "fog-ground-blend": 0.6,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 6, 1, 10, 0.6, 14, 0.2],
    },
  };
}
