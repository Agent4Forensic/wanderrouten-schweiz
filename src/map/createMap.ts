import * as maplibregl from "maplibre-gl";
// MapLibre 6 ships its worker as a separate ES module. Let Vite bundle it (with its shared chunk)
// and hand MapLibre the resulting URL, so dev server and static build both work.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerUrl);
type MlMap = maplibregl.Map;
import { createStyle, SWISS_BOUNDS, type BaseLayer } from "./basemap";

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createMap(container: HTMLElement): MlMap {
  const map = new maplibregl.Map({
    container,
    style: createStyle(),
    bounds: SWISS_BOUNDS,
    fitBoundsOptions: { padding: 16 },
    maxBounds: [
      [4.5, 45.0],
      [11.9, 48.6],
    ],
    maxPitch: 75,
    attributionControl: { compact: false },
    cooperativeGestures: false,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  return map;
}

export function setBaseLayer(map: MlMap, base: BaseLayer): void {
  map.setLayoutProperty("landeskarte", "visibility", base === "landeskarte" ? "visible" : "none");
  map.setLayoutProperty("luftbild", "visibility", base === "luftbild" ? "visible" : "none");
}

export function setTrailsVisible(map: MlMap, visible: boolean): void {
  map.setLayoutProperty("wanderwege", "visibility", visible ? "visible" : "none");
}

export function setTerrain(map: MlMap, on: boolean): void {
  const duration = prefersReducedMotion() ? 0 : 800;
  if (on) {
    map.setTerrain({ source: "terrain", exaggeration: 1.3 });
    map.easeTo({ pitch: 60, duration });
  } else {
    map.setTerrain(null);
    map.easeTo({ pitch: 0, bearing: 0, duration });
  }
}
