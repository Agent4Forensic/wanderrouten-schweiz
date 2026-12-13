/**
 * Small map of the Gipfelbuch: the same base map as the app (createStyle + the light swisstopo
 * base map of applyMapLook), flat, with the climbed summits as marks. No 3D, no tile prefetch.
 */
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import { createStyle, SWISS_BOUNDS } from "../map/basemap";
import { applyMapLook } from "../map/createMap";
import type { SummitEntry } from "./book";

maplibregl.setWorkerUrl(workerUrl);

const SRC = "gb-summits";

export interface MiniMap {
  show(list: SummitEntry[], selected: string | null): void;
  focus(e: SummitEntry): void;
}

function fc(list: SummitEntry[], selected: string | null): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: list
      .filter((e) => e.lon != null && e.lat != null)
      .map((e) => ({
        type: "Feature",
        id: undefined,
        geometry: { type: "Point", coordinates: [e.lon!, e.lat!] },
        properties: { id: e.id, name: e.name, sel: e.id === selected ? 1 : 0, ele: e.ele ?? -1 },
      })),
  };
}

export function createMiniMap(el: HTMLElement, onSelect: (id: string) => void): MiniMap {
  const map = new maplibregl.Map({
    container: el,
    style: createStyle(),
    bounds: SWISS_BOUNDS,
    fitBoundsOptions: { padding: 12 },
    minZoom: 6.3,
    maxZoom: 16,
    maxPitch: 0,
    pitchWithRotate: false,
    dragRotate: false,
    renderWorldCopies: false,
    attributionControl: { compact: true },
    cooperativeGestures: true,
    locale: {
      "CooperativeGesturesHandler.WindowsHelpText": "Strg + Mausrad zum Zoomen der Karte",
      "CooperativeGesturesHandler.MacHelpText": "⌘ + Mausrad zum Zoomen der Karte",
      "CooperativeGesturesHandler.MobileHelpText": "Mit zwei Fingern verschieben",
      "NavigationControl.ZoomIn": "Hineinzoomen",
      "NavigationControl.ZoomOut": "Herauszoomen",
    },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  let data = fc([], null);
  let pendingFit: SummitEntry[] | null = null;
  let ready = false;
  let lastKey = "";

  const fit = (list: SummitEntry[]) => {
    const pts = list.filter((e) => e.lon != null && e.lat != null);
    if (!pts.length) {
      map.fitBounds(SWISS_BOUNDS, { padding: 12, duration: 0 });
      return;
    }
    const b = new maplibregl.LngLatBounds();
    for (const e of pts) b.extend([e.lon!, e.lat!]);
    map.fitBounds(b, { padding: 48, maxZoom: 11, duration: 0 });
  };

  map.on("load", () => {
    void applyMapLook(map).catch(() => undefined);
    map.addSource(SRC, { type: "geojson", data });
    map.addLayer({
      id: "gb-dot",
      type: "circle",
      source: SRC,
      paint: {
        "circle-radius": ["case", ["==", ["get", "sel"], 1], 8, 5.5],
        "circle-color": "#c2410c",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ["case", ["==", ["get", "sel"], 1], 3, 2],
      },
    });
    map.addLayer({
      id: "gb-name",
      type: "symbol",
      source: SRC,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Frutiger Neue Regular"],
        "text-size": ["case", ["==", ["get", "sel"], 1], 14, 12],
        "text-offset": [0, -1.3],
        "text-anchor": "bottom",
        "text-optional": true,
        "symbol-sort-key": ["-", 0, ["get", "sel"]],
      },
      paint: {
        "text-color": "#1c1c19",
        "text-halo-color": "rgba(255,255,255,0.92)",
        "text-halo-width": 1.6,
      },
    });
    map.on("click", "gb-dot", (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) onSelect(id);
    });
    map.on("mouseenter", "gb-dot", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "gb-dot", () => (map.getCanvas().style.cursor = ""));
    ready = true;
    if (pendingFit) fit(pendingFit);
    pendingFit = null;
  });
  new ResizeObserver(() => map.resize()).observe(el);

  return {
    show(list, selected) {
      data = fc(list, selected);
      const src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined;
      src?.setData(data);
      // a new selection keeps the view; another set of summits (year filter, import) fits anew
      const key = list.map((e) => e.id).join(",");
      if (key === lastKey) return;
      lastKey = key;
      if (ready) fit(list);
      else pendingFit = list;
    },
    focus(e) {
      if (e.lon == null || e.lat == null) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      map.flyTo({
        center: [e.lon, e.lat],
        zoom: Math.max(map.getZoom(), 12),
        duration: reduce ? 0 : 900,
      });
    },
  };
}
