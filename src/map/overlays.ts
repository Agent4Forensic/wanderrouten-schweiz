import { cachedJson, DAY } from "../data/apicache";
import type * as maplibregl from "maplibre-gl";
type MlMap = maplibregl.Map;
type Layer = maplibregl.LayerSpecification;

/**
 * Selected map content from the swisstopo base vector tiles (ch.swisstopo.base.vt, OGD, free with
 * attribution), styled here instead of using a finished map picture: only what helps to plan a
 * hike – water, rail and mountain railways, main roads, places and peaks. Labels are symbol layers,
 * so they stay upright and readable in 3D instead of being draped over the slopes.
 */
export const SWISSBASE_TILES =
  "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/tiles.json";
export const SWISS_GLYPHS = "https://vectortiles.geo.admin.ch/fonts/{fontstack}/{range}.pbf";
/** swisstopo "Basiskarte leicht" – used for the clean "Plan" view (fills and lines only) */
export const PLAN_STYLE_URL =
  "https://vectortiles.geo.admin.ch/styles/ch.swisstopo.lightbasemap.vt/style.json";

export type OverlayKey = "water" | "rail" | "roads" | "names" | "trails";
export const OVERLAY_LABEL: Record<OverlayKey, string> = {
  water: "Flüsse und Seen",
  rail: "Bahn und Bergbahnen",
  roads: "Hauptstrassen",
  names: "Orte und Gipfel",
  trails: "Wanderwegnetz",
};
export const OVERLAY_HINT: Record<OverlayKey, string> = {
  water: "Flüsse, Bäche und Seenamen",
  rail: "Bahnlinien, Bahnhöfe, Seil- und Standseilbahnen",
  roads: "Autobahnen, Hauptstrassen und Nebenstrassen (ab mittlerem Zoom)",
  names: "Städte, Dörfer und Gipfel mit Höhe",
  trails: "Signalisierte Wanderwege von swisstopo (gelb, rot-weiss, blau-weiss)",
};
export const DEFAULT_OVERLAYS: Record<OverlayKey, boolean> = {
  water: true,
  rail: true,
  roads: true,
  names: true,
  trails: false,
};

const SRC = "swissbase";
const FONT_REG = ["Frutiger Neue Regular"];
const FONT_COND = ["Frutiger Neue Condensed Medium"];
const FONT_BOLD = ["Frutiger Neue Condensed Bold"];
const FONT_ITALIC = ["Frutiger Neue Italic"];
const NAME = ["coalesce", ["get", "name:latin"], ["get", "name"]];

/** Layer ids per overlay group (lines below the routes, labels on top). */
export const OVERLAY_LAYERS: Record<Exclude<OverlayKey, "trails">, string[]> = {
  water: ["ov-water", "ov-water-label"],
  // mountain transport from OSM (map/lifts.ts) replaces the flat "ov-aerialway" of the base tiles
  rail: [
    "ov-rail-casing",
    "ov-rail",
    "ov-station",
    "ov-station-label",
    "lifts-hl",
    "lifts-casing",
    "lifts-line",
    "lifts-tunnel",
    "lifts-cable-3d",
    "lifts-pylons",
    "lifts-stations",
    "lifts-labels",
    "lifts-hit",
  ],
  roads: ["ov-road-casing", "ov-road"],
  names: ["ov-place-city", "ov-place-town", "ov-peak", "ov-peak-label"],
};
export const LABEL_LAYER_IDS = [
  "ov-water-label",
  "ov-station",
  "ov-station-label",
  "ov-place-city",
  "ov-place-town",
  "ov-peak",
  "ov-peak-label",
];

const notTunnel = ["!=", ["get", "brunnel"], "tunnel"];
const isRail = ["match", ["get", "class"], ["rail", "transit"], true, false];
const isAerial = [
  "match",
  ["get", "class"],
  ["cable_car", "gondola", "chair_lift", "aerialway_transportation"],
  true,
  false,
];
const MAJOR = ["motorway", "trunk", "primary"];
const roadClass = ["match", ["get", "class"], [...MAJOR, "secondary"], true, false];
const roadWidth = (k: number) => [
  "interpolate",
  ["exponential", 1.6],
  ["zoom"],
  7,
  ["match", ["get", "class"], ["motorway", "trunk"], 0.7 * k, "primary", 0.35 * k, 0],
  11,
  ["match", ["get", "class"], ["motorway", "trunk"], 1.6 * k, "primary", 1.1 * k, 0.6 * k],
  15,
  ["match", ["get", "class"], ["motorway", "trunk"], 4.5 * k, "primary", 3.2 * k, 2.2 * k],
];

/** Vector layers; colours are set per base map by {@link styleOverlaysFor}. */
export function overlayLayers(): Layer[] {
  // the expression arrays are valid MapLibre expressions; the cast keeps the literals readable
  const L = (l: unknown) => l as Layer;
  return [
    L({
      id: "ov-water",
      type: "line",
      source: SRC,
      "source-layer": "waterway",
      minzoom: 8,
      filter: [
        "all",
        ["match", ["get", "class"], ["river", "canal", "stream"], true, false],
        ["!=", ["get", "intermittent"], 1],
        notTunnel,
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          8,
          ["match", ["get", "class"], "river", 1, 0],
          12,
          ["match", ["get", "class"], ["river", "canal"], 2.4, 0.8],
          16,
          ["match", ["get", "class"], ["river", "canal"], 5, 2],
        ],
      },
    }),
    L({
      id: "ov-road-casing",
      type: "line",
      source: SRC,
      "source-layer": "transportation",
      minzoom: 7,
      filter: [
        "all",
        roadClass,
        notTunnel,
        ["any", ["match", ["get", "class"], MAJOR, true, false], [">=", ["zoom"], 11]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": roadWidth(1.7) },
    }),
    L({
      id: "ov-road",
      type: "line",
      source: SRC,
      "source-layer": "transportation",
      minzoom: 7,
      filter: [
        "all",
        roadClass,
        notTunnel,
        ["any", ["match", ["get", "class"], MAJOR, true, false], [">=", ["zoom"], 11]],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": roadWidth(1) },
    }),
    L({
      id: "ov-rail-casing",
      type: "line",
      source: SRC,
      "source-layer": "transportation",
      minzoom: 8,
      filter: ["all", isRail, notTunnel, ["!=", ["get", "service"], "yard"]],
      paint: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.6, 12, 2.8, 16, 5],
      },
    }),
    L({
      id: "ov-rail",
      type: "line",
      source: SRC,
      "source-layer": "transportation",
      minzoom: 8,
      filter: ["all", isRail, notTunnel, ["!=", ["get", "service"], "yard"]],
      paint: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.7, 12, 1.3, 16, 2.4],
      },
    }),
    L({
      id: "ov-aerialway",
      type: "line",
      source: SRC,
      "source-layer": "transportation",
      minzoom: 11,
      filter: ["any", isAerial, ["==", ["get", "subclass"], "funicular"]],
      paint: {
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.2, 16, 2.4],
        "line-dasharray": [3, 1.5],
      },
    }),
    L({
      id: "ov-water-label",
      type: "symbol",
      source: SRC,
      "source-layer": "water_name",
      minzoom: 8,
      filter: ["==", ["get", "class"], "lake"],
      layout: {
        "text-field": NAME,
        "text-font": FONT_ITALIC,
        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 11, 14, 15],
        "text-max-width": 8,
        "text-padding": 6,
      },
      paint: { "text-halo-width": 1.4 },
    }),
    L({
      id: "ov-station",
      type: "circle",
      source: SRC,
      "source-layer": "poi",
      minzoom: 11,
      filter: ["==", ["get", "subclass"], "railway_station"],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3, 15, 5],
        "circle-stroke-width": 2,
        "circle-pitch-alignment": "viewport",
      },
    }),
    L({
      id: "ov-station-label",
      type: "symbol",
      source: SRC,
      "source-layer": "poi",
      minzoom: 12,
      filter: ["==", ["get", "subclass"], "railway_station"],
      layout: {
        "text-field": NAME,
        "text-font": FONT_COND,
        "text-size": 12,
        "text-anchor": "top",
        "text-offset": [0, 0.7],
        "text-max-width": 9,
        "text-optional": true,
      },
      paint: { "text-halo-width": 1.4 },
    }),
    L({
      id: "ov-peak",
      type: "circle",
      source: SRC,
      "source-layer": "mountain_peak",
      minzoom: 9,
      filter: [
        "all",
        ["match", ["get", "class"], ["peak", "volcano"], true, false],
        ["any", ["==", ["get", "rank"], 1], [">=", ["zoom"], 11.5]],
      ],
      paint: {
        "circle-radius": 2.5,
        "circle-pitch-alignment": "viewport",
      },
    }),
    L({
      id: "ov-peak-label",
      type: "symbol",
      source: SRC,
      "source-layer": "mountain_peak",
      minzoom: 9,
      filter: [
        "all",
        ["match", ["get", "class"], ["peak", "volcano"], true, false],
        ["any", ["==", ["get", "rank"], 1], [">=", ["zoom"], 11.5]],
      ],
      layout: {
        "text-field": [
          "format",
          NAME,
          {},
          "\n",
          {},
          ["concat", ["to-string", ["get", "ele"]], " m"],
          { "font-scale": 0.8 },
        ],
        "text-font": FONT_REG,
        "text-size": ["interpolate", ["linear"], ["zoom"], 9, 11, 14, 13],
        "text-anchor": "bottom",
        "text-offset": [0, -0.4],
        "text-padding": 8,
        "symbol-sort-key": ["-", 0, ["to-number", ["get", "ele"], 0]],
      },
      paint: { "text-halo-width": 1.4 },
    }),
    L({
      id: "ov-place-town",
      type: "symbol",
      source: SRC,
      "source-layer": "place",
      minzoom: 9,
      filter: ["match", ["get", "class"], ["town", "village"], true, false],
      layout: {
        "text-field": NAME,
        "text-font": [
          "match",
          ["get", "class"],
          "town",
          ["literal", FONT_BOLD],
          ["literal", FONT_COND],
        ],
        "text-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          ["match", ["get", "class"], "town", 12, 10.5],
          14,
          ["match", ["get", "class"], "town", 17, 14],
        ],
        "text-max-width": 9,
        "text-padding": 6,
        "symbol-sort-key": ["to-number", ["get", "rank"], 99],
      },
      paint: { "text-halo-width": 1.6 },
    }),
    L({
      id: "ov-place-city",
      type: "symbol",
      source: SRC,
      "source-layer": "place",
      minzoom: 6,
      maxzoom: 14,
      filter: ["==", ["get", "class"], "city"],
      layout: {
        "text-field": NAME,
        "text-font": FONT_BOLD,
        "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 12, 20],
        "text-max-width": 9,
        "text-padding": 4,
      },
      paint: { "text-halo-width": 1.8 },
    }),
  ];
}

export type BaseKind = "gelaende" | "plan" | "wanderkarte";

/**
 * Colours of the overlays for the chosen base: on the aerial image light labels with a dark halo
 * and luminous lines, on the light maps dark labels with a white halo.
 */
export function styleOverlaysFor(map: MlMap, base: BaseKind): void {
  const aerial = base === "gelaende";
  const set = (id: string, prop: Parameters<MlMap["setPaintProperty"]>[1], v: unknown) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, v as never);
  };
  const text = aerial ? "#ffffff" : "#1f2a24";
  const halo = aerial ? "rgba(15, 22, 18, 0.85)" : "rgba(255, 255, 255, 0.92)";
  for (const id of LABEL_LAYER_IDS) {
    if (map.getLayer(id)?.type !== "symbol") continue;
    set(id, "text-color", text);
    set(id, "text-halo-color", halo);
  }
  set("ov-water-label", "text-color", aerial ? "#cfe8ff" : "#2c6aa8");
  set("ov-water", "line-color", aerial ? "#5fb4ff" : "#5d9fd6");
  set("ov-water", "line-opacity", aerial ? 0.9 : 0.8);
  // lakes in one piece (also across the border); tone per map
  set(
    "lakes",
    "fill-color",
    base === "plan" ? "#c4dced" : base === "wanderkarte" ? "#a9d0ee" : "#6f9cbd",
  );
  set("lakes", "fill-outline-color", aerial ? "#5d8bab" : "#93bedf");
  // roads and railways stay in the background: thin, muted, no signal colours (focus = routes)
  set(
    "ov-road-casing",
    "line-color",
    aerial ? "rgba(20, 20, 20, 0.3)" : "rgba(120, 112, 98, 0.35)",
  );
  set("ov-road", "line-color", aerial ? "rgba(255, 255, 255, 0.55)" : "#fbfaf6");
  set("ov-road", "line-opacity", aerial ? 1 : 0.9);
  set(
    "ov-rail-casing",
    "line-color",
    aerial ? "rgba(255, 255, 255, 0.35)" : "rgba(255, 255, 255, 0.8)",
  );
  set("ov-rail", "line-color", aerial ? "rgba(255, 255, 255, 0.75)" : "#7d817e");
  set("ov-rail", "line-dasharray", aerial ? [1, 0] : [3, 2]);
  set("ov-aerialway", "line-color", aerial ? "rgba(255, 255, 255, 0.75)" : "#8a8e8b");
  set("ov-station", "circle-color", "#ffffff");
  set("ov-station", "circle-stroke-color", aerial ? "#6b6b6b" : "#7d817e");
  set("ov-station-label", "text-color", aerial ? "#ffffff" : "#5c615e");
  set("ov-peak", "circle-color", aerial ? "#ffffff" : "#3b3b3b");
}

export function setOverlayVisible(map: MlMap, key: OverlayKey, on: boolean): void {
  if (key === "trails") {
    if (map.getLayer("wanderwege"))
      map.setLayoutProperty("wanderwege", "visibility", on ? "visible" : "none");
    return;
  }
  for (const id of OVERLAY_LAYERS[key])
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}

/**
 * Labels above the route lines but below start points, clusters and the selected route (call after
 * the route layers were added; `beforeId` = lowest of those point layers).
 */
export function raiseLabels(map: MlMap, beforeId = "route-starts"): void {
  const before = map.getLayer(beforeId) ? beforeId : undefined;
  for (const id of LABEL_LAYER_IDS) if (map.getLayer(id)) map.moveLayer(id, before);
}

/**
 * "Plan": add the fills and lines of swisstopo's light base map (landcover, water, relief shading,
 * contours, roads, buildings) below everything else. Symbol and pattern layers are skipped: our own
 * labels are used, so no sprite is needed. Resolves false when the style cannot be loaded.
 */
export async function addPlanLayers(map: MlMap, beforeId: string): Promise<boolean> {
  try {
    // style description: cache-first from the local database, valid 7 days
    const style = (
      await cachedJson<maplibregl.StyleSpecification>(PLAN_STYLE_URL, { ttlMs: 7 * DAY })
    ).data;
    const rename = (s: string) => (s === "base_v1.0.0" ? SRC : `plan-${s}`);
    for (const [name, src] of Object.entries(style.sources)) {
      if (name === "base_v1.0.0" || map.getSource(rename(name))) continue;
      map.addSource(rename(name), src);
    }
    for (const l of style.layers) {
      if (l.type === "symbol" || l.type === "background") continue;
      if (l.id.startsWith("boundary")) continue;
      const paint = (l as { paint?: Record<string, unknown> }).paint ?? {};
      if (Object.keys(paint).some((k) => k.includes("pattern"))) continue;
      const layer = {
        ...l,
        id: `plan-${l.id}`,
        source: rename((l as { source: string }).source),
        layout: { ...((l as { layout?: object }).layout ?? {}), visibility: "none" },
      } as Layer;
      map.addLayer(layer, beforeId);
      if (layer.type === "line" && /public_transport|aerialway/.test(l.id)) {
        // railways: grey instead of signal red, routes stay the strongest colour
        map.setPaintProperty(layer.id, "line-color", "#9a9e9b");
        map.setPaintProperty(layer.id, "line-opacity", 0.7);
      } else if (layer.type === "line" && /road|l1_|l2_/.test(l.id)) {
        map.setPaintProperty(layer.id, "line-opacity", 0.55);
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function setPlanVisible(map: MlMap, on: boolean): void {
  for (const l of map.getStyle().layers)
    if (l.id.startsWith("plan-"))
      map.setLayoutProperty(l.id, "visibility", on ? "visible" : "none");
}
