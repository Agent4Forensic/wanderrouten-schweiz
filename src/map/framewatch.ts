/**
 * Frame-time watch while the map moves (Jan, 2026-12-13: panning stutters in the desktop app, not in a
 * browser). Measures the time between drawn frames from `movestart` to `moveend`; if a move had long
 * frames, one line goes to the console (in the desktop app: into the app log, see platform/files.ts),
 * at most every 5 s. Also names the graphics renderer once. Costs one requestAnimationFrame per frame
 * while moving, nothing at rest.
 */
import type { Map as MlMap } from "maplibre-gl";

export interface MoveStats {
  frames: number;
  medianMs: number;
  p90Ms: number;
  maxMs: number;
  over50: number;
}

/** Summary of frame intervals (ms); null for fewer than 3 frames. */
export function moveStats(intervals: number[]): MoveStats | null {
  if (intervals.length < 3) return null;
  const s = [...intervals].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return {
    frames: s.length,
    medianMs: Math.round(q(0.5)),
    p90Ms: Math.round(q(0.9)),
    maxMs: Math.round(s[s.length - 1]),
    over50: s.filter((x) => x > 50).length,
  };
}

function rendererName(map: MlMap): string {
  try {
    const gl = map.getCanvas().getContext("webgl2") ?? map.getCanvas().getContext("webgl");
    if (!gl) return "unbekannt";
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch {
    return "unbekannt";
  }
}

export function watchFrames(map: MlMap, extra: () => string = () => ""): void {
  console.warn(`Messung: Grafik ${rendererName(map)}`);
  let moving = false;
  let last = 0;
  let intervals: number[] = [];
  let lastLog = 0;
  // one frame callback at a time: a move that starts again before the last callback ran (a camera set
  // every frame) started a second chain, and pairs of frames 0 ms apart pulled the median down (Nr. 113)
  let raf = 0;
  const tick = (t: number) => {
    raf = 0;
    if (last) intervals.push(t - last);
    last = t;
    if (moving) raf = requestAnimationFrame(tick);
  };
  map.on("movestart", () => {
    if (moving) return;
    moving = true;
    last = 0;
    intervals = [];
    if (!raf) raf = requestAnimationFrame(tick);
  });
  map.on("moveend", () => {
    moving = false;
    const s = moveStats(intervals);
    const now = performance.now();
    if (!s || s.over50 === 0 || now - lastLog < 5000) return;
    lastLog = now;
    console.warn(
      `Messung: Ruckeln beim Bewegen – ${s.frames} Bilder, Median ${s.medianMs} ms, p90 ${s.p90Ms} ms, ` +
        `max ${s.maxMs} ms, ${s.over50} über 50 ms; Zoom ${map.getZoom().toFixed(1)}, ` +
        `Neigung ${Math.round(map.getPitch())}°, 3D ${map.getTerrain() ? "an" : "aus"}, ` +
        `Kacheln ${map.areTilesLoaded() ? "fertig" : "laden noch"}${extra()}`,
    );
  });
}
