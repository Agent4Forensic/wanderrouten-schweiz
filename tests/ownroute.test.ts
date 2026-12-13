import { describe, expect, it } from "vitest";
import {
  decodeTile,
  encodeTile,
  gunzipIfNeeded,
  QUANT,
  tileKey,
  type DecodedTile,
  type GraphEdge,
} from "../src/ownroute/graphcodec";
import {
  drawOnce,
  mergePieces,
  sharedLength,
  TrailGraph,
  type AccessPoint,
  type Piece,
} from "../src/ownroute/graph";
import { chooseOptions, scoreOf, type Candidate } from "../src/ownroute/options";
import { ascentDescent, figuresOf, profileOf, reversedProfile } from "../src/ownroute/stats";
import { fitCamera } from "../src/ownroute/fit";
import { buildIndex, lv95ToWgs, parseCoordinates, searchTargets } from "../src/ownroute/search";

/* ---------- synthetic network ----------
 * grid in 1e-6° around 46.50 N / 8.00 E; 0.001° lat ≈ 111 m, 0.001° lon ≈ 76.5 m
 *
 *   n0 ──e0── n1 ──e1── n2
 *              │          │
 *              e2         e3 (alpine, short)
 *              │          │
 *             n3 ──e4──  n4         n5 ──e5── n6   (separate component)
 */
const LON0 = 8_000_000;
const LAT0 = 46_500_000;
let nextId = 0;
function edge(
  a: number,
  b: number,
  pts: [number, number, number][],
  attr = 0,
  comp = 0,
  tf?: number,
  tb?: number,
): GraphEdge {
  const lon = Int32Array.from(pts.map((p) => LON0 + p[0] * 1000));
  const lat = Int32Array.from(pts.map((p) => LAT0 + p[1] * 1000));
  const z = Int32Array.from(pts.map((p) => p[2] * 10));
  let len = 0;
  for (let i = 1; i < pts.length; i++)
    len += Math.hypot((pts[i][0] - pts[i - 1][0]) * 76.5, (pts[i][1] - pts[i - 1][1]) * 111.2);
  const t = Math.round(len * 0.86); // ~4.2 km/h
  return {
    id: nextId++,
    a,
    b,
    attr,
    comp,
    len,
    tf: tf ?? t,
    tb: tb ?? t,
    up: 0,
    down: 0,
    lon,
    lat,
    z,
  };
}
// coordinates in 0.001° steps (x east, y north), z metres
const E = [
  edge(0, 1, [
    [0, 10, 1000],
    [10, 10, 1000],
  ]),
  edge(1, 2, [
    [10, 10, 1000],
    [20, 10, 1000],
  ]),
  edge(1, 3, [
    [10, 10, 1000],
    [10, 0, 1000],
  ]),
  edge(
    2,
    4,
    [
      [20, 10, 1000],
      [20, 0, 1000],
    ],
    2,
  ), // alpine
  edge(3, 4, [
    [10, 0, 1000],
    [20, 0, 1000],
  ]),
  edge(
    5,
    6,
    [
      [40, 0, 1000],
      [50, 0, 1000],
    ],
    0,
    1,
  ),
];

function memGraph(edges: GraphEdge[] = E): { g: TrailGraph; loads: string[] } {
  // all in one tile (0.05° wide) – round-trip through the binary format
  const tx = Math.floor(LON0 / 100_000);
  const ty = Math.floor(LAT0 / 100_000);
  const bin = encodeTile(tx, ty, edges);
  const loads: string[] = [];
  const g = new TrailGraph(async (key) => {
    loads.push(key);
    return key === tileKey(tx, ty) ? decodeTile(bin) : null;
  });
  return { g, loads };
}

const lonOf = (x: number) => (LON0 + x * 1000) / QUANT;
const latOf = (y: number) => (LAT0 + y * 1000) / QUANT;

describe("tile codec", () => {
  it("round-trips edges exactly (ids, nodes, attributes, geometry)", () => {
    const tile = decodeTile(encodeTile(80, 465, E));
    expect(tile.tx).toBe(80);
    expect(tile.edges).toHaveLength(E.length);
    const e = tile.edges[3];
    expect([e.id, e.a, e.b, e.attr]).toEqual([E[3].id, 2, 4, 2]);
    expect([...e.lon]).toEqual([...E[3].lon]);
    expect([...e.z]).toEqual([...E[3].z]);
    expect(e.len).toBeCloseTo(E[3].len, 1);
  });
  it("rejects foreign data and decompresses gzip", async () => {
    expect(() => decodeTile(new Uint8Array([1, 2, 3, 4]))).toThrow();
    const raw = encodeTile(1, 2, E.slice(0, 1));
    const gz = new Uint8Array(
      await new Response(
        new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream("gzip")),
      ).arrayBuffer(),
    );
    expect(decodeTile(await gunzipIfNeeded(gz)).edges[0].id).toBe(E[0].id);
    expect(await gunzipIfNeeded(raw)).toBe(raw);
  });
});

describe("snapping", () => {
  it("snaps to the nearest edge point and reports the distance", async () => {
    const { g } = memGraph();
    // 0.0005° north of edge e0 (≈ 55 m)
    const s = await g.snap(lonOf(5), latOf(10.5), 150);
    expect(s?.edge).toBe(E[0].id);
    expect(s!.dist).toBeGreaterThan(50);
    expect(s!.dist).toBeLessThan(60);
    expect(s!.lat).toBeCloseTo(latOf(10), 6);
  });
  it("refuses points too far from any trail", async () => {
    const { g } = memGraph();
    expect(await g.snap(lonOf(5), latOf(20), 150)).toBeNull();
  });
});

describe("A* routing", () => {
  it("finds the shortest walking-time path and stays on network edges", async () => {
    const { g } = memGraph();
    const a = (await g.snap(lonOf(2), latOf(10), 50))!;
    const b = (await g.snap(lonOf(15), latOf(0), 50))!;
    const r = await g.route(a, b);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // e0 → e2 → e4 (not via e1/e3)
    expect(r.leg.pieces.map((p) => p.edge)).toEqual([E[0].id, E[2].id, E[4].id]);
    // every coordinate lies on an edge: no straight connector between distant points
    for (let i = 1; i < r.leg.coords.length; i++) {
      const [x0, y0] = r.leg.coords[i - 1];
      const [x1, y1] = r.leg.coords[i];
      expect(x0 === x1 || y0 === y1 || Math.abs(x0 - x1) < 1e-9).toBe(true);
    }
  });
  it("avoids alpine edges when asked (still allowed when needed)", async () => {
    const { g } = memGraph();
    const a = (await g.snap(lonOf(19), latOf(10), 50))!;
    const b = (await g.snap(lonOf(19), latOf(0), 50))!;
    const direct = await g.route(a, b);
    expect(direct.ok && direct.leg.pieces.some((p) => p.edge === E[3].id)).toBe(true);
    const avoid = await g.route(a, b, { avoidAlpine: true });
    expect(avoid.ok && avoid.leg.pieces.some((p) => p.edge === E[3].id)).toBe(false);
  });
  it("returns unreachable for points in different components – nothing to draw", async () => {
    const { g } = memGraph();
    const a = (await g.snap(lonOf(2), latOf(10), 50))!;
    const b = (await g.snap(lonOf(45), latOf(0), 50))!;
    const r = await g.route(a, b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unreachable");
  });
  it("routes within one edge in both directions", async () => {
    const { g } = memGraph();
    const a = (await g.snap(lonOf(2), latOf(10), 50))!;
    const b = (await g.snap(lonOf(8), latOf(10), 50))!;
    const r = await g.route(b, a);
    expect(r.ok && r.leg.pieces).toEqual([
      expect.objectContaining({ edge: E[0].id, from: b.pos, to: a.pos }),
    ]);
  });
  it("there-and-back: the way back is the same pieces, drawn once", async () => {
    const { g } = memGraph();
    const a = (await g.snap(lonOf(2), latOf(10), 50))!;
    const b = (await g.snap(lonOf(15), latOf(0), 50))!;
    const r = await g.route(a, b);
    if (!r.ok) throw new Error("no route");
    const back: Piece[] = [...r.leg.pieces]
      .reverse()
      .map((p) => ({ ...p, from: p.to, to: p.from }));
    const drawn = mergePieces([...r.leg.pieces, ...back]);
    expect(drawn).toHaveLength(r.leg.pieces.length);
    // geometry: the way back adds nothing to the drawing
    const backParts = [...r.leg.parts].reverse().map((p) => [...p].reverse());
    const lines = drawOnce([...r.leg.pieces, ...back], [...r.leg.parts, ...backParts]);
    expect(lines).toHaveLength(r.leg.pieces.length);
    expect(drawOnce(r.leg.pieces, r.leg.parts)).toEqual(lines);
    expect(sharedLength(r.leg.pieces, back)).toBeCloseTo(
      r.leg.pieces.reduce((s, p) => s + Math.abs(p.to - p.from), 0),
      3,
    );
  });
});

describe("figures", () => {
  it("ascent/descent: every change counted (Nr. 109), hysteresis optional; walking time both ways", () => {
    expect(ascentDescent([0, 2, 4, 1, 10, 3, 20])).toEqual({ up: 30, down: 10 });
    expect(ascentDescent([0, 2, 4, 1, 10, 3, 20], 5)).toEqual({ up: 27, down: 7 });
    const coords: [number, number, number][] = [];
    for (let i = 0; i <= 100; i++) coords.push([8 + i * 0.0001, 46.5, 1000 + i * 3]);
    const p = profileOf(coords);
    const f = figuresOf(p);
    expect(f.km).toBeGreaterThan(0.75);
    expect(f.up).toBeGreaterThan(280);
    expect(f.high).toBeGreaterThan(1290);
    const back = figuresOf(reversedProfile(p));
    expect(back.minutes).toBeLessThan(f.minutes); // downhill is faster
  });
});

describe("way options (Wege hierher)", () => {
  const ap = (
    name: string,
    type: number,
    x: number,
    y: number,
    edge: number,
    frac: number,
  ): AccessPoint => ({
    name,
    type,
    lon: lonOf(x),
    lat: latOf(y),
    edge,
    frac,
    dist: 10,
    near: "",
  });
  it("finds access points, sorts by score and drops near-duplicate ways", async () => {
    const { g } = memGraph();
    g.setAccess([
      ap("Bus West", 1, 0, 10, E[0].id, 0),
      ap("Parkplatz West", 4, 0.5, 10, E[0].id, 0.05),
      ap("Bahn Süd", 0, 10, 0, E[2].id, 1),
      ap("Insel", 0, 45, 0, E[5].id, 0.5),
    ]);
    const t = (await g.snap(lonOf(20), latOf(5), 50))!; // on the alpine edge e3
    const cands = await g.accessPaths(t, "up", { avoidAlpine: true });
    expect(cands.map((c) => g.access[c.access].name)).not.toContain("Insel");
    const opts = chooseOptions(cands, g.access);
    const names = opts.map((o) => o.access.name);
    // Bus West and Parkplatz West share > 70 % of the way: one option, the other listed as "also"
    expect(names.filter((n) => n.endsWith("West"))).toHaveLength(1);
    expect(names).toContain("Bahn Süd");
    const west = opts.find((o) => o.access.name.endsWith("West"))!;
    expect(west.also.length).toBe(1);
    expect(opts[0].score).toBeLessThanOrEqual(opts[opts.length - 1].score);
    for (const o of opts) {
      expect(o.hardest).toBe("alpinwanderweg"); // the target lies on the alpine edge
      // the way starts at the access point and ends at the target – on edges only
      expect(o.leg.coords[o.leg.coords.length - 1][1]).toBeCloseTo(t.lat, 6);
    }
  });
  it("score penalises harder categories transparently", () => {
    const p = (attr: number): Piece[] => [{ edge: 1, from: 0, to: 1000, attr }];
    expect(scoreOf(60, p(0))).toBe(60);
    expect(scoreOf(60, p(1))).toBeCloseTo(69);
    expect(scoreOf(60, p(2))).toBeCloseTo(96);
  });
  it("keeps at most the maximum and never lists ways far worse than the best", () => {
    const mk = (i: number, len: number): Candidate => ({
      access: i,
      leg: {
        pieces: [{ edge: 100 + i, from: 0, to: len, attr: 0 }],
        coords: [
          [8, 46.5, 1000],
          [8 + len / 76_500, 46.5, 1000],
        ],
        parts: [],
        cost: len,
      },
    });
    const acc = Array.from({ length: 10 }, (_, i) => ({
      name: `P${i}`,
      type: 0,
      lon: 8 + i,
      lat: 46,
      edge: 100 + i,
      frac: 0,
      dist: 0,
      near: "",
    }));
    const cands = [
      mk(0, 1000),
      mk(1, 1100),
      mk(2, 1200),
      mk(3, 1300),
      mk(4, 1400),
      mk(5, 1500),
      mk(6, 1600),
      mk(7, 30000),
    ];
    const opts = chooseOptions(cands, acc);
    expect(opts).toHaveLength(6);
    expect(opts.map((o) => o.access.name)).not.toContain("P7");
  });
});

describe("search", () => {
  const rows: [
    string,
    number,
    number,
    number,
    number | null,
    number,
    string,
    number,
    number?,
    number?,
  ][] = [
    ["Faulhorn", 0, 8.01, 46.67, 2680, 5, "Grindelwald", 1, 8.01, 46.67],
    ["Faulhornweg", 9, 7.5, 46.9, 600, 10, "", 0, 7.5, 46.9],
    ["Männlichen", 0, 7.94, 46.61, 2342, 3, "Grindelwald", 0, 7.94, 46.61],
    ["Bachalpsee", 10, 8.02, 46.67, 2265, 120, "", 0, 8.02, 46.67],
  ];
  const idx = buildIndex(rows);
  it("prefix matches first, accents folded, kind words filter", () => {
    expect(searchTargets(idx, "faulhorn", null)[0].name).toBe("Faulhorn");
    expect(searchTargets(idx, "mannlichen", null)[0].name).toBe("Männlichen");
    expect(searchTargets(idx, "Gipfelkreuz", null).map((t) => t.name)).toEqual(["Faulhorn"]);
    expect(searchTargets(idx, "see bach", null).map((t) => t.kind)).toEqual(["lake"]);
  });
  it("exact name: summit before the stations and villages named after it", () => {
    const rows2: typeof rows = [
      ["Zermatt (Matterhorn Talstat.)", 5, 7.75, 46.02, 1620, 5, "Zermatt", 0, 7.75, 46.02],
      ["Klein Matterhorn", 0, 7.72, 45.94, 3883, -1, "Zermatt", 0],
      // off the network (> 150 m), still the summit of that name
      ["Mont Cervin / Monte Cervino / Matterhorn", 0, 7.66, 45.98, 4478, 1572, "Zermatt", 0],
      ["Titlis", 5, 8.44, 46.77, 3028, 40, "Engelberg", 0, 8.44, 46.77],
      ["Titlis", 0, 8.43, 46.77, 3238, 40, "Engelberg", 0, 8.43, 46.77],
      ["Moléson-Village", 7, 7.02, 46.55, 1100, 5, "", 0, 7.02, 46.55],
      ["Le Moléson", 0, 7.01, 46.55, 2002, 5, "", 0, 7.01, 46.55],
    ];
    const idx2 = buildIndex(rows2);
    const first = (q: string, c: [number, number] | null = null) => searchTargets(idx2, q, c)[0];
    expect(first("Matterhorn").name).toBe("Mont Cervin / Monte Cervino / Matterhorn");
    expect(first("matterhorn", [7.75, 46.02]).kind).toBe("peak");
    expect(first("Titlis", [8.44, 46.77]).kind).toBe("peak");
    expect(first("Moléson").name).toBe("Le Moléson");
    // the station is still found
    expect(searchTargets(idx2, "Matterhorn Talstat", null)[0].kind).toBe("lift");
  });
  it("parses WGS84 and LV95 coordinates", () => {
    expect(parseCoordinates("46.6234, 8.0512")).toEqual([8.0512, 46.6234]);
    const [lon, lat] = parseCoordinates("2'600'000 / 1'200'000")!;
    expect(lon).toBeCloseTo(7.4386, 3);
    expect(lat).toBeCloseTo(46.9511, 3);
    expect(parseCoordinates("Faulhorn")).toBeNull();
  });
});

/* ---------- real data (data/trailgraph, built by pipeline/trailgraph.py) ---------- */
// node:fs without @types/node (tests only)
type Fs = {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc?: string): Uint8Array & string;
};
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const DIR = new URL("../data/trailgraph/", import.meta.url).pathname;
const resolve = (...p: string[]) => p.join("/").replace(/\/+/g, "/");
const existsSync = (p: string) => fs.existsSync(p);
const readFileSync = (p: string, enc?: string) => fs.readFileSync(p, enc);
const real = existsSync(resolve(DIR, "index.json"));

describe.skipIf(!real)("real network (swissTLM3D)", () => {
  async function realGraph(): Promise<TrailGraph> {
    const idx = JSON.parse(readFileSync(resolve(DIR, "index.json"), "utf8"));
    const g = new TrailGraph(
      async (key): Promise<DecodedTile | null> => {
        const p = resolve(DIR, "t", `${key}.bin.gz`);
        if (!existsSync(p)) return null;
        return decodeTile(await gunzipIfNeeded(new Uint8Array(readFileSync(p))));
      },
      new Set(Object.keys(idx.tiles)),
    );
    return g;
  }
  it("Grindelwald First → Faulhorn: on the network, sensible figures, fast once loaded", async () => {
    const g = await realGraph();
    const [l1, b1] = lv95ToWgs(2647085, 1167810); // First (Grindelwald), mountain station
    const [l2, b2] = lv95ToWgs(2642883, 1169443); // Faulhorn summit
    const a = (await g.snap(l1, b1, 150))!;
    const b = (await g.snap(l2, b2, 150))!;
    expect(a.dist).toBeLessThan(150);
    expect(b.dist).toBeLessThan(150);
    await g.route(a, b); // load tiles
    const t0 = performance.now();
    const r = await g.route(a, b);
    const ms = performance.now() - t0;
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const f = figuresOf(profileOf(r.leg.coords));
    // signposted: First–Bachalpsee–Faulhorn ≈ 6 km, ≈ 2 h 30 min, ≈ 600 m ascent
    expect(f.km).toBeGreaterThan(4.5);
    expect(f.km).toBeLessThan(8);
    expect(f.up).toBeGreaterThan(450);
    expect(f.minutes).toBeGreaterThan(100);
    expect(f.minutes).toBeLessThan(200);
    expect(ms).toBeLessThan(100);
    console.log(
      `First→Faulhorn ${f.km.toFixed(2)} km, ${Math.round(f.minutes)} min, ↑${Math.round(f.up)} m, A* ${ms.toFixed(1)} ms`,
    );
  });
  it("Glaubenbielen → Schafnase: the last stretch on an unsigned path (OSM, Nr. 101)", async () => {
    const g = await realGraph();
    const [l1, b1] = lv95ToWgs(2649390, 1185460); // Glaubenbielen (pass, signed network)
    const [l2, b2] = lv95ToWgs(2651004, 1184783); // Schafnase summit (no signed path)
    const a = (await g.snap(l1, b1, 150))!;
    const b = (await g.snap(l2, b2, 150))!;
    expect(b.dist).toBeLessThan(30); // a path reaches the summit
    const r = await g.route(a, b);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const unsigned = r.leg.pieces.filter((p) => (p.attr & 3) === 3);
    expect(unsigned.length).toBeGreaterThan(0);
    const f = figuresOf(profileOf(r.leg.coords));
    expect(f.km).toBeLessThan(5);
    console.log(
      `Glaubenbielen→Schafnase ${f.km.toFixed(2)} km, ${Math.round(f.minutes)} min, nicht signalisiert ${(
        unsigned.reduce((s, p) => s + Math.abs(p.to - p.from), 0) / 1000
      ).toFixed(2)} km`,
    );
  });
  it("options to the Faulhorn come from different access points", async () => {
    const g = await realGraph();
    const acc = JSON.parse(
      new TextDecoder().decode(
        await gunzipIfNeeded(new Uint8Array(readFileSync(resolve(DIR, "access.json.gz")))),
      ),
    );
    g.setAccess(
      acc.items.map((it: [string, number, number, number, number, number, number, string]) => ({
        name: it[0],
        type: it[1],
        lon: it[2],
        lat: it[3],
        edge: it[4],
        frac: it[5],
        dist: it[6],
        near: it[7],
      })),
    );
    const [l2, b2] = lv95ToWgs(2642883, 1169443);
    const t = (await g.snap(l2, b2, 150))!;
    await g.accessPaths(t, "up", { avoidAlpine: true });
    const t0 = performance.now();
    const opts = chooseOptions(await g.accessPaths(t, "up", { avoidAlpine: true }), g.access);
    const ms = performance.now() - t0;
    expect(opts.length).toBeGreaterThanOrEqual(3);
    console.log(
      `Faulhorn options (${ms.toFixed(0)} ms): ` +
        opts.map((o) => `${o.access.name} ${Math.round(o.fig.minutes)} min`).join(" | "),
    );
    expect(ms).toBeLessThan(300);
    expect(new Set(opts.map((o) => o.access.name)).size).toBe(opts.length);
  });
});

/* ---------- 3D fit ("Wege hierher": all options visible in a tilted map) ---------- */

describe("fitCamera", () => {
  const pts: [number, number][] = [
    [7.9, 46.55],
    [8.05, 46.6],
    [7.95, 46.7],
    [8.1, 46.68],
  ];
  const base = {
    points: pts,
    width: 1000,
    height: 700,
    padding: { top: 70, bottom: 90, left: 40, right: 80 },
    fov: 36.87,
    maxZoom: 15,
  };
  // independent check: a pinhole camera in 3D (look-at), as MapLibre places it
  function project(
    p: [number, number],
    c: { center: [number, number]; zoom: number },
    pitch: number,
    bearing: number,
  ): [number, number] {
    const m = ([lon, lat]: [number, number]) => {
      const s = Math.sin((lat * Math.PI) / 180);
      return [
        ((lon + 180) / 360) * 512 * 2 ** c.zoom,
        (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 512 * 2 ** c.zoom,
      ];
    };
    const [px, py] = m(p);
    const [cx, cy] = m(c.center);
    // world: x east, y north, z up (pixels)
    const P = [px - cx, -(py - cy), 0];
    const d = base.height / 2 / Math.tan(((base.fov / 2) * Math.PI) / 180);
    const t = (pitch * Math.PI) / 180;
    const b = (bearing * Math.PI) / 180;
    const fwd = [Math.sin(b) * Math.sin(t), Math.cos(b) * Math.sin(t), -Math.cos(t)];
    const cam = fwd.map((v) => -v * d);
    const right = [Math.cos(b), -Math.sin(b), 0];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const v = P.map((x, i) => x - cam[i]);
    const dot = (a: number[], q: number[]) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
    const depth = dot(v, fwd);
    return [
      base.width / 2 + (d * dot(v, right)) / depth,
      base.height / 2 - (d * dot(v, up)) / depth,
    ];
  }
  for (const [pitch, bearing] of [
    [0, 0],
    [60, 0],
    [60, 35],
    [45, -120],
  ])
    it(`all points inside the padded view at pitch ${pitch}, bearing ${bearing}`, () => {
      const cam = fitCamera({ ...base, pitch, bearing })!;
      const sc = pts.map((p) => project(p, cam, pitch, bearing));
      for (const [x, y] of sc) {
        expect(x).toBeGreaterThanOrEqual(base.padding.left - 1);
        expect(x).toBeLessThanOrEqual(base.width - base.padding.right + 1);
        expect(y).toBeGreaterThanOrEqual(base.padding.top - 1);
        expect(y).toBeLessThanOrEqual(base.height - base.padding.bottom + 1);
      }
      // tight: one side touches the padded edge
      const xs = sc.map((p) => p[0]);
      const ys = sc.map((p) => p[1]);
      const slack = Math.min(
        base.width - base.padding.left - base.padding.right - (Math.max(...xs) - Math.min(...xs)),
        base.height - base.padding.top - base.padding.bottom - (Math.max(...ys) - Math.min(...ys)),
      );
      expect(slack).toBeLessThan(3);
    });
  it("a single point: max zoom at that point", () => {
    const c = fitCamera({ ...base, points: [[8, 46.6]], pitch: 60, bearing: 0 })!;
    expect(c.zoom).toBe(15);
  });
});
