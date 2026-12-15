import type * as maplibregl from "maplibre-gl";
import {
  alongTiles,
  CACHE_SHARE,
  SPHERE_BYTES,
  sphereBudget,
  sphereTiles,
  type SphereKind,
  type SphereSource,
  type SphereTile,
  type SphereView,
} from "../logic/sphere";
import type { AheadCam } from "../logic/simulator";
import { isTauri } from "../platform/native";
import { DETAIL_SRC, NAMES_SRC, detailTileSize } from "./detail";

type MlMap = maplibregl.Map;

/**
 * "Welt im Speicher" (DECISIONS Nr. 105, Jan 2026-12-13: „die Welt vorberechnen … in so einer Sphäre …
 * Hauptsache, es soll nicht ruckeln“). Keeps the tiles around the camera decoded in MapLibre's own tile
 * memory, so panning, turning, tilting and zooming take them from there instead of loading, decoding
 * and uploading them while the map moves (measured: that work on the main thread made the desktop
 * web view drop frames; with the tiles in memory the same motions run at 60 frames per second).
 *
 * - Which tiles: src/logic/sphere.ts (the views about to be seen, per source, as MapLibre picks them).
 * - When: at rest (`idle`), a few at a time; while the map moves only the few ahead of the motion.
 * - Where to: each source's out-of-view cache (`_outOfViewCache`), the same place MapLibre keeps tiles
 *   that left the view; MapLibre takes them from there as soon as the view needs them. Its size is
 *   raised to the memory cap ({@link SPHERE_BYTES}).
 * - Relief heights: borders of neighbouring height tiles are filled as MapLibre does (no seams).
 *
 * Uses MapLibre internals (tile managers, tile cache, `loadTile`); when they are not as expected it
 * does nothing and the map loads as before.
 */

interface IdLike {
  key: string;
  overscaledZ: number;
  canonical: { z: number; x: number; y: number };
  overscaleFactor(): number;
  wrapped(): IdLike;
}
interface DemLike {
  backfillBorder(other: DemLike, dx: number, dy: number): void;
}
interface TileLike {
  tileID: IdLike;
  state: string;
  aborted?: boolean;
  uses: number;
  dem?: DemLike;
  neighboringTiles?: Record<string, { backfilled: boolean }>;
  needsHillshadePrepare?: boolean;
  needsTerrainPrepare?: boolean;
  needsColorReliefPrepare?: boolean;
  hasData(): boolean;
  getExpiryTimeout(): number | void;
}
interface CacheLike {
  max: number;
  has(id: IdLike): boolean;
  getByKey(key: string): TileLike | null;
  add(id: IdLike, tile: TileLike, expiry: number | void): unknown;
  setMaxSize(n: number): unknown;
}
interface SourceLike {
  type: string;
  tileSize: number;
  minzoom?: number;
  maxzoom?: number;
  roundZoom?: boolean;
  reparseOverscaled?: boolean;
  loadTile(tile: TileLike): Promise<unknown>;
  unloadTile?(tile: TileLike): unknown;
  /** GeoJSON sources: their data */
  _data?: {
    url?: string;
    geojson?: { type?: string; features?: unknown[]; geometry?: unknown };
    updateable?: { size: number };
  };
}
interface ManagerLike {
  __quiet?: boolean;
  /** counts MapLibre's reloads (new data or style): tiles loaded before are stale */
  __gen?: number;
  update?: (...args: unknown[]) => unknown;
  reload?: (...args: unknown[]) => unknown;
  used?: boolean;
  usedForTerrain?: boolean;
  tileSize?: number;
  _source: SourceLike;
  _inViewTiles: { getTileById(key: string): TileLike | undefined; getAllTiles(): TileLike[] };
  _outOfViewCache: CacheLike & { __floor?: number };
}
interface MapInternals {
  style?: { tileManagers?: Record<string, ManagerLike> };
}

type TileCtor = new (id: IdLike, size: number) => TileLike;
type IdCtor = new (oz: number, wrap: number, z: number, x: number, y: number) => IdLike;

/** sources that load tiles (images, video, canvas are single pieces) */
const TILED = new Set(["vector", "geojson", "raster-dem", "raster"]);
/** loads at a time at rest (the worker pool and the tile server share them with the map) */
const PARALLEL_IDLE = isTauri() ? 6 : 3;
/** loads at a time while the map moves: only the tiles ahead of the motion */
const PARALLEL_MOVING = 2;
/**
 * loads at a time while the walking simulator follows its track: as while moving (measured, Nr. 107:
 * 6 at a time gave no smoother frames than 2, only more work at once; dev: measurements may set it)
 */
const PARALLEL_ALONG =
  (import.meta.env.DEV && (globalThis as { __alongParallel?: number }).__alongParallel) ||
  PARALLEL_MOVING;
/** Switzerland with a margin [W, S, E, N]: there is no map data outside */
const AREA_LONLAT: [number, number, number, number] = [5.8, 45.7, 10.65, 47.9];
/** level-of-detail parameters of the 3D relief (createMap.ts sets them on "terrain") */
export const TERRAIN_LOD: [number, number] = [5, 4];
/**
 * Level-of-detail of the other big tile sources: fewer levels side by side and a low tile-count
 * ratio (default 9.3 / 3), so steep views load far fewer, coarser distant tiles; the relief keeps the
 * higher ratio because distant mountains need it. Sources not listed keep the default.
 */
const SOURCE_LOD: Record<string, [number, number]> = {
  terrain: TERRAIN_LOD,
  swissbase: [5, 2],
  [NAMES_SRC]: [5, 2],
  swissrelief: [5, 2],
  hillshade: [4, 2],
  shade: [4, 2],
  overlay: [5, 2],
};
/** MapLibre's LOD parameters of a source, `undefined` for the default */
export const lodOf = (id: string): [number, number] | undefined => SOURCE_LOD[id];
/** sets {@link lodOf} on every listed source that exists (also for sources added later) */
export function applySourceLod(
  map: {
    getSource(id: string): unknown;
    setSourceTileLodParams(a: number, b: number, id?: string): void;
  },
  only?: string,
): void {
  for (const id of only ? [only] : Object.keys(SOURCE_LOD))
    if (map.getSource(id)) map.setSourceTileLodParams(...SOURCE_LOD[id], id);
}
/** browser: the sphere loads from the network, keep it smaller; dev: measurements may set it */
const BYTES =
  (import.meta.env.DEV && (globalThis as { __sphereBytes?: number }).__sphereBytes) ||
  (isTauri() ? SPHERE_BYTES : SPHERE_BYTES * 0.4);

interface Job {
  id: string;
  tm: ManagerLike;
  t: SphereTile;
  /** urgency (smaller first): position in the source's list per tiles in view */
  prio: number;
  ahead: boolean;
}

export const sphereStats = {
  planned: 0,
  loaded: 0,
  skipped: 0,
  failed: 0,
  inflight: 0,
  planMs: 0,
  budget: {} as Record<string, number>,
};

function kindOf(id: string, type: string): SphereKind {
  if (type === "raster-dem" || type === "raster") return "dem";
  if (type === "geojson") return "tiny";
  return DETAIL_SRC.includes(id) ? "vector" : "light";
}

function worldOf(lon: number, lat: number): [number, number] {
  const r = (lat * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
}
const [ax0, ay1] = worldOf(AREA_LONLAT[0], AREA_LONLAT[1]);
const [ax1, ay0] = worldOf(AREA_LONLAT[2], AREA_LONLAT[3]);
const AREA: [number, number, number, number] = [ax0, ay0, ax1, ay1];

/** How MapLibre picks the levels of this tile manager (see TileManager.update / coveringTiles). */
export function sourceOf(id: string, tm: ManagerLike, terrain: boolean): SphereSource {
  const s = tm._source;
  if (tm.usedForTerrain)
    return {
      id,
      tileSize: tm.tileSize ?? s.tileSize,
      round: false,
      minzoom: s.minzoom ?? 0,
      maxzoom: s.maxzoom ?? 22,
      reparse: !!s.reparseOverscaled,
      lod: lodOf(id),
    };
  const detail = DETAIL_SRC.includes(id);
  return {
    id,
    // detail sources pick their level with a smaller size than they report (detail.ts)
    tileSize: detail ? detailTileSize(terrain) : s.tileSize,
    round: !!s.roundZoom,
    minzoom: s.minzoom ?? 0,
    maxzoom: s.maxzoom ?? 22,
    reparse: detail ? false : !!s.reparseOverscaled,
    lod: lodOf(id),
  };
}

/** A GeoJSON source known to hold nothing right now (selected route, own route, hover …). */
export function emptyGeojson(src: SourceLike): boolean {
  const d = src._data;
  if (src.type !== "geojson" || !d || d.url) return false;
  if (d.updateable) return d.updateable.size === 0;
  const g = d.geojson;
  if (!g) return false;
  if (g.type === "FeatureCollection") return !g.features?.length;
  if (g.type === "Feature") return !g.geometry;
  return false;
}

/**
 * An empty GeoJSON source makes no tiles: MapLibre would cut, send and decode empty tiles for every
 * view (measured: 13 empty sources, ≈ 1'000 empty tiles per pan in 3D, each a little work on the main
 * thread). While empty it counts as unused when the tiles are chosen; with data it works as before.
 */
function quietWhenEmpty(tm: ManagerLike): void {
  if (tm.__quiet || tm._source.type !== "geojson" || typeof tm.update !== "function") return;
  tm.__quiet = true;
  const update = tm.update;
  tm.update = function (this: ManagerLike, ...args: unknown[]) {
    if (!emptyGeojson(this._source)) return update.apply(this, args);
    const used = this.used;
    this.used = false;
    try {
      return update.apply(this, args);
    } finally {
      this.used = used;
    }
  };
}

/** Count the reloads of a tile manager (data or style changed: its memory is emptied). */
function countReloads(tm: ManagerLike): void {
  if (tm.__gen !== undefined || typeof tm.reload !== "function") return;
  tm.__gen = 0;
  const reload = tm.reload;
  tm.reload = function (this: ManagerLike, ...args: unknown[]) {
    this.__gen = (this.__gen ?? 0) + 1;
    return reload.apply(this, args);
  };
}

/** Copy of MapLibre's DEM border fill (tile_manager_raster_dem.ts): heights across the border. */
function fillBorder(tile: TileLike, border: TileLike): void {
  const dx = border.tileID.canonical.x - tile.tileID.canonical.x;
  const dy = border.tileID.canonical.y - tile.tileID.canonical.y;
  if ((dx === 0 && dy === 0) || Math.abs(dx) > 1 || Math.abs(dy) > 1) return;
  if (!tile.dem || !border.dem) return;
  tile.needsHillshadePrepare = true;
  tile.needsTerrainPrepare = true;
  tile.needsColorReliefPrepare = true;
  tile.dem.backfillBorder(border.dem, dx, dy);
  const n = tile.neighboringTiles?.[border.tileID.key];
  if (n) n.backfilled = true;
}

/** Fill the borders between `tile` and its neighbours, in view or in memory, both ways. */
function backfill(tm: ManagerLike, tile: TileLike): void {
  if (!tile.dem || !tile.neighboringTiles) return;
  for (const key of Object.keys(tile.neighboringTiles)) {
    const other = tm._inViewTiles.getTileById(key) ?? tm._outOfViewCache.getByKey(key) ?? undefined;
    if (!other?.dem) continue;
    if (!tile.neighboringTiles[key].backfilled) fillBorder(tile, other);
    if (!other.neighboringTiles?.[tile.tileID.key]?.backfilled) fillBorder(other, tile);
  }
}

/** set by {@link startSphere}: load the tiles of these views first (walking simulator) */
let alongHook: ((cams: AheadCam[] | null) => void) | null = null;

/**
 * Walking simulator (DECISIONS Nr. 107): the camera follows a known track, so the views a few
 * seconds ahead are known. Their tiles are loaded first, before the camera gets there, and the
 * usual plan by the motion of the camera pauses meanwhile (also at rest). Look-around (Nr. 110):
 * the views all around the eye. `null`: back to normal. Returns false when the sphere does not run.
 */
export function sphereAlong(cams: AheadCam[] | null): boolean {
  if (!alongHook) return false;
  alongHook(cams);
  return true;
}

/**
 * Keep the sphere for `map` (call once the style is loaded). Returns false and does nothing when
 * MapLibre's internals are not as expected.
 */
export function startSphere(map: MlMap): boolean {
  // dev server only: measurements compare with and without (window.__noSphere)
  if (import.meta.env.DEV && (window as unknown as { __noSphere?: boolean }).__noSphere)
    return false;
  const m = map as unknown as MapInternals;
  const managers = () => m.style?.tileManagers ?? {};
  const ok = Object.values(managers()).every(
    (tm) =>
      tm &&
      tm._outOfViewCache &&
      typeof tm._outOfViewCache.add === "function" &&
      typeof tm._outOfViewCache.setMaxSize === "function" &&
      typeof tm._outOfViewCache.has === "function" &&
      typeof tm._inViewTiles?.getTileById === "function" &&
      typeof tm._source?.loadTile === "function",
  );
  if (!ok || !Object.keys(managers()).length) return false;

  let TileC: TileCtor | null = null;
  let IdC: IdCtor | null = null;
  /** the classes MapLibre builds tiles with, taken from a tile it made */
  const learn = (): boolean => {
    if (TileC && IdC) return true;
    for (const tm of Object.values(managers()))
      for (const t of tm._inViewTiles.getAllTiles?.() ?? []) {
        if (!t?.tileID) continue;
        TileC = t.constructor as TileCtor;
        IdC = t.tileID.constructor as IdCtor;
        return true;
      }
    return false;
  };

  let queue: Job[] = [];
  const inflight = new Set<string>();
  let running = 0;
  let moving = false;
  let budget: Record<string, number> = {};
  /** camera and sources of the last plan at rest */
  let planned = "";
  /** dev: tiles of the last plan at rest, "source|oz/z/x/y" */
  let lastKeys = new Set<string>();

  /**
   * each source's out-of-view cache: its share of the sphere and room for tiles just seen – this is
   * the memory cap (replaces MapLibre's size by the view, 16 levels × tiles across)
   */
  const sizeCache = (id: string, tm: ManagerLike) => {
    const c = tm._outOfViewCache;
    const size = Math.ceil((budget[id] ?? 0) * CACHE_SHARE) + 32;
    if (c.__floor === undefined) {
      const set = c.setMaxSize.bind(c);
      c.setMaxSize = () => set(c.__floor ?? 0);
    }
    c.__floor = size;
    c.setMaxSize(size);
  };

  const viewOf = (velocity?: SphereView["velocity"]): SphereView => {
    const c = map.getCenter();
    const el = map.getContainer();
    return {
      center: [c.lng, c.lat],
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      width: el.clientWidth,
      height: el.clientHeight,
      terrain: !!map.getTerrain(),
      velocity,
      minZoom: map.getMinZoom(),
      maxZoom: map.getMaxZoom(),
      maxPitch: map.getMaxPitch(),
    };
  };

  const active = () =>
    Object.entries(managers()).filter(
      ([, tm]) =>
        (tm.used || tm.usedForTerrain) && TILED.has(tm._source.type) && !emptyGeojson(tm._source),
    );
  const quiet = () => {
    for (const tm of Object.values(managers())) {
      quietWhenEmpty(tm);
      countReloads(tm);
    }
  };
  quiet();
  map.on("styledata", quiet);

  /** a new plan for the current camera; `velocity`: only the tiles ahead of the motion */
  const plan = (velocity?: SphereView["velocity"]) => {
    if (!learn()) return;
    const t0 = performance.now();
    const v = viewOf(velocity);
    const list = active();
    const inView = (tm: ManagerLike) => Math.max(8, tm._inViewTiles.getAllTiles().length);
    budget = sphereBudget(
      list.map(([id, tm]) => ({ id, kind: kindOf(id, tm._source.type), weight: inView(tm) })),
      BYTES,
    );
    sphereStats.budget = budget;
    const jobs: Job[] = [];
    for (const [id, tm] of list) {
      if (!velocity) sizeCache(id, tm);
      // while moving: only the heavy sources (swisstopo map, relief heights), little work per plan
      const kind = kindOf(id, tm._source.type);
      if (velocity && (kind === "light" || kind === "tiny")) continue;
      if (
        import.meta.env.DEV &&
        kind === "tiny" &&
        (globalThis as { __sphereNoTiny?: boolean }).__sphereNoTiny
      )
        continue;
      const src = sourceOf(id, tm, v.terrain);
      const max = velocity ? Math.ceil(inView(tm) * 1.5) : budget[id];
      const tiles = sphereTiles(v, src, max, AREA);
      const per = inView(tm);
      tiles.forEach((t, i) => jobs.push({ id, tm, t, prio: i / per, ahead: !!velocity }));
    }
    jobs.sort((a, b) => a.prio - b.prio);
    if (import.meta.env.DEV && !velocity)
      lastKeys = new Set(jobs.map((j) => `${j.id}|${j.t.oz}/${j.t.z}/${j.t.x}/${j.t.y}`));
    queue = jobs;
    sphereStats.planned = jobs.length;
    sphereStats.planMs = Math.round(performance.now() - t0);
    pump();
  };

  const have = (tm: ManagerLike, id: IdLike) =>
    !!tm._inViewTiles.getTileById(id.key) || tm._outOfViewCache.has(id);

  const load = async (job: Job) => {
    const { tm, t } = job;
    const id = new IdC!(t.oz, 0, t.z, t.x, t.y);
    const key = `${job.id}|${id.key}`;
    if (inflight.has(key) || have(tm, id)) {
      sphereStats.skipped++;
      return;
    }
    inflight.add(key);
    running++;
    sphereStats.inflight = running;
    const tile = new TileC!(id, tm._source.tileSize * id.overscaleFactor());
    const gen = tm.__gen;
    try {
      await tm._source.loadTile(tile);
      // data or style changed meanwhile: MapLibre emptied this memory, the tile is stale
      if (tm.__gen !== gen) {
        void tm._source.unloadTile?.(tile);
        sphereStats.skipped++;
        return;
      }
      if (tile.aborted || !tile.hasData()) {
        sphereStats.failed++;
        return;
      }
      if (tile.state === "loading" || tile.state === "reloading") tile.state = "loaded";
      // the map loaded it itself meanwhile: keep that one
      if (have(tm, id)) {
        void tm._source.unloadTile?.(tile);
        sphereStats.skipped++;
        return;
      }
      backfill(tm, tile);
      tm._outOfViewCache.add(id, tile, tile.getExpiryTimeout());
      sphereStats.loaded++;
    } catch {
      sphereStats.failed++;
    } finally {
      inflight.delete(key);
      running--;
      sphereStats.inflight = running;
      pump();
    }
  };

  /** the walking simulator plans ahead along its track (see {@link sphereAlong}) */
  let along = false;
  alongHook = (cams) => {
    if (!cams) {
      along = false;
      return;
    }
    if (!learn()) return;
    along = true;
    const v = viewOf();
    const jobs: Job[] = [];
    for (const [id, tm] of active()) {
      const kind = kindOf(id, tm._source.type);
      if (kind === "tiny") continue;
      const per = Math.max(8, tm._inViewTiles.getAllTiles().length);
      const tiles = alongTiles(cams, v, sourceOf(id, tm, v.terrain), per * cams.length, AREA);
      tiles.forEach((t, i) => jobs.push({ id, tm, t, prio: i / per, ahead: true }));
    }
    jobs.sort((a, b) => a.prio - b.prio);
    queue = jobs;
    sphereStats.planned = jobs.length;
    pump();
  };

  const pump = () => {
    // along a track: only the views ahead on it
    const limit = moving ? (along ? PARALLEL_ALONG : PARALLEL_MOVING) : PARALLEL_IDLE;
    while (running < limit && queue.length) {
      const job = queue.shift()!;
      // while moving only what lies ahead; the rest waits for the next rest
      if (moving && !job.ahead) {
        queue = [];
        return;
      }
      void load(job);
    }
  };

  // relief heights the map loads itself: fill their borders with neighbours held in memory
  map.on("data", (ev) => {
    const e = ev as unknown as { sourceId?: string; tile?: TileLike };
    if (!e.tile?.dem || !e.sourceId) return;
    const tm = managers()[e.sourceId];
    if (tm) backfill(tm, e.tile);
  });

  // motion: speed of the camera over the last moments, the tiles ahead of it
  let last: { t: number; b: number; z: number; p: number; c: maplibregl.LngLat } | null = null;
  let lastPlan = 0;
  const sample = () => ({
    t: performance.now(),
    b: map.getBearing(),
    z: map.getZoom(),
    p: map.getPitch(),
    c: map.getCenter(),
  });
  map.on("movestart", () => {
    moving = true;
    planned = "";
    last = sample();
    queue = queue.filter((j) => j.ahead);
  });
  map.on("move", () => {
    if (!last) return;
    const cur = sample();
    const dt = (cur.t - last.t) / 1000;
    if (dt < 0.15) return;
    // the old centre now lies where the view came from: the view moves the other way
    const el = map.getContainer();
    const prev = map.project(last.c);
    const vel = {
      dx: (el.clientWidth / 2 - prev.x) / dt,
      dy: (el.clientHeight / 2 - prev.y) / dt,
      bearing: (((((cur.b - last.b + 540) % 360) + 360) % 360) - 180) / dt,
      zoom: (cur.z - last.z) / dt,
      pitch: (cur.p - last.p) / dt,
    };
    last = cur;
    if (along) return;
    if (cur.t - lastPlan > 400) {
      lastPlan = cur.t;
      plan(vel);
    }
  });
  map.on("moveend", () => {
    moving = false;
  });
  // at rest: a new plan only when the camera or the drawn sources changed since the last one
  const signature = () => {
    const c = map.getCenter();
    const ids = active()
      .map(([id]) => id)
      .join(",");
    return [
      c.lng.toFixed(6),
      c.lat.toFixed(6),
      map.getZoom().toFixed(3),
      map.getPitch().toFixed(1),
      map.getBearing().toFixed(1),
      !!map.getTerrain(),
      ids,
    ].join("|");
  };
  map.on("idle", () => {
    // standing at eye height (look-around, simulator): the views given by sphereAlong come first
    if (along) return;
    const sig = signature();
    if (sig === planned) return;
    planned = sig;
    plan();
  });
  map.on("terrain", () => plan());
  if (import.meta.env.DEV)
    (window as unknown as { __sphere: unknown }).__sphere = {
      stats: sphereStats,
      plan,
      queued: () => queue.length,
      planned: (key: string) => lastKeys.has(key),
      keys: () => [...lastKeys],
    };
  plan();
  return true;
}
