import type * as maplibregl from "maplibre-gl";
import {
  buildTileTrees,
  clearLine,
  crownMesh,
  EARTH_CIRC,
  FLOATS_PER_TREE,
  MASK_CODE,
  rasterizeRings,
  tilesAround,
  coverFor,
  toTreeTile,
  TREE_ZOOM,
  treeColors,
  treeRadiusM,
  AREA_KIND,
  BUCKETS,
  FAR_M,
  keepShare,
  NEAR_M,
  leafOn,
  MASK_AISLE,
  MASK_NONE,
  tileFade,
  TREE_RADIUS_MAX,
  type Pt,
  type TreeInstances,
} from "../logic/vegetation";
import { monthLook, sunPosition } from "../logic/landscape";
import { createVegStore } from "./vegtiles";

type MlMap = maplibregl.Map;

/**
 * 3D trees as one WebGL custom layer (DECISIONS Nr. 84): instanced crowns, one draw call per z14
 * tile, standing on the terrain as MapLibre draws it (height map of the rendered terrain on the GPU,
 * so no tree floats or sinks when the relief height changes with zoom). Only in 3D, from zoom 14,
 * within ≈ 1–2 km of the map centre; trees grow in from zoom 14 and shrink out at the edge of the
 * radius, so nothing pops. Positions only from swisstopo forest/wood areas and single trees.
 *
 * Nr. 90: height, canopy gaps, broadleaf share and summer colour from the prepared vegetation tiles
 * (LFI + SWISSIMAGE, `data/veg`); tiles are prepared out of sight from zoom 13 for the largest
 * radius (zooming in builds nothing), a new tile grows in over 0.7 s, far trees are thinned evenly
 * (random order in the buffer, wider crowns) and drawn with the simple mesh.
 */
export const TREES_LAYER = "trees-3d";
const SRC = "swissbase";
const MASK_N = 512;
/** height map of the terrain under the trees: 512² over ≤ 10 km ≈ 20 m, finer than the z12 DEM (26 m) */
const HM_SIZE = 512;
const MAX_TILES = 160;
/** ms per frame for building new tiles (the rest waits for the next frame) */
const BUILD_BUDGET_MS = 6;
/** tiles are prepared (not drawn) from this zoom, so they are ready when the trees appear at z14 – also on a fast zoom from far out (DECISIONS Nr. 94) */
const PREPARE_ZOOM = 12;
/** attribution of the vegetation data while the trees are shown */
const VEG_ATTR_SRC = "veg-attr";
const VEG_ATTRIBUTION =
  'Bäume: <a href="https://www.lfi.ch" target="_blank" rel="noopener">LFI</a> (BAFU/WSL), SWISSIMAGE © swisstopo';
/** typical crown radius (m) added to the aisles along paths and roads */
const CROWN_M = 3;

/** roads and paths keep an aisle through the forest (half width in m) */
const AISLE_M: Record<string, number> = {
  motorway: 14,
  trunk: 12,
  primary: 9,
  secondary: 8,
  tertiary: 6,
  minor: 5,
  service: 4,
  track: 3.5,
  path: 2.5,
  footway: 2.5,
  trail: 2,
  rail: 6,
};

interface TileEntry {
  x: number;
  y: number;
  inst: TreeInstances;
  buf: WebGLBuffer | null;
  used: number;
  /** time the tile was first drawn (ms), for the fade-in; 0 = not yet drawn */
  born: number;
}

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_mesh;     // t (0 base … 1 top), angle
layout(location=1) in vec2 a_pos;      // tile 0…1
layout(location=2) in float a_height;  // m
layout(location=3) in float a_seed;
layout(location=4) in float a_kind;    // 0 forest, 1 open, 2 scrub, 3 single
layout(location=5) in float a_mix;     // broadleaf share 0…1 (LFI), −1 = none
layout(location=6) in vec3 a_photo;    // SWISSIMAGE colour 0…1, r < 0 = none
uniform mat4 u_matrix;          // tile 0…1, z in m
uniform float u_m2tile;         // tile units per metre
uniform vec2 u_center;          // map centre in tile units
uniform float u_radius;         // m
uniform float u_tile_m;         // tile edge in m
uniform float u_grow;           // 0…1 zoom fade
uniform sampler2D u_hm;
uniform vec4 u_hm_map;          // uv = pos * zw + xy
uniform float u_exag;
uniform vec3 u_sun;
uniform vec3 u_conifer;
uniform vec3 u_broad;
uniform vec3 u_larch;
uniform float u_bare;
uniform float u_larch_bare;
uniform vec2 u_snow;
uniform float u_fade;           // 0…1 fade-in of a new tile
uniform float u_count;          // trees in the tile (thinning rank)
uniform float u_leafon;         // 0…1 summer photo colour valid for broadleaf/larch
out vec3 v_color;

float ss(float a, float b, float x) { return smoothstep(a, b, x); }
float heightAt(vec2 uv, out float ok) {
#ifdef HM_LINEAR
  // hardware bilinear filter (float textures filterable): one fetch instead of four
  vec4 a = texture(u_hm, uv);
  ok = a.a > 0.99 ? 1.0 : 0.0;
  return a.r;
#else
  vec2 p = uv * vec2(${HM_SIZE}.0) - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p);
  ivec2 hi = ivec2(${HM_SIZE - 1});
  vec4 a = texelFetch(u_hm, clamp(c, ivec2(0), hi), 0);
  vec4 b = texelFetch(u_hm, clamp(c + ivec2(1, 0), ivec2(0), hi), 0);
  vec4 d = texelFetch(u_hm, clamp(c + ivec2(0, 1), ivec2(0), hi), 0);
  vec4 e = texelFetch(u_hm, clamp(c + ivec2(1, 1), ivec2(0), hi), 0);
  ok = min(min(a.a, b.a), min(d.a, e.a));
  return mix(mix(a.r, b.r, f.x), mix(d.r, e.r, f.x), f.y);
#endif
}
void main() {
  vec2 uv = a_pos * u_hm_map.zw + u_hm_map.xy;
  float ok = 0.0;
  float ground = heightAt(vec2(uv.x, 1.0 - uv.y), ok);
  float dist = length(a_pos - u_center) * u_tile_m;
  // even thinning with distance (keepShare in vegetation.ts): trees past their rank shrink away
  float keep = 1.0 - 0.65 * ss(${NEAR_M}.0, ${FAR_M}.0, dist);
  float rank = (float(gl_InstanceID) + 0.5) / max(u_count, 1.0);
  float thin = ss(0.0, 0.06, keep - rank);
  float scale = u_grow * u_fade * thin * (1.0 - ss(0.75 * u_radius, u_radius, dist)) * step(0.5, ok)
    * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float widen = min(1.5, inversesqrt(max(keep, 0.4)));
  float elev = ground / max(u_exag, 0.01);
  // species: broadleaf share from the LFI mix map, else from the height belt (speciesShare in
  // vegetation.ts). The mix map counts larches as conifers (Engadine larch/stone-pine stands show
  // 3–8 % broadleaf), so the larch share among conifers stays a height-belt derivation (Nr. 90).
  float larchShare = 0.3 * ss(1300.0, 1800.0, elev) * (1.0 - 0.4 * ss(2200.0, 2500.0, elev));
  float broadShare = (1.0 - larchShare) * (0.55 - 0.5 * ss(700.0, 1500.0, elev));
  float larchOfCon = larchShare / max(1.0 - broadShare, 0.001);
  float sp = a_seed;
  int kind = int(a_kind + 0.5);
  bool scrub = kind == 2;
  bool broad = !scrub && sp < (a_mix >= 0.0 ? a_mix : broadShare);
  bool larch = !scrub && !broad && fract(sp * 37.17) < larchOfCon;
  bool fromData = a_mix >= 0.0;
  float H = a_height * (fromData ? 1.0 : 0.85 + 0.3 * fract(a_seed * 7.13));
  // crown shape: radius profile r(t), crown from base z0 to H
  float t = a_mesh.x;
  float r; float z0; float dr;
  if (scrub) {
    float q = 2.0 * t - 1.0; r = 0.75 * H * sqrt(max(0.0, 1.0 - q * q)) + 0.15 * H * (1.0 - t); z0 = 0.0;
    dr = -q;
  } else if (broad) {
    float q = 2.0 * t - 1.0; r = 0.36 * H * sqrt(max(0.0, 1.0 - q * q)); z0 = 0.3 * H;
    r *= mix(1.0, 0.72, u_bare); dr = -q;
  } else {
    float w = larch ? 0.17 : 0.22;
    r = w * H * pow(1.0 - t, 0.95) * (0.92 + 0.08 * sin(t * 18.0)); z0 = 0.08 * H;
    dr = -1.0;
  }
  r *= scale * widen; z0 *= scale;
  float zh = (z0 + (H * scale - z0) * t);
  vec2 dir = vec2(cos(a_mesh.y), sin(a_mesh.y));
  vec3 n = normalize(vec3(dir, 0.0) * 1.0 + vec3(0.0, 0.0, -dr * 0.6 + 0.35));
  vec2 pos = a_pos + dir * r * u_m2tile;
  gl_Position = u_matrix * vec4(pos, ground + zh, 1.0);
  // colour: species by month, bare broadleaf / larch in winter, snow above the snow line
  vec3 col = broad ? u_broad : larch ? u_larch : u_conifer;
  if (scrub) col = mix(u_conifer, u_broad, 0.5) * 1.1;
  // summer aerial colour of the cell (SWISSIMAGE, brightened like the map colours): conifers all
  // year, broadleaf and larch while green
  if (a_photo.r >= 0.0) {
    float w = (broad || larch || scrub) ? 0.55 * u_leafon : 0.5;
    col = mix(col, min(a_photo * 1.35, vec3(1.0)), w);
  }
  vec3 bareCol = vec3(0.5, 0.46, 0.42); // twigs from above: grey-brown, light
  if (broad) col = mix(col, bareCol, u_bare);
  if (larch) col = mix(col, bareCol * 1.1, u_larch_bare);
  col *= 0.86 + 0.28 * fract(a_seed * 13.7);
  float snow = ss(u_snow.x, u_snow.y, elev) * (broad ? 0.2 : 0.42) * ss(0.35, 0.95, n.z + 0.25 * t);
  float light = 0.5 + 0.55 * max(dot(n, u_sun), 0.0);
  float ao = mix(0.62, 1.0, t);
  v_color = mix(col * light * ao, vec3(0.93, 0.95, 0.97) * (0.75 + 0.25 * light), snow);
}`;

const FS = `#version 300 es
precision mediump float;
in vec3 v_color;
out vec4 fragColor;
void main() { fragColor = vec4(v_color, 1.0); }`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

/** 4×4 matrix product (column-major, Float64) */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const o = new Float64Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
  return o;
}

interface VtFeature {
  properties: Record<string, unknown>;
  tile?: { z: number; x: number; y: number };
  _vectorTileFeature?: { extent: number; type: number; loadGeometry(): Pt[][] };
}

export interface TreesHandle {
  setVisible(on: boolean): void;
  setMonth(month: number): void;
  /** tiles with trees built, trees drawn last frame (for the measurement) */
  stats(): { tiles: number; trees: number; drawn: number; triangles: number };
}

export function attachTrees(
  map: MlMap,
  opts: { beforeId?: string; visible?: boolean; month: number },
): TreesHandle {
  let visible = opts.visible ?? false;
  const veg = createVegStore(() => scheduleBuild());
  let month = opts.month;
  const cache = new Map<string, TileEntry>();
  const queue: [number, number][] = [];
  let frame = 0;
  let drawn = 0;
  let triangles = 0;
  let gl: WebGL2RenderingContext | null = null;
  let prog: WebGLProgram | null = null;
  let hmTex: WebGLTexture | null = null;
  let hmBounds: [number, number, number, number] | null = null;
  /** the height map is drawn again only when its area, the relief height or the terrain data change */
  let hmKey = "";
  let hmDirty = true;
  let supported = true;
  /** float textures filterable: the height map is sampled with one bilinear fetch */
  let linear = false;
  const meshes: { buf: WebGLBuffer; ibuf: WebGLBuffer; count: number }[] = [];
  const vaos: WebGLVertexArrayObject[] = [];
  const loc: Record<string, WebGLUniformLocation | null> = {};
  let wanted: [number, number][] = [];

  const on = () => visible && supported && !!map.getTerrain();
  const active = () => on() && map.getZoom() >= TREE_ZOOM;
  const preparing = () => on() && map.getZoom() >= PREPARE_ZOOM;

  /** forest mask + single trees of the z14 tiles that are loaded and still missing */
  function buildMissing(): void {
    if (!preparing()) return;
    const c = map.getCenter();
    const mx = (c.lng + 180) / 360;
    const s = Math.sin((c.lat * Math.PI) / 180);
    const my = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    // prepare for the largest radius: zooming in never needs a new tile
    wanted = tilesAround(mx, my, TREE_RADIUS_MAX);
    veg.want(wanted);
    const missing = new Set(
      wanted
        .filter(([x, y]) => !cache.has(`${x}/${y}`) && veg.get(x, y) !== undefined)
        .map(([x, y]) => `${x}/${y}`),
    );
    if (!missing.size) return;
    // features of all loaded tiles from z13 on, by source tile
    const bySrc = new Map<string, Src>();
    const collect = (sourceLayer: string, key: "area" | "pts" | "lines") => {
      for (const f of map.querySourceFeatures(SRC, { sourceLayer }) as unknown as VtFeature[]) {
        const t = f.tile;
        if (!t || t.z < TREE_ZOOM - 1) continue;
        const id = `${t.z}/${t.x}/${t.y}`;
        let e = bySrc.get(id);
        if (!e) bySrc.set(id, (e = { z: t.z, x: t.x, y: t.y, area: [], pts: [], lines: [] }));
        e[key].push(f);
      }
    };
    collect("landcover", "area");
    collect("landcover_pt", "pts");
    collect("transportation", "lines");
    const loaded = new Set(bySrc.keys());
    for (const k of missing) {
      if (pending.has(k)) continue;
      const [x, y] = k.split("/").map(Number);
      const cover = coverFor(x, y, loaded);
      if (!cover) continue;
      pending.set(
        k,
        cover.map((id) => bySrc.get(id)!),
      );
      queue.push([x, y]);
    }
    if (queue.length) map.triggerRepaint();
  }
  interface Src {
    z: number;
    x: number;
    y: number;
    area: VtFeature[];
    pts: VtFeature[];
    lines: VtFeature[];
  }
  const pending = new Map<string, Src[]>();

  function buildOne(x: number, y: number): void {
    const k = `${x}/${y}`;
    const e = pending.get(k);
    pending.delete(k);
    if (!e || !gl) return;
    const mask = new Uint8Array(MASK_N * MASK_N);
    const tileM =
      (EARTH_CIRC *
        Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** TREE_ZOOM))))) /
      2 ** TREE_ZOOM;
    const singles: Pt[] = [];
    for (const src of e) {
      const geom = (f: VtFeature) =>
        f
          ._vectorTileFeature!.loadGeometry()
          .map((r) =>
            r.map((p) => toTreeTile(p, src.z, src.x, src.y, f._vectorTileFeature!.extent, x, y)),
          );
      for (const f of src.area) {
        const kind = AREA_KIND[String(f.properties.subclass)];
        if (!kind || f._vectorTileFeature?.type !== 3) continue;
        rasterizeRings(mask, MASK_N, geom(f), 4096, MASK_CODE[kind]);
      }
      for (const f of src.lines) {
        // signed hiking trails get a wider lane, so the route stays visible from above
        const half = f.properties.sac_scale
          ? Math.max(5, AISLE_M[String(f.properties.class)] ?? 0)
          : AISLE_M[String(f.properties.class)];
        if (!half || f._vectorTileFeature?.type !== 2 || f.properties.brunnel === "tunnel")
          continue;
        // aisle plus a crown radius, so the path stays visible between the trees
        const cells = ((half + CROWN_M) / tileM) * MASK_N;
        for (const line of geom(f)) clearLine(mask, MASK_N, line, 4096, cells, MASK_AISLE);
      }
      for (const f of src.pts) {
        if (f.properties.class !== "tree" || !f._vectorTileFeature) continue;
        for (const ring of geom(f)) for (const p of ring) singles.push(p);
      }
    }
    // a swisstopo single tree takes its spot: no second tree from the height model next to it
    const spot = (6 / tileM) * MASK_N;
    for (const p of singles) {
      const cx = (p.x / 4096) * MASK_N;
      const cy = (p.y / 4096) * MASK_N;
      for (let j = Math.floor(cy - spot); j <= Math.ceil(cy + spot); j++)
        for (let i = Math.floor(cx - spot); i <= Math.ceil(cx + spot); i++)
          if (i >= 0 && j >= 0 && i < MASK_N && j < MASK_N && mask[j * MASK_N + i] === MASK_NONE)
            mask[j * MASK_N + i] = MASK_AISLE;
    }
    const extent = 4096;
    const inst = buildTileTrees(x, y, mask, MASK_N, singles, extent, veg.get(x, y) ?? null);
    const entry: TileEntry = {
      x,
      y,
      inst,
      buf: null,
      used: frame,
      born: 0,
    };
    if (inst.count) {
      entry.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buf);
      gl.bufferData(gl.ARRAY_BUFFER, inst.data, gl.STATIC_DRAW);
    }
    cache.set(k, entry);
    evict();
  }

  /** one vertex array per crown mesh; the tree attributes are pointed at a square per draw */
  function makeVao(g: WebGL2RenderingContext, mesh: number): WebGLVertexArrayObject {
    const vao = g.createVertexArray()!;
    g.bindVertexArray(vao);
    g.bindBuffer(g.ARRAY_BUFFER, meshes[mesh].buf);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 8, 0);
    for (let i = 1; i <= 6; i++) {
      g.enableVertexAttribArray(i);
      g.vertexAttribDivisor(i, 1);
    }
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, meshes[mesh].ibuf);
    g.bindVertexArray(null);
    return vao;
  }

  /** tree attributes from tree `first` of the tile buffer on */
  function pointTrees(g: WebGL2RenderingContext, buf: WebGLBuffer, first: number): void {
    g.bindBuffer(g.ARRAY_BUFFER, buf);
    const stride = FLOATS_PER_TREE * 4;
    const base = first * stride;
    const attr = (i: number, size: number, off: number) =>
      g.vertexAttribPointer(i, size, g.FLOAT, false, stride, base + off * 4);
    attr(1, 2, 0);
    attr(2, 1, 2);
    attr(3, 1, 3);
    attr(4, 1, 4);
    attr(5, 1, 5);
    attr(6, 3, 6);
  }

  function evict(): void {
    if (cache.size <= MAX_TILES || !gl) return;
    const old = [...cache.entries()].sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of old.slice(0, cache.size - MAX_TILES)) {
      if (e.buf) gl.deleteBuffer(e.buf);
      cache.delete(k);
    }
  }

  let buildTimer = 0;
  const scheduleBuild = () => {
    if (buildTimer || !preparing()) return;
    buildTimer = window.setTimeout(() => {
      buildTimer = 0;
      buildMissing();
    }, 120);
  };

  const layer: maplibregl.CustomLayerInterface = {
    id: TREES_LAYER,
    type: "custom",
    renderingMode: "3d",
    onAdd(_m, g) {
      gl = g;
      if (!g.getExtension("EXT_color_buffer_float")) {
        supported = false;
        return;
      }
      try {
        const p = g.createProgram()!;
        linear = !!g.getExtension("OES_texture_float_linear");
        const vs = linear
          ? VS.replace("precision highp float;", "precision highp float;\n#define HM_LINEAR")
          : VS;
        g.attachShader(p, compile(g, g.VERTEX_SHADER, vs));
        g.attachShader(p, compile(g, g.FRAGMENT_SHADER, FS));
        g.linkProgram(p);
        if (!g.getProgramParameter(p, g.LINK_STATUS))
          throw new Error(g.getProgramInfoLog(p) ?? "link");
        prog = p;
      } catch (err) {
        console.warn("Bäume in 3D nicht verfügbar:", err);
        supported = false;
        return;
      }
      for (const name of [
        "u_matrix",
        "u_m2tile",
        "u_center",
        "u_radius",
        "u_tile_m",
        "u_grow",
        "u_hm",
        "u_hm_map",
        "u_exag",
        "u_sun",
        "u_conifer",
        "u_broad",
        "u_larch",
        "u_bare",
        "u_larch_bare",
        "u_snow",
        "u_fade",
        "u_count",
        "u_leafon",
      ])
        loc[name] = g.getUniformLocation(prog, name);
      // near (≤ NEAR_M): 6 sides, 5 rings (54 triangles); far: 4 sides, 2 rings (12 triangles)
      for (const [sides, rings] of [
        [6, [0, 0.2, 0.45, 0.7, 0.88]],
        [4, [0, 0.5]],
      ] as [number, number[]][]) {
        const m = crownMesh(sides, rings);
        const buf = g.createBuffer()!;
        g.bindBuffer(g.ARRAY_BUFFER, buf);
        g.bufferData(g.ARRAY_BUFFER, m.verts, g.STATIC_DRAW);
        const ibuf = g.createBuffer()!;
        g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
        g.bufferData(g.ELEMENT_ARRAY_BUFFER, m.index, g.STATIC_DRAW);
        meshes.push({ buf, ibuf, count: m.index.length });
      }
      vaos.push(makeVao(g, 0), makeVao(g, 1));
      hmTex = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, hmTex);
      g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, HM_SIZE, HM_SIZE);
      const filter = linear ? g.LINEAR : g.NEAREST;
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filter);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    },
    onRemove(_m, g) {
      for (const e of cache.values()) {
        if (e.buf) g.deleteBuffer(e.buf);
      }
      for (const v of vaos) g.deleteVertexArray(v);
      cache.clear();
      for (const m of meshes) {
        g.deleteBuffer(m.buf);
        g.deleteBuffer(m.ibuf);
      }
      if (hmTex) g.deleteTexture(hmTex);
      if (prog) g.deleteProgram(prog);
    },
    prerender(g, args) {
      frame++;
      drawn = 0;
      triangles = 0;
      if (!preparing() || !hmTex) return;
      // build queued tiles within the frame budget (also below z14, out of sight)
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < BUILD_BUDGET_MS) {
        const [x, y] = queue.shift()!;
        buildOne(x, y);
      }
      if (queue.length) map.triggerRepaint();
      if (!active()) return;
      const tiles = drawList();
      if (!tiles.length || !args.renderTerrainHeightMap) {
        hmBounds = null;
        hmKey = "";
        return;
      }
      // area of all prepared tiles (largest radius): stays the same while zooming in and out
      const n = 2 ** TREE_ZOOM;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const [tx, ty] of wanted.length ? wanted : tiles.map((e) => [e.x, e.y])) {
        x0 = Math.min(x0, tx);
        y0 = Math.min(y0, ty);
        x1 = Math.max(x1, tx + 1);
        y1 = Math.max(y1, ty + 1);
      }
      for (const e of tiles) {
        x0 = Math.min(x0, e.x);
        y0 = Math.min(y0, e.y);
        x1 = Math.max(x1, e.x + 1);
        y1 = Math.max(y1, e.y + 1);
      }
      const terrain = (map as unknown as { terrain?: { exaggeration?: number } }).terrain;
      const key = `${x0}/${y0}/${x1}/${y1}/${terrain?.exaggeration ?? 1}`;
      if (key === hmKey && !hmDirty) return;
      hmKey = key;
      hmDirty = false;
      hmBounds = [x0 / n, y0 / n, x1 / n, y1 / n];
      args.renderTerrainHeightMap({
        texture: hmTex,
        width: HM_SIZE,
        height: HM_SIZE,
        bounds: hmBounds,
      });
      g.bindFramebuffer(g.FRAMEBUFFER, null);
    },
    render(g, args) {
      if (!active() || !prog || !hmBounds || !hmTex) return;
      const now = performance.now();
      let fading = false;
      const zoom = map.getZoom();
      const radius = treeRadiusM(zoom);
      const n = 2 ** TREE_ZOOM;
      const c = map.getCenter();
      const latR = (c.lat * Math.PI) / 180;
      const mPerMerc = EARTH_CIRC * Math.cos(latR);
      const tileM = mPerMerc / n;
      const s = Math.sin(latR);
      const cx = ((c.lng + 180) / 360) * n;
      const cy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
      const main = args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>;
      const terrain = (map as unknown as { terrain?: { exaggeration?: number } }).terrain;
      const exag = terrain?.exaggeration ?? 1;
      const look = monthLook(month);
      const col = treeColors(month);
      const sun = sunPosition(month);
      const az = (sun.azimuth * Math.PI) / 180;
      const alt = (Math.max(12, sun.altitude) * Math.PI) / 180;
      // mercator: x east, y south
      const sunV = [Math.sin(az) * Math.cos(alt), -Math.cos(az) * Math.cos(alt), Math.sin(alt)];
      g.useProgram(prog);
      g.enable(g.DEPTH_TEST);
      g.depthFunc(g.LEQUAL);
      g.depthMask(true);
      g.disable(g.BLEND);
      g.disable(g.CULL_FACE);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, hmTex);
      g.uniform1i(loc.u_hm, 0);
      g.uniform1f(loc.u_m2tile, 1 / tileM);
      g.uniform1f(loc.u_radius, radius);
      g.uniform1f(loc.u_tile_m, tileM);
      g.uniform1f(loc.u_grow, Math.max(0, Math.min(1, (zoom - TREE_ZOOM) / 0.4)));
      g.uniform1f(loc.u_exag, exag);
      g.uniform3f(loc.u_sun, sunV[0], sunV[1], sunV[2]);
      g.uniform3fv(loc.u_conifer, col.conifer);
      g.uniform3fv(loc.u_broad, col.broadleaf);
      g.uniform3fv(loc.u_larch, col.larch);
      g.uniform1f(loc.u_bare, col.bare);
      g.uniform1f(loc.u_larch_bare, col.larchBare);
      g.uniform2f(loc.u_snow, look.snow0, look.snow1);
      g.uniform1f(loc.u_leafon, leafOn(month));
      const [bx0, by0, bx1, by1] = hmBounds;
      // collect the visible squares of all tiles, then draw them near to far: the near crowns
      // fill the depth buffer first, hidden far crowns are rejected before shading
      const items: { e: TileEntry; mat: Float64Array; fade: number; q: number; d: number }[] = [];
      for (const e of drawList()) {
        const { x, y } = e;
        e.used = frame;
        if (!e.born) e.born = now;
        const fade = tileFade(now - e.born);
        if (fade < 1) fading = true;
        // tile 0…1 → mercator, z metres → mercator units
        const local = new Float64Array([
          1 / n,
          0,
          0,
          0,
          0,
          1 / n,
          0,
          0,
          0,
          0,
          1 / mPerMerc,
          0,
          x / n,
          y / n,
          0,
          1,
        ]);
        const mat = mul(main, local);
        // per square of the tile: skip it outside the view or the radius
        for (let q = 0; q < BUCKETS * BUCKETS; q++) {
          if (e.inst.buckets[q + 1] === e.inst.buckets[q]) continue;
          const u0 = (q % BUCKETS) / BUCKETS;
          const v0 = Math.floor(q / BUCKETS) / BUCKETS;
          const nx = Math.max(x + u0, Math.min(x + u0 + 1 / BUCKETS, cx));
          const ny = Math.max(y + v0, Math.min(y + v0 + 1 / BUCKETS, cy));
          const d = Math.hypot(nx - cx, ny - cy) * tileM;
          if (d > radius || outsideView(mat, u0, v0, u0 + 1 / BUCKETS, v0 + 1 / BUCKETS)) continue;
          items.push({ e, mat, fade, q, d });
        }
      }
      items.sort((a, b) => a.d - b.d);
      let current: TileEntry | null = null;
      for (const { e, mat, fade, q, d } of items) {
        if (e !== current) {
          current = e;
          const { x, y } = e;
          g.uniform1f(loc.u_fade, fade);
          g.uniformMatrix4fv(loc.u_matrix, false, new Float32Array(mat));
          g.uniform2f(loc.u_center, cx - x, cy - y);
          g.uniform4f(
            loc.u_hm_map,
            (x / n - bx0) / (bx1 - bx0),
            (y / n - by0) / (by1 - by0),
            1 / n / (bx1 - bx0),
            1 / n / (by1 - by0),
          );
        }
        // near squares: detailed crowns, all trees; far ones: simple crowns, thinned prefix
        const first = e.inst.buckets[q];
        const all = e.inst.buckets[q + 1] - first;
        const count = Math.min(all, Math.ceil(Math.min(1, keepShare(d) + 0.06) * all));
        const far = d > NEAR_M ? 1 : 0;
        g.bindVertexArray(vaos[far]);
        pointTrees(g, e.buf!, first);
        g.uniform1f(loc.u_count, all);
        g.drawElementsInstanced(g.TRIANGLES, meshes[far].count, g.UNSIGNED_SHORT, 0, count);
        drawn += count;
        triangles += (count * meshes[far].count) / 3;
      }
      g.bindVertexArray(null);
      if (fading) map.triggerRepaint();
    },
  };

  /**
   * Square (u0, v0)–(u1, v1) of a tile entirely outside the view? Tested with its corners at 0 m and
   * 4800 m (any height in Switzerland): all eight on the far side of one clip plane.
   */
  function outsideView(m: Float64Array, u0: number, v0: number, u1: number, v1: number): boolean {
    let out = 0b11111;
    for (const u of [u0, u1])
      for (const v of [v0, v1])
        for (const z of [0, 4800]) {
          const cxp = m[0] * u + m[4] * v + m[8] * z + m[12];
          const cyp = m[1] * u + m[5] * v + m[9] * z + m[13];
          const cw = m[3] * u + m[7] * v + m[11] * z + m[15];
          let f = 0;
          if (cxp < -cw) f |= 1;
          if (cxp > cw) f |= 2;
          if (cyp < -cw) f |= 4;
          if (cyp > cw) f |= 8;
          if (cw <= 0) f |= 16;
          out &= f;
          if (!out) return false;
        }
    return out !== 0;
  }

  /** built tiles with trees within the drawing radius of the current zoom */
  function drawList(): TileEntry[] {
    const c = map.getCenter();
    const mx = (c.lng + 180) / 360;
    const s = Math.sin((c.lat * Math.PI) / 180);
    const my = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    return tilesAround(mx, my, treeRadiusM(map.getZoom()))
      .map(([x, y]) => cache.get(`${x}/${y}`))
      .filter((e): e is TileEntry => !!e?.inst.count);
  }

  // attribution of the LFI and SWISSIMAGE data while the trees are on
  const syncAttribution = () => {
    if (!map.getSource(VEG_ATTR_SRC))
      map.addSource(VEG_ATTR_SRC, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        attribution: VEG_ATTRIBUTION,
      });
    if (!map.getLayer(VEG_ATTR_SRC))
      map.addLayer({ id: VEG_ATTR_SRC, type: "circle", source: VEG_ATTR_SRC });
    map.setLayoutProperty(VEG_ATTR_SRC, "visibility", visible ? "visible" : "none");
  };

  const onMove = () => scheduleBuild();
  map.on("moveend", onMove);
  map.on("idle", onMove);
  map.on("sourcedata", (e) => {
    const id = (e as { sourceId?: string }).sourceId;
    if (!(e as { tile?: unknown }).tile) return;
    if (id === SRC) scheduleBuild();
    // new terrain data: draw the height map under the trees again
    if (id && id === map.getTerrain()?.source) hmDirty = true;
  });
  if (!map.getLayer(TREES_LAYER))
    map.addLayer(layer, opts.beforeId && map.getLayer(opts.beforeId) ? opts.beforeId : undefined);
  syncAttribution();

  return {
    setVisible(on) {
      visible = on;
      syncAttribution();
      if (on) scheduleBuild();
      map.triggerRepaint();
    },
    setMonth(m) {
      if (m === month) return;
      month = m;
      map.triggerRepaint();
    },
    stats: () => ({
      tiles: cache.size,
      trees: [...cache.values()].reduce((a, e) => a + e.inst.count, 0),
      drawn,
      triangles,
    }),
  };
}
