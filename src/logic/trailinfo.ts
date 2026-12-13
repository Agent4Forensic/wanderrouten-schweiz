/**
 * What the tactical map says about one stretch of hiking trail – only from real data:
 * - category, kind of way, surface, bridge/tunnel: attributes of the swisstopo base vector tiles
 *   (`ch.swisstopo.base.vt`, layer `transportation`, from swissTLM3D);
 * - gradient: heights of the swissTLM3D hiking network (3D lines, `data/trailgraph`);
 * - surroundings: landcover / rock / scree / glacier polygons of the swisstopo vector tiles.
 * - kind of way, surface and gradient class from the routable graph (swissTLM3D `objektart`,
 *   `belagsart`, 3D heights; `graphFactsAt`, format 2) where the tiles have them.
 * Anything missing is reported as "ungeprüft", never guessed.
 */
import type { GraphEdge } from "../ownroute/graphcodec";
import {
  GRADE_LABEL,
  GRADE_RANGE,
  SURF_LABEL,
  WAY_LABEL,
  WAY_SOURCE,
  gradeRuns,
  hasWays,
  kindRuns,
  surfOf,
  wayOf,
} from "../ownroute/ways";

export type TrailCat = 0 | 1 | 2;

/** `sac_scale` of the base tiles = signalised category of the Swiss hiking network */
export const SAC_SCALE_CAT: Record<string, TrailCat> = {
  hiking: 0,
  mountain_hiking: 1,
  alpine_hiking: 2,
};
export const TRAIL_CAT_LABEL: Record<TrailCat, string> = {
  0: "Wanderweg",
  1: "Bergwanderweg",
  2: "Alpinwanderweg",
};

/** Kind of way as drawn on the map: road hollow, cart track solid, path dashed, trace dotted */
export type WayKind = "strasse" | "fahrweg" | "pfad" | "wegspur";
export const WAY_KIND_LABEL: Record<WayKind, string> = {
  strasse: "Strasse",
  fahrweg: "Fahrweg",
  pfad: "Fussweg / Pfad",
  wegspur: "Wegspur",
};

const ROAD_CLASSES = [
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "minor",
  "service",
  "residential",
  "living_street",
  "pedestrian",
  "raceway",
];
/** base-tile `class` values per kind (lists are used as MapLibre filters, too) */
export const WAY_CLASSES: Record<WayKind, string[]> = {
  strasse: ROAD_CLASSES,
  fahrweg: ["track"],
  pfad: ["path", "footway", "mask_terrain", "path_construction", "footway_construction", "steps"],
  wegspur: ["trail", "via_ferrata"],
};

export function wayKind(cls: unknown): WayKind | null {
  if (typeof cls !== "string") return null;
  for (const k of Object.keys(WAY_CLASSES) as WayKind[]) if (WAY_CLASSES[k].includes(cls)) return k;
  return null;
}

export interface TrailFacts {
  cat: TrailCat | null;
  catLabel: string;
  kind: WayKind | null;
  kindLabel: string;
  surface: string;
  /** "Brücke", "Tunnel", "Furt", "Treppe" … or null */
  structure: string | null;
  /** the way itself crosses rock or scree (swisstopo marks these sections) */
  ground: string | null;
}

const UNCHECKED = "ungeprüft";

/** Facts from the properties of a base-tile `transportation` feature. */
export function trailFacts(p: Record<string, unknown>): TrailFacts {
  const cat = typeof p.sac_scale === "string" ? (SAC_SCALE_CAT[p.sac_scale] ?? null) : null;
  const kind = wayKind(p.class);
  const surface =
    p.surface === "paved" ? "Hartbelag" : p.surface === "unpaved" ? "Naturbelag" : UNCHECKED;
  const sub = typeof p.subclass === "string" ? p.subclass : "";
  const structure =
    p.brunnel === "bridge"
      ? sub === "covered_bridge"
        ? "gedeckte Brücke"
        : "Brücke"
      : p.brunnel === "tunnel"
        ? "Tunnel"
        : p.brunnel === "ford"
          ? "Furt"
          : sub === "steps"
            ? "Treppe"
            : null;
  const ground = /rock/.test(sub) ? "über Fels" : /scree/.test(sub) ? "über Geröll" : null;
  return {
    cat,
    catLabel: cat == null ? "nicht signalisiert" : TRAIL_CAT_LABEL[cat],
    kind,
    kindLabel: kind ? WAY_KIND_LABEL[kind] : UNCHECKED,
    surface,
    structure,
    ground,
  };
}

/* ---------- gradient ---------- */

/** Own classes (not an official scale), absolute gradient in percent. */
export const SLOPE_CLASSES: { max: number; label: string }[] = [
  { max: 5, label: "flach" },
  { max: 15, label: "mässig steil" },
  { max: 25, label: "steil" },
  { max: 40, label: "sehr steil" },
  { max: Infinity, label: "extrem steil" },
];

export function slopeClass(pct: number): string {
  const a = Math.abs(pct);
  return SLOPE_CLASSES.find((c) => a < c.max)!.label;
}

/** A 3D line in metres along the line: distance and height per vertex. */
export interface Line3D {
  lon: ArrayLike<number>;
  lat: ArrayLike<number>;
  /** heights in metres */
  z: ArrayLike<number>;
}

const M_PER_DEG_LAT = 110_540;
const mPerDegLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);

/**
 * Nearest point of `line` to (lon, lat): distance from the point in metres, and position along the
 * line in metres.
 */
export function nearestOnLine(
  line: Line3D,
  lon: number,
  lat: number,
): { dist: number; at: number; length: number } {
  const kx = mPerDegLon(lat);
  let best = Infinity;
  let at = 0;
  let run = 0;
  for (let i = 1; i < line.lon.length; i++) {
    const ax = (line.lon[i - 1] - lon) * kx;
    const ay = (line.lat[i - 1] - lat) * M_PER_DEG_LAT;
    const bx = (line.lon[i] - lon) * kx;
    const by = (line.lat[i] - lat) * M_PER_DEG_LAT;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) {
      best = d;
      at = run + t * len;
    }
    run += len;
  }
  return { dist: best, at, length: run };
}

/** distance (m) of every vertex along the line */
function cumulative(line: Line3D): number[] {
  const out = [0];
  for (let i = 1; i < line.lon.length; i++) {
    const kx = mPerDegLon(line.lat[i]);
    out.push(
      out[i - 1] +
        Math.hypot(
          (line.lon[i] - line.lon[i - 1]) * kx,
          (line.lat[i] - line.lat[i - 1]) * M_PER_DEG_LAT,
        ),
    );
  }
  return out;
}

function heightAt(line: Line3D, d: number[], s: number): number {
  if (s <= 0) return line.z[0];
  for (let i = 1; i < d.length; i++)
    if (s <= d[i]) {
      const f = d[i] === d[i - 1] ? 0 : (s - d[i - 1]) / (d[i] - d[i - 1]);
      return line.z[i - 1] + f * (line.z[i] - line.z[i - 1]);
    }
  return line.z[d.length - 1];
}

/**
 * Gradient in percent around position `at` (m along the line), over a window of `window` metres
 * (shorter near the ends; null if the line is shorter than 20 m). Sign follows the line direction.
 */
export function gradientAt(line: Line3D, at: number, window = 50): number | null {
  const d = cumulative(line);
  const total = d[d.length - 1];
  if (total < 20) return null;
  const half = Math.min(window, total) / 2;
  const a = Math.max(0, Math.min(total - 2 * half, at - half));
  const b = a + 2 * half;
  return ((heightAt(line, d, b) - heightAt(line, d, a)) / (b - a)) * 100;
}

/* ---------- surroundings ---------- */

export type Cover = "wald" | "fels" | "geroell" | "gletscher" | "gewaesser" | "feuchtgebiet";
export const COVER_LABEL: Record<Cover, string> = {
  wald: "Wald",
  fels: "Fels",
  geroell: "Geröll",
  gletscher: "Gletscher",
  gewaesser: "Gewässer",
  feuchtgebiet: "Feuchtgebiet",
};

/** Cover from one vector feature (source layer + class), null if not one of the kinds above. */
export function coverOf(sourceLayer: string, p: Record<string, unknown>): Cover | null {
  if (sourceLayer === "scree") return "geroell";
  if (sourceLayer === "hachure") return p.class === 1 ? "fels" : "gletscher";
  if (sourceLayer === "water") return "gewaesser";
  if (sourceLayer !== "landcover") return null;
  if (p.class === "wood" || p.class === "forest") return "wald";
  if (p.class === "ice" || p.class === "glacier") return "gletscher";
  if (p.class === "wetland") return "feuchtgebiet";
  return null;
}

/** Text for the surroundings: what the data show at this spot, without inventing "Wiese". */
export function surroundingsText(covers: Cover[]): string {
  const uniq = [...new Set(covers)];
  if (!uniq.length) return "kein Wald, Fels, Geröll oder Gletscher in den Kartendaten";
  return uniq.map((c) => COVER_LABEL[c]).join(", ");
}

/* ---------- values of the routable graph (format 2, DECISIONS.md 82) ---------- */

/** What the swissTLM3D graph says at a fraction (0 = node a … 1 = node b) of an edge. */
export interface GraphFacts {
  /** kind of way with the swissTLM3D value, e.g. "Fahrweg (swissTLM3D «2m Weg»)"; null = ungeprüft */
  way: string | null;
  /** "Hartbelag" / "Naturbelag"; null = ungeprüft (no value in swissTLM3D) */
  surface: string | null;
  /** gradient class of the ≈ 50-m window at this spot; null = ungeprüft */
  gradeClass: string | null;
  /** steepest 50 m of the whole edge (to the next junction), percent; null = ungeprüft */
  gradeMax: number | null;
}

/** null: tile of format 1 (no such values in the graph). */
export function graphFactsAt(e: GraphEdge, frac: number): GraphFacts | null {
  if (!hasWays(e)) return null;
  const f = Math.max(0, Math.min(0.999999, frac));
  const kr = kindRuns(e).find((r) => f < r.f1) ?? kindRuns(e).at(-1)!;
  const gr = gradeRuns(e).find((r) => f < r.f1) ?? gradeRuns(e).at(-1)!;
  const way = wayOf(kr.v);
  const surf = surfOf(kr.v);
  return {
    way: way ? `${WAY_LABEL[way]} (swissTLM3D «${WAY_SOURCE[way]}»)` : null,
    surface: surf ? SURF_LABEL[surf] : null,
    gradeClass: gr.v ? `${GRADE_LABEL[gr.v]} (${GRADE_RANGE[gr.v]})` : null,
    gradeMax: e.gradeMax ?? null,
  };
}

/* ---------- paths outside the signed network (DECISIONS Nr. 101) ---------- */

/** SAC hiking scale (OSM `sac_scale`), index 1–6; [0] = ungeprüft */
export const SAC_LABEL = [
  "ungeprüft",
  "T1 Wandern",
  "T2 Bergwandern",
  "T3 anspruchsvolles Bergwandern",
  "T4 Alpinwandern",
  "T5 anspruchsvolles Alpinwandern",
  "T6 schwieriges Alpinwandern",
];
/** OSM `trail_visibility` classes: 1 excellent/good, 2 intermediate, 3 bad/horrible/no */
export const VIS_LABEL = [
  "ungeprüft",
  "gut sichtbar",
  "mittel (stellenweise undeutlich)",
  "schlecht oder nicht sichtbar",
];
/** SWISSIMAGE estimate (pipeline/aerial.py) */
export const AERIAL_LABEL = ["", "Spur sichtbar", "nicht eindeutig", "keine Spur erkennbar"];

/** "Fussweg / Pfad über Fels" etc. for an unsigned base-tile way (class, subclass). */
export function unsignedKindLabel(p: Record<string, unknown>): string {
  const cls = typeof p.class === "string" ? p.class : "";
  const sub = typeof p.subclass === "string" ? p.subclass : "";
  if (cls === "via_ferrata") return "Klettersteig";
  if (cls === "trail") return "Wegspur";
  if (cls === "steps" || sub === "steps") return "Treppe";
  if (cls === "mask_terrain") {
    const over = /rock/.test(sub) ? "über Fels" : /scree/.test(sub) ? "über Geröll" : "im Gelände";
    return /track/.test(sub) ? `Fahrweg ${over}` : `Fussweg / Pfad ${over}`;
  }
  const k = wayKind(cls);
  return k ? WAY_KIND_LABEL[k] : UNCHECKED;
}
