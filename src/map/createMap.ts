import * as maplibregl from "maplibre-gl";
// MapLibre 6 ships its worker as a separate ES module. Let Vite bundle it (with its shared chunk)
// and hand MapLibre the resulting URL, so dev server and static build both work.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerUrl);
import { ensureVegetation } from "./vegetation";
type MlMap = maplibregl.Map;
import { createStyle, SWISS_BOUNDS } from "./basemap";
import { addPlanLayers, setPlanVisible, styleOverlaysFor, type BaseKind } from "./overlays";
import { SHEET } from "./mask";
import { registerTileCache, startPrefetch, tileRequest } from "./tilecache";

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zoom range: country overview (≈ z7) down to the native detail of the Landeskarte (z18). */
// zoomed out further, the country turns into a small sheet of paper: stop at the overview
export const MIN_ZOOM = 6.3;
export const MAX_ZOOM = 18.5;
export const PITCH_3D = 65;
/** close to reality: a light boost only, so mountains keep their true proportions */
export const EXAGGERATION_3D = 1.15;

/**
 * Relief height by zoom: close up true to scale (light 1.15 boost), further out stronger, so the
 * Alps still read as mountains in the overview instead of a flat sheet.
 */
export function exaggerationFor(zoom: number): number {
  const stops: [number, number][] = [
    [7, 2.6],
    [9, 1.9],
    [11, 1.45],
    [13, EXAGGERATION_3D],
  ];
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, e1] = stops[i];
    const [z0, e0] = stops[i - 1];
    if (zoom <= z1) return e0 + ((e1 - e0) * (zoom - z0)) / (z1 - z0);
  }
  return EXAGGERATION_3D;
}

/** Steepest tilt by zoom: far out a flatter view, so the horizon (and the edge of the sheet) stays out of sight. */
export function maxPitchFor(zoom: number): number {
  return zoom < 7.5 ? 50 : zoom < 9 ? 50 + ((zoom - 7.5) / 1.5) * 25 : 85;
}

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

/**
 * Compass: a large needle that always points north; click turns the map back to north
 * (and flat in 2D). Shows the current heading as text for screen readers and on hover.
 */
class CompassControl implements maplibregl.IControl {
  private el: HTMLElement | null = null;
  private map: MlMap | null = null;
  private readonly update = () => {
    if (!this.map || !this.el) return;
    const b = this.map.getBearing();
    const needle = this.el.querySelector<SVGElement>(".compass-needle")!;
    needle.style.transform = `rotate(${-b}deg)`;
    const btn = this.el.querySelector("button")!;
    const deg = Math.round(((b % 360) + 360) % 360);
    const dir = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
    const label = `Kompass: Blick nach ${dir} (${deg}°). Klicken richtet nach Norden aus.`;
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.classList.toggle("is-rotated", deg !== 0);
  };
  onAdd(map: MlMap): HTMLElement {
    this.map = map;
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group compass-ctrl";
    el.innerHTML =
      '<button type="button" class="ctrl-compass"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" class="compass-ring"/><g class="compass-needle"><path d="M20 5 26 20H14z" class="needle-n"/><path d="M20 35 14 20h12z" class="needle-s"/></g><text x="20" y="4.2" class="compass-n">N</text></svg></button>';
    el.querySelector("button")!.addEventListener("click", () =>
      map.easeTo({ bearing: 0, duration: prefersReducedMotion() ? 0 : 500 }),
    );
    map.on("rotate", this.update);
    this.el = el;
    this.update();
    return el;
  }
  onRemove(): void {
    this.map?.off("rotate", this.update);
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
  registerTileCache();
  const map = new maplibregl.Map({
    container,
    // tiles come from the local store on this device (see tilecache.ts)
    transformRequest: tileRequest,
    style: createStyle(),
    bounds: SWISS_BOUNDS,
    fitBoundsOptions: { padding: 16 },
    maxBounds: [
      [SHEET[0], SHEET[1]],
      [SHEET[2], SHEET[3]],
    ],
    // keep more already loaded tiles (terrain, relief) when zooming back and forth
    maxTileCacheZoomLevels: 8,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxPitch: 85,
    attributionControl: { compact: false },
    cooperativeGestures: false,
    // scroll/pinch, double-click and keyboard (+/−, arrows) zoom are on by default; keep them
    keyboard: true,
    doubleClickZoom: true,
    // smoother wheel zoom on trackpads and mice
    renderWorldCopies: false,
  });
  map.scrollZoom.setWheelZoomRate(1 / 300);
  // relief height and tilt limit follow the zoom (one update per frame)
  let raf = 0;
  let lastEx = 0;
  map.on("zoom", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const z = map.getZoom();
      map.setMaxPitch(maxPitchFor(z));
      if (!map.getTerrain()) return;
      const ex = exaggerationFor(z);
      if (Math.abs(ex - lastEx) < 0.02) return;
      lastEx = ex;
      setExaggeration(map, ex);
    });
  });
  map.once("load", () => {
    startPrefetch(map);
    // 3D: allow more zoom levels side by side, so distant mountains keep their detail
    map.setSourceTileLodParams(5, 4, "terrain");
  });
  map.addControl(new CompassControl(), "top-right");
  map.addControl(new HomeControl(), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  return map;
}

/**
 * Change the relief height without `setTerrain`: that call destroys the terrain and every rendered
 * tile texture and builds them anew – visible as reloading on every zoom step. The height is a shader
 * value, so updating it on the live terrain (and its elevation sampler) is enough; fallback: setTerrain.
 */
function setExaggeration(map: MlMap, ex: number): void {
  const t = (map as unknown as { terrain?: { exaggeration: number; coverage?: object } }).terrain;
  if (t && typeof t.exaggeration === "number") {
    t.exaggeration = ex;
    if (t.coverage && "exaggeration" in t.coverage)
      (t.coverage as { exaggeration: number }).exaggeration = ex;
    map.triggerRepaint();
    return;
  }
  map.setTerrain({ source: "terrain", exaggeration: ex });
}

let currentBase: BaseKind = "plan";
let planReady: Promise<boolean> | null = null;

export const currentBaseKind = (): BaseKind => currentBase;

/**
 * Map look:
 * - "plan" ("Karte"): swisstopo light base map (vector: landcover, water, contours) with relief
 *   shading – a drawn, calm map (default)
 * - "gelaende" ("Luftbild"): swisstopo aerial image + soft relief shading
 * - "wanderkarte": swisstopo national map (Landeskarte) – the classic hiking map
 * Overlays (water, rail, roads, names) are restyled for each look.
 */
export async function setBaseKind(map: MlMap, base: BaseKind): Promise<void> {
  currentBase = base;
  document
    .querySelectorAll<HTMLElement>("[data-base]")
    .forEach((b) => b.setAttribute("aria-checked", String(b.dataset.base === base)));
  map.setLayoutProperty("luftbild", "visibility", base === "gelaende" ? "visible" : "none");
  map.setLayoutProperty("relief", "visibility", base === "wanderkarte" ? "none" : "visible");
  // on the drawn map a lighter touch: the relief only models the slopes, like a sketch
  map.setLayoutProperty("landeskarte", "visibility", base === "wanderkarte" ? "visible" : "none");
  if (base === "plan") {
    planReady ??= addPlanLayers(map, "wanderwege");
    const ok = await planReady;
    if (currentBase !== "plan") return;
    if (!ok) {
      document.dispatchEvent(
        new CustomEvent("wr:hint", { detail: "Plan-Karte nicht erreichbar – zeige Landeskarte." }),
      );
      planReady = null;
      return setBaseKind(map, "wanderkarte");
    }
  }
  if (planReady) setPlanVisible(map, base === "plan");
  ensureVegetation(map, base === "plan");
  // stronger shading far out (mountains read as mountains), finer close up
  map.setPaintProperty(
    "relief",
    "hillshade-exaggeration",
    base === "plan"
      ? ["interpolate", ["linear"], ["zoom"], 6, 0.6, 9, 0.38, 12, 0.2]
      : ["interpolate", ["linear"], ["zoom"], 6, 0.5, 9, 0.35, 12, 0.25],
  );
  map.setPaintProperty(
    "relief",
    "hillshade-shadow-color",
    base === "plan" ? "rgba(55, 66, 78, 0.38)" : "rgba(20, 24, 30, 0.45)",
  );
  styleOverlaysFor(map, base);
  document.dispatchEvent(new CustomEvent("wr:base", { detail: base }));
}

export const isTerrainOn = (map: MlMap): boolean => !!map.getTerrain();

let rotateHintShown = false;

/**
 * 3D relief on/off. On: terrain + tilt (and a slight rotation for depth) unless `moveCamera` is
 * false (the caller sets the camera itself). Off: back to a flat, north-up map.
 * Syncs the "3D" toggle button.
 */
export function setTerrainOn(map: MlMap, on: boolean, moveCamera = true): void {
  const duration = prefersReducedMotion() ? 0 : 900;
  document.querySelector('[data-toggle="terrain"]')?.setAttribute("aria-pressed", String(on));
  if (on) {
    map.setTerrain({ source: "terrain", exaggeration: exaggerationFor(map.getZoom()) });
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
          detail: "3D drehen und neigen: mit der rechten Maustaste ziehen (oder Ctrl + Ziehen).",
        }),
      );
    }
  } else {
    map.setTerrain(null);
    map.easeTo({ pitch: 0, bearing: 0, duration });
  }
  document.dispatchEvent(new CustomEvent("wr:terrain", { detail: on }));
}
