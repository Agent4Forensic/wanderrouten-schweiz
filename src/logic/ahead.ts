/**
 * Loading ahead around the view (DECISIONS Nr. 91): which map tiles to have on this device before
 * they are needed, so zooming in shows the finer tiles at once instead of loading them visibly.
 * Pure (no map, no network): the map side is in src/map/tilecache.ts.
 *
 * - the next finer levels down to the finest level of each source, where you are about to zoom:
 *   around the mouse pointer (wheel zoom keeps the point under the pointer) and around the centre
 *   (keys, buttons), each the size of the view at that level plus a margin;
 * - the neighbourhood of the current level (panning);
 * - one and two levels out, but only above zoom 12: below, the whole country is stored (Nr. 83).
 */

export type Bbox = [number, number, number, number];

export interface AheadLayer {
  /** tile URL with {z}/{x}/{y} */
  template: string;
  /** 512 for vector tiles (one tile per map zoom level), 256 for the relief/terrain images */
  tileSize: 256 | 512;
  /** finest level the server has; closer, the map stretches this level */
  maxzoom: number;
}

export interface AheadView {
  /** map centre and the point the zoom will keep in place (mouse pointer), [lon, lat] */
  center: [number, number];
  focus: [number, number];
  zoom: number;
  /** size of the map in CSS pixels */
  width: number;
  height: number;
  /** tilted 3D view: more of the surroundings is in sight */
  pitch: number;
}

/** at most this many tiles per stop of the map (all layers); stored ones are skipped anyway */
export const MAX_AHEAD = 800;
/** levels below the current one */
export const AHEAD_LEVELS = 4;
/** the whole country is stored up to this tile level (Nr. 83): zooming out below it needs nothing */
export const STORED_UP_TO = 12;

/** Tile zoom MapLibre uses for a layer at map zoom `zoom` (vector: floor, images: rounded, +1 for 256 px). */
export function tileZoom(zoom: number, tileSize: 256 | 512): number {
  return tileSize === 512 ? Math.floor(zoom) : Math.round(zoom + 1);
}

/** Web-Mercator position in world units 0…1 */
function world(lon: number, lat: number): [number, number] {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2];
}

interface Box {
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

/** tiles of level `z` inside `box` (world units) and `clip`, nearest to the box centre first */
function boxTiles(box: Box, z: number, clip: Box): [number, number][] {
  const n = 2 ** z;
  const x0 = Math.max(box.cx - box.hw, clip.cx - clip.hw);
  const x1 = Math.min(box.cx + box.hw, clip.cx + clip.hw);
  const y0 = Math.max(box.cy - box.hh, clip.cy - clip.hh);
  const y1 = Math.min(box.cy + box.hh, clip.cy + clip.hh);
  if (x0 > x1 || y0 > y1) return [];
  const out: [number, number][] = [];
  for (let x = Math.floor(x0 * n); x <= Math.min(n - 1, Math.floor(x1 * n)); x++)
    for (let y = Math.floor(y0 * n); y <= Math.min(n - 1, Math.floor(y1 * n)); y++)
      out.push([x, y]);
  const d = ([x, y]: [number, number]) =>
    ((x + 0.5) / n - box.cx) ** 2 + ((y + 0.5) / n - box.cy) ** 2;
  return out.sort((a, b) => d(a) - d(b));
}

const url = (t: string, z: number, x: number, y: number) =>
  t.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));

/**
 * URLs to load ahead for `view`, most urgent first: the levels in (next one first), then the
 * neighbourhood of the current level and the levels out. Only inside `area` (Switzerland), at most
 * `max`; levels out only above `stored`.
 */
export function aheadUrls(
  view: AheadView,
  layers: AheadLayer[],
  area: Bbox,
  max = MAX_AHEAD,
  stored = STORED_UP_TO,
): string[] {
  const [cx, cy] = world(...view.center);
  const [fx, fy] = world(...view.focus);
  const [ax0, ay1] = world(area[0], area[1]);
  const [ax1, ay0] = world(area[2], area[3]);
  const clip: Box = {
    cx: (ax0 + ax1) / 2,
    cy: (ay0 + ay1) / 2,
    hw: (ax1 - ax0) / 2,
    hh: (ay1 - ay0) / 2,
  };
  // half the view in world units at the current zoom (MapLibre: 512 px per world at zoom 0)
  const scale = 512 * 2 ** view.zoom;
  const hw = view.width / 2 / scale;
  const hh = view.height / 2 / scale;
  // a tilted view shows more around the centre (towards the horizon coarser levels take over)
  const near = view.pitch > 20 ? 2 : 1.5;
  // zooming in first (Jan: nothing may load visibly when zooming in), level by level; then the
  // surroundings and the levels out
  const order: number[] = [];
  for (let k = 1; k <= AHEAD_LEVELS; k++) order.push(k);
  order.push(0, -1, -2);
  const steps = order.map((k) => {
    if (k === 0) return { k, boxes: [{ cx, cy, hw: hw * near, hh: hh * near }] };
    // zooming k levels in (or out) at the pointer / at the centre: that view, with a margin
    const f = 2 ** k;
    const boxes: Box[] = [
      { cx: fx + (cx - fx) / f, cy: fy + (cy - fy) / f, hw: (hw * near) / f, hh: (hh * near) / f },
    ];
    if (fx !== cx || fy !== cy) boxes.push({ cx, cy, hw: (hw * near) / f, hh: (hh * near) / f });
    return { k, boxes };
  });
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of steps)
    for (const l of layers) {
      const z = tileZoom(view.zoom + s.k, l.tileSize);
      // past the finest level the map stretches tiles it already has; coarse levels are stored
      if (z > l.maxzoom || (s.k < 0 && z <= stored)) continue;
      for (const b of s.boxes)
        for (const [x, y] of boxTiles(b, z, clip)) {
          const u = url(l.template, z, x, y);
          if (seen.has(u)) continue;
          seen.add(u);
          out.push(u);
          if (out.length >= max) return out;
        }
    }
  return out;
}
