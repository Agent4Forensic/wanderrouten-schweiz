/** Map drawing for "Eigene Route": option lines, the planned route (once), hour marks, pins. */
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { fitCamera } from "./fit";
import { CAT_COLOR as OVERVIEW_CAT_COLOR } from "../map/overview";

/** same colours as the catalogue routes (DECISIONS Nr. 92) */
export const CAT_COLOR = [OVERVIEW_CAT_COLOR[0], OVERVIEW_CAT_COLOR[1], OVERVIEW_CAT_COLOR[2]];
const ALT_COLOR = "#5b6470";
const HL_COLOR = "#c2410c";
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const CATALOG_LAYERS = [
  "routes-casing",
  "routes-line",
  "routes-line-routed",
  "routes-hit",
  "route-starts",
  "route-clusters",
  "hover-start",
];

let map: MlMap | null = null;
const pins = new Map<string, maplibregl.Marker>();

const src = (id: string) => map?.getSource(id) as GeoJSONSource | undefined;

export function attachOwnLayers(m: MlMap): void {
  map = m;
  for (const id of ["own-alt", "own-route", "own-marks", "own-cursor"])
    if (!m.getSource(id)) m.addSource(id, { type: "geojson", data: EMPTY });
  const round = { "line-cap": "round", "line-join": "round" } as const;
  const w = (a: number, b: number, c: number) =>
    ["interpolate", ["linear"], ["zoom"], 8, a, 12, b, 16, c] as maplibregl.ExpressionSpecification;
  m.addLayer({
    id: "own-alt-casing",
    type: "line",
    source: "own-alt",
    layout: round,
    paint: {
      "line-color": "#ffffff",
      "line-width": ["case", ["==", ["get", "hl"], 1], 9, 5],
      "line-opacity": 0.9,
    },
  });
  m.addLayer({
    id: "own-alt-line",
    type: "line",
    source: "own-alt",
    layout: { ...round, "line-sort-key": ["get", "hl"] },
    paint: {
      "line-color": ["case", ["==", ["get", "hl"], 1], HL_COLOR, ALT_COLOR],
      "line-width": ["case", ["==", ["get", "hl"], 1], 5, 2.5],
      "line-opacity": ["case", ["==", ["get", "hl"], 1], 1, 0.75],
    },
  });
  m.addLayer({
    id: "own-alt-hit",
    type: "line",
    source: "own-alt",
    paint: { "line-color": "#000000", "line-width": 16, "line-opacity": 0 },
  });
  m.addLayer({
    id: "own-route-casing",
    type: "line",
    source: "own-route",
    layout: round,
    paint: { "line-color": "#ffffff", "line-width": w(6, 8, 11), "line-opacity": 0.95 },
  });
  m.addLayer({
    id: "own-route-line",
    type: "line",
    source: "own-route",
    layout: round,
    paint: {
      "line-color": ["match", ["get", "cat"], 1, CAT_COLOR[1], 2, CAT_COLOR[2], CAT_COLOR[0]],
      "line-width": w(3.5, 5, 7),
    },
  });
  m.addLayer({
    id: "own-marks",
    type: "circle",
    source: "own-marks",
    paint: {
      "circle-radius": 11,
      "circle-color": "#ffffff",
      "circle-stroke-color": "#1f2a24",
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "viewport",
    },
  });
  m.addLayer({
    id: "own-marks-label",
    type: "symbol",
    source: "own-marks",
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Frutiger Neue Condensed Bold"],
      "text-size": 11,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#1f2a24" },
  });
  m.addLayer({
    id: "own-cursor",
    type: "circle",
    source: "own-cursor",
    paint: {
      "circle-radius": 7,
      "circle-color": HL_COLOR,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 2.5,
      "circle-pitch-alignment": "map",
    },
  });
}

/** hide the catalogue overview while planning (it would compete with the own lines) */
export function setCatalogVisible(on: boolean): void {
  for (const id of CATALOG_LAYERS)
    if (map?.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}

export function setAlternatives(lines: [number, number][][], hl: number | null): void {
  src("own-alt")?.setData({
    type: "FeatureCollection",
    features: lines.map((c, i) => ({
      type: "Feature",
      properties: { i, hl: i === hl ? 1 : 0 },
      geometry: { type: "LineString", coordinates: c },
    })),
  });
}

export function setRoute(parts: { cat: number; coords: [number, number][] }[]): void {
  src("own-route")?.setData({
    type: "FeatureCollection",
    features: parts.map((p) => ({
      type: "Feature",
      properties: { cat: p.cat },
      geometry: { type: "LineString", coordinates: p.coords },
    })),
  });
}

export function setMarks(marks: { label: string; lon: number; lat: number }[]): void {
  src("own-marks")?.setData({
    type: "FeatureCollection",
    features: marks.map((m) => ({
      type: "Feature",
      properties: { label: m.label },
      geometry: { type: "Point", coordinates: [m.lon, m.lat] },
    })),
  });
}

export function setCursor(p: [number, number] | null): void {
  src("own-cursor")?.setData(
    p
      ? {
          type: "FeatureCollection",
          features: [
            { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } },
          ],
        }
      : EMPTY,
  );
}

/** Pin with a letter (A start, B target/turnaround, C end). null removes it. */
export function setPin(letter: "A" | "B" | "C", at: [number, number] | null, title = ""): void {
  const old = pins.get(letter);
  if (!at) {
    old?.remove();
    pins.delete(letter);
    return;
  }
  if (old) {
    old.setLngLat(at);
    old.getElement().title = title;
    old.getElement().setAttribute("aria-label", title || letter);
    return;
  }
  const el = document.createElement("div");
  el.className = `own-pin own-pin-${letter.toLowerCase()}`;
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", title || letter);
  el.title = title;
  el.textContent = letter;
  const mk = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(at);
  if (map) mk.addTo(map);
  pins.set(letter, mk);
}

export function clearOwn(): void {
  setAlternatives([], null);
  setRoute([]);
  setMarks([]);
  setCursor(null);
  for (const k of [...pins.keys()]) setPin(k as "A", null);
}

/** steepest tilt for an overview: the far side of many lines would be tiny beyond that */
const FIT_MAX_PITCH = 60;

/**
 * Show all coordinates, also in 3D: the zoom comes from a perspective projection (fit.ts), since
 * `fitBounds` ignores the tilt and lets the near part of the lines run off the bottom edge.
 */
export function fitTo(coords: [number, number][], padLeft = 40): void {
  if (!map || !coords.length) return;
  const canvas = map.getCanvas();
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pitch = Math.min(map.getPitch(), FIT_MAX_PITCH);
  // a tilted map shows less at the bottom edge (near) than the zoom suggests: keep more room there
  const padding = { top: 70, bottom: pitch > 0 ? 90 : 60, left: padLeft, right: 80 };
  const cam = fitCamera({
    points: coords,
    width,
    height,
    padding,
    pitch,
    bearing: map.getBearing(),
    fov: map.getVerticalFieldOfView(),
    minZoom: map.getMinZoom(),
    maxZoom: 15,
  });
  if (!cam) return;
  map.easeTo({
    center: cam.center,
    zoom: cam.zoom,
    pitch,
    bearing: map.getBearing(),
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
    duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600,
  });
}
