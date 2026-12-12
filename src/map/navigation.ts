import type * as maplibregl from "maplibre-gl";
import { prefersReducedMotion } from "./createMap";

type MlMap = maplibregl.Map;
export type DragMode = "pan" | "rotate";

/** degrees of bearing / pitch per pixel dragged */
export const ROTATE_PER_PX = 0.4;
export const PITCH_PER_PX = 0.35;
/** pixels before a press counts as a drag (keeps clicks on routes working) */
const DRAG_SLOP = 4;

/**
 * New camera for a rotate-drag: left/right turns the view, up/down tilts it.
 * Dragging up tilts towards the horizon (more 3D), like grabbing the landscape.
 */
export function rotateDragView(
  start: { bearing: number; pitch: number },
  dx: number,
  dy: number,
  maxPitch: number,
): { bearing: number; pitch: number } {
  const pitch = Math.min(maxPitch, Math.max(0, start.pitch - dy * PITCH_PER_PX));
  return { bearing: start.bearing - dx * ROTATE_PER_PX, pitch };
}

/**
 * Left-drag behaviour of the map:
 * - mode "pan": drag moves the map (MapLibre default); Shift + drag rotates and tilts
 * - mode "rotate": drag rotates and tilts; Shift + drag moves the map
 * Right mouse button and Ctrl + drag keep rotating as before; two fingers still zoom/rotate.
 */
export function mountDragModes(map: MlMap, root: HTMLElement): void {
  let mode: DragMode = "pan";
  const container = map.getCanvasContainer();
  // Shift + drag is ours now (MapLibre would draw a zoom box)
  map.boxZoom.disable();

  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-drag]")];
  const setMode = (m: DragMode) => {
    mode = m;
    buttons.forEach((b) => b.setAttribute("aria-checked", String(b.dataset.drag === m)));
    container.classList.toggle("is-rotate-mode", m === "rotate");
  };
  buttons.forEach((btn, i) => {
    btn.addEventListener("click", () => setMode(btn.dataset.drag as DragMode));
    btn.addEventListener("keydown", (e) => {
      const d =
        e.key === "ArrowRight" || e.key === "ArrowDown"
          ? 1
          : e.key === "ArrowLeft" || e.key === "ArrowUp"
            ? -1
            : 0;
      if (!d) return;
      e.preventDefault();
      const next = buttons[(i + d + buttons.length) % buttons.length];
      next.focus();
      next.click();
    });
  });
  setMode("pan");

  let drag: {
    id: number;
    x: number;
    y: number;
    start: { bearing: number; pitch: number };
    moving: boolean;
  } | null = null;

  container.addEventListener("pointerdown", (e) => {
    if (e.target !== map.getCanvas() || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rotate = (mode === "rotate") !== e.shiftKey;
    if (!rotate) return;
    // keep MapLibre from panning during this gesture (pointerdown fires before its mousedown)
    map.dragPan.disable();
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      start: { bearing: map.getBearing(), pitch: map.getPitch() },
      moving: false,
    };
  });
  container.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moving) {
      if (Math.hypot(dx, dy) < DRAG_SLOP) return;
      drag.moving = true;
      container.setPointerCapture(e.pointerId);
      container.classList.add("is-rotating");
    }
    map.jumpTo(rotateDragView(drag.start, dx, dy, map.getMaxPitch()));
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (container.hasPointerCapture(e.pointerId)) container.releasePointerCapture(e.pointerId);
    container.classList.remove("is-rotating");
    drag = null;
    map.dragPan.enable();
  };
  container.addEventListener("pointerup", end);
  container.addEventListener("pointercancel", end);
}

const ICON = {
  left: '<path d="M8 7H4V3"/><path d="M4.6 7A8 8 0 1 1 4 13"/>',
  right: '<path d="M16 7h4V3"/><path d="M19.4 7A8 8 0 1 0 20 13"/>',
  up: '<path d="M4 19h16l-4-12H8z"/>',
  down: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
};

/**
 * Turn and tilt buttons under the compass. A click makes one step; holding the button keeps
 * turning or tilting until released.
 */
export class ViewPadControl implements maplibregl.IControl {
  private el: HTMLElement | null = null;
  onAdd(map: MlMap): HTMLElement {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group view-pad";
    const btn = (key: keyof typeof ICON, label: string) =>
      `<button type="button" data-view="${key}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[key]}</svg></button>`;
    el.innerHTML =
      btn("left", "Ansicht nach links drehen") +
      btn("right", "Ansicht nach rechts drehen") +
      btn("up", "Steiler ansehen (mehr 3D)") +
      btn("down", "Flacher ansehen (mehr Draufsicht)");

    const STEP_MS = 220;
    const step = (key: string) => {
      const d = prefersReducedMotion() ? 0 : STEP_MS;
      const opts = { duration: d, easing: (t: number) => t };
      if (key === "left") map.easeTo({ ...opts, bearing: map.getBearing() + 15 });
      else if (key === "right") map.easeTo({ ...opts, bearing: map.getBearing() - 15 });
      else {
        const p = map.getPitch() + (key === "up" ? 10 : -10);
        map.easeTo({ ...opts, pitch: Math.min(map.getMaxPitch(), Math.max(0, p)) });
      }
    };
    let timer = 0;
    const stop = () => {
      window.clearInterval(timer);
      timer = 0;
    };
    el.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) => {
      const key = b.dataset.view!;
      b.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        stop();
        step(key);
        timer = window.setInterval(() => step(key), STEP_MS);
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel"] as const)
        b.addEventListener(ev, stop);
      // keyboard (Enter/Space) sends a click without a pointer press
      b.addEventListener("click", (e) => {
        if (e.detail === 0) step(key);
      });
    });
    this.el = el;
    return el;
  }
  onRemove(): void {
    this.el?.remove();
  }
}
