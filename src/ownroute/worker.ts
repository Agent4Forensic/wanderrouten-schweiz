/// <reference lib="webworker" />
/**
 * Web Worker: hiking-network tiles, snapping, A* and the "Wege hierher" options. All graph work
 * runs here so the map and the panel never wait. Tiles are fetched by plain URL (browser cache /
 * the desktop app can serve them) and decoded once.
 */
import { decodeTile, gunzipIfNeeded } from "./graphcodec";
import { TrailGraph, type AccessPoint, type RouteOptions, type SnapPoint } from "./graph";
import { accessNear, chooseOptions } from "./options";
import { buildIndex, searchTargets, type SearchIndex, type TargetRow } from "./search";
import type { WorkerRequest, WorkerResponse } from "./protocol";

let base = "";
let graph: TrailGraph | null = null;
let ready: Promise<TrailGraph> | null = null;
let accessReady: Promise<void> | null = null;
let searchReady: Promise<SearchIndex> | null = null;
/** OSM summit crosses of the targets file: [name, lon, lat, z] */
let crossRows: [string, number, number, number | null][] = [];

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return gunzipIfNeeded(new Uint8Array(await res.arrayBuffer()));
}

async function fetchJsonGz<T>(url: string): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await fetchBytes(url))) as T;
}

function getGraph(): Promise<TrailGraph> {
  if (!ready) {
    ready = (async () => {
      const idx = await (await fetch(base + "index.json")).json();
      const g = new TrailGraph(
        async (key) => {
          try {
            return decodeTile(await fetchBytes(`${base}t/${key}.bin.gz`));
          } catch {
            return null;
          }
        },
        new Set(Object.keys(idx.tiles as Record<string, number>)),
      );
      graph = g;
      return g;
    })();
    ready.catch(() => (ready = null));
  }
  return ready;
}

async function withAccess(g: TrailGraph): Promise<void> {
  if (!accessReady) {
    accessReady = fetchJsonGz<{
      items: [string, number, number, number, number, number, number, string, string?, string?][];
    }>(base + "access.json.gz").then((doc) => {
      const pts: AccessPoint[] = doc.items.map(
        ([name, type, lon, lat, edge, frac, dist, near, fee, capacity]) => ({
          name,
          type,
          lon,
          lat,
          edge,
          frac,
          dist,
          near,
          // car parks: OSM fee/capacity as tagged (Nr. 111); older files have neither
          ...(fee ? { fee } : {}),
          ...(capacity ? { capacity } : {}),
        }),
      );
      g.setAccess(pts);
    });
    accessReady.catch(() => (accessReady = null));
  }
  return accessReady;
}

function getSearch(): Promise<SearchIndex> {
  if (!searchReady) {
    searchReady = fetchJsonGz<{ items: TargetRow[] }>(base + "targets.json.gz").then((d) => {
      crossRows = d.items
        .filter((r) => r[7] === 1)
        .map((r) => [r[0], r[2], r[3], r[4] ?? null] as [string, number, number, number | null]);
      return buildIndex(d.items);
    });
    searchReady.catch(() => (searchReady = null));
  }
  return searchReady;
}

async function handle(req: WorkerRequest): Promise<unknown> {
  switch (req.type) {
    case "init":
      base = req.base;
      void getGraph();
      return true;
    case "search": {
      const idx = await getSearch();
      return searchTargets(idx, req.query, req.center, req.limit ?? 12);
    }
    case "snap": {
      const g = await getGraph();
      return g.snap(req.lon, req.lat, req.maxM, req.signedOnly);
    }
    case "route": {
      const g = await getGraph();
      return g.route(req.from, req.to, req.opts);
    }
    case "options": {
      const g = await getGraph();
      await withAccess(g);
      const cands = await g.accessPaths(req.target as SnapPoint, req.dir, {
        ...(req.opts as RouteOptions),
        maxCostS: 6 * 3600,
        maxLenM: 20_000,
      });
      return chooseOptions(cands, g.access);
    }
    case "along": {
      const g = await getGraph();
      return g.along(req.lon, req.lat, req.maxM);
    }
    case "crosses": {
      await getSearch();
      return crossRows;
    }
    case "near": {
      const g = await getGraph();
      await withAccess(g);
      return accessNear(g.access, req.lon, req.lat, req.radiusM, req.types, req.limit ?? 6);
    }
  }
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  const t0 = performance.now();
  handle(req).then(
    (result) => {
      const msg: WorkerResponse = {
        id: req.id,
        ok: true,
        result,
        ms: performance.now() - t0,
        tiles: graph?.tilesLoaded ?? 0,
      };
      self.postMessage(msg);
    },
    (err: unknown) => {
      const msg: WorkerResponse = { id: req.id, ok: false, error: String(err), ms: 0, tiles: 0 };
      self.postMessage(msg);
    },
  );
};
