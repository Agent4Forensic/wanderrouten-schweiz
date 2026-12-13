/**
 * Mountain transport on the map (data/lifts.json, OSM): aerial lifts, funiculars, rack railways.
 *
 * - Rails (funicular, rack railway) lie on the ground: a line layer draped on the relief.
 * - Aerial lifts hang on a cable: in 3D a WebGL layer draws the cable as straight spans between
 *   the real supports (stations and mapped pylons) at the height of the relief there, plus a
 *   pylon height only where OSM has one (logic/lifts.ts `cableHeights`, DECISIONS Nr. 75). The
 *   draped line stays as a faint shadow on the ground. In 2D the line is drawn flat.
 * - Click on a line, a cable or a station: info window (ui/lifts.ts).
 * - Lifts with a station ≤ 300 m from start or end of the selected route are highlighted.
 * Shown from zoom 10 with the overlay "Bahn und Bergbahnen".
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap, MapMouseEvent } from "maplibre-gl";
import "../styles/lifts.css";
import { loadLifts } from "../data/load";
import {
  cableHeights,
  clampToRelief,
  indexLifts,
  isAerial,
  isSkiLift,
  SKI_KINDS,
  liftsForRoute,
  routeLiftIds,
  type LiftIndex,
  type LiftLine,
  type LiftsData,
} from "../logic/lifts";
import { getState, routeById, subscribe } from "../state/store";
import { ownMode } from "../ownroute/mode";
import { prefersReducedMotion } from "./createMap";
import { liftLegendHtml } from "../ui/lifts";
import { closeLiftBubble, openLiftBubble } from "./liftbubble";
import { stopHitAt } from "./stops";
import { hiddenByRelief } from "./occlusion";

export const LIFT_ZOOM = { lines: 10, stations: 11.5, pylons: 14, labels: 12, cable3d: 10.5 };
export const LIFT_COLOR = "#2f3b48";
const HL_COLOR = "#0e7490";
// same text as the route layers: the attribution control then shows it once
const OSM_ATTR =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende (ODbL)</a>';

/** our layer ids (bottom → top); all toggled with the overlay "Bahn und Bergbahnen" */
export const LIFT_LAYERS = [
  "lifts-hl",
  "lifts-ski-casing",
  "lifts-ski-line",
  "lifts-casing",
  "lifts-line",
  "lifts-tunnel",
  "lifts-cable-3d",
  "lifts-pylons",
  "lifts-stations",
  "lifts-labels",
  "lifts-hit",
] as const;

let mapRef: MlMap | null = null;
let data: LiftsData | null = null;
let index: LiftIndex | null = null;
let cable: CableLayer | null = null;
let hlIds: string[] = [];
let visible = true;
/** ski lifts (drag lifts, T-bars, …) only with the ski layer "Pisten und Skigebiete" (Nr. 106) */
let skiOn = false;
const SKI_LIST = ["literal", [...SKI_KINDS]];
const IS_SKI = ["in", ["get", "k"], SKI_LIST];
const NOT_SKI = ["!", IS_SKI];
const readyWaiters: (() => void)[] = [];

export function liftIndex(): Promise<LiftIndex | null> {
  return loadLifts().then((d) => (d ? (index ??= indexLifts(d)) : null));
}

/** Add the lift layers (data loaded once, when first needed: zoom ≥ 9 or a route selected). */
export function attachLifts(map: MlMap, legendEl?: HTMLElement | null): void {
  mapRef = map;
  // hide the flat aerialway lines of the base tiles: ours replace them
  if (map.getLayer("ov-aerialway")) map.setLayoutProperty("ov-aerialway", "visibility", "none");
  visible = map.getLayer("ov-rail")
    ? map.getLayoutProperty("ov-rail", "visibility") !== "none"
    : true;
  const legendBody = legendEl?.querySelector(".legend-body");
  if (legendBody && !legendBody.querySelector(".legend-lifts"))
    legendBody.insertAdjacentHTML("beforeend", liftLegendHtml(LIFT_ZOOM.lines));

  let asked = false;
  const need = () => {
    if (asked) return;
    if (map.getZoom() < LIFT_ZOOM.lines - 1 && !getState().selectedId) return;
    asked = true;
    void loadLifts().then((d) => {
      if (!d || mapRef !== map) return;
      data = d;
      index ??= indexLifts(d);
      addLayers(map, d);
      applyRouteHighlight();
      readyWaiters.splice(0).forEach((f) => f());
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

function addLayers(map: MlMap, d: LiftsData): void {
  const before = map.getLayer("routes-casing") ? "routes-casing" : undefined;
  map.addSource("lifts", { type: "geojson", data: d.geo, attribution: OSM_ATTR });
  map.addSource("lift-points", { type: "geojson", data: pointsFC(d) });
  const aerial = ["match", ["get", "k"], ["funicular", "rack"], false, true];
  const notTunnel = ["!", ["has", "tun"]];
  const zw = (a: number, b: number) => ["interpolate", ["linear"], ["zoom"], 10, a, 15, b];
  const L = (l: unknown) => l as maplibregl.LayerSpecification;
  const layers = [
    // ski lifts lie on the ground (the rider is on the snow): thin dotted line, on the relief in 3D
    L({
      id: "lifts-ski-casing",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines + 2,
      filter: IS_SKI,
      layout: { "line-cap": "round", visibility: "none" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.8, "line-width": zw(2, 3.5) },
    }),
    L({
      id: "lifts-ski-line",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines + 2,
      filter: IS_SKI,
      layout: { "line-cap": "round", visibility: "none" },
      paint: {
        "line-color": LIFT_COLOR,
        "line-width": zw(0.8, 1.6),
        "line-dasharray": [1, 1.6],
      },
    }),
    L({
      id: "lifts-hl",
      type: "line",
      source: "lifts",
      minzoom: 8,
      filter: ["in", ["get", "id"], ["literal", []]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": HL_COLOR, "line-opacity": 0.45, "line-width": zw(7, 12) },
    }),
    L({
      id: "lifts-casing",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines,
      filter: ["all", notTunnel, NOT_SKI],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.85, "line-width": zw(3, 5.5) },
    }),
    L({
      id: "lifts-line",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines,
      filter: ["all", notTunnel, NOT_SKI],
      layout: { "line-join": "round" },
      paint: {
        "line-color": LIFT_COLOR,
        "line-width": zw(1.4, 2.6),
        // rails: sleepers pattern; cables: solid
        "line-dasharray": ["case", aerial, ["literal", [1, 0]], ["literal", [2.5, 0.6]]],
      },
    }),
    L({
      id: "lifts-tunnel",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines,
      filter: ["all", ["has", "tun"], NOT_SKI],
      paint: {
        "line-color": LIFT_COLOR,
        "line-opacity": 0.45,
        "line-width": zw(1, 2),
        "line-dasharray": [1, 1.5],
      },
    }),
    L({
      id: "lifts-pylons",
      type: "circle",
      source: "lift-points",
      minzoom: LIFT_ZOOM.pylons,
      filter: ["==", ["get", "t"], "py"],
      paint: {
        "circle-radius": 2.2,
        "circle-color": LIFT_COLOR,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 1,
        "circle-pitch-alignment": "map",
      },
    }),
    L({
      id: "lifts-stations",
      type: "circle",
      source: "lift-points",
      minzoom: LIFT_ZOOM.stations,
      filter: stationFilter(),
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11.5, 3, 15, 5.5],
        "circle-color": "#ffffff",
        "circle-stroke-color": LIFT_COLOR,
        "circle-stroke-width": 2,
        "circle-pitch-alignment": "viewport",
      },
    }),
    L({
      // names only for the lifts at the selected route: the base map already names stations
      id: "lifts-labels",
      type: "symbol",
      source: "lift-points",
      minzoom: LIFT_ZOOM.labels,
      filter: ["all", ["==", ["get", "t"], "st"], ["in", ["get", "id"], ["literal", []]]],
      layout: {
        "text-field": ["get", "n"],
        "text-font": ["Frutiger Neue Condensed Medium"],
        "text-size": 12,
        "text-offset": [0, 0.9],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: {
        "text-color": "#1f2a24",
        "text-halo-color": "rgba(255,255,255,0.92)",
        "text-halo-width": 1.4,
      },
    }),
    L({
      id: "lifts-hit",
      type: "line",
      source: "lifts",
      minzoom: LIFT_ZOOM.lines,
      filter: hitFilter(),
      paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 },
    }),
  ];
  for (const l of layers) map.addLayer(l, before);
  cable = new CableLayer(d.geo.features.filter((f) => isAerial(f.properties.k)));
  map.addLayer(cable, "lifts-pylons");
  setLiftsVisible(map, visible);
  applyTerrainLook(map);
  document.addEventListener("wr:terrain", () => applyTerrainLook(map));
  wire(map);
}

/** Station and pylon points from the records and the line supports. */
function pointsFC(d: LiftsData): GeoJSON.FeatureCollection {
  const fs: GeoJSON.Feature[] = [];
  for (const r of d.lifts)
    r.st.forEach((s, si) =>
      fs.push({
        type: "Feature",
        properties: {
          t: "st",
          id: r.id,
          si,
          ...(s.n ? { n: s.n } : {}),
          ...(isSkiLift(r.k) ? { ski: 1 } : {}),
        },
        geometry: { type: "Point", coordinates: s.c },
      }),
    );
  for (const f of d.geo.features)
    for (const i of f.properties.py ?? [])
      fs.push({
        type: "Feature",
        properties: { t: "py", id: f.properties.id },
        geometry: { type: "Point", coordinates: f.geometry.coordinates[i] },
      });
  return { type: "FeatureCollection", features: fs };
}

/** In 3D the cable hangs in the air: the draped line of aerial lifts becomes a faint shadow. */
function applyTerrainLook(map: MlMap): void {
  if (!map.getLayer("lifts-line")) return;
  const on = !!map.getTerrain();
  const aerial = ["match", ["get", "k"], ["funicular", "rack"], false, true];
  map.setPaintProperty(
    "lifts-line",
    "line-opacity",
    (on ? ["case", aerial, 0.3, 1] : 1) as maplibregl.DataDrivenPropertyValueSpecification<number>,
  );
  map.setPaintProperty(
    "lifts-casing",
    "line-opacity",
    (on
      ? ["case", aerial, 0, 0.85]
      : 0.85) as maplibregl.DataDrivenPropertyValueSpecification<number>,
  );
  map.triggerRepaint();
}

/** Called with the overlay toggle "Bahn und Bergbahnen". */
export function setLiftsVisible(map: MlMap, on: boolean): void {
  visible = on;
  for (const id of LIFT_LAYERS) {
    const show = on && (skiOn || !id.startsWith("lifts-ski-"));
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", show ? "visible" : "none");
  }
  if (!on) closeLiftBubble();
}

function stationFilter(): maplibregl.FilterSpecification {
  return (
    skiOn ? ["==", ["get", "t"], "st"] : ["all", ["==", ["get", "t"], "st"], ["!", ["has", "ski"]]]
  ) as maplibregl.FilterSpecification;
}

function hitFilter(): maplibregl.FilterSpecification {
  return (skiOn ? ["all"] : NOT_SKI) as maplibregl.FilterSpecification;
}

/**
 * Ski lifts with the ski layer (map/ski.ts, "Pisten und Skigebiete"): drag lifts, T-bars, platters,
 * rope tows, conveyor belts – from OSM, checked against swissTLM3D (DECISIONS Nr. 106).
 */
export function setSkiLiftsVisible(on: boolean): void {
  skiOn = on;
  const leg = document.querySelector<HTMLElement>(".legend-ski-lifts");
  if (leg) leg.hidden = !on;
  const map = mapRef;
  if (!map || !map.getLayer("lifts-stations")) return;
  map.setFilter("lifts-stations", stationFilter());
  map.setFilter("lifts-hit", hitFilter());
  setLiftsVisible(map, visible);
}

function applyRouteHighlight(): void {
  const map = mapRef;
  if (!map || !index) return;
  const r = routeById(getState().selectedId);
  hlIds = r ? routeLiftIds(liftsForRoute(index, r)) : [];
  const f: maplibregl.ExpressionSpecification = ["in", ["get", "id"], ["literal", hlIds]];
  if (map.getLayer("lifts-hl")) map.setFilter("lifts-hl", f);
  if (map.getLayer("lifts-labels"))
    map.setFilter("lifts-labels", ["all", ["==", ["get", "t"], "st"], f]);
}

// ------------------------------------------------------------------------------------------
// interaction
// ------------------------------------------------------------------------------------------

interface Hit {
  id: string;
  si: number | null;
  at: maplibregl.LngLat;
}

function hitAt(map: MlMap, pt: maplibregl.Point): Hit | null {
  if (!data || !map.getLayer("lifts-hit")) return null;
  if (map.getLayoutProperty("lifts-hit", "visibility") === "none") return null;
  const box: [maplibregl.PointLike, maplibregl.PointLike] = [
    [pt.x - 6, pt.y - 6],
    [pt.x + 6, pt.y + 6],
  ];
  const st = map.queryRenderedFeatures(box, { layers: ["lifts-stations"] })[0];
  if (st) {
    const c = (st.geometry as GeoJSON.Point).coordinates as [number, number];
    return {
      id: String(st.properties.id),
      si: Number(st.properties.si),
      at: new maplibregl.LngLat(c[0], c[1]),
    };
  }
  const c3 = cable?.pick(map, pt);
  if (c3) return { id: c3.id, si: null, at: c3.at };
  const ln = map.queryRenderedFeatures(pt, { layers: ["lifts-hit"] })[0];
  if (ln) return { id: String(ln.properties.id), si: null, at: map.unproject(pt) };
  return null;
}

/** The lift (and station, if one was hit) under a point – for the planner ("Eigene Route"). */
export function liftAtPoint(pt: maplibregl.Point): { id: string; si: number | null } | null {
  if (!mapRef) return null;
  const h = hitAt(mapRef, pt);
  return h ? { id: h.id, si: h.si } : null;
}

/** True if a click at this point belongs to a lift (layers.ts then keeps the route selected). */
export function liftHitAt(pt: maplibregl.Point): boolean {
  return !!mapRef && !ownMode.active && !!hitAt(mapRef, pt);
}

/** True if a click hits a lift station (it wins over a timetable stop, map/stops.ts). */
export function liftStationHitAt(pt: maplibregl.Point): boolean {
  return !!mapRef && !ownMode.active && hitAt(mapRef, pt)?.si != null;
}

function wire(map: MlMap): void {
  const canvas = map.getCanvas();
  map.on("mousemove", (e: MapMouseEvent) => {
    if (ownMode.active) return;
    if (hitAt(map, e.point)) canvas.style.cursor = "pointer";
  });
  map.on("click", (e: MapMouseEvent) => {
    if (ownMode.active) return;
    const h = hitAt(map, e.point);
    // a timetable stop on a lift line opens its own info window (map/stops.ts)
    if (h && (h.si != null || !stopHitAt(e.point))) openPopup(h.id, h.si, h.at);
  });
}

function openPopup(id: string, si: number | null, _at: maplibregl.LngLat): void {
  const map = mapRef;
  const rec = index?.byId.get(id);
  if (!map || !rec || !data) return;
  openLiftBubble(map, rec, si);
}

/** "Auf Karte zeigen" from the route detail: fly to the station and open the info window. */
export function showLift(id: string, si: number): void {
  const map = mapRef;
  if (!map) return;
  const go = () => {
    const rec = index?.byId.get(id);
    const s = rec?.st[si];
    if (!rec || !s) return;
    if (map.getLayoutProperty("lifts-line", "visibility") === "none") {
      document.dispatchEvent(
        new CustomEvent("wr:hint", {
          detail:
            "Bergbahnen sind ausgeblendet – unter „Ebenen“ „Bahn und Bergbahnen“ einschalten.",
        }),
      );
    }
    map.easeTo({
      center: s.c,
      zoom: Math.max(map.getZoom(), 14),
      duration: prefersReducedMotion() ? 0 : 600,
    });
    openPopup(id, si, new maplibregl.LngLat(s.c[0], s.c[1]));
  };
  if (data) go();
  else readyWaiters.push(go);
}

// ------------------------------------------------------------------------------------------
// 3D cable layer (WebGL)
// ------------------------------------------------------------------------------------------

/** Mercator origin for the vertex buffer (middle of Switzerland): keeps float32 precise to mm. */
const ORIGIN = maplibregl.MercatorCoordinate.fromLngLat([8.2, 46.8]);

const VS = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_ex;
uniform float u_width;
in vec4 a_a; // x, y (relative mercator), ground (mercator units, raw), pylon height (mercator units)
in vec4 a_b;
in vec2 a_side; // side (-1/1), end (0 = a, 1 = b)
void main() {
  vec4 ca = u_matrix * vec4(a_a.xy, a_a.z * u_ex + a_a.w, 1.0);
  vec4 cb = u_matrix * vec4(a_b.xy, a_b.z * u_ex + a_b.w, 1.0);
  vec4 c = a_side.y < 0.5 ? ca : cb;
  vec2 sa = ca.xy / max(ca.w, 1e-6) * u_viewport;
  vec2 sb = cb.xy / max(cb.w, 1e-6) * u_viewport;
  vec2 dir = sb - sa;
  float len = length(dir);
  vec2 n = len > 1e-6 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  c.xy += n * a_side.x * u_width / u_viewport * c.w;
  // tiny depth bias: a cable touching the ground at a support stays visible there
  c.z -= 0.001 * c.w;
  gl_Position = c;
}`;
const FS = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 frag;
void main() { frag = u_color; }`;

interface BuiltLine {
  id: string;
  /** relative mercator x, y; raw ground and pylon height in mercator units */
  v: Float64Array;
}

class CableLayer implements maplibregl.CustomLayerInterface {
  id = "lifts-cable-3d";
  type = "custom" as const;
  renderingMode = "3d" as const;
  private lines: LiftLine[];
  private gl: WebGL2RenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buf: WebGLBuffer | null = null;
  private count = 0;
  private built: BuiltLine[] = [];
  private sig = "";
  private matrix: Float64Array | null = null;
  private map: MlMap | null = null;
  private readonly onIdle = () => this.rebuild();

  constructor(lines: LiftLine[]) {
    this.lines = lines;
  }

  onAdd(map: MlMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    this.prog = p;
    this.buf = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const stride = 10 * 4;
    const loc = (n: string) => gl.getAttribLocation(p, n);
    gl.enableVertexAttribArray(loc("a_a"));
    gl.vertexAttribPointer(loc("a_a"), 4, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(loc("a_b"));
    gl.vertexAttribPointer(loc("a_b"), 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(loc("a_side"));
    gl.vertexAttribPointer(loc("a_side"), 2, gl.FLOAT, false, stride, 32);
    gl.bindVertexArray(null);
    map.on("idle", this.onIdle);
    document.addEventListener("wr:terrain", this.onIdle);
  }

  onRemove(map: MlMap, gl: WebGL2RenderingContext): void {
    map.off("idle", this.onIdle);
    document.removeEventListener("wr:terrain", this.onIdle);
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.prog) gl.deleteProgram(this.prog);
  }

  private exaggeration(): number {
    const t = (this.map as unknown as { terrain?: { exaggeration?: number } } | null)?.terrain;
    return t?.exaggeration ?? this.map?.getTerrain()?.exaggeration ?? 1;
  }

  /** Heights from the drawn relief for the lifts in view (after the map has settled). */
  rebuild(): void {
    const map = this.map;
    const gl = this.gl;
    if (!map || !gl) return;
    const on = !!map.getTerrain() && map.getZoom() >= LIFT_ZOOM.cable3d;
    const b = map.getBounds();
    const ex = this.exaggeration();
    const sig = on
      ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth(), map.getZoom()]
          .map((x) => x.toFixed(4))
          .join(",") + `:${ex.toFixed(3)}`
      : "off";
    // the relief keeps refining while tiles load: rebuild on every idle, skip only no-ops
    if (sig === "off" && this.sig === "off") return;
    this.sig = sig;
    this.built = [];
    if (on) {
      const pad = 0.25;
      const w = b.getWest() - (b.getEast() - b.getWest()) * pad;
      const e = b.getEast() + (b.getEast() - b.getWest()) * pad;
      const s = b.getSouth() - (b.getNorth() - b.getSouth()) * pad;
      const n = b.getNorth() + (b.getNorth() - b.getSouth()) * pad;
      for (const f of this.lines) {
        const cs = f.geometry.coordinates as [number, number][];
        if (!cs.some(([x, y]) => x >= w && x <= e && y >= s && y <= n)) continue;
        const ground = (i: number) => {
          const g = map.queryTerrainElevation(cs[i]);
          // 0 = no relief data there yet: leave the line out instead of dropping it to sea level
          return g == null || g === 0 ? null : g / ex;
        };
        const gz = cableHeights(cs, { ...f.properties, h: undefined }, ground);
        const hz = cableHeights(cs, f.properties, () => 0);
        if (!gz || !hz) continue;
        // a cable never runs through the rock (DECISIONS Nr. 106): between the vertices the drawn
        // relief is sampled; where the straight cable would dip below it, it is drawn just above
        // the relief – the lowest place the real cable can be, nothing higher is invented
        const pts = clampToRelief(cs, gz, hz, (c) => map.queryTerrainElevation(c), ex);
        const v = new Float64Array(pts.length * 4);
        pts.forEach(([lon, lat, g, h], i) => {
          const m = maplibregl.MercatorCoordinate.fromLngLat([lon, lat]);
          const k = m.meterInMercatorCoordinateUnits();
          v[i * 4] = m.x - ORIGIN.x;
          v[i * 4 + 1] = m.y - ORIGIN.y;
          v[i * 4 + 2] = g * k;
          v[i * 4 + 3] = h * k;
        });
        this.built.push({ id: f.properties.id, v });
      }
    }
    const segs = this.built.reduce((a, l) => a + l.v.length / 4 - 1, 0);
    const arr = new Float32Array(segs * 6 * 10);
    let o = 0;
    const corners: [number, number][] = [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [-1, 1],
      [1, 0],
      [1, 1],
    ];
    for (const l of this.built)
      for (let i = 0; i + 1 < l.v.length / 4; i++)
        for (const [side, end] of corners) {
          for (let k = 0; k < 8; k++) arr[o++] = l.v[i * 4 + k];
          arr[o++] = side;
          arr[o++] = end;
        }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    this.count = segs * 6;
    map.triggerRepaint();
  }

  render(gl: WebGL2RenderingContext, args: maplibregl.CustomRenderMethodInput): void {
    const map = this.map;
    if (!map || !this.prog || !this.count || !map.getTerrain()) return;
    if (map.getZoom() < LIFT_ZOOM.cable3d) return;
    // matrix · translate(origin), in float64 before handing float32 to the GPU
    const m = args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>;
    const t = new Float64Array(m);
    for (let r = 0; r < 4; r++) t[12 + r] = m[r] * ORIGIN.x + m[4 + r] * ORIGIN.y + m[12 + r];
    this.matrix = t;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    const u = (n: string) => gl.getUniformLocation(this.prog!, n);
    gl.uniformMatrix4fv(u("u_matrix"), false, new Float32Array(t));
    gl.uniform2f(u("u_viewport"), gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(u("u_ex"), this.exaggeration());
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const dpr = window.devicePixelRatio || 1;
    const hl = new Set(hlIds);
    // the relief is solid: parts behind a mountain are not drawn at all (Jan, 13.12.)
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    // white halo, then the cable itself (highlighted lifts on top, in the highlight colour)
    gl.uniform1f(u("u_width"), 4.6 * dpr);
    gl.uniform4f(u("u_color"), 0.92, 0.92, 0.92, 0.92);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.uniform1f(u("u_width"), 2.2 * dpr);
    gl.uniform4f(u("u_color"), 0.184, 0.231, 0.282, 1);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    if (hl.size) {
      let first = 0;
      gl.uniform1f(u("u_width"), 3 * dpr);
      gl.uniform4f(u("u_color"), 0.055, 0.455, 0.565, 1);
      for (const l of this.built) {
        const n = (l.v.length / 4 - 1) * 6;
        if (hl.has(l.id)) gl.drawArrays(gl.TRIANGLES, first, n);
        first += n;
      }
    }
    gl.bindVertexArray(null);
  }

  /** Cable under the mouse (screen distance ≤ 7 px), using the last drawn matrix. */
  pick(map: MlMap, pt: maplibregl.Point): { id: string; at: maplibregl.LngLat } | null {
    const t = this.matrix;
    if (!t || !this.count || !map.getTerrain() || map.getZoom() < LIFT_ZOOM.cable3d) return null;
    const cv = map.getCanvas();
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    const ex = this.exaggeration();
    const proj = (x: number, y: number, z: number): [number, number] | null => {
      const w = t[3] * x + t[7] * y + t[11] * z + t[15];
      if (w <= 1e-6) return null;
      const cx = (t[0] * x + t[4] * y + t[8] * z + t[12]) / w;
      const cy = (t[1] * x + t[5] * y + t[9] * z + t[13]) / w;
      return [((cx + 1) / 2) * W, ((1 - cy) / 2) * H];
    };
    const hits: { d: number; id: string; x: number; y: number }[] = [];
    for (const l of this.built) {
      let prev: [number, number] | null = null;
      for (let i = 0; i < l.v.length / 4; i++) {
        const p = proj(l.v[i * 4], l.v[i * 4 + 1], l.v[i * 4 + 2] * ex + l.v[i * 4 + 3]);
        if (p && prev) {
          const d = segDist(pt.x, pt.y, prev, p);
          if (d <= 7) {
            // the point of the cable under the mouse (between the two vertices)
            const f = segT(pt.x, pt.y, prev, p);
            const a = (i - 1) * 4;
            const b = i * 4;
            hits.push({
              d,
              id: l.id,
              x: l.v[a] + (l.v[b] - l.v[a]) * f + ORIGIN.x,
              y: l.v[a + 1] + (l.v[b + 1] - l.v[a + 1]) * f + ORIGIN.y,
            });
          }
        }
        prev = p;
      }
    }
    // nearest first; a cable behind a mountain is not drawn and not clickable (DECISIONS Nr. 105)
    for (const h of hits.sort((a, b) => a.d - b.d)) {
      const at = new maplibregl.MercatorCoordinate(h.x, h.y).toLngLat();
      if (!hiddenByRelief(map, at, pt)) return { id: h.id, at };
    }
    return null;
  }
}

/** position of the point nearest to (px, py) on the segment a–b, 0…1 */
function segT(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  return l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
}

function segDist(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}
