import * as maplibregl from "maplibre-gl";
// MapLibre 6 ships its worker as a separate ES module. Let Vite bundle it (with its shared chunk)
// and hand MapLibre the resulting URL, so dev server and static build both work.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerUrl);
type MlMap = maplibregl.Map;
import { createStyle, SWISS_BOUNDS } from "./basemap";
import { useBakedShade } from "./shade";
import { addPlanLayers, styleOverlays } from "./overlays";
import { addTacticalImages } from "./tactical";
import { SHEET } from "./mask";
import { registerTileCache, startPrefetch, tileRequest } from "./tilecache";
import { calmResize } from "./resize";
import { preferDetail } from "./detail";
import { startSphere, TERRAIN_LOD } from "./sphere";
import { solidReliefQueries } from "./occlusion";
import { installAtomic } from "./atomic";
import { footerNote } from "../ui/about";

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Zoom range: country overview (≈ z7) down to the native detail of the Landeskarte (z18). */
// zoomed out further, the country turns into a small sheet of paper: stop at the overview
export const MIN_ZOOM = 6.3;
export const MAX_ZOOM = 18.5;
export const PITCH_3D = 65;
/**
 * Relief height: true to scale and the same at every zoom (Jan, 2026-12-13). A height that follows the zoom
 * made the mountains grow and shrink while zooming in and out.
 */
export const EXAGGERATION_3D = 1;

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
    // keep already loaded tiles in memory when zooming back and forth: MapLibre sizes this cache by
    // the flat view (tiles across × levels); the tilted 3D view shows many more tiles per level, so
    // zooming out again redrew tiles from the store (DECISIONS Nr. 91)
    maxTileCacheZoomLevels: 16,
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
    // resizing is handled by calmResize (no flicker while dragging the window edge)
    trackResize: false,
  });
  calmResize(map, container);
  // jumps of the view (search, route, home, fitBounds) appear as a whole: still image of the old view
  // until the new one is loaded (Paket E, docs/fluessig-E.md); off with localStorage wr.atomic = "0"
  try {
    installAtomic(map);
  } catch {
    /* the map behaves as before */
  }
  // 3D: clicks and hover do not reach symbols hidden behind a mountain (DECISIONS Nr. 105)
  solidReliefQueries(map);
  // fills and lines of the swisstopo map from finer tiles than the map zoom (DECISIONS Nr. 96):
  // set up before the first tiles are chosen
  map.once("styledata", () => {
    if (!preferDetail(map)) map.once("load", () => preferDetail(map));
  });
  map.scrollZoom.setWheelZoomRate(1 / 300);
  // tilt limit follows the zoom (one update per frame); the relief height does not
  let raf = 0;
  map.on("zoom", () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      map.setMaxPitch(maxPitchFor(map.getZoom()));
    });
  });
  map.once("load", () => {
    // ready-made relief shading from the local file instead of computing it (DECISIONS Nr. 115)
    void useBakedShade(map);
    startPrefetch(map);
    // 3D: allow more zoom levels side by side, so distant mountains keep their detail
    map.setSourceTileLodParams(...TERRAIN_LOD, "terrain");
    // the tiles around the camera decoded in memory before they are needed (DECISIONS Nr. 105)
    startSphere(map);
  });
  // hut, stop and pass symbols: drawn here, available before the first tiles are laid out
  try {
    addTacticalImages(map);
  } catch {
    /* style not ready yet: applyMapLook adds them on load */
  }
  map.addControl(new CompassControl(), "top-right");
  map.addControl(new HomeControl(), "top-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  // "Planungshilfe ohne Gewähr …" above the attribution, link to the details in "Über diese App" (Nr. 112)
  let note: HTMLElement | null = null;
  map.addControl(
    {
      onAdd: () => (note = footerNote()),
      onRemove: () => note?.remove(),
    },
    "bottom-right",
  );
  return map;
}

let lookReady: Promise<boolean> | null = null;

/**
 * The one tactical map (DECISIONS Nr. 78): paper, relief shading, the fills and lines of swisstopo's
 * light base map (landcover, rock, scree, contours) and the own vector content (hiking network,
 * huts, stops, passes, water, rail, names). No raster map, no aerial image by default.
 */
export async function applyMapLook(map: MlMap): Promise<void> {
  addTacticalImages(map);
  lookReady ??= addPlanLayers(map, "luftbild");
  const ok = await lookReady;
  if (!ok) {
    lookReady = null;
    document.dispatchEvent(
      new CustomEvent("wr:hint", {
        detail:
          "Grundkarte (Wald, Fels, Höhenlinien) nicht erreichbar – Wege und Namen bleiben sichtbar.",
      }),
    );
  }
  styleOverlays(map);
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
