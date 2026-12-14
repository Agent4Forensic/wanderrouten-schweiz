/**
 * Atomic view change (Paket E, docs/fluessig-E.md). Programmatic jumps (flyTo, easeTo, fitBounds, jumpTo
 * with a far target or a big zoom step) are done as a cut: a still image of the old view stays over the
 * map until every source of the new view is loaded (or 1.5 s passed), then it fades out. Gestures are never
 * touched. Any failure falls back to the plain call, so the map behaves as before.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import { fadeMs, releaseDecision, shouldCover, TIMEOUT_MS, type ViewPoint } from "../logic/atomic";

const KEY = "wr.atomic";
const reduced = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function atomicEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function setAtomicEnabled(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* no storage: stays on */
  }
}

const viewOf = (map: MlMap): ViewPoint => {
  const c = map.getCenter();
  return { lng: c.lng, lat: c.lat, zoom: map.getZoom() };
};

/** Everything of the current view is drawn: tile sources and GeoJSON sources. */
export function viewComplete(map: MlMap): boolean {
  try {
    if (!map.areTilesLoaded()) return false;
    const style = map.getStyle();
    for (const id of Object.keys(style?.sources ?? {})) {
      if (!map.getSource(id)) continue;
      if (!map.isSourceLoaded(id)) return false;
    }
    return true;
  } catch {
    return true;
  }
}

type EaseFn = (options: Record<string, unknown>, eventData?: Record<string, unknown>) => MlMap;

/** Wraps the camera methods of `map`. Returns a function that takes the wrapping away. */
export function installAtomic(map: MlMap): () => void {
  const m = map as unknown as Record<string, EaseFn>;
  const originals: Record<string, EaseFn> = {};
  let covering = false; // a cover is up
  let depth = 0; // re-entrancy: fitBounds calls flyTo/easeTo
  let overlay: HTMLCanvasElement | null = null;
  let stop: (() => void) | null = null;

  const removeOverlay = (fade: number) => {
    const o = overlay;
    overlay = null;
    covering = false;
    if (!o) return;
    if (fade <= 0) return o.remove();
    o.style.transition = `opacity ${fade}ms ease-out`;
    requestAnimationFrame(() => (o.style.opacity = "0"));
    setTimeout(() => o.remove(), fade + 50);
  };

  /** Waits for the new view; takes the cover away when ready or at the time limit. */
  const waitAndRelease = () => {
    stop?.();
    const t0 = performance.now();
    let renders = 0;
    let done = false;
    const check = () => {
      if (done) return;
      const r = releaseDecision({
        elapsedMs: performance.now() - t0,
        moving: map.isMoving(),
        tilesLoaded: viewComplete(map),
        renders,
      });
      if (r === "wait") return;
      finish(r);
    };
    const onRender = () => {
      renders++;
      check();
    };
    const timer = setInterval(check, 60);
    const limit = setTimeout(() => finish("timeout"), TIMEOUT_MS + 100);
    const finish = (why: string) => {
      if (done) return;
      done = true;
      stop = null;
      map.off("render", onRender);
      map.off("idle", check);
      clearInterval(timer);
      clearTimeout(limit);
      console.warn(
        `Messung: Ansichtswechsel nach ${Math.round(performance.now() - t0)} ms (${why})`,
      );
      removeOverlay(fadeMs(reduced()));
    };
    stop = () => {
      done = true;
      map.off("render", onRender);
      map.off("idle", check);
      clearInterval(timer);
      clearTimeout(limit);
    };
    map.on("render", onRender);
    map.on("idle", check);
  };

  /** Still image of the old view over the map; calls `go` right after it is up. */
  const cover = (go: () => void) => {
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      go();
    };
    try {
      const canvas = map.getCanvas();
      const snap = () => {
        if (started) return;
        try {
          const o = document.createElement("canvas");
          o.width = canvas.width;
          o.height = canvas.height;
          o.setAttribute("aria-hidden", "true");
          o.style.cssText =
            "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;opacity:1";
          const ctx = o.getContext("2d");
          if (!ctx) return run();
          ctx.drawImage(canvas, 0, 0);
          map.getContainer().appendChild(o);
          overlay = o;
          covering = true;
        } catch {
          overlay = null;
          covering = false;
        }
        run();
      };
      map.once("render", snap);
      map.triggerRepaint();
      // no frame in time: do the jump without a cover
      setTimeout(run, 250);
    } catch {
      run();
    }
  };

  const target = (name: string, a: unknown[]): ViewPoint | null => {
    const o = (a[0] ?? {}) as Record<string, unknown>;
    const cur = viewOf(map);
    if (name === "fitBounds") {
      const cam = map.cameraForBounds(a[0] as maplibregl.LngLatBoundsLike, a[1] as object);
      if (!cam) return null;
      const c = maplibregl.LngLat.convert(cam.center as maplibregl.LngLatLike);
      return { lng: c.lng, lat: c.lat, zoom: cam.zoom ?? cur.zoom };
    }
    const c = o.center ? maplibregl.LngLat.convert(o.center as maplibregl.LngLatLike) : null;
    return { lng: c?.lng ?? cur.lng, lat: c?.lat ?? cur.lat, zoom: (o.zoom as number) ?? cur.zoom };
  };

  const wrap = (name: string) => {
    const orig = (map as unknown as Record<string, EaseFn>)[name];
    originals[name] = orig;
    m[name] = function (this: MlMap, ...a: unknown[]): MlMap {
      const call = (args: unknown[]) =>
        (orig as unknown as (...x: unknown[]) => MlMap).apply(map, args);
      if (depth > 0) return call(a);
      depth++;
      try {
        const eventData = (name === "fitBounds" ? a[2] : a[1]) as
          Record<string, unknown> | undefined;
        const byUser = !!eventData?.originalEvent;
        const to = atomicEnabled() && !byUser ? target(name, a) : null;
        const need =
          !!to && shouldCover(viewOf(map), to, map.getContainer().clientWidth, byUser, true);
        if (!need) {
          // a small move while a cover is up just goes on; the wait is already running
          return call(a);
        }
        if (covering) {
          // a second jump during a cover: keep the first image, restart the wait
          const r = call(instant(name, a));
          waitAndRelease();
          return r;
        }
        cover(() => {
          try {
            call(instant(name, a));
          } catch {
            call(a);
          }
          waitAndRelease();
        });
        return map;
      } catch {
        return call(a);
      } finally {
        depth--;
      }
    } as unknown as EaseFn;
  };

  /** The same call without the flight: a cut, then the fade does the transition. */
  const instant = (name: string, a: unknown[]): unknown[] => {
    const i = name === "fitBounds" ? 1 : 0;
    const out = [...a];
    out[i] = { ...((a[i] as object) ?? {}), duration: 0, animate: false };
    return out;
  };

  for (const n of ["flyTo", "easeTo", "jumpTo", "fitBounds"]) wrap(n);

  return () => {
    stop?.();
    removeOverlay(0);
    for (const n of Object.keys(originals)) m[n] = originals[n];
  };
}
