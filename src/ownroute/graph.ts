/**
 * Routing on the official hiking network (swissTLM3D), loaded tile by tile. Pure logic – the tile
 * loader is injected (worker: fetch + gunzip; tests: in-memory tiles).
 *
 * Safety rules (DECISIONS.md 70): a route consists only of network edges (or parts of them between
 * two snapped points). No straight connectors: if two points are not connected on the network,
 * the result is `unreachable` and nothing is drawn.
 */
import {
  CAT_MASK,
  CAT_UNSIGNED,
  FLAG_KLETTER,
  sacOf,
  visOf,
  TILE_Q,
  QUANT,
  tileKey,
  tileOfQ,
  type DecodedTile,
  type GraphEdge,
} from "./graphcodec";
import { minutesPerKm } from "../logic/hikingtime";
import {
  joinSegs,
  kindRuns,
  partPrefFactor,
  segmentsOfPart,
  type WayPrefs,
  type WaySeg,
} from "./ways";
import { metersPerDeg, type Coord3 } from "./stats";

export interface SnapPoint {
  edge: number;
  /** metres along the edge geometry from node a */
  pos: number;
  lon: number;
  lat: number;
  z: number;
  /** distance from the queried point, metres */
  dist: number;
  comp: number;
  attr: number;
}

/** Part of an edge, walked from `from` to `to` (metres along the edge geometry). */
export interface Piece {
  edge: number;
  from: number;
  to: number;
  attr: number;
}

export interface Leg {
  pieces: Piece[];
  /** geometry of each piece (walking order), joints shared */
  parts: Coord3[][];
  coords: Coord3[];
  /** routing cost in seconds (walking time, with penalties) */
  cost: number;
  /** kind of way, surface, gradient along the leg (graph format 2; "ungeprüft" otherwise) */
  ways?: WaySeg[];
}

export type RouteResult =
  { ok: true; leg: Leg } | { ok: false; reason: "unreachable" | "same-point"; message: string };

export interface RouteOptions extends WayPrefs {
  /** Alpinwanderwege and secured climbing sections cost ×ALPINE_PENALTY (still allowed if needed) */
  avoidAlpine?: boolean;
  /** switch "nicht signalisierte Wege im Planer" off: unsigned edges are not used (Nr. 108) */
  noUnsigned?: boolean;
}

export const ALPINE_PENALTY = 3;
/**
 * Not signed (OSM, DECISIONS Nr. 101): usable, but the signed network wins when it is about as
 * good; a path OSM marks as hard to see costs more again.
 */
export const UNSIGNED_PENALTY = 1.3;
export const FAINT_PENALTY = 1.5;

/** Lowest minutes per km of the Swiss formula (gentle downhill) → admissible A* heuristic. */
export const MIN_PACE_MIN_PER_KM = (() => {
  let m = Infinity;
  for (let s = -4; s <= 4; s += 0.01) m = Math.min(m, minutesPerKm(s));
  return m;
})();

export interface AccessPoint {
  name: string;
  /** index into ACCESS_TYPES */
  type: number;
  lon: number;
  lat: number;
  edge: number;
  frac: number;
  /** distance stop → network, metres */
  dist: number;
  near: string;
  /** car parks: OSM `fee` and `capacity` as tagged (missing = not tagged, Nr. 111) */
  fee?: string;
  capacity?: string;
}

export const ACCESS_TYPES = ["bahn", "bus", "bergbahn", "schiff", "parkplatz"] as const;

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size(): number {
    return this.k.length;
  }
  push(key: number, val: number): void {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  peekKey(): number {
    return this.k[0];
  }
  pop(): [number, number] {
    const k = this.k;
    const v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && k[r] < k[l] ? r : l;
        if (k[c] >= lk) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = lk;
      v[i] = lv;
    }
    return top;
  }
}

interface Came {
  prev: number; // node, or -1 = start point
  edge: number;
  from: number;
  to: number;
}

export class TrailGraph {
  readonly edges = new Map<number, GraphEdge>();
  private cum = new Map<number, Float64Array>();
  private adj = new Map<number, number[]>();
  private nodeQ = new Map<number, [number, number]>();
  private tileEdges = new Map<string, number[]>();
  private loaded = new Set<string>();
  private pending = new Map<string, Promise<void>>();
  private accessByEdge = new Map<number, number[]>();
  access: AccessPoint[] = [];

  constructor(
    private loader: (key: string) => Promise<DecodedTile | null>,
    /** tiles that exist (from index.json); null = try every tile */
    private available: Set<string> | null = null,
  ) {}

  get tilesLoaded(): number {
    return this.loaded.size;
  }

  setAccess(points: AccessPoint[]): void {
    this.access = points;
    this.accessByEdge.clear();
    points.forEach((p, i) => {
      const l = this.accessByEdge.get(p.edge);
      if (l) l.push(i);
      else this.accessByEdge.set(p.edge, [i]);
    });
  }

  addTile(t: DecodedTile): void {
    const key = tileKey(t.tx, t.ty);
    const ids: number[] = [];
    for (const e of t.edges) {
      ids.push(e.id);
      if (this.edges.has(e.id)) continue;
      this.edges.set(e.id, e);
      const n = e.lon.length - 1;
      this.link(e.a, e.id, e.lon[0], e.lat[0]);
      if (e.b !== e.a) this.link(e.b, e.id, e.lon[n], e.lat[n]);
    }
    this.tileEdges.set(key, ids);
    this.loaded.add(key);
  }

  private link(node: number, edge: number, lonQ: number, latQ: number): void {
    const l = this.adj.get(node);
    if (l) l.push(edge);
    else this.adj.set(node, [edge]);
    if (!this.nodeQ.has(node)) this.nodeQ.set(node, [lonQ, latQ]);
  }

  ensureTile(key: string): Promise<void> {
    if (this.loaded.has(key)) return Promise.resolve();
    if (this.available && !this.available.has(key)) {
      this.loaded.add(key);
      this.tileEdges.set(key, []);
      return Promise.resolve();
    }
    let p = this.pending.get(key);
    if (!p) {
      p = this.loader(key)
        .then((t) => {
          if (t) this.addTile(t);
          else {
            this.loaded.add(key);
            this.tileEdges.set(key, []);
          }
        })
        .finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    return p;
  }

  /** Load all tiles of a box (degrees), at most `max` tiles (nearest to the centre first). */
  async ensureBox(w: number, s: number, e: number, n: number, max = 120): Promise<void> {
    const [x0, y0] = tileOfQ(Math.round(w * QUANT), Math.round(s * QUANT));
    const [x1, y1] = tileOfQ(Math.round(e * QUANT), Math.round(n * QUANT));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const keys: [number, string][] = [];
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) keys.push([(x - cx) ** 2 + (y - cy) ** 2, tileKey(x, y)]);
    keys.sort((a, b) => a[0] - b[0]);
    await Promise.all(keys.slice(0, max).map(([, k]) => this.ensureTile(k)));
  }

  private homeKey(node: number): string | null {
    const q = this.nodeQ.get(node);
    if (!q) return null;
    const [tx, ty] = tileOfQ(q[0], q[1]);
    return tileKey(tx, ty);
  }

  /** all edges of a node are known once its own tile is loaded */
  private async ensureNode(node: number): Promise<void> {
    const k = this.homeKey(node);
    if (k && !this.loaded.has(k)) await this.ensureTile(k);
  }

  /** cumulative metres along the edge geometry */
  cumOf(e: GraphEdge): Float64Array {
    let c = this.cum.get(e.id);
    if (!c) {
      const { kx, ky } = metersPerDeg(e.lat[0] / QUANT);
      c = new Float64Array(e.lon.length);
      for (let i = 1; i < e.lon.length; i++)
        c[i] =
          c[i - 1] +
          Math.hypot(
            ((e.lon[i] - e.lon[i - 1]) / QUANT) * kx,
            ((e.lat[i] - e.lat[i - 1]) / QUANT) * ky,
          );
      this.cum.set(e.id, c);
    }
    return c;
  }

  totalOf(e: GraphEdge): number {
    const c = this.cumOf(e);
    return c[c.length - 1];
  }

  pointAt(e: GraphEdge, pos: number): Coord3 {
    const c = this.cumOf(e);
    const n = c.length;
    if (pos <= 0) return [e.lon[0] / QUANT, e.lat[0] / QUANT, e.z[0] / 10];
    if (pos >= c[n - 1]) return [e.lon[n - 1] / QUANT, e.lat[n - 1] / QUANT, e.z[n - 1] / 10];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (c[m] <= pos) lo = m;
      else hi = m;
    }
    const t = (pos - c[lo]) / (c[hi] - c[lo] || 1);
    return [
      (e.lon[lo] + t * (e.lon[hi] - e.lon[lo])) / QUANT,
      (e.lat[lo] + t * (e.lat[hi] - e.lat[lo])) / QUANT,
      (e.z[lo] + t * (e.z[hi] - e.z[lo])) / 10,
    ];
  }

  /** Geometry of an edge part in walking order (from → to), endpoints interpolated. */
  slice(e: GraphEdge, from: number, to: number): Coord3[] {
    const c = this.cumOf(e);
    const out: Coord3[] = [this.pointAt(e, from)];
    if (from < to) {
      for (let i = 0; i < c.length; i++)
        if (c[i] > from && c[i] < to) out.push([e.lon[i] / QUANT, e.lat[i] / QUANT, e.z[i] / 10]);
    } else {
      for (let i = c.length - 1; i >= 0; i--)
        if (c[i] < from && c[i] > to) out.push([e.lon[i] / QUANT, e.lat[i] / QUANT, e.z[i] / 10]);
    }
    out.push(this.pointAt(e, to));
    return out;
  }

  /** Nearest point of the network within `maxM` metres, or null (`signedOnly`: signed edges only). */
  async snap(
    lon: number,
    lat: number,
    maxM: number,
    signedOnly = false,
  ): Promise<SnapPoint | null> {
    const { kx, ky } = metersPerDeg(lat);
    const dl = maxM / kx;
    const db = maxM / ky;
    await this.ensureBox(lon - dl, lat - db, lon + dl, lat + db);
    const [x0, y0] = tileOfQ(Math.round((lon - dl) * QUANT), Math.round((lat - db) * QUANT));
    const [x1, y1] = tileOfQ(Math.round((lon + dl) * QUANT), Math.round((lat + db) * QUANT));
    const seen = new Set<number>();
    let best: { d2: number; e: GraphEdge; i: number; t: number } | null = null;
    const lim2 = maxM * maxM;
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (const id of this.tileEdges.get(tileKey(x, y)) ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          const e = this.edges.get(id)!;
          if (signedOnly && (e.attr & CAT_MASK) === CAT_UNSIGNED) continue;
          for (let i = 0; i < e.lon.length - 1; i++) {
            const ax = (e.lon[i] / QUANT - lon) * kx;
            const ay = (e.lat[i] / QUANT - lat) * ky;
            const bx = (e.lon[i + 1] / QUANT - lon) * kx;
            const by = (e.lat[i + 1] / QUANT - lat) * ky;
            const dx = bx - ax;
            const dy = by - ay;
            const L2 = dx * dx + dy * dy;
            const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
            const qx = ax + t * dx;
            const qy = ay + t * dy;
            const d2 = qx * qx + qy * qy;
            if (d2 <= lim2 && (!best || d2 < best.d2)) best = { d2, e, i, t };
          }
        }
    if (!best) return null;
    const c = this.cumOf(best.e);
    const pos = c[best.i] + best.t * (c[best.i + 1] - c[best.i]);
    const [plon, plat, pz] = this.pointAt(best.e, pos);
    return {
      edge: best.e.id,
      pos,
      lon: plon,
      lat: plat,
      z: pz,
      dist: Math.sqrt(best.d2),
      comp: best.e.comp,
      attr: best.e.attr,
    };
  }

  /**
   * Network edge under each point of a line (route band, DECISIONS Nr. 111): nearest edge within
   * `maxM`, its id, the fraction along it (0 = node a) and the kind byte there; -1 = none. The
   * previous point's edge is kept while it stays within `keepM` (no jumping between parallel
   * ways). Loads the tiles along the line (at most `maxTiles`).
   */
  async along(
    lon: ArrayLike<number>,
    lat: ArrayLike<number>,
    maxM: number,
    keepM = Math.min(5, maxM),
    maxTiles = 160,
  ): Promise<{ edge: number[]; frac: number[]; kind: number[]; attr: number[] }> {
    const n = Math.min(lon.length, lat.length);
    const keys = new Set<string>();
    for (let i = 0; i < n; i++) {
      const { kx, ky } = metersPerDeg(lat[i]);
      for (const [dx, dy] of [
        [-1, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
      ]) {
        const [tx, ty] = tileOfQ(
          Math.round((lon[i] + (dx * maxM) / kx) * QUANT),
          Math.round((lat[i] + (dy * maxM) / ky) * QUANT),
        );
        keys.add(tileKey(tx, ty));
      }
    }
    await Promise.all([...keys].slice(0, maxTiles).map((k) => this.ensureTile(k)));
    const out = {
      edge: [] as number[],
      frac: [] as number[],
      kind: [] as number[],
      attr: [] as number[],
    };
    let prev: GraphEdge | null = null;
    for (let i = 0; i < n; i++) {
      let hit: { d2: number; e: GraphEdge; pos: number } | null = prev
        ? this.onEdge(prev, lon[i], lat[i], keepM)
        : null;
      if (!hit) {
        const [x0, y0] = tileOfQ(Math.round(lon[i] * QUANT), Math.round(lat[i] * QUANT));
        let best: { d2: number; e: GraphEdge; pos: number } | null = null;
        for (let x = x0 - 1; x <= x0 + 1; x++)
          for (let y = y0 - 1; y <= y0 + 1; y++)
            for (const id of this.tileEdges.get(tileKey(x, y)) ?? []) {
              const e = this.edges.get(id)!;
              const h = this.onEdge(e, lon[i], lat[i], maxM);
              if (h && (!best || h.d2 < best.d2)) best = h;
            }
        hit = best;
      }
      if (!hit) {
        prev = null;
        out.edge.push(-1);
        out.frac.push(0);
        out.kind.push(-1);
        out.attr.push(0);
        continue;
      }
      prev = hit.e;
      const L = this.totalOf(hit.e) || 1;
      const f = Math.max(0, Math.min(1, hit.pos / L));
      let kind = 0;
      for (const r of kindRuns(hit.e))
        if (f <= r.f1) {
          kind = r.v;
          break;
        }
      out.edge.push(hit.e.id);
      out.frac.push(f);
      out.kind.push(kind);
      out.attr.push(hit.e.attr);
    }
    return out;
  }

  /** nearest point of edge `e` to (lon, lat) when within `maxM`: squared distance, metres along */
  private onEdge(
    e: GraphEdge,
    lon: number,
    lat: number,
    maxM: number,
  ): { d2: number; e: GraphEdge; pos: number } | null {
    const { kx, ky } = metersPerDeg(lat);
    const lim2 = maxM * maxM;
    let best: { d2: number; i: number; t: number } | null = null;
    for (let i = 0; i < e.lon.length - 1; i++) {
      const ax = (e.lon[i] / QUANT - lon) * kx;
      const ay = (e.lat[i] / QUANT - lat) * ky;
      const bx = (e.lon[i + 1] / QUANT - lon) * kx;
      const by = (e.lat[i + 1] / QUANT - lat) * ky;
      // quick reject: both ends far on the same side
      if ((ax > maxM && bx > maxM) || (ax < -maxM && bx < -maxM)) continue;
      if ((ay > maxM && by > maxM) || (ay < -maxM && by < -maxM)) continue;
      const dx = bx - ax;
      const dy = by - ay;
      const L2 = dx * dx + dy * dy;
      const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
      const qx = ax + t * dx;
      const qy = ay + t * dy;
      const d2 = qx * qx + qy * qy;
      if (d2 <= lim2 && (!best || d2 < best.d2)) best = { d2, i, t };
    }
    if (!best) return null;
    const c = this.cumOf(e);
    return { d2: best.d2, e, pos: c[best.i] + best.t * (c[best.i + 1] - c[best.i]) };
  }

  private penalty(e: GraphEdge, o: RouteOptions): number {
    const cat = e.attr & CAT_MASK;
    let f = 1;
    if (cat === CAT_UNSIGNED) {
      if (o.noUnsigned) return Infinity;
      f = UNSIGNED_PENALTY;
      if (visOf(e.attr) === 3) f *= FAINT_PENALTY;
    }
    if (o.avoidAlpine && (cat === 2 || e.attr & FLAG_KLETTER || sacOf(e.attr) >= 4))
      f *= ALPINE_PENALTY;
    return f;
  }

  /** cost (s) of walking an edge part from → to */
  partCost(e: GraphEdge, from: number, to: number, o: RouteOptions): number {
    const L = this.totalOf(e) || 1;
    const t = to >= from ? (e.tf * (to - from)) / L : (e.tb * (from - to)) / L;
    const pref =
      o.avoidHard || o.avoidRoads
        ? partPrefFactor(e, Math.min(from, to) / L, Math.max(from, to) / L, o)
        : 1;
    return t * this.penalty(e, o) * pref;
  }

  private heuristic(lonQ: number, latQ: number, t: SnapPoint): number {
    const { kx, ky } = metersPerDeg(t.lat);
    const m = Math.hypot((lonQ / QUANT - t.lon) * kx, (latQ / QUANT - t.lat) * ky);
    return (m / 1000) * MIN_PACE_MIN_PER_KM * 60 * 0.9;
  }

  /** A* from s to t over the network (cost = walking time). */
  async route(s: SnapPoint, t: SnapPoint, o: RouteOptions = {}): Promise<RouteResult> {
    if (s.edge === t.edge && Math.abs(s.pos - t.pos) < 1)
      return { ok: false, reason: "same-point", message: "Start und Ziel liegen am selben Punkt." };
    if (s.comp !== t.comp)
      return {
        ok: false,
        reason: "unreachable",
        message:
          "Diese beiden Punkte sind im Wegnetz (signalisierte Wege swissTLM3D und erfasste Wege aus OpenStreetMap) nicht verbunden. Es wird keine Verbindung gezeichnet.",
      };
    // tiles between the points in one go (the search loads more on demand)
    const pad = 0.03;
    await this.ensureBox(
      Math.min(s.lon, t.lon) - pad,
      Math.min(s.lat, t.lat) - pad,
      Math.max(s.lon, t.lon) + pad,
      Math.max(s.lat, t.lat) + pad,
    );
    const es = this.edges.get(s.edge)!;
    const et = this.edges.get(t.edge)!;
    const Ls = this.totalOf(es);
    const Lt = this.totalOf(et);
    const g = new Map<number, number>();
    const came = new Map<number, Came>();
    const closed = new Set<number>();
    const heap = new Heap();
    let best = Infinity;
    let bestEnd: Came | null = null; // last piece into the target point
    if (s.edge === t.edge && Number.isFinite(this.partCost(es, s.pos, t.pos, o))) {
      best = this.partCost(es, s.pos, t.pos, o);
      bestEnd = { prev: -1, edge: es.id, from: s.pos, to: t.pos };
    }
    const seed = (node: number, to: number) => {
      const c = this.partCost(es, s.pos, to, o);
      if (c < (g.get(node) ?? Infinity)) {
        g.set(node, c);
        came.set(node, { prev: -1, edge: es.id, from: s.pos, to });
        const q = this.nodeQ.get(node)!;
        heap.push(c + this.heuristic(q[0], q[1], t), node);
      }
    };
    seed(es.a, 0);
    seed(es.b, Ls);
    while (heap.size) {
      if (heap.peekKey() >= best) break;
      const [, n] = heap.pop();
      if (closed.has(n)) continue;
      closed.add(n);
      await this.ensureNode(n);
      const gn = g.get(n)!;
      if (n === et.a) {
        const c = gn + this.partCost(et, 0, t.pos, o);
        if (c < best) {
          best = c;
          bestEnd = { prev: n, edge: et.id, from: 0, to: t.pos };
        }
      }
      if (n === et.b) {
        const c = gn + this.partCost(et, Lt, t.pos, o);
        if (c < best) {
          best = c;
          bestEnd = { prev: n, edge: et.id, from: Lt, to: t.pos };
        }
      }
      for (const id of this.adj.get(n) ?? []) {
        const e = this.edges.get(id)!;
        if (e.a === e.b) continue;
        const fwd = e.a === n;
        const m = fwd ? e.b : e.a;
        if (closed.has(m)) continue;
        const L = this.totalOf(e);
        const c = gn + this.partCost(e, fwd ? 0 : L, fwd ? L : 0, o);
        if (c < (g.get(m) ?? Infinity)) {
          g.set(m, c);
          came.set(m, { prev: n, edge: id, from: fwd ? 0 : L, to: fwd ? L : 0 });
          const q = this.nodeQ.get(m)!;
          heap.push(c + this.heuristic(q[0], q[1], t), m);
        }
      }
    }
    if (!bestEnd)
      return {
        ok: false,
        reason: "unreachable",
        message:
          "Kein Weg im signalisierten Wanderwegnetz gefunden. Es wird keine Verbindung gezeichnet.",
      };
    const pieces: Piece[] = [];
    let cur: Came | undefined = bestEnd;
    while (cur) {
      pieces.push({
        edge: cur.edge,
        from: cur.from,
        to: cur.to,
        attr: this.edges.get(cur.edge)!.attr,
      });
      cur = cur.prev >= 0 ? came.get(cur.prev) : undefined;
    }
    pieces.reverse();
    return { ok: true, leg: this.legOf(pieces, best) };
  }

  /** Coordinates of a chain of pieces (zero-length pieces dropped, joints not duplicated). */
  legOf(pieces: Piece[], cost: number): Leg {
    const kept = pieces.filter((p) => Math.abs(p.to - p.from) > 0.01);
    const coords: Coord3[] = [];
    const parts: Coord3[][] = [];
    const segs: WaySeg[][] = [];
    for (const p of kept) {
      const e = this.edges.get(p.edge)!;
      const part = this.slice(e, p.from, p.to);
      parts.push(part);
      coords.push(...(coords.length ? part.slice(1) : part));
      segs.push(segmentsOfPart(e, p.from, p.to, this.totalOf(e)));
    }
    if (!coords.length && pieces.length) {
      const p = pieces[0];
      const pt = this.pointAt(this.edges.get(p.edge)!, p.from);
      coords.push(pt, pt);
    }
    return { pieces: kept, parts, coords, cost, ways: joinSegs(segs) };
  }

  /**
   * One-to-many Dijkstra from a target point over the network: the best path between the target
   * and every access point (stop, station, mountain railway, car park) within the limits.
   * dir "up": paths access → target (walking towards the target); "down": target → access.
   */
  async accessPaths(
    t: SnapPoint,
    dir: "up" | "down",
    o: RouteOptions & { maxCostS?: number; maxLenM?: number; limit?: number } = {},
  ): Promise<{ access: number; cost: number; leg: Leg }[]> {
    const maxCost = o.maxCostS ?? 6 * 3600;
    const maxLen = o.maxLenM ?? 20_000;
    const { kx, ky } = metersPerDeg(t.lat);
    const r = Math.min(maxLen, 15_000);
    await this.ensureBox(t.lon - r / kx, t.lat - r / ky, t.lon + r / kx, t.lat + r / ky, 80);
    const et = this.edges.get(t.edge)!;
    const Lt = this.totalOf(et);
    const g = new Map<number, number>();
    const len = new Map<number, number>();
    const came = new Map<number, Came>(); // piece walked between node and its parent (walk order)
    const closed = new Set<number>();
    const heap = new Heap();
    // cost of walking between node and target point, in walking direction
    const toward = (e: GraphEdge, nodePos: number, ptPos: number) =>
      dir === "up" ? this.partCost(e, nodePos, ptPos, o) : this.partCost(e, ptPos, nodePos, o);
    const seed = (node: number, nodePos: number) => {
      const c = toward(et, nodePos, t.pos);
      if (c < (g.get(node) ?? Infinity)) {
        g.set(node, c);
        len.set(node, Math.abs(nodePos - t.pos));
        came.set(node, {
          prev: -1,
          edge: et.id,
          from: dir === "up" ? nodePos : t.pos,
          to: dir === "up" ? t.pos : nodePos,
        });
        heap.push(c, node);
      }
    };
    seed(et.a, 0);
    seed(et.b, Lt);
    while (heap.size) {
      const [gn, n] = heap.pop();
      if (closed.has(n)) continue;
      closed.add(n);
      if (gn > maxCost || (len.get(n) ?? 0) > maxLen) continue;
      await this.ensureNode(n);
      for (const id of this.adj.get(n) ?? []) {
        const e = this.edges.get(id)!;
        if (e.a === e.b) continue;
        const nAtA = e.a === n;
        const m = nAtA ? e.b : e.a;
        if (closed.has(m)) continue;
        const L = this.totalOf(e);
        const posN = nAtA ? 0 : L;
        const posM = nAtA ? L : 0;
        const c = gn + toward(e, posM, posN);
        if (c < (g.get(m) ?? Infinity)) {
          g.set(m, c);
          len.set(m, (len.get(n) ?? 0) + L);
          came.set(m, {
            prev: n,
            edge: id,
            from: dir === "up" ? posM : posN,
            to: dir === "up" ? posN : posM,
          });
          heap.push(c, m);
        }
      }
    }
    // each access point: via node a or node b of its edge (or directly on the target edge)
    const chain = (node: number): Piece[] => {
      const ps: Piece[] = [];
      let cur = came.get(node);
      while (cur) {
        ps.push({
          edge: cur.edge,
          from: cur.from,
          to: cur.to,
          attr: this.edges.get(cur.edge)!.attr,
        });
        cur = cur.prev >= 0 ? came.get(cur.prev) : undefined;
      }
      // came pieces run node → … → target for "up" (walk order from the node), reversed for "down"
      return dir === "up" ? ps : ps.reverse();
    };
    const found: { ai: number; cost: number; node: number; own: Piece }[] = [];
    for (const [edgeId, list] of this.accessByEdge) {
      const e = this.edges.get(edgeId);
      if (!e) continue;
      const L = this.totalOf(e);
      for (const ai of list) {
        const pos = this.access[ai].frac * L;
        let best: { ai: number; cost: number; node: number; own: Piece } | null = null;
        if (edgeId === t.edge) {
          const own: Piece =
            dir === "up"
              ? { edge: edgeId, from: pos, to: t.pos, attr: e.attr }
              : { edge: edgeId, from: t.pos, to: pos, attr: e.attr };
          best = { ai, cost: this.partCost(e, own.from, own.to, o), node: -1, own };
        }
        for (const [node, npos] of [
          [e.a, 0],
          [e.b, L],
        ] as const) {
          if (!closed.has(node)) continue;
          const gn = g.get(node)!;
          if (gn > maxCost) continue;
          const own: Piece =
            dir === "up"
              ? { edge: edgeId, from: pos, to: npos, attr: e.attr }
              : { edge: edgeId, from: npos, to: pos, attr: e.attr };
          const c = gn + this.partCost(e, own.from, own.to, o);
          if (!best || c < best.cost) best = { ai, cost: c, node, own };
        }
        if (best && best.cost <= maxCost) found.push(best);
      }
    }
    found.sort((a, b) => a.cost - b.cost);
    return found.slice(0, o.limit ?? 250).map((f) => {
      const pieces =
        f.node < 0 ? [f.own] : dir === "up" ? [f.own, ...chain(f.node)] : [...chain(f.node), f.own];
      return { access: f.ai, cost: f.cost, leg: this.legOf(pieces, f.cost) };
    });
  }
}

/** shared walked length (m) of two piece lists (same edge, overlapping intervals) */
export function sharedLength(a: Piece[], b: Piece[]): number {
  const byEdge = new Map<number, [number, number][]>();
  for (const p of a) {
    const iv: [number, number] = [Math.min(p.from, p.to), Math.max(p.from, p.to)];
    const l = byEdge.get(p.edge);
    if (l) l.push(iv);
    else byEdge.set(p.edge, [iv]);
  }
  let s = 0;
  for (const p of b) {
    const lo = Math.min(p.from, p.to);
    const hi = Math.max(p.from, p.to);
    for (const [x, y] of byEdge.get(p.edge) ?? [])
      s += Math.max(0, Math.min(hi, y) - Math.max(lo, x));
  }
  return s;
}

export const piecesLength = (ps: Piece[]): number =>
  ps.reduce((s, p) => s + Math.abs(p.to - p.from), 0);

/**
 * Pieces drawn once: intervals on the same edge merged (there-and-back and shared stretches of
 * different legs appear a single time).
 */
export function mergePieces(ps: Piece[]): Piece[] {
  const byEdge = new Map<number, Piece[]>();
  for (const p of ps) {
    const n = { ...p, from: Math.min(p.from, p.to), to: Math.max(p.from, p.to) };
    const l = byEdge.get(p.edge);
    if (l) l.push(n);
    else byEdge.set(p.edge, [n]);
  }
  const out: Piece[] = [];
  for (const l of byEdge.values()) {
    l.sort((x, y) => x.from - y.from);
    let cur = l[0];
    for (const p of l.slice(1)) {
      if (p.from <= cur.to + 0.01) cur = { ...cur, to: Math.max(cur.to, p.to) };
      else {
        out.push(cur);
        cur = p;
      }
    }
    out.push(cur);
  }
  return out;
}

export { TILE_Q };

/**
 * Geometry drawn once: walk the parts in order and leave out what an earlier part already covered
 * on the same edge (way back on the same path, a second leg sharing stretches). Positions along
 * the edge are mapped proportionally onto each part's own coordinates.
 */
export function drawOnce(
  pieces: Piece[],
  parts: Coord3[][],
): { cat: number; coords: [number, number][] }[] {
  const covered = new Map<number, [number, number][]>();
  const out: { cat: number; coords: [number, number][] }[] = [];
  pieces.forEach((p, k) => {
    const coords = parts[k];
    if (!coords || coords.length < 2) return;
    const lo = Math.min(p.from, p.to);
    const hi = Math.max(p.from, p.to);
    // remaining intervals = [lo, hi] minus covered
    let rest: [number, number][] = [[lo, hi]];
    for (const [a, b] of covered.get(p.edge) ?? [])
      rest = rest.flatMap(([x, y]) => {
        if (b <= x || a >= y) return [[x, y] as [number, number]];
        const r: [number, number][] = [];
        if (a > x) r.push([x, a]);
        if (b < y) r.push([b, y]);
        return r;
      });
    const l = covered.get(p.edge) ?? [];
    l.push([lo, hi]);
    covered.set(p.edge, l);
    rest = rest.filter(([x, y]) => y - x > 0.5);
    if (!rest.length) return;
    // edge position of each coordinate (proportional along the part)
    const cum = [0];
    for (let i = 1; i < coords.length; i++) {
      const { kx, ky } = metersPerDeg(coords[i][1]);
      cum.push(
        cum[i - 1] +
          Math.hypot(
            (coords[i][0] - coords[i - 1][0]) * kx,
            (coords[i][1] - coords[i - 1][1]) * ky,
          ),
      );
    }
    const total = cum[cum.length - 1] || 1;
    const posOf = (i: number) => p.from + ((p.to - p.from) * cum[i]) / total;
    const at = (pos: number): [number, number] => {
      const f = Math.max(0, Math.min(1, (pos - p.from) / (p.to - p.from || 1))) * total;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < f) i++;
      const t = (f - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [
        coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]),
        coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1]),
      ];
    };
    for (const [x, y] of rest) {
      const line: [number, number][] = [];
      const fwd = p.to >= p.from;
      const s0 = fwd ? x : y;
      const s1 = fwd ? y : x;
      line.push(at(s0));
      for (let i = 1; i < coords.length - 1; i++) {
        const q = posOf(i);
        if (q > x && q < y) line.push([coords[i][0], coords[i][1]]);
      }
      line.push(at(s1));
      out.push({ cat: p.attr & CAT_MASK, coords: line });
    }
  });
  return out;
}
