import type * as maplibregl from "maplibre-gl";
import { drawnHeightAt, type CoverageLike } from "../logic/ground";
import { mercOf } from "../logic/summit";

type MlMap = maplibregl.Map;

/**
 * The ground exactly as MapLibre draws it (DECISIONS Nr. 110): the triangle of the terrain mesh
 * under a point, from the drawn tiles (`terrain.getCoverageIndex()`, the same index MapLibre
 * samples itself). Elsewhere `queryTerrainElevation`. Heights with the relief exaggeration.
 */

interface TerrainLike {
  exaggeration?: number;
  getCoverageIndex?: () => CoverageLike | null;
}

const terrainOf = (map: MlMap): TerrainLike | null =>
  (map as unknown as { terrain?: TerrainLike | null }).terrain ?? null;

/**
 * The drawn tiles right now; a new object whenever MapLibre draws other tiles or their elevation
 * data changed (finer relief arrived, LOD change). Compare by identity to know when to ask again.
 */
export function groundRevision(map: MlMap): object | null {
  const t = terrainOf(map);
  if (!t || typeof t.getCoverageIndex !== "function") return null;
  try {
    return t.getCoverageIndex();
  } catch {
    return null;
  }
}

export interface Ground {
  /** m above sea level as drawn (with exaggeration) */
  h: number;
  /** true: the drawn mesh itself; false: a fallback (tile not drawn or not loaded yet) */
  exact: boolean;
}

/**
 * Ground at (lon, lat) as drawn; null without relief or where nothing is known yet.
 * `fallback` (m, real) is used, times the exaggeration, while the relief tile is missing.
 */
export function groundAt(
  map: MlMap,
  lon: number,
  lat: number,
  fallback: number | null = null,
): Ground | null {
  const t = terrainOf(map);
  if (!t || !map.getTerrain()) return null;
  const ex = t.exaggeration && t.exaggeration > 0 ? t.exaggeration : 1;
  const index = groundRevision(map) as CoverageLike | null;
  if (index && index.zooms && index.samplerPerTile) {
    const [x, y] = mercOf(lon, lat);
    const d = drawnHeightAt(index, ex, x, y);
    if (d?.loaded) return { h: d.h, exact: true };
  }
  const e = map.queryTerrainElevation([lon, lat]);
  // a missing elevation tile answers 0 (or null): the summit height meanwhile, if known
  const guess = fallback != null ? fallback * ex : null;
  if (e == null || !Number.isFinite(e) || (guess != null && e < guess * 0.5) || e === 0)
    return guess != null ? { h: guess, exact: false } : null;
  return { h: e, exact: false };
}

/** Lowest and highest drawn ground at `pts` (missing points skipped); null if none is known. */
export function groundRange(
  map: MlMap,
  pts: readonly [number, number][],
): { lo: number; hi: number } | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [lon, lat] of pts) {
    const g = groundAt(map, lon, lat);
    if (!g) continue;
    lo = Math.min(lo, g.h);
    hi = Math.max(hi, g.h);
  }
  return Number.isFinite(lo) ? { lo, hi } : null;
}
