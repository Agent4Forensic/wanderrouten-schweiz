import { TREE_ZOOM, vegTileFromBlock, type VegTile } from "../logic/vegetation";

/**
 * Prepared vegetation tiles (`data/veg`, pipeline/vegetation.py, DECISIONS Nr. 90): per z13 block a
 * PNG with LFI broadleaf share and LFI canopy height/cover, and a JPEG with the SWISSIMAGE colour,
 * per 13-m cell.
 * Local files of the app (no network); a block is decoded once and kept while trees need it.
 * Without the index (pipeline step not run) every tile answers `null` and the trees fall back to
 * the height-belt derivation of Nr. 84.
 */
const BASE = "./data/veg/";
const MAX_BLOCKS = 48;

interface Index {
  zoom: number;
  cells: number;
  blocks: string[];
}

export interface VegStore {
  /** z14 tile: data, `null` = no data there, `undefined` = still loading (call {@link want}) */
  get(x: number, y: number): VegTile | null | undefined;
  /** start loading the blocks of these z14 tiles; `onReady` runs when one arrives */
  want(tiles: readonly [number, number][]): void;
}

export function createVegStore(onReady: () => void): VegStore {
  let index: Index | null | undefined;
  let blocks = new Set<string>();
  const decoded = new Map<
    string,
    { data: Uint8ClampedArray; photo: Uint8ClampedArray | null; used: number } | null
  >();
  const loading = new Set<string>();
  const tiles = new Map<string, VegTile | null>();
  let tick = 0;

  const indexReady = fetch(BASE + "index.json")
    .then((r) => (r.ok ? (r.json() as Promise<Index>) : null))
    .catch(() => null)
    .then((i) => {
      index = i && i.zoom === TREE_ZOOM - 1 && Array.isArray(i.blocks) ? i : null;
      blocks = new Set(index?.blocks ?? []);
      onReady();
    });

  const blockKey = (x: number, y: number) => `${x >> 1}/${y >> 1}`;

  /** pixels of a local image file; values, not a picture: no colour conversion or premultiply */
  async function pixels(url: string): Promise<Uint8ClampedArray | null> {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  }

  async function load(key: string): Promise<void> {
    loading.add(key);
    try {
      const [data, photo] = await Promise.all([
        pixels(`${BASE}${TREE_ZOOM - 1}/${key}.png`),
        pixels(`${BASE}${TREE_ZOOM - 1}/${key}.jpg`).catch(() => null),
      ]);
      decoded.set(key, data ? { data, photo, used: ++tick } : null);
    } catch {
      decoded.set(key, null);
    } finally {
      loading.delete(key);
    }
    if (decoded.size > MAX_BLOCKS) {
      const old = [...decoded.entries()]
        .filter((e) => e[1])
        .sort((a, b) => a[1]!.used - b[1]!.used)
        .slice(0, decoded.size - MAX_BLOCKS);
      for (const [k] of old) decoded.delete(k);
    }
    onReady();
  }

  return {
    get(x, y) {
      const k = `${x}/${y}`;
      if (tiles.has(k)) return tiles.get(k);
      if (index === undefined) return undefined;
      const bk = blockKey(x, y);
      if (!index || !blocks.has(bk)) return null;
      const d = decoded.get(bk);
      if (d === undefined) return undefined;
      if (d === null) {
        tiles.set(k, null);
        return null;
      }
      d.used = ++tick;
      const t = vegTileFromBlock(d.data, d.photo, index.cells, x & 1, y & 1);
      tiles.set(k, t);
      // decoded tiles are small (≈ 80 KB); keep the newest few hundred
      if (tiles.size > 400) tiles.delete(tiles.keys().next().value!);
      return t;
    },
    want(list) {
      if (index === undefined) {
        void indexReady;
        return;
      }
      if (!index) return;
      for (const [x, y] of list) {
        const bk = blockKey(x, y);
        if (blocks.has(bk) && !decoded.has(bk) && !loading.has(bk)) void load(bk);
      }
    },
  };
}
