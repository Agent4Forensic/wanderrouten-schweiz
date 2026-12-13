import * as maplibregl from "maplibre-gl";
import { isTerrainOn, prefersReducedMotion, setTerrainOn } from "./createMap";
import {
  centerDrop,
  dragLook,
  CROSS_SIDE_DEG,
  EYE_CLEAR_M,
  followEye,
  LOOK_CENTER_M,
  LOOK_EYE_M,
  LOOK_FOV,
  LOOK_MAX_ZOOM,
  LOOK_PITCH,
  LOOK_PITCH_MAX,
  LOOK_PITCH_MIN,
  nearFor,
  nearPlaneZ,
  NEAR_RAYS,
  rayDir,
  sightBlocked,
  STAND_OFF_M,
  standBeside,
  standOnTop,
  TOP_SEARCH_M,
  wheelFov,
  type LookView,
} from "../logic/lookaround";
import { CROSS_PX, summitTitle } from "../logic/summit";
import { circlePoints, discGrid, offsetPoint } from "../logic/ground";
import { eyeCamera } from "../logic/simulator";
import { groundAt, groundRange, groundRevision } from "./ground";
import { sphereAlong } from "./sphere";

type MlMap = maplibregl.Map;

/**
 * „Hinstellen und umschauen“ (Wunsch Jan, 2026-12-13, DECISIONS Nr. 102, Nr. 110): the camera flies
 * to a summit and stands beside its cross ({@link STAND_OFF_M}, on the highest side, the cross a
 * little right of the view) – or on the drawn top nearby when the relief has its top beside the
 * swisstopo point – at eye height ({@link LOOK_EYE_M} above the ground as drawn, map/ground.ts; it
 * follows finer relief tiles, never dipping into the ground). The near plane lies just in front of
 * the nearest ground in view (≥ 0.5 m) instead of MapLibre's ≈ 150 m at eye height; the views all
 * around are loaded into memory while standing (map/sphere.ts). Free look: drag = turn and tilt
 * (the landscape follows the pointer), wheel = field of view, arrow keys turn/tilt, +/− field of
 * view. Names of all summits around are shown (the base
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
 * Highest drawn ground at the eye and {@link EYE_CLEAR_M} around it, m: the camera stands above all
 * of it. `fallback` (real m) while the relief tile is missing.
 */
export function eyeGround(map: MlMap, lon: number, lat: number, fallback: number | null): number {
  const at = groundAt(map, lon, lat, fallback);
  const around = groundRange(map, circlePoints(lon, lat, EYE_CLEAR_M, 8));
  if (!at && !around) return fallback ?? 0;
  return Math.max(at?.h ?? -Infinity, around?.hi ?? -Infinity);
}

/** the 8 places around the cross the eye may stand at (bearing from the cross) */
const STAND_DIRS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Where to stand and the first view's bearing: beside the cross of `t` (see `standBeside`), or on
 * the drawn top nearby when that is clearly higher (see `standOnTop`), looking as before.
 */
function standPlace(map: MlMap, t: LookTarget, bearing: number) {
  const pts = STAND_DIRS.map((d) => offsetPoint(t.lon, t.lat, d, STAND_OFF_M));
  const grounds = pts.map((p) => groundAt(map, p[0], p[1])?.h ?? null);
  const { k, view } = standBeside(STAND_DIRS, grounds, bearing);
  let top: { lon: number; lat: number; h: number } | null = null;
  for (const [lon, lat] of discGrid(t.lon, t.lat, TOP_SEARCH_M, 3)) {
    const g = groundAt(map, lon, lat);
    if (g?.exact && (!top || g.h > top.h)) top = { lon, lat, h: g.h };
  }
  if (top && standOnTop(top.h, k >= 0 ? grounds[k] : null)) {
    // on the drawn top: the cross in view, a little right of the middle, as beside it
    const toCross =
      (Math.atan2((t.lon - top.lon) * Math.cos((t.lat * Math.PI) / 180), t.lat - top.lat) * 180) /
      Math.PI;
    const near = Math.hypot((t.lon - top.lon) * Math.cos((t.lat * Math.PI) / 180), t.lat - top.lat);
    const b = near > 1e-6 ? (((toCross - CROSS_SIDE_DEG) % 360) + 360) % 360 : bearing;
    return { lon: top.lon, lat: top.lat, bearing: b };
  }
  const [lon, lat] = k >= 0 ? pts[k] : [t.lon, t.lat];
  return { lon, lat, bearing: view };
}

/**
 * MapLibre's internals for the depth range (DECISIONS Nr. 110). At eye height the view centre lies
 * ≈ 8 km ahead and MapLibre's near plane (canvas height / 50 px there) ≈ 150 m in front of the eye:
 * the ground at your feet, the cross beside you and every slope nearer than that were cut away.
 * Missing internals: nothing changes.
 */
interface NearFar {
  nearZ: number;
  farZ: number;
}
interface CameraInternals {
  applyStateChange?: (
    f: (v: { zoom: number; nearFarZOverride: NearFar | null }) => unknown,
  ) => void;
  _projectState?: (v: unknown) => NearFar;
}

/**
 * Near plane `nearM` metres in front of the eye (never further than MapLibre's own), or MapLibre's
 * own again (null).
 */
export function eyeNearPlane(map: MlMap, nearM: number | null): void {
  const on = nearM != null;
  const cam = (map as unknown as { _camera?: CameraInternals })._camera;
  if (typeof cam?.applyStateChange !== "function" || typeof cam._projectState !== "function")
    return;
  const project = cam._projectState.bind(cam);
  const lat = map.getCenter().lat;
  try {
    cam.applyStateChange((v) => {
      if (!on) return v.nearFarZOverride ? { ...v, nearFarZOverride: null } : v;
      // MapLibre's own range for this view: its far plane (the horizon) stays
      const own = project({ ...v, nearFarZOverride: null });
      const near = Math.min(own.nearZ, nearPlaneZ(nearM, v.zoom, lat));
      return { ...v, nearFarZOverride: { nearZ: near, farZ: own.farZ } };
    });
  } catch {
    // internals changed: MapLibre's own depth range stays
  }
}

/**
 * The views all around from the eye (8 directions, as looking now) loaded into memory first
 * (map/sphere.ts), so turning shows no loading. `null`: back to the sphere's own plan.
 */
export function preloadAround(map: MlMap, lon: number, lat: number, v: LookView | null): void {
  if (!v) {
    sphereAlong(null);
    return;
  }
  const h = map.getCanvas().clientHeight || 600;
  const cams = [0, 45, -45, 90, -90, 135, -135, 180].map((d) =>
    eyeCamera(lon, lat, v.bearing + d, v.pitch, v.fov, h, LOOK_CENTER_M),
  );
  sphereAlong(cams);
}

/**
 * Stand at (lon, lat, alt) looking along `v`: centre plane dropped so the zoom stays allowed. Also
 * used by the walking simulator (map/simulator.ts).
 */
/** something near the eye that must not be cut by the near plane: a ball (m, real heights drawn) */
export interface NearThing {
  lon: number;
  lat: number;
  /** centre height, m as drawn */
  z: number;
  /** radius, m */
  r: number;
}

/** metres per degree as MapLibre counts them (mercator scale, circumference / 360) */
const M_PER_DEG = 40_075_016.686 / 360;

/**
 * Distance along the view axis to the nearest ground in view (rays through the edges of the view,
 * marched over the drawn ground) and to `things`, m; Infinity when nothing is within 300 m.
 */
function nearestInView(
  map: MlMap,
  lon: number,
  lat: number,
  alt: number,
  v: LookView,
  things: readonly NearThing[],
): number {
  const el = map.getCanvas();
  const aspect = (el.clientWidth || 1) / (el.clientHeight || 1);
  const kLon = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (const [sx, sy] of NEAR_RAYS) {
    const d = rayDir(v, aspect, sx, sy);
    let prev = 0;
    let prevAbove = Infinity;
    for (let t = 0.25; t < 300 && t * d.axis < best; t *= 1.18) {
      const x = lon + (d.e * t) / kLon;
      const y = lat + (d.n * t) / M_PER_DEG;
      const g = groundAt(map, x, y);
      if (!g) break;
      const above = alt + d.u * t - g.h;
      if (above <= 0) {
        // between the last step above the ground and this one
        const hit = prev + ((t - prev) * prevAbove) / Math.max(1e-6, prevAbove - above);
        best = Math.min(best, (Number.isFinite(hit) ? hit : t) * d.axis);
        break;
      }
      prev = t;
      prevAbove = above;
    }
  }
  const f = rayDir(v, aspect, 0, 0);
  for (const o of things) {
    const de = (o.lon - lon) * kLon;
    const dn = (o.lat - lat) * M_PER_DEG;
    const du = o.z - alt;
    const along = de * f.e + dn * f.n + du * f.u;
    if (along + o.r > 0) best = Math.min(best, Math.max(0, along - o.r));
  }
  return best;
}

/** near plane for MapLibre's own view (m) and the zoom of the view now */
function ownNearM(map: MlMap): number {
  const h = map.getCanvas().clientHeight || 600;
  const mpp =
    (40_075_016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
  return (h / 50) * mpp;
}

let nearThings: readonly NearThing[] = [];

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
  // near plane just in front of the nearest ground (or cross) in view, instead of ≈ 150 m
  eyeNearPlane(map, nearFor(nearestInView(map, lon, lat, alt, v, nearThings), ownNearM(map)));
}

/** Things near the eye the near plane keeps (the summit cross beside you); [] clears. */
export function setNearThings(things: readonly NearThing[]): void {
  nearThings = things;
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
  eyeNearPlane(map, null);
  nearThings = [];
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
 * Circles (stations, pylons, stops) keep their size on screen instead of growing metres wide near
 * the eye – with the near plane close to the eye a pylon a few metres away filled the view.
 * Returns the function that puts them back.
 */
export function circlesScreenSized(map: MlMap): () => void {
  const scaled: [string, unknown][] = [];
  for (const l of map.getStyle()?.layers ?? []) {
    if (l.type !== "circle") continue;
    const v = map.getPaintProperty(l.id, "circle-pitch-scale");
    if (v === "viewport") continue;
    scaled.push([l.id, v]);
    map.setPaintProperty(l.id, "circle-pitch-scale", "viewport");
  }
  return () => {
    for (const [id, v] of scaled)
      if (map.getLayer(id))
        map.setPaintProperty(id, "circle-pitch-scale", v as "map" | "viewport" | undefined);
  };
}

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

/** key of a summit name in the base map (name and height), as an expression and in JS */
const PEAK_KEY = ["concat", ["to-string", ["get", "name"]], "|", ["to-string", ["get", "ele"]]];
const peakKey = (p: Record<string, unknown> | null | undefined): string =>
  `${String(p?.name ?? "")}|${String(p?.ele ?? "")}`;

let sightGen = 0;
/** summits already followed from this eye on this ground: key → hidden */
let sightCache: { at: string; rev: object | null; hidden: Map<string, boolean>; applied: string } =
  {
    at: "",
    rev: null,
    hidden: new Map(),
    applied: "",
  };

/**
 * Hide the summit names behind the relief, seen from the eye (null: all names again). MapLibre
 * hides names behind mountains with a depth test that has a fixed margin; with the near plane
 * close to the eye (needed for the ground at your feet) that margin is kilometres deep in the
 * distance, and far names shone through the mountains in front (DECISIONS Nr. 110). Here the line
 * of sight to each summit is followed over the ground as drawn, a few summits per frame.
 */
export function hidePeaksBehind(
  map: MlMap,
  eye: { lon: number; lat: number; alt: number } | null,
): void {
  const gen = ++sightGen;
  const apply = (hidden: string[]) => {
    const sig = hidden.join("\n");
    if (sig === sightCache.applied) return;
    sightCache.applied = sig;
    for (const id of LABEL_LAYERS) {
      if (!map.getLayer(id)) continue;
      map.setFilter(
        id,
        hidden.length
          ? ([
              "all",
              ALL_PEAKS,
              ["!", ["in", PEAK_KEY, ["literal", hidden]]],
            ] as unknown as maplibregl.FilterSpecification)
          : ALL_PEAKS,
      );
    }
  };
  if (!eye) {
    apply([]);
    sightCache = { at: "", rev: null, hidden: new Map(), applied: "" };
    return;
  }
  // the same eye and ground: only summits of newly loaded tiles are followed
  const at = `${eye.lon.toFixed(6)},${eye.lat.toFixed(6)},${eye.alt.toFixed(1)}`;
  const rev = groundRevision(map);
  if (sightCache.at !== at || sightCache.rev !== rev)
    sightCache = { at, rev, hidden: new Map(), applied: sightCache.applied };
  const cache = sightCache.hidden;
  const src = (map.getLayer("ov-peak-label") as { source?: string } | undefined)?.source;
  if (!src) return;
  const seen = new Set<string>();
  const todo: { key: string; lon: number; lat: number }[] = [];
  for (const f of map.querySourceFeatures(src, { sourceLayer: "mountain_peak" })) {
    if (f.geometry.type !== "Point") continue;
    const key = peakKey(f.properties);
    if (seen.has(key) || cache.has(key)) continue;
    seen.add(key);
    const [lon, lat] = f.geometry.coordinates;
    todo.push({ key, lon, lat });
  }
  const kLon = M_PER_DEG * Math.cos((eye.lat * Math.PI) / 180);
  let i = 0;
  const step = () => {
    if (gen !== sightGen) return;
    const t0 = performance.now();
    for (; i < todo.length && performance.now() - t0 < 6; i++) {
      const p = todo[i];
      const len = Math.hypot((p.lon - eye.lon) * kLon, (p.lat - eye.lat) * M_PER_DEG);
      const top = groundAt(map, p.lon, p.lat)?.h;
      if (top == null || len < 150) {
        cache.set(p.key, false);
        continue;
      }
      const blocked = sightBlocked(eye.alt, top, len, (f) => {
        const g = groundAt(map, eye.lon + (p.lon - eye.lon) * f, eye.lat + (p.lat - eye.lat) * f);
        return g ? g.h : null;
      });
      cache.set(p.key, blocked);
    }
    if (i < todo.length) requestAnimationFrame(step);
    else apply([...cache].filter(([, h]) => h).map(([k]) => k));
  };
  requestAnimationFrame(step);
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
  /** where the eye stands: beside the cross */
  let spot = { lon: t.lon, lat: t.lat };
  const apply = () => {
    if (ready && !stopped) standAt(map, spot.lon, spot.lat, eye, view);
  };

  /* ---------- the ground under the eye changes (finer relief tiles) ---------- */
  let rev: object | null = null;
  let followRaf = 0;
  let followAt = 0;
  /** eye height the ground asks for right now, and the ground itself */
  const wanted = () => {
    const g = eyeGround(map, spot.lon, spot.lat, t.ele ?? null);
    return { g, want: g + LOOK_EYE_M };
  };
  const follow = (now: number) => {
    followRaf = 0;
    if (stopped || !ready) return;
    const dt = followAt ? Math.min(0.1, (now - followAt) / 1000) : 1 / 60;
    followAt = now;
    const { g, want } = wanted();
    const next = followEye(eye, want, g, dt);
    const done = Math.abs(next - want) < 0.02;
    eye = done ? Math.max(want, g) : next;
    apply();
    if (!done) followRaf = requestAnimationFrame(follow);
    else followAt = 0;
  };
  // MapLibre drew other relief tiles: ask the ground again; under the ground at once, else smoothly
  const onRender = () => {
    const r = groundRevision(map);
    if (r === rev || !ready || stopped) return;
    rev = r;
    const { g, want } = wanted();
    if (Math.abs(want - eye) < 0.02) return;
    if (eye < g + 0.8) {
      eye = want;
      followRaf ||= requestAnimationFrame(() => {
        followRaf = 0;
        apply();
      });
      return;
    }
    followRaf ||= requestAnimationFrame(follow);
  };
  // at rest: the views all around for the current tilt and field of view into memory
  // and the names behind the mountains hidden (summits of new tiles, again on finer ground)
  const onIdle = () => {
    if (!ready || stopped) return;
    preloadAround(map, spot.lon, spot.lat, view);
    hidePeaksBehind(map, { lon: spot.lon, lat: spot.lat, alt: eye });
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
    map.off("render", onRender);
    map.off("idle", onIdle);
    cancelAnimationFrame(followRaf);
    preloadAround(map, 0, 0, null);
    sightGen++;
    hideNames();
    circles();
    status.remove();
    running = null;
    restoreView(map, saved);
  };
  running = { stop, target: t };
  status.querySelector("button")?.addEventListener("click", stop);
  status.querySelector("button")?.focus({ preventScroll: true });

  const hideNames = showPeakNames(map);
  const circles = circlesScreenSized(map);
  // dev server only: browser checks read where the eye stands
  if (import.meta.env.DEV)
    (window as unknown as { __look: unknown }).__look = () => ({ spot, eye, view, ready });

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
  const place = standPlace(map, t, map.getBearing());
  spot = { lon: place.lon, lat: place.lat };
  // the cross beside you (4 m high, peakcross.ts) stays in front of the near plane
  const crossFoot = groundAt(map, t.lon, t.lat, t.ele ?? null)?.h;
  if (crossFoot != null) setNearThings([{ lon: t.lon, lat: t.lat, z: crossFoot + 2, r: 2.4 }]);
  eye = eyeGround(map, spot.lon, spot.lat, t.ele ?? null) + LOOK_EYE_M;
  view = { bearing: place.bearing, pitch: LOOK_PITCH, fov: LOOK_FOV };
  // with the centre held on the ground, MapLibre would flatten the view from the summit
  map.setCenterClampedToGround(false);

  // 2. down to eye height (≈ 1.5 s), then free look
  const from = cameraNow(map);
  const fovFrom = map.getVerticalFieldOfView();
  const arrived = () => {
    ready = true;
    apply();
    map.on("render", onRender);
    map.on("idle", onIdle);
    preloadAround(map, spot.lon, spot.lat, view);
  };
  if (reduced || !from) {
    arrived();
    return;
  }
  const t0 = performance.now();
  const D = 1500;
  const b0 = map.getBearing();
  const db = ((((view.bearing - b0 + 180) % 360) + 360) % 360) - 180;
  const frame = (now: number) => {
    if (stopped) return;
    const f = Math.min(1, (now - t0) / D);
    const e = ease(f);
    const v: LookView = {
      bearing: b0 + db * e,
      pitch: from.pitch + (LOOK_PITCH - from.pitch) * e,
      fov: fovFrom + (LOOK_FOV - fovFrom) * e,
    };
    standAt(
      map,
      from.lon + (spot.lon - from.lon) * e,
      from.lat + (spot.lat - from.lat) * e,
      from.alt + (eye - from.alt) * e,
      v,
    );
    if (f < 1) raf = requestAnimationFrame(frame);
    else arrived();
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
  // metres as MapLibre counts them: the mercator scale at the centre (circumference / 360 per °)
  const dLat = (-Math.cos(b) * back) / M_PER_DEG;
  const dLon = (-Math.sin(b) * back) / (M_PER_DEG * Math.cos((c.lat * Math.PI) / 180));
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

// dev server only: browser measurements start a look-around without clicking a cross
if (import.meta.env.DEV)
  (window as unknown as { __lookAt: unknown }).__lookAt = (t: LookTarget) => {
    const map = (window as unknown as { __map?: MlMap }).__map;
    if (map) void lookAround(map, t);
  };
