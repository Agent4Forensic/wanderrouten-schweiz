/**
 * Winter layers of the tactical map (DECISIONS Nr. 95), group "Winter" under "Ebenen":
 *
 * - Pisten und Skigebiete: data/ski-pistes.json (OSM) – lines in Swiss piste colours, ski areas
 *   as a faint fill; a click shows name, difficulty, length, heights (height model).
 * - Skitouren und Schneeschuhrouten: data/ski-tours.json (swisstopo with the SAC, Opendata BY) –
 *   the route network; a click lists the routes on that piece, "Auf der Karte zeigen" highlights
 *   one route.
 * - Wildruhezonen und Wildschutzgebiete: swisstopo WMTS (cantons/BAFU), raster as published,
 *   through the tile store like the slope layer. The vector data has cantonal terms of use that
 *   differ, so it is not bundled.
 *
 * Data files are loaded only when their layer is drawn for the first time. Mountain transport
 * (map/lifts.ts) stays above the pistes. With "automatisch nach Saison" the layers show only when
 * the season of the map is December–April.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import {
  areaPopupHtml,
  isSkiPistesData,
  isSkiToursData,
  pisteLegendHtml,
  pistePopupHtml,
  PISTE_COLOR,
  routeToken,
  segRoutes,
  TOUR_COLOR,
  tourLegendHtml,
  tourPopupHtml,
  wildlifeLegendHtml,
  winterLayerOn,
  type PisteRecord,
  type SkiAreaRecord,
  type SkiPistesData,
  type SkiToursData,
  type TourSegProps,
} from "../logic/ski";
import { TRAIL_LAYERS } from "./tactical";
import { liftHitAt, setSkiLiftsVisible } from "./lifts";
import { useOverlay, viaOverlay } from "./overlay";
import "../styles/ski.css";

export type WinterKey = "pistes" | "skitours" | "wildlife";

const BASE = "./data/";
const WMTS = "https://wmts.geo.admin.ch/1.0.0";
const SWISSTOPO_COVERAGE: [number, number, number, number] = [5.14, 45.4, 11.48, 48.23];
const OSM_ATTR =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende (ODbL)</a>';
const TOUR_ATTR =
  'Skirouten/Schneeschuhrouten: © <a href="https://www.swisstopo.admin.ch/de/schneesport-thema" target="_blank" rel="noopener noreferrer">swisstopo</a>, SAC';
const WILD_ATTR =
  'Wildruhezonen: Kantone, <a href="https://www.bafu.admin.ch" target="_blank" rel="noopener noreferrer">BAFU</a> (über swisstopo)';

export const SKI_ZOOM = { pistes: 9, labels: 13.5, tours: 9, wildlife: 8 };

/** our layer ids per key (bottom → top) */
export const SKI_LAYERS: Record<WinterKey, string[]> = {
  wildlife: ["ski-wild-wrz", "ski-wild-wts"],
  pistes: [
    "ski-area-fill",
    "ski-area-line",
    "ski-piste-casing",
    "ski-piste-line",
    "ski-piste-label",
    "ski-piste-hit",
  ],
  skitours: ["ski-tour-hl", "ski-tour-casing", "ski-tour-line", "ski-tour-hit"],
};
const HIT_LAYERS = ["ski-piste-hit", "ski-tour-hit"];

export interface SkiHandle {
  /** own switch of a winter layer (from the "Ebenen" panel) */
  setLayer(key: WinterKey, on: boolean): void;
  /** "automatisch nach Saison" */
  setAuto(on: boolean): void;
  /** season month of the map (1–12) */
  setMonth(month: number): void;
  /** effective visibility (switch and season) */
  isShown(key: WinterKey): boolean;
  /** highlight one tour route (index into the routes), null clears */
  showRoute(i: number | null): void;
  /** resolves when the data of the layers shown so far is loaded and drawn */
  ready(): Promise<void>;
}

let mapRef: MlMap | null = null;

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** Where to insert: below the mountain transport and the routes. */
function lineBefore(map: MlMap): string | undefined {
  for (const id of ["lifts-hl", "routes-casing"]) if (map.getLayer(id)) return id;
  return undefined;
}
/** Areas and rasters: below the hiking network. */
function areaBefore(map: MlMap): string | undefined {
  for (const id of [TRAIL_LAYERS[0], "ov-water-label"]) if (id && map.getLayer(id)) return id;
  return undefined;
}

const L = (l: unknown) => l as maplibregl.LayerSpecification;
const zw = (z0: number, a: number, z1: number, b: number) => [
  "interpolate",
  ["linear"],
  ["zoom"],
  z0,
  a,
  z1,
  b,
];

const PISTE_COLOR_EXPR = [
  "match",
  ["coalesce", ["get", "d"], ""],
  ["novice", "easy"],
  PISTE_COLOR.blue,
  "intermediate",
  PISTE_COLOR.red,
  ["advanced", "expert", "extreme"],
  PISTE_COLOR.black,
  "freeride",
  PISTE_COLOR.freeride,
  PISTE_COLOR.unknown,
];

export function pisteLayers(): maplibregl.LayerSpecification[] {
  const z = SKI_ZOOM.pistes;
  return [
    L({
      id: "ski-area-fill",
      type: "fill",
      source: "ski-areas",
      minzoom: z,
      paint: { "fill-color": "#7fa6cf", "fill-opacity": zw(9, 0.1, 14, 0.06) },
    }),
    L({
      id: "ski-area-line",
      type: "line",
      source: "ski-areas",
      minzoom: z,
      paint: {
        "line-color": "#5f86b0",
        "line-opacity": 0.55,
        "line-width": zw(9, 0.6, 14, 1.2),
        "line-dasharray": [4, 2],
      },
    }),
  ];
}

export function pisteLineLayers(): maplibregl.LayerSpecification[] {
  const z = SKI_ZOOM.pistes;
  const freeride = ["==", ["get", "d"], "freeride"];
  return [
    L({
      id: "ski-piste-casing",
      type: "line",
      source: "ski-pistes",
      minzoom: z + 1,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-opacity": 0.75,
        "line-width": zw(10, 2.4, 16, 6),
      },
    }),
    L({
      id: "ski-piste-line",
      type: "line",
      source: "ski-pistes",
      minzoom: z,
      layout: { "line-join": "round" },
      paint: {
        "line-color": PISTE_COLOR_EXPR,
        "line-opacity": zw(9, 0.7, 12, 0.92),
        "line-width": zw(9, 0.8, 16, 3.4),
        "line-dasharray": ["case", freeride, ["literal", [3, 1.6]], ["literal", [1, 0]]],
      },
    }),
    L({
      id: "ski-piste-label",
      type: "symbol",
      source: "ski-pistes-named",
      minzoom: SKI_ZOOM.labels,
      layout: {
        "symbol-placement": "line",
        "text-field": ["get", "label"],
        "text-font": ["Frutiger Neue Condensed Medium"],
        "text-size": 11,
        "text-padding": 20,
        "symbol-spacing": 320,
        "text-optional": true,
      },
      paint: {
        "text-color": PISTE_COLOR_EXPR,
        "text-halo-color": "rgba(255,255,255,0.92)",
        "text-halo-width": 1.4,
      },
    }),
    L({
      id: "ski-piste-hit",
      type: "line",
      source: "ski-pistes",
      minzoom: z + 2,
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 },
    }),
  ];
}

export function tourLayers(): maplibregl.LayerSpecification[] {
  const z = SKI_ZOOM.tours;
  const color = ["match", ["get", "k"], "w", TOUR_COLOR.w, TOUR_COLOR.s];
  const dash = [
    "match",
    ["coalesce", ["get", "a"], ""],
    "foot",
    ["literal", [0.6, 2]],
    "care",
    ["literal", [3, 2]],
    ["literal", [1, 0]],
  ];
  return [
    L({
      id: "ski-tour-hl",
      type: "line",
      source: "ski-tours",
      minzoom: 7,
      filter: ["in", "#none#", ["coalesce", ["get", "r"], ""]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#e8b23a", "line-opacity": 0.75, "line-width": zw(8, 5, 15, 11) },
    }),
    L({
      id: "ski-tour-casing",
      type: "line",
      source: "ski-tours",
      minzoom: z + 2,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.6, "line-width": zw(11, 2.6, 16, 5) },
    }),
    L({
      id: "ski-tour-line",
      type: "line",
      source: "ski-tours",
      minzoom: z,
      layout: { "line-join": "round" },
      paint: {
        "line-color": color,
        "line-opacity": zw(9, 0.45, 12, 0.9),
        // pieces with route information slightly stronger (swisstopo: white border)
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          ["case", ["has", "r"], 0.9, 0.6],
          16,
          ["case", ["has", "r"], 2.8, 2],
        ],
        "line-dasharray": dash,
      },
    }),
    L({
      id: "ski-tour-hit",
      type: "line",
      source: "ski-tours",
      minzoom: z + 2,
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 },
    }),
  ];
}

export function wildlifeLayers(): maplibregl.LayerSpecification[] {
  const raster = (id: string, src: string) =>
    L({
      id,
      type: "raster",
      source: src,
      minzoom: SKI_ZOOM.wildlife,
      paint: { "raster-opacity": zw(8, 0.5, 13, 0.6), "raster-fade-duration": 0 },
    });
  return [raster("ski-wild-wrz", "ski-wrz"), raster("ski-wild-wts", "ski-wts")];
}

export const wmtsSource = (layer: string): maplibregl.RasterSourceSpecification => ({
  type: "raster",
  tiles: [`${WMTS}/${layer}/default/current/3857/{z}/{x}/{y}.png`],
  tileSize: 256,
  bounds: SWISSTOPO_COVERAGE,
  minzoom: 7,
  // published for 1:5'000 and finer – z17 tiles are enough, closer MapLibre over-zooms them
  maxzoom: 17,
  attribution: WILD_ATTR,
});

/** Piste lines with a name or ref get a label "ref name". */
function namedPistes(d: SkiPistesData, byId: Map<string, PisteRecord>): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: d.geo.features.flatMap((f) => {
      const p = byId.get(f.properties.id);
      const label = [p?.ref, p?.n].filter(Boolean).join(" ");
      return label ? [{ ...f, properties: { ...f.properties, label } }] : [];
    }),
  };
}

/**
 * Add the winter layers. `opts.on`: own switches; `auto`: follow the season; `month`: season
 * month of the map. Returns the handle for the "Ebenen" panel.
 */
export function attachSki(
  map: MlMap,
  opts: {
    legend?: HTMLElement | null;
    on: Record<WinterKey, boolean>;
    auto: boolean;
    month: number;
  },
): SkiHandle {
  mapRef = map;
  const own = { ...opts.on };
  let auto = opts.auto;
  let month = opts.month;
  let tours: SkiToursData | null = null;
  const pisteById = new Map<string, PisteRecord>();
  const areaById = new Map<string, SkiAreaRecord>();
  const loading: Partial<Record<WinterKey, Promise<void>>> = {};
  /** failed loads are not retried by themselves (no loop when offline); switching on retries */
  const failed = new Set<WinterKey>();
  let popup: maplibregl.Popup | null = null;
  let hlRoute: number | null = null;

  const shown = (k: WinterKey) => winterLayerOn(own[k], auto, month);

  const legendBody = opts.legend?.querySelector(".legend-body");
  if (legendBody && !legendBody.querySelector(".legend-ski-pistes"))
    legendBody.insertAdjacentHTML(
      "beforeend",
      pisteLegendHtml() + tourLegendHtml() + wildlifeLegendHtml(),
    );

  const ensure = (k: WinterKey): Promise<void> => {
    const have = loading[k];
    if (have) return have;
    let p: Promise<void>;
    if (k === "wildlife") {
      if (!map.getSource("ski-wrz")) {
        map.addSource("ski-wrz", wmtsSource("ch.bafu.wrz-wildruhezonen_portal"));
        map.addSource("ski-wts", wmtsSource("ch.bafu.wrz-jagdbanngebiete_select"));
        for (const l of wildlifeLayers()) map.addLayer(l, areaBefore(map));
      }
      p = Promise.resolve();
    } else if (k === "pistes") {
      p = Promise.all([getJson("ski-pistes.json"), useOverlay(map)]).then(([d, baked]) => {
        if (!isSkiPistesData(d) || mapRef !== map) return;
        for (const r of d.pistes) pisteById.set(r.id, r);
        for (const a of d.areas) areaById.set(a.id, a);
        // pre-built tiles (overlay.mbtiles) if the app has them, else GeoJSON cut at run time
        if (!baked) {
          map.addSource("ski-areas", { type: "geojson", data: d.areaGeo, attribution: OSM_ATTR });
          map.addSource("ski-pistes", { type: "geojson", data: d.geo, attribution: OSM_ATTR });
          map.addSource("ski-pistes-named", { type: "geojson", data: namedPistes(d, pisteById) });
        }
        const w = baked ? viaOverlay : <T extends object>(l: T) => l;
        for (const l of pisteLayers()) map.addLayer(w(l), areaBefore(map));
        for (const l of pisteLineLayers()) map.addLayer(w(l), lineBefore(map));
      });
    } else {
      p = Promise.all([getJson("ski-tours.json"), useOverlay(map)]).then(([d, baked]) => {
        if (!isSkiToursData(d) || mapRef !== map) return;
        tours = d;
        if (!baked)
          map.addSource("ski-tours", { type: "geojson", data: d.geo, attribution: TOUR_ATTR });
        // below the pistes, so a piste on a touring approach stays readable
        const before = map.getLayer("ski-piste-casing") ? "ski-piste-casing" : lineBefore(map);
        for (const l of tourLayers()) map.addLayer(baked ? viaOverlay(l) : l, before);
      });
    }
    loading[k] = p
      .catch(() => {
        delete loading[k];
        failed.add(k);
        document.dispatchEvent(
          new CustomEvent("wr:hint", {
            detail: `Winter-Ebene konnte nicht geladen werden (${k === "pistes" ? "Pisten" : k === "skitours" ? "Skitouren" : "Wildruhezonen"}).`,
          }),
        );
      })
      .then(() => apply());
    return loading[k];
  };

  const apply = () => {
    for (const k of Object.keys(SKI_LAYERS) as WinterKey[]) {
      const on = shown(k);
      if (on && !loading[k] && !failed.has(k)) void ensure(k);
      for (const id of SKI_LAYERS[k])
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      const leg = document.querySelector<HTMLElement>(
        `.legend-ski-${k === "skitours" ? "tours" : k}`,
      );
      if (leg) leg.hidden = !on;
    }
    setSkiLiftsVisible(shown("pistes")); // ski lifts with the pistes (DECISIONS Nr. 106)
    if (!shown("pistes") && !shown("skitours")) popup?.remove();
    if (map.getLayer("ski-tour-hl"))
      map.setFilter("ski-tour-hl", [
        "in",
        hlRoute == null ? "#none#" : routeToken(hlRoute),
        ["coalesce", ["get", "r"], ""],
      ]);
  };

  const start = () => apply();
  if (map.isStyleLoaded()) start();
  else map.once("load", start);

  /* ---------- clicks ---------- */
  const hit = (pt: maplibregl.Point) => {
    const layers = HIT_LAYERS.filter(
      (id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none",
    );
    if (!layers.length) return undefined;
    const box: [maplibregl.PointLike, maplibregl.PointLike] = [
      [pt.x - 3, pt.y - 3],
      [pt.x + 3, pt.y + 3],
    ];
    const fs = map.queryRenderedFeatures(box, { layers });
    return fs.find((f) => f.layer.id === "ski-piste-hit") ?? fs[0];
  };
  const areaHit = (pt: maplibregl.Point) =>
    map.getLayer("ski-area-fill") && map.getLayoutProperty("ski-area-fill", "visibility") !== "none"
      ? map.queryRenderedFeatures(pt, { layers: ["ski-area-fill"] })[0]
      : undefined;

  const open = (at: maplibregl.LngLat, html: string) => {
    popup?.remove();
    popup = new maplibregl.Popup({
      maxWidth: "320px",
      offset: 8,
      focusAfterOpen: false,
      className: "ski-popup-wrap",
    })
      .setLngLat(at)
      .setHTML(html)
      .addTo(map);
    const el = popup.getElement();
    el.querySelector(".maplibregl-popup-close-button")?.setAttribute(
      "aria-label",
      "Info schliessen",
    );
    el.querySelectorAll<HTMLButtonElement>(".ski-show").forEach((b) =>
      b.addEventListener("click", () => showRoute(Number(b.dataset.route))),
    );
  };

  map.on("mousemove", (e: MapMouseEvent) => {
    if (hit(e.point)) map.getCanvas().style.cursor = "pointer";
  });
  map.on("click", (e: MapMouseEvent) => {
    const f = hit(e.point);
    const area = f ? undefined : areaHit(e.point);
    if (!f && !area) return;
    const at = e.lngLat;
    // a lift (also a ski lift) opens its own bubble, which is no pop-up: it wins (Nr. 106)
    if (liftHitAt(e.point)) return;
    // other click targets (route, lift, stop) open their own window first: let them win. A
    // summer trail under a drawn piste or tour piece does not: the winter line lies on top.
    setTimeout(() => {
      const others = [...map.getContainer().querySelectorAll(".maplibregl-popup")].filter(
        (p) => !p.classList.contains("ski-popup-wrap"),
      );
      const trailOnly = others.length > 0 && others.every((p) => p.querySelector(".trail-popup"));
      if (f && trailOnly)
        others.forEach((p) => {
          const close = p.querySelector<HTMLButtonElement>(".maplibregl-popup-close-button");
          if (close) close.click();
          else p.remove();
        });
      else if (others.length) return;
      if (f?.layer.id === "ski-piste-hit") {
        const p = pisteById.get(String(f.properties.id));
        if (!p) return;
        const a = areaHit(e.point);
        const an = a ? areaById.get(String(a.properties.id))?.n : undefined;
        open(at, pistePopupHtml(p, an));
      } else if (f && tours) {
        const props = f.properties as TourSegProps;
        open(at, tourPopupHtml(props, tours.routes, segRoutes(props.r)));
      } else if (area) {
        // the avalanche bulletin covers all ski areas: its window is the more useful one there
        if (
          map.getLayer("avalanche-fill") &&
          map.getLayoutProperty("avalanche-fill", "visibility") === "visible"
        )
          return;
        const a = areaById.get(String(area.properties.id));
        if (a) open(at, areaPopupHtml(a));
      }
    }, 0);
  });

  function showRoute(i: number | null): void {
    hlRoute = i;
    apply();
    if (i == null || !tours) return;
    const r = tours.routes[i];
    if (!r) return;
    map.fitBounds(
      [
        [r.bb[0], r.bb[1]],
        [r.bb[2], r.bb[3]],
      ],
      { padding: 80, maxZoom: 14.5, duration: 0 },
    );
  }

  // Esc clears the highlighted tour route
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && hlRoute != null) showRoute(null);
  });

  return {
    setLayer(k, on) {
      own[k] = on;
      failed.delete(k);
      apply();
    },
    setAuto(on) {
      auto = on;
      apply();
    },
    setMonth(m) {
      month = m;
      apply();
    },
    isShown: shown,
    showRoute,
    async ready() {
      await Promise.all(Object.values(loading));
    },
  };
}

/** True if a click hits a piste or a tour piece (for layers.ts: keep the route selected). */
export function skiHitAt(pt: maplibregl.Point): boolean {
  const map = mapRef;
  if (!map) return false;
  const layers = HIT_LAYERS.filter(
    (id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none",
  );
  return layers.length > 0 && map.queryRenderedFeatures(pt, { layers }).length > 0;
}
