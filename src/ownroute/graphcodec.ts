/**
 * Decoder for the routable hiking-network tiles written by pipeline/trailgraph.py
 * (`data/trailgraph/t/<x>_<y>.bin.gz`). Layout (see `encode_tile` there): "WRG1", then unsigned
 * LEB128 varints; signed values zigzag-encoded; coordinates in 1e-6°, heights in decimetres.
 */

export const GRAPH_FORMAT = 1;
export const QUANT = 1_000_000;
export const TILE_Q = 100_000; // 0.1° in 1e-6° units

/** attribute byte: bits 0–1 category, bit 2 "Gesicherte Kletterpartie" */
export const CAT_MASK = 3;
export const FLAG_KLETTER = 4;
export const CATEGORY_KEYS = ["wanderweg", "bergwanderweg", "alpinwanderweg"] as const;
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
  if (fmt !== GRAPH_FORMAT) throw new Error(`Kachelformat ${fmt} unbekannt`);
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
    edges.push({ id, a, b, attr, comp, len, tf, tb, up, down, lon, lat, z });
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

export function encodeTile(tx: number, ty: number, edges: GraphEdge[]): Uint8Array {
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
  [GRAPH_FORMAT, tx, ty, edges.length].forEach(vi);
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
  }
  return new Uint8Array(out);
}
