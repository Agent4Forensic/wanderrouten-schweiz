/**
 * "Weg zum Gipfel" on the map (DECISIONS Nr. 101): a small mark below each summit dot where a
 * path reaches the summit (or ends just below it), from data/summitpaths.json. Click → info:
 * which path, signed or not, SAC scale and visibility (OSM or estimated from the aerial image),
 * and what the swisstopo base map shows there right now. Switched with "Wanderwegnetz".
 */
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import {
  parseSummitWays,
  summitWayFacts,
  summitWayIcon,
  summitWayText,
  type SummitWay,
  type SummitWayDoc,
} from "../logic/summitways";
import { unsignedKindLabel } from "../logic/trailinfo";
import { TRAIL_COLOR, UNSIGNED_CLASSES, UNSIGNED_COLOR } from "./tactical";

const SRC = "summitways";
export const SUMMITWAY_LAYER = "tk-summit-way";
const MIN_ZOOM = 12;

let mapRef: MlMap | null = null;
let rows: SummitWay[] = [];
let popup: maplibregl.Popup | null = null;

function icon(map: MlMap, id: string, color: string, near: boolean): void {
  if (map.hasImage(id) || typeof document === "undefined") return;
  const ratio = 2;
  const css = 14;
  const c = document.createElement("canvas");
  c.width = c.height = css * ratio;
  const g = c.getContext("2d");
  if (!g) return;
  g.scale(ratio, ratio);
  // a zigzag path climbing to the top (the summit dot sits just above the mark)
  const pts: [number, number][] = [
    [3, 13],
    [10, 10],
    [4, 6.5],
    [9.5, 3.2],
    [7, 1],
  ];
  const drawn = near ? pts.slice(0, 4) : pts;
  for (const [w, col] of [
    [3.6, "rgba(255,255,255,0.95)"],
    [1.7, color],
  ] as const) {
    g.lineWidth = w;
    g.strokeStyle = col;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.setLineDash(near && w < 3 ? [2, 1.4] : []);
    g.beginPath();
    drawn.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
  const img = g.getImageData(0, 0, c.width, c.height);
  map.addImage(
    id,
    { width: c.width, height: c.height, data: new Uint8Array(img.data.buffer) },
    { pixelRatio: ratio },
  );
}

function fc(list: SummitWay[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: list.flatMap((s, i) => {
      const ic = summitWayIcon(s);
      if (!ic) return [];
      return [
        {
          type: "Feature",
          id: i,
          geometry: { type: "Point", coordinates: [s.lon, s.lat] },
          properties: { i, icon: ic, ele: s.ele },
        } as GeoJSON.Feature,
      ];
    }),
  };
}

/** Load the summit check and add the layer (once); visibility follows the trail layers. */
export async function attachSummitWays(map: MlMap, beforeId?: string): Promise<void> {
  mapRef = map;
  icon(map, "sw-signed", TRAIL_COLOR[1], false);
  icon(map, "sw-unsigned", UNSIGNED_COLOR, false);
  icon(map, "sw-near", UNSIGNED_COLOR, true);
  try {
    const res = await fetch(new URL("./data/summitpaths.json", document.baseURI));
    if (!res.ok) return;
    rows = parseSummitWays((await res.json()) as SummitWayDoc);
  } catch {
    return;
  }
  if (!map.getSource(SRC)) map.addSource(SRC, { type: "geojson", data: fc(rows) });
  else (map.getSource(SRC) as GeoJSONSource).setData(fc(rows));
  if (map.getLayer(SUMMITWAY_LAYER)) return;
  const on = map.getLayer("tk-trail-hit")
    ? map.getLayoutProperty("tk-trail-hit", "visibility") !== "none"
    : true;
  map.addLayer(
    {
      id: SUMMITWAY_LAYER,
      type: "symbol",
      source: SRC,
      minzoom: MIN_ZOOM,
      layout: {
        visibility: on ? "visible" : "none",
        "icon-image": ["get", "icon"],
        "icon-size": ["interpolate", ["linear"], ["zoom"], MIN_ZOOM, 0.8, 15, 1.1],
        // below the summit dot; the name stands above it (overlays.ts)
        "icon-offset": [0, 10],
        "icon-allow-overlap": ["step", ["zoom"], false, 13.5, true],
        "icon-ignore-placement": true,
        "symbol-sort-key": ["-", 0, ["get", "ele"]],
      },
      paint: {
        "icon-opacity": ["interpolate", ["linear"], ["zoom"], MIN_ZOOM, 0, MIN_ZOOM + 0.5, 1],
      },
    },
    beforeId && map.getLayer(beforeId) ? beforeId : undefined,
  );
}

/* ---------- live check of the swisstopo base map ---------- */

const R = 6_371_000;
function distM(aLon: number, aLat: number, bLon: number, bLat: number): number {
  const kx = (Math.PI / 180) * R * Math.cos((aLat * Math.PI) / 180);
  const ky = (Math.PI / 180) * R;
  return Math.hypot((bLon - aLon) * kx, (bLat - aLat) * ky);
}
function segDist(p: [number, number], a: number[], b: number[]): number {
  const kx = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * kx;
  const ay = a[1] - p[1];
  const bx = (b[0] - p[0]) * kx;
  const by = b[1] - p[1];
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
  return distM(0, p[1], (ax + t * dx) / kx, p[1] + ay + t * dy);
}

/** Nearest way of the swisstopo base tiles currently loaded: (label, metres) or null. */
export function baseMapWayNear(
  map: MlMap,
  lon: number,
  lat: number,
  maxM = 250,
): { label: string; dist: number; signed: boolean } | null {
  if (!map.getSource("swissbase")) return null;
  let best: { label: string; dist: number; signed: boolean } | null = null;
  for (const f of map.querySourceFeatures("swissbase", { sourceLayer: "transportation" })) {
    const p = f.properties;
    const signed = typeof p.sac_scale === "string";
    if (!signed && !UNSIGNED_CLASSES.includes(String(p.class))) continue;
    const g = f.geometry;
    const lines =
      g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
    for (const l of lines)
      for (let i = 0; i < l.length - 1; i++) {
        const d = segDist([lon, lat], l[i], l[i + 1]);
        if (d <= maxM && (!best || d < best.dist))
          best = {
            dist: d,
            signed,
            label: signed ? "signalisierter Weg" : `${unsignedKindLabel(p)} (nicht signalisiert)`,
          };
      }
  }
  return best;
}

/* ---------- click ---------- */

function row(dl: HTMLElement, term: string, value: string, muted = false): void {
  const div = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = term;
  const dd = document.createElement("dd");
  dd.textContent = value;
  if (muted) dd.className = "muted";
  div.append(dt, dd);
  dl.append(div);
}

export function summitWayHitAt(pt: maplibregl.Point): boolean {
  const map = mapRef;
  if (!map?.getLayer(SUMMITWAY_LAYER)) return false;
  if (map.getLayoutProperty(SUMMITWAY_LAYER, "visibility") === "none") return false;
  const f = map.queryRenderedFeatures(
    [
      [pt.x - 6, pt.y - 6],
      [pt.x + 6, pt.y + 6],
    ],
    { layers: [SUMMITWAY_LAYER] },
  )[0];
  const s = f ? rows[Number(f.properties.i)] : undefined;
  if (!s) return false;
  openSummitWayPopup(map, s);
  return true;
}

export function openSummitWayPopup(map: MlMap, s: SummitWay): void {
  const root = document.createElement("div");
  root.className = "trail-popup";
  const head = document.createElement("p");
  head.className = "trail-popup-kind";
  head.textContent = `${s.name} (${s.ele.toLocaleString("de-CH")} m) – Weg zum Gipfel`;
  root.append(head);
  const dl = document.createElement("dl");
  dl.className = "lift-facts";
  row(dl, "Erfasst", summitWayText(s));
  for (const [t, v, m] of summitWayFacts(s)) row(dl, t, v, m);
  const base = baseMapWayNear(map, s.lon, s.lat);
  row(
    dl,
    "Grundkarte swisstopo",
    base
      ? `${base.label}, ${Math.round(base.dist)} m vom Gipfelpunkt`
      : map.getZoom() >= 12
        ? "kein Weg im Umkreis von 250 m"
        : "ungeprüft (näher heranzoomen)",
    !base,
  );
  if (s.src === "osm")
    row(dl, "Im Planer", "nutzbar, mit Warnung „nicht signalisiert“ (Gipfel als Ziel setzen)");
  root.append(dl);
  const src = document.createElement("p");
  src.className = "lift-popup-src";
  src.textContent =
    "Gipfel: swissNAMES3D; Wege: swissTLM3D (© swisstopo) und OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL); Luftbild-Schätzung: SWISSIMAGE (© swisstopo), eigene Auswertung. Nicht signalisierte Wege: Zustand ungeprüft.";
  root.append(src);
  popup?.remove();
  popup = new maplibregl.Popup({
    maxWidth: "320px",
    offset: 14,
    focusAfterOpen: false,
    className: "lift-popup-wrap",
  })
    .setLngLat([s.lon, s.lat])
    .setDOMContent(root)
    .addTo(map);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
}
