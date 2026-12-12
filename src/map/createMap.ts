import * as maplibregl from "maplibre-gl";
// MapLibre 6 ships its worker as a separate ES module. Let Vite bundle it (with its shared chunk)
// and hand MapLibre the resulting URL, so dev server and static build both work.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerUrl);
type MlMap = maplibregl.Map;
import { createStyle, SWISS_BOUNDS, type BaseLayer } from "./basemap";

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zoom range: country overview (≈ z7) down to the native detail of the Landeskarte (z18). */
export const MIN_ZOOM = 5.5;
export const MAX_ZOOM = 18.5;
export const PITCH_3D = 60;
export const EXAGGERATION_3D = 1.4;

/** "Schweiz zeigen": back to the full country view (keeps pitch 0 in 2D). */
class HomeControl implements maplibregl.IControl {
  private el: HTMLElement | null = null;
  onAdd(map: MlMap): HTMLElement {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group";
    el.innerHTML =
      '<button type="button" class="ctrl-home" aria-label="Ganze Schweiz zeigen" title="Ganze Schweiz zeigen"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 10v9h11v-9"/></svg></button>';
    el.querySelector("button")!.addEventListener("click", () => showSwitzerland(map));
    this.el = el;
    return el;
  }
  onRemove(): void {
    this.el?.remove();
  }
}

export function showSwitzerland(map: MlMap): void {
  map.fitBounds(SWISS_BOUNDS, {
    padding: 16,
    pitch: isTerrainOn(map) ? 45 : 0,
    bearing: 0,
    duration: prefersReducedMotion() ? 0 : 700,
  });
}

export function createMap(container: HTMLElement): MlMap {
  const map = new maplibregl.Map({
    container,
    style: createStyle(),
    bounds: SWISS_BOUNDS,
    fitBoundsOptions: { padding: 16 },
    maxBounds: [
      [4.6, 45.2],
      [11.8, 48.4],
    ],
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxPitch: 75,
    attributionControl: { compact: false },
    cooperativeGestures: false,
    // scroll/pinch, double-click and keyboard (+/−, arrows) zoom are on by default; keep them
    keyboard: true,
    doubleClickZoom: true,
    // smoother wheel zoom on trackpads and mice
    renderWorldCopies: false,
  });
  map.scrollZoom.setWheelZoomRate(1 / 300);
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  map.addControl(new HomeControl(), "top-right");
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

export function setHillshade(map: MlMap, on: boolean): void {
  map.setLayoutProperty("hillshade", "visibility", on ? "visible" : "none");
}

export const isTerrainOn = (map: MlMap): boolean => !!map.getTerrain();

let rotateHintShown = false;

/**
 * 3D relief on/off. On: terrain + tilt (and a slight rotation for depth) unless `moveCamera` is
 * false (the caller sets the camera itself). Off: back to a flat, north-up map.
 * Syncs the "3D-Relief" toggle button.
 */
export function setTerrainOn(map: MlMap, on: boolean, moveCamera = true): void {
  const duration = prefersReducedMotion() ? 0 : 900;
  document.querySelector('[data-toggle="terrain"]')?.setAttribute("aria-pressed", String(on));
  if (on) {
    map.setTerrain({ source: "terrain", exaggeration: EXAGGERATION_3D });
    if (moveCamera)
      map.easeTo({
        pitch: PITCH_3D,
        bearing: Math.abs(map.getBearing()) > 1 ? map.getBearing() : -15,
        zoom: Math.max(map.getZoom(), 8),
        duration,
      });
    if (!rotateHintShown) {
      rotateHintShown = true;
      document.dispatchEvent(
        new CustomEvent("wr:hint", {
          detail: "3D: Drehen und Neigen mit rechter Maustaste oder Ctrl + Ziehen.",
        }),
      );
    }
  } else {
    map.setTerrain(null);
    map.easeTo({ pitch: 0, bearing: 0, duration });
  }
}
