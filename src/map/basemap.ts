import type { StyleSpecification } from "maplibre-gl";

/** swisstopo WMTS in Web-Mercator (EPSG:3857). Free use under OGD terms, attribution required. */
const WMTS = "https://wmts.geo.admin.ch/1.0.0";
const SWISSTOPO_ATTR =
  '© <a href="https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste" target="_blank" rel="noopener">swisstopo</a>';

/** Area served by swisstopo WMTS; tiles outside answer HTTP 400, so never request them. */
const SWISSTOPO_COVERAGE: [number, number, number, number] = [5.14, 45.4, 11.48, 48.23];

export type BaseLayer = "landeskarte" | "luftbild";

/** Switzerland incl. a small margin, [W, S, E, N]. */
export const SWISS_BOUNDS: [number, number, number, number] = [5.7, 45.7, 10.7, 47.95];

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
        maxzoom: 18,
        attribution: SWISSTOPO_ATTR,
      },
      luftbild: {
        type: "raster",
        tiles: [`${WMTS}/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg`],
        tileSize: 256,
        bounds: SWISSTOPO_COVERAGE,
        maxzoom: 19,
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
      // Global terrain-RGB (Terrarium encoding), AWS Open Data "Terrain Tiles".
      terrain: {
        type: "raster-dem",
        tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 15,
        attribution:
          'Relief: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Mapzen Terrain Tiles</a>',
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
        paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.45, 11, 0.9] },
      },
    ],
  };
}
