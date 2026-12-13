/**
 * Loader of the OSM summit crosses (logic/summitcross.ts): read by the planner worker from
 * data/trailgraph/targets.json.gz (already used for the search), asked once on first use.
 */
import { call } from "../ownroute/client";
import { crossAt, type CrossRow } from "../logic/summitcross";

let rows: Promise<readonly CrossRow[]> | null = null;

export function loadCrosses(): Promise<readonly CrossRow[]> {
  rows ??= call({ type: "crosses" }).catch(() => {
    rows = null;
    return [];
  });
  return rows;
}

/** does OSM record a summit cross for the summit at (lon, lat)? */
export async function hasSummitCross(lon: number, lat: number, name: string | null): Promise<boolean> {
  return !!crossAt(await loadCrosses(), lon, lat, name);
}
