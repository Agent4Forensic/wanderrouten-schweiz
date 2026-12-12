/**
 * Overview of all catalogue routes, snapped onto the swissTLM3D hiking network (pipeline/snap.py,
 * DECISIONS Nr. 72). Every stretch of path is one feature, drawn once; `g` points to the group of
 * routes that use it. Pure logic (no MapLibre) so it can be tested in Node.
 */
import type { TrackFeature } from "../types";

/** -1: not on the network (original track, unchecked); 0/1/2: swissTLM3D category */
export type PieceCat = -1 | 0 | 1 | 2;

export interface PieceProps {
  /** piece index (feature id) */
  i: number;
  c: PieceCat;
  /** index into `groups` */
  g: number;
  /** 1 = "Gesicherte Kletterpartie" (swissTLM3D) */
  k?: 1;
}

export interface OverviewData {
  type: "FeatureCollection";
  /** route ids; `groups` refer to them by index */
  routes: string[];
  groups: number[][];
  features: GeoJSON.Feature<GeoJSON.LineString, PieceProps>[];
}

type LegacyOverview = GeoJSON.FeatureCollection<
  GeoJSON.LineString | GeoJSON.MultiLineString,
  { id: string }
>;

/** Colours like the swisstopo hiking network (and the "Eigene Route" planner). */
export const CAT_COLOR: Record<PieceCat, string> = {
  0: "#d9a300",
  1: "#d62828",
  2: "#2257d6",
  [-1]: "#6b7280",
};

export const CAT_LABEL: Record<PieceCat, string> = {
  0: "Wanderweg",
  1: "Bergwanderweg",
  2: "Alpinwanderweg",
  [-1]: "nicht dem Wanderwegnetz zugeordnet – ungeprüft",
};

/**
 * Dash patterns (in line widths; the lines have round caps, which add one width to every dash):
 * Wanderweg solid, Berg-/Alpinwanderweg dashed like the map, unchecked stretches dotted.
 */
export const CAT_DASH: Record<PieceCat, number[] | null> = {
  0: null,
  1: [2.4, 2.2],
  2: [1.2, 2.2],
  [-1]: [0.01, 2.2],
};

export interface OverviewIndex {
  data: OverviewData;
  /** route id → index in `data.routes` */
  routeIndex: Map<string, number>;
  /** per route index: the pieces it uses */
  piecesOfRoute: number[][];
}

export function indexOverview(data: OverviewData): OverviewIndex {
  const routeIndex = new Map(data.routes.map((id, i) => [id, i]));
  const piecesOfRoute: number[][] = data.routes.map(() => []);
  for (const f of data.features)
    for (const ri of data.groups[f.properties.g] ?? []) piecesOfRoute[ri]?.push(f.properties.i);
  return { data, routeIndex, piecesOfRoute };
}

/** Pieces to hide: those where none of the routes is visible. */
export function hiddenPieces(ix: OverviewIndex, visible: ReadonlySet<string>): Set<number> {
  const groupVisible = ix.data.groups.map((g) => g.some((ri) => visible.has(ix.data.routes[ri])));
  const out = new Set<number>();
  for (const f of ix.data.features) if (!groupVisible[f.properties.g]) out.add(f.properties.i);
  return out;
}

/** Route ids on a piece, optionally only the visible ones (in catalogue order). */
export function routesOnPiece(
  ix: OverviewIndex,
  group: number,
  visible?: ReadonlySet<string>,
): string[] {
  const ids = (ix.data.groups[group] ?? []).map((ri) => ix.data.routes[ri]);
  return visible ? ids.filter((id) => visible.has(id)) : ids;
}

/** Old file (one MultiLineString per route, not snapped): every route its own unchecked pieces. */
export function fromLegacy(old: LegacyOverview): OverviewData {
  const routes: string[] = [];
  const groups: number[][] = [];
  const features: OverviewData["features"] = [];
  for (const f of old.features) {
    const ri = routes.push(f.properties.id) - 1;
    groups.push([ri]);
    const lines =
      f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const coordinates of lines)
      features.push({
        type: "Feature",
        properties: { i: features.length, c: -1, g: ri },
        geometry: { type: "LineString", coordinates },
      });
  }
  return { type: "FeatureCollection", routes, groups, features };
}

export function isOverviewData(x: unknown): x is OverviewData {
  const o = x as Partial<OverviewData> | null;
  return !!o && Array.isArray(o.routes) && Array.isArray(o.groups) && Array.isArray(o.features);
}

/** Snapped drawing of one route (pipeline/snap.py → track property `snapped`). */
export interface Snapped {
  share: number | null;
  matched_km: number;
  unmatched_km: number;
  km: { wanderweg: number; bergwanderweg: number; alpinwanderweg: number };
  kletter_km: number;
  pieces: { c: PieceCat; k?: 1; g: [number, number][] }[];
}

/**
 * Lines of the selected route: snapped pieces (each stretch once, category styling) or – for a
 * track without snapping – its drawn geometry as one unchecked line (`c: -1`).
 */
export function selectedLines(track: TrackFeature): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const snapped = track.properties.snapped as Snapped | undefined;
  if (snapped?.pieces?.length)
    return {
      type: "FeatureCollection",
      features: snapped.pieces
        .filter((p) => p.g.length >= 2)
        .map((p) => ({
          type: "Feature",
          properties: p.k ? { c: p.c, k: 1 } : { c: p.c },
          geometry: { type: "LineString", coordinates: p.g },
        })),
    };
  const g = track.geometry;
  const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  return {
    type: "FeatureCollection",
    features: lines.map((coordinates) => ({
      type: "Feature",
      properties: { c: -1 },
      geometry: { type: "LineString", coordinates },
    })),
  };
}
