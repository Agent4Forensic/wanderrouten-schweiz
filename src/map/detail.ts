import type * as maplibregl from "maplibre-gl";

type MlMap = maplibregl.Map;
type Layer = maplibregl.LayerSpecification;

/**
 * Finest map detail at every zoom (DECISIONS Nr. 96, Jan 2026-12-13: "so eingetragen, wie wenn unter
 * der Legende 50 m steht – genauso, wenn man rauszoomt; nicht nachladen").
 *
 * swisstopo's vector tiles are generalised per level: a z12 tile has about a fifth of the contour,
 * hachure and relief points of the same area at z14. MapLibre takes the level from the map zoom
 * (vector: whole zoom), so every zoom step swapped the drawing for a differently simplified one.
 * The fills and lines of the swisstopo sources now take their tiles {@link detailLevels} levels
 * finer than the map zoom, capped at the finest level (14): in 2D from map zoom 12 on always the
 * z14 tiles, the same tile from 12 to 18.5 (no swap at all), below two levels more exact than before.
 *
 * MapLibre accepts only 512 px vector tiles (`tileSize: 128` throws), so the level is shifted where
 * MapLibre picks it: during the tile manager's `update` the source reports a smaller tile size (the
 * level choice), while tiles are created, drawn and parsed with 512 (line widths, symbols stay
 * right). Labels and point marks stay on {@link NAMES_SRC} at the normal levels: their zoom filters
 * and sizes are evaluated per tile level, and their density follows the map zoom as before.
 */

/** sources drawn finer than the map zoom */
export const DETAIL_SRC = ["swissbase", "swissrelief"];
/** same tiles as `swissbase`, at the normal level: labels and point marks */
export const NAMES_SRC = "swissbase-names";
/** finest level of the swisstopo vector tiles (tiles.json) */
export const VT_MAXZOOM = 14;
/**
 * Tile size of the relief shading (height tiles, 256 px images): 128 = two levels finer than the map
 * zoom, rounded – the finest heights (z14) from map zoom 11.5 on, constant from there.
 */
export const HILLSHADE_TILE = 128;

/**
 * Levels finer than the map zoom. 3D: one (MapLibre already draws the foreground finer and the
 * horizon coarser; two more levels would multiply the tiles towards the horizon).
 */
export function detailLevels(terrain: boolean): number {
  return terrain ? DETAIL_LEVELS_3D : DETAIL_LEVELS_2D;
}
export const DETAIL_LEVELS_2D = 2;
export const DETAIL_LEVELS_3D = 1;

/** tile size MapLibre uses for choosing the level of a detail source */
export const detailTileSize = (terrain: boolean): number => 512 / 2 ** detailLevels(terrain);

/**
 * A layer on a detail source as MapLibre builds it from finer tiles: the worker drops a layer whose
 * `maxzoom` is at or below the tile level, so `maxzoom` becomes an opacity of 0 from that zoom on
 * (paint is evaluated at the map zoom). Other layers are returned unchanged.
 */
export function detailSafe(layer: Layer): Layer {
  const l = layer as Layer & { source?: string; maxzoom?: number; paint?: Record<string, unknown> };
  if (!l.source || !DETAIL_SRC.includes(l.source) || l.maxzoom === undefined) return layer;
  if (l.maxzoom > VT_MAXZOOM) return layer;
  const key = l.type === "fill" ? "fill-opacity" : l.type === "line" ? "line-opacity" : undefined;
  if (!key) return layer;
  const { maxzoom, ...rest } = l;
  return {
    ...rest,
    paint: { ...l.paint, [key]: hideFrom(l.paint?.[key] ?? 1, maxzoom) },
  } as Layer;
}

/** `value` (number or zoom curve) up to zoom `z`, 0 from there on */
export function hideFrom(value: unknown, z: number): unknown {
  if (typeof value === "number") return ["step", ["zoom"], value, z, 0];
  const v = value as unknown[];
  if (
    !Array.isArray(v) ||
    v[0] !== "interpolate" ||
    !Array.isArray(v[2]) ||
    (v[2] as unknown[])[0] !== "zoom"
  )
    return value;
  const stops: [number, unknown][] = [];
  for (let i = 3; i + 1 < v.length; i += 2) stops.push([v[i] as number, v[i + 1]]);
  const edge = z - 0.01;
  const before = stops.filter(([s]) => s <= edge);
  const after = stops.find(([s]) => s > edge);
  // already 0 at z: the curve ends there
  if (after && after[0] === z && after[1] === 0)
    return ["interpolate", v[1], ["zoom"], ...[...before, after].flat()];
  // value just before z: on the curve (linear between numbers), else held from the last stop
  const last = before.length ? before[before.length - 1] : stops[0];
  let atEdge = last[1];
  if (
    after &&
    before.length &&
    typeof last[1] === "number" &&
    typeof after[1] === "number" &&
    (v[1] as unknown[])[0] === "linear"
  )
    atEdge = last[1] + ((after[1] - last[1]) * (edge - last[0])) / (after[0] - last[0]);
  const head =
    before.length && before[before.length - 1][0] === edge ? before : [...before, [edge, atEdge]];
  return ["interpolate", v[1], ["zoom"], ...head.flat(), z, 0];
}

interface TileManagerInternals {
  __detail?: boolean;
  update: (...args: unknown[]) => unknown;
  _updateRetainedTiles: (...args: unknown[]) => unknown;
  _source: { tileSize: number; reparseOverscaled?: boolean };
}
interface MapInternals {
  style?: { tileManagers?: Record<string, TileManagerInternals> };
  _zoomLevelsToOverscale?: number;
}

/**
 * Let the detail sources choose finer levels (see above). Returns false and changes nothing when
 * MapLibre's internals are not as expected (then the map simply keeps the normal levels).
 */
export function preferDetail(map: MlMap, ids: string[] = DETAIL_SRC): boolean {
  const m = map as unknown as MapInternals;
  const tms = ids.map((id) => m.style?.tileManagers?.[id]);
  if (
    !tms.every(
      (tm) =>
        tm &&
        typeof tm.update === "function" &&
        typeof tm._updateRetainedTiles === "function" &&
        (tm.__detail || tm._source?.tileSize === 512),
    )
  )
    return false;
  for (const tm of tms as TileManagerInternals[]) {
    if (tm.__detail) continue;
    tm.__detail = true;
    const src = tm._source;
    let choosing = false;
    Object.defineProperty(src, "tileSize", {
      configurable: true,
      get: () => (choosing ? detailTileSize(!!map.getTerrain()) : 512),
      set: () => undefined,
    });
    // past z14 the z14 tile is stretched, never cut into z15 pieces or parsed again per zoom:
    // one tile from map zoom 12 to 18.5
    src.reparseOverscaled = false;
    const update = tm.update;
    const retain = tm._updateRetainedTiles;
    let overscale: number | undefined;
    const done = () => {
      if (!choosing) return;
      choosing = false;
      m._zoomLevelsToOverscale = overscale;
    };
    tm.update = function (this: unknown, ...args: unknown[]) {
      overscale = m._zoomLevelsToOverscale;
      // the level is capped at the source's maxzoom (14), not at the map's maxZoom − 4 (z15 pieces)
      m._zoomLevelsToOverscale = undefined;
      choosing = true;
      try {
        return update.apply(this, args);
      } finally {
        done();
      }
    };
    // from here on tiles are created and loaded: with their real size again
    tm._updateRetainedTiles = function (this: unknown, ...args: unknown[]) {
      done();
      return retain.apply(this, args);
    };
  }
  map.triggerRepaint();
  return true;
}
