import * as maplibregl from "maplibre-gl";
import { isTerrainOn, prefersReducedMotion, setTerrainOn } from "./createMap";
import {
  centerDrop,
  dragLook,
  LOOK_EYE_M,
  LOOK_FOV,
  LOOK_MAX_ZOOM,
  LOOK_PITCH,
  LOOK_PITCH_MAX,
  LOOK_PITCH_MIN,
  LOOK_RING_M,
  ringPoints,
  wheelFov,
  type LookView,
} from "../logic/lookaround";
import { CROSS_PX, summitTitle } from "../logic/summit";

type MlMap = maplibregl.Map;

/**
 * „Hinstellen und umschauen“ (Wunsch Jan, 2026-12-13, DECISIONS Nr. 102): the camera flies to a
 * summit and stands there at eye height ({@link LOOK_EYE_M} above the highest drawn ground at the
 * summit). Free look: drag = turn and tilt (the landscape follows the pointer), wheel = field of
 * view, arrow keys turn/tilt, +/− field of view. Names of all summits around are shown (the base
 * map's peak labels `ov-peak-label`, for the time of the look-around), crosses on the summits
 * around too (map/peakcross.ts). Esc or „Zurück“ returns exactly to the view before.
 * Without 3D relief the relief is switched on for the look-around and off again afterwards.
 * Map input (pan, zoom, clicks on other things) is held back while standing.
 */
export interface LookTarget {
  lon: number;
  lat: number;
  /** summit height (m), fallback if the terrain is not loaded yet */
  ele?: number | null;
  name?: string | null;
}

const LABEL_LAYERS = ["ov-peak", "ov-peak-label"];
/** size of the summit names while standing, px */
const LABEL_PX = 15;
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
let running: { stop: () => void; target: LookTarget | null } | null = null;

export function isLookingAround(): boolean {
  return running != null;
}

/** The summit being stood on (its own cross is not drawn). */
export function lookingAt(): LookTarget | null {
  return running?.target ?? null;
}

let endedAt = -Infinity;

/** The click that just ended the look-around must not also act on the map (deselect, popups). */
export function lookEndedRecently(): boolean {
  return performance.now() - endedAt < 700;
}

export function stopLookAround(): void {
  running?.stop();
}

/**
 * Another view at eye height (walking simulator, map/simulator.ts) counts as standing: crosses and
 * names around, clicks on the map held back, the click that ends it ignored. `stop` ends it from
 * outside (a new look-around). Returns the function to call when it has ended.
 */
export function enterEyeLevel(stop: () => void): () => void {
  running?.stop();
  const me = { stop, target: null };
  running = me;
  return () => {
    if (running !== me) return;
    running = null;
    endedAt = performance.now();
  };
}

export function waitIdle(map: MlMap, ms: number): Promise<void> {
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
 * Drawn ground height at the summit: the highest of the point and a ring of 8 points
 * LOOK_RING_M around it (the name point of a summit is not always its top), at least the
 * summit height – so the eye never ends up inside the mountain.
 */
function groundAt(map: MlMap, t: LookTarget): number {
  const pts = ringPoints(t.lon, t.lat, LOOK_RING_M, 8);
  let g = t.ele ?? 0;
  for (const p of [[t.lon, t.lat] as [number, number], ...pts]) {
    const e = map.queryTerrainElevation(p);
    if (e != null && e > g) g = e;
  }
  return g;
}

/**
 * Stand at (lon, lat, alt) looking along `v`: centre plane dropped so the zoom stays allowed. Also
 * used by the walking simulator (map/simulator.ts).
 */
export function standAt(map: MlMap, lon: number, lat: number, alt: number, v: LookView): void {
  if (Math.abs(map.getVerticalFieldOfView() - v.fov) > 0.01) map.setVerticalFieldOfView(v.fov);
  let drop = centerDrop(v.pitch);
  let o: maplibregl.CameraOptions & { elevation?: number } = {};
  for (let i = 0; i < 4; i++) {
    map.jumpTo({ elevation: alt - drop } as maplibregl.JumpToOptions);
    o = map.calculateCameraOptionsFromCameraLngLatAltRotation([lon, lat], alt, v.bearing, v.pitch);
    if ((o.zoom ?? 0) <= LOOK_MAX_ZOOM) break;
    drop *= 2 ** ((o.zoom ?? 0) - LOOK_MAX_ZOOM) * 1.1;
  }
  map.jumpTo(o);
}

export interface SavedView {
  center: maplibregl.LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
  roll: number;
  elevation: number;
  fov: number;
  clamped: boolean;
  terrain: boolean;
}

export function saveView(map: MlMap): SavedView {
  return {
    center: map.getCenter(),
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    roll: map.getRoll(),
    elevation: map.getCenterElevation(),
    fov: map.getVerticalFieldOfView(),
    clamped: map.getCenterClampedToGround(),
    terrain: isTerrainOn(map),
  };
}

export function restoreView(map: MlMap, s: SavedView): void {
  map.stop();
  if (!s.terrain && isTerrainOn(map)) {
    setTerrainOn(map, false, false);
    map.stop();
  }
  map.setVerticalFieldOfView(s.fov);
  map.setCenterClampedToGround(s.clamped);
  map.jumpTo({
    center: s.center,
    zoom: s.zoom,
    bearing: s.bearing,
    pitch: s.pitch,
    roll: s.roll,
    ...(s.clamped ? {} : { elevation: s.elevation }),
  } as maplibregl.JumpToOptions);
}

/** fly from the current camera down to the eye: share of the way at time f (0..1), eased */
const ease = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);

/**
 * Names of all summits around, a little larger, above the crosses – for standing at eye height
 * (look-around, walking simulator). Returns the function that puts the layers back as they were.
 */
export function showPeakNames(map: MlMap): () => void {
  const shown: [string, string, maplibregl.FilterSpecification | null | undefined][] = [];
  let textSize: maplibregl.DataDrivenPropertyValueSpecification<number> | undefined;
  let textOffset: maplibregl.DataDrivenPropertyValueSpecification<[number, number]> | undefined;
  // peak names on (they may be switched off under "Ebenen"), all named summits
  for (const id of LABEL_LAYERS) {
    if (!map.getLayer(id)) continue;
    const v = (map.getLayoutProperty(id, "visibility") as string | undefined) ?? "visible";
    shown.push([id, v, map.getFilter(id) ?? null]);
    map.setLayoutProperty(id, "visibility", "visible");
    map.setFilter(id, ALL_PEAKS);
    if (id === "ov-peak-label") {
      // far names shrink with the perspective: a little larger for the time of the look-around
      textSize = map.getLayoutProperty(id, "text-size") as typeof textSize;
      textOffset = map.getLayoutProperty(id, "text-offset") as typeof textOffset;
      map.setLayoutProperty(id, "text-size", LABEL_PX);
      // names above the crosses (map/peakcross.ts)
      map.setLayoutProperty(id, "text-offset", [0, -(CROSS_PX + 6) / LABEL_PX]);
    }
  }
  return () => {
    for (const [id, v, f] of shown) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, "visibility", v as "visible" | "none");
      map.setFilter(id, f);
      if (id === "ov-peak-label") {
        if (textSize !== undefined) map.setLayoutProperty(id, "text-size", textSize);
        if (textOffset !== undefined) map.setLayoutProperty(id, "text-offset", textOffset);
      }
    }
  };
}

export async function lookAround(map: MlMap, t: LookTarget): Promise<void> {
  running?.stop();
  const reduced = prefersReducedMotion();
  const saved = saveView(map);
  let stopped = false;
  let raf = 0;
  let ready = false;
  const container = map.getContainer();
  const canvas = map.getCanvas();
  const status = statusBox(container, t, !saved.terrain);
  container.classList.add("look-active");

  let view: LookView = { bearing: map.getBearing(), pitch: LOOK_PITCH, fov: LOOK_FOV };
  let eye = 0;
  const apply = () => {
    if (ready && !stopped) standAt(map, t.lon, t.lat, eye, view);
  };

  /* ---------- input while standing ---------- */
  const mine = (e: Event) => status.contains(e.target as Node);
  const lic = (e: Event) =>
    (e.target as Element | null)?.closest?.(".maplibregl-ctrl-attrib") != null;
  let drag: { id: number; x: number; y: number } | null = null;
  const block = (e: Event) => {
    if (mine(e) || lic(e)) return;
    e.stopPropagation();
    if (e.cancelable && e.type !== "touchstart") e.preventDefault();
  };
  const onDown = (e: PointerEvent) => {
    if (mine(e) || lic(e)) return;
    block(e);
    if (e.button !== 0 && e.pointerType === "mouse") return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    container.setPointerCapture?.(e.pointerId);
    container.classList.add("look-drag");
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    view = dragLook(view, e.clientX - drag.x, e.clientY - drag.y, canvas.clientHeight);
    drag.x = e.clientX;
    drag.y = e.clientY;
    apply();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    container.releasePointerCapture?.(e.pointerId);
    container.classList.remove("look-drag");
  };
  const onWheel = (e: WheelEvent) => {
    if (mine(e) || lic(e)) return;
    block(e);
    view = { ...view, fov: wheelFov(view.fov, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY) };
    apply();
  };
  const onKey = (e: KeyboardEvent) => {
    // a dialog on top (Gipfelbuch entry) keeps its keys, Esc closes it only
    if ((e.target as Element | null)?.closest?.("dialog[open]")) return;
    if (e.key === "Escape") {
      // Esc ends the look-around only (elsewhere it would also close the route)
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [contenteditable]")) return;
    const step = e.shiftKey ? 15 : 5;
    let v: LookView | null = null;
    if (e.key === "ArrowLeft") v = { ...view, bearing: view.bearing - step };
    else if (e.key === "ArrowRight") v = { ...view, bearing: view.bearing + step };
    else if (e.key === "ArrowUp")
      v = { ...view, pitch: Math.min(LOOK_PITCH_MAX, view.pitch + step) };
    else if (e.key === "ArrowDown")
      v = { ...view, pitch: Math.max(LOOK_PITCH_MIN, view.pitch - step) };
    else if (e.key === "+" || e.key === "=") v = { ...view, fov: wheelFov(view.fov, -100) };
    else if (e.key === "-") v = { ...view, fov: wheelFov(view.fov, 100) };
    if (!v) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    view = v;
    apply();
  };
  const onTerrain = (e: Event) => {
    // relief switched off from outside: back
    if ((e as CustomEvent<boolean>).detail === false) stop();
  };
  const BLOCKED = ["mousedown", "click", "dblclick", "contextmenu", "touchstart", "touchmove"];
  for (const ev of BLOCKED) container.addEventListener(ev, block, { capture: true });
  container.addEventListener("pointerdown", onDown, { capture: true });
  container.addEventListener("pointermove", onMove, { capture: true });
  container.addEventListener("pointerup", onUp, { capture: true });
  container.addEventListener("pointercancel", onUp, { capture: true });
  container.addEventListener("wheel", onWheel, { capture: true, passive: false });
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("wr:terrain", onTerrain);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    endedAt = performance.now();
    cancelAnimationFrame(raf);
    for (const ev of BLOCKED) container.removeEventListener(ev, block, { capture: true });
    container.removeEventListener("pointerdown", onDown, { capture: true });
    container.removeEventListener("pointermove", onMove, { capture: true });
    container.removeEventListener("pointerup", onUp, { capture: true });
    container.removeEventListener("pointercancel", onUp, { capture: true });
    container.removeEventListener("wheel", onWheel, { capture: true });
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("wr:terrain", onTerrain);
    container.classList.remove("look-active", "look-drag");
    hideNames();
    status.remove();
    running = null;
    restoreView(map, saved);
  };
  running = { stop, target: t };
  status.querySelector("button")?.addEventListener("click", stop);
  status.querySelector("button")?.focus({ preventScroll: true });

  const hideNames = showPeakNames(map);

  if (!saved.terrain) setTerrainOn(map, true, false);
  // 1. approach: summit in the middle, close enough for detailed terrain under it
  const approach = {
    center: [t.lon, t.lat] as [number, number],
    zoom: 14,
    pitch: 60,
    bearing: saved.bearing,
  };
  if (reduced) map.jumpTo(approach);
  else map.flyTo({ ...approach, duration: 2200, essential: false });
  if (!reduced) await new Promise<void>((r) => map.once("moveend", () => r()));
  if (stopped) return;
  await waitIdle(map, 4000);
  if (stopped) return;
  eye = groundAt(map, t) + LOOK_EYE_M;
  view = { bearing: map.getBearing(), pitch: LOOK_PITCH, fov: LOOK_FOV };
  // with the centre held on the ground, MapLibre would flatten the view from the summit
  map.setCenterClampedToGround(false);

  // 2. down to eye height (≈ 1.5 s), then free look
  const from = cameraNow(map);
  const fovFrom = map.getVerticalFieldOfView();
  if (reduced || !from) {
    ready = true;
    apply();
    return;
  }
  const t0 = performance.now();
  const D = 1500;
  const frame = (now: number) => {
    if (stopped) return;
    const f = Math.min(1, (now - t0) / D);
    const e = ease(f);
    const v: LookView = {
      bearing: view.bearing,
      pitch: from.pitch + (LOOK_PITCH - from.pitch) * e,
      fov: fovFrom + (LOOK_FOV - fovFrom) * e,
    };
    standAt(
      map,
      from.lon + (t.lon - from.lon) * e,
      from.lat + (t.lat - from.lat) * e,
      from.alt + (eye - from.alt) * e,
      v,
    );
    if (f < 1) raf = requestAnimationFrame(frame);
    else {
      ready = true;
      apply();
    }
  };
  raf = requestAnimationFrame(frame);
}

/** Current camera position (lon, lat, altitude m) and pitch, from MapLibre's camera maths. */
export function cameraNow(
  map: MlMap,
): { lon: number; lat: number; alt: number; pitch: number } | null {
  const c = map.getCenter();
  const pitch = map.getPitch();
  const bearing = map.getBearing();
  const h = map.getCanvas().clientHeight || 600;
  const fov = (map.getVerticalFieldOfView() * Math.PI) / 180;
  const focal = (0.5 * h) / Math.tan(fov / 2);
  const mpm = 40_075_016.686 * Math.cos((c.lat * Math.PI) / 180);
  const dist = focal / ((512 * 2 ** map.getZoom()) / mpm);
  const p = (pitch * Math.PI) / 180;
  const b = (bearing * Math.PI) / 180;
  const back = dist * Math.sin(p);
  const dLat = (-Math.cos(b) * back) / 111_195;
  const dLon = (-Math.sin(b) * back) / (111_195 * Math.cos((c.lat * Math.PI) / 180));
  const alt = map.getCenterElevation() + dist * Math.cos(p);
  if (!Number.isFinite(alt)) return null;
  return { lon: c.lng + dLon, lat: c.lat + dLat, alt, pitch };
}

function statusBox(container: HTMLElement, t: LookTarget, reliefOn: boolean): HTMLElement {
  const box = document.createElement("div");
  box.className = "look-status";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Rundblick vom Gipfel");
  const text = document.createElement("div");
  text.className = "look-text";
  const title = document.createElement("strong");
  title.textContent = summitTitle({ name: t.name ?? null, ele: t.ele ?? null });
  const src = document.createElement("span");
  src.className = "look-src";
  src.textContent = "Name und Höhe: swisstopo · Relief: Mapzen Terrain Tiles";
  const help = document.createElement("span");
  help.className = "look-help";
  help.textContent =
    "Ziehen: umsehen · Mausrad: Bildwinkel · Pfeiltasten · Esc: zurück" +
    (reliefOn ? " · 3D-Relief für den Rundblick eingeschaltet" : "");
  text.append(title, src, help);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-primary";
  b.textContent = "Zurück";
  // Gipfelbuch (DECISIONS Nr. 104); "Zurück" stays the first button (focus, click wiring)
  const gb = document.createElement("button");
  gb.type = "button";
  gb.className = "btn";
  gb.textContent = "Im Gipfelbuch eintragen";
  gb.hidden = !t.name;
  gb.addEventListener("click", () => {
    const s = { name: t.name ?? "", ele: t.ele ?? null, lon: t.lon, lat: t.lat };
    void import("../gipfelbuch/quickadd").then((m) => m.openQuickAdd(s, gb));
  });
  box.append(text, b, gb);
  container.append(box);
  return box;
}
