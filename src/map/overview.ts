/**
 * Overview of all catalogue routes, snapped onto the swissTLM3D hiking network (pipeline/snap.py,
 * DECISIONS Nr. 72). Every stretch of path is one feature, drawn once; `g` points to the group of
 * routes that use it. Pure logic (no MapLibre) so it can be tested in Node.
 */
import type { ExpressionSpecification } from "maplibre-gl";
import type { TrackFeature } from "../types";
import { WAY_FAHRWEG, WAY_LABEL, WAY_PFAD, WAY_SPUR, WAY_STRASSE } from "../ownroute/ways";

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
  /** kind of way (swissTLM3D `objektart`, graph format 2, `WAY_LABEL`); missing = unknown */
  w?: number;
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

/**
 * Category colours (DECISIONS Nr. 92): calm earth tones in the order of the Swiss trail marking –
 * ochre (Wanderweg, yellow), umber brown (Bergwanderweg, instead of signal red, which read as danger),
 * slate blue (Alpinwanderweg). Also used by the "Eigene Route" planner.
 */
export const CAT_COLOR: Record<PieceCat, string> = {
  0: "#b8862b",
  1: "#8a5236",
  2: "#3f5f8c",
  [-1]: "#6b7280",
};

export const CAT_LABEL: Record<PieceCat, string> = {
  0: "Wanderweg",
  1: "Bergwanderweg",
  2: "Alpinwanderweg",
  [-1]: "nicht dem Wanderwegnetz zugeordnet – ungeprüft",
};

/**
 * Line type of a route piece (DECISIONS Nr. 85, like the hiking network of the tactical map Nr. 78):
 * the colour stays the category, the line shows the kind of way from swissTLM3D – Fahrweg solid,
 * Strasse hollow, Pfad dashed, Wegspur dotted; not on the network: grey dotted ("ungeprüft").
 * Platz/Verbindung (a few km) are drawn solid. Unknown kind of way (old data) is drawn like a Pfad
 * (the more demanding reading), never as a road.
 */
export type LineKind = "solid" | "hollow" | "dashed" | "dotted" | "unchecked";

export function lineKindOf(c: number, w?: number): LineKind {
  if (c < 0) return "unchecked";
  if (w === WAY_STRASSE) return "hollow";
  if (w === WAY_SPUR) return "dotted";
  if (w === WAY_FAHRWEG || w === 5 || w === 6) return "solid";
  return "dashed";
}

/** Dash patterns in line widths (the lines have round caps, which add one width to every dash). */
export const KIND_DASH: Record<LineKind, number[] | null> = {
  solid: null,
  hollow: null,
  dashed: [2.4, 2.2],
  dotted: [0.01, 1.7],
  unchecked: [0.01, 2.2],
};

export const KIND_LABEL: Record<Exclude<LineKind, "unchecked">, string> = {
  solid: WAY_LABEL[WAY_FAHRWEG],
  hollow: `${WAY_LABEL[WAY_STRASSE]} (hohle Linie)`,
  dashed: WAY_LABEL[WAY_PFAD],
  dotted: WAY_LABEL[WAY_SPUR],
};

/** "Bergwanderweg · Pfad" – category and kind of way of a piece (kind only if known). */
export function pieceLabel(c: number, w?: number): string {
  const cat = CAT_LABEL[(c < 0 ? -1 : c) as PieceCat] ?? CAT_LABEL[-1];
  return c >= 0 && w && WAY_LABEL[w] ? `${cat} · ${WAY_LABEL[w]}` : cat;
}

/** MapLibre expression: the `LineKind` of a feature from its `c` and `w`. */
export const LINE_KIND_EXPR = [
  "case",
  ["<", ["get", "c"], 0],
  "unchecked",
  [
    "match",
    ["coalesce", ["get", "w"], 0],
    WAY_STRASSE,
    "hollow",
    WAY_SPUR,
    "dotted",
    [WAY_FAHRWEG, 5, 6],
    "solid",
    "dashed",
  ],
] as unknown as ExpressionSpecification;

/** Solid and hollow lines (no dash) – the layer `routes-line` / `sel-line`. */
export const SOLID_FILTER = [
  "match",
  LINE_KIND_EXPR,
  ["solid", "hollow"],
  true,
  false,
] as unknown as ExpressionSpecification;

export const IS_HOLLOW = ["==", LINE_KIND_EXPR, "hollow"] as unknown as ExpressionSpecification;

/** data-driven dash for the dashed layers (`routes-line-routed`, `sel-line-dashed`) */
export const KIND_DASH_EXPR = [
  "match",
  LINE_KIND_EXPR,
  "dotted",
  ["literal", KIND_DASH.dotted],
  "unchecked",
  ["literal", KIND_DASH.unchecked],
  ["literal", KIND_DASH.dashed],
] as unknown as ExpressionSpecification;

/** share of the line width for each side of a hollow line; the gap shows the white casing */
export const HOLLOW_SIDE = 0.3;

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
  /** walked km per kind of way (`WAY_KEYS`), only present after DECISIONS Nr. 85 */
  km_way?: Partial<Record<string, number>>;
  pieces: { c: PieceCat; k?: 1; w?: number; g: [number, number][] }[];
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
          properties: { c: p.c, ...(p.k ? { k: 1 } : {}), ...(p.w ? { w: p.w } : {}) },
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
