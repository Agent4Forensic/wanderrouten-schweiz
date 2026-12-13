/**
 * Minimal Mapbox Vector Tile reader (spec 2.1) for the 3D trees: only the layers asked for, only
 * what the tree mask needs (properties and geometry as rings/lines in tile coordinates). The map
 * itself reads tiles with MapLibre; this reader lets the trees prepare tiles ahead of the map from
 * the local tile store (DECISIONS Nr. 97), without a new dependency.
 */

export interface MvtFeature {
  /** 1 point, 2 line, 3 polygon */
  type: number;
  properties: Record<string, string | number | boolean>;
  /** rings (polygon), lines or point groups in tile coordinates 0…extent */
  geometry: { x: number; y: number }[][];
  extent: number;
}

class Reader {
  pos = 0;
  readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  varint(): number {
    let r = 0;
    let shift = 0;
    let b: number;
    do {
      b = this.buf[this.pos++];
      // beyond 2^53 precision is lost; vector tiles stay far below
      r += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80 && shift < 70);
    return r;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`MVT: wire type ${wire}`);
  }
  bytes(): Uint8Array {
    const n = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }
  packed(): number[] {
    const end = this.varint() + this.pos;
    const out: number[] = [];
    while (this.pos < end) out.push(this.varint());
    return out;
  }
}

const utf8 = new TextDecoder();

function readValue(buf: Uint8Array): string | number | boolean {
  const r = new Reader(buf);
  let v: string | number | boolean = "";
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  while (r.pos < buf.length) {
    const tag = r.varint();
    const field = tag >> 3;
    const wire = tag & 7;
    if (field === 1) v = utf8.decode(r.bytes());
    else if (field === 2) {
      v = dv.getFloat32(r.pos, true);
      r.pos += 4;
    } else if (field === 3) {
      v = dv.getFloat64(r.pos, true);
      r.pos += 8;
    } else if (field === 4 || field === 5) v = r.varint();
    else if (field === 6) {
      const n = r.varint();
      v = n % 2 ? -(n + 1) / 2 : n / 2;
    } else if (field === 7) v = r.varint() !== 0;
    else r.skip(wire);
  }
  return v;
}

function decodeGeometry(cmds: number[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  let x = 0;
  let y = 0;
  let cur: { x: number; y: number }[] | null = null;
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i++];
    const id = c & 7;
    const count = c >> 3;
    if (id === 7) {
      if (cur && cur.length) cur.push({ ...cur[0] });
      continue;
    }
    for (let k = 0; k < count; k++) {
      const dx = cmds[i++];
      const dy = cmds[i++];
      x += dx & 1 ? -(dx + 1) / 2 : dx / 2;
      y += dy & 1 ? -(dy + 1) / 2 : dy / 2;
      if (id === 1) {
        cur = [];
        out.push(cur);
      }
      cur!.push({ x, y });
    }
  }
  return out;
}

/** Features of the named layers of a vector tile (bytes, not gzipped). */
export function readMvt(data: Uint8Array, layers: readonly string[]): Record<string, MvtFeature[]> {
  const out: Record<string, MvtFeature[]> = {};
  for (const l of layers) out[l] = [];
  const r = new Reader(data);
  while (r.pos < data.length) {
    const tag = r.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) {
      r.skip(tag & 7);
      continue;
    }
    const lb = r.bytes();
    const lr = new Reader(lb);
    let name = "";
    let extent = 4096;
    const keys: string[] = [];
    const values: (string | number | boolean)[] = [];
    const feats: Uint8Array[] = [];
    while (lr.pos < lb.length) {
      const t = lr.varint();
      const f = t >> 3;
      if (f === 1) name = utf8.decode(lr.bytes());
      else if (f === 2) feats.push(lr.bytes());
      else if (f === 3) keys.push(utf8.decode(lr.bytes()));
      else if (f === 4) values.push(readValue(lr.bytes()));
      else if (f === 5) extent = lr.varint();
      else lr.skip(t & 7);
    }
    const list = out[name];
    if (!list) continue;
    for (const fb of feats) {
      const fr = new Reader(fb);
      let type = 0;
      let tags: number[] = [];
      let geom: number[] = [];
      while (fr.pos < fb.length) {
        const t = fr.varint();
        const f = t >> 3;
        if (f === 2) tags = fr.packed();
        else if (f === 3) type = fr.varint();
        else if (f === 4) geom = fr.packed();
        else fr.skip(t & 7);
      }
      const properties: Record<string, string | number | boolean> = {};
      for (let i = 0; i + 1 < tags.length; i += 2) properties[keys[tags[i]]] = values[tags[i + 1]];
      list.push({ type, properties, geometry: decodeGeometry(geom), extent });
    }
  }
  return out;
}

/** gzip magic → inflate (the tile store may hand out compressed bytes) */
export async function gunzipMaybe(buf: ArrayBuffer): Promise<Uint8Array> {
  const u = new Uint8Array(buf);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return u;
  const ds = new DecompressionStream("gzip");
  const out = await new Response(new Blob([u]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
