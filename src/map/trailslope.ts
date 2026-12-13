/**
 * Optional map layer "Steigung der Wege" (DECISIONS.md 82): the hiking network coloured by the
 * gradient of each ≈ 50-m window, five classes (flach … extrem steil), from zoom 13.
 *
 * Data: the routable graph tiles (`data/trailgraph`, format 2) of the current view – the classes
 * are computed in the pipeline from the full-resolution heights of the swissTLM3D 3D lines
 * (heights from swissALTI3D). Windows without a value (edge under 20 m, format-1 tiles) are not
 * coloured ("ungeprüft"), nothing is guessed. A calm band below the thin trail lines, so the
 * category colour and line style stay readable on top.
 *
 * Hook-up (kept out of overlays.ts / layers.ts / app.ts on purpose):
 *   const slope = attachTrailSlope(map, { legend: $("legend") });
 *   … toggle: slope.setVisible(on)
 */
import type { Map as MlMap, GeoJSONSource, LayerSpecification } from "maplibre-gl";
import type { Feature, FeatureCollection, LineString } from "geojson";
import { CAT_MASK, CAT_UNSIGNED, QUANT, type GraphEdge } from "../ownroute/graphcodec";
import { GRADE_COLOR, GRADE_LABEL, GRADE_RANGE, gradeRuns } from "../ownroute/ways";
import { loadGraphTile } from "./tactical";

export const SLOPE_SRC = "trailslope";
export const SLOPE_LAYER = "trailslope-line";
export const SLOPE_MIN_ZOOM = 13;
/** never load more graph tiles than this for one view (0.1° each; zoom 13 needs ≈ 4–12) */
const MAX_TILES = 36;

type SlopeFeature = Feature<LineString, { g: number; e: number }>;

const mPerDegLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);
const M_PER_DEG_LAT = 110_540;

/** Line pieces of one edge, one per run of equal gradient class (class 0 = ungeprüft left out). */
export function edgeSlopeFeatures(e: GraphEdge): SlopeFeature[] {
  if (!e.gradeWin?.length || e.lon.length < 2) return [];
  const n = e.lon.length;
  const lon = Array.from(e.lon, (v) => v / QUANT);
  const lat = Array.from(e.lat, (v) => v / QUANT);
  const cum = [0];
  const kx = mPerDegLon(lat[0]);
  for (let i = 1; i < n; i++)
    cum.push(
      cum[i - 1] + Math.hypot((lon[i] - lon[i - 1]) * kx, (lat[i] - lat[i - 1]) * M_PER_DEG_LAT),
    );
  const L = cum[n - 1];
  if (L <= 0) return [];
  const at = (s: number): [number, number] => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return [lon[i - 1] + t * (lon[i] - lon[i - 1]), lat[i - 1] + t * (lat[i] - lat[i - 1])];
  };
  const out: SlopeFeature[] = [];
  for (const r of gradeRuns(e)) {
    if (!r.v) continue;
    const s0 = r.f0 * L;
    const s1 = r.f1 * L;
    const coords: [number, number][] = [at(s0)];
    for (let i = 1; i < n - 1; i++) if (cum[i] > s0 && cum[i] < s1) coords.push([lon[i], lat[i]]);
    coords.push(at(s1));
    out.push({
      type: "Feature",
      properties: { g: r.v, e: e.id },
      geometry: { type: "LineString", coordinates: coords },
    });
  }
  return out;
}

/** Graph tiles (0.1°) covering a box, nearest to its centre first, at most `max`. */
export function tilesFor(
  w: number,
  s: number,
  e: number,
  n: number,
  max = MAX_TILES,
): [number, number][] {
  const x0 = Math.floor(w * 10);
  const x1 = Math.floor(e * 10);
  const y0 = Math.floor(s * 10);
  const y1 = Math.floor(n * 10);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const out: [number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  out.sort((a, b) => (a[0] - cx) ** 2 + (a[1] - cy) ** 2 - ((b[0] - cx) ** 2 + (b[1] - cy) ** 2));
  return out.slice(0, max);
}

const colorExpr = (): unknown => [
  "match",
  ["get", "g"],
  1,
  GRADE_COLOR[1],
  2,
  GRADE_COLOR[2],
  3,
  GRADE_COLOR[3],
  4,
  GRADE_COLOR[4],
  5,
  GRADE_COLOR[5],
  GRADE_COLOR[0],
];

export function trailSlopeLayer(): LayerSpecification {
  return {
    id: SLOPE_LAYER,
    type: "line",
    source: SLOPE_SRC,
    minzoom: SLOPE_MIN_ZOOM,
    layout: { "line-cap": "butt", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": colorExpr(),
      "line-width": ["interpolate", ["linear"], ["zoom"], 13, 4, 15, 6, 17, 9],
      "line-opacity": 0.8,
    },
  } as LayerSpecification;
}

export function trailSlopeLegendHtml(): string {
  const items = [1, 2, 3, 4, 5]
    .map(
      (i) =>
        `<li><span class="legend-swatch" style="background:${GRADE_COLOR[i]};height:6px"></span>${GRADE_LABEL[i]} <span class="legend-note">${GRADE_RANGE[i]}</span></li>`,
    )
    .join("");
  return `<div class="legend-trailslope" hidden>
    <p class="legend-head" id="legend-trailslope">Steigung der Wege (ab Zoom ${SLOPE_MIN_ZOOM})</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-trailslope">${items}</ul>
    <p class="legend-note">Je ≈ 50 m aus den Höhen von swissTLM3D (swisstopo), eigene Klassen. Ohne Farbe: ungeprüft.</p>
  </div>`;
}

export interface TrailSlopeHandle {
  setVisible(on: boolean): void;
  isVisible(): boolean;
  /** reload the features of the current view (also called on every move while visible) */
  refresh(): Promise<void>;
}

/**
 * Add source, layer (below the trail lines of the tactical map, if present) and legend section.
 * Hidden at start; nothing is fetched until it is switched on.
 */
export function attachTrailSlope(
  map: MlMap,
  opts: { legend?: HTMLElement | null; beforeId?: string; visible?: boolean } = {},
): TrailSlopeHandle {
  let visible = false;
  let seq = 0;
  const byEdge = new Map<number, SlopeFeature[]>();
  const empty: FeatureCollection = { type: "FeatureCollection", features: [] };

  const add = () => {
    if (!map.getSource(SLOPE_SRC)) map.addSource(SLOPE_SRC, { type: "geojson", data: empty });
    if (!map.getLayer(SLOPE_LAYER)) {
      const before = opts.beforeId ?? (map.getLayer("tk-trail-road") ? "tk-trail-road" : undefined);
      map.addLayer(trailSlopeLayer(), before);
    }
    map.setLayoutProperty(SLOPE_LAYER, "visibility", visible ? "visible" : "none");
  };
  if (map.isStyleLoaded()) add();
  else map.once("load", add);
  // a new style (e.g. 3D switch rebuilding layers) drops our layer: add it again
  map.on("styledata", () => {
    if (!map.getLayer(SLOPE_LAYER)) {
      try {
        add();
        void refresh();
      } catch {
        /* style not ready yet; the next styledata event retries */
      }
    }
  });

  // the legend body is (re)built by the route layers after this runs: add the section when needed
  const syncLegend = () => {
    const body = opts.legend?.querySelector(".legend-body");
    if (body && !body.querySelector(".legend-trailslope"))
      body.insertAdjacentHTML("beforeend", trailSlopeLegendHtml());
    const el = document.querySelector<HTMLElement>(".legend-trailslope");
    if (el) el.hidden = !visible;
  };

  async function refresh(): Promise<void> {
    if (!visible || map.getZoom() < SLOPE_MIN_ZOOM - 0.01) return;
    const my = ++seq;
    const b = map.getBounds();
    const tiles = tilesFor(b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
    const lists = await Promise.all(tiles.map(([x, y]) => loadGraphTile(x, y)));
    if (my !== seq) return;
    const feats: SlopeFeature[] = [];
    const seen = new Set<number>();
    for (const edges of lists)
      for (const e of edges) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        // only the signed network: unsigned OSM paths have coarse DEM heights (Nr. 101)
        if ((e.attr & CAT_MASK) === CAT_UNSIGNED) continue;
        let f = byEdge.get(e.id);
        if (!f) {
          f = edgeSlopeFeatures(e);
          byEdge.set(e.id, f);
        }
        for (const x of f) feats.push(x);
      }
    (map.getSource(SLOPE_SRC) as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: feats,
    });
  }

  map.on("moveend", () => void refresh());

  const handle: TrailSlopeHandle = {
    setVisible(on: boolean) {
      visible = on;
      if (map.getLayer(SLOPE_LAYER))
        map.setLayoutProperty(SLOPE_LAYER, "visibility", on ? "visible" : "none");
      syncLegend();
      if (on) void refresh();
    },
    isVisible: () => visible,
    refresh,
  };
  if (opts.visible) handle.setVisible(true);
  return handle;
}
