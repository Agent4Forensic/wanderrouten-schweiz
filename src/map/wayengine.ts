/**
 * Way engine on the map (DECISIONS Nr. 108): the ways that only one source knows, drawn from the
 * routable network tiles (data/trailgraph) – "nur OpenStreetMap" (the swisstopo base map shows no
 * way there) and "nur swisstopo" (the national map has the way, OpenStreetMap not). Both are not
 * signed, coloured apart from the signed network and from each other; a click names the origin.
 * Tiles are fetched and decoded in a worker; only tiles in view (zoom ≥ MIN_ZOOM) are loaded.
 */
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import {
  ORIGIN_LABEL,
  ORIGIN_NOTE,
  ORIGIN_OSM,
  ORIGIN_COLOR,
  ORIGIN_TLM,
  type EnginePiece,
} from "../logic/wayengine";
import { SAC_LABEL, VIS_LABEL } from "../logic/trailinfo";
import { SURF_LABEL, WAY_LABEL } from "../ownroute/ways";
import type { EngineTileRequest, EngineTileResponse } from "./wayengine.worker";
import { sectionAt, wayClassOf, wayClassRows } from "../logic/wayclass";
import { nearestEdge } from "./tactical";
import { cameraNow } from "./lookaround";

const SRC = "wayengine";
export const WAYENGINE_LAYERS = ["we-halo", "we-line", "we-hit"];
const MIN_ZOOM = 12;
const MAX_TILES = 16;
const KEEP_TILES = 48;

let mapRef: MlMap | null = null;
let worker: Worker | null = null;
const tiles = new Map<string, EnginePiece[]>();
const pending = new Set<string>();
let popup: maplibregl.Popup | null = null;
let timer = 0;
/** tiles in view and the arrivals they were drawn with: the same again needs no new data (Nr. 113) */
let drawnSig = "";
let arrivals = 0;

const tileUrl = (key: string) =>
  new URL(`./data/trailgraph/t/${key}.bin.gz`, document.baseURI).href;

function keysInView(map: MlMap): string[] {
  // at eye height: the cells around the eye, the same while turning on the spot (the view reaches to
  // the horizon, a line of a few pixels is not seen beyond a few kilometres) (Nr. 113)
  if (map.getContainer().classList.contains("look-active")) {
    const eye = cameraNow(map);
    if (eye) {
      const ex = Math.floor(eye.lon * 10);
      const ey = Math.floor(eye.lat * 10);
      const near: string[] = [];
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) near.push(`${ex + dx}_${ey + dy}`);
      return near;
    }
  }
  const b = map.getBounds();
  const x0 = Math.floor(b.getWest() * 10);
  const x1 = Math.floor(b.getEast() * 10);
  const y0 = Math.floor(b.getSouth() * 10);
  const y1 = Math.floor(b.getNorth() * 10);
  const out: string[] = [];
  const c = map.getCenter();
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${x}_${y}`);
  // nearest to the centre first; a tilted 3D view can reach far – cap the count
  const cx = c.lng * 10;
  const cy = c.lat * 10;
  const d = (k: string) => {
    const [x, y] = k.split("_").map(Number);
    return (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
  };
  return out.sort((a, b2) => d(a) - d(b2)).slice(0, MAX_TILES);
}

function fc(keys: string[]): GeoJSON.FeatureCollection {
  const seen = new Set<string>();
  const features: GeoJSON.Feature[] = [];
  for (const k of keys)
    for (const p of tiles.get(k) ?? []) {
      // an edge is stored in every tile it touches: draw it once
      const id = `${p.edge}:${p.coords[0][0]}`;
      if (seen.has(id)) continue;
      seen.add(id);
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: p.coords },
        properties: {
          o: p.origin,
          w: p.way,
          s: p.surf,
          sac: p.sac,
          v: p.vis,
          k: p.kletter ? 1 : 0,
          e: p.edge,
          len: Math.round(p.edgeLen),
        },
      });
    }
  return { type: "FeatureCollection", features };
}

function visible(map: MlMap): boolean {
  return !!map.getLayer("we-line") && map.getLayoutProperty("we-line", "visibility") !== "none";
}

function refresh(): void {
  const map = mapRef;
  if (!map || !map.getSource(SRC)) return;
  if (map.getZoom() < MIN_ZOOM - 0.3 || !visible(map)) return;
  const keys = keysInView(map);
  for (const k of keys)
    if (!tiles.has(k) && !pending.has(k)) {
      pending.add(k);
      getWorker().postMessage({ key: k, url: tileUrl(k) } satisfies EngineTileRequest);
    }
  // a camera set every frame (walking simulator) ends a move with every frame: hand the source new
  // data only when other tiles are in view or new ones arrived (≈ 2 MB to the worker each time)
  const sig = `${arrivals}|${[...keys].sort().join(",")}`;
  if (sig !== drawnSig) {
    drawnSig = sig;
    (map.getSource(SRC) as GeoJSONSource).setData(fc(keys));
  }
  // forget far tiles
  if (tiles.size > KEEP_TILES)
    for (const k of [...tiles.keys()]) {
      if (tiles.size <= KEEP_TILES) break;
      if (!keys.includes(k)) tiles.delete(k);
    }
}

function schedule(): void {
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    refresh();
  }, 120);
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./wayengine.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<EngineTileResponse>) => {
      pending.delete(ev.data.key);
      tiles.set(ev.data.key, ev.data.pieces);
      arrivals++;
      schedule();
    };
  }
  return worker;
}

/** Add the layers (below the signed network) and follow the view; visibility = "Wanderwegnetz". */
export function attachWayEngine(map: MlMap, beforeId?: string): void {
  mapRef = map;
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: "geojson", data: fc([]), tolerance: 0.2, buffer: 16 });
    drawnSig = "";
  }
  if (map.getLayer("we-line")) return;
  const on = map.getLayer("tk-trail-hit")
    ? map.getLayoutProperty("tk-trail-hit", "visibility") !== "none"
    : true;
  const vis = on ? "visible" : "none";
  const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  const color = [
    "match",
    ["get", "o"],
    ORIGIN_OSM,
    ORIGIN_COLOR[ORIGIN_OSM],
    ORIGIN_COLOR[ORIGIN_TLM],
  ];
  const width = ["interpolate", ["linear"], ["zoom"], 12, 1.1, 14, 1.8, 16, 2.6, 18, 3.4];
  const opacity = ["interpolate", ["linear"], ["zoom"], MIN_ZOOM, 0, MIN_ZOOM + 0.6, 0.85];
  map.addLayer(
    {
      id: "we-halo",
      type: "line",
      source: SRC,
      minzoom: MIN_ZOOM,
      layout: { visibility: vis, "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "rgba(255,255,255,0.85)",
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2.6, 14, 3.6, 16, 4.8, 18, 6],
        "line-opacity": opacity,
      },
    } as unknown as maplibregl.LineLayerSpecification,
    before,
  );
  map.addLayer(
    {
      id: "we-line",
      type: "line",
      source: SRC,
      minzoom: MIN_ZOOM,
      layout: { visibility: vis, "line-join": "round" },
      paint: {
        "line-color": color,
        "line-width": width,
        "line-opacity": opacity,
        // Fahrweg (2) longer dashes, Wegspur (4) dotted-ish, paths dashed
        "line-dasharray": [
          "match",
          ["get", "w"],
          2,
          ["literal", [5, 1.6]],
          4,
          ["literal", [0.8, 1.8]],
          ["literal", [3, 1.6]],
        ],
      },
    } as unknown as maplibregl.LineLayerSpecification,
    before,
  );
  map.addLayer(
    {
      id: "we-hit",
      type: "line",
      source: SRC,
      minzoom: MIN_ZOOM,
      layout: { visibility: vis },
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 12 },
    } as unknown as maplibregl.LineLayerSpecification,
    before,
  );
  map.on("moveend", schedule);
  map.on("styledata", schedule);
  schedule();
}

/* ---------- click ---------- */

function row(dl: HTMLElement, term: string, value: string, muted = false): HTMLElement {
  const div = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = term;
  const dd = document.createElement("dd");
  dd.textContent = value;
  if (muted) dd.className = "muted";
  div.append(dt, dd);
  dl.append(div);
  return dd;
}

const fmtM = (m: number) =>
  m < 1000
    ? `${Math.round(m).toLocaleString("de-CH")} m`
    : `${(m / 1000).toFixed(1).replace(".", ",")} km`;

/** Click on a way of the engine layer: own info window. */
export function wayEngineHitAt(pt: maplibregl.Point, at?: maplibregl.LngLat): boolean {
  const map = mapRef;
  if (!map?.getLayer("we-hit") || !visible(map)) return false;
  const f = map.queryRenderedFeatures(
    [
      [pt.x - 5, pt.y - 5],
      [pt.x + 5, pt.y + 5],
    ],
    { layers: ["we-hit"] },
  )[0];
  if (!f) return false;
  openWayEnginePopup(map, f.properties as Record<string, number>, at ?? map.unproject(pt));
  return true;
}

export function openWayEnginePopup(
  map: MlMap,
  p: Record<string, number>,
  at: maplibregl.LngLat,
): void {
  const o = Number(p.o);
  const root = document.createElement("div");
  root.className = "trail-popup";
  const head = document.createElement("p");
  head.className = "trail-popup-kind";
  head.textContent = "Nicht signalisierter Weg";
  const sw = document.createElement("span");
  sw.className = "trail-popup-sw";
  sw.style.background = ORIGIN_COLOR[o] ?? "#4a4339";
  sw.setAttribute("aria-hidden", "true");
  head.prepend(sw);
  root.append(head);
  const dl = document.createElement("dl");
  dl.className = "lift-facts";
  row(dl, "Herkunft", ORIGIN_LABEL[o] ?? "ungeprüft");
  const way = Number(p.w);
  row(dl, "Wegart", `${WAY_LABEL[way] ?? "ungeprüft"}${Number(p.k) ? ", Klettersteig" : ""}`, !way);
  const surf = Number(p.s);
  row(dl, "Belag", SURF_LABEL[surf] ?? "ungeprüft", !surf);
  const sac = Number(p.sac);
  row(dl, "SAC-Skala", sac ? `${SAC_LABEL[sac]} (OpenStreetMap)` : "ungeprüft", !sac);
  const vis = Number(p.v);
  row(dl, "Sichtbarkeit", vis ? `${VIS_LABEL[vis]} (OpenStreetMap)` : "ungeprüft", !vis);
  const cls = row(dl, "Einstufung", "wird geladen …", true);
  row(dl, "Abschnitt", `${fmtM(Number(p.len))} bis zur nächsten Verzweigung`);
  row(
    dl,
    "Im Planer",
    "nutzbar mit Warnung „nicht signalisiert“ (Schalter unter „Eigene Route“ → Vorlieben)",
  );
  root.append(dl);
  const src = document.createElement("p");
  src.className = "lift-popup-src";
  src.textContent = `${ORIGIN_NOTE[o] ?? ""} Keine Wegweiser und Markierungen, Zustand ungeprüft. Quellen: swissTLM3D (© swisstopo), OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL); Abgleich eigene Auswertung.`;
  root.append(src);
  popup?.remove();
  popup = new maplibregl.Popup({
    maxWidth: "320px",
    offset: 8,
    focusAfterOpen: false,
    className: "lift-popup-wrap",
  })
    .setLngLat(at)
    .setDOMContent(root)
    .addTo(map);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
  void fillWayClass(cls, Number(p.e), sac, at);
}

/**
 * Replace the placeholder row `dd` by the estimated classification of the section at `at`
 * (stage 3); used here and by the trail info window of the base map (tactical.ts).
 */
export async function fillWayClass(
  dd: HTMLElement,
  edgeId: number,
  sac: number,
  at: maplibregl.LngLat,
): Promise<void> {
  const [secs, hit] = await Promise.all([
    wayClassOf(edgeId, at.lng, at.lat),
    nearestEdge(at.lng, at.lat, 25, (e) => e.id === edgeId),
  ]);
  const frac = hit && hit.edge.id === edgeId && hit.length > 0 ? hit.at / hit.length : 0.5;
  const rows = wayClassRows(secs ? sectionAt(secs, frac) : null, sac);
  const holder = dd.parentElement;
  const dl = holder?.parentElement;
  if (!holder || !dl) return;
  for (const [t, v, muted] of rows) {
    const div = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = t;
    const d2 = document.createElement("dd");
    d2.textContent = v;
    if (muted) d2.className = "muted";
    div.append(dt, d2);
    dl.insertBefore(div, holder);
  }
  holder.remove();
}
