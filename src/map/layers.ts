import { ridgeLines } from "../logic/ridge";
import { walkedProfile } from "../ui/profile";
import * as maplibregl from "maplibre-gl";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  Map as MlMap,
  MapGeoJSONFeature,
} from "maplibre-gl";
import { getState, routeById, setState, subscribe, type State } from "../state/store";
import { loadOverviewFine, loadTrack } from "../data/load";
import {
  CAT_COLOR,
  CAT_LABEL,
  HOLLOW_SIDE,
  IS_HOLLOW,
  KIND_DASH,
  KIND_DASH_EXPR,
  KIND_LABEL,
  SOLID_FILTER,
  hiddenPieces,
  indexOverview,
  pieceLabel,
  routesOnPiece,
  selectedLines,
  type OverviewData,
  type LineKind,
  type OverviewIndex,
  type PieceCat,
} from "./overview";
import { prefetchRoute } from "./tilecache";
import { ownMode } from "../ownroute/mode";
import { liftHitAt } from "./lifts";
import { stopHitAt } from "./stops";
import { skiHitAt } from "./ski";
import { addTacticalLegend, openTrailPopup, trailHitAt } from "./tactical";
import { summitWayHitAt } from "./summitways";
import { wayEngineHitAt } from "./wayengine";
import { hourMarks } from "../logic/hikingtime";
import { filterRoutes } from "../logic/filter";
import { circleRing } from "../logic/geo";
import {
  EXAGGERATION_3D,
  PITCH_3D,
  isTerrainOn,
  prefersReducedMotion,
  setTerrainOn,
} from "./createMap";
import { interpolateAt } from "../ui/profile";
import { POI_COLOR, poiPopupContent } from "../ui/pois";
import { appendPoiPhoto } from "../ui/photos";
import { peakHitAt, startLookAround } from "./peakphoto";
import { lookEndedRecently } from "./lookaround";
import { hutHitAt } from "./huts";
import { homeLine } from "../ui/home";
import { SAC_COLOR, SAC_LABEL, SAC_UNKNOWN_COLOR } from "../ui/labels";
import type { Profile, Route, Sac, TrackFeature } from "../types";

type FC = GeoJSON.FeatureCollection;

export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende (ODbL)</a>';

const EMPTY: FC = { type: "FeatureCollection", features: [] };
const CASING = "#ffffff";
/** neutral colour for the line-kind samples in the legend */
const ROUTE_KIND_GREY = "#4b4f4c";
const HALO_DARK = "#1c1c19";
const CLUSTER_FILL = "#2e4a3a";
const AREA_COLOR = "#0e7490";
const BASE_W: [number, number, number] = [2.2, 4, 7];
/** far outside the maxBounds: outer ring of the veil around the "Start ab" circle */
const OUTER_RING: [number, number][] = [
  [0, 40],
  [20, 40],
  [20, 52],
  [0, 52],
  [0, 40],
];

/** Zoom plan for ~1'000 routes (see DECISIONS): clusters ≤ z8, single starts from z9, lines from z8;
 * the overview switches from the coarse to the fine (snapped) geometry from z10. */
export const ZOOM = {
  clusterMax: 8,
  linesFrom: 8,
  startsTo: 13,
  fineFrom: 10,
} as const;

/** Our layers, bottom → top. The selected route and its POIs are always drawn on top. */
const L = {
  area: "start-area-fill",
  areaLine: "start-area-line",
  casing: "routes-casing",
  line: "routes-line",
  dashed: "routes-line-routed",
  hit: "routes-hit",
  starts: "route-starts",
  clusters: "route-clusters",
  hoverStart: "hover-start",
  selCasing: "sel-casing",
  selLine: "sel-line",
  selDashed: "sel-line-dashed",
  pois: "sel-pois",
  cursor: "profile-cursor",
} as const;

let mapRef: MlMap | null = null;
let selTrack: TrackFeature | null = null;
/** profile of the whole walk (there-and-back: incl. the way back), matches the profile chart */
let selProfile: Profile | null = null;
let selBounds: maplibregl.LngLatBounds | null = null;
let hlPoi: number | null = null;
let popup: maplibregl.Popup | null = null;
let markers: maplibregl.Marker[] = [];
let placeMarker: maplibregl.Marker | null = null;
let selToken = 0;
/** overview pieces (shared stretches of path) and the routes on them */
let ovIx: OverviewIndex | null = null;
/** route ids shown by the filters */
let visibleIds = new Set<string>();
/** overview pieces hidden by the filters (feature-state "h" on the line source) */
let hidden = new Set<number>();
/** piece under the mouse (feature-state "hover"), and the pieces of the hovered route */
let hoverPiece: number | null = null;
let hoverRoutePieces: number[] = [];
let piecePopup: maplibregl.Popup | null = null;

const sacColor = (s: Sac | null): string => (s ? SAC_COLOR[s] : SAC_UNKNOWN_COLOR);

const hoverCase = (on: number | string, off: number | string): ExpressionSpecification => [
  "case",
  ["boolean", ["feature-state", "hover"], false],
  on,
  off,
];

const zoomWidth = (z7: number, z11: number, z15: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  7,
  z7,
  11,
  z11,
  15,
  z15,
];

/** Zoom-dependent width, `on`/`off` px added for hovered/other features ("zoom" must stay top-level). */
const zoomWidthHover = (
  [z7, z11, z15]: [number, number, number],
  on: number,
  off: number,
): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  7,
  hoverCase(z7 + on, z7 + off),
  11,
  hoverCase(z11 + on, z11 + off),
  15,
  hoverCase(z15 + on, z15 + off),
];

/** Line opacity: 0 for pieces without a visible route, dimmed while a route is selected (the
 * selected route is drawn on top in full). */
const lineOpacity = (selId: string | null, base: number): ExpressionSpecification => [
  "case",
  ["boolean", ["feature-state", "h"], false],
  0,
  selId ? base * 0.18 : base,
];

const catColor = [
  "match",
  ["get", "c"],
  0,
  CAT_COLOR[0],
  1,
  CAT_COLOR[1],
  2,
  CAT_COLOR[2],
  CAT_COLOR[-1],
] as ExpressionSpecification;

/**
 * Width and gap of a route line by zoom (DECISIONS Nr. 85): a road (`IS_HOLLOW`) is drawn as two
 * thin lines in the category colour with a gap (MapLibre `line-gap-width`) through which the white
 * casing shows – "hohle Linie" like on the map – from `hollowFrom` on (below: too thin to read).
 * `hover`: px added for hovered/other features (as `zoomWidthHover`).
 */
function kindWidths(
  stops: [number, number][],
  hollowFrom: number,
  hover?: [number, number],
): { width: ExpressionSpecification; gap: ExpressionSpecification } {
  const hv = (v: number, k = 1) =>
    hover
      ? hoverCase(v + hover[0] * k, v + hover[1] * k)
      : (v as unknown as ExpressionSpecification);
  const width: unknown[] = ["interpolate", ["linear"], ["zoom"]];
  const gap: unknown[] = ["interpolate", ["linear"], ["zoom"]];
  for (const [z, w] of stops) {
    const side = w * HOLLOW_SIDE;
    width.push(z, z >= hollowFrom ? ["case", IS_HOLLOW, hv(side, 0.5), hv(w)] : hv(w));
    gap.push(z, z >= hollowFrom ? ["case", IS_HOLLOW, w + 0.6 - 2 * side, 0] : 0);
  }
  return {
    width: width as unknown as ExpressionSpecification,
    gap: gap as unknown as ExpressionSpecification,
  };
}

const OVERVIEW_W = kindWidths(
  [
    [7, BASE_W[0]],
    [10, 3.55],
    [11, BASE_W[1]],
    [15, BASE_W[2]],
  ],
  11,
  [2, 0],
);
const SELECTED_W = kindWidths(
  [
    [7, 4],
    [11, 5],
    [15, 7],
  ],
  7,
);

/** Start points of the visible routes (clustered source; rebuilt on filter change). */
function startsFC(routes: Route[]): FC {
  return {
    type: "FeatureCollection",
    features: routes
      .filter((r) => r.start)
      .map((r) => ({
        type: "Feature",
        properties: { id: r.id, c: sacColor(r.sac), e: r.tier === "empfohlen" ? 1 : 0 },
        geometry: { type: "Point", coordinates: [r.start!.lon, r.start!.lat] },
      })),
  };
}

/** Count bubble images for clusters, drawn on demand (no glyph server needed). */
function clusterImage(map: MlMap, id: string): void {
  const label = id.slice("cl-".length);
  const n = Number(label.replace(/\D/g, "")) || 0;
  const ratio = 2;
  const css = n < 10 ? 30 : n < 50 ? 36 : n < 200 ? 44 : 52;
  const size = css * ratio;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return;
  const r = size / 2;
  g.fillStyle = "rgba(255,255,255,0.95)";
  g.beginPath();
  g.arc(r, r, r - 1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = CLUSTER_FILL;
  g.beginPath();
  g.arc(r, r, r - 3 * ratio, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ffffff";
  g.font = `700 ${(n < 1000 ? 13 : 12) * ratio}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, r, r + ratio);
  const img = g.getImageData(0, 0, size, size);
  if (!map.hasImage(id))
    map.addImage(
      id,
      { width: size, height: size, data: new Uint8Array(img.data.buffer) },
      { pixelRatio: ratio },
    );
}

export function attachRouteLayers(map: MlMap, overview: OverviewData, legendEl: HTMLElement): void {
  mapRef = map;
  ovIx = indexOverview(overview);
  // one feature per stretch of path (shared by several routes: drawn once), category as property
  const lines: FC = { type: "FeatureCollection", features: overview.features };

  map.setMissingStyleImageResolver((id) => {
    if (id.startsWith("cl-")) clusterImage(map, id);
  });

  map.addSource("start-area", { type: "geojson", data: EMPTY });
  map.addSource("routes", {
    type: "geojson",
    data: lines,
    promoteId: "i",
    attribution: `${OSM_ATTRIBUTION} · Wegnetz © swisstopo (swissTLM3D)`,
  });
  map.addSource("route-starts", {
    type: "geojson",
    data: EMPTY,
    cluster: true,
    clusterMaxZoom: ZOOM.clusterMax,
    clusterRadius: 46,
  });
  map.addSource("hover-start", { type: "geojson", data: EMPTY });
  map.addSource("sel-track", { type: "geojson", data: EMPTY, attribution: OSM_ATTRIBUTION });
  map.addSource("sel-pois", { type: "geojson", data: EMPTY, promoteId: "i" });
  map.addSource("profile-cursor", { type: "geojson", data: EMPTY });
  map.addSource("sel-marks", { type: "geojson", data: EMPTY });
  map.addSource("sel-ridge", { type: "geojson", data: EMPTY });

  map.addLayer({
    id: L.area,
    type: "fill",
    source: "start-area",
    // veil outside the radius (polygon with the circle as hole) keeps the focus on the area
    paint: { "fill-color": "#f4f4ef", "fill-opacity": 0.45 },
  });
  map.addLayer({
    id: L.areaLine,
    type: "line",
    source: "start-area",
    paint: {
      "line-color": AREA_COLOR,
      "line-width": 2.5,
      "line-dasharray": [3, 1.5],
      "line-opacity": 0.95,
    },
  });

  const lineLayout = { "line-cap": "round", "line-join": "round" } as const;
  map.addLayer({
    id: L.casing,
    type: "line",
    source: "routes",
    minzoom: ZOOM.linesFrom,
    layout: lineLayout,
    paint: {
      "line-color": hoverCase(HALO_DARK, CASING),
      "line-opacity": lineOpacity(null, 0.8),
      "line-width": zoomWidthHover(BASE_W, 5, 3),
    },
  });
  // colour = category; line = kind of way (Nr. 85): Fahrweg solid, Strasse hollow, Pfad dashed,
  // Wegspur dotted, unchecked stretches grey dotted
  // (layer ids kept: the "Eigene Route" planner hides them by id)
  for (const [id, dashed] of [
    [L.line, false],
    [L.dashed, true],
  ] as const) {
    map.addLayer({
      id,
      type: "line",
      source: "routes",
      minzoom: ZOOM.linesFrom,
      filter: dashed ? ["!", SOLID_FILTER] : SOLID_FILTER,
      layout: lineLayout,
      paint: {
        "line-color": catColor,
        "line-opacity": lineOpacity(null, 1),
        ...(dashed
          ? { "line-width": zoomWidthHover(BASE_W, 2, 0), "line-dasharray": KIND_DASH_EXPR }
          : { "line-width": OVERVIEW_W.width, "line-gap-width": OVERVIEW_W.gap }),
      },
    });
  }
  // wide invisible line for comfortable hover/click
  map.addLayer({
    id: L.hit,
    type: "line",
    source: "routes",
    minzoom: ZOOM.linesFrom,
    paint: { "line-color": "#000", "line-opacity": 0, "line-width": 16 },
  });
  // single start points (beyond the cluster zoom), coloured by SAC; curated ones a bit larger
  map.addLayer({
    id: L.starts,
    type: "circle",
    source: "route-starts",
    filter: ["!", ["has", "point_count"]],
    maxzoom: ZOOM.startsTo,
    paint: {
      "circle-color": ["get", "c"],
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6,
        ["case", ["==", ["get", "e"], 1], 5.5, 4.5],
        11,
        ["case", ["==", ["get", "e"], 1], 7.5, 6],
      ],
      "circle-stroke-color": CASING,
      "circle-stroke-width": ["case", ["==", ["get", "e"], 1], 2.5, 1.5],
      "circle-pitch-alignment": "map",
    },
  });
  // clusters: count bubbles (images generated in styleimagemissing)
  map.addLayer({
    id: L.clusters,
    type: "symbol",
    source: "route-starts",
    filter: ["has", "point_count"],
    layout: {
      "icon-image": ["concat", "cl-", ["get", "point_count_abbreviated"]],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });
  map.addLayer({
    id: L.hoverStart,
    type: "circle",
    source: "hover-start",
    paint: {
      "circle-color": ["get", "c"],
      "circle-radius": 9,
      "circle-stroke-color": HALO_DARK,
      "circle-stroke-width": 3,
      "circle-pitch-alignment": "map",
    },
  });
  // ridge stretches of the selected route: calm bluish-grey band under the line, like the profile tint (Nr. 111)
  map.addLayer({
    id: "sel-ridge",
    type: "line",
    source: "sel-ridge",
    layout: lineLayout,
    paint: {
      "line-color": "rgb(70, 78, 110)",
      "line-width": zoomWidth(14, 18, 24),
      "line-opacity": 0.28,
    },
  });
  // selected route, full resolution – always on top of the overview
  map.addLayer({
    id: L.selCasing,
    type: "line",
    source: "sel-track",
    layout: lineLayout,
    paint: { "line-color": CASING, "line-width": zoomWidth(7, 9, 11), "line-opacity": 0.95 },
  });
  // selected route A → B on the paths of the map: colour = swissTLM3D category, line = kind of way
  map.addLayer({
    id: L.selLine,
    type: "line",
    source: "sel-track",
    filter: SOLID_FILTER,
    layout: lineLayout,
    paint: {
      "line-color": catColor,
      "line-width": SELECTED_W.width,
      "line-gap-width": SELECTED_W.gap,
    },
  });
  map.addLayer({
    id: L.selDashed,
    type: "line",
    source: "sel-track",
    filter: ["!", SOLID_FILTER],
    layout: lineLayout,
    paint: {
      "line-color": catColor,
      "line-width": zoomWidth(4, 5, 7),
      "line-dasharray": KIND_DASH_EXPR,
    },
  });
  const poiMatch = [
    "match",
    ["get", "kind"],
    ...Object.entries(POI_COLOR).flat(),
    SAC_UNKNOWN_COLOR,
  ] as unknown as ExpressionSpecification;
  map.addLayer({
    id: L.pois,
    type: "circle",
    source: "sel-pois",
    paint: {
      "circle-color": poiMatch,
      "circle-radius": ["case", ["boolean", ["feature-state", "hl"], false], 10, 6],
      "circle-stroke-color": [
        "case",
        ["boolean", ["feature-state", "hl"], false],
        HALO_DARK,
        CASING,
      ],
      "circle-stroke-width": ["case", ["boolean", ["feature-state", "hl"], false], 3, 2],
      "circle-pitch-alignment": "map",
    },
  });
  // names of huts, restaurants, stations, peaks and viewpoints on the selected route: upright in 3D
  map.addLayer({
    id: "sel-poi-labels",
    type: "symbol",
    source: "sel-pois",
    minzoom: 11,
    filter: [
      "all",
      ["has", "name"],
      ["match", ["get", "kind"], ["hut", "food", "station", "peak", "viewpoint"], true, false],
    ],
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Frutiger Neue Condensed Bold"],
      "text-size": ["match", ["get", "kind"], "hut", 14, 12],
      "text-offset": [0, -1.3],
      "text-anchor": "bottom",
      "text-max-width": 10,
      "text-optional": true,
      "symbol-sort-key": ["match", ["get", "kind"], "hut", 0, "peak", 1, "station", 2, 3],
    },
    paint: {
      "text-color": ["match", ["get", "kind"], "hut", "#7a2e0e", "#1f2a24"],
      "text-halo-color": "rgba(255, 255, 255, 0.95)",
      "text-halo-width": 1.8,
    },
  });
  // walking-time marks along the selected route ("1 h", "2 h", …)
  map.addLayer({
    id: "sel-marks",
    type: "circle",
    source: "sel-marks",
    paint: {
      "circle-radius": 11,
      "circle-color": "#ffffff",
      "circle-stroke-color": "#1f2a24",
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "viewport",
    },
  });
  map.addLayer({
    id: "sel-marks-label",
    type: "symbol",
    source: "sel-marks",
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Frutiger Neue Condensed Bold"],
      "text-size": 11,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: { "text-color": "#1f2a24" },
  });
  map.addLayer({
    id: L.cursor,
    type: "circle",
    source: "profile-cursor",
    paint: {
      "circle-color": "#c2410c",
      "circle-radius": 7,
      "circle-stroke-color": CASING,
      "circle-stroke-width": 3,
      "circle-pitch-alignment": "map",
    },
  });

  wireInteraction(map);
  renderLegend(legendEl);
  addTacticalLegend(legendEl);

  // state → map: feature-state for the lines (no re-tiling), setData for the clustered starts
  let visKey = "";
  const applyFilter = (s: State) => {
    const visible = filterRoutes(s.routes, s.filters, s.user);
    const key = visible.length + ":" + visible.map((r) => r.id).join("|");
    if (key === visKey) return;
    visKey = key;
    visibleIds = new Set(visible.map((r) => r.id));
    const nextHidden = ovIx ? hiddenPieces(ovIx, visibleIds) : new Set<number>();
    for (const id of hidden)
      if (!nextHidden.has(id)) map.setFeatureState({ source: "routes", id }, { h: false });
    for (const id of nextHidden)
      if (!hidden.has(id)) map.setFeatureState({ source: "routes", id }, { h: true });
    hidden = nextHidden;
    src("route-starts")?.setData(startsFC(visible));
  };
  const applyHover = (id: string | null) => {
    for (const p of hoverRoutePieces)
      if (p !== hoverPiece) map.setFeatureState({ source: "routes", id: p }, { hover: false });
    const ri = id != null ? ovIx?.routeIndex.get(id) : undefined;
    hoverRoutePieces = ri != null ? (ovIx?.piecesOfRoute[ri] ?? []) : [];
    for (const p of hoverRoutePieces)
      map.setFeatureState({ source: "routes", id: p }, { hover: true });
    const r = id ? routeById(id) : undefined;
    src("hover-start")?.setData(
      r?.start && visibleIds.has(r.id)
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { c: sacColor(r.sac) },
                geometry: { type: "Point", coordinates: [r.start.lon, r.start.lat] },
              },
            ],
          }
        : EMPTY,
    );
  };
  const applySelectionDim = (id: string | null) => {
    map.setPaintProperty(L.line, "line-opacity", lineOpacity(id, 1));
    map.setPaintProperty(L.dashed, "line-opacity", lineOpacity(id, 1));
    piecePopup?.remove();
    map.setPaintProperty(L.casing, "line-opacity", lineOpacity(id, 0.8));
    map.setPaintProperty(L.starts, "circle-opacity", id ? 0.25 : 1);
    map.setPaintProperty(L.starts, "circle-stroke-opacity", id ? 0.25 : 1);
    // a selected route is the only thing that counts: groups of other routes step back
    map.setPaintProperty(L.clusters, "icon-opacity", id ? 0.3 : 1);
    map.setPaintProperty(L.clusters, "text-opacity", id ? 0.35 : 1);
  };

  // fine geometry from zoom 10: loaded once, then used at every zoom (MapLibre simplifies per tile)
  let fineAsked = false;
  const loadFine = () => {
    if (fineAsked || map.getZoom() < ZOOM.fineFrom) return;
    fineAsked = true;
    void loadOverviewFine().then((fine) => {
      if (!fine || !ovIx || fine.features.length !== ovIx.data.features.length) return;
      ovIx = indexOverview(fine);
      src("routes")?.setData({ type: "FeatureCollection", features: fine.features });
      // feature-state survives setData; set it again in case the source was re-created
      for (const id of hidden) map.setFeatureState({ source: "routes", id }, { h: true });
    });
  };
  map.on("zoomend", loadFine);
  loadFine();

  const s0 = getState();
  applyFilter(s0);
  applyHover(s0.hoverId);
  applySelectionDim(s0.selectedId);
  applyStartArea(s0, false);
  void select(s0.selectedId);

  let cursorRaf = 0;
  let filterRaf = 0;
  subscribe((s, prev) => {
    if (s.routes !== prev.routes || s.filters !== prev.filters || s.user !== prev.user) {
      // coalesce bursts (typing, chip removal) into one map update per frame
      if (!filterRaf)
        filterRaf = requestAnimationFrame(() => {
          filterRaf = 0;
          applyFilter(getState());
        });
    }
    if (s.filters.start !== prev.filters.start || s.filters.radiusKm !== prev.filters.radiusKm)
      applyStartArea(s, true);
    if (s.hoverId !== prev.hoverId) applyHover(s.hoverId);
    if (s.selectedId !== prev.selectedId) {
      applySelectionDim(s.selectedId);
      void select(s.selectedId);
    }
    if (s.profileHoverKm !== prev.profileHoverKm && !cursorRaf) {
      cursorRaf = requestAnimationFrame(() => {
        cursorRaf = 0;
        updateCursor(getState().profileHoverKm);
      });
    }
  });
}

/** Radius circle + marker of the "Start ab" place; fit the map to the circle when it changes. */
function applyStartArea(s: State, fit: boolean): void {
  const map = mapRef;
  if (!map) return;
  placeMarker?.remove();
  placeMarker = null;
  const st = s.filters.start;
  if (!st) {
    src("start-area")?.setData(EMPTY);
    return;
  }
  const ring = circleRing(st.lat, st.lon, s.filters.radiusKm);
  src("start-area")?.setData({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [OUTER_RING, [...ring].reverse()] },
      },
    ],
  });
  const el = document.createElement("div");
  el.className = `place-pin${st.kind === "geo" ? " place-pin-geo" : ""}`;
  el.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s-7-6.6-7-12a7 7 0 0 1 14 0c0 5.4-7 12-7 12z"/><circle cx="12" cy="10" r="2.6" class="pin-glyph"/></svg>';
  placeMarker = new maplibregl.Marker({ element: el, anchor: "bottom" })
    .setLngLat([st.lon, st.lat])
    .addTo(map);
  placeMarker.getElement().setAttribute("role", "img");
  placeMarker
    .getElement()
    .setAttribute("aria-label", `Startort: ${st.name}, Umkreis ${s.filters.radiusKm} km`);
  placeMarker.getElement().title = `${st.name} · ${s.filters.radiusKm} km Umkreis`;
  if (fit && !s.selectedId) {
    const b = new maplibregl.LngLatBounds();
    for (const c of ring) b.extend(c);
    map.fitBounds(b, {
      padding: overlayPadding(),
      maxZoom: 13,
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      duration: prefersReducedMotion() ? 0 : 600,
    });
  }
}

function src(id: string): GeoJSONSource | undefined {
  return mapRef?.getSource<GeoJSONSource>(id);
}

function updateCursor(km: number | null): void {
  const p =
    km != null && selTrack
      ? interpolateAt(selProfile ?? selTrack.properties.profile, km * 1000)
      : null;
  src("profile-cursor")?.setData(
    p
      ? {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: [p.lon, p.lat] },
            },
          ],
        }
      : EMPTY,
  );
}

function clearSelection(): void {
  selTrack = null;
  selProfile = null;
  selBounds = null;
  hlPoi = null;
  popup?.remove();
  popup = null;
  markers.forEach((m) => m.remove());
  markers = [];
  src("sel-track")?.setData(EMPTY);
  src("sel-pois")?.setData(EMPTY);
  src("profile-cursor")?.setData(EMPTY);
  src("sel-marks")?.setData(EMPTY);
  src("sel-ridge")?.setData(EMPTY);
}

function trackBounds(t: TrackFeature): maplibregl.LngLatBounds {
  const b = new maplibregl.LngLatBounds();
  const g = t.geometry;
  const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  for (const line of lines) for (const c of line) b.extend(c);
  return b;
}

function pinMarker(lngLat: [number, number], kind: "start" | "end", label: string) {
  const el = document.createElement("div");
  el.className = `route-pin route-pin-${kind}`;
  el.setAttribute("role", "img");
  el.title = label;
  el.innerHTML =
    kind === "start"
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z" class="pin-glyph"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 7v10M9 7h7l-2 2.5 2 2.5H9" class="pin-glyph pin-flag"/></svg>';
  const m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(lngLat);
  // MapLibre sets a generic aria-label; replace with the place name
  m.getElement().setAttribute("aria-label", label);
  return m;
}

async function select(id: string | null): Promise<void> {
  const token = ++selToken;
  const map = mapRef;
  if (!map) return;
  clearSelection();
  const route = routeById(id);
  if (!route || !route.track) return;
  let track: TrackFeature;
  try {
    track = await loadTrack(route.id);
  } catch {
    return; // detail view reports the error
  }
  if (token !== selToken) return;
  selTrack = track;
  selProfile = track.properties.profile ? walkedProfile(track.properties.profile, route) : null;
  selBounds = trackBounds(track);
  src("sel-track")?.setData(selectedLines(track));
  const one = track.properties.profile;
  src("sel-ridge")?.setData({
    type: "FeatureCollection",
    features:
      one && route.ridge
        ? ridgeLines(one, route.ridge.segments_km).map((c) => ({
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: c },
          }))
        : [],
  });
  src("sel-pois")?.setData({
    type: "FeatureCollection",
    features: (track.properties.pois ?? []).map((p, i) => ({
      type: "Feature",
      properties: p.name ? { i, kind: p.kind, name: p.name } : { i, kind: p.kind },
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    })),
  });
  const prof = track.properties.profile ?? { lon: [], lat: [] };
  // load the slopes around this route in full 3D detail first
  prefetchRoute(prof.lon.map((x, i) => [x, prof.lat[i]] as [number, number]));
  const full = track.properties.profile;
  src("sel-marks")?.setData({
    type: "FeatureCollection",
    features: full
      ? hourMarks(full).map((m) => ({
          type: "Feature",
          properties: {
            label: Number.isInteger(m.hours)
              ? `${m.hours} h`
              : `${Math.floor(m.hours) || ""}½ h`.trim(),
          },
          geometry: { type: "Point", coordinates: [m.lon, m.lat] },
        }))
      : [],
  });
  const first: [number, number] | null = prof.lon.length
    ? [prof.lon[0], prof.lat[0]]
    : route.start && [route.start.lon, route.start.lat];
  const n = prof.lon.length - 1;
  const last: [number, number] | null =
    n > 0 ? [prof.lon[n], prof.lat[n]] : route.end && [route.end.lon, route.end.lat];
  if (first) markers.push(pinMarker(first, "start", `Start: ${route.start?.name ?? "Start"}`));
  const turn = track.properties.display?.turnaround;
  if (turn) markers.push(pinMarker(turn, "end", "Umkehrpunkt (B): hier auf gleichem Weg zurück"));
  else if (last && route.type !== "loop")
    markers.push(pinMarker(last, "end", `Ziel: ${route.end?.name ?? "Ziel"}`));
  markers.forEach((m) => m.addTo(map));
  // wait a frame so the profile dock is laid out before measuring the padding
  requestAnimationFrame(() => {
    if (token === selToken) fitSelection();
  });
}

/** Map padding that keeps a fitted area clear of the overlays (controls, legend, profile dock). */
function overlayPadding(): { top: number; right: number; bottom: number; left: number } {
  const map = mapRef!;
  const box = map.getContainer().getBoundingClientRect();
  const visible = (id: string): DOMRect | null => {
    const el = document.getElementById(id);
    if (!el || el.hidden || !el.offsetHeight) return null;
    return el.getBoundingClientRect();
  };
  const dock = visible("profile-dock");
  const legendBody = document.querySelector<HTMLElement>("#legend .legend-body");
  const legend = legendBody && !legendBody.hidden ? visible("legend") : null;
  const controls = document.querySelector(".map-wrap .map-controls")?.getBoundingClientRect();
  const pad = {
    top: Math.max(24, controls ? controls.bottom - box.top + 16 : 24),
    right: 64,
    bottom: dock ? box.bottom - dock.top + 24 : 40,
    left: legend ? legend.right - box.left + 24 : 32,
  };
  // never leave less than ~40 % of the map for the content
  pad.top = Math.min(pad.top, box.height * 0.2);
  pad.bottom = Math.min(pad.bottom, box.height * 0.45);
  pad.left = Math.min(pad.left, box.width * 0.35);
  pad.right = Math.min(pad.right, box.width * 0.12);
  return pad;
}

/** Fit the map to the selected track (keeps pitch/bearing, so it also works in 3D). */
export function fitSelection(reveal = false): void {
  const map = mapRef;
  if (!map || !selBounds) return;
  if (reveal) revealMap();
  map.fitBounds(selBounds, {
    padding: overlayPadding(),
    maxZoom: 15,
    pitch: map.getPitch(),
    bearing: map.getBearing(),
    duration: prefersReducedMotion() ? 0 : 700,
  });
}

/**
 * "Route in 3D ansehen": relief on, camera tilted and turned so it looks from the low end of the
 * route towards the high end (mountains rise behind the track instead of hiding it), with the
 * camera centre lifted to the terrain height (otherwise the view drifts beyond the route).
 */
export function viewSelectionIn3d(): void {
  const map = mapRef;
  if (!map || !selBounds || !selTrack) return;
  revealMap();
  if (!isTerrainOn(map)) setTerrainOn(map, true, false);
  const pr = selTrack.properties.profile;
  let bearing = -20;
  if (pr && pr.z.length > 1) {
    let lo = 0;
    let hi = 0;
    pr.z.forEach((z, i) => {
      if (z < pr.z[lo]) lo = i;
      if (z > pr.z[hi]) hi = i;
    });
    const n = pr.lon.length - 1;
    const axis = azimuth(pr.lon[0], pr.lat[0], pr.lon[n], pr.lat[n]);
    const lohi = azimuth(pr.lon[lo], pr.lat[lo], pr.lon[hi], pr.lat[hi]);
    const along = Math.abs(((lohi - axis + 540) % 360) - 180); // 0 = same way, 180 = opposite
    const lengthwise = along < 35 || along > 145;
    const longRoute = (pr.d[n] ?? 0) > 8000;
    if (pr.z[hi] - pr.z[lo] > 150 && !(lengthwise && longRoute)) {
      bearing = lohi; // look from the valley towards the mountain
    } else {
      // long ridge/valley routes: look across the route, roughly northwards (labels stay upright)
      const a = ((((axis + 90) % 360) + 540) % 360) - 180;
      const b = ((((axis - 90) % 360) + 540) % 360) - 180;
      bearing = Math.abs(a) <= Math.abs(b) ? a : b;
    }
  }
  const center = selBounds.getCenter();
  const meanZ = pr?.z.length ? pr.z.reduce((a, b) => a + b, 0) / pr.z.length : 0;
  const elevation = map.queryTerrainElevation(center) ?? meanZ * EXAGGERATION_3D;
  const flat = map.cameraForBounds(selBounds, { padding: overlayPadding(), bearing });
  const zoom = Math.min(14.5, (flat?.zoom ?? 13) - 0.3);
  map.easeTo({
    center,
    zoom,
    pitch: PITCH_3D,
    bearing,
    elevation,
    duration: prefersReducedMotion() ? 0 : 1200,
  });
}

/** Initial bearing (degrees, clockwise from north) from point A to point B. */
function azimuth(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x =
    Math.cos(lat1 * r) * Math.sin(lat2 * r) -
    Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

/** On small screens the map sits above the panel: scroll it into view when the panel asks for it. */
function revealMap(): void {
  const el = mapRef?.getContainer();
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight)
    el.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/** Highlight one POI marker of the selected route (null clears). */
export function highlightPoi(index: number | null): void {
  const map = mapRef;
  if (!map || index === hlPoi) return;
  if (hlPoi != null) map.setFeatureState({ source: "sel-pois", id: hlPoi }, { hl: false });
  hlPoi = index;
  if (index != null) map.setFeatureState({ source: "sel-pois", id: index }, { hl: true });
}

/** Centre on a POI and open its popup (keyboard equivalent of clicking the marker). */
export function showPoi(index: number): void {
  const map = mapRef;
  const poi = selTrack?.properties.pois[index];
  if (!map || !poi) return;
  revealMap();
  openPoiPopup(index);
  map.easeTo({
    center: [poi.lon, poi.lat],
    zoom: Math.max(map.getZoom(), 14),
    duration: prefersReducedMotion() ? 0 : 500,
  });
}

function openPoiPopup(index: number): void {
  const map = mapRef;
  const poi = selTrack?.properties.pois[index];
  if (!map || !poi) return;
  popup?.remove();
  popup = new maplibregl.Popup({ maxWidth: "280px", offset: 10, focusAfterOpen: false })
    .setLngLat([poi.lon, poi.lat])
    .setDOMContent(poiPopupContent(poi))
    .addTo(map);
  // photo of a peak, hut, viewpoint, waterfall (data/photos.json); peaks: look around
  const content = popup.getElement().querySelector<HTMLElement>(".poi-popup");
  if (content) appendPoiPhoto(content, poi, startLookAround);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
}

function wireInteraction(map: MlMap): void {
  const canvas = map.getCanvas();
  const pick = (pt: maplibregl.PointLike): MapGeoJSONFeature | undefined => {
    const layers = [L.pois, L.clusters, L.starts, L.hit].filter((l) => map.getLayer(l));
    return map
      .queryRenderedFeatures(pt, { layers })
      .find((f) => !(f.layer.id === L.hit && hidden.has(Number(f.properties.i))));
  };
  /** visible routes on an overview piece (catalogue order) */
  const pieceRoutes = (f: MapGeoJSONFeature): string[] =>
    ovIx ? routesOnPiece(ovIx, Number(f.properties.g), visibleIds) : [];
  const setHoverPiece = (i: number | null) => {
    if (i === hoverPiece) return;
    if (hoverPiece != null && !hoverRoutePieces.includes(hoverPiece))
      map.setFeatureState({ source: "routes", id: hoverPiece }, { hover: false });
    hoverPiece = i;
    if (i != null) map.setFeatureState({ source: "routes", id: i }, { hover: true });
  };
  map.on("mousemove", (e) => {
    if (ownMode.active) return; // the "Eigene Route" planner owns the map
    const f = pick(e.point);
    canvas.style.cursor = f ? "pointer" : "";
    let id: string | null = null;
    if (f?.layer.id === L.hit) {
      // a stretch used by one route highlights that route; a shared one only itself
      const ids = pieceRoutes(f);
      id = ids.length === 1 ? ids[0] : null;
      setHoverPiece(ids.length > 1 ? Number(f.properties.i) : null);
    } else {
      setHoverPiece(null);
      if (f && f.layer.id === L.starts) id = String(f.properties.id);
    }
    if (id !== getState().hoverId) setState({ hoverId: id });
  });
  map.on("mouseout", () => {
    canvas.style.cursor = "";
    setHoverPiece(null);
    if (getState().hoverId) setState({ hoverId: null });
  });
  // a click on empty map deselects the route – unless it only closed a POI popup
  let popupAtPress = false;
  map.on("mousedown", () => {
    popupAtPress = !!map.getContainer().querySelector(".maplibregl-popup");
  });
  map.on("click", (e) => {
    if (ownMode.active) return; // the "Eigene Route" planner owns the map
    // own info windows (lifts.ts, stops.ts, peakphoto.ts, ski.ts)
    if (
      liftHitAt(e.point) ||
      stopHitAt(e.point) ||
      hutHitAt(e.point) ||
      summitWayHitAt(e.point) ||
      wayEngineHitAt(e.point, e.lngLat) ||
      peakHitAt(e.point) ||
      skiHitAt(e.point)
    )
      return;
    if (lookEndedRecently()) return; // that click only ended "Hinspringen und umschauen"
    const f = pick(e.point);
    if (!f) {
      // a trail of the network: its facts (category, kind, surface, gradient, surroundings)
      const t = trailHitAt(map, e.point);
      if (t) {
        openTrailPopup(map, t, e.lngLat);
        return;
      }
      if (!popupAtPress && getState().selectedId) setState({ selectedId: null });
      return;
    }
    if (f.layer.id === L.pois) {
      openPoiPopup(Number(f.properties.i));
      return;
    }
    if (f.layer.id === L.clusters) {
      const source = src("route-starts");
      const center = (f.geometry as GeoJSON.Point).coordinates as [number, number];
      void source?.getClusterExpansionZoom(Number(f.properties.cluster_id)).then((z) => {
        map.easeTo({
          center,
          zoom: Math.min(z + 0.3, 14),
          duration: prefersReducedMotion() ? 0 : 500,
        });
      });
      return;
    }
    if (f.layer.id === L.hit) {
      const ids = pieceRoutes(f);
      if (ids.length > 1) {
        openPiecePopup(
          e.lngLat,
          pieceLabel(Number(f.properties.c), Number(f.properties.w) || undefined),
          ids,
        );
        return;
      }
      if (ids.length === 1 && ids[0] !== getState().selectedId) setState({ selectedId: ids[0] });
      return;
    }
    const id = String(f.properties.id);
    if (id !== getState().selectedId) setState({ selectedId: id });
  });
}

/** Shared stretch of path: list the routes on it; choosing one selects it. */
function openPiecePopup(at: maplibregl.LngLat, label: string, ids: string[]): void {
  const map = mapRef;
  if (!map) return;
  piecePopup?.remove();
  const box = document.createElement("div");
  box.className = "piece-popup";
  const head = document.createElement("p");
  head.className = "piece-popup-head";
  head.textContent = `${ids.length} Routen auf diesem Wegstück`;
  const kind = document.createElement("p");
  kind.className = "piece-popup-kind";
  kind.textContent = label;
  const list = document.createElement("ul");
  list.className = "piece-popup-list";
  for (const id of ids) {
    const r = routeById(id);
    if (!r) continue;
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    const name = document.createElement("span");
    name.className = "piece-popup-name";
    name.textContent = r.name;
    const meta = document.createElement("span");
    meta.className = "piece-popup-meta";
    meta.textContent = [
      r.distance_km != null ? `${r.distance_km.toFixed(1).replace(".", ",")} km` : null,
      r.sac,
    ]
      .filter(Boolean)
      .join(" · ");
    btn.append(name, meta);
    const home = homeLine(r);
    if (home) {
      const hm = document.createElement("span");
      hm.className = "piece-popup-meta";
      hm.textContent = home;
      btn.append(hm);
    }
    btn.addEventListener("click", () => {
      piecePopup?.remove();
      setState({ selectedId: id });
    });
    li.append(btn);
    list.append(li);
  }
  box.append(head, kind, list);
  piecePopup = new maplibregl.Popup({ maxWidth: "300px", offset: 8, focusAfterOpen: true })
    .setLngLat(at)
    .setDOMContent(box)
    .addTo(map);
  piecePopup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Liste schliessen");
}

/** legend sample: dash pattern in line widths (stroke-width 3), like the map layer */
const LINE_SVG = (dash: number[] | null, color: string) =>
  `<svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:${color}"${dash ? ` stroke-dasharray="${dash.map((v) => Math.max(0.1, v * 3)).join(" ")}"` : ""}/></svg>`;
/** legend sample of a line kind: hollow = wide line with a white core (like the map) */
const KIND_SVG = (k: LineKind, color: string) =>
  k === "hollow"
    ? `<svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:${color};stroke-width:5"/><line x1="2" y1="4" x2="30" y2="4" style="stroke:${CASING};stroke-width:2"/></svg>`
    : LINE_SVG(KIND_DASH[k], color);

function renderLegend(el: HTMLElement): void {
  // collapsed by default on every screen: the map is the main view
  const small = true;
  const sacs = Object.keys(SAC_COLOR) as Sac[];
  el.innerHTML = `
    <button type="button" class="legend-toggle" aria-expanded="${!small}" aria-controls="legend-body">
      <span>Legende</span>
      <svg class="icon legend-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
    <div class="legend-body" id="legend-body"${small ? " hidden" : ""}>
      <p class="legend-head" id="legend-sac">SAC-Wanderskala (Startpunkte)</p>
      <ul class="legend-list" aria-labelledby="legend-sac">
        ${sacs
          .map(
            (s) =>
              `<li><span class="legend-swatch" style="background:${SAC_COLOR[s]}"></span><abbr title="${SAC_LABEL[s]}">${s}</abbr></li>`,
          )
          .join("")}
        <li><span class="legend-swatch" style="background:${SAC_UNKNOWN_COLOR}"></span>ohne Angabe</li>
      </ul>
      <p class="legend-head" id="legend-style">Verlauf (ab Zoom ${ZOOM.linesFrom}, Wegnetz swissTLM3D)</p>
      <ul class="legend-list legend-styles" aria-labelledby="legend-style">
        ${([0, 1, 2] as PieceCat[])
          .map((c) => `<li>${LINE_SVG(null, CAT_COLOR[c])}${CAT_LABEL[c]}</li>`)
          .join("")}
        ${(["solid", "dashed", "hollow", "dotted"] as const)
          .map((k) => `<li>${KIND_SVG(k, ROUTE_KIND_GREY)}${KIND_LABEL[k]}</li>`)
          .join("")}
        <li>${LINE_SVG(KIND_DASH.unchecked, CAT_COLOR[-1])}${CAT_LABEL[-1]}</li>
        <li class="legend-note">Farbe = Wegkategorie, Linie = Wegart (swissTLM3D)</li>
      </ul>
      <p class="legend-head" id="legend-starts">Startpunkte</p>
      <ul class="legend-list legend-styles" aria-labelledby="legend-starts">
        <li><span class="legend-cluster" aria-hidden="true">12</span>Gruppe – klicken zum Hineinzoomen</li>
        <li><span class="legend-dot" aria-hidden="true"></span>Start einer Route (Farbe = SAC)</li>
        <li><span class="legend-area" aria-hidden="true"></span>Umkreis „Start ab“</li>
      </ul>
    </div>`;
  const btn = el.querySelector<HTMLButtonElement>(".legend-toggle")!;
  const body = el.querySelector<HTMLElement>(".legend-body")!;
  const setOpen = (open: boolean) => {
    btn.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  };
  btn.addEventListener("click", () => setOpen(btn.getAttribute("aria-expanded") !== "true"));
  // While a route is selected the legend would cover part of the track: collapse it, and restore
  // the previous state when the selection is cleared.
  let prevSel = getState().selectedId;
  let openBeforeSelect = !small;
  if (prevSel) setOpen(false); // deep link: a route is already selected at start
  subscribe((st) => {
    if (st.selectedId === prevSel) return;
    if (!prevSel && st.selectedId) {
      openBeforeSelect = btn.getAttribute("aria-expanded") === "true";
      setOpen(false);
    } else if (prevSel && !st.selectedId) {
      setOpen(openBeforeSelect);
    }
    prevSel = st.selectedId;
  });
}
