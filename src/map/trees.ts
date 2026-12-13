import type * as maplibregl from "maplibre-gl";
import {
  branchFrame,
  buildTreeMask,
  buildTreesSteps,
  cameraOf,
  countBelow,
  EARTH_CIRC,
  FAR_END_M,
  FAR_FADE_M,
  FLOATS_PER_TREE,
  fullDensityM,
  keepAt,
  leafOn,
  LEVEL_BUCKETS,
  LEVEL_CAP,
  levelReachM,
  tileFade,
  TREE_LAYERS,
  TREE_LEVELS,
  TREE_ZOOM,
  treeColors,
  treeMesh,
  tilesAroundZ,
  vegLookup,
  vegLookupAbove,
  zoomedCamera,
  type CamPos,
  type SrcFeature,
  type SrcTile,
  type TreeInstances,
  type TreeLevel,
} from "../logic/vegetation";
import { gunzipMaybe, readMvt } from "../logic/mvt";
import { monthLook, sunPosition } from "../logic/landscape";
import { BASE_VT_URL, getTile, RELIEF_VT_URL } from "./tilecache";
import { createVegStore } from "./vegtiles";

type MlMap = maplibregl.Map;

/**
 * 3D trees as one WebGL custom layer (DECISIONS Nr. 84, 90, 97), standing on the terrain as
 * MapLibre draws it (height map of the rendered terrain on the GPU). Positions only from swisstopo
 * forest/wood areas, single trees and the LFI stands (Nr. 90); never in water or on buildings.
 *
 * Nr. 97 – to the horizon, nothing pops:
 * - Detail follows the distance to the camera, not the zoom: all trees up to the distance where
 *   they stand ≈ 4 px apart on screen, then thinned to that screen density (remaining crowns
 *   wider) up to 14 km. Big on screen: 3D crown with trunk (broadleaf irregular with lobes,
 *   conifer tiered); small: a shaded impostor (one point sprite per tree). Winter: bare branch
 *   frames for broadleaf trees and larches nearby, a light twig haze further away.
 * - Tiles on three zooms hold the same trees: z14 all, z13 and z12 only a prefix of each square
 *   (thinning key below the cap). The coarse level is used where its prefix is all that is drawn
 *   anyway, so a level switch changes nothing on screen; a new tile only adds its extra trees,
 *   fading them in.
 * - Tiles are built ahead (also for the view zoomed in and out) from the vector tiles of the local
 *   tile store, out of sight, a few milliseconds per frame.
 */
export const TREES_LAYER = "trees-3d";
const MASK_N = 512;
/** height maps of the terrain under the trees (near: z14 tiles; far: z12/z13 tiles) */
const HM_SIZE = 1024;
/** grid (tile zoom) the height map areas snap to: near, far */
const HM_GRID_Z = [12, 11];
const MAX_TILES: Record<TreeLevel, number> = { 12: 48, 13: 96, 14: 160 };
/** ms per frame for building trees (the rest waits for the next frame) */
const BUILD_BUDGET_MS = 6;
/** vector tiles fetched at the same time */
const MAX_FETCH = 6;
/** zoom from which tiles are prepared (invisibly) */
const PREPARE_ZOOM = 11;
/** zoom steps the preparation looks ahead (in and out) */
const AHEAD_STEPS = [0, -0.6, 0.5, 1, 1.5, 2, 3];
/** crown → impostor between these tree heights on screen (px, per tree inside the band) */
const SPRITE_PX: [number, number] = [14, 20];
/** detailed crowns from this tree height on screen (px) */
const DETAIL_PX = 40;
/** bare branch frames from this tree height on screen (px) */
const BRANCH_PX = 46;
/**
 * Most trees per frame drawn as 3D crowns / with fine crowns / with branch frames. Over the budget
 * the size thresholds rise for this view (near trees keep their crowns, the rest become impostors),
 * so a close view over dense forest costs no more than a far one.
 */
const MESH_BUDGET = 9000;
const DETAIL_BUDGET = 3000;
const BRANCH_BUDGET = 3000;
/** smallest square size (px) such that the squares at least that big hold at most `budget` trees */
function budgetCut(
  sq: { px: number; count: number; mesh: boolean }[],
  minPx: number,
  budget: number,
): number {
  const big = sq.filter((s) => s.mesh && s.px >= minPx).sort((a, b) => b.px - a.px);
  let acc = 0;
  for (const s of big) {
    acc += s.count;
    if (acc > budget) return Math.max(minPx, s.px * 1.0001);
  }
  return minPx;
}
/** height map redrawn at most this often while terrain tiles arrive (ms) */
const HM_MIN_MS = 300;
/** attribution of the vegetation data while the trees are shown */
const VEG_ATTR_SRC = "veg-attr";
const VEG_ATTRIBUTION =
  'Bäume: <a href="https://www.lfi.ch" target="_blank" rel="noopener">LFI</a> (BAFU/WSL), SWISSIMAGE © swisstopo';

interface Entry {
  z: TreeLevel;
  x: number;
  y: number;
  inst: TreeInstances;
  buf: WebGLBuffer | null;
  /** point sprites: the tree buffer as plain vertex attributes */
  vao: WebGLVertexArrayObject | null;
  /** typical tree height per square (m, 75th percentile): picks crowns or impostors per square */
  typH: Float32Array;
  used: number;
  /** time the tile was first drawn (ms), for the fade-in; 0 = not yet drawn */
  born: number;
}

/* ---------------- shaders ---------------- */

const COMMON = `
layout(location=1) in vec2 a_pos;      // tile 0…1
layout(location=2) in float a_height;  // m
layout(location=3) in float a_seed;
layout(location=4) in float a_kind;    // 0 forest, 1 open, 2 scrub, 3 single
layout(location=5) in float a_mix;     // broadleaf share 0…1 (LFI), −1 = none
layout(location=6) in vec3 a_photo;    // SWISSIMAGE colour 0…1, r < 0 = none
layout(location=7) in float a_key;     // thinning key 0…1
layout(location=8) in float a_room;    // largest crown radius (m): water, buildings
uniform mat4 u_matrix;          // tile 0…1, z in m
uniform float u_tile_m;         // tile edge in m
uniform vec3 u_cam;             // camera: tile units x, y; metres z
uniform float u_d1;             // all trees up to this distance (m)
uniform vec2 u_dfar;            // fade-out range (m)
uniform float u_base;           // share the coarser level already shows (no fade-in)
uniform float u_fade;           // 0…1 fade-in of a new tile
uniform float u_focal;          // px per m at 1 m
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
uniform float u_leafon;
uniform vec4 u_fog;             // near, far (px), ground blend, opacity
uniform vec3 u_fog_col;         // linear
uniform vec3 u_hor_col;         // linear
uniform float u_hor_blend;

float ss(float a, float b, float x) { return smoothstep(a, b, x); }
float heightAt(vec2 uv, out float ok) {
#ifdef HM_LINEAR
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

// one tree: where, how far, whether drawn, species, colour
struct Tree {
  float ground; float elev; float D; float keep; float show; float widen;
  float H; float hpx; int sp; vec3 col; float snow;
};
// sp: 0 conifer, 1 broadleaf, 2 larch, 3 bush
Tree tree() {
  Tree t;
  vec2 uv = a_pos * u_hm_map.zw + u_hm_map.xy;
  float ok = 0.0;
  t.ground = heightAt(vec2(uv.x, 1.0 - uv.y), ok);
  ok *= step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  t.elev = t.ground / max(u_exag, 0.01);
  bool fromData = a_mix >= 0.0;
  t.H = a_height * (fromData ? 1.0 : 0.85 + 0.3 * fract(a_seed * 7.13));
  vec3 rel = vec3((a_pos - u_cam.xy) * u_tile_m, t.ground + 0.5 * t.H - u_cam.z);
  t.D = max(length(rel), 1.0);
  float k = min(1.0, (u_d1 / t.D) * (u_d1 / t.D)) * (1.0 - ss(u_dfar.x, u_dfar.y, t.D));
  t.keep = k;
  float keepEff = min(k, u_base) + max(k - u_base, 0.0) * u_fade;
  t.show = ss(0.0, 0.03, keepEff - a_key) * step(0.5, ok);
  t.widen = clamp(inversesqrt(max(k, 0.01)), 1.0, 1.8);
  t.hpx = t.H * u_focal / t.D;
  // species: broadleaf share from the LFI mix map, else from the height belt (speciesShare in
  // vegetation.ts); larches among the conifers from the height belt (Nr. 90)
  float e = t.elev;
  float larchShare = 0.3 * ss(1300.0, 1800.0, e) * (1.0 - 0.4 * ss(2200.0, 2500.0, e));
  float broadShare = (1.0 - larchShare) * (0.55 - 0.5 * ss(700.0, 1500.0, e));
  float larchOfCon = larchShare / max(1.0 - broadShare, 0.001);
  int kind = int(a_kind + 0.5);
  if (kind == 4) t.sp = 4;
  else if (kind == 2) t.sp = 3;
  else if (a_seed < (fromData ? a_mix : broadShare)) t.sp = 1;
  else if (fract(a_seed * 37.17) < larchOfCon) t.sp = 2;
  else t.sp = 0;
  vec3 col = t.sp == 1 ? u_broad : t.sp == 2 ? u_larch : u_conifer;
  if (t.sp == 3) col = mix(u_conifer, u_broad, 0.5) * 1.1;
  // summer aerial colour of the cell (SWISSIMAGE, brightened like the map colours): conifers all
  // year, broadleaf and larch while green
  if (a_photo.r >= 0.0) {
    float w = t.sp == 0 ? 0.5 : 0.55 * u_leafon;
    col = mix(col, min(a_photo * 1.35, vec3(1.0)), w);
  }
  vec3 bareCol = vec3(0.47, 0.43, 0.40); // twigs: grey-brown
  if (t.sp == 1) col = mix(col, bareCol, u_bare);
  if (t.sp == 2) col = mix(col, bareCol * 1.08, u_larch_bare);
  t.snow = ss(u_snow.x, u_snow.y, e);
  if (t.sp == 4) {
    // rock block: grey, colder higher up, a lichen tint lower down; half buried in snow
    col = mix(vec3(0.50, 0.49, 0.46), vec3(0.58, 0.58, 0.57), ss(1800.0, 3000.0, e));
    col = mix(col, vec3(0.47, 0.49, 0.41), 0.3 * (1.0 - ss(2000.0, 2600.0, e)));
    t.H *= 1.0 - 0.5 * t.snow;
  }
  t.col = col * (0.86 + 0.28 * fract(a_seed * 13.7));
  return t;
}
// MapLibre's ground fog (fog pass of the terrain), for a clip-space w: rgb colour, a amount
vec4 fogOf(float w) {
  float n = u_fog.x; float f = u_fog.y;
  float depth = f / (f - n) * (1.0 - n / max(w, 1e-3));
  if (depth <= u_fog.z || u_fog.w <= 0.0) return vec4(0.0);
  float b = u_hor_blend < 1.0 ? ss(u_hor_blend, 1.0, depth) : 0.0;
  vec3 c = pow(mix(u_fog_col, u_hor_col, b), vec3(1.0 / 2.2));
  float a = clamp((depth - u_fog.z) / (1.0 - u_fog.z), 0.0, 1.0);
  return vec4(c, a * a * u_fog.w);
}
`;

/** 3D crowns with trunk (near) – one instance per tree */
const VS_MESH = `
layout(location=0) in vec3 a_mesh;     // t, angle, part (0 crown, 1 trunk, 2 bottom centre)
uniform vec2 u_band;                   // crown ↔ impostor band (px)
out vec3 v_color;
out vec3 v_lp;
out float v_holes;
out vec4 v_fog;
out float v_block;
out float v_snow;
void main() {
  Tree tr = tree();
  float thr = mix(u_band.x, u_band.y, fract(a_key * 71.3));
  float scale = tr.show * step(thr, tr.hpx);
  if (scale < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float H = tr.H;
  float sd = a_seed;
  float t = a_mesh.x;
  int part = int(a_mesh.z + 0.5);
  float th = a_mesh.y + sd * 6.2832;
  vec2 dir = vec2(cos(th), sin(th));
  float r = 0.0; float z = 0.0; float ao = 1.0; float holes = 0.0;
  vec3 n = vec3(dir, 0.0);
  vec3 col = tr.col;
  vec2 lean = vec2(0.0);
  int sp = tr.sp;
  if (part == 1) {
    // trunk: short and visible below the crown; on bare trees up into the crown
    float top = sp == 1 ? mix(0.34, 0.62, u_bare) * H : sp == 2 ? mix(0.25, 0.95, u_larch_bare) * H : 0.22 * H;
    float rt = H * (sp == 1 ? 0.03 : 0.022) * (1.0 - 0.4 * t);
    if (sp == 3) rt = 0.0;
    r = rt; z = mix(-0.8, top, t);
    col = vec3(0.30, 0.25, 0.21) * (0.9 + 0.2 * fract(sd * 3.3));
    ao = 0.8;
  } else {
    float tt = part == 2 ? 0.0 : t;
    float q = 2.0 * tt - 1.0;
    if (sp == 4) {
      // rock block: wide foot, rounded top, angular sides (lit per facet in the fragment shader)
      float w = H * 0.62 * (0.8 + 0.4 * fract(sd * 3.1));
      r = w * (1.0 - 0.85 * pow(tt, 2.2))
        * (1.0 + 0.22 * sin(3.0 * th + sd * 13.0) + 0.12 * sin(5.0 * th + sd * 7.0 + tt * 3.0));
      if (part == 2) r = 0.0;
      z = mix(-0.25 * H, H, tt);
      n = normalize(vec3(dir, 0.8));
      ao = mix(0.75, 1.0, tt);
    } else if (sp == 1 || sp == 3) {
      // broadleaf crown: broad oval, set low, lobed (several sub-crowns), each tree its own
      // width, stretch, lean and turn; bushes the same, low on the ground
      float z0 = sp == 3 ? 0.0 : H * (0.16 + 0.14 * fract(sd * 5.31));
      float w = H * (sp == 3 ? 0.55 + 0.2 * fract(sd * 3.71) : 0.30 + 0.14 * fract(sd * 3.71));
      float prof = pow(max(sin(3.14159 * (0.12 + 0.88 * tt)), 0.0), 0.62);
      float lob = 1.0
        + 0.20 * sin(2.0 * th + sd * 17.0) * (0.55 + 0.45 * sin(tt * 3.1))
        + 0.13 * sin(3.0 * th + tt * 4.0 + sd * 29.0)
        + 0.07 * sin(5.0 * th - tt * 7.0 + sd * 5.0);
      float stretch = 1.0 + 0.16 * cos(2.0 * (a_mesh.y - sd * 40.0));
      r = w * prof * lob * stretch * mix(1.0, 0.88, u_bare * (sp == 1 ? 1.0 : 0.0));
      if (part == 2) r = 0.0;
      z = z0 + (H - z0) * tt + H * 0.04 * sin(3.0 * th + sd * 11.0) * sin(3.14159 * tt);
      float la = sd * 91.0;
      lean = vec2(cos(la), sin(la)) * tt * H * 0.07 * fract(sd * 9.7);
      n = normalize(vec3(dir, -q * 0.9 + 0.3));
      ao = mix(0.58, 1.0, tt) * clamp(0.75 + 0.9 * (lob - 1.0) + 0.15, 0.55, 1.15);
      if (sp == 1) holes = 0.78 * u_bare;
    } else {
      // conifer (spruce, fir) and larch: tiered cone
      float w = sp == 2 ? 0.17 : 0.22;
      float z0 = 0.08 * H;
      r = w * H * pow(1.0 - tt, 0.95) * (0.92 + 0.08 * sin(tt * 18.0));
      if (part == 2) r = 0.0;
      z = z0 + (H - z0) * tt;
      n = normalize(vec3(dir, 0.6 + 0.35));
      ao = mix(0.62, 1.0, tt);
      if (sp == 2) holes = 0.82 * u_larch_bare;
    }
    if (sp != 4) r *= tr.widen;
  }
  // crowns keep off water and buildings (Nr. 97)
  r = min(r, a_room);
  r *= scale; z *= scale; lean *= scale;
  vec2 off = dir * r + lean;
  vec2 pos = a_pos + off / u_tile_m;
  gl_Position = u_matrix * vec4(pos, tr.ground + z, 1.0);
  v_lp = vec3(off, z);
  v_holes = part == 1 ? 0.0 : holes;
  v_block = sp == 4 ? 1.0 : 0.0;
  v_snow = tr.snow;
  if (sp == 4) {
    // lit per facet in the fragment shader
    v_color = col * ao;
    v_fog = fogOf(gl_Position.w);
    return;
  }
  float light = 0.5 + 0.55 * max(dot(n, u_sun), 0.0);
  float snow = tr.snow * (sp == 1 ? 0.2 : 0.42) * ss(0.35, 0.95, n.z + 0.25 * t) * (part == 1 ? 0.0 : 1.0);
  v_color = mix(col * light * ao, vec3(0.93, 0.95, 0.97) * (0.75 + 0.25 * light), snow);
  v_fog = fogOf(gl_Position.w);
}`;

const FS_MESH = `
uniform highp vec3 u_sun;
in vec3 v_color;
in vec3 v_lp;
in float v_holes;
in vec4 v_fog;
in float v_block;
in float v_snow;
out vec4 fragColor;
void main() {
  if (v_block > 0.5) {
    // rock block: flat facets from the screen derivatives of the surface position
    vec3 nn = normalize(cross(dFdx(v_lp), dFdy(v_lp)));
    if (nn.z < 0.0) nn = -nn;
    float light = 0.45 + 0.6 * max(dot(nn, u_sun), 0.0);
    vec3 c = v_color * light;
    c = mix(c, vec3(0.93, 0.95, 0.97) * (0.8 + 0.2 * light), v_snow * 0.8 * smoothstep(0.55, 0.85, nn.z));
    fragColor = vec4(mix(c, v_fog.rgb, v_fog.a), 1.0);
    return;
  }
  if (v_holes > 0.0) {
    // bare crown: a light haze of twigs, see-through (fixed in space, does not crawl)
    vec3 c = floor(v_lp * 2.2);
    float h = fract(sin(dot(c, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    if (h < v_holes) discard;
  }
  fragColor = vec4(mix(v_color, v_fog.rgb, v_fog.a), 1.0);
}`;

/** impostors (far): one point sprite per tree, shaded like the crown */
const VS_SPRITE = `
uniform vec2 u_band;
uniform float u_meshsq;
uniform float u_dpr;
uniform vec3 u_sun_view;        // sun: to the right, towards the viewer, up
out vec3 v_color;
out vec4 v_shape;               // crown half width, tree height (square units), crown base, holes
flat out int v_sp;
out vec4 v_fog;
out vec3 v_light;
out float v_snow;
out float v_size;
void main() {
  Tree tr = tree();
  float thr = mix(u_band.x, u_band.y, fract(a_key * 71.3));
  // where the square draws crowns, the big trees are crowns; elsewhere all are impostors
  float vis = tr.show * (1.0 - u_meshsq * step(thr, tr.hpx));
  float H = tr.H * vis;
  float sd = a_seed;
  int sp = tr.sp;
  float w = sp == 4 ? 0.62 : sp == 3 ? 0.62 : sp == 1 ? 0.37 : sp == 2 ? 0.17 : 0.22;
  float half_ = min(w * tr.H * (sp == 4 ? 1.0 : tr.widen), a_room) * vis;
  float side = max(H, 2.0 * half_) + 0.3;
  float px = side * u_focal * u_dpr / tr.D;
  // below a pixel: fewer dots instead of too many, same coverage
  if (vis < 0.01 || fract(a_key * 91.7) > px * px) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  gl_Position = u_matrix * vec4(a_pos, tr.ground + 0.5 * side, 1.0);
  gl_PointSize = clamp(px, 1.0, 128.0);
  float z0 = sp == 1 ? 0.16 + 0.14 * fract(sd * 5.31) : sp >= 3 ? 0.0 : 0.08;
  v_shape = vec4(half_ / side * 2.0, H / side, z0, sp == 1 ? 0.7 * u_bare : sp == 2 ? 0.75 * u_larch_bare : 0.0);
  v_sp = sp;
  v_color = tr.col;
  v_light = u_sun_view;
  v_snow = tr.snow * (sp == 1 ? 0.2 : sp == 4 ? 0.8 : 0.42);
  v_size = px;
  v_fog = fogOf(gl_Position.w);
}`;

const FS_SPRITE = `
in vec3 v_color;
in vec4 v_shape;
flat in int v_sp;
in vec4 v_fog;
in vec3 v_light;
in float v_snow;
in float v_size;
out vec4 fragColor;
void main() {
  vec2 p = gl_PointCoord;
  float x = (p.x - 0.5) * 2.0;          // −1…1 across the square
  float y = (1.0 - p.y) / max(v_shape.y, 1e-3); // 0 foot … 1 top of the tree
  if (y > 1.0) discard;
  float wf = v_shape.x;
  float z0 = v_shape.z;
  float hw;
  float tc = clamp((y - z0) / (1.0 - z0), 0.0, 1.0);
  if (y < z0) hw = 0.06 * wf + 0.5 / max(v_size, 1.0);   // trunk
  else if (v_sp == 0 || v_sp == 2) hw = wf * pow(1.0 - tc, 0.95) * (0.9 + 0.1 * sin(tc * 18.0));
  else if (v_sp == 4) hw = wf * (1.0 - 0.85 * pow(tc, 2.2));
  else hw = wf * pow(max(sin(3.14159 * (0.12 + 0.88 * tc)), 0.0), 0.62) * (0.92 + 0.1 * sin(tc * 9.0 + x * 3.0));
  if (abs(x) > hw + 0.35 / max(v_size, 1.0)) discard;
  bool trunk = y < z0;
  if (!trunk && v_shape.w > 0.0) {
    vec2 c = floor(p * max(v_size, 1.0) * 0.5);
    float h = fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453);
    if (h < v_shape.w) discard;
  }
  float nx = clamp(x / max(hw, 1e-3), -1.0, 1.0);
  float nz = sqrt(1.0 - nx * nx);
  float up = v_sp == 0 || v_sp == 2 ? 0.45 : 0.2 + 0.6 * (tc - 0.5);
  float lit = max(0.0, nx * v_light.x + nz * v_light.y * 0.8 + up * v_light.z);
  float light = 0.5 + 0.55 * lit;
  float ao = mix(0.62, 1.0, tc);
  vec3 col = trunk ? vec3(0.30, 0.25, 0.21) : v_color * light * ao;
  float snow = trunk ? 0.0 : v_snow * smoothstep(0.2, 0.9, up + 0.4 * nz);
  col = mix(col, vec3(0.93, 0.95, 0.97) * (0.75 + 0.25 * light), snow);
  fragColor = vec4(mix(col, v_fog.rgb, v_fog.a), 1.0);
}`;

/** bare branch frames in winter (near): fine lines */
const VS_BRANCH = `
layout(location=0) in vec4 a_mesh;     // x, y, z in tree heights; type 0 broadleaf, 1 larch
out vec3 v_color;
out vec4 v_fog;
void main() {
  Tree tr = tree();
  int type = int(a_mesh.w + 0.5);
  bool want = (type == 0 && tr.sp == 1 && u_bare > 0.02) || (type == 1 && tr.sp == 2 && u_larch_bare > 0.02);
  float scale = tr.show * ss(${BRANCH_PX - 8}.0, ${BRANCH_PX}.0, tr.hpx);
  if (!want || scale < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float sd = a_seed;
  float a = sd * 6.2832;
  vec2 xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * a_mesh.xy;
  // same width variation as the crown of the tree
  float wv = type == 0 ? (0.30 + 0.14 * fract(sd * 3.71)) / 0.37 : 1.0;
  xy *= wv * (1.0 + 0.16 * cos(2.0 * (atan(a_mesh.y, a_mesh.x) - sd * 40.0)));
  vec3 p = vec3(xy, a_mesh.z) * tr.H * scale;
  float rr = length(p.xy);
  if (rr > a_room) p.xy *= a_room / rr;
  gl_Position = u_matrix * vec4(a_pos + p.xy / u_tile_m, tr.ground + p.z, 1.0);
  float bare = type == 0 ? u_bare : u_larch_bare;
  vec3 col = mix(tr.col, vec3(0.28, 0.24, 0.21), 0.55) * mix(0.9, 1.0, a_mesh.z);
  // snow lies on the branches above the snow line
  col = mix(col, vec3(0.92, 0.94, 0.96), tr.snow * 0.55 * bare);
  v_color = col;
  v_fog = fogOf(gl_Position.w);
}`;

const FS_BRANCH = `
in vec3 v_color;
in vec4 v_fog;
out vec4 fragColor;
void main() { fragColor = vec4(mix(v_color, v_fog.rgb, v_fog.a), 1.0); }`;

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

/** "#rrggbb" or "rgb(…)" → linear RGB 0…1 (for the fog colours) */
function linearRgb(c: unknown, fallback: [number, number, number]): [number, number, number] {
  const s = typeof c === "string" ? c.trim() : "";
  let rgb: number[] | null = null;
  const hex = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex) rgb = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255);
  const fn = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (fn)
    rgb = fn[1]
      .split(",")
      .slice(0, 3)
      .map((v) => parseFloat(v) / 255);
  if (!rgb || rgb.some((v) => !Number.isFinite(v))) return fallback;
  return rgb.map((v) => v ** 2.2) as [number, number, number];
}

export interface TreesHandle {
  setVisible(on: boolean): void;
  setMonth(month: number): void;
  /** tiles with trees built, trees drawn last frame (for the measurement) */
  stats(): {
    tiles: number;
    trees: number;
    drawn: number;
    triangles: number;
    vertices: number;
    queued: number;
    built: number;
    part: { mesh: number; sprite: number; branch: number };
  };
}

interface Frame {
  cam: CamPos;
  mx: number;
  my: number;
  elev: number;
  focal: number;
  lat: number;
  mPerMerc: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export function attachTrees(
  map: MlMap,
  opts: { beforeId?: string; visible?: boolean; month: number },
): TreesHandle {
  let visible = opts.visible ?? false;
  const veg = createVegStore(() => schedulePrepare());
  let month = opts.month;
  const cache = new Map<string, Entry>();
  let frame = 0;
  let drawn = 0;
  let triangles = 0;
  let vertices = 0;
  let builtCount = 0;
  /** trees handed to each pass last frame (measurement) */
  let part = { mesh: 0, sprite: 0, branch: 0 };
  let gl: WebGL2RenderingContext | null = null;
  let progMesh: WebGLProgram | null = null;
  let progSprite: WebGLProgram | null = null;
  let progBranch: WebGLProgram | null = null;
  let supported = true;
  let linear = false;
  const meshes: { buf: WebGLBuffer; ibuf: WebGLBuffer; count: number; verts: number }[] = [];
  const meshVaos: WebGLVertexArrayObject[] = [];
  let branchBuf: WebGLBuffer | null = null;
  let branchVao: WebGLVertexArrayObject | null = null;
  let branchVerts = 0;
  const locs = new Map<WebGLProgram, Record<string, WebGLUniformLocation | null>>();

  /** height maps: 0 near (z14 tiles), 1 far (z12/z13 tiles) */
  const hm = [0, 1].map(() => ({
    tex: null as WebGLTexture | null,
    bounds: null as [number, number, number, number] | null,
    key: "",
    dirty: true,
    at: 0,
  }));
  /** wanted tiles per level ("z/x/y"), with the camera distance used to order the building */
  let wanted = new Map<string, number>();

  const on = () => visible && supported && !!map.getTerrain();
  const preparing = () => on() && map.getZoom() >= PREPARE_ZOOM;

  /* ---------- camera ---------- */

  function frameInfo(): Frame {
    const c = map.getCenter();
    const lat = c.lat;
    const mx = (c.lng + 180) / 360;
    const s = Math.sin((lat * Math.PI) / 180);
    const my = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    const zoom = map.getZoom();
    const pitch = map.getPitch();
    const bearing = map.getBearing();
    const fov = (map.getVerticalFieldOfView?.() ?? 36.87) * (Math.PI / 180);
    const h = map.getCanvas().clientHeight || 600;
    const focal = (0.5 * h) / Math.tan(fov / 2);
    const mPerMerc = EARTH_CIRC * Math.cos((lat * Math.PI) / 180);
    const ppm = (512 * 2 ** zoom) / mPerMerc;
    const elev = map.getCenterElevation?.() ?? 0;
    const cam = cameraOf(mx, my, elev, focal / ppm, pitch, bearing, lat);
    return { cam, mx, my, elev, focal, lat, mPerMerc, zoom, pitch, bearing };
  }

  /** Smallest camera distance (m) to a square of a tile (any zoom), terrain assumed near the centre. */
  function minDist(f: Frame, cam: CamPos, z: number, x0: number, y0: number, size: number): number {
    const n = 2 ** z;
    const nx = Math.max(x0 / n, Math.min((x0 + size) / n, cam.x));
    const ny = Math.max(y0 / n, Math.min((y0 + size) / n, cam.y));
    const dh = Math.hypot(nx - cam.x, ny - cam.y) * f.mPerMerc;
    // mountains around may stand up to ≈ 800 m above the centre: a bit too near is safe
    const dz = Math.max(0, cam.alt - f.elev - 800);
    return Math.hypot(dh, dz);
  }

  /* ---------- preparation (out of sight) ---------- */

  const srcTiles = new Map<string, Promise<SrcTile | null>>();
  let fetching = 0;
  const fetchQueue: string[] = [];
  /** tiles being built: the steps of the build, or waiting for their data */
  const building = new Map<
    string,
    { steps: Generator<void, TreeInstances> | null; ready: boolean; dist: number }
  >();

  function loadSrc(z: number, x: number, y: number): Promise<SrcTile | null> {
    const k = `${z}/${x}/${y}`;
    let p = srcTiles.get(k);
    if (p) return p;
    const urlOf = (tpl: string) =>
      tpl.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    p = new Promise<SrcTile | null>((resolve) => {
      const run = () => {
        fetching++;
        // scree and rock of the swisstopo relief only where blocks are drawn (z14)
        const relief =
          z === TREE_ZOOM
            ? getTile(urlOf(RELIEF_VT_URL))
                .then(gunzipMaybe)
                .then((b) => readMvt(b, ["hillshade"]).hillshade as unknown as SrcFeature[])
                .then((fs) =>
                  fs.filter((f) => f.properties.mask === "scree" || f.properties.mask === "rock"),
                )
                .catch(() => [] as SrcFeature[])
            : Promise.resolve([] as SrcFeature[]);
        Promise.all([getTile(urlOf(BASE_VT_URL)).then(gunzipMaybe), relief])
          .then(([bytes, rel]) => {
            const l = readMvt(bytes, TREE_LAYERS);
            const fs = (name: string) => l[name] as unknown as SrcFeature[];
            resolve({
              z,
              x,
              y,
              area: fs("landcover"),
              pts: fs("landcover_pt"),
              lines: fs("transportation"),
              water: fs("water"),
              building: fs("building"),
              relief: rel,
            });
          })
          .catch(() => resolve(null))
          .finally(() => {
            fetching--;
            const next = fetchQueue.shift();
            if (next) startFetch(next);
            schedulePrepare();
          });
      };
      pendingFetch.set(k, run);
      if (fetching < MAX_FETCH) startFetch(k);
      else fetchQueue.push(k);
    });
    srcTiles.set(k, p);
    // decoded tiles are only needed while building: keep a few dozen
    if (srcTiles.size > 64) {
      for (const key of srcTiles.keys()) {
        if (srcTiles.size <= 48) break;
        if (!building.has(key)) srcTiles.delete(key);
      }
    }
    return p;
  }
  const pendingFetch = new Map<string, () => void>();
  function startFetch(k: string): void {
    const run = pendingFetch.get(k);
    pendingFetch.delete(k);
    run?.();
  }

  /** z14 tiles below a tile of zoom z */
  function childrenZ14(z: number, x: number, y: number): [number, number][] {
    const f = 2 ** (TREE_ZOOM - z);
    const out: [number, number][] = [];
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) out.push([x * f + i, y * f + j]);
    return out;
  }

  /** start the build of a tile once its vector tile and vegetation data are there */
  function startBuild(k: string, dist: number): void {
    if (building.has(k) || cache.has(k)) return;
    const [z, x, y] = k.split("/").map(Number) as [TreeLevel, number, number];
    const b = { steps: null as Generator<void, TreeInstances> | null, ready: false, dist };
    building.set(k, b);
    void loadSrc(z, x, y).then((src) => {
      const go = () => {
        if (!building.has(k)) return;
        const kids = childrenZ14(z, x, y);
        veg.want(kids);
        if (kids.some(([cx, cy]) => veg.get(cx, cy) === undefined)) {
          // vegetation still loading: try again when a block arrives
          waitingVeg.set(k, go);
          return;
        }
        waitingVeg.delete(k);
        const { mask, singles, rock } = buildTreeMask(src ? [src] : [], z, x, y, MASK_N);
        const lookup =
          z === TREE_ZOOM
            ? vegLookup(veg.get(x, y) ?? null)
            : vegLookupAbove(z, x, y, (cx, cy) => veg.get(cx, cy) ?? null);
        b.steps = buildTreesSteps({
          z,
          x,
          y,
          mask,
          n: MASK_N,
          singles,
          extent: 4096,
          veg: lookup,
          cap: LEVEL_CAP[z],
          buckets: LEVEL_BUCKETS[z],
          rock,
        });
        b.ready = true;
        map.triggerRepaint();
      };
      go();
    });
  }
  const waitingVeg = new Map<string, () => void>();

  /** which tiles each level needs, for the view and for the view zoomed in and out */
  function prepare(): void {
    if (!preparing()) return;
    const f = frameInfo();
    const next = new Map<string, number>();
    for (const k of AHEAD_STEPS) {
      const cam = k ? zoomedCamera(f.cam, f.mx, f.my, f.elev, k) : f.cam;
      const above = Math.max(0, cam.alt - f.elev - 800);
      for (const z of TREE_LEVELS) {
        const reach = levelReachM(z, f.focal) * 1.1;
        if (above >= reach) continue;
        const ground = Math.sqrt(reach * reach - above * above);
        for (const [x, y] of tilesAroundZ(z, cam.x, cam.y, ground)) {
          const key = `${z}/${x}/${y}`;
          const d = minDist(f, f.cam, z, x, y, 1) / levelReachM(z, f.focal) + (k ? 0.5 : 0);
          next.set(key, Math.min(next.get(key) ?? Infinity, d));
        }
      }
    }
    wanted = next;
    // drop builds no longer wanted
    for (const k of building.keys())
      if (!wanted.has(k)) {
        building.delete(k);
        waitingVeg.delete(k);
      }
    const todo = [...wanted.entries()]
      .filter(([k]) => !cache.has(k) && !building.has(k))
      .sort((a, b) => a[1] - b[1]);
    // a few at a time: fetching and decoding stay in the background
    const room = Math.max(0, 12 - building.size);
    for (const [k, d] of todo.slice(0, room)) startBuild(k, d);
    for (const go of [...waitingVeg.values()]) go();
    if (building.size) map.triggerRepaint();
  }

  /** advance the builds within the frame budget */
  function buildStep(): void {
    if (!gl) return;
    const t0 = performance.now();
    const ready = [...building.entries()]
      .filter(([, b]) => b.ready)
      .sort((a, b) => a[1].dist - b[1].dist);
    for (const [k, b] of ready) {
      while (performance.now() - t0 < BUILD_BUDGET_MS) {
        const r = b.steps!.next();
        if (!r.done) continue;
        building.delete(k);
        finish(k, r.value);
        break;
      }
      if (performance.now() - t0 >= BUILD_BUDGET_MS) break;
    }
    if (building.size) map.triggerRepaint();
  }

  function finish(k: string, inst: TreeInstances): void {
    const g = gl!;
    const [z, x, y] = k.split("/").map(Number) as [TreeLevel, number, number];
    const nb = LEVEL_BUCKETS[z];
    const typH = new Float32Array(nb * nb);
    for (let q = 0; q < nb * nb; q++) {
      const hs: number[] = [];
      for (let i = inst.buckets[q]; i < inst.buckets[q + 1]; i++)
        hs.push(inst.data[i * FLOATS_PER_TREE + 2]);
      hs.sort((a, b) => a - b);
      typH[q] = hs.length ? hs[Math.floor(hs.length * 0.75)] : 0;
    }
    const e: Entry = { z, x, y, inst, buf: null, vao: null, typH, used: frame, born: 0 };
    if (inst.count) {
      e.buf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, e.buf);
      g.bufferData(g.ARRAY_BUFFER, inst.data, g.STATIC_DRAW);
      e.vao = g.createVertexArray();
      g.bindVertexArray(e.vao);
      pointTrees(g, e.buf!, 0, 0);
      g.bindVertexArray(null);
    }
    cache.set(k, e);
    builtCount++;
    evict(z);
  }

  /** tree attributes from tree `first` of the tile buffer on (divisor 1 = per instance) */
  function pointTrees(g: WebGL2RenderingContext, buf: WebGLBuffer, first: number, div = 1): void {
    g.bindBuffer(g.ARRAY_BUFFER, buf);
    const stride = FLOATS_PER_TREE * 4;
    const base = first * stride;
    const attr = (i: number, size: number, off: number) => {
      g.enableVertexAttribArray(i);
      g.vertexAttribDivisor(i, div);
      g.vertexAttribPointer(i, size, g.FLOAT, false, stride, base + off * 4);
    };
    attr(1, 2, 0);
    attr(2, 1, 2);
    attr(3, 1, 3);
    attr(4, 1, 4);
    attr(5, 1, 5);
    attr(6, 3, 6);
    attr(7, 1, 9);
    attr(8, 1, 10);
  }

  function evict(z: TreeLevel): void {
    if (!gl) return;
    const list = [...cache.entries()].filter(([k, e]) => e.z === z && !wanted.has(k));
    let over = [...cache.values()].filter((e) => e.z === z).length - MAX_TILES[z];
    list.sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of list) {
      if (over <= 0) break;
      if (e.buf) gl.deleteBuffer(e.buf);
      if (e.vao) gl.deleteVertexArray(e.vao);
      cache.delete(k);
      over--;
    }
  }

  let prepTimer = 0;
  let lastPrep = 0;
  function schedulePrepare(): void {
    if (prepTimer || !preparing()) return;
    const wait = Math.max(0, 250 - (performance.now() - lastPrep));
    prepTimer = window.setTimeout(() => {
      prepTimer = 0;
      lastPrep = performance.now();
      prepare();
    }, wait);
  }

  /* ---------- what to draw ---------- */

  interface Item {
    e: Entry;
    /** first square and squares per row of the range drawn (sprites) */
    qs: number[];
    base: number;
    fade: number;
    d: number;
  }

  /**
   * Per z13 area within reach: the finest built level it needs. A z14 tile where more trees are
   * kept than z13 holds, else the squares of the z13 tile, else those of the z12 tile.
   */
  function selectTiles(f: Frame, now: number): Item[] {
    const items: Item[] = [];
    const above = Math.max(0, f.cam.alt - f.elev - 800);
    if (above >= FAR_END_M) return items;
    const ground = Math.sqrt(FAR_END_M * FAR_END_M - above * above);
    const reach14 = levelReachM(14, f.focal);
    const reach13 = levelReachM(13, f.focal);
    const get = (z: number, x: number, y: number) => cache.get(`${z}/${x}/${y}`);
    const touch = (e: Entry) => {
      e.used = frame;
      if (!e.born) e.born = now;
      return tileFade(now - e.born);
    };
    /** squares of tile e covering the z14-or-coarser area (z, x, y) */
    const squaresOf = (e: Entry, z: number, x: number, y: number): number[] => {
      const nb = LEVEL_BUCKETS[e.z];
      const per = nb / 2 ** (z - e.z); // squares per edge of the area
      const ox = (x - e.x * 2 ** (z - e.z)) * per;
      const oy = (y - e.y * 2 ** (z - e.z)) * per;
      const out: number[] = [];
      for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) out.push((oy + j) * nb + ox + i);
      return out;
    };
    for (const [x13, y13] of tilesAroundZ(13, f.cam.x, f.cam.y, ground)) {
      const d13 = minDist(f, f.cam, 13, x13, y13, 1);
      if (d13 > FAR_END_M) continue;
      const t12 = get(12, x13 >> 1, y13 >> 1);
      const t13 = get(13, x13, y13);
      const f12 = t12 ? touch(t12) : 0;
      // far: the z12 prefix is all that is drawn there
      if (d13 >= reach13 && t12) {
        items.push({ e: t12, qs: squaresOf(t12, 13, x13, y13), base: 0, fade: f12, d: d13 });
        continue;
      }
      const f13 = t13 ? touch(t13) : 0;
      const base13 = t12 ? LEVEL_CAP[12] * f12 : 0;
      for (const [x14, y14] of childrenZ14(13, x13, y13)) {
        const d14 = minDist(f, f.cam, 14, x14, y14, 1);
        const t14 = get(14, x14, y14);
        if (t14 && d14 < reach14) {
          const fade = touch(t14);
          const base = t13 ? LEVEL_CAP[13] * f13 + base13 * (1 - f13) : base13;
          items.push({ e: t14, qs: squaresOf(t14, 14, x14, y14), base, fade, d: d14 });
        } else if (t13) {
          items.push({ e: t13, qs: squaresOf(t13, 14, x14, y14), base: base13, fade: f13, d: d14 });
        } else if (t12) {
          items.push({ e: t12, qs: squaresOf(t12, 14, x14, y14), base: 0, fade: f12, d: d14 });
        }
      }
    }
    return items;
  }

  /* ---------- layer ---------- */

  const UNIFORMS = [
    "u_matrix",
    "u_tile_m",
    "u_cam",
    "u_d1",
    "u_dfar",
    "u_base",
    "u_fade",
    "u_focal",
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
    "u_leafon",
    "u_fog",
    "u_fog_col",
    "u_hor_col",
    "u_hor_blend",
    "u_band",
    "u_meshsq",
    "u_dpr",
    "u_sun_view",
  ];

  function program(g: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
    const head = `#version 300 es\nprecision highp float;\n${linear ? "#define HM_LINEAR\n" : ""}`;
    const p = g.createProgram()!;
    g.attachShader(p, compile(g, g.VERTEX_SHADER, head + COMMON + vs));
    g.attachShader(
      p,
      compile(g, g.FRAGMENT_SHADER, `#version 300 es\nprecision mediump float;\n${fs}`),
    );
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) ?? "link");
    const l: Record<string, WebGLUniformLocation | null> = {};
    for (const name of UNIFORMS) l[name] = g.getUniformLocation(p, name);
    locs.set(p, l);
    return p;
  }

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
        linear = !!g.getExtension("OES_texture_float_linear");
        progMesh = program(g, VS_MESH, FS_MESH);
        progSprite = program(g, VS_SPRITE, FS_SPRITE);
        progBranch = program(g, VS_BRANCH, FS_BRANCH);
      } catch (err) {
        console.warn("Bäume in 3D nicht verfügbar:", err);
        supported = false;
        return;
      }
      // detailed: 8 sides, 5 rings, trunk (≈ 90 triangles); simple: 5 sides, 2 rings (≈ 20)
      for (const [sides, rings, trunk] of [
        [8, [0, 0.2, 0.45, 0.7, 0.88], 4],
        [5, [0, 0.5], 0],
      ] as [number, number[], number][]) {
        const m = treeMesh(sides, rings, trunk);
        const buf = g.createBuffer()!;
        g.bindBuffer(g.ARRAY_BUFFER, buf);
        g.bufferData(g.ARRAY_BUFFER, m.verts, g.STATIC_DRAW);
        const ibuf = g.createBuffer()!;
        g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
        g.bufferData(g.ELEMENT_ARRAY_BUFFER, m.index, g.STATIC_DRAW);
        meshes.push({ buf, ibuf, count: m.index.length, verts: m.verts.length / 3 });
        const vao = g.createVertexArray()!;
        g.bindVertexArray(vao);
        g.bindBuffer(g.ARRAY_BUFFER, buf);
        g.enableVertexAttribArray(0);
        g.vertexAttribPointer(0, 3, g.FLOAT, false, 12, 0);
        g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ibuf);
        g.bindVertexArray(null);
        meshVaos.push(vao);
      }
      const frameData = branchFrame();
      branchVerts = frameData.length / 4;
      branchBuf = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, branchBuf);
      g.bufferData(g.ARRAY_BUFFER, frameData, g.STATIC_DRAW);
      branchVao = g.createVertexArray();
      g.bindVertexArray(branchVao);
      g.enableVertexAttribArray(0);
      g.vertexAttribPointer(0, 4, g.FLOAT, false, 16, 0);
      g.bindVertexArray(null);
      for (const h of hm) {
        h.tex = g.createTexture();
        g.bindTexture(g.TEXTURE_2D, h.tex);
        g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, HM_SIZE, HM_SIZE);
        const filter = linear ? g.LINEAR : g.NEAREST;
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filter);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      }
    },
    onRemove(_m, g) {
      for (const e of cache.values()) {
        if (e.buf) g.deleteBuffer(e.buf);
        if (e.vao) g.deleteVertexArray(e.vao);
      }
      cache.clear();
      for (const v of meshVaos) g.deleteVertexArray(v);
      for (const m of meshes) {
        g.deleteBuffer(m.buf);
        g.deleteBuffer(m.ibuf);
      }
      if (branchBuf) g.deleteBuffer(branchBuf);
      if (branchVao) g.deleteVertexArray(branchVao);
      for (const h of hm) if (h.tex) g.deleteTexture(h.tex);
      for (const p of [progMesh, progSprite, progBranch]) if (p) g.deleteProgram(p);
    },
    prerender(g, args) {
      frame++;
      drawn = 0;
      triangles = 0;
      vertices = 0;
      part = { mesh: 0, sprite: 0, branch: 0 };
      if (!preparing() || !hm[0].tex) return;
      buildStep();
      if (!args.renderTerrainHeightMap) {
        for (const h of hm) h.bounds = null;
        return;
      }
      // height maps over the wanted tiles (stay the same while zooming in and out)
      const now = performance.now();
      let rendered = false;
      for (const [i, levels] of [
        [0, [14]],
        [1, [12, 13]],
      ] as [number, number[]][]) {
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity;
        for (const k of wanted.keys()) {
          const [z, x, y] = k.split("/").map(Number);
          if (!levels.includes(z)) continue;
          const n = 2 ** z;
          x0 = Math.min(x0, x / n);
          y0 = Math.min(y0, y / n);
          x1 = Math.max(x1, (x + 1) / n);
          y1 = Math.max(y1, (y + 1) / n);
        }
        // snapped to a coarse grid: the map is drawn again only when the area really moves
        const g0 = 2 ** HM_GRID_Z[i];
        x0 = Math.floor(x0 * g0) / g0;
        y0 = Math.floor(y0 * g0) / g0;
        x1 = Math.ceil(x1 * g0) / g0;
        y1 = Math.ceil(y1 * g0) / g0;
        const h = hm[i];
        if (!Number.isFinite(x0)) {
          h.bounds = null;
          h.key = "";
          continue;
        }
        const terrain = (map as unknown as { terrain?: { exaggeration?: number } }).terrain;
        const key = `${x0}/${y0}/${x1}/${y1}/${terrain?.exaggeration ?? 1}`;
        if (key === h.key && !(h.dirty && now - h.at > HM_MIN_MS)) continue;
        h.key = key;
        h.dirty = false;
        h.at = now;
        h.bounds = [x0, y0, x1, y1];
        args.renderTerrainHeightMap({
          texture: h.tex!,
          width: HM_SIZE,
          height: HM_SIZE,
          bounds: h.bounds,
        });
        rendered = true;
      }
      if (rendered) g.bindFramebuffer(g.FRAMEBUFFER, null);
      if (hm.some((h) => h.dirty)) map.triggerRepaint();
    },
    render(g, args) {
      if (!on() || !progMesh || !progSprite || !progBranch) return;
      const now = performance.now();
      const f = frameInfo();
      const items = selectTiles(f, now);
      if (!items.length) return;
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
      const b = (f.bearing * Math.PI) / 180;
      const right = [Math.cos(b), Math.sin(b)];
      const fwd = [Math.sin(b), -Math.cos(b)];
      const sunView = [
        sunV[0] * right[0] + sunV[1] * right[1],
        -(sunV[0] * fwd[0] + sunV[1] * fwd[1]),
        sunV[2],
      ];
      const dpr = window.devicePixelRatio || 1;
      // fog of MapLibre's terrain fog pass (draw_fog): same depth, colours and amount
      const fog = fogParams(main, f);
      let fading = false;

      // per tile: matrix and uniforms
      const tileMat = new Map<Entry, Float64Array>();
      const matOf = (e: Entry) => {
        let m = tileMat.get(e);
        if (!m) {
          const n = 2 ** e.z;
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
            1 / f.mPerMerc,
            0,
            e.x / n,
            e.y / n,
            0,
            1,
          ]);
          m = mul(main, local);
          tileMat.set(e, m);
        }
        return m;
      };
      let band: [number, number] = SPRITE_PX;
      const setCommon = (p: WebGLProgram) => {
        const l = locs.get(p)!;
        g.useProgram(p);
        g.uniform1i(l.u_hm, 0);
        g.uniform1f(l.u_d1, fullDensityM(f.focal));
        g.uniform2f(l.u_dfar, FAR_FADE_M, FAR_END_M);
        g.uniform1f(l.u_focal, f.focal);
        g.uniform1f(l.u_exag, exag);
        g.uniform3f(l.u_sun, sunV[0], sunV[1], sunV[2]);
        g.uniform3fv(l.u_conifer, col.conifer);
        g.uniform3fv(l.u_broad, col.broadleaf);
        g.uniform3fv(l.u_larch, col.larch);
        g.uniform1f(l.u_bare, col.bare);
        g.uniform1f(l.u_larch_bare, col.larchBare);
        g.uniform2f(l.u_snow, look.snow0, look.snow1);
        g.uniform1f(l.u_leafon, leafOn(month));
        g.uniform4f(l.u_fog, fog.near, fog.far, fog.blend, fog.opacity);
        g.uniform3fv(l.u_fog_col, fog.color);
        g.uniform3fv(l.u_hor_col, fog.horizon);
        g.uniform1f(l.u_hor_blend, fog.horizonBlend);
        g.uniform2f(l.u_band, band[0], band[1]);
        g.uniform1f(l.u_dpr, dpr);
        g.uniform3f(l.u_sun_view, sunView[0], sunView[1], sunView[2]);
        return l;
      };
      const setTile = (l: Record<string, WebGLUniformLocation | null>, it: Item) => {
        const e = it.e;
        const n = 2 ** e.z;
        const tileM = f.mPerMerc / n;
        const h = hm[e.z === 14 ? 0 : 1];
        const [bx0, by0, bx1, by1] = h.bounds!;
        g.activeTexture(g.TEXTURE0);
        g.bindTexture(g.TEXTURE_2D, h.tex);
        g.uniformMatrix4fv(l.u_matrix, false, new Float32Array(matOf(e)));
        g.uniform1f(l.u_tile_m, tileM);
        g.uniform3f(l.u_cam, f.cam.x * n - e.x, f.cam.y * n - e.y, f.cam.alt * exag);
        g.uniform1f(l.u_base, it.base);
        g.uniform1f(l.u_fade, it.fade);
        g.uniform4f(
          l.u_hm_map,
          (e.x / n - bx0) / (bx1 - bx0),
          (e.y / n - by0) / (by1 - by0),
          1 / n / (bx1 - bx0),
          1 / n / (by1 - by0),
        );
      };

      g.enable(g.DEPTH_TEST);
      g.depthFunc(g.LEQUAL);
      g.depthMask(true);
      g.disable(g.BLEND);
      g.disable(g.CULL_FACE);

      // visible squares, near to far (near crowns fill the depth buffer first)
      interface Sq {
        it: Item;
        q: number;
        count: number;
        d: number;
        /** typical tree height on screen (px) */
        px: number;
        /** crowns drawn in this square (else impostors only) */
        mesh: boolean;
      }
      const squares: Sq[] = [];
      for (const it of items) {
        const e = it.e;
        if (!e.inst.count || !hm[e.z === 14 ? 0 : 1].bounds) continue;
        if (it.fade < 1) fading = true;
        const nb = LEVEL_BUCKETS[e.z];
        const mat = matOf(e);
        for (const q of it.qs) {
          if (e.inst.buckets[q + 1] === e.inst.buckets[q]) continue;
          const u0 = (q % nb) / nb;
          const v0 = Math.floor(q / nb) / nb;
          if (outsideView(mat, u0, v0, u0 + 1 / nb, v0 + 1 / nb)) continue;
          const d = minDist(f, f.cam, e.z, e.x + u0, e.y + v0, 1 / nb);
          const keep = Math.min(LEVEL_CAP[e.z], keepAt(d, f.focal) + 0.04);
          if (keep <= 0.0001) continue;
          const count = countBelow(e.inst, q, keep);
          if (!count) continue;
          const px = (e.typH[q] * f.focal) / d;
          squares.push({ it, q, count, d, px, mesh: e.z === 14 && px >= SPRITE_PX[1] });
        }
      }
      squares.sort((a, b) => a.d - b.d);
      // per-frame budgets: raise the thresholds where too many trees are big on screen
      const meshCut = budgetCut(squares, SPRITE_PX[1], MESH_BUDGET);
      if (meshCut > SPRITE_PX[1]) {
        for (const s of squares) if (s.px < meshCut) s.mesh = false;
        band = [meshCut * 0.7, meshCut];
      }
      const detailCut = budgetCut(squares, DETAIL_PX, DETAIL_BUDGET);
      const branchCut = budgetCut(squares, BRANCH_PX, BRANCH_BUDGET);

      // 1) 3D crowns where trees are big on screen (z14 tiles only)
      const lm = setCommon(progMesh);
      let current: Item | null = null;
      for (const s of squares) {
        if (!s.mesh) continue;
        const px = s.px;
        if (s.it !== current) {
          current = s.it;
          setTile(lm, s.it);
        }
        const detail = px >= detailCut ? 0 : 1;
        g.bindVertexArray(meshVaos[detail]);
        pointTrees(g, s.it.e.buf!, s.it.e.inst.buckets[s.q]);
        g.drawElementsInstanced(g.TRIANGLES, meshes[detail].count, g.UNSIGNED_SHORT, 0, s.count);
        drawn += s.count;
        part.mesh += s.count;
        triangles += (s.count * meshes[detail].count) / 3;
        vertices += s.count * meshes[detail].verts;
      }

      // 2) bare branch frames in winter, near
      if (col.bare > 0.02 || col.larchBare > 0.02) {
        const lb = setCommon(progBranch);
        current = null;
        g.bindVertexArray(branchVao);
        for (const s of squares) {
          if (!s.mesh || s.px < branchCut) continue;
          if (s.it !== current) {
            current = s.it;
            setTile(lb, s.it);
          }
          pointTrees(g, s.it.e.buf!, s.it.e.inst.buckets[s.q]);
          g.drawArraysInstanced(g.LINES, 0, branchVerts, s.count);
          part.branch += s.count;
          vertices += s.count * branchVerts;
        }
      }

      // 3) impostors where trees are small on screen
      const ls = setCommon(progSprite);
      current = null;
      for (const s of squares) {
        if (s.it !== current) {
          current = s.it;
          setTile(ls, s.it);
          g.bindVertexArray(s.it.e.vao);
        }
        g.uniform1f(ls.u_meshsq, s.mesh ? 1 : 0);
        g.drawArrays(g.POINTS, s.it.e.inst.buckets[s.q], s.count);
        drawn += s.count;
        part.sprite += s.count;
        vertices += s.count;
      }
      g.bindVertexArray(null);
      if (fading) map.triggerRepaint();
    },
  };

  /**
   * Fog values of MapLibre's ground fog for this frame. Depth as in its fog matrix: near plane at
   * the camera-to-sea-level distance, far plane of the projection (read from the matrix).
   */
  function fogParams(
    main: ArrayLike<number>,
    f: Frame,
  ): {
    near: number;
    far: number;
    blend: number;
    opacity: number;
    color: [number, number, number];
    horizon: [number, number, number];
    horizonBlend: number;
  } {
    const sky = (map.getSky?.() ?? {}) as Record<string, unknown>;
    const num = (v: unknown, d: number) => (typeof v === "number" ? v : d);
    const opacity = f.pitch < 60 ? 0 : f.pitch < 70 ? (f.pitch - 60) / 10 : 1;
    // far plane from the projection: clip z = α·w + β along any two points
    const clip = (x: number, y: number, z: number) => [
      main[2] * x + main[6] * y + main[10] * z + main[14],
      main[3] * x + main[7] * y + main[11] * z + main[15],
    ];
    const a = clip(f.mx, f.my, 0);
    const b2 = clip(f.cam.x + (f.mx - f.cam.x) * 3, f.cam.y + (f.my - f.cam.y) * 3, 0);
    const alpha = (b2[0] - a[0]) / (b2[1] - a[1] || 1e-9);
    const beta = a[0] - alpha * a[1];
    const r = (alpha + 1) / (alpha - 1);
    const pNear = (-beta * (r - 1)) / (2 * r);
    const far = r * pNear;
    const ppm = (512 * 2 ** f.zoom) / f.mPerMerc;
    const c2c = f.focal;
    const pitchR = (Math.min(f.pitch, 89.25) * Math.PI) / 180;
    const near = Math.max(c2c / 2, c2c + (f.elev * ppm) / Math.cos(pitchR));
    return {
      near,
      far: Number.isFinite(far) && far > near ? far : near * 100,
      blend: num(sky["fog-ground-blend"], 0.5),
      opacity: num(sky["fog-ground-blend"], 0.5) >= 1 ? 0 : opacity,
      color: linearRgb(sky["fog-color"], [0.75, 0.8, 0.8]),
      horizon: linearRgb(sky["horizon-color"], [0.8, 0.85, 0.9]),
      horizonBlend: num(sky["horizon-fog-blend"], 0.5),
    };
  }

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
          let fl = 0;
          if (cxp < -cw) fl |= 1;
          if (cxp > cw) fl |= 2;
          if (cyp < -cw) fl |= 4;
          if (cyp > cw) fl |= 8;
          if (cw <= 0) fl |= 16;
          out &= fl;
          if (!out) return false;
        }
    return out !== 0;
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

  map.on("move", schedulePrepare);
  map.on("moveend", schedulePrepare);
  map.on("idle", schedulePrepare);
  map.on("sourcedata", (e) => {
    const id = (e as { sourceId?: string }).sourceId;
    if (!(e as { tile?: unknown }).tile) return;
    // new terrain data: draw the height maps under the trees again
    if (id && id === map.getTerrain()?.source) for (const h of hm) h.dirty = true;
  });
  if (!map.getLayer(TREES_LAYER))
    map.addLayer(layer, opts.beforeId && map.getLayer(opts.beforeId) ? opts.beforeId : undefined);
  syncAttribution();

  return {
    setVisible(on) {
      visible = on;
      syncAttribution();
      if (on) schedulePrepare();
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
      vertices,
      queued: building.size,
      built: builtCount,
      part,
    }),
  };
}
