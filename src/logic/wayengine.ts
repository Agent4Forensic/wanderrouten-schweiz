/**
 * Way engine (DECISIONS Nr. 108), stage 1: origin of each section of the routable network and the
 * map pieces of the ways that only one source knows.
 *
 * pipeline/wayengine.py writes the origin into bits 5–6 of the kind byte of the graph runs:
 * 0 = signed network (swissTLM3D Wanderwege), 1 = only OpenStreetMap, 2 = only swissTLM3D (the
 * national map's ways outside the signed network), 3 = both (same way, ≤ 15 m apart).
 */
import {
  CAT_MASK,
  CAT_UNSIGNED,
  FLAG_KLETTER,
  sacOf,
  visOf,
  type GraphEdge,
} from "../ownroute/graphcodec";
import { kindRuns, surfOf, wayOf } from "../ownroute/ways";

export const ORIGIN_SHIFT = 5;
export const ORIGIN_SIGNED = 0;
export const ORIGIN_OSM = 1;
export const ORIGIN_TLM = 2;
export const ORIGIN_BOTH = 3;
export const originOf = (kind: number): number => (kind >> ORIGIN_SHIFT) & 3;

/** only OSM: teal; only swisstopo: plum – apart from the signed colours (ochre, red-brown, blue) */
export const ORIGIN_COLOR: Record<number, string> = {
  [ORIGIN_OSM]: "#1d7a70",
  [ORIGIN_TLM]: "#8e3f7f",
};

export const ORIGIN_LABEL = [
  "signalisiertes Wanderwegnetz (swissTLM3D)",
  "nur OpenStreetMap",
  "nur swisstopo (swissTLM3D, Landeskarte)",
  "OpenStreetMap und swisstopo",
];
/** where the way is known – one line in the click info */
export const ORIGIN_NOTE = [
  "Signalisierter Wanderweg.",
  "Nur in OpenStreetMap erfasst – die Landeskarte zeigt hier keinen Weg.",
  "Nur auf der Landeskarte (swissTLM3D) – in OpenStreetMap hier kein Weg.",
  "In beiden Quellen erfasst (Lage höchstens 15 m auseinander).",
];

export interface EnginePiece {
  edge: number;
  origin: number;
  way: number;
  surf: number;
  sac: number;
  vis: number;
  kletter: boolean;
  /** metres of the whole edge (to the next junction) */
  edgeLen: number;
  coords: [number, number][];
}

const R = 6_371_000;

/** cumulative horizontal metres along quantised (1e-6°) coordinates */
export function cumMetres(lon: Int32Array, lat: Int32Array): number[] {
  const out = [0];
  for (let i = 1; i < lon.length; i++) {
    const kx = (Math.PI / 180) * R * Math.cos(((lat[i] / 1e6) * Math.PI) / 180);
    const ky = (Math.PI / 180) * R;
    const dx = ((lon[i] - lon[i - 1]) / 1e6) * kx;
    const dy = ((lat[i] - lat[i - 1]) / 1e6) * ky;
    out.push(out[i - 1] + Math.hypot(dx, dy));
  }
  return out;
}

/** coordinates of the stretch between fractions f0 < f1 of an edge (by geometry length) */
export function sliceEdge(e: GraphEdge, cum: number[], f0: number, f1: number): [number, number][] {
  const L = cum[cum.length - 1] || 1;
  const a = f0 * L;
  const b = f1 * L;
  const at = (s: number): [number, number] => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = cum[i] - cum[i - 1] || 1;
    const t = Math.max(0, Math.min(1, (s - cum[i - 1]) / seg));
    return [
      (e.lon[i - 1] + t * (e.lon[i] - e.lon[i - 1])) / 1e6,
      (e.lat[i - 1] + t * (e.lat[i] - e.lat[i - 1])) / 1e6,
    ];
  };
  const out: [number, number][] = [at(a)];
  for (let i = 1; i < cum.length - 1; i++)
    if (cum[i] > a && cum[i] < b) out.push([e.lon[i] / 1e6, e.lat[i] / 1e6]);
  out.push(at(b));
  return out;
}

/**
 * Map pieces of the unsigned edges whose origin is in `origins` (default: only OSM, only
 * swissTLM3D – the ways the swisstopo base map does not draw as such or that the planner did not
 * know before). Neighbouring runs of the same origin and kind are joined.
 */
export function enginePieces(
  edges: Iterable<GraphEdge>,
  origins: readonly number[] = [ORIGIN_OSM, ORIGIN_TLM],
): EnginePiece[] {
  const out: EnginePiece[] = [];
  for (const e of edges) {
    if ((e.attr & CAT_MASK) !== CAT_UNSIGNED || !e.runKind?.length) continue;
    const runs = kindRuns(e);
    if (!runs.some((r) => origins.includes(originOf(r.v)))) continue;
    const cum = cumMetres(e.lon, e.lat);
    let i = 0;
    while (i < runs.length) {
      const v = runs[i].v;
      let j = i;
      while (j + 1 < runs.length && runs[j + 1].v === v) j++;
      const o = originOf(v);
      if (origins.includes(o) && runs[j].f1 > runs[i].f0) {
        out.push({
          edge: e.id,
          origin: o,
          way: wayOf(v),
          surf: surfOf(v),
          sac: sacOf(e.attr),
          vis: visOf(e.attr),
          kletter: !!(e.attr & FLAG_KLETTER),
          edgeLen: e.len,
          coords: sliceEdge(e, cum, runs[i].f0, runs[j].f1),
        });
      }
      i = j + 1;
    }
  }
  return out;
}

/** origin of an edge at a fraction along it (0 = node a) */
export function originAt(e: GraphEdge, frac: number): number {
  const runs = kindRuns(e);
  for (const r of runs) if (frac < r.f1) return originOf(r.v);
  return originOf(runs[runs.length - 1].v);
}

/** km per origin of a list of edges (each edge once) – for the tests and the measurements */
export function originKm(edges: Iterable<GraphEdge>): number[] {
  const km = [0, 0, 0, 0];
  for (const e of edges)
    for (const r of kindRuns(e)) km[originOf(r.v)] += ((r.f1 - r.f0) * e.len) / 1000;
  return km;
}
