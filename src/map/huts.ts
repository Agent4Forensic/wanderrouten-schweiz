/**
 * Huts, inns and restaurants on the map (DECISIONS Nr. 103, Jan 2026-12-13: „auf dem Wanderweg
 * eindeutig erkennen, was eine Hütte ist, wo ich unterkommen kann und Essen bekomme und was ein
 * normales Haus ist, wo ich nichts bekomme“).
 *
 * - Three symbols that differ in form and colour (ui/huts.ts): Übernachten + Essen (filled house),
 *   Nur Essen (round sign with fork and knife), Unbewartet (empty house). Normal houses: no sign.
 * - Closed on the planned day (opening hours, "Tag planen", else today): faded and struck through;
 *   no or unread hours = normal symbol, the info window says "ungeprüft".
 * - From zoom 14.5 the building of the place is coloured (2D: roof, 3D: the whole house), when the
 *   base-map building is certain (logic/huts.ts `matchBuilding`); unsure = not coloured.
 * - Replaces the base tiles' hut symbol (`tk-hut`); follows the overlay "Hütten und Haltestellen".
 * - Symbols are upright in 3D; behind a mountain they are hidden by the relief (depth test) and do
 *   not react to clicks (occlusion.ts).
 * Data: data/huts.json (pipeline/huts.py, OpenStreetMap). Nothing here goes to the network.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import "../styles/huts.css";
import {
  GROUP_MINZOOM,
  dayState,
  growRing,
  hutGroup,
  isHutsData,
  matchBuilding,
  type HutCat,
  type HutRec,
  type HutsData,
} from "../logic/huts";
import { getPlannedDay, onPlannedDay } from "../logic/poihours";
import { loadTrack } from "../data/load";
import { getState, subscribe } from "../state/store";
import { ownMode } from "../ownroute/mode";
import { HUT_COLOR, hutPopupContent } from "../ui/huts";
import { todayIso } from "../ui/pois";
import { liftStationHitAt } from "./lifts";

const SRC = "huts";
const BLDG_SRC = "huts-bldg";
const GROUPS = [4, 3, 2, 1] as const;
/** symbol layers, one per group (minzoom differs); g1 last = on top, placed first */
export const HUT_SYMBOL_LAYERS = GROUPS.map((g) => `huts-g${g}`);
export const HUT_BUILDING_LAYER = "huts-bldg-3d";
/** all layer ids (overlay "Hütten und Haltestellen" switches them) */
export const HUTS_LAYERS = [...HUT_SYMBOL_LAYERS, HUT_BUILDING_LAYER];
/** base-tile layer this replaces */
const REPLACED = "tk-hut";
/** colour the building from this zoom */
export const BUILDING_ZOOM = 14.5;
const MAX_BUILDING_CHECKS = 160;
const ATTR =
  'Hütten, Gasthäuser, Restaurants: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende</a>';

let mapRef: MlMap | null = null;
let data: HutsData | null = null;
let popup: maplibregl.Popup | null = null;
/** building ring per place id, once matched */
const buildingOf = new Map<string, [number, number][]>();
let dataP: Promise<HutsData | null> | null = null;

export function loadHuts(): Promise<HutsData | null> {
  dataP ??= fetch("./data/huts.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((d: unknown) => (isHutsData(d) ? d : null))
    .catch(() => null);
  return dataP;
}

const plannedOrToday = (): string => getPlannedDay() ?? todayIso();
/** ids ("n123"/"w456") of the huts and restaurants of the selected route */
let onRoute = new Set<string>();

function refresh(map: MlMap): void {
  if (data) (map.getSource(SRC) as maplibregl.GeoJSONSource | undefined)?.setData(features(data));
}

/** the selected route's huts/restaurants (from its POI list): their name comes from the route */
async function followRoute(map: MlMap): Promise<void> {
  const id = getState().selectedId;
  let ids = new Set<string>();
  if (id) {
    try {
      const t = await loadTrack(id);
      if (getState().selectedId !== id) return;
      ids = new Set(
        (t.properties.pois ?? [])
          .filter((p) => p.kind === "hut" || p.kind === "food")
          .map((p) => /\/(node|way)\/(\d+)$/.exec(p.osm))
          .filter((m): m is RegExpExecArray => !!m)
          .map((m) => `${m[1][0]}${m[2]}`),
      );
    } catch {
      // no track: names stay on the hut symbols
    }
  }
  if (ids.size === onRoute.size && [...ids].every((x) => onRoute.has(x))) return;
  onRoute = ids;
  refresh(map);
}

function features(d: HutsData): GeoJSON.FeatureCollection {
  const day = plannedOrToday();
  return {
    type: "FeatureCollection",
    features: d.huts.map((h, i) => ({
      type: "Feature",
      properties: {
        i,
        c: h.c,
        g: hutGroup(h),
        x: dayState(h, day) === "closed" ? 1 : 0,
        // on the selected route: the route already names it (layers.ts), no second label
        r: onRoute.has(h.id) ? 1 : 0,
        ...(h.n ? { n: h.n } : {}),
      },
      geometry: { type: "Point", coordinates: [h.x, h.y] },
    })),
  };
}

/** Load the places when first needed (zoom ≥ 9.5) and add the layers. */
export function attachHuts(map: MlMap): void {
  mapRef = map;
  let asked = false;
  const need = () => {
    if (asked || map.getZoom() < GROUP_MINZOOM[1] - 0.5) return;
    asked = true;
    void loadHuts().then((d) => {
      if (!d || mapRef !== map) return;
      data = d;
      addLayers(map, d);
    });
  };
  map.on("zoomend", need);
  need();
  onPlannedDay(() => refresh(map));
  subscribe((s, prev) => {
    if (s.selectedId !== prev.selectedId) void followRoute(map);
  });
  void followRoute(map);
}

function addLayers(map: MlMap, d: HutsData): void {
  if (map.getSource(SRC)) return;
  addImages(map);
  const vis =
    map.getLayer(REPLACED) && map.getLayoutProperty(REPLACED, "visibility") === "none"
      ? "none"
      : "visible";
  if (map.getLayer(REPLACED)) map.removeLayer(REPLACED);
  map.addSource(SRC, { type: "geojson", data: features(d), attribution: ATTR });
  map.addSource(BLDG_SRC, { type: "geojson", data: EMPTY });
  const L = (l: unknown) => l as maplibregl.LayerSpecification;

  // the building itself, coloured, just outside the base building's walls (no flicker)
  const afterBuildings = nextLayerAfter(map, "buildings-3d");
  map.addLayer(
    L({
      id: HUT_BUILDING_LAYER,
      type: "fill-extrusion",
      source: BLDG_SRC,
      minzoom: BUILDING_ZOOM - 0.5,
      layout: { visibility: vis },
      paint: {
        "fill-extrusion-color": ["match", ["get", "c"], ...colorPairs(), "#888"],
        "fill-extrusion-height": ["+", ["get", "h"], 0.6],
        "fill-extrusion-base": ["get", "b"],
        "fill-extrusion-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          BUILDING_ZOOM - 0.5,
          0,
          BUILDING_ZOOM,
          0.92,
        ],
        "fill-extrusion-vertical-gradient": true,
      },
    }),
    afterBuildings,
  );

  const before = map.getLayer("sel-poi-labels") ? "sel-poi-labels" : undefined;
  const icon = ["concat", "hut-", ["get", "c"], ["case", ["==", ["get", "x"], 1], "-x", ""]];
  for (const g of GROUPS) {
    const mz = GROUP_MINZOOM[g];
    const labelZoom = g === 1 ? 12 : g === 2 ? 13 : 14;
    map.addLayer(
      L({
        id: `huts-g${g}`,
        type: "symbol",
        source: SRC,
        minzoom: mz,
        filter: ["==", ["get", "g"], g],
        layout: {
          visibility: vis,
          "icon-image": icon,
          "icon-size": ["interpolate", ["linear"], ["zoom"], mz, 0.85, 14, 1.1, 17, 1.45],
          "icon-allow-overlap": ["step", ["zoom"], false, g <= 2 ? 12.5 : 15, true],
          // the sign stands on the place, the house itself stays visible below it
          "icon-anchor": "bottom",
          "icon-offset": [0, 1],
          "icon-pitch-alignment": "viewport",
          "icon-rotation-alignment": "viewport",
          "text-field": [
            "step",
            ["zoom"],
            "",
            labelZoom,
            ["case", ["==", ["get", "r"], 1], "", ["coalesce", ["get", "n"], ""]],
          ],
          "text-font": ["Frutiger Neue Condensed Medium"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 15, 12.5, 17, 14],
          "text-anchor": "top",
          "text-offset": [0, 0.25],
          "text-optional": true,
          "text-max-width": 9,
          "text-pitch-alignment": "viewport",
        },
        paint: {
          "text-color": ["match", ["get", "c"], ...Object.entries(HUT_COLOR).flat(), "#333"],
          "text-halo-color": "rgba(255, 255, 255, 0.95)",
          "text-halo-width": 1.4,
          "icon-opacity": 1,
          "text-opacity": ["case", ["==", ["get", "x"], 1], 0.6, 1],
        },
      }),
      before,
    );
  }
  wire(map);
  map.on("idle", () => updateBuildings(map));
  updateBuildings(map);
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

const colorPairs = (): string[] =>
  (Object.entries(HUT_COLOR) as [HutCat, string][]).flatMap(([k, v]) => [k, BLDG_COLOR[k] ?? v]);
/** building colours: lighter than the symbols so the house still reads as a house */
const BLDG_COLOR: Record<HutCat, string> = {
  stay: "#d9683a",
  food: "#9b6bd6",
  bare: "#7d8ea3",
};

function nextLayerAfter(map: MlMap, id: string): string | undefined {
  const layers = map.getStyle().layers ?? [];
  const i = layers.findIndex((l) => l.id === id);
  return i >= 0 ? layers[i + 1]?.id : undefined;
}

// ------------------------------------------------------------------------------------------
// building highlight
// ------------------------------------------------------------------------------------------

let lastKey = "";

function outerRings(f: maplibregl.MapGeoJSONFeature): [number, number][][] {
  const g = f.geometry;
  if (g.type === "Polygon") return [g.coordinates[0] as [number, number][]];
  if (g.type === "MultiPolygon") return g.coordinates.map((p) => p[0] as [number, number][]);
  return [];
}

function updateBuildings(map: MlMap): void {
  const src = map.getSource(BLDG_SRC) as maplibregl.GeoJSONSource | undefined;
  if (!src || !data) return;
  if (map.getZoom() < BUILDING_ZOOM - 0.5 || !map.getLayer("buildings-3d")) {
    if (lastKey !== "") src.setData(EMPTY);
    lastKey = "";
    return;
  }
  const b = map.getBounds();
  const w = map.getCanvas().clientWidth;
  const h = map.getCanvas().clientHeight;
  const out: GeoJSON.Feature[] = [];
  let checks = 0;
  const zKey = Math.floor(map.getZoom() * 2);
  for (const [i, r] of data.huts.entries()) {
    if (!b.contains([r.x, r.y])) continue;
    let ring = buildingOf.get(r.id);
    if (!ring && missAt.get(r.id) !== zKey && checks < MAX_BUILDING_CHECKS) {
      checks++;
      const p = map.project([r.x, r.y]);
      if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) continue;
      const pad = 40;
      const found = map.queryRenderedFeatures(
        [
          [p.x - pad, p.y - pad],
          [p.x + pad, p.y + pad],
        ],
        { layers: ["buildings-3d"] },
      );
      const rings: [number, number][][] = [];
      const heights: [number, number][] = [];
      for (const f of found)
        for (const rr of outerRings(f)) {
          rings.push(rr);
          heights.push([
            Number(f.properties.render_height ?? 5),
            Number(f.properties.render_min_height ?? 0),
          ]);
        }
      const k = matchBuilding([r.x, r.y], rings);
      if (k != null) {
        ring = rings[k];
        heightOf.set(r.id, heights[k]);
        buildingOf.set(r.id, ring);
      } else if (map.areTilesLoaded()) missAt.set(r.id, zKey);
    }
    if (!ring) continue;
    const [hh, bb] = heightOf.get(r.id) ?? [5, 0];
    out.push({
      type: "Feature",
      properties: { c: r.c, h: hh, b: bb, i },
      geometry: { type: "Polygon", coordinates: [growRing(ring, 0.35)] },
    });
  }
  const key = out.map((f) => f.properties?.i).join(",");
  if (key === lastKey) return;
  lastKey = key;
  src.setData({ type: "FeatureCollection", features: out });
}
const heightOf = new Map<string, [number, number]>();
/** unsure / no building at this half zoom step: not asked again until the zoom changes */
const missAt = new Map<string, number>();

/** counts for checks and screenshots: places with a coloured building */
export function hutBuildingCount(): number {
  return lastKey ? lastKey.split(",").length : 0;
}

// ------------------------------------------------------------------------------------------
// interaction
// ------------------------------------------------------------------------------------------

function hitAt(map: MlMap, pt: maplibregl.Point): { r: HutRec } | null {
  if (!data) return null;
  const layers = HUTS_LAYERS.filter(
    (id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none",
  );
  if (!layers.length) return null;
  const f = map.queryRenderedFeatures(
    [
      [pt.x - 7, pt.y - 7],
      [pt.x + 7, pt.y + 7],
    ],
    { layers },
  )[0];
  const r = f ? data.huts[Number(f.properties.i)] : undefined;
  return r ? { r } : null;
}

/** True if a click here belongs to a hut / restaurant (layers.ts then keeps the route selected). */
export function hutHitAt(pt: maplibregl.Point): boolean {
  return !!mapRef && !ownMode.active && !!hitAt(mapRef, pt);
}

function wire(map: MlMap): void {
  const canvas = map.getCanvas();
  map.on("mousemove", (e: MapMouseEvent) => {
    if (ownMode.active) return;
    if (hitAt(map, e.point)) canvas.style.cursor = "pointer";
  });
  map.on("click", (e: MapMouseEvent) => {
    // a lift station right under the click wins (one window, not two – DECISIONS Nr. 114)
    if (ownMode.active || liftStationHitAt(e.point)) return;
    const h = hitAt(map, e.point);
    if (h) openHutPopup(h.r);
  });
}

export function openHutPopup(r: HutRec): void {
  const map = mapRef;
  if (!map) return;
  popup?.remove();
  popup = new maplibregl.Popup({
    maxWidth: "320px",
    offset: 12,
    focusAfterOpen: false,
    className: "hut-popup-wrap",
  })
    .setLngLat([r.x, r.y])
    .setDOMContent(hutPopupContent(r, getPlannedDay()))
    .addTo(map);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
}

// ------------------------------------------------------------------------------------------
// symbols (canvas; same shapes as the SVGs in ui/huts.ts)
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

function house(g: CanvasRenderingContext2D): void {
  g.beginPath();
  g.moveTo(9, 1.6);
  g.lineTo(16.6, 8.4);
  g.lineTo(14.8, 8.4);
  g.lineTo(14.8, 16.4);
  g.lineTo(3.2, 16.4);
  g.lineTo(3.2, 8.4);
  g.lineTo(1.4, 8.4);
  g.closePath();
}

const DRAW: Record<HutCat, (g: CanvasRenderingContext2D) => void> = {
  stay: (g) => {
    house(g);
    g.lineJoin = "round";
    g.lineWidth = 3.4;
    g.strokeStyle = "#ffffff";
    g.stroke();
    g.fillStyle = HUT_COLOR.stay;
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = HUT_COLOR.stay;
    g.stroke();
    // bed: headboard, mattress, pillow
    g.strokeStyle = "#ffffff";
    g.lineWidth = 1.1;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(5.6, 11);
    g.lineTo(5.6, 15.2);
    g.moveTo(5.6, 14.6);
    g.lineTo(12.6, 14.6);
    g.lineTo(12.6, 13.4);
    g.moveTo(7.4, 13);
    g.lineTo(12.6, 13);
    g.stroke();
    g.beginPath();
    g.arc(7.3, 11.6, 0.85, 0, Math.PI * 2);
    g.fillStyle = "#ffffff";
    g.fill();
  },
  food: (g) => {
    g.beginPath();
    g.arc(9, 9, 7.6, 0, Math.PI * 2);
    g.fillStyle = HUT_COLOR.food;
    g.fill();
    g.lineWidth = 1.8;
    g.strokeStyle = "#ffffff";
    g.stroke();
    g.lineWidth = 1.3;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(6.3, 4.6);
    g.lineTo(6.3, 13.4);
    g.moveTo(5, 4.6);
    g.lineTo(5, 7.2);
    g.quadraticCurveTo(5, 8.2, 6.3, 8.2);
    g.quadraticCurveTo(7.6, 8.2, 7.6, 7.2);
    g.lineTo(7.6, 4.6);
    g.moveTo(11.6, 13.4);
    g.lineTo(11.6, 4.6);
    g.quadraticCurveTo(13.2, 6, 12.8, 9);
    g.lineTo(11.6, 9);
    g.stroke();
  },
  bare: (g) => {
    house(g);
    g.lineJoin = "round";
    g.lineWidth = 3.6;
    g.strokeStyle = "#ffffff";
    g.stroke();
    g.fillStyle = "#ffffff";
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = HUT_COLOR.bare;
    g.stroke();
  },
};

function strike(g: CanvasRenderingContext2D): void {
  g.globalAlpha = 1;
  g.lineCap = "round";
  for (const [w, c] of [
    [3.6, "#ffffff"],
    [1.7, "#1f2937"],
  ] as const) {
    g.lineWidth = w;
    g.strokeStyle = c;
    g.beginPath();
    g.moveTo(2, 16.5);
    g.lineTo(16.5, 2);
    g.stroke();
  }
}

function addImages(map: MlMap): void {
  for (const cat of Object.keys(DRAW) as HutCat[]) {
    icon(map, `hut-${cat}`, 18, DRAW[cat]);
    icon(map, `hut-${cat}-x`, 18, (g) => {
      g.globalAlpha = 0.6;
      DRAW[cat](g);
      strike(g);
    });
  }
}
