import type * as maplibregl from "maplibre-gl";
import { prefersReducedMotion, setTerrainOn } from "./createMap";
import { groundAt as drawnGround } from "./ground";
import {
  cameraNow,
  enterEyeLevel,
  eyeGround,
  preloadAround,
  circlesScreenSized,
  hidePeaksBehind,
  restoreView,
  saveView,
  showPeakNames,
  standAt,
  waitIdle,
} from "./lookaround";
import { sphereAlong } from "./sphere";
import {
  EYE_MIN_M,
  LOOK_CENTER_M,
  LOOK_EYE_M,
  LOOK_FOV,
  LOOK_PITCH_MAX,
  LOOK_PITCH_MIN,
  wheelFov,
  type LookView,
} from "../logic/lookaround";
import {
  aheadViews,
  angleDiff,
  buildTrack,
  gradeAt,
  headingAt,
  lookAheadM,
  nextWaypoint,
  pitchForGrade,
  placeWaypoints,
  pointAt,
  reverseTrack,
  sAtTime,
  SIM_PITCH,
  SIM_SPEED_START,
  SIM_SPEEDS,
  smoothAngle,
  smoothValue,
  timeAtS,
  trackLength,
  trackTime,
  walkKeyOf,
  walkStep,
  wrap180,
  type SimTrack,
  type SimWaypoint,
  type WalkKey,
} from "../logic/simulator";

type MlMap = maplibregl.Map;

/**
 * Wandersimulator (Wunsch Jan, 2026-12-13, DECISIONS Nr. 107): the map camera at eye height.
 *
 * - {@link walkRoute}: a route is walked by itself (no keys needed), tempo, pause, jump, reverse.
 * - {@link standFigure}: the figure dropped on the map; look around with the mouse, walk with
 *   W/A/S/D or the arrow keys, the height follows the ground, steep slopes slow down.
 *
 * Built on the look-around of the summit crosses (map/lookaround.ts, Nr. 102): same eye height,
 * same camera trick (view centre ≈ 8 km ahead), names of the summits around, exact return to the
 * view before. While walking a route the tiles of the views a few seconds ahead are loaded first
 * (map/sphere.ts `sphereAlong`, Nr. 105), so nothing loads in front of the eye.
 * Pure logic: src/logic/simulator.ts; controls: src/ui/simulator.ts.
 */

export interface SimRoute {
  name: string;
  /** [lon, lat] or [lon, lat, z] */
  coords: ArrayLike<ArrayLike<number>>;
  waypoints: SimWaypoint[];
  /** indices of `coords` after which a ride follows (lift between walks): skipped */
  rides?: number[];
  /** walk from the end to the start (e.g. top → bottom) */
  reverse?: boolean;
}

/** what the controls show, a few times per second */
export interface SimInfo {
  mode: "route" | "walk";
  /** while the camera comes down to the eye */
  arriving: boolean;
  playing: boolean;
  speed: number;
  /** 0…1 along the route */
  progress: number;
  /** height of the eye's ground, m (track height on a route) */
  ele: number | null;
  /** slope in walking direction (rise per metre) */
  grade: number;
  /** remaining distance (m) and walking time (s) */
  restM: number;
  restS: number;
  totalM: number;
  next: { name: string; kind: string; distM: number } | null;
  /** walking freely: blocked by a steep slope */
  steep: boolean;
  /** walking freely: current speed, m/s */
  walkMs: number;
  /** route: walked against the data's direction */
  reversed: boolean;
  ended: boolean;
}

export interface SimSession {
  readonly mode: "route" | "walk";
  stop(): void;
  /** route only */
  play(on?: boolean): void;
  setSpeed(x: number): void;
  seek(progress: number): void;
  reverse(): void;
}

interface Hooks {
  onInfo(info: SimInfo): void;
  onEnd(): void;
  /** elements whose events belong to the controls, not to the map */
  owns(target: EventTarget | null): boolean;
  /** keys of the controls (route): true if handled */
  onKey?(e: KeyboardEvent): boolean;
}

let current: SimSession | null = null;

/**
 * Marks drawn for the map from above look wrong at eye height (circles lying flat on the ground
 * metres wide, hour marks, other routes, the wide halo of the selected route): off while walking.
 * The selected route itself stays as a line on the ground.
 */
const HIDE_LAYERS = [
  "sel-casing",
  "sel-pois",
  "sel-poi-labels",
  "sel-marks",
  "sel-marks-label",
  "routes-casing",
  "routes-line",
  "routes-line-routed",
  "route-starts",
  "route-clusters",
  "hover-start",
  "profile-cursor",
  "own-alt-casing",
  "own-alt-line",
  "own-route-casing",
  "own-marks",
  "own-marks-label",
  "own-cursor",
  "start-area-fill",
  "start-area-line",
];

function hideLayers(map: MlMap): () => void {
  const was: [string, string][] = [];
  for (const id of HIDE_LAYERS) {
    if (!map.getLayer(id)) continue;
    const v = (map.getLayoutProperty(id, "visibility") as string | undefined) ?? "visible";
    if (v === "none") continue;
    was.push([id, v]);
    map.setLayoutProperty(id, "visibility", "none");
  }
  const circles = circlesScreenSized(map);
  return () => {
    for (const [id, v] of was)
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", v as "visible" | "none");
    circles();
  };
}

export const isSimulating = (): boolean => current != null;
export const stopSimulation = (): void => current?.stop();

/** dev measurements: frame intervals while the camera is at eye height (window.__sim) */
const devStats = { frames: [] as number[] };

/**
 * ground height drawn at (lon, lat), m, as MapLibre shows it (with its exaggeration): the triangle
 * of the drawn terrain mesh (map/ground.ts, Nr. 110), or null
 */
function groundAt(map: MlMap, lon: number, lat: number): number | null {
  return drawnGround(map, lon, lat)?.h ?? null;
}

const exaggeration = (map: MlMap): number => {
  const t = map.getTerrain() as { exaggeration?: number } | null;
  return t?.exaggeration && t.exaggeration > 0 ? t.exaggeration : 1;
};

/** fly from the current camera down to the eye (ms); resolves false when stopped meanwhile */
function descend(
  map: MlMap,
  to: { lon: number; lat: number; alt: number; bearing: number; pitch: number },
  ms: number,
  alive: () => boolean,
): Promise<boolean> {
  const from = cameraNow(map);
  const fovFrom = map.getVerticalFieldOfView();
  if (!from || ms <= 0) return Promise.resolve(alive());
  const ease = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);
  const b0 = map.getBearing();
  const db = angleDiff(b0, to.bearing);
  const t0 = performance.now();
  return new Promise((resolve) => {
    const frame = (now: number) => {
      if (!alive()) return resolve(false);
      const f = Math.min(1, (now - t0) / ms);
      const e = ease(f);
      standAt(
        map,
        from.lon + (to.lon - from.lon) * e,
        from.lat + (to.lat - from.lat) * e,
        from.alt + (to.alt - from.alt) * e,
        {
          bearing: b0 + db * e,
          pitch: from.pitch + (to.pitch - from.pitch) * e,
          fov: fovFrom + (LOOK_FOV - fovFrom) * e,
        },
      );
      if (f < 1) requestAnimationFrame(frame);
      else resolve(true);
    };
    requestAnimationFrame(frame);
  });
}

interface Eye {
  lon: number;
  lat: number;
  bearing: number;
  pitch: number;
  /** fallback ground (m, real) when the relief is not there yet */
  z?: number;
}

/**
 * The common part: view saved, relief on, names around, map input held back, the camera placed at
 * eye height every frame from `eyeAt(dt)`. `keys` gets the keys first; drag/wheel look around.
 */
function session(
  map: MlMap,
  mode: "route" | "walk",
  start: Eye,
  hooks: Hooks,
  handlers: {
    frame(dt: number): Eye;
    key(e: KeyboardEvent, down: boolean): boolean;
    /** drag by degrees */
    look(dBearing: number, dPitch: number): void;
    info(): Omit<SimInfo, "mode" | "arriving">;
    afterStop?(): void;
    onArrived?(): void;
  },
): { stop: () => void; alive: () => boolean; jumpGround: () => void } {
  current?.stop();
  const reduced = prefersReducedMotion();
  const saved = saveView(map);
  const container = map.getContainer();
  const canvas = map.getCanvas();
  let stopped = false;
  let raf = 0;
  let fov = LOOK_FOV;
  let alt = NaN;
  let snap = true;
  const release = enterEyeLevel(() => stop());
  container.classList.add("look-active", "sim-active");
  if (!saved.terrain) setTerrainOn(map, true, false);
  const hideNames = showPeakNames(map);
  const showLayers = hideLayers(map);

  /* ---------- input ---------- */
  const lic = (e: Event) =>
    (e.target as Element | null)?.closest?.(".maplibregl-ctrl-attrib") != null;
  const mine = (e: Event) => hooks.owns(e.target) || lic(e);
  let drag: { id: number; x: number; y: number } | null = null;
  const block = (e: Event) => {
    if (mine(e)) return;
    e.stopPropagation();
    if (e.cancelable && e.type !== "touchstart") e.preventDefault();
  };
  const onDown = (e: PointerEvent) => {
    if (mine(e)) return;
    block(e);
    if (e.button !== 0 && e.pointerType === "mouse") return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    container.setPointerCapture?.(e.pointerId);
    container.classList.add("look-drag");
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    const k = fov / Math.max(1, canvas.clientHeight);
    handlers.look(-(e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    container.releasePointerCapture?.(e.pointerId);
    container.classList.remove("look-drag");
  };
  const onWheel = (e: WheelEvent) => {
    if (mine(e)) return;
    block(e);
    fov = wheelFov(fov, e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY);
  };
  const onKey = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    if (down && e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t?.closest?.("input:not([type=range]), textarea, select, [contenteditable]")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (down && (e.key === "+" || e.key === "=")) fov = wheelFov(fov, -100);
    else if (down && e.key === "-") fov = wheelFov(fov, 100);
    else if (!handlers.key(e, down)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onTerrain = (e: Event) => {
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
  document.addEventListener("keyup", onKey, true);
  document.addEventListener("wr:terrain", onTerrain);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    for (const ev of BLOCKED) container.removeEventListener(ev, block, { capture: true });
    container.removeEventListener("pointerdown", onDown, { capture: true });
    container.removeEventListener("pointermove", onMove, { capture: true });
    container.removeEventListener("pointerup", onUp, { capture: true });
    container.removeEventListener("pointercancel", onUp, { capture: true });
    container.removeEventListener("wheel", onWheel, { capture: true });
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("keyup", onKey, true);
    document.removeEventListener("wr:terrain", onTerrain);
    container.classList.remove("look-active", "look-drag", "sim-active");
    sphereAlong(null);
    hidePeaksBehind(map, null);
    hideNames();
    showLayers();
    release();
    handlers.afterStop?.();
    restoreView(map, saved);
    current = null;
    hooks.onEnd();
  };
  const alive = () => !stopped;

  /* ---------- camera ---------- */
  const place = (eye: Eye, dt: number) => {
    const g = groundAt(map, eye.lon, eye.lat);
    const ground =
      g ??
      (eye.z != null ? eye.z * exaggeration(map) : Number.isFinite(alt) ? alt - LOOK_EYE_M : 0);
    const want = ground + LOOK_EYE_M;
    // finer relief tiles change the ground a little: follow smoothly, but never below the ground
    alt = snap ? want : smoothValue(alt, want, dt, 0.18);
    if (alt < ground + 1) alt = ground + 1;
    // the slope right around the eye (steep ground, finer relief): the camera stays above it
    if (g != null) {
      const clear = eyeGround(map, eye.lon, eye.lat, null);
      if (alt < clear + EYE_MIN_M) alt = clear + EYE_MIN_M;
    }
    snap = false;
    const v: LookView = { bearing: eye.bearing, pitch: eye.pitch, fov };
    standAt(map, eye.lon, eye.lat, alt, v);
  };

  let lastInfo = 0;
  let last = 0;
  const loop = (now: number) => {
    if (stopped) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    if (import.meta.env.DEV && last) devStats.frames.push(now - last);
    last = now;
    place(handlers.frame(dt), dt);
    if (now - lastInfo > 200) {
      lastInfo = now;
      hooks.onInfo({ mode, arriving: false, ...handlers.info() });
    }
    raf = requestAnimationFrame(loop);
  };

  // approach: close to the point, then down to the eye
  void (async () => {
    hooks.onInfo({ mode, arriving: true, ...handlers.info() });
    const approach = {
      center: [start.lon, start.lat] as [number, number],
      zoom: 15,
      pitch: 60,
      bearing: start.bearing,
    };
    if (reduced) map.jumpTo(approach);
    else {
      map.flyTo({ ...approach, duration: 1800, essential: false });
      await new Promise<void>((r) => map.once("moveend", () => r()));
    }
    if (stopped) return;
    await waitIdle(map, 3000);
    if (stopped) return;
    map.setCenterClampedToGround(false);
    const g = groundAt(map, start.lon, start.lat) ?? (start.z ?? 0) * exaggeration(map);
    const ok = await descend(map, { ...start, alt: g + LOOK_EYE_M }, reduced ? 0 : 1300, alive);
    if (!ok) return;
    snap = true;
    handlers.onArrived?.();
    raf = requestAnimationFrame(loop);
  })();
  return { stop, alive, jumpGround: () => (snap = true) };
}

/* ------------------------------------------------------------------ walk a route */

export function walkRoute(map: MlMap, route: SimRoute, hooks: Hooks): SimSession | null {
  const fwd = buildTrack(route.coords, undefined, new Set(route.rides ?? []));
  if (fwd.s.length < 2 || trackLength(fwd) < 20) return null;
  const back = reverseTrack(fwd);
  const wpsF = placeWaypoints(fwd, route.waypoints);
  const wpsB = placeWaypoints(back, route.waypoints);
  let reversed = !!route.reverse;
  let tr: SimTrack = reversed ? back : fwd;
  let wps = reversed ? wpsB : wpsF;
  let t = 0;
  let s = 0;
  let speed: number = SIM_SPEED_START;
  let playing = false;
  let ended = false;
  let ready = false;
  /** looking around while walking: offset from the way, back to the way after a while */
  let offB = 0;
  let offP = 0;
  let lookedAt = -Infinity;
  const startPt = pointAt(tr, 0);
  let bearing = headingAt(tr, 0, lookAheadM(speed));
  let pitch = pitchForGrade(gradeAt(tr, 0));
  let aheadAt = -Infinity;
  const noAlong =
    import.meta.env.DEV && (window as unknown as { __noAlong?: boolean }).__noAlong === true;

  const preload = (now: number) => {
    if (noAlong || now - aheadAt < 500) return;
    aheadAt = now;
    if (!playing) {
      sphereAlong(null);
      return;
    }
    const el = map.getCanvas();
    sphereAlong(
      aheadViews(tr, s, speed, {
        fov: map.getVerticalFieldOfView(),
        height: el.clientHeight || 600,
        centerM: LOOK_CENTER_M,
      }),
    );
  };

  const base = session(
    map,
    "route",
    { lon: startPt.lon, lat: startPt.lat, bearing, pitch, z: startPt.z },
    hooks,
    {
      frame(dt) {
        const now = performance.now();
        if (playing) {
          t += dt * speed;
          s = sAtTime(tr, t);
          if (t >= trackTime(tr)) {
            t = trackTime(tr);
            s = trackLength(tr);
            playing = false;
            ended = true;
          }
        }
        const targetB = headingAt(tr, s, lookAheadM(speed));
        const targetP = pitchForGrade(gradeAt(tr, s));
        // calm at walking pace, quicker when fast (the way turns faster too)
        const tau = speed >= 50 ? 0.25 : 0.45;
        bearing = smoothAngle(bearing, targetB, dt, tau, 90);
        pitch = smoothValue(pitch, targetP, dt, 0.8);
        // the look of the user drifts back to the way after 2.5 s while walking
        if (playing && now - lookedAt > 2500) {
          offB = smoothValue(offB, 0, dt, 0.8);
          offP = smoothValue(offP, 0, dt, 0.8);
        }
        preload(now);
        const p = pointAt(tr, s);
        return {
          lon: p.lon,
          lat: p.lat,
          z: p.z,
          bearing: wrap180(bearing + offB),
          pitch: Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, pitch + offP)),
        };
      },
      key(e, down) {
        if (!down) return false;
        if (hooks.onKey?.(e)) return true;
        return false;
      },
      look(dB, dP) {
        offB = angleDiff(0, offB + dB);
        offP = Math.max(
          LOOK_PITCH_MIN - SIM_PITCH,
          Math.min(LOOK_PITCH_MAX - SIM_PITCH, offP + dP),
        );
        lookedAt = performance.now();
      },
      info() {
        const L = trackLength(tr);
        const T = trackTime(tr);
        const n = nextWaypoint(wps, s);
        const p = pointAt(tr, s);
        return {
          playing,
          speed,
          progress: L > 0 ? s / L : 0,
          ele: Number.isFinite(p.z) ? p.z : null,
          grade: gradeAt(tr, s),
          restM: L - s,
          restS: Math.max(0, T - t),
          totalM: L,
          next: n ? { name: n.name, kind: n.kind, distM: n.s - s } : null,
          steep: false,
          walkMs: 0,
          reversed,
          ended,
        };
      },
      onArrived() {
        ready = true;
        playing = true;
      },
    },
  );

  const api: SimSession = {
    mode: "route",
    stop: base.stop,
    play(on) {
      if (!ready) return;
      const want = on ?? !playing;
      if (want && ended) {
        // at the end: again from the start
        t = 0;
        s = 0;
        ended = false;
        base.jumpGround();
        bearing = headingAt(tr, 0, lookAheadM(speed));
      }
      playing = want;
      aheadAt = -Infinity;
    },
    setSpeed(x) {
      speed = Math.max(SIM_SPEEDS[0], Math.min(SIM_SPEEDS[SIM_SPEEDS.length - 1], x));
      aheadAt = -Infinity;
    },
    seek(f) {
      s = Math.max(0, Math.min(1, f)) * trackLength(tr);
      t = timeAtS(tr, s);
      ended = s >= trackLength(tr) - 0.5;
      bearing = headingAt(tr, s, lookAheadM(speed));
      pitch = pitchForGrade(gradeAt(tr, s));
      base.jumpGround();
      aheadAt = -Infinity;
    },
    reverse() {
      const L = trackLength(tr);
      reversed = !reversed;
      tr = reversed ? back : fwd;
      wps = reversed ? wpsB : wpsF;
      s = Math.max(0, L - s);
      t = timeAtS(tr, s);
      ended = false;
      aheadAt = -Infinity;
    },
  };
  current = api;
  return api;
}

/* ------------------------------------------------------------------ stand the figure */

export function standFigure(
  map: MlMap,
  at: { lon: number; lat: number; bearing?: number },
  hooks: Hooks,
): SimSession {
  let st = { lon: at.lon, lat: at.lat, bearing: wrap180(at.bearing ?? map.getBearing()) };
  let pitch = SIM_PITCH;
  const keys = new Set<WalkKey>();
  let fast = false;
  let steep = false;
  let speedMs = 0;
  let grade = 0;
  const exag = () => exaggeration(map);
  const heightAt = (lon: number, lat: number) => {
    const g = groundAt(map, lon, lat);
    return g == null ? null : g / exag();
  };
  const onBlur = () => keys.clear();
  window.addEventListener("blur", onBlur);
  let rest = 0;
  let aroundKey = "";

  const base = session(map, "walk", { ...st, pitch }, hooks, {
    frame(dt) {
      const r = walkStep(st, keys, dt, fast, heightAt);
      // a small look ahead for the shown slope
      if (r.speed > 0) {
        const h0 = heightAt(st.lon, st.lat);
        const h1 = heightAt(r.state.lon, r.state.lat);
        const d = r.speed * dt;
        if (h0 != null && h1 != null && d > 0) grade = smoothValue(grade, (h1 - h0) / d, dt, 0.5);
      }
      st = r.state;
      steep = r.steep;
      speedMs = r.speed;
      // standing still: the views all around into memory (Nr. 110); walking: the sphere's own plan
      rest = r.speed > 0 ? 0 : rest + dt;
      const key = `${st.lon.toFixed(5)},${st.lat.toFixed(5)},${Math.round(pitch / 10)}`;
      if (rest > 0.8 && key !== aroundKey) {
        aroundKey = key;
        const eyeAlt = heightAt(st.lon, st.lat);
        if (eyeAlt != null)
          hidePeaksBehind(map, { lon: st.lon, lat: st.lat, alt: eyeAlt * exag() + LOOK_EYE_M });
        preloadAround(map, st.lon, st.lat, {
          bearing: st.bearing,
          pitch,
          fov: map.getVerticalFieldOfView(),
        });
      } else if (r.speed > 0 && aroundKey) {
        aroundKey = "";
        preloadAround(map, 0, 0, null);
        hidePeaksBehind(map, null);
      }
      return { ...st, pitch };
    },
    key(e, down) {
      fast = e.shiftKey;
      const k = walkKeyOf(e.code);
      if (!k) return false;
      if (down) keys.add(k);
      else keys.delete(k);
      return true;
    },
    look(dB, dP) {
      st = { ...st, bearing: wrap180(st.bearing + dB) };
      pitch = Math.max(LOOK_PITCH_MIN, Math.min(LOOK_PITCH_MAX, pitch + dP));
    },
    info() {
      const h = heightAt(st.lon, st.lat);
      return {
        playing: false,
        speed: 1,
        progress: 0,
        ele: h,
        grade,
        restM: 0,
        restS: 0,
        totalM: 0,
        next: null,
        steep,
        walkMs: speedMs,
        reversed: false,
        ended: false,
      };
    },
    afterStop() {
      window.removeEventListener("blur", onBlur);
    },
  });
  const api: SimSession = {
    mode: "walk",
    stop: base.stop,
    play: () => undefined,
    setSpeed: () => undefined,
    seek: () => undefined,
    reverse: () => undefined,
  };
  current = api;
  return api;
}

if (import.meta.env.DEV)
  (window as unknown as { __sim: unknown }).__sim = {
    stats: devStats,
    current: () => current,
  };
