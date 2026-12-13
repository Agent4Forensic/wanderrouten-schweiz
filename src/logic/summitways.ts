/**
 * "Führt ein Weg auf den Gipfel?" – pure part (DECISIONS Nr. 101). Data: data/summitpaths.json
 * (pipeline/summitpaths.py): per named summit (swissNAMES3D) the nearest line of the signed network
 * (swissTLM3D) and of OpenStreetMap, plus an optional estimate from the aerial image (SWISSIMAGE).
 * Only what the data hold: "kein Weg erfasst" is not "kein Weg vorhanden".
 */
import { AERIAL_LABEL, SAC_LABEL, VIS_LABEL } from "./trailinfo";

export type SummitWayStatus = "weg" | "nah" | "keiner";

export interface SummitWay {
  name: string;
  ele: number;
  lon: number;
  lat: number;
  type: string;
  status: SummitWayStatus;
  /** horizontal distance summit → nearest mapped line, m; -1 none */
  dist: number;
  /** "tlm" signed network, "osm" OpenStreetMap, "" none */
  src: "tlm" | "osm" | "";
  /** 0–2 signed category, 3 OSM, -1 none */
  cat: number;
  /** OSM highway (path, footway, track, steps, via_ferrata …) */
  hw: string;
  /** OSM sac_scale 1–6, 0 ungeprüft */
  sac: number;
  /** OSM trail_visibility 1–3, 0 ungeprüft */
  vis: number;
  /** nearest OSM way, m; -1 none */
  osmDist: number;
  /** SWISSIMAGE estimate 1 sichtbar, 2 nicht eindeutig, 3 keine Spur; 0 none */
  aerial: number;
}

export interface SummitWayDoc {
  fields: string[];
  rules: { at_top_m: number; near_m: number };
  rows: unknown[][];
}

const FIELD_MAP: Record<string, keyof SummitWay> = {
  name: "name",
  ele: "ele",
  lon: "lon",
  lat: "lat",
  type: "type",
  status: "status",
  dist_m: "dist",
  src: "src",
  cat: "cat",
  hw: "hw",
  sac: "sac",
  vis: "vis",
  osm_dist_m: "osmDist",
  aerial: "aerial",
};

/** Rows → objects by the field list of the file (new fields are ignored, missing ones stay unset). */
export function parseSummitWays(doc: SummitWayDoc): SummitWay[] {
  const idx = doc.fields.map((f) => FIELD_MAP[f]);
  return doc.rows.map((r) => {
    const o: Record<string, unknown> = {};
    r.forEach((v, i) => {
      const k = idx[i];
      if (k) o[k] = v;
    });
    return o as unknown as SummitWay;
  });
}

const SIGNED_LABEL = ["Wanderweg", "Bergwanderweg", "Alpinwanderweg"];
const HW_LABEL: Record<string, string> = {
  path: "Pfad",
  footway: "Fussweg",
  track: "Fahrweg",
  steps: "Treppe",
  bridleway: "Reitweg",
  via_ferrata: "Klettersteig",
};

/** "Bergwanderweg (signalisiert)" / "Pfad (nicht signalisiert, OpenStreetMap)" */
export function wayLabel(s: SummitWay): string {
  if (s.src === "tlm") return `${SIGNED_LABEL[s.cat] ?? "Wanderweg"} (signalisiert)`;
  if (s.src === "osm") return `${HW_LABEL[s.hw] ?? "Weg"} (nicht signalisiert, OpenStreetMap)`;
  return "";
}

/** One-line answer for the info window. */
export function summitWayText(s: SummitWay): string {
  if (s.status === "weg") return `${wayLabel(s)} bis zum Gipfel`;
  if (s.status === "nah")
    return `${wayLabel(s)} bis ca. ${Math.round(s.dist / 10) * 10} m an den Gipfel, das letzte Stück ohne erfassten Weg`;
  return "Kein Weg bis zum Gipfel erfasst (signalisiertes Netz swissTLM3D und OpenStreetMap, Umkreis 250 m) – ungeprüft, ob es einen gibt";
}

/** Rows of facts (label, value, muted) for an OSM approach; empty for the signed network. */
export function summitWayFacts(s: SummitWay): [string, string, boolean][] {
  if (s.src !== "osm") return [];
  const out: [string, string, boolean][] = [
    ["SAC-Skala", s.sac ? `${SAC_LABEL[s.sac]} (OSM)` : "ungeprüft", !s.sac],
  ];
  if (s.vis) out.push(["Sichtbarkeit", `${VIS_LABEL[s.vis]} (OSM)`, false]);
  else if (s.aerial)
    out.push(["Sichtbarkeit", `${AERIAL_LABEL[s.aerial]} – geschätzt aus Luftbild`, false]);
  else out.push(["Sichtbarkeit", "ungeprüft", true]);
  return out;
}

/** Icon per summit: signed path to the top, unsigned path to the top, path ending below. */
export function summitWayIcon(s: SummitWay): string | null {
  if (s.status === "weg") return s.src === "tlm" ? "sw-signed" : "sw-unsigned";
  if (s.status === "nah") return "sw-near";
  return null;
}
