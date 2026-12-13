/**
 * Decoder for the routable hiking-network tiles written by pipeline/trailgraph.py
 * (`data/trailgraph/t/<x>_<y>.bin.gz`). Layout (see `encode_tile` there): "WRG1", then unsigned
 * LEB128 varints; signed values zigzag-encoded; coordinates in 1e-6°, heights in decimetres.
 * Format 2 (DECISIONS.md 82) adds per edge the kind of way / surface runs and the gradient; tiles
 * of format 1 are still read (the new values are then "ungeprüft").
 */

export const GRAPH_FORMAT = 2;
export const READ_FORMATS = [1, 2];
export const QUANT = 1_000_000;
export const TILE_Q = 100_000; // 0.1° in 1e-6° units

/**
 * attribute byte: bits 0–1 category (0–2 signed, 3 = not signed, OSM – DECISIONS Nr. 101), bit 2
 * "Gesicherte Kletterpartie" (OSM: via ferrata); for category 3 bits 3–5 OSM `sac_scale` 1–6
 * (T1–T6, 0 ungeprüft) and bits 6–7 OSM `trail_visibility` (1 gut, 2 mittel, 3 schlecht, 0 ungeprüft)
 */
export const CAT_MASK = 3;
export const FLAG_KLETTER = 4;
export const CAT_UNSIGNED = 3;
export const CATEGORY_KEYS = [
  "wanderweg",
  "bergwanderweg",
  "alpinwanderweg",
  "nicht_signalisiert",
] as const;
export const SAC_SHIFT = 3;
export const VIS_SHIFT = 6;
/** OSM `sac_scale` of an unsigned edge, 1–6 (T1–T6); 0 = ungeprüft or a signed edge */
export const sacOf = (attr: number): number =>
  (attr & CAT_MASK) === CAT_UNSIGNED ? (attr >> SAC_SHIFT) & 7 : 0;
/** OSM `trail_visibility` class of an unsigned edge: 1 gut, 2 mittel, 3 schlecht, 0 ungeprüft */
export const visOf = (attr: number): number =>
  (attr & CAT_MASK) === CAT_UNSIGNED ? (attr >> VIS_SHIFT) & 3 : 0;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export interface GraphEdge {
  id: number;
  a: number;
  b: number;
  attr: number;
  comp: number;
  /** horizontal length in metres */
  len: number;
  /** walking time a→b and b→a in seconds (Swiss formula, full-resolution heights) */
  tf: number;
  tb: number;
  up: number;
  down: number;
  /** quantised geometry (1e-6°) and heights (dm); [0] = node a, [n-1] = node b */
  lon: Int32Array;
  lat: Int32Array;
  z: Int32Array;
  /**
   * Format 2: kind of way and surface along the edge from node a – run lengths in dm (sum = len)
   * and kind bytes (bits 0–2 way, bits 3–4 surface, see ways.ts). Missing (format 1) = ungeprüft.
   */
  runLen?: Uint32Array;
  runKind?: Uint8Array;
  /** Format 2: steepest 50 m in % (null = ungeprüft, edge < 20 m) */
  gradeMax?: number | null;
  /** Format 2: gradient class per ≈ 50-m window from node a (0 = ungeprüft, 1–5 see ways.ts) */
  gradeWin?: Uint8Array;
}

export interface DecodedTile {
  tx: number;
  ty: number;
  edges: GraphEdge[];
}

export const tileKey = (tx: number, ty: number): string => `${tx}_${ty}`;
export const tileOfQ = (lonQ: number, latQ: number): [number, number] => [
  Math.floor(lonQ / TILE_Q),
  Math.floor(latQ / TILE_Q),
];

const unzz = (u: number): number => (u % 2 === 0 ? u / 2 : -(u + 1) / 2);

export function decodeTile(buf: Uint8Array): DecodedTile {
  if (buf[0] !== 0x57 || buf[1] !== 0x52 || buf[2] !== 0x47 || buf[3] !== 0x31)
    throw new Error("keine Wegnetz-Kachel");
  let pos = 4;
  const rd = (): number => {
    let v = 0;
    let mul = 1;
    for (;;) {
      const c = buf[pos++];
      if (c === undefined) throw new Error("Kachel abgeschnitten");
      v += (c & 0x7f) * mul;
      if (c < 0x80) return v;
      mul *= 128;
    }
  };
  const fmt = rd();
  if (!READ_FORMATS.includes(fmt)) throw new Error(`Kachelformat ${fmt} unbekannt`);
  const tx = rd();
  const ty = rd();
  const n = rd();
  const edges: GraphEdge[] = [];
  let prev = 0;
  for (let k = 0; k < n; k++) {
    const id = prev + rd();
    prev = id;
    const a = rd();
    const b = rd();
    const attr = buf[pos++];
    const comp = rd();
    const len = rd() / 10;
    const tf = rd();
    const tb = rd();
    const up = rd();
    const down = rd();
    const nv = rd();
    const lon = new Int32Array(nv);
    const lat = new Int32Array(nv);
    const z = new Int32Array(nv);
    let px = tx * TILE_Q;
    let py = ty * TILE_Q;
    let pz = 0;
    for (let i = 0; i < nv; i++) {
      px += unzz(rd());
      py += unzz(rd());
      pz += unzz(rd());
      lon[i] = px;
      lat[i] = py;
      z[i] = pz;
    }
    const edge: GraphEdge = { id, a, b, attr, comp, len, tf, tb, up, down, lon, lat, z };
    if (fmt >= 2) {
      const r = rd();
      const runLen = new Uint32Array(r);
      const runKind = new Uint8Array(r);
      for (let i = 0; i < r; i++) {
        runLen[i] = rd();
        runKind[i] = buf[pos++];
      }
      const gm = rd();
      const wr = rd();
      const win: number[] = [];
      for (let i = 0; i < wr; i++) {
        const v = rd();
        const cnt = Math.floor(v / 8);
        for (let k = 0; k < cnt; k++) win.push(v & 7);
      }
      edge.runLen = runLen;
      edge.runKind = runKind;
      edge.gradeMax = gm === 0 ? null : (gm - 1) / 10;
      edge.gradeWin = Uint8Array.from(win);
    }
    edges.push(edge);
  }
  return { tx, ty, edges };
}

/** gzip (magic 1f 8b) → raw bytes; already decompressed data (server sent Content-Encoding) as is. */
export async function gunzipIfNeeded(buf: Uint8Array): Promise<Uint8Array> {
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) return buf;
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([buf as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ---------- encoder (tests only; mirrors pipeline/trailgraph.encode_tile) ---------- */

export function encodeTile(
  tx: number,
  ty: number,
  edges: GraphEdge[],
  fmt = GRAPH_FORMAT,
): Uint8Array {
  const out: number[] = [0x57, 0x52, 0x47, 0x31];
  const vi = (v: number) => {
    if (v < 0 || !Number.isInteger(v)) throw new Error(`varint ${v}`);
    while (v >= 0x80) {
      out.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    out.push(v);
  };
  const zz = (v: number) => (v >= 0 ? v * 2 : -v * 2 - 1);
  [fmt, tx, ty, edges.length].forEach(vi);
  let prev = 0;
  for (const e of [...edges].sort((p, q) => p.id - q.id)) {
    vi(e.id - prev);
    prev = e.id;
    vi(e.a);
    vi(e.b);
    out.push(e.attr);
    [e.comp, Math.round(e.len * 10), e.tf, e.tb, e.up, e.down, e.lon.length].forEach(vi);
    let px = tx * TILE_Q;
    let py = ty * TILE_Q;
    let pz = 0;
    for (let i = 0; i < e.lon.length; i++) {
      vi(zz(e.lon[i] - px));
      vi(zz(e.lat[i] - py));
      vi(zz(e.z[i] - pz));
      px = e.lon[i];
      py = e.lat[i];
      pz = e.z[i];
    }
    if (fmt >= 2) {
      const lens = e.runLen ?? Uint32Array.of(Math.round(e.len * 10));
      const kinds = e.runKind ?? Uint8Array.of(0);
      vi(lens.length);
      for (let i = 0; i < lens.length; i++) {
        vi(lens[i]);
        out.push(kinds[i]);
      }
      vi(e.gradeMax == null ? 0 : Math.round(e.gradeMax * 10) + 1);
      const win = e.gradeWin?.length ? e.gradeWin : Uint8Array.of(0);
      const rle: [number, number][] = [];
      for (const c of win) {
        const last = rle[rle.length - 1];
        if (last && last[1] === c) last[0]++;
        else rle.push([1, c]);
      }
      vi(rle.length);
      for (const [cnt, c] of rle) vi(cnt * 8 + c);
    }
  }
  return new Uint8Array(out);
}
