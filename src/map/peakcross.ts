import * as maplibregl from "maplibre-gl";
import type { MapMouseEvent } from "maplibre-gl";
import { NAMES_SRC } from "./detail";
import { hiddenByRelief } from "./occlusion";
import { prefersReducedMotion } from "./createMap";
import { isLookingAround, type LookTarget } from "./lookaround";
import { ownMode } from "../ownroute/mode";
import { groundAt, groundRange, groundRevision } from "./ground";
import { circlePoints, footDepthM, footRadiusM } from "../logic/ground";
import { hasSummitCross } from "../data/summitcross";
import { CROSS_TEXT } from "../logic/summitcross";
import {
  cameraOf,
  CROSS_GROW_MS,
  CROSS_MAX,
  CROSS_MIN_ZOOM,
  CROSS_PX,
  crossMesh,
  crossReachM,
  crossSizeM,
  crossTilt,
  growIn,
  mercOf,
  mPerMerc,
  pickCross,
  summitTitle,
  uniqueSummits,
  type CrossOnScreen,
  type PeakFeature,
  type Summit,
} from "../logic/summit";

type MlMap = maplibregl.Map;

/**
 * A small 3D summit cross on every named summit of the base map (Wunsch Jan, 2026-12-13,
 * DECISIONS Nr. 102). Summits: the swisstopo base map's `mountain_peak` points (the same points
 * that carry the peak names), read from the loaded vector tiles. One WebGL custom layer, one
 * instanced draw call for all crosses; positions, sizes and animation are set on the CPU per frame
 * (at most {@link CROSS_MAX}, nearest first). Standing on the terrain exactly as drawn (the
 * triangle of MapLibre's terrain mesh, map/ground.ts, Nr. 110), asked again in the same frame in which
 * MapLibre draws other relief tiles; the stone plinth reaches down to the lowest ground under it,
 * so no side hangs in the air on a ridge or a slope. Hidden behind mountains by the depth buffer.
 *
 * - From zoom {@link CROSS_MIN_ZOOM} and up to {@link crossReachM} from the camera; same size on
 *   screen near the camera, never smaller than a real cross; shrinking out towards the edge of the
 *   reach. In a flat 2D view the cross lies towards the top of the screen.
 * - Calm animation, no repaint of its own at rest: a cross that appears grows in (≈ ½ s);
 *   hovered: golden, pulses briefly, name and height as a tip; a faint light runs up the post
 *   whenever the map is drawn anyway.
 * - Click: stand on the summit and look around (map/lookaround.ts).
 */
export const CROSS_LAYER = "summit-crosses";
const PEAK_LAYERS = ["ov-peak", "ov-peak-label"];
/** summits read again from the tiles at most this often while tiles arrive, ms */
const REFRESH_MS = 400;
/** summits kept in memory (the furthest from the view are dropped) */
const KEEP = 3000;
/** hover pulse, ms */
const PULSE_MS = 1600;
/** floats per cross in the instance buffer: offset (3), size, phase, hover, plinth depth */
const STRIDE = 7;

interface Cross {
  s: Summit;
  mx: number;
  my: number;
  /** ground under the cross as drawn, m; null = not asked yet */
  ground: number | null;
  /** ground not from the drawn mesh (tile not drawn or not loaded yet) */
  groundGuess: boolean;
  /** drawn tiles the ground was asked with (map/ground.ts `groundRevision`) */
  rev: object | null;
  /** lowest drawn ground under the plinth, by sample radius (m), for `rev` */
  low: Map<number, number>;
  /** time it was first drawn (ms) */
  shown: number;
  phase: number;
}

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_nrm;
layout(location = 2) in vec4 a_inst;  // offset from the origin (mercator), size (mercator)
layout(location = 3) in vec3 a_extra; // phase, hover, plinth depth below the ground (mercator)
uniform mat4 u_matrix;
uniform vec2 u_right;
uniform vec2 u_fwd;
uniform float u_tilt;
out vec3 v_n;
out float v_z;
out float v_phase;
out float v_hover;
void main() {
  float c = cos(u_tilt), s = sin(u_tilt);
  // tilt about the bar: the top leans away from the viewer
  vec3 p = vec3(a_pos.x, a_pos.y * c - a_pos.z * s, a_pos.y * s + a_pos.z * c);
  vec3 n = vec3(a_nrm.x, a_nrm.y * c - a_nrm.z * s, a_nrm.y * s + a_nrm.z * c);
  // bar across the view, local y towards the viewer
  vec2 h = u_right * p.x - u_fwd * p.y;
  vec3 w = a_inst.xyz + vec3(h, p.z) * a_inst.w;
  // the foot of the plinth reaches down to the lowest ground under it (slope, ridge)
  if (a_pos.z < 0.001) w.z -= a_extra.z;
  v_n = vec3(u_right * n.x - u_fwd * n.y, n.z);
  v_z = a_pos.z;
  v_phase = a_extra.x;
  v_hover = a_extra.y;
  gl_Position = u_matrix * vec4(w, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 v_n;
in float v_z;
in float v_phase;
in float v_hover;
uniform float u_time;
out vec4 o;
void main() {
  // sun from the south-west, high (mercator: y points south)
  vec3 l = normalize(vec3(-0.45, 0.55, 0.7));
  float lam = max(dot(normalize(v_n), l), 0.0);
  vec3 wood = vec3(0.30, 0.22, 0.15);
  vec3 gold = vec3(0.96, 0.76, 0.32);
  vec3 stone = vec3(0.50, 0.48, 0.45);
  vec3 base = mix(v_z < 0.071 ? stone : wood, gold, v_hover);
  vec3 col = base * (0.55 + 0.65 * lam);
  // a faint light running up the post now and then
  float run = fract(u_time * 0.08 + v_phase) * 3.0 - 1.0;
  float band = 1.0 - smoothstep(0.0, 0.12, abs(v_z - run));
  col += vec3(1.0, 0.88, 0.6) * band * 0.32;
  o = vec4(col, 1.0);
}`;

let mapRef: MlMap | null = null;
const crosses = new Map<string, Cross>();
/** drawn last frame, for picking */
let onScreen: (CrossOnScreen & { c: Cross; size: number; depth: number })[] = [];
let hovered: Cross | null = null;
let hoverAt = 0;
let tip: HTMLElement | null = null;
let popup: maplibregl.Popup | null = null;
let onPick: (t: LookTarget) => void = () => undefined;

/** Frame statistics for checks in the browser (dev). */
export const crossStats = { drawn: 0, known: 0, cpuMs: 0 };

function terrainOn(map: MlMap): boolean {
  return !!map.getTerrain();
}

function refreshSummits(map: MlMap): void {
  if (map.getZoom() < CROSS_MIN_ZOOM - 0.5 && !isLookingAround()) return;
  const src = map.getSource(NAMES_SRC) ? NAMES_SRC : "swissbase";
  if (!map.getSource(src)) return;
  const fs = map.querySourceFeatures(src, { sourceLayer: "mountain_peak" }) as PeakFeature[];
  for (const s of uniqueSummits(fs)) {
    if (crosses.has(s.key)) continue;
    const [mx, my] = mercOf(s.lon, s.lat);
    crosses.set(s.key, {
      s,
      mx,
      my,
      ground: null,
      groundGuess: true,
      rev: null,
      low: new Map(),
      shown: 0,
      phase: rand(s.key),
    });
  }
  if (crosses.size > KEEP) {
    const c = map.getCenter();
    const [cx, cy] = mercOf(c.lng, c.lat);
    const far = [...crosses.values()]
      .map((x) => ({ k: x.s.key, d: Math.hypot(x.mx - cx, x.my - cy) }))
      .sort((a, b) => b.d - a.d)
      .slice(0, crosses.size - KEEP);
    for (const f of far) crosses.delete(f.k);
  }
  crossStats.known = crosses.size;
  map.triggerRepaint();
}

/** stable pseudo-random 0..1 per summit (phase of the light) */
function rand(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Ground under the cross as drawn for the tiles drawn now (`rev`). */
function groundOf(map: MlMap, c: Cross, rev: object | null): void {
  c.rev = rev;
  c.low.clear();
  if (!terrainOn(map)) {
    c.ground = 0;
    c.groundGuess = false;
    return;
  }
  // a missing terrain tile: stand on the summit height (with exaggeration) meanwhile
  const g = groundAt(map, c.s.lon, c.s.lat, c.s.ele);
  c.ground = g?.h ?? 0;
  c.groundGuess = !g?.exact;
}

/** How far the plinth of a cross `sizeM` high reaches below the ground at its point (mercator m). */
function footDepth(map: MlMap, c: Cross, sizeM: number): number {
  if (c.ground == null || !terrainOn(map)) return 0;
  const r = footRadiusM(sizeM);
  let low = c.low.get(r);
  if (low === undefined) {
    // the plinth's corners and edges: 8 points on its circle and 8 halfway
    const pts = [
      ...circlePoints(c.s.lon, c.s.lat, r, 8),
      ...circlePoints(c.s.lon, c.s.lat, r / 2, 8),
    ];
    low = Math.min(c.ground, groundRange(map, pts)?.lo ?? c.ground);
    c.low.set(r, low);
  }
  return footDepthM(c.ground, low, sizeM);
}

/** a × b for column-major 4×4 matrices (float64) */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

function layer(map: MlMap): maplibregl.CustomLayerInterface {
  let gl: WebGL2RenderingContext | null = null;
  let prog: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let meshBuf: WebGLBuffer | null = null;
  let idxBuf: WebGLBuffer | null = null;
  let instBuf: WebGLBuffer | null = null;
  let count = 0;
  let u: Record<string, WebGLUniformLocation | null> = {};
  const inst = new Float32Array(CROSS_MAX * STRIDE);

  const compile = (g: WebGL2RenderingContext, type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? "");
    return s;
  };

  return {
    id: CROSS_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(_m, g) {
      if (!(g instanceof WebGL2RenderingContext)) return;
      gl = g;
      try {
        const p = g.createProgram()!;
        g.attachShader(p, compile(g, g.VERTEX_SHADER, VS));
        g.attachShader(p, compile(g, g.FRAGMENT_SHADER, FS));
        g.linkProgram(p);
        if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) ?? "");
        prog = p;
      } catch (err) {
        console.warn("Gipfelkreuze nicht verfügbar:", err);
        return;
      }
      for (const n of ["u_matrix", "u_right", "u_fwd", "u_tilt", "u_time"])
        u[n] = g.getUniformLocation(prog, n);
      const m = crossMesh();
      count = m.index.length;
      vao = g.createVertexArray();
      g.bindVertexArray(vao);
      meshBuf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, meshBuf);
      g.bufferData(g.ARRAY_BUFFER, m.verts, g.STATIC_DRAW);
      g.enableVertexAttribArray(0);
      g.vertexAttribPointer(0, 3, g.FLOAT, false, 24, 0);
      g.enableVertexAttribArray(1);
      g.vertexAttribPointer(1, 3, g.FLOAT, false, 24, 12);
      idxBuf = g.createBuffer();
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, idxBuf);
      g.bufferData(g.ELEMENT_ARRAY_BUFFER, m.index, g.STATIC_DRAW);
      instBuf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, instBuf);
      g.bufferData(g.ARRAY_BUFFER, inst.byteLength, g.DYNAMIC_DRAW);
      g.enableVertexAttribArray(2);
      g.vertexAttribPointer(2, 4, g.FLOAT, false, STRIDE * 4, 0);
      g.vertexAttribDivisor(2, 1);
      g.enableVertexAttribArray(3);
      g.vertexAttribPointer(3, 3, g.FLOAT, false, STRIDE * 4, 16);
      g.vertexAttribDivisor(3, 1);
      g.bindVertexArray(null);
    },
    onRemove(_m, g) {
      if (!(g instanceof WebGL2RenderingContext)) return;
      if (vao) g.deleteVertexArray(vao);
      for (const b of [meshBuf, idxBuf, instBuf]) if (b) g.deleteBuffer(b);
      if (prog) g.deleteProgram(prog);
      prog = null;
      u = {};
    },
    render(g, args) {
      const t0 = performance.now();
      onScreen = [];
      crossStats.drawn = 0;
      if (!gl || !prog || !vao || g !== gl) return;
      const looking = isLookingAround();
      const zoom = map.getZoom();
      if (zoom < CROSS_MIN_ZOOM && !looking) return;
      // summits switched off under "Ebenen" (names): no crosses either
      if (
        !looking &&
        map.getLayer("ov-peak") &&
        map.getLayoutProperty("ov-peak", "visibility") === "none"
      )
        return;
      const c = map.getCenter();
      const pitch = map.getPitch();
      const bearing = map.getBearing();
      const fov = (map.getVerticalFieldOfView() * Math.PI) / 180;
      const canvas = map.getCanvas();
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      const focal = (0.5 * h) / Math.tan(fov / 2);
      const mpm = mPerMerc(c.lat);
      const ppm = (512 * 2 ** zoom) / mpm;
      const elev = map.getCenterElevation();
      const cam = cameraOf(c.lng, c.lat, elev, focal / ppm, pitch, bearing);
      const reach = crossReachM(Math.max(0, cam.alt - elev), looking);
      const reachMerc = reach / mpm;
      const now = performance.now();
      const reduced = prefersReducedMotion();
      // the tiles MapLibre draws in this frame: a cross asked with other tiles asks again now, so
      // it follows a finer relief in the same frame (no floating, no sinking, no late jump)
      const rev = groundRevision(map);

      const near: { c: Cross; d: number }[] = [];
      for (const x of crosses.values()) {
        const dx = x.mx - cam.x;
        const dy = x.my - cam.y;
        if (Math.abs(dx) > reachMerc || Math.abs(dy) > reachMerc) continue;
        if (x.ground == null || x.rev !== rev) groundOf(map, x, rev);
        const dz = cam.alt - (x.ground ?? 0);
        const d = Math.hypot(dx * mpm, dy * mpm, dz);
        if (d < reach) near.push({ c: x, d });
      }
      near.sort((a, b) => a.d - b.d);
      if (near.length > CROSS_MAX) near.length = CROSS_MAX;
      if (!near.length) return;

      const [ox, oy] = mercOf(c.lng, c.lat);
      const b = (bearing * Math.PI) / 180;
      const right: [number, number] = [Math.cos(b), Math.sin(b)];
      const fwd: [number, number] = [Math.sin(b), -Math.cos(b)];
      const tilt = crossTilt(pitch);
      const main = args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>;
      const model = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ox, oy, 0, 1]);
      const mat = mul(main, model);
      let animating = false;
      let n = 0;
      const shown: (CrossOnScreen & { c: Cross; size: number; depth: number })[] = [];
      for (const { c: x, d } of near) {
        let size = crossSizeM(d, focal, reach);
        if (size <= 0) continue;
        if (!x.shown) x.shown = now;
        const age = now - x.shown;
        if (!reduced && age < CROSS_GROW_MS) {
          size *= growIn(age);
          animating = true;
        }
        let hover = 0;
        if (x === hovered) {
          hover = 1;
          const t = now - hoverAt;
          const pulse = !reduced && t < PULSE_MS;
          size *= 1.15 + (pulse ? 0.1 * Math.sin((t / PULSE_MS) * Math.PI * 4) : 0);
          if (pulse) animating = true;
        }
        const sm = size / mpm;
        const zm = (x.ground ?? 0) / mpm;
        const depth = footDepth(map, x, size);
        const k = n * STRIDE;
        inst[k] = x.mx - ox;
        inst[k + 1] = x.my - oy;
        inst[k + 2] = zm;
        inst[k + 3] = sm;
        inst[k + 4] = x.phase;
        inst[k + 5] = hover;
        inst[k + 6] = depth / mpm;
        n++;
        // screen post for picking (CSS px)
        const base = project(main, x.mx, x.my, zm, w, h);
        const top = project(
          main,
          x.mx + fwd[0] * Math.sin(tilt) * sm,
          x.my + fwd[1] * Math.sin(tilt) * sm,
          zm + Math.cos(tilt) * sm,
          w,
          h,
        );
        if (base && top)
          shown.push({
            i: n - 1,
            bx: base[0],
            by: base[1],
            tx: top[0],
            ty: top[1],
            dist: d,
            c: x,
            size,
            depth,
          });
      }
      onScreen = shown;
      crossStats.drawn = n;
      if (!n) return;

      g.useProgram(prog);
      g.uniformMatrix4fv(u.u_matrix, false, new Float32Array(mat));
      g.uniform2f(u.u_right, right[0], right[1]);
      g.uniform2f(u.u_fwd, fwd[0], fwd[1]);
      g.uniform1f(u.u_tilt, tilt);
      g.uniform1f(u.u_time, reduced ? 0 : (now % 1e6) / 1000);
      g.bindBuffer(g.ARRAY_BUFFER, instBuf);
      g.bufferSubData(g.ARRAY_BUFFER, 0, inst, 0, n * STRIDE);
      g.bindVertexArray(vao);
      g.enable(g.DEPTH_TEST);
      g.depthFunc(g.LEQUAL);
      g.depthMask(true);
      g.disable(g.BLEND);
      g.disable(g.CULL_FACE);
      g.drawElementsInstanced(g.TRIANGLES, count, g.UNSIGNED_SHORT, 0, n);
      g.bindVertexArray(null);
      if (hovered) placeTip();
      if (animating) map.triggerRepaint();
      crossStats.cpuMs = performance.now() - t0;
    },
  };
}

/** mercator point → CSS pixels (null behind the camera) */
function project(
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
): [number, number] | null {
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0) return null;
  return [((cx / cw + 1) / 2) * w, ((1 - cy / cw) / 2) * h];
}

/** Crosses drawn in the last frame: name and screen post (CSS px), for checks in the browser. */
export function crossesOnScreen(): {
  name: string;
  bx: number;
  by: number;
  tx: number;
  ty: number;
  lon: number;
  lat: number;
  ground: number | null;
  groundGuess: boolean;
  size: number;
  depth: number;
}[] {
  return onScreen.map((o) => ({
    name: o.c.s.name,
    bx: o.bx,
    by: o.by,
    tx: o.tx,
    ty: o.ty,
    lon: o.c.s.lon,
    lat: o.c.s.lat,
    ground: o.c.ground,
    groundGuess: o.c.groundGuess,
    size: o.size,
    depth: o.depth,
  }));
}

function crossAt(pt: { x: number; y: number }): Cross | null {
  // a cross behind a mountain is not drawn (depth test) and not clickable (DECISIONS Nr. 105)
  let list = onScreen;
  for (;;) {
    const hit = pickCross(list, pt.x, pt.y) as (CrossOnScreen & { c: Cross }) | null;
    if (!hit || !mapRef) return hit?.c ?? null;
    const at = [hit.c.s.lon, hit.c.s.lat] as [number, number];
    const seen =
      !hiddenByRelief(mapRef, at, { x: hit.tx, y: hit.ty }) ||
      !hiddenByRelief(mapRef, at, { x: hit.bx, y: hit.by });
    if (seen) return hit.c;
    list = list.filter((o) => o !== hit);
  }
}

/** A named summit point/label of the base map under the mouse (when no photo overlay owns it). */
function labelAt(map: MlMap, pt: maplibregl.Point): Summit | null {
  const layers = PEAK_LAYERS.filter(
    (l) => map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none",
  );
  if (!layers.length) return null;
  const f = map.queryRenderedFeatures(
    [
      [pt.x - 6, pt.y - 6],
      [pt.x + 6, pt.y + 6],
    ],
    { layers },
  )[0];
  if (!f) return null;
  return uniqueSummits([f as unknown as PeakFeature])[0] ?? null;
}

let labelsToo = false;

/** The summit whose 3D cross is under `pt` (also in the planner, where crosses are not clickable themselves). */
export function crossSummitAt(pt: { x: number; y: number }): Summit | null {
  return crossAt(pt)?.s ?? null;
}

/** True if a click here belongs to a summit cross (or, without photos, a summit label). */
export function summitHitAt(pt: maplibregl.Point): boolean {
  const map = mapRef;
  if (!map || ownMode.active) return false;
  if (isLookingAround()) return true;
  return !!crossAt(pt) || (labelsToo && !!labelAt(map, pt));
}

function placeTip(): void {
  if (!tip || !hovered) return;
  const s = onScreen.find((o) => o.c === hovered);
  if (!s) {
    tip.hidden = true;
    return;
  }
  tip.hidden = false;
  tip.style.transform = `translate(${Math.round(s.tx)}px, ${Math.round(s.ty) - 6}px) translate(-50%, -100%)`;
}

function setHover(map: MlMap, c: Cross | null): void {
  if (c === hovered) return;
  hovered = c;
  hoverAt = performance.now();
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "summit-tip";
    tip.setAttribute("aria-hidden", "true");
    tip.hidden = true;
    map.getContainer().append(tip);
  }
  if (c) {
    tip.replaceChildren();
    const b = document.createElement("strong");
    b.textContent = summitTitle(c.s);
    const s = document.createElement("span");
    s.textContent = "Klick: hinstellen und umschauen";
    tip.append(b, s);
  } else tip.hidden = true;
  map.triggerRepaint();
}

function targetOf(s: Summit): LookTarget {
  return { lon: s.lon, lat: s.lat, ele: s.ele, name: s.name };
}

/** Small info window on a summit label: name, height, source, „Hinstellen und umschauen“. */
function summitPopup(map: MlMap, s: Summit): void {
  popup?.remove();
  const box = document.createElement("div");
  box.className = "summit-info";
  const h = document.createElement("strong");
  h.textContent = summitTitle(s);
  const src = document.createElement("span");
  src.className = "summit-src";
  src.textContent = "Name und Höhe: swisstopo";
  // real cross recorded in OpenStreetMap (summit:cross=yes, DECISIONS Nr. 111)
  const cross = document.createElement("span");
  cross.className = "summit-src summit-cross";
  cross.hidden = true;
  void hasSummitCross(s.lon, s.lat, s.name).then((yes) => {
    cross.textContent = yes ? CROSS_TEXT : "";
    cross.hidden = !yes;
  });
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-primary";
  b.textContent = "Hinstellen und umschauen";
  b.addEventListener("click", () => {
    popup?.remove();
    onPick(targetOf(s));
  });
  // Gipfelbuch (DECISIONS Nr. 104): enter this summit with a date; dialog loaded on use
  const gb = document.createElement("button");
  gb.type = "button";
  gb.className = "btn";
  gb.textContent = "Im Gipfelbuch eintragen";
  gb.addEventListener(
    "click",
    () => void import("../gipfelbuch/quickadd").then((m) => m.openQuickAdd(s, gb)),
  );
  box.append(h, cross, src, b, gb);
  popup = new maplibregl.Popup({ maxWidth: "260px", offset: 10, className: "summit-popup" })
    .setLngLat([s.lon, s.lat])
    .setDOMContent(box)
    .addTo(map);
}

/**
 * Summit names stand right above the summit point and would hide the cross bar: from the zoom of
 * the crosses on they move up by the height of a cross (runtime change of the label layer of
 * map/overlays.ts, its own offset stays below that zoom).
 */
function liftPeakLabels(map: MlMap): void {
  const id = "ov-peak-label";
  if (!map.getLayer(id)) return;
  const orig = (map.getLayoutProperty(id, "text-offset") as unknown) ?? [0, 0];
  const low = Array.isArray(orig) && typeof orig[0] === "number" ? ["literal", orig] : orig;
  const lifted = (CROSS_PX + 6) / 13;
  map.setLayoutProperty(id, "text-offset", [
    "step",
    ["zoom"],
    low,
    CROSS_MIN_ZOOM,
    ["literal", [0, -lifted]],
  ] as unknown as maplibregl.DataDrivenPropertyValueSpecification<[number, number]>);
}

/**
 * Crosses on the map; `pick` starts the look-around from a summit. `labels`: a click on a
 * summit name opens the small info window (off when the photo overlay owns those clicks).
 */
export function attachSummitCrosses(
  map: MlMap,
  pick: (t: LookTarget) => void,
  opts: { labels: boolean },
): void {
  mapRef = map;
  onPick = pick;
  // dev server only: lets browser checks read what is drawn
  if (import.meta.env.DEV)
    (window as unknown as { __crosses: unknown }).__crosses = { crossStats, crossesOnScreen };
  labelsToo = opts.labels;
  let timer = 0;
  const later = () => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      refreshSummits(map);
    }, REFRESH_MS);
  };
  const add = () => {
    if (map.getLayer(CROSS_LAYER)) return;
    map.addLayer(layer(map), map.getLayer("ov-water-label") ? "ov-water-label" : undefined);
  };
  add();
  liftPeakLabels(map);
  refreshSummits(map);
  map.on("moveend", later);
  map.on("sourcedata", (e) => {
    if (e.sourceId === NAMES_SRC && e.tile) later();
  });
  map.on("terrain", () => {
    for (const c of crosses.values()) c.ground = null;
  });
  const canvas = map.getCanvas();
  map.on("mousemove", (e: MapMouseEvent) => {
    if (ownMode.active || isLookingAround()) return setHover(map, null);
    const c = crossAt(e.point);
    setHover(map, c);
    if (c || (labelsToo && labelAt(map, e.point))) canvas.style.cursor = "pointer";
  });
  map.getCanvas().addEventListener("mouseleave", () => setHover(map, null));
  map.on("click", (e: MapMouseEvent) => {
    if (ownMode.active || isLookingAround()) return;
    const c = crossAt(e.point);
    if (c) {
      setHover(map, null);
      popup?.remove();
      onPick(targetOf(c.s));
      return;
    }
    if (!labelsToo) return;
    const s = labelAt(map, e.point);
    if (s) summitPopup(map, s);
  });
}
