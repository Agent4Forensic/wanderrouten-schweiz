import * as maplibregl from "maplibre-gl";
import { EXAGGERATION_3D, isTerrainOn, prefersReducedMotion, setTerrainOn } from "./createMap";
import {
  lookAroundBearings,
  LOOK_EYE_M,
  LOOK_PITCH,
  LOOK_RING_M,
  LOOK_TURN_MS,
  ringPoints,
} from "../logic/lookaround";

type MlMap = maplibregl.Map;

/**
 * „Hinspringen und umschauen“: the 3D camera flies to a summit, stands there at eye height above
 * the terrain and turns slowly once around (one turn in LOOK_TURN_MS). Visible peaks carry their
 * names (the base map's peak labels `ov-peak-label`, shown for the time of the look-around).
 * Any key, click, wheel or touch on the map stops it; with reduced motion there is no flight and
 * the view turns in 45° steps without animation.
 */
export interface LookTarget {
  lon: number;
  lat: number;
  /** summit height (m), fallback if the terrain is not loaded yet */
  ele?: number | null;
  name?: string | null;
}

const LABEL_LAYERS = ["ov-peak", "ov-peak-label"];
/** summit classes as in map/overlays.ts (not "saddle" = pass), with a name */
const ALL_PEAKS: maplibregl.FilterSpecification = [
  "all",
  ["has", "name"],
  [
    "match",
    ["get", "class"],
    ["main_peak", "alpine_peak", "peak", "main_hill", "hill", "volcano"],
    true,
    false,
  ],
];
let running: { stop: (why?: string) => void } | null = null;

export function isLookingAround(): boolean {
  return running != null;
}

let endedAt = -Infinity;

/** The click that just stopped the look-around must not also act on the map (deselect, popups). */
export function lookEndedRecently(): boolean {
  return performance.now() - endedAt < 700;
}

export function stopLookAround(): void {
  running?.stop();
}

function waitIdle(map: MlMap, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = window.setTimeout(done, ms);
    function done() {
      window.clearTimeout(t);
      map.off("idle", done);
      resolve();
    }
    map.once("idle", done);
  });
}

/**
 * Drawn ground height at the summit (incl. relief boost): the highest of the point and a ring of
 * 8 points LOOK_RING_M around it (the name point of a summit is not always its top), at least the
 * summit height × boost – so the camera never ends up inside the mountain.
 */
function groundAt(map: MlMap, t: LookTarget): number {
  const pts = ringPoints(t.lon, t.lat, LOOK_RING_M, 8);
  let g = t.ele != null ? t.ele * EXAGGERATION_3D : 0;
  for (const p of [[t.lon, t.lat] as [number, number], ...pts]) {
    const e = map.queryTerrainElevation(p);
    if (e != null && e > g) g = e;
  }
  return g;
}

/** Camera options for standing at the summit looking in direction `bearing`. */
function cameraAt(map: MlMap, t: LookTarget, groundM: number, bearing: number) {
  return map.calculateCameraOptionsFromCameraLngLatAltRotation(
    [t.lon, t.lat],
    groundM + LOOK_EYE_M,
    bearing,
    LOOK_PITCH,
  );
}

export async function lookAround(map: MlMap, t: LookTarget): Promise<void> {
  running?.stop();
  const reduced = prefersReducedMotion();
  let stopped = false;
  let raf = 0;
  let timer = 0;
  const shown: [string, string, maplibregl.FilterSpecification | null | undefined][] = [];
  const status = statusBox(map, t.name ?? "Gipfel");

  const canvas = map.getCanvasContainer();
  const onInput = (e: Event) => {
    if (e instanceof KeyboardEvent) {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      // Esc ends the look-around only (elsewhere it would also close the route)
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    stop();
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    endedAt = performance.now();
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    map.stop();
    if (clamped != null) map.setCenterClampedToGround(clamped);
    for (const [id, v, f] of shown) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, "visibility", v as "visible" | "none");
      map.setFilter(id, f);
      if (id === "ov-peak-label" && textSize !== undefined)
        map.setLayoutProperty(id, "text-size", textSize);
    }
    document.removeEventListener("keydown", onInput, true);
    for (const ev of ["mousedown", "wheel", "touchstart"] as const)
      canvas.removeEventListener(ev, onInput, true);
    status.remove();
    running = null;
  };
  let textSize: maplibregl.DataDrivenPropertyValueSpecification<number> | undefined;
  /** MapLibre keeps the view centre on the ground; off while standing on the summit */
  let clamped: boolean | null = null;
  running = { stop };
  document.addEventListener("keydown", onInput, true);
  for (const ev of ["mousedown", "wheel", "touchstart"] as const)
    canvas.addEventListener(ev, onInput, { capture: true, passive: true });
  status.querySelector("button")?.addEventListener("click", stop);

  // peak names on (they may be switched off under "Ebenen")
  for (const id of LABEL_LAYERS) {
    if (!map.getLayer(id)) continue;
    const v = (map.getLayoutProperty(id, "visibility") as string | undefined) ?? "visible";
    const f = map.getFilter(id) ?? null;
    shown.push([id, v, f]);
    map.setLayoutProperty(id, "visibility", "visible");
    // all named summits, not only the main ones further out (the map shows those from zoom 11.5)
    map.setFilter(id, ALL_PEAKS);
    if (id === "ov-peak-label") {
      // far names shrink with the perspective: a little larger for the time of the look-around
      textSize = map.getLayoutProperty(id, "text-size") as typeof textSize;
      map.setLayoutProperty(id, "text-size", 16);
    }
  }

  if (!isTerrainOn(map)) setTerrainOn(map, true, false);
  // 1. approach: summit in the middle, close enough for detailed terrain under it
  const approach = { center: [t.lon, t.lat] as [number, number], zoom: 13.5, pitch: 60 };
  if (reduced) map.jumpTo(approach);
  else map.flyTo({ ...approach, duration: 2500, essential: false });
  await new Promise<void>((r) => (reduced ? r() : map.once("moveend", () => r())));
  if (stopped) return;
  await waitIdle(map, 4000);
  if (stopped) return;
  // ground height as drawn (incl. relief boost); before the terrain arrives: summit height
  const ground = groundAt(map, t);
  const start = map.getBearing();
  // with the centre held on the ground, MapLibre would flatten the steep view from the summit
  clamped = map.getCenterClampedToGround();
  map.setCenterClampedToGround(false);

  // 2. stand on the summit and turn once around
  if (reduced) {
    const steps = lookAroundBearings(start, 8);
    let i = 0;
    const next = () => {
      if (stopped) return;
      if (i >= steps.length) return stop();
      map.jumpTo(cameraAt(map, t, ground, steps[i++]));
      timer = window.setTimeout(next, 2500);
    };
    next();
    return;
  }
  map.jumpTo(cameraAt(map, t, ground, start));
  const t0 = performance.now();
  const frame = (now: number) => {
    if (stopped) return;
    const f = Math.min(1, (now - t0) / LOOK_TURN_MS);
    map.jumpTo(cameraAt(map, t, ground, start + 360 * f));
    if (f < 1) raf = requestAnimationFrame(frame);
    else stop();
  };
  raf = requestAnimationFrame(frame);
}

function statusBox(map: MlMap, name: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "look-status";
  box.setAttribute("role", "status");
  const p = document.createElement("span");
  p.textContent = `Rundumblick vom ${name} – Taste oder Klick beendet`;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn";
  b.textContent = "Beenden";
  box.append(p, b);
  map.getContainer().append(box);
  return box;
}
