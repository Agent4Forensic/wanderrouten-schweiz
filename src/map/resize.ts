/**
 * Calm window resizing: MapLibre resets its canvas on every size change (which clears the picture) and the
 * 3D terrain takes longer than one frame to draw again, so dragging the window edge flickered (seen in the
 * desktop app, WebKitGTK on X11). While the size changes, the last picture is only stretched by CSS; the map
 * is resized and drawn again once the size has been still for `settleMs`.
 */
import type { Map as MlMap } from "maplibre-gl";

export const RESIZE_SETTLE_MS = 150;

export interface CalmResize {
  /** stop watching (tests) */
  dispose(): void;
}

/** The map must be created with `trackResize: false`. */
export function calmResize(
  map: Pick<MlMap, "resize" | "redraw" | "getCanvas">,
  container: HTMLElement,
  settleMs = RESIZE_SETTLE_MS,
): CalmResize {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastW = container.clientWidth;
  let lastH = container.clientHeight;

  const settle = (): void => {
    timer = undefined;
    // MapLibre sets the canvas size in px again
    map.resize();
    map.redraw();
  };

  const onChange = (): void => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    // keep showing the last picture, stretched to the new size, instead of a cleared canvas
    const canvas = map.getCanvas();
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(settle, settleMs);
  };

  const ro = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(onChange);
  ro?.observe(container);
  // older engines without ResizeObserver, and code that dispatches a window "resize" by hand
  window.addEventListener("resize", onChange);

  return {
    dispose(): void {
      ro?.disconnect();
      window.removeEventListener("resize", onChange);
      if (timer !== undefined) clearTimeout(timer);
    },
  };
}
