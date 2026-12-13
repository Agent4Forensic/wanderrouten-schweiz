import type * as maplibregl from "maplibre-gl";
import { cameraOf, mercOf, mPerMerc } from "../logic/summit";

type MlMap = maplibregl.Map;

/**
 * The relief is solid (DECISIONS Nr. 105, Jan 2026-12-13: „Berge sind massiv, dahinter sehe ich
 * nichts“): in 3D nothing behind a mountain is drawn or reacts to the mouse.
 *
 * - MapLibre already hides symbols and circles behind the relief when drawing them (depth test in
 *   the shader), drapes lines and fills onto the relief, and the own 3D layers test depth.
 *   But its feature query (`queryRenderedFeatures`, used by every click and hover on the map) still
 *   finds a hidden symbol at its place on the screen: {@link solidReliefQueries} drops such points.
 * - HTML marks (markers) behind the relief: hidden and not clickable via CSS (styles/map.css,
 *   class `maplibregl-marker-covered` set by MapLibre); start and finish of the selected route stay
 *   faint.
 * - {@link hiddenByRelief} for the own layers (summit crosses, lift bubble lead).
 */

/** share of its distance a point may lie behind the first relief on its view ray and count as seen */
const MARGIN = 0.03;
/** below this tilt nothing stands behind a mountain from the camera's view */
const MIN_PITCH = 12;

/** camera position as drawn (mercator x/y, metres) – null without relief or when looking down */
function cameraNow(map: MlMap): { x: number; y: number } | null {
  if (!map.getTerrain() || map.getPitch() < MIN_PITCH) return null;
  const c = map.getCenter();
  const h = map.getCanvas().clientHeight || 1;
  const fov = (map.getVerticalFieldOfView() * Math.PI) / 180;
  const focal = (0.5 * h) / Math.tan(fov / 2);
  const ppm = (512 * 2 ** map.getZoom()) / mPerMerc(c.lat);
  const cam = cameraOf(
    c.lng,
    c.lat,
    map.getCenterElevation(),
    focal / ppm,
    map.getPitch(),
    map.getBearing(),
  );
  return { x: cam.x, y: cam.y };
}

/**
 * Pure part: a point at horizontal distance `dPoint` from the camera is hidden when the view ray
 * through it meets the relief first, at horizontal distance `dRelief` (both along the same ray).
 */
export function behind(dPoint: number, dRelief: number, margin = MARGIN): boolean {
  return dRelief < dPoint * (1 - margin);
}

/**
 * Is the point hidden behind the relief, seen from the camera? `at`: where it is drawn on the screen
 * (CSS px) when it stands above the ground (a summit cross); default its place on the ground.
 */
export function hiddenByRelief(
  map: MlMap,
  lngLat: [number, number] | { lng: number; lat: number },
  at?: { x: number; y: number },
  cam = cameraNow(map),
): boolean {
  if (!cam) return false;
  const [lon, lat] = Array.isArray(lngLat) ? lngLat : [lngLat.lng, lngLat.lat];
  const p = at ?? map.project([lon, lat]);
  const el = map.getCanvas();
  if (p.x < 0 || p.y < 0 || p.x > el.clientWidth || p.y > el.clientHeight) return false;
  // the first relief along the view ray through that screen point (MapLibre raycasts its terrain)
  const hit = map.unproject([p.x, p.y]);
  const [tx, ty] = mercOf(lon, lat);
  const [hx, hy] = mercOf(hit.lng, hit.lat);
  return behind(Math.hypot(tx - cam.x, ty - cam.y), Math.hypot(hx - cam.x, hy - cam.y));
}

type Query = MlMap["queryRenderedFeatures"];
/** more hits than this in one query: no check (whole-area queries, not a click) */
const MAX_CHECK = 300;

/**
 * Feature queries at a point or box (clicks, hover) no longer find symbols and circles hidden
 * behind the relief. Queries of the whole view stay unchanged.
 */
export function solidReliefQueries(map: MlMap): void {
  const m = map as MlMap & { __solidRelief?: boolean };
  if (m.__solidRelief) return;
  m.__solidRelief = true;
  const query = map.queryRenderedFeatures.bind(map) as (...a: unknown[]) => ReturnType<Query>;
  (map as { queryRenderedFeatures: unknown }).queryRenderedFeatures = (...args: unknown[]) => {
    const res = query(...args);
    const g = args[0] as { x?: unknown } | unknown[] | undefined;
    const atPoint = Array.isArray(g) || (!!g && typeof (g as { x?: unknown }).x === "number");
    if (!atPoint || !res.length || res.length > MAX_CHECK) return res;
    const cam = cameraNow(map);
    if (!cam) return res;
    return res.filter((f) => {
      const type = (f.layer as { type?: string } | undefined)?.type;
      if (type !== "symbol" && type !== "circle") return true;
      const geom = f.geometry;
      const pt =
        geom.type === "Point"
          ? geom.coordinates
          : geom.type === "MultiPoint"
            ? geom.coordinates[0]
            : null;
      if (!pt) return true;
      return !hiddenByRelief(map, [pt[0], pt[1]], undefined, cam);
    });
  };
}
