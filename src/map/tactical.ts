/**
 * The one tactical map (DECISIONS Nr. 78): content of the hiking map drawn from vector data only.
 * - Hiking network from the swisstopo base vector tiles (`transportation` with `sac_scale`, from
 *   swissTLM3D): colour = category, line = kind of way (road hollow, cart track solid, path dashed,
 *   trace dotted). Thin and muted: the routes (Nr. 72) and lifts (Nr. 75) stay on top.
 * - Huts, stops, passes from `poi` / `mountain_peak`; glaciers and 100 m contours further out.
 * - Optional "Hangneigung über 30°" (swisstopo raster derived from swissALTI3D) and the aerial image
 *   for checking only.
 * A click on a trail shows its facts (category, kind, surface, gradient, surroundings).
 */
import * as maplibregl from "maplibre-gl";
import type { MapGeoJSONFeature } from "maplibre-gl";
import {
  coverOf,
  gradientAt,
  graphFactsAt,
  nearestOnLine,
  SAC_LABEL,
  slopeClass,
  unsignedKindLabel,
  VIS_LABEL,
  surroundingsText,
  trailFacts,
  WAY_CLASSES,
  type Cover,
  type Line3D,
  type WayKind,
} from "../logic/trailinfo";
import {
  CAT_MASK,
  CAT_UNSIGNED,
  sacOf,
  visOf,
  decodeTile,
  gunzipIfNeeded,
  tileKey,
  type GraphEdge,
} from "../ownroute/graphcodec";
import "../styles/tactical.css";
import { ORIGIN_COLOR, ORIGIN_LABEL, ORIGIN_OSM, ORIGIN_TLM, originAt } from "../logic/wayengine";
import { sectionAt, wayClassOf, wayClassRows } from "../logic/wayclass";
import { hutLegendItemsHtml } from "../ui/huts";

type MlMap = maplibregl.Map;
type Layer = maplibregl.LayerSpecification;

const SRC = "swissbase";
export const RELIEF_SRC = "swissrelief";
const NAME = ["coalesce", ["get", "name:latin"], ["get", "name"]];
const FONT_COND = ["Frutiger Neue Condensed Medium"];
const FONT_ITALIC = ["Frutiger Neue Italic"];

/** muted network colours, lighter than the route colours on top (DECISIONS Nr. 92) */
export const TRAIL_COLOR = ["#b99545", "#9c6a52", "#5f7aa0"] as const;
const PAPER = "#fbfaf6";

/** Hangneigung über 30°: swisstopo classes (legend image of the layer, read 2026-12-12) */
export const SLOPE30_CLASSES: { label: string; color: string }[] = [
  { label: "30–35°", color: "rgb(242, 229, 10)" },
  { label: "35–40°", color: "rgb(244, 111, 36)" },
  { label: "40–45°", color: "rgb(222, 5, 91)" },
  { label: "45–50°", color: "rgb(200, 137, 187)" },
  { label: "über 50°", color: "rgb(75, 75, 75)" },
];

const catColor = [
  "match",
  ["get", "sac_scale"],
  "mountain_hiking",
  TRAIL_COLOR[1],
  "alpine_hiking",
  TRAIL_COLOR[2],
  TRAIL_COLOR[0],
];
const isTrail = [
  "match",
  ["get", "sac_scale"],
  ["hiking", "mountain_hiking", "alpine_hiking"],
  true,
  false,
];
const notTunnel = ["!=", ["get", "brunnel"], "tunnel"];
const kindIs = (k: WayKind) => ["match", ["get", "class"], WAY_CLASSES[k], true, false];
const trailWidth = (k: number) => [
  "interpolate",
  ["linear"],
  ["zoom"],
  11,
  0.7 * k,
  13,
  1.1 * k,
  15,
  1.7 * k,
  17,
  2.6 * k,
];
const trailOpacity = ["interpolate", ["linear"], ["zoom"], 11, 0.5, 13, 0.95];
const TRAIL_MIN = 11;

/**
 * Paths outside the signed network (DECISIONS Nr. 101): same base tiles, no `sac_scale`. The light
 * base map draws them thin, grey and – across rock and scree (`mask_terrain`) – not at all; here
 * they get a dark warm grey with a light halo, graded by kind, thinner than the signed network.
 */
/** unsigned ways known to both swisstopo and OpenStreetMap: orange (Jan, 13.12.: should have a colour) */
export const UNSIGNED_COLOR = "#d9650f";
const notSigned = ["!", ["has", "sac_scale"]];
const unsignedOpacity = ["interpolate", ["linear"], ["zoom"], 12, 0, 12.6, 0.5, 13.6, 0.8];
const UNSIGNED_MIN = 12;
/** base-tile classes of unsigned ways drawn by the tactical map */
export const UNSIGNED_CLASSES = [
  "path",
  "footway",
  "steps",
  "track",
  "trail",
  "via_ferrata",
  "mask_terrain",
];
const roughGround = ["==", ["get", "class"], "mask_terrain"];

/** layer ids per toggle (see overlays.ts) */
export const UNSIGNED_LAYERS = [
  "tk-way-halo",
  "tk-way-track",
  "tk-way-path",
  "tk-way-rough",
  "tk-way-trace",
];
export const TRAIL_LAYERS = [
  ...UNSIGNED_LAYERS,
  "tk-trail-road",
  "tk-trail-road-core",
  "tk-trail-track",
  "tk-trail-path",
  "tk-trail-trace",
  "tk-trail-hit",
];
export const HUT_LAYERS = ["tk-stop", "tk-hut"];
export const PASS_LAYERS = ["tk-pass"];
/** symbol layers drawn above the routes (raised like the other labels) */
export const TACTICAL_LABELS = ["tk-stop", "tk-pass", "tk-hut"];

/** Glacier and contour fills/lines: at the bottom of the overlays. */
export function tacticalAreaLayers(): Layer[] {
  const L = (l: unknown) => l as Layer;
  return [
    // glaciers stay visible at every zoom (swisstopo's light map fades them out from z14)
    L({
      id: "tk-glacier",
      type: "fill",
      source: SRC,
      "source-layer": "landcover",
      filter: ["match", ["get", "class"], ["ice", "glacier"], true, false],
      paint: {
        "fill-color": "#e9f3f9",
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.55, 12, 0.7],
        "fill-antialias": false,
      },
    }),
    L({
      id: "tk-glacier-edge",
      type: "line",
      source: SRC,
      "source-layer": "landcover",
      minzoom: 10,
      filter: ["match", ["get", "class"], ["ice", "glacier"], true, false],
      paint: { "line-color": "#8dbbd8", "line-width": 0.7, "line-opacity": 0.8 },
    }),
    // 100 m contours further out (the light base map draws its own from z13; they cross-fade over
    // 12.5–13, DECISIONS Nr. 96)
    L({
      id: "tk-contour",
      type: "line",
      source: SRC,
      "source-layer": "contour_line",
      minzoom: 11,
      maxzoom: 13,
      filter: ["==", ["%", ["to-number", ["get", "ele"], 1], 100], 0],
      paint: {
        "line-color": ["match", ["get", "class"], "ice", "#6fa6cc", "#a58a5c"],
        "line-width": 0.6,
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.25, 12.5, 0.4, 13, 0],
      },
    }),
  ];
}

/** Paths outside the signed network, below it (Nr. 101). */
export function unsignedLayers(): Layer[] {
  const L = (l: unknown) => l as Layer;
  const base = {
    type: "line",
    source: SRC,
    "source-layer": "transportation",
    minzoom: UNSIGNED_MIN,
  };
  const round = { "line-cap": "round", "line-join": "round" };
  const cls = (list: string[]) => ["match", ["get", "class"], list, true, false];
  return [
    // light halo: the thin lines stay readable on relief, rock and the realistic ground colours
    L({
      ...base,
      id: "tk-way-halo",
      filter: [
        "all",
        notSigned,
        notTunnel,
        cls(["path", "footway", "steps", "trail", "via_ferrata", "mask_terrain"]),
      ],
      layout: round,
      paint: {
        "line-color": "#fbfaf6",
        "line-width": trailWidth(2.2),
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13, 0.35, 15, 0.5],
        "line-blur": 1,
      },
    }),
    // cart track: thin solid, quieter (many in the valleys)
    L({
      ...base,
      id: "tk-way-track",
      filter: ["all", notSigned, notTunnel, cls(["track"])],
      layout: round,
      paint: {
        "line-color": UNSIGNED_COLOR,
        "line-width": trailWidth(0.8),
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 12.6, 0.4, 14, 0.6],
      },
    }),
    // footpath: dashed
    L({
      ...base,
      id: "tk-way-path",
      filter: ["all", notSigned, notTunnel, cls(["path", "footway", "steps"])],
      layout: { "line-join": "round" },
      paint: {
        "line-color": UNSIGNED_COLOR,
        "line-width": trailWidth(1.15),
        "line-opacity": unsignedOpacity,
        "line-dasharray": [2.6, 1.5],
      },
    }),
    // path or track across rock / scree (swisstopo `mask_terrain`): short dashes
    L({
      ...base,
      id: "tk-way-rough",
      filter: ["all", notSigned, notTunnel, roughGround],
      layout: { "line-join": "round" },
      paint: {
        "line-color": UNSIGNED_COLOR,
        "line-width": trailWidth(1.15),
        "line-opacity": unsignedOpacity,
        "line-dasharray": [1.1, 1.3],
      },
    }),
    // trace / via ferrata: dotted
    L({
      ...base,
      id: "tk-way-trace",
      filter: ["all", notSigned, notTunnel, cls(["trail", "via_ferrata"])],
      layout: round,
      paint: {
        "line-color": UNSIGNED_COLOR,
        "line-width": trailWidth(1.3),
        "line-opacity": unsignedOpacity,
        "line-dasharray": [0.1, 1.9],
      },
    }),
  ];
}

/** Hiking network lines (above roads and rail, below labels and routes). */
export function trailLayers(): Layer[] {
  const L = (l: unknown) => l as Layer;
  const base = { type: "line", source: SRC, "source-layer": "transportation", minzoom: TRAIL_MIN };
  const round = { "line-cap": "round", "line-join": "round" };
  return [
    ...unsignedLayers(),
    // road: hollow line (category colour, paper core)
    L({
      ...base,
      id: "tk-trail-road",
      filter: ["all", isTrail, notTunnel, kindIs("strasse")],
      layout: round,
      paint: {
        "line-color": catColor,
        "line-width": trailWidth(2.5),
        "line-opacity": trailOpacity,
      },
    }),
    L({
      ...base,
      id: "tk-trail-road-core",
      minzoom: 13,
      filter: ["all", isTrail, notTunnel, kindIs("strasse")],
      layout: round,
      paint: { "line-color": PAPER, "line-width": trailWidth(1) },
    }),
    // cart track: solid
    L({
      ...base,
      id: "tk-trail-track",
      filter: ["all", isTrail, notTunnel, kindIs("fahrweg")],
      layout: round,
      paint: {
        "line-color": catColor,
        "line-width": trailWidth(1.7),
        "line-opacity": trailOpacity,
      },
    }),
    // footpath: dashed
    L({
      ...base,
      id: "tk-trail-path",
      filter: ["all", isTrail, notTunnel, kindIs("pfad")],
      layout: { "line-join": "round" },
      paint: {
        "line-color": catColor,
        "line-width": trailWidth(1.7),
        "line-opacity": trailOpacity,
        "line-dasharray": [3, 1.6],
      },
    }),
    // trace / via ferrata: dotted
    L({
      ...base,
      id: "tk-trail-trace",
      filter: ["all", isTrail, notTunnel, kindIs("wegspur")],
      layout: round,
      paint: {
        "line-color": catColor,
        "line-width": trailWidth(1.8),
        "line-opacity": trailOpacity,
        "line-dasharray": [0.1, 2],
      },
    }),
    // wide invisible line for the click
    L({
      ...base,
      id: "tk-trail-hit",
      minzoom: 12,
      // signed network and the unsigned paths (Nr. 101)
      filter: [
        "all",
        notTunnel,
        [
          "any",
          isTrail,
          ["all", notSigned, ["match", ["get", "class"], UNSIGNED_CLASSES, true, false]],
        ],
      ],
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 10 },
    }),
  ];
}

/** Huts, stops and passes (symbols; labels only when close). */
export function tacticalSymbolLayers(): Layer[] {
  const L = (l: unknown) => l as Layer;
  return [
    L({
      id: "tk-stop",
      type: "symbol",
      source: SRC,
      "source-layer": "poi",
      minzoom: 13,
      filter: ["match", ["get", "subclass"], ["bus_stop", "tram_stop"], true, false],
      layout: {
        "icon-image": "tk-stop",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.75, 16, 1],
        "text-field": ["step", ["zoom"], "", 15, NAME],
        "text-font": FONT_COND,
        "text-size": ["interpolate", ["linear"], ["zoom"], 15, 11, 17, 13],
        "text-anchor": "left",
        "text-offset": [0.7, 0],
        "text-optional": true,
        "symbol-sort-key": 3,
      },
      paint: {
        "text-color": "#4b524e",
        "text-halo-color": "rgba(255, 255, 255, 0.92)",
        "text-halo-width": 1.3,
      },
    }),
    L({
      id: "tk-pass",
      type: "symbol",
      source: SRC,
      "source-layer": "mountain_peak",
      minzoom: 12,
      filter: ["all", ["==", ["get", "class"], "saddle"], ["has", "name"]],
      layout: {
        "icon-image": "tk-pass",
        "icon-size": 0.85,
        "text-field": [
          "step",
          ["zoom"],
          "",
          13,
          [
            "format",
            NAME,
            {},
            "\n",
            {},
            ["concat", ["to-string", ["get", "ele"]], " m"],
            { "font-scale": 0.8 },
          ],
        ],
        "text-font": FONT_ITALIC,
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 14, 12.5, 16, 14.5],
        "text-anchor": "top",
        "text-offset": [0, 0.7],
        "text-optional": true,
        "text-max-width": 8,
        "symbol-sort-key": 2,
      },
      paint: {
        "text-color": "#3d3a34",
        "text-halo-color": "rgba(255, 255, 255, 0.92)",
        "text-halo-width": 1.3,
      },
    }),
    L({
      id: "tk-hut",
      type: "symbol",
      source: SRC,
      "source-layer": "poi",
      minzoom: 10,
      filter: ["match", ["get", "subclass"], ["alpine_hut", "wilderness_hut"], true, false],
      layout: {
        "icon-image": "tk-hut",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.7, 14, 1],
        "icon-allow-overlap": ["step", ["zoom"], false, 13, true],
        "text-field": ["step", ["zoom"], "", 12.5, NAME],
        "text-font": FONT_COND,
        "text-size": ["interpolate", ["linear"], ["zoom"], 12.5, 11, 14, 12.5, 16, 15],
        "text-anchor": "top",
        "text-offset": [0, 0.9],
        "text-optional": true,
        "text-max-width": 9,
        "symbol-sort-key": 1,
      },
      paint: {
        "text-color": "#5a2d1a",
        "text-halo-color": "rgba(255, 255, 255, 0.95)",
        "text-halo-width": 1.4,
      },
    }),
  ];
}

/* ---------- symbols (drawn here: no sprite needed) ---------- */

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

/** Hut (house, dark brown), stop (small square), pass (two facing arcs). */
export function addTacticalImages(map: MlMap): void {
  icon(map, "tk-hut", 16, (g) => {
    g.beginPath();
    g.moveTo(8, 1.5);
    g.lineTo(14.5, 7.5);
    g.lineTo(13, 7.5);
    g.lineTo(13, 14.5);
    g.lineTo(3, 14.5);
    g.lineTo(3, 7.5);
    g.lineTo(1.5, 7.5);
    g.closePath();
    g.fillStyle = "#7a3b1f";
    g.strokeStyle = "#ffffff";
    g.lineWidth = 1.6;
    g.lineJoin = "round";
    g.stroke();
    g.fill();
    g.fillStyle = "#ffffff";
    g.fillRect(6.5, 9.5, 3, 5);
  });
  icon(map, "tk-stop", 10, (g) => {
    g.fillStyle = "#ffffff";
    g.strokeStyle = "#4b524e";
    g.lineWidth = 1.6;
    g.fillRect(1.5, 1.5, 7, 7);
    g.strokeRect(1.5, 1.5, 7, 7);
  });
  icon(map, "tk-pass", 14, (g) => {
    g.strokeStyle = "#ffffff";
    g.lineCap = "round";
    for (const [w, col] of [
      [3.4, "#ffffff"],
      [1.6, "#3d3a34"],
    ] as const) {
      g.lineWidth = w;
      g.strokeStyle = col;
      g.beginPath();
      g.arc(-1, 7, 6, -0.75, 0.75);
      g.stroke();
      g.beginPath();
      g.arc(15, 7, 6, Math.PI - 0.75, Math.PI + 0.75);
      g.stroke();
    }
  });
}

/* ---------- trail facts on click ---------- */

const graphTiles = new Map<string, Promise<GraphEdge[]>>();

export function loadGraphTile(tx: number, ty: number): Promise<GraphEdge[]> {
  const key = tileKey(tx, ty);
  let p = graphTiles.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(new URL(`./data/trailgraph/t/${key}.bin.gz`, document.baseURI));
      if (!res.ok) return [];
      return decodeTile(await gunzipIfNeeded(new Uint8Array(await res.arrayBuffer()))).edges;
    })().catch(() => []);
    graphTiles.set(key, p);
  }
  return p;
}

const asLine = (e: GraphEdge): Line3D => ({
  lon: Array.from(e.lon, (v) => v / 1e6),
  lat: Array.from(e.lat, (v) => v / 1e6),
  z: Array.from(e.z, (v) => v / 10),
});

export interface EdgeHit {
  edge: GraphEdge;
  line: Line3D;
  at: number;
  dist: number;
  /** length of the (simplified) edge line in metres */
  length: number;
}

/**
 * Nearest edge of the routable network within `maxDist` metres (tile + close neighbours). With
 * `prefer`, an edge passing that test wins over a nearer other one (signed line vs. OSM path along
 * the same way, Nr. 101).
 */
export async function nearestEdge(
  lon: number,
  lat: number,
  maxDist = 12,
  prefer?: (e: GraphEdge) => boolean,
): Promise<EdgeHit | null> {
  const tx = Math.floor(lon * 10);
  const ty = Math.floor(lat * 10);
  const fx = lon * 10 - tx;
  const fy = lat * 10 - ty;
  const keys: [number, number][] = [[tx, ty]];
  const nx = fx < 0.02 ? -1 : fx > 0.98 ? 1 : 0;
  const ny = fy < 0.02 ? -1 : fy > 0.98 ? 1 : 0;
  if (nx) keys.push([tx + nx, ty]);
  if (ny) keys.push([tx, ty + ny]);
  if (nx && ny) keys.push([tx + nx, ty + ny]);
  let best: EdgeHit | null = null;
  let bestPref: EdgeHit | null = null;
  for (const [x, y] of keys)
    for (const edge of await loadGraphTile(x, y)) {
      const line = asLine(edge);
      const n = nearestOnLine(line, lon, lat);
      if (n.dist > maxDist) continue;
      const hit = { edge, line, at: n.at, dist: n.dist, length: n.length };
      if (!best || n.dist < best.dist) best = hit;
      if (prefer?.(edge) && (!bestPref || n.dist < bestPref.dist)) bestPref = hit;
    }
  return bestPref ?? best;
}

const fmtInt = (n: number) => Math.round(n).toLocaleString("de-CH");
const fmtKm = (m: number) =>
  m < 1000 ? `${fmtInt(m)} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`;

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

function coversAt(map: MlMap, pt: maplibregl.Point): Cover[] {
  const out: Cover[] = [];
  for (const f of map.queryRenderedFeatures(pt)) {
    if (!f.sourceLayer) continue;
    const c = coverOf(f.sourceLayer, f.properties);
    if (c) out.push(c);
  }
  return out;
}

let popup: maplibregl.Popup | null = null;

/** Trail feature (base tiles) under the pointer, if the trail layer is visible. */
export function trailHitAt(map: MlMap, pt: maplibregl.Point): MapGeoJSONFeature | undefined {
  if (!map.getLayer("tk-trail-hit")) return undefined;
  if (map.getLayoutProperty("tk-trail-hit", "visibility") === "none") return undefined;
  const box: [maplibregl.PointLike, maplibregl.PointLike] = [
    [pt.x - 4, pt.y - 4],
    [pt.x + 4, pt.y + 4],
  ];
  return map.queryRenderedFeatures(box, { layers: ["tk-trail-hit"] })[0];
}

/** Info window for a trail: facts from the tiles, gradient from the swissTLM3D 3D lines. */
export function openTrailPopup(map: MlMap, f: MapGeoJSONFeature, at: maplibregl.LngLat): void {
  const facts = trailFacts(f.properties);
  const root = document.createElement("div");
  root.className = "trail-popup";
  const head = document.createElement("p");
  head.className = "trail-popup-kind";
  head.textContent = facts.catLabel;
  {
    const sw = document.createElement("span");
    sw.className = `trail-popup-sw cat-${facts.cat ?? "u"}`;
    sw.setAttribute("aria-hidden", "true");
    head.prepend(sw);
  }
  root.append(head);
  const dl = document.createElement("dl");
  dl.className = "lift-facts";
  const kindDd = row(dl, "Wegart", facts.kindLabel, facts.kind == null);
  const surfDd = row(dl, "Belag", facts.surface, facts.surface === "ungeprüft");
  if (facts.structure) row(dl, "Bauwerk", facts.structure);
  const cover = coversAt(map, map.project(at));
  if (facts.ground) cover.unshift(facts.ground === "über Fels" ? "fels" : "geroell");
  row(dl, "Umgebung", surroundingsText(cover));
  const slope = row(dl, "Steigung", "wird berechnet …", true);
  const stretch = row(dl, "Abschnitt", "…", true);
  root.append(dl);
  const unsigned = facts.cat == null;
  if (unsigned) {
    kindDd.textContent = unsignedKindLabel(f.properties);
    kindDd.className = "";
  }
  const sacDd = unsigned ? row(dl, "SAC-Skala", "…", true) : null;
  const visDd = unsigned ? row(dl, "Sichtbarkeit", "…", true) : null;
  const planDd = unsigned ? row(dl, "Im Planer", "…", true) : null;
  const src = document.createElement("p");
  src.className = "lift-popup-src";
  src.textContent = unsigned
    ? "Nicht signalisiert: keine Wegweiser und Markierungen, Zustand ungeprüft. Quelle: swisstopo (Grundkarte, swissTLM3D); SAC-Skala und Sichtbarkeit aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL); Steigung aus dem Geländemodell (Mapzen Terrain Tiles) – Schätzung."
    : "Quelle: swisstopo (Vektorkacheln, swissTLM3D); Steigung aus den Höhen des Wanderwegnetzes swissTLM3D – Schätzung, eigene Klassen.";
  root.append(src);

  popup?.remove();
  popup = new maplibregl.Popup({
    maxWidth: "300px",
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

  const isOsm = (e: GraphEdge) => (e.attr & CAT_MASK) === CAT_UNSIGNED;
  void nearestEdge(at.lng, at.lat, unsigned ? 15 : 12, (e) => isOsm(e) === unsigned).then((hit) => {
    if (unsigned) {
      const osm = hit && isOsm(hit.edge) ? hit.edge : null;
      if (sacDd && visDd && planDd) {
        const sac = osm ? sacOf(osm.attr) : 0;
        const vis = osm ? visOf(osm.attr) : 0;
        sacDd.textContent = osm ? `${SAC_LABEL[sac]}${sac ? " (OSM)" : ""}` : "ungeprüft";
        sacDd.className = sac ? "" : "muted";
        visDd.textContent = osm ? `${VIS_LABEL[vis]}${vis ? " (OSM)" : ""}` : "ungeprüft";
        visDd.className = vis ? "" : "muted";
        planDd.textContent = osm
          ? "nutzbar, mit Warnung „nicht signalisiert“"
          : "nicht im Planer (im Wegnetz-Graph hier kein Weg gefunden)";
        planDd.className = osm ? "" : "muted";
      }
      if (!osm) {
        slope.textContent = "ungeprüft";
        stretch.parentElement?.remove();
        return;
      }
    }
    if (!hit) {
      slope.textContent = "ungeprüft (Weg nicht im Wanderwegnetz-Graph gefunden)";
      stretch.parentElement?.remove();
      return;
    }
    const g = gradientAt(hit.line, hit.at);
    // graph format 2: kind of way and surface straight from swissTLM3D, class of the 50-m window
    const gf = graphFactsAt(hit.edge, hit.length > 0 ? hit.at / hit.length : 0);
    if (gf?.way && !unsigned) {
      kindDd.textContent = gf.way;
      kindDd.className = "";
    }
    if (gf?.surface) {
      surfDd.textContent = `${gf.surface} (${unsigned ? "OSM" : "swissTLM3D"})`;
      surfDd.className = "";
    }
    if (g == null) slope.textContent = "ungeprüft (Abschnitt zu kurz)";
    else {
      slope.textContent = `≈ ${fmtInt(Math.abs(g))} % (${slopeClass(g)}), gemessen über 50 m`;
      slope.className = "";
    }
    if (gf?.gradeMax != null)
      row(dl, "Steilste 50 m", `${fmtInt(gf.gradeMax)} % bis zur nächsten Verzweigung`);
    const e = hit.edge;
    stretch.textContent = `${fmtKm(e.len)} bis zur nächsten Verzweigung, ${fmtInt(e.up)} m auf und ${fmtInt(e.down)} m ab (in Gegenrichtung umgekehrt)`;
    stretch.className = "";
    // way engine (Nr. 108): origin of the section, estimated classification (loaded on click)
    const frac = hit.length > 0 ? hit.at / hit.length : 0;
    if (unsigned) row(dl, "Herkunft", ORIGIN_LABEL[originAt(e, frac)]);
    const clsDd = row(dl, "Einstufung", "wird geladen …", true);
    void wayClassOf(e.id, at.lng, at.lat).then((secs) => {
      const holder = clsDd.parentElement;
      if (!holder) return;
      const sac = unsigned ? sacOf(e.attr) : 0;
      for (const [t, v, m] of wayClassRows(secs ? sectionAt(secs, frac) : null, sac))
        dl.insertBefore(row(dl, t, v, m).parentElement!, holder);
      holder.remove();
    });
    // category of the graph edge differs from the tile? say so instead of hiding it
    if (facts.cat != null && (e.attr & CAT_MASK) !== facts.cat)
      row(dl, "Hinweis", "Wegnetz-Graph nennt eine andere Kategorie – ungeprüft", true);
  });
}

/* ---------- legend ---------- */

const legendLine = (color: string, extra = "") =>
  `<svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:${color};stroke-width:2.2${extra}"/></svg>`;

export function tacticalLegendHtml(): string {
  const grey = "#5b5f5c";
  return `<div class="legend-tactical">
    <p class="legend-head" id="legend-net">Wanderwegnetz (ab Zoom ${TRAIL_MIN}, swissTLM3D)</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-net">
      <li>${legendLine(TRAIL_COLOR[0])}Wanderweg</li>
      <li>${legendLine(TRAIL_COLOR[1])}Bergwanderweg</li>
      <li>${legendLine(TRAIL_COLOR[2])}Alpinwanderweg</li>
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:${grey};stroke-width:5"/><line x1="2" y1="4" x2="30" y2="4" style="stroke:${PAPER};stroke-width:2"/></svg>Strasse (hohle Linie)</li>
      <li>${legendLine(grey)}Fahrweg</li>
      <li>${legendLine(grey, ";stroke-dasharray:6 3.2")}Fussweg / Pfad</li>
      <li>${legendLine(grey, ";stroke-dasharray:0.2 4;stroke-linecap:round")}Wegspur</li>
      <li class="legend-note">Klick auf einen Weg: Belag, Steigung, Umgebung</li>
    </ul>
    <p class="legend-head" id="legend-unsigned">Nicht signalisiert (ab Zoom ${UNSIGNED_MIN + 0.5}); orange = Landeskarte und OpenStreetMap</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-unsigned">
      <li>${legendLine(UNSIGNED_COLOR, ";stroke-width:1.6;stroke-dasharray:5 3")}Fussweg / Pfad</li>
      <li>${legendLine(UNSIGNED_COLOR, ";stroke-width:1.6;stroke-dasharray:2 2.4")}Pfad über Fels / Geröll</li>
      <li>${legendLine(UNSIGNED_COLOR, ";stroke-width:1.9;stroke-dasharray:0.2 3.6;stroke-linecap:round")}Wegspur, Klettersteig</li>
      <li>${legendLine(UNSIGNED_COLOR, ";stroke-width:1.2;opacity:0.6")}Fahrweg</li>
      <li>${legendLine(ORIGIN_COLOR[ORIGIN_OSM], ";stroke-width:1.8;stroke-dasharray:5 2.6")}nur OpenStreetMap (nicht auf der Landeskarte)</li>
      <li>${legendLine(ORIGIN_COLOR[ORIGIN_TLM], ";stroke-width:1.8;stroke-dasharray:5 2.6")}nur Landeskarte (swissTLM3D, nicht in OpenStreetMap)</li>
      <li><span class="legend-sym legend-summitway" aria-hidden="true"></span>Weg bis zum Gipfel erfasst</li>
      <li class="legend-note">Keine Wegweiser und Markierungen. Im Planer nutzbar (OpenStreetMap, swissTLM3D), mit Warnung.</li>
    </ul>
    <p class="legend-head" id="legend-terrain">Gelände und Orte</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-terrain">
      ${hutLegendItemsHtml()}
      <li><span class="legend-sym legend-stop" aria-hidden="true"></span>Haltestelle (Bus)</li>
      <li><span class="legend-sym legend-pass" aria-hidden="true">)(</span>Pass, Sattel</li>
      <li><span class="legend-area legend-rock" aria-hidden="true"></span>Fels (Schraffur)</li>
      <li><span class="legend-area legend-scree" aria-hidden="true"></span>Geröll</li>
      <li><span class="legend-area legend-glacier" aria-hidden="true"></span>Gletscher</li>
    </ul>
    <div class="legend-slope" hidden>
      <p class="legend-head" id="legend-slope">Hangneigung (swisstopo)</p>
      <ul class="legend-list" aria-labelledby="legend-slope">
        ${SLOPE30_CLASSES.map(
          (c) =>
            `<li><span class="legend-swatch" style="background:${c.color};height:10px"></span>${c.label}</li>`,
        ).join("")}
      </ul>
      <p class="legend-note">Geländehinweis, keine Lawinenbeurteilung.</p>
    </div>
  </div>`;
}

/** Add the map legend section (once) and show the slope classes while that layer is on. */
export function addTacticalLegend(legendEl: HTMLElement | null): void {
  const body = legendEl?.querySelector(".legend-body");
  if (!body || body.querySelector(".legend-tactical")) return;
  body.insertAdjacentHTML("beforeend", tacticalLegendHtml());
  syncSlopeLegend();
}

let slopeOn = false;
export function setSlopeLegend(on: boolean): void {
  slopeOn = on;
  syncSlopeLegend();
}
function syncSlopeLegend(): void {
  const el = document.querySelector<HTMLElement>(".legend-slope");
  if (el) el.hidden = !slopeOn;
}
