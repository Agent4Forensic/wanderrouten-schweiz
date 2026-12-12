/**
 * Public transport stops from the timetable (data/stops.json, GTFS opentransportdata.swiss).
 *
 * - Calm symbols per kind of transport: rail, metro and ship stops from zoom 10.5 (with the
 *   overlay "Bahn und Bergbahnen"), bus, tram and mountain-railway stops from zoom 13 (overlay
 *   "Hütten und Haltestellen"). Names from 12 / 15.
 * - They replace the station circles and the bus-stop squares of the base vector tiles
 *   (`ov-station`, `ov-station-label`, `tk-stop`), so a stop is drawn once. Without the file the
 *   base tiles' symbols stay.
 * - Click → info window with all lines (ui/stops.ts). Stops at start/end of the selected route are
 *   ringed (petrol, like the lifts).
 * The data is local; nothing here goes to the network.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import "../styles/stops.css";
import { loadStops } from "../data/load";
import {
  indexStops,
  stopFeatures,
  stopsForRoute,
  STOP_ZOOM,
  type StopIndex,
  type StopMode,
  type StopsData,
} from "../logic/stops";
import { getState, routeById, subscribe } from "../state/store";
import { ownMode } from "../ownroute/mode";
import { liftStationHitAt } from "./lifts";
import { stopLegendHtml, stopPopupContent } from "../ui/stops";

const HL_COLOR = "#0e7490";
const SRC_ID = "pt-stops";
/** base-tile layers our stops replace */
const REPLACED = ["ov-station", "ov-station-label", "tk-stop"];
const HIT_LAYERS = ["pt-stops-major", "pt-stops-minor"];
const ATTR =
  'Fahrplan: <a href="https://opentransportdata.swiss" target="_blank" rel="noopener noreferrer">opentransportdata.swiss</a>';

let mapRef: MlMap | null = null;
let data: StopsData | null = null;
let index: StopIndex | null = null;
let popup: maplibregl.Popup | null = null;

export function stopIndex(): Promise<StopIndex | null> {
  return loadStops().then((d) => (d ? (index ??= indexStops(d)) : null));
}

/** Load the stops when first needed (zoom ≥ 9.5 or a route selected) and add the layers. */
export function attachStops(map: MlMap, legendEl?: HTMLElement | null): void {
  mapRef = map;
  let asked = false;
  const need = () => {
    if (asked) return;
    if (map.getZoom() < STOP_ZOOM.major - 1 && !getState().selectedId) return;
    asked = true;
    void loadStops().then((d) => {
      if (!d || mapRef !== map) return;
      data = d;
      index ??= indexStops(d);
      addLayers(map, d);
      const body = legendEl?.querySelector(".legend-body");
      if (body && !body.querySelector(".legend-stops"))
        body.insertAdjacentHTML("beforeend", stopLegendHtml(d, STOP_ZOOM));
      applyRouteHighlight();
    });
  };
  map.on("zoomend", need);
  need();
  subscribe((s, prev) => {
    if (s.selectedId !== prev.selectedId) {
      need();
      applyRouteHighlight();
    }
  });
}

const SYMBOL: Record<StopMode, string> = {
  rail: "pt-rail",
  metro: "pt-metro",
  ship: "pt-ship",
  tram: "pt-tram",
  bus: "pt-bus",
  funicular: "pt-lift",
  aerial: "pt-lift",
  other: "pt-other",
};

function addLayers(map: MlMap, d: StopsData): void {
  if (map.getSource(SRC_ID)) return;
  addImages(map);
  // visibility follows the overlay toggles that held the replaced layers
  const vis = (id: string) =>
    map.getLayer(id) && map.getLayoutProperty(id, "visibility") === "none" ? "none" : "visible";
  const majorVis = vis("ov-station");
  const minorVis = vis("tk-stop");
  for (const id of REPLACED) if (map.getLayer(id)) map.removeLayer(id);

  map.addSource(SRC_ID, { type: "geojson", data: stopFeatures(d), attribution: ATTR });
  const before = map.getLayer("route-starts") ? "route-starts" : undefined;
  const icon = ["match", ["get", "m"], ...Object.entries(SYMBOL).flat(), "pt-other"];
  const L = (l: unknown) => l as maplibregl.LayerSpecification;
  const symbol = (id: string, big: 0 | 1, minzoom: number, labelZoom: number, v: string) =>
    L({
      id,
      type: "symbol",
      source: SRC_ID,
      minzoom,
      filter: ["==", ["get", "big"], big],
      layout: {
        visibility: v,
        "icon-image": icon,
        "icon-size": ["interpolate", ["linear"], ["zoom"], minzoom, 0.8, 16, 1.05],
        "icon-allow-overlap": true,
        "icon-pitch-alignment": "viewport",
        "text-field": ["step", ["zoom"], "", labelZoom, ["get", "n"]],
        "text-font": ["Frutiger Neue Condensed Medium"],
        "text-size": big ? 12 : 11,
        "text-anchor": big ? "top" : "left",
        "text-offset": big ? [0, 0.75] : [0.8, 0],
        "text-max-width": 9,
        "text-optional": true,
        "symbol-sort-key": big ? 1 : 3,
      },
      paint: {
        "text-color": big ? "#3d423f" : "#4b524e",
        "text-halo-color": "rgba(255, 255, 255, 0.92)",
        "text-halo-width": 1.3,
      },
    });
  const layers = [
    // ring around the stops at start/end of the selected route (always on, also zoomed out)
    L({
      id: "pt-stops-hl",
      type: "circle",
      source: SRC_ID,
      minzoom: 8,
      filter: ["in", ["get", "i"], ["literal", []]],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 8, 6, 14, 11],
        "circle-color": "rgba(14, 116, 144, 0.12)",
        "circle-stroke-color": HL_COLOR,
        "circle-stroke-width": 2.5,
        "circle-pitch-alignment": "viewport",
      },
    }),
    symbol("pt-stops-minor", 0, STOP_ZOOM.minor, STOP_ZOOM.minorLabel, minorVis),
    symbol("pt-stops-major", 1, STOP_ZOOM.major, STOP_ZOOM.majorLabel, majorVis),
  ];
  for (const l of layers) map.addLayer(l, before);
  wire(map);
}

/** Ring the timetable stops at start and end of the selected route. */
function applyRouteHighlight(): void {
  const map = mapRef;
  if (!map || !index || !map.getLayer("pt-stops-hl")) return;
  const r = routeById(getState().selectedId);
  const ids: number[] = [];
  if (r) {
    const rs = stopsForRoute(index, r);
    for (const s of [rs.start, rs.end]) if (s) ids.push(s.i);
  }
  map.setFilter("pt-stops-hl", ["in", ["get", "i"], ["literal", ids]]);
}

// ------------------------------------------------------------------------------------------
// interaction
// ------------------------------------------------------------------------------------------

function hitAt(map: MlMap, pt: maplibregl.Point): { i: number; c: [number, number] } | null {
  if (!data) return null;
  const layers = HIT_LAYERS.filter(
    (id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none",
  );
  if (!layers.length) return null;
  const box: [maplibregl.PointLike, maplibregl.PointLike] = [
    [pt.x - 6, pt.y - 6],
    [pt.x + 6, pt.y + 6],
  ];
  const f = map.queryRenderedFeatures(box, { layers })[0];
  if (!f) return null;
  return {
    i: Number(f.properties.i),
    c: (f.geometry as GeoJSON.Point).coordinates as [number, number],
  };
}

/** True if a click here belongs to a stop (layers.ts then keeps the route selected). */
export function stopHitAt(pt: maplibregl.Point): boolean {
  return !!mapRef && !ownMode.active && !!hitAt(mapRef, pt);
}

function wire(map: MlMap): void {
  const canvas = map.getCanvas();
  map.on("mousemove", (e: MapMouseEvent) => {
    if (ownMode.active) return;
    if (hitAt(map, e.point)) canvas.style.cursor = "pointer";
  });
  map.on("click", (e: MapMouseEvent) => {
    if (ownMode.active || liftStationHitAt(e.point)) return; // a lift station wins (own window)
    const h = hitAt(map, e.point);
    if (h) openPopup(h.i, h.c);
  });
}

function openPopup(i: number, c: [number, number]): void {
  const map = mapRef;
  const s = data?.stops[i];
  if (!map || !s || !data) return;
  popup?.remove();
  popup = new maplibregl.Popup({
    maxWidth: "340px",
    offset: 10,
    focusAfterOpen: false,
    className: "stop-popup-wrap",
  })
    .setLngLat(c)
    .setDOMContent(stopPopupContent(data, s, new Date()))
    .addTo(map);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
}

// ------------------------------------------------------------------------------------------
// symbols (drawn on a canvas, like the tactical symbols)
// ------------------------------------------------------------------------------------------

function icon(map: MlMap, id: string, css: number, draw: (g: CanvasRenderingContext2D) => void) {
  if (map.hasImage(id) || typeof document === "undefined") return;
  const ratio = 2;
  const c = document.createElement("canvas");
  c.width = c.height = css * ratio;
  const g = c.getContext("2d");
  if (!g) return;
  g.scale(ratio, ratio);
  draw(g);
  const img = g.getImageData(0, 0, c.width, c.height);
  map.addImage(
    id,
    { width: c.width, height: c.height, data: new Uint8Array(img.data.buffer) },
    { pixelRatio: ratio },
  );
}

function addImages(map: MlMap): void {
  const circle = (stroke: string, dot: boolean) => (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.arc(7, 7, 4.6, 0, Math.PI * 2);
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 2.2;
    g.strokeStyle = stroke;
    g.stroke();
    if (dot) {
      g.beginPath();
      g.arc(7, 7, 1.7, 0, Math.PI * 2);
      g.fillStyle = stroke;
      g.fill();
    }
  };
  icon(map, "pt-rail", 14, circle("#3f4542", false));
  icon(map, "pt-metro", 14, circle("#3f4542", true));
  icon(map, "pt-ship", 14, circle("#2c6aa8", false));
  // same small square as the former bus-stop symbol of the tactical map (legend unchanged)
  const square = (dot: boolean) => (g: CanvasRenderingContext2D) => {
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#4b524e";
    g.lineWidth = 1.6;
    g.fillRect(1.5, 1.5, 7, 7);
    g.strokeRect(1.5, 1.5, 7, 7);
    if (dot) {
      g.fillStyle = "#4b524e";
      g.fillRect(4, 4, 2, 2);
    }
  };
  icon(map, "pt-bus", 10, square(false));
  icon(map, "pt-tram", 10, square(true));
  icon(map, "pt-lift", 12, (g) => {
    g.beginPath();
    g.moveTo(6, 1.2);
    g.lineTo(10.8, 6);
    g.lineTo(6, 10.8);
    g.lineTo(1.2, 6);
    g.closePath();
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = "#2f3b48";
    g.stroke();
  });
  icon(map, "pt-other", 8, (g) => {
    g.beginPath();
    g.arc(4, 4, 2.4, 0, Math.PI * 2);
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 1.3;
    g.strokeStyle = "#6b716d";
    g.stroke();
  });
}
