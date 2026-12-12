import * as maplibregl from "maplibre-gl";
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MlMap,
  MapGeoJSONFeature,
} from "maplibre-gl";
import { getState, setState, subscribe, type State } from "../state/store";
import { loadTrack } from "../data/load";
import { filterRoutes } from "../logic/filter";
import { prefersReducedMotion } from "./createMap";
import { interpolateAt } from "../ui/profile";
import { POI_COLOR, poiPopupContent } from "../ui/pois";
import { SAC_COLOR, SAC_LABEL, SAC_UNKNOWN_COLOR } from "../ui/labels";
import type { Route, Sac, TrackFeature } from "../types";

type Overview = GeoJSON.FeatureCollection<
  GeoJSON.LineString | GeoJSON.MultiLineString,
  { id: string }
>;
type FC = GeoJSON.FeatureCollection;

export const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende (ODbL)</a>';

const EMPTY: FC = { type: "FeatureCollection", features: [] };
const CASING = "#ffffff";
const HALO_DARK = "#1c1c19";
const BASE_W: [number, number, number] = [2, 3.5, 5.5];

/** Layers below which nothing of ours goes; all route layers are appended above the rasters. */
const L = {
  casing: "routes-casing",
  line: "routes-line",
  dashed: "routes-line-routed",
  hit: "routes-hit",
  starts: "route-starts",
  selCasing: "sel-casing",
  selLine: "sel-line",
  pois: "sel-pois",
  cursor: "profile-cursor",
} as const;

let mapRef: MlMap | null = null;
let selTrack: TrackFeature | null = null;
let selBounds: maplibregl.LngLatBounds | null = null;
let hlPoi: number | null = null;
let popup: maplibregl.Popup | null = null;
let markers: maplibregl.Marker[] = [];
let selToken = 0;

const sacColor = (s: Sac | null): string => (s ? SAC_COLOR[s] : SAC_UNKNOWN_COLOR);

/** ["match", ["get","id"], id1, color1, …, fallback] for all routes. */
function colorExpr(routes: Route[]): ExpressionSpecification {
  if (!routes.length) return ["literal", SAC_UNKNOWN_COLOR] as unknown as ExpressionSpecification;
  const parts: string[] = [];
  for (const r of routes) parts.push(r.id, sacColor(r.sac));
  return [
    "match",
    ["get", "id"],
    ...parts,
    SAC_UNKNOWN_COLOR,
  ] as unknown as ExpressionSpecification;
}

const inIds = (ids: string[]): FilterSpecification => ["in", ["get", "id"], ["literal", ids]];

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

export function attachRouteLayers(map: MlMap, overview: Overview, legendEl: HTMLElement): void {
  mapRef = map;
  const routes = getState().routes;
  const color = colorExpr(routes);

  map.addSource("routes", {
    type: "geojson",
    data: overview,
    promoteId: "id",
    attribution: OSM_ATTRIBUTION,
  });
  map.addSource("route-starts", {
    type: "geojson",
    promoteId: "id",
    data: {
      type: "FeatureCollection",
      features: routes
        .filter((r) => r.start && r.track)
        .map((r) => ({
          type: "Feature",
          properties: { id: r.id },
          geometry: { type: "Point", coordinates: [r.start!.lon, r.start!.lat] },
        })),
    },
  });
  map.addSource("sel-track", { type: "geojson", data: EMPTY, attribution: OSM_ATTRIBUTION });
  map.addSource("sel-pois", { type: "geojson", data: EMPTY, promoteId: "i" });
  map.addSource("profile-cursor", { type: "geojson", data: EMPTY });

  const lineLayout = { "line-cap": "round", "line-join": "round" } as const;
  map.addLayer({
    id: L.casing,
    type: "line",
    source: "routes",
    layout: lineLayout,
    paint: {
      "line-color": hoverCase(HALO_DARK, CASING),
      "line-opacity": hoverCase(0.9, 0.8),
      "line-width": zoomWidthHover(BASE_W, 5, 3),
    },
  });
  for (const [id, dashed] of [
    [L.line, false],
    [L.dashed, true],
  ] as const) {
    map.addLayer({
      id,
      type: "line",
      source: "routes",
      layout: lineLayout,
      paint: {
        "line-color": color,
        "line-width": zoomWidthHover(BASE_W, 2, 0),
        ...(dashed ? { "line-dasharray": [1.6, 1.2] } : {}),
      },
    });
  }
  // wide invisible line for comfortable hover/click
  map.addLayer({
    id: L.hit,
    type: "line",
    source: "routes",
    paint: { "line-color": "#000", "line-opacity": 0, "line-width": 16 },
  });
  // start points: discoverable at country zoom where tracks are only a few pixels long
  map.addLayer({
    id: L.starts,
    type: "circle",
    source: "route-starts",
    maxzoom: 11,
    paint: {
      "circle-color": color,
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6,
        hoverCase(7, 5),
        10,
        hoverCase(9, 6),
      ],
      "circle-stroke-color": hoverCase(HALO_DARK, CASING),
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "map",
    },
  });
  // selected route, full resolution
  map.addLayer({
    id: L.selCasing,
    type: "line",
    source: "sel-track",
    layout: lineLayout,
    paint: { "line-color": CASING, "line-width": zoomWidth(7, 9, 11), "line-opacity": 0.95 },
  });
  map.addLayer({
    id: L.selLine,
    type: "line",
    source: "sel-track",
    layout: lineLayout,
    paint: { "line-color": SAC_UNKNOWN_COLOR, "line-width": zoomWidth(4, 5, 7) },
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

  // state → map (paint/filter/feature-state only, never rebuild)
  let visKey = "";
  const applyFilter = (s: State) => {
    const visible = filterRoutes(s.routes, s.filters, s.user);
    const key = visible.map((r) => r.id).join("|");
    if (key === visKey) return;
    visKey = key;
    const routed = visible.filter((r) => r.track_method === "routed").map((r) => r.id);
    const other = visible.filter((r) => r.track_method !== "routed").map((r) => r.id);
    const all = visible.map((r) => r.id);
    map.setFilter(L.casing, inIds(all));
    map.setFilter(L.line, inIds(other));
    map.setFilter(L.dashed, inIds(routed));
    map.setFilter(L.hit, inIds(all));
    map.setFilter(L.starts, inIds(all));
  };
  const applyHover = (id: string | null, prev: string | null) => {
    for (const [src, on] of [
      [prev, false],
      [id, true],
    ] as const) {
      if (!src) continue;
      map.setFeatureState({ source: "routes", id: src }, { hover: on });
      map.setFeatureState({ source: "route-starts", id: src }, { hover: on });
    }
  };
  const applySelectionDim = (id: string | null) => {
    const op: ExpressionSpecification | number = id
      ? ["case", ["==", ["get", "id"], id], 1, 0.5]
      : 1;
    map.setPaintProperty(L.line, "line-opacity", op);
    map.setPaintProperty(L.dashed, "line-opacity", op);
    map.setPaintProperty(L.starts, "circle-opacity", op);
  };

  const s0 = getState();
  applyFilter(s0);
  applyHover(s0.hoverId, null);
  applySelectionDim(s0.selectedId);
  void select(s0.selectedId);

  let cursorRaf = 0;
  subscribe((s, prev) => {
    if (s.routes !== prev.routes || s.filters !== prev.filters || s.user !== prev.user)
      applyFilter(s);
    if (s.hoverId !== prev.hoverId) applyHover(s.hoverId, prev.hoverId);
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

function src(id: string): GeoJSONSource | undefined {
  return mapRef?.getSource<GeoJSONSource>(id);
}

function updateCursor(km: number | null): void {
  const p = km != null && selTrack ? interpolateAt(selTrack.properties.profile, km * 1000) : null;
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
  selBounds = null;
  hlPoi = null;
  popup?.remove();
  popup = null;
  markers.forEach((m) => m.remove());
  markers = [];
  src("sel-track")?.setData(EMPTY);
  src("sel-pois")?.setData(EMPTY);
  src("profile-cursor")?.setData(EMPTY);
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
  const route = getState().routes.find((r) => r.id === id);
  if (!route || !route.track) return;
  let track: TrackFeature;
  try {
    track = await loadTrack(route.id);
  } catch {
    return; // detail view reports the error
  }
  if (token !== selToken) return;
  selTrack = track;
  selBounds = trackBounds(track);
  map.setPaintProperty(L.selLine, "line-color", sacColor(route.sac));
  map.setPaintProperty(
    L.selLine,
    "line-dasharray",
    route.track_method === "routed" ? [1.6, 1.2] : undefined,
  );
  src("sel-track")?.setData({ type: "FeatureCollection", features: [track as GeoJSON.Feature] });
  src("sel-pois")?.setData({
    type: "FeatureCollection",
    features: track.properties.pois.map((p, i) => ({
      type: "Feature",
      properties: { i, kind: p.kind },
      geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    })),
  });
  const prof = track.properties.profile;
  const first: [number, number] | null = prof.lon.length
    ? [prof.lon[0], prof.lat[0]]
    : route.start && [route.start.lon, route.start.lat];
  const n = prof.lon.length - 1;
  const last: [number, number] | null =
    n > 0 ? [prof.lon[n], prof.lat[n]] : route.end && [route.end.lon, route.end.lat];
  if (first) markers.push(pinMarker(first, "start", `Start: ${route.start?.name ?? "Start"}`));
  if (last && route.type !== "loop")
    markers.push(pinMarker(last, "end", `Ziel: ${route.end?.name ?? "Ziel"}`));
  markers.forEach((m) => m.addTo(map));
  // wait a frame so the profile dock is laid out before measuring the padding
  requestAnimationFrame(() => {
    if (token === selToken) fitSelection();
  });
}

/** Fit the map to the selected track, leaving room for the overlays (controls, legend, profile dock). */
export function fitSelection(reveal = false): void {
  const map = mapRef;
  if (!map || !selBounds) return;
  if (reveal) revealMap();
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
  // never leave less than ~40 % of the map for the track
  pad.top = Math.min(pad.top, box.height * 0.2);
  pad.bottom = Math.min(pad.bottom, box.height * 0.45);
  pad.left = Math.min(pad.left, box.width * 0.35);
  pad.right = Math.min(pad.right, box.width * 0.12);
  map.fitBounds(selBounds, {
    padding: pad,
    maxZoom: 15,
    duration: prefersReducedMotion() ? 0 : 700,
  });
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
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Info schliessen");
}

function wireInteraction(map: MlMap): void {
  const canvas = map.getCanvas();
  const pick = (pt: maplibregl.PointLike): MapGeoJSONFeature | undefined => {
    const layers = [L.pois, L.starts, L.hit].filter((l) => map.getLayer(l));
    return map.queryRenderedFeatures(pt, { layers })[0];
  };
  map.on("mousemove", (e) => {
    const f = pick(e.point);
    canvas.style.cursor = f ? "pointer" : "";
    const id = f && f.layer.id !== L.pois ? String(f.properties.id) : null;
    if (id !== getState().hoverId) setState({ hoverId: id });
  });
  map.on("mouseout", () => {
    canvas.style.cursor = "";
    if (getState().hoverId) setState({ hoverId: null });
  });
  map.on("click", (e) => {
    const f = pick(e.point);
    if (!f) return;
    if (f.layer.id === L.pois) {
      openPoiPopup(Number(f.properties.i));
      return;
    }
    const id = String(f.properties.id);
    if (id !== getState().selectedId) setState({ selectedId: id });
  });
}

const LINE_SVG = (dash: boolean) =>
  `<svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4"${dash ? ' stroke-dasharray="6 4"' : ""}/></svg>`;

function renderLegend(el: HTMLElement): void {
  const small = matchMedia("(max-width: 800px)").matches;
  const sacs = Object.keys(SAC_COLOR) as Sac[];
  el.innerHTML = `
    <button type="button" class="legend-toggle" aria-expanded="${!small}" aria-controls="legend-body">
      <span>Legende</span>
      <svg class="icon legend-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
    <div class="legend-body" id="legend-body"${small ? " hidden" : ""}>
      <p class="legend-head" id="legend-sac">SAC-Wanderskala</p>
      <ul class="legend-list" aria-labelledby="legend-sac">
        ${sacs
          .map(
            (s) =>
              `<li><span class="legend-swatch" style="background:${SAC_COLOR[s]}"></span><abbr title="${SAC_LABEL[s]}">${s}</abbr></li>`,
          )
          .join("")}
        <li><span class="legend-swatch" style="background:${SAC_UNKNOWN_COLOR}"></span>ohne Angabe</li>
      </ul>
      <p class="legend-head" id="legend-style">Verlauf</p>
      <ul class="legend-list legend-styles" aria-labelledby="legend-style">
        <li>${LINE_SVG(false)}OSM-Wanderroute</li>
        <li>${LINE_SVG(true)}geroutet</li>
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
