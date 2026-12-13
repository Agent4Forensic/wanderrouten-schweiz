/**
 * Map drawing for "Eigene Route": option lines, the planned route (once), rides with mountain
 * transport (dashed, petrol – like the lift highlight), hour marks, numbered points (draggable).
 */
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { fitCamera } from "./fit";
import { CAT_COLOR as OVERVIEW_CAT_COLOR } from "../map/overview";

/** same colours as the catalogue routes (DECISIONS Nr. 92) */
export const CAT_COLOR = [
  OVERVIEW_CAT_COLOR[0],
  OVERVIEW_CAT_COLOR[1],
  OVERVIEW_CAT_COLOR[2],
  // [3] not signed (OSM, DECISIONS Nr. 101): dark grey, drawn with white gaps
  "#3d3a35",
];
const ALT_COLOR = "#5b6470";
const HL_COLOR = "#c2410c";
/** rides: same petrol as the lift highlight on the map (map/lifts.ts) */
export const RIDE_COLOR = "#0e7490";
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
  for (const id of ["own-alt", "own-route", "own-ride", "own-marks", "own-cursor"])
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
      "line-color": [
        "match",
        ["get", "cat"],
        1,
        CAT_COLOR[1],
        2,
        CAT_COLOR[2],
        3,
        CAT_COLOR[3],
        CAT_COLOR[0],
      ],
      "line-width": w(3.5, 5, 7),
    },
  });
  // not signed: white gaps on the dark line and the word along it – visible warning on the map
  m.addLayer({
    id: "own-route-unsigned",
    type: "line",
    source: "own-route",
    filter: ["==", ["get", "cat"], 3],
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": "#ffffff",
      "line-width": w(1.2, 1.8, 2.6),
      "line-dasharray": [1.2, 2.4],
    },
  });
  m.addLayer({
    id: "own-route-unsigned-label",
    type: "symbol",
    source: "own-route",
    minzoom: 12,
    filter: ["==", ["get", "cat"], 3],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 280,
      "text-field": "nicht signalisiert",
      "text-font": ["Frutiger Neue Condensed Bold"],
      "text-size": 12,
      "text-offset": [0, -1.1],
      "text-keep-upright": true,
    },
    paint: { "text-color": "#3d3a35", "text-halo-color": "#ffffff", "text-halo-width": 2 },
  });
  m.addLayer({
    id: "own-ride-casing",
    type: "line",
    source: "own-ride",
    layout: round,
    paint: { "line-color": "#ffffff", "line-width": w(5, 7, 9), "line-opacity": 0.95 },
  });
  m.addLayer({
    id: "own-ride-line",
    type: "line",
    source: "own-ride",
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-color": RIDE_COLOR,
      "line-width": w(2.5, 3.5, 5),
      "line-dasharray": [2, 1.2],
    },
  });
  m.addLayer({
    id: "own-ride-label",
    type: "symbol",
    source: "own-ride",
    minzoom: 11,
    layout: {
      "symbol-placement": "line-center",
      "text-field": ["get", "label"],
      "text-font": ["Frutiger Neue Condensed Bold"],
      "text-size": 12,
      "text-offset": [0, -1],
      "text-allow-overlap": false,
    },
    paint: { "text-color": RIDE_COLOR, "text-halo-color": "#ffffff", "text-halo-width": 2 },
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

/** Rides with mountain transport: lines per ride (label shown along the line). */
export function setRides(rides: { label: string; lines: [number, number][][] }[]): void {
  src("own-ride")?.setData({
    type: "FeatureCollection",
    features: rides.flatMap((r) =>
      r.lines
        .filter((l) => l.length >= 2)
        .map((l) => ({
          type: "Feature" as const,
          properties: { label: r.label },
          geometry: { type: "LineString" as const, coordinates: l },
        })),
    ),
  });
}

export interface MapPoint {
  key: string;
  /** shown in the pin: "A", "B", … */
  label: string;
  kind: "start" | "via" | "end" | "station";
  lon: number;
  lat: number;
  title: string;
}

/**
 * Points of the plan as pins. Draggable (mouse, touch); `onDrag` gets the key and the new position.
 * Keyboard users move points with the list in the panel (search, ↑/↓).
 */
export function setPoints(
  pts: MapPoint[],
  onDrag: ((key: string, lon: number, lat: number) => void) | null,
): void {
  const keep = new Set(pts.map((p) => p.key));
  for (const [k, mk] of pins)
    if (!keep.has(k)) {
      mk.remove();
      pins.delete(k);
    }
  for (const p of pts) {
    let mk = pins.get(p.key);
    if (!mk) {
      const el = document.createElement("div");
      // a click on a pin is not a click into the map (would set a new point)
      el.addEventListener("click", (e) => e.stopPropagation());
      mk = new maplibregl.Marker({ element: el, anchor: "center", draggable: !!onDrag });
      mk.setLngLat([p.lon, p.lat]);
      if (map) mk.addTo(map);
      const m = mk;
      m.on("dragend", () => {
        const ll = m.getLngLat();
        dragHandler?.(p.key, ll.lng, ll.lat);
      });
      pins.set(p.key, mk);
    }
    const el = mk.getElement();
    el.className = `own-pin own-pin-${p.kind}`;
    el.textContent = p.label;
    el.title = p.title;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", p.title);
    mk.setLngLat([p.lon, p.lat]);
    mk.setDraggable(!!onDrag);
  }
  dragHandler = onDrag;
}
let dragHandler: ((key: string, lon: number, lat: number) => void) | null = null;

export function clearOwn(): void {
  setAlternatives([], null);
  setRoute([]);
  setMarks([]);
  setCursor(null);
  setRides([]);
  setPoints([], null);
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
