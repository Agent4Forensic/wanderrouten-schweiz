import * as maplibregl from "maplibre-gl";
import { lonLatToTile } from "../logic/tiles";
import { isTauri, tileSchemeUrl } from "../platform/native";
import { packBase, packMapBusy } from "../platform/settings";

type MlMap = maplibregl.Map;

/**
 * Local tile store: every map tile (relief/terrain, vector map, swisstopo rasters) is kept in the
 * browser's Cache Storage on this device. A tile is fetched from the internet once; afterwards it
 * comes straight from the disk, also after a restart. On top, tiles are loaded ahead in the
 * background (whole of Switzerland at overview zooms, the area around the view one and two levels
 * out and in, and the selected route in full detail), so zooming and panning do not flicker.
 */
const CACHE = "wr-tiles-v1";
const PROTOCOL = "wrc";
/** keep the store below a few hundred MB: oldest tiles go first */
const MAX_ENTRIES = 40_000;
const TRIM_TO = 30_000;

const CACHED_HOSTS =
  /^https:\/\/(vectortiles\d?\.geo\.admin\.ch\/|s3\.amazonaws\.com\/elevation-tiles-prod\/|wmts\.geo\.admin\.ch\/)/;

export const DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const VT = (name: string) =>
  `https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.${name}.vt/v1.0.0/{z}/{x}/{y}.pbf`;
export const BASE_VT_URL = VT("base");
export const RELIEF_VT_URL = VT("relief");

/** the vectortiles0…4 mirrors serve the same tiles: one cache entry for all of them */
const cacheKey = (url: string) => url.replace(/\/\/vectortiles\d\./, "//vectortiles.");

let store: Promise<Cache | null> | null = null;
function openStore(): Promise<Cache | null> {
  store ??= (typeof caches === "undefined" ? Promise.resolve(null) : caches.open(CACHE)).catch(
    () => null,
  );
  return store;
}

const inflight = new Map<string, Promise<ArrayBuffer>>();

/** Tile bytes: from the local store, else from the network (and then stored). */
export function getTile(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const key = cacheKey(url);
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    if (isTauri()) {
      const res = await fetch(tileSchemeUrl(url));
      if (!res.ok) throw new Error(`Kachel ${res.status}`);
      return res.arrayBuffer();
    }
    const cache = await openStore();
    const hit = await cache?.match(key, { ignoreVary: true, ignoreSearch: false });
    if (hit) return hit.arrayBuffer();
    const res = await fetch(url, { signal, mode: "cors" });
    if (!res.ok) throw new Error(`Kachel ${res.status}`);
    const buf = await res.arrayBuffer();
    if (cache)
      void cache
        .put(
          key,
          // only the type: a stored "Vary" header would make later look-ups miss
          new Response(buf.slice(0), {
            headers: { "content-type": res.headers.get("content-type") ?? "" },
          }),
        )
        .catch(() => undefined);
    return buf;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

let registered = false;
/** Register the "wrc://" protocol; MapLibre then loads matching tiles through {@link getTile}. */
export function registerTileCache(): void {
  if (registered) return;
  registered = true;
  // no abort: a started download finishes and lands in the store (shared by all waiting requests)
  maplibregl.addProtocol(PROTOCOL, async (params) => {
    const buf = await getTile(params.url.slice(PROTOCOL.length + 3));
    // tile index (TileJSON) and sprite index are JSON; tiles, fonts and sprite images are bytes
    if (params.type === "json")
      return { data: JSON.parse(new TextDecoder().decode(buf)) as object };
    // own copy: MapLibre hands the buffer to a worker (transfer), shared requests must not clash
    return { data: buf.slice(0) };
  });
  if (isTauri()) return; // size cap and persistence: done by the Rust tile store
  void navigator.storage?.persist?.().catch(() => false);
  void trimStore();
}

/** everything the map loads from the known hosts goes through the local store, not only tiles */
const LOCAL_TYPES = new Set(["Tile", "Glyphs", "Source", "SpriteImage", "SpriteJSON"]);

/** `transformRequest` for the map: route tiles of the known hosts through the local store. */
export function tileRequest(url: string, type?: string): maplibregl.RequestParameters | undefined {
  if (type && LOCAL_TYPES.has(type) && CACHED_HOSTS.test(url))
    return { url: `${PROTOCOL}://${url}` };
  return undefined;
}

async function trimStore(): Promise<void> {
  const cache = await openStore();
  if (!cache) return;
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  // Cache Storage keeps insertion order: drop the oldest
  for (const k of keys.slice(0, keys.length - TRIM_TO)) await cache.delete(k);
}

/* ---------- loading ahead ---------- */

type Bbox = [number, number, number, number];
/** Switzerland with a small margin [W, S, E, N] */
export const CH_BBOX: Bbox = [5.9, 45.78, 10.55, 47.85];

export { lonLatToTile };

/** All tile URLs of `template` covering `bbox` at zoom levels `z0`…`z1`. */
export function tileUrls(template: string, bbox: Bbox, z0: number, z1: number): string[] {
  const out: string[] = [];
  for (let z = z0; z <= z1; z++) {
    const [x0, y0] = lonLatToTile(bbox[0], bbox[3], z);
    const [x1, y1] = lonLatToTile(bbox[2], bbox[1], z);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        out.push(
          template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)),
        );
  }
  return out;
}

const queue: string[][] = [[], [], []]; // priority 0 (selected route) … 2 (overview)
const queued = new Set<string>();
let running = 0;
const PARALLEL = 4;
let mapRef: MlMap | null = null;
let waiting = false;

/** Queue tiles for loading ahead; lower `prio` runs first. Already known tiles are skipped. */
export function prefetch(urls: string[], prio: 0 | 1 | 2 = 2): void {
  for (const u of urls) {
    const k = cacheKey(u);
    if (queued.has(k)) continue;
    queued.add(k);
    queue[prio].push(u);
  }
  pump();
}

function next(): string | undefined {
  for (const q of queue) if (q.length) return q.shift();
  return undefined;
}

function pump(): void {
  while (running < PARALLEL) {
    // while the map itself loads or moves, its own tiles come first
    if (mapRef && (mapRef.isMoving() || !mapRef.areTilesLoaded())) {
      if (!waiting) {
        waiting = true;
        mapRef.once("idle", () => {
          waiting = false;
          pump();
        });
      }
      return;
    }
    const url = next();
    if (!url) return;
    running++;
    void getTile(url)
      .catch(() => undefined)
      .finally(() => {
        running--;
        pump();
      });
  }
}

const expand = (b: Bbox, f: number): Bbox => {
  const dx = (b[2] - b[0]) * f;
  const dy = (b[3] - b[1]) * f;
  return [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
};
const clip = (b: Bbox): Bbox => [
  Math.max(b[0], CH_BBOX[0]),
  Math.max(b[1], CH_BBOX[1]),
  Math.min(b[2], CH_BBOX[2]),
  Math.min(b[3], CH_BBOX[3]),
];

/** Tell the Rust loader when the map moves or loads its own tiles (it waits meanwhile). */
function wirePackBusy(map: MlMap): void {
  let busy = false;
  const set = (b: boolean) => {
    if (b === busy) return;
    busy = b;
    void packMapBusy(b).catch(() => undefined);
  };
  map.on("movestart", () => set(true));
  map.on("idle", () => set(false));
}

/**
 * Start loading ahead for this map:
 * - at once (in the background): relief and map of all Switzerland up to the regional zoom
 * - after each move: the view one and two levels further out (zooming out), and one level in
 */
export function startPrefetch(map: MlMap): void {
  mapRef = map;
  if (isTauri()) {
    // desktop: the Rust loader keeps the overview of all Switzerland (same levels as below),
    // throttled, skips what is stored, waits while the map moves (src-tauri/src/pack.rs)
    wirePackBusy(map);
    void packBase().catch(() => undefined);
  } else {
    // all of Switzerland once into the local store (a few thousand tiles, then never again)
    prefetch(tileUrls(DEM_URL, CH_BBOX, 5, 12), 2);
    prefetch(tileUrls(BASE_VT_URL, CH_BBOX, 5, 12), 2);
    prefetch(tileUrls(RELIEF_VT_URL, CH_BBOX, 5, 11), 2);
  }
  // one map only (Nr. 78): no raster map looks loaded ahead; aerial image and slope on demand
  map.on("moveend", () => {
    const z = Math.round(map.getZoom());
    const b = map.getBounds();
    const view: Bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const out = clip(expand(view, 0.75));
    const urls = [
      ...tileUrls(DEM_URL, out, Math.max(5, z - 2), Math.min(14, z - 1)),
      ...tileUrls(BASE_VT_URL, out, Math.max(5, z - 2), Math.min(14, z - 1)),
    ];
    // one level in, around the centre (where you are about to zoom)
    const c = map.getCenter();
    const span = Math.max(view[2] - view[0], view[3] - view[1]) / 4;
    const inner = clip([c.lng - span, c.lat - span, c.lng + span, c.lat + span]);
    urls.push(...tileUrls(DEM_URL, inner, Math.min(14, z + 1), Math.min(14, z + 1)));
    // cap per move: the overview prefetch and the selected route keep their turn
    prefetch(urls.slice(0, 400), 1);
  });
}

/** Load the area of the selected route in full 3D detail (relief to the finest level). */
export function prefetchRoute(coords: [number, number][]): void {
  if (!coords.length) return;
  let b: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords)
    b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  // ~1.5 km around the track: the slopes you look at from the route
  const m = 0.02;
  b = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
  prefetch(
    [
      ...tileUrls(DEM_URL, b, 12, 14),
      ...tileUrls(BASE_VT_URL, b, 11, 14),
      ...tileUrls(RELIEF_VT_URL, b, 11, 14),
    ],
    0,
  );
}
