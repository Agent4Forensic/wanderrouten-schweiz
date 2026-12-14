/**
 * Atomic view change (Paket E, docs/fluessig-E.md): pure decisions. A programmatic jump of the view
 * (search, route choice, home, fitBounds, flyTo, big zoom steps) is covered by a still image of the old
 * view until all sources of the new view are loaded (or a time limit passes), then faded out.
 * Panning and zooming by hand are never covered.
 */

export interface ViewPoint {
  lng: number;
  lat: number;
  zoom: number;
}

export const JUMP_FAR_SCREENS = 1.2; // centre moves more than this many screen widths
export const JUMP_ZOOM_STEP = 2.5; // or the zoom changes by more than this
export const MIN_HOLD_MS = 120; // never release before the new view had time to ask for its tiles
export const TIMEOUT_MS = 1500; // never hang: show whatever is there
export const MIN_RENDERS = 2; // frames drawn after the move, so the new tile set has been chosen
export const FADE_MS = 250;

/** Web-mercator pixel position (512 px tiles, MapLibre) at the given zoom. */
export function worldPx(lng: number, lat: number, zoom: number): [number, number] {
  const s = 512 * 2 ** zoom;
  const la = Math.max(-85.0511, Math.min(85.0511, lat)) * (Math.PI / 180);
  const x = ((lng + 180) / 360) * s;
  const y = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * s;
  return [x, y];
}

/** Distance of the view centres in screen widths, measured at the lower of the two zoom levels. */
export function screensApart(from: ViewPoint, to: ViewPoint, widthPx: number): number {
  const z = Math.min(from.zoom, to.zoom);
  const [x1, y1] = worldPx(from.lng, from.lat, z);
  const [x2, y2] = worldPx(to.lng, to.lat, z);
  // measured at the lower zoom, a screen spans widthPx world pixels (the wider of the two views)
  return Math.hypot(x2 - x1, y2 - y1) / Math.max(widthPx, 1);
}

/** True for a jump worth covering. Gestures (`byUser`) and tiny moves are never covered. */
export function shouldCover(
  from: ViewPoint,
  to: ViewPoint,
  widthPx: number,
  byUser: boolean,
  enabled = true,
): boolean {
  if (!enabled || byUser) return false;
  if (![from.lng, from.lat, from.zoom, to.lng, to.lat, to.zoom, widthPx].every(Number.isFinite))
    return false;
  if (Math.abs(to.zoom - from.zoom) > JUMP_ZOOM_STEP) return true;
  return screensApart(from, to, widthPx) > JUMP_FAR_SCREENS;
}

export interface ReleaseState {
  elapsedMs: number; // since the jump
  moving: boolean;
  tilesLoaded: boolean; // map.areTilesLoaded() and all GeoJSON sources loaded
  renders: number; // frames drawn since the jump
}

export type Release = "wait" | "loaded" | "timeout";

/** When to take the cover away. */
export function releaseDecision(
  s: ReleaseState,
  minHold = MIN_HOLD_MS,
  timeout = TIMEOUT_MS,
): Release {
  if (s.elapsedMs >= timeout) return "timeout";
  if (s.moving || s.elapsedMs < minHold || s.renders < MIN_RENDERS) return "wait";
  return s.tilesLoaded ? "loaded" : "wait";
}

/** Fade length; none for reduced motion. */
export const fadeMs = (reducedMotion: boolean): number => (reducedMotion ? 0 : FADE_MS);
