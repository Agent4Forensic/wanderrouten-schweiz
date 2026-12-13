/**
 * Real summit crosses (DECISIONS Nr. 111): OpenStreetMap `natural=peak` + `summit:cross=yes`, as
 * listed in the targets file of the planner (pipeline/targets.py: matched to the swissNAMES3D
 * summit within 150 m, else the OSM peak itself). Pure matching – which summit of the map or of a
 * route has one. Only what OSM says: no entry means "not recorded", not "no cross".
 */

/** [name, lon, lat, height m or null] */
export type CrossRow = [string, number, number, number | null];

/** a summit point this close to a cross entry has that cross (pipeline CROSS_MATCH_M) */
export const CROSS_NEAR_M = 150;
/** … or this close with the same name (OSM and swisstopo place a summit a little apart) */
export const CROSS_NAME_M = 400;

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

function distM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const k = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot((lon2 - lon1) * k, lat2 - lat1) * 111_195;
}

/** the cross entry of a summit at (lon, lat) named `name`, null if OSM records none */
export function crossAt(
  rows: readonly CrossRow[],
  lon: number,
  lat: number,
  name: string | null = null,
): CrossRow | null {
  const n = name ? norm(name) : "";
  let best: CrossRow | null = null;
  let bd = Infinity;
  for (const r of rows) {
    const d = distM(lon, lat, r[1], r[2]);
    const ok = d <= CROSS_NEAR_M || (n !== "" && d <= CROSS_NAME_M && norm(r[0]) === n);
    if (ok && d < bd) {
      bd = d;
      best = r;
    }
  }
  return best;
}

/** text in the info window and the route's list */
export const CROSS_TEXT = "Gipfelkreuz (OpenStreetMap)";
