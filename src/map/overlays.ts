import { cachedJson, DAY } from "../data/apicache";
import type * as maplibregl from "maplibre-gl";
import { detailSafe } from "./detail";
import {
  HUT_LAYERS,
  PASS_LAYERS,
  RELIEF_SRC,
  TACTICAL_LABELS,
  tacticalAreaLayers,
  tacticalSymbolLayers,
  TRAIL_LAYERS,
  trailLayers,
} from "./tactical";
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

export type OverlayKey =
  | "realistic"
  | "trees"
  | "trails"
  | "huts"
  | "water"
  | "rail"
  | "roads"
  | "names"
  | "slope"
  | "trailslope"
  | "avalanche"
  | "winterauto"
  | "pistes"
  | "skitours"
  | "wildlife"
  | "luftbild";
export const OVERLAY_LABEL: Record<OverlayKey, string> = {
  realistic: "Gelände realistisch (Jahreszeit)",
  trees: "Bäume in 3D (ab Zoom 14)",
  trails: "Wanderwegnetz",
  huts: "Hütten und Haltestellen",
  water: "Flüsse und Seen",
  rail: "Bahn und Bergbahnen",
  roads: "Hauptstrassen",
  names: "Orte, Gipfel und Pässe",
  slope: "Hangneigung über 30°",
  trailslope: "Steigung der Wege",
  avalanche: "Lawinenbulletin SLF (Winter)",
  winterauto: "Automatisch nach Saison (Dez–Apr)",
  pistes: "Pisten und Skigebiete",
  skitours: "Skitouren und Schneeschuhrouten",
  wildlife: "Wildruhezonen und Wildschutzgebiete",
  luftbild: "Luftbild (nur zum Abgleich)",
};
export const OVERLAY_HINT: Record<OverlayKey, string> = {
  realistic:
    "Farben nach Höhe und Saison aus Höhenmodell und swisstopo-Flächen (Wald, Fels, Geröll, Gletscher), ohne Luftbild. Aus: helle Papierkarte",
  trees:
    "Wald und Einzelbäume aus swisstopo als 3D-Bäume, nur in 3D. Wo vorbereitet: Höhe, Lücken und Laub-/Nadelanteil aus dem Landesforstinventar (LFI, BAFU/WSL), Farbe aus dem Luftbild (SWISSIMAGE); sonst und für Lärchen nach Höhenstufe abgeleitet. Schnee und Laub nach Saison",
  trails:
    "Signalisierte Wege aus swissTLM3D: Farbe = Kategorie, Linie = Wegart. Dazu nicht signalisierte Pfade, Wegspuren und Fahrwege (dunkelgrau, ab Zoom 12,5) und Marken „Weg zum Gipfel“. Klick zeigt Belag, Steigung, SAC-Skala, Umgebung",
  huts: "Übernachten und Essen (Hütte, Gasthaus), nur Essen (Restaurant), unbewartete Biwaks; Bus-, Tram- und Bergbahnhaltestellen (ab mittlerem Zoom)",
  water: "Flüsse, Bäche und Seenamen",
  rail: "Bahnlinien, Bahnhöfe, Schiffstationen, Seil- und Standseilbahnen",
  roads: "Autobahnen, Hauptstrassen und Nebenstrassen (ab mittlerem Zoom)",
  names: "Städte, Dörfer, Gipfel und Pässe mit Höhe",
  slope:
    "swisstopo, aus dem Höhenmodell swissALTI3D (10 m): 30–35°, 35–40°, 40–45°, 45–50°, über 50°. Geländehinweis, keine Lawinenbeurteilung",
  avalanche:
    "Gefahrenstufe je Warnregion aus dem offiziellen SLF-Bulletin, nur auf Abruf geladen; Klick zeigt Höhen, Expositionen und Gültigkeit. Ersetzt keine Lawinenbeurteilung",
  trailslope:
    "Steilste 50 m je Wegstück aus den swissTLM3D-Höhen des Wanderwegnetzes (ab Zoom 13); eigene Klassen, Schätzung",
  winterauto:
    "Winter-Ebenen nur zeigen, wenn die Saison der Karte (Saisonfilter) Dezember bis April ist. Aus: immer zeigen, was eingeschaltet ist",
  pistes:
    "OpenStreetMap: Pisten nach Schwierigkeit (blau, rot, schwarz), Freeride, Skigebietsflächen. Klick zeigt Name, Länge, Höhen. Offen oder nicht: ungeprüft",
  skitours:
    "swisstopo mit dem SAC, von den kantonalen Jagdfachstellen geprüft: Routennetz Skitouren und Schneeschuh. Klick zeigt Routen mit SAC-Schwierigkeit, Aufstieg, Höhen",
  wildlife:
    "Kantone/BAFU über swisstopo: rechtsverbindliche und empfohlene Wildruhezonen, eidg. Wildschutzgebiete mit erlaubten Routen",
  luftbild:
    "swisstopo SWISSIMAGE unter den Wegen, um die Karte mit dem Gelände zu vergleichen. Wird nicht gespeichert",
};
export const DEFAULT_OVERLAYS: Record<OverlayKey, boolean> = {
  realistic: true,
  trees: false,
  trails: true,
  huts: true,
  water: true,
  rail: true,
  roads: true,
  names: true,
  slope: false,
  trailslope: false,
  avalanche: false,
  winterauto: true,
  pistes: true,
  skitours: true,
  wildlife: false,
  luftbild: false,
};
/** toggles that are not kept between visits (check options) */
export const TRANSIENT_OVERLAYS: OverlayKey[] = ["luftbild"];

const SRC = "swissbase";
const FONT_REG = ["Frutiger Neue Regular"];
const FONT_COND = ["Frutiger Neue Condensed Medium"];
const FONT_BOLD = ["Frutiger Neue Condensed Bold"];
const FONT_ITALIC = ["Frutiger Neue Italic"];
const NAME = ["coalesce", ["get", "name:latin"], ["get", "name"]];

/** Layer ids per overlay group (lines below the routes, labels on top). */
export const OVERLAY_LAYERS: Record<OverlayKey, string[]> = {
  // switched by map/landscape.ts (also hides the paper fills) and map/trees.ts
  realistic: [],
  trees: [],
  // with the "Weg zum Gipfel" marks (map/summitways.ts, Nr. 101)
  // + ways only one source knows (map/wayengine.ts, Nr. 108)
  trails: [...TRAIL_LAYERS, "tk-summit-way", "we-halo", "we-line", "we-hit"],
  // timetable stops (map/stops.ts) replace "tk-stop" and "ov-station*" once loaded
  huts: [
    ...HUT_LAYERS,
    "pt-stops-minor",
    // huts, inns, restaurants (map/huts.ts) replace "tk-hut" once loaded
    "huts-g1",
    "huts-g2",
    "huts-g3",
    "huts-g4",
    "huts-bldg-3d",
  ],
  slope: ["slope30"],
  // own source, loaded on demand by map/trailslope.ts (toggled through its handle)
  trailslope: ["trailslope-line"],
  // own source, loaded on demand by map/avalanche.ts (toggled through its handle)
  avalanche: ["avalanche-fill", "avalanche-line"],
  // own sources, loaded on demand by map/ski.ts; visibility also follows the season there
  winterauto: [],
  pistes: [],
  skitours: [],
  wildlife: [],
  luftbild: ["luftbild"],
  water: ["ov-water", "ov-water-label"],
  // mountain transport from OSM (map/lifts.ts) replaces the flat "ov-aerialway" of the base tiles
  rail: [
    "ov-rail-casing",
    "ov-rail",
    "ov-station",
    "ov-station-label",
    "pt-stops-major",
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
  names: ["ov-place-city", "ov-place-town", "ov-peak", "ov-peak-label", ...PASS_LAYERS],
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
/** summits in the base tiles: main_peak, alpine_peak, peak, main_hill … (not "saddle" = pass) */
const PEAK = [
  "match",
  ["get", "class"],
  ["main_peak", "alpine_peak", "peak", "main_hill", "hill", "volcano"],
  true,
  false,
];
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
    ...tacticalAreaLayers(),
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
    ...trailLayers(),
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
        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 11, 14, 15, 16, 17],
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
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 14, 13, 16, 15],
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
      filter: ["all", PEAK, ["any", ["==", ["get", "rank"], 1], [">=", ["zoom"], 11.5]]],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 2.5, 15, 3.2],
        "circle-pitch-alignment": "viewport",
      },
    }),
    L({
      id: "ov-peak-label",
      type: "symbol",
      source: SRC,
      "source-layer": "mountain_peak",
      minzoom: 9,
      filter: ["all", PEAK, ["any", ["==", ["get", "rank"], 1], [">=", ["zoom"], 11.5]]],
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
        // larger close up (Jan, 2026-12-13, Nr. 101); the overview stays as it was
        "text-size": ["interpolate", ["linear"], ["zoom"], 9, 11, 12, 12, 13, 13.5, 15, 16, 17, 18],
        "text-anchor": "bottom",
        "text-offset": [0, -0.4],
        "text-padding": 8,
        "symbol-sort-key": ["-", 0, ["to-number", ["get", "ele"], 0]],
      },
      paint: { "text-halo-width": 1.4 },
    }),
    ...tacticalSymbolLayers(),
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
          ["match", ["get", "class"], "town", 17, 14.5],
          16,
          ["match", ["get", "class"], "town", 20, 17],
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

/**
 * Colours of the overlays on the one tactical map: dark labels with a white halo, thin muted roads
 * and railways (the routes are the strongest colour).
 */
export function styleOverlays(map: MlMap): void {
  const set = (id: string, prop: Parameters<MlMap["setPaintProperty"]>[1], v: unknown) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, v as never);
  };
  for (const id of LABEL_LAYER_IDS) {
    if (map.getLayer(id)?.type !== "symbol") continue;
    set(id, "text-color", "#1f2a24");
    set(id, "text-halo-color", "rgba(255, 255, 255, 0.92)");
  }
  set("ov-water-label", "text-color", "#2c6aa8");
  // rivers clear, streams lighter: they must not compete with the hiking network
  set("ov-water", "line-color", ["match", ["get", "class"], "stream", "#8fbfe3", "#5d9fd6"]);
  set("ov-water", "line-opacity", ["match", ["get", "class"], "stream", 0.75, 0.85]);
  // lakes in one piece (also across the border)
  set("lakes", "fill-color", "#c4dced");
  set("lakes", "fill-outline-color", "#93bedf");
  set("ov-road-casing", "line-color", "rgba(120, 112, 98, 0.35)");
  set("ov-road", "line-color", "#fbfaf6");
  set("ov-road", "line-opacity", 0.9);
  set("ov-rail-casing", "line-color", "rgba(255, 255, 255, 0.8)");
  set("ov-rail", "line-color", "#7d817e");
  set("ov-rail", "line-dasharray", [3, 2]);
  set("ov-aerialway", "line-color", "#8a8e8b");
  set("ov-station", "circle-color", "#ffffff");
  set("ov-station", "circle-stroke-color", "#7d817e");
  set("ov-station-label", "text-color", "#5c615e");
  set("ov-peak", "circle-color", "#3b3b3b");
}

export function setOverlayVisible(map: MlMap, key: OverlayKey, on: boolean): void {
  for (const id of OVERLAY_LAYERS[key])
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
}

/**
 * Labels above the route lines but below start points, clusters and the selected route (call after
 * the route layers were added; `beforeId` = lowest of those point layers).
 */
export function raiseLabels(map: MlMap, beforeId = "route-starts"): void {
  const before = map.getLayer(beforeId) ? beforeId : undefined;
  for (const id of [...TACTICAL_LABELS, ...LABEL_LAYER_IDS])
    if (map.getLayer(id)) map.moveLayer(id, before);
}

/** pattern images the light base map uses (scree dots, vineyards, wetland) need its sprite */
const PATTERN_LAYERS = /^(scree_|pattern_landcover)/;

/**
 * Base of the tactical map: the fills and lines of swisstopo's light base map (landcover, water,
 * relief shading, rock hachures, scree, contours, roads, buildings) below everything else. Symbol
 * layers are skipped (own labels); its sprite is loaded for the scree and landcover patterns.
 * Resolves false when the style cannot be loaded.
 */
export async function addPlanLayers(map: MlMap, beforeId: string): Promise<boolean> {
  try {
    // style description: cache-first from the local database, valid 7 days
    const style = (
      await cachedJson<maplibregl.StyleSpecification>(PLAN_STYLE_URL, { ttlMs: 7 * DAY })
    ).data;
    const rename = (s: string) =>
      s === "base_v1.0.0" ? SRC : s === "relief_v1.0.0" ? RELIEF_SRC : `plan-${s}`;
    for (const [name, src] of Object.entries(style.sources)) {
      if (map.getSource(rename(name))) continue;
      map.addSource(rename(name), src);
    }
    const sprite = typeof style.sprite === "string" ? style.sprite : null;
    if (sprite) map.setSprite(sprite);
    for (const l of style.layers) {
      if (l.type === "symbol" || l.type === "background") continue;
      if (l.id.startsWith("boundary")) continue;
      const paint = (l as { paint?: Record<string, unknown> }).paint ?? {};
      if (
        Object.keys(paint).some((k) => k.includes("pattern")) &&
        !(sprite && PATTERN_LAYERS.test(l.id))
      )
        continue;
      // drawn from finer tiles (DECISIONS Nr. 96): `maxzoom` as opacity, contours fade in
      const layer = detailSafe(
        contourFadeIn({
          ...l,
          id: `plan-${l.id}`,
          source: rename((l as { source: string }).source),
        } as Layer),
      );
      map.addLayer(layer, beforeId);
      if (layer.type === "line" && /public_transport|aerialway/.test(l.id)) {
        // railways: grey instead of signal red, routes stay the strongest colour
        map.setPaintProperty(layer.id, "line-color", "#9a9e9b");
        map.setPaintProperty(layer.id, "line-opacity", 0.7);
      } else if (layer.type === "line" && /road|l1_|l2_/.test(l.id)) {
        map.setPaintProperty(layer.id, "line-opacity", 0.55);
      }
    }
    // rock hachures a touch stronger: rock is tactical information
    if (map.getLayer("plan-hachure"))
      map.setPaintProperty("plan-hachure", "fill-opacity", [
        "interpolate",
        ["linear"],
        ["zoom"],
        9,
        0,
        11,
        0.28,
        14,
        0.3,
        16,
        0.2,
      ]);
    return true;
  } catch {
    return false;
  }
}

/** contours of the light base map fade in from 12.5 (with the 100 m lines of `tk-contour` fading out) */
export const CONTOUR_FADE: [number, number] = [12.5, 13];

/**
 * The light base map's contour lines start at zoom 13 at full strength: they now fade in over
 * {@link CONTOUR_FADE} while the own 100 m lines fade out, so nothing jumps at 13 (Nr. 96).
 */
export function contourFadeIn(layer: Layer): Layer {
  const l = layer as Layer & { minzoom?: number; paint?: Record<string, unknown> };
  if (l.type !== "line" || !/^plan-contour_line/.test(l.id) || l.minzoom !== CONTOUR_FADE[1])
    return layer;
  const op = l.paint?.["line-opacity"];
  const [from, to] = CONTOUR_FADE;
  let curve: unknown;
  if (op === undefined || typeof op === "number")
    curve = ["interpolate", ["linear"], ["zoom"], from, 0, to, op ?? 1];
  else if (
    Array.isArray(op) &&
    op[0] === "interpolate" &&
    Array.isArray(op[2]) &&
    op[2][0] === "zoom" &&
    op[3] === to
  )
    curve = ["interpolate", op[1], ["zoom"], from, 0, ...op.slice(3)];
  // any other curve: left as it is (a zoom curve cannot be nested)
  else return layer;
  return { ...l, minzoom: from, paint: { ...l.paint, "line-opacity": curve } } as Layer;
}
