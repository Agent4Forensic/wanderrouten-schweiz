/**
 * Way engine (DECISIONS Nr. 108): origin bits of the graph runs, map pieces of ways only one
 * source knows, switch "nicht signalisierte Wege im Planer", texts of the estimated
 * classification.
 */
import { describe, expect, it } from "vitest";
import {
  CAT_UNSIGNED,
  decodeTile,
  encodeTile,
  tileKey,
  type GraphEdge,
} from "../src/ownroute/graphcodec";
import { TrailGraph } from "../src/ownroute/graph";
import {
  enginePieces,
  ORIGIN_BOTH,
  ORIGIN_OSM,
  ORIGIN_SHIFT,
  ORIGIN_TLM,
  originAt,
  originKm,
  originOf,
} from "../src/logic/wayengine";
import { exposureLabel, sectionAt, sharesText, wayClassRows } from "../src/logic/wayclass";

const LON0 = 8_000_000;
const LAT0 = 46_500_000;
let nextId = 0;

function edge(
  a: number,
  b: number,
  pts: [number, number][],
  attr = 0,
  runs?: [number, number][],
): GraphEdge {
  const lon = Int32Array.from(pts.map((p) => LON0 + p[0] * 1000));
  const lat = Int32Array.from(pts.map((p) => LAT0 + p[1] * 1000));
  const z = Int32Array.from(pts.map(() => 10_000));
  let len = 0;
  for (let i = 1; i < pts.length; i++)
    len += Math.hypot((pts[i][0] - pts[i - 1][0]) * 76.5, (pts[i][1] - pts[i - 1][1]) * 111.2);
  const t = Math.round(len * 0.86);
  const e: GraphEdge = {
    id: nextId++,
    a,
    b,
    attr,
    comp: 0,
    len,
    tf: t,
    tb: t,
    up: 0,
    down: 0,
    lon,
    lat,
    z,
  };
  if (runs) {
    const total = runs.reduce((s, r) => s + r[0], 0);
    e.runLen = Uint32Array.from(runs.map((r) => Math.round((r[0] / total) * len * 10)));
    e.runKind = Uint8Array.from(runs.map((r) => r[1]));
    e.gradeMax = null;
    e.gradeWin = Uint8Array.of(0);
  }
  return e;
}

const osmPath = 1 | (ORIGIN_OSM << ORIGIN_SHIFT); // Pfad, nur OSM
const both = 1 | (ORIGIN_BOTH << ORIGIN_SHIFT);
const tlmTrack = 2 | (ORIGIN_TLM << ORIGIN_SHIFT); // Fahrweg, nur swissTLM3D

describe("origin bits", () => {
  it("read bits 5–6 of the kind byte, leaving way and surface alone", () => {
    expect(originOf(osmPath)).toBe(ORIGIN_OSM);
    expect(originOf(tlmTrack)).toBe(ORIGIN_TLM);
    expect(originOf(1 | (2 << 3))).toBe(0);
    expect(tlmTrack & 7).toBe(2);
  });

  it("survive the tile codec", () => {
    const e = edge(
      0,
      1,
      [
        [0, 0],
        [10, 0],
      ],
      CAT_UNSIGNED,
      [
        [1, both],
        [1, osmPath],
      ],
    );
    const d = decodeTile(encodeTile(80, 465, [e])).edges[0];
    expect([...(d.runKind ?? [])]).toEqual([both, osmPath]);
    expect(originAt(d, 0.2)).toBe(ORIGIN_BOTH);
    expect(originAt(d, 0.8)).toBe(ORIGIN_OSM);
  });
});

describe("map pieces of ways only one source knows", () => {
  const unsignedMixed = edge(
    0,
    1,
    [
      [0, 0],
      [10, 0],
      [20, 0],
    ],
    CAT_UNSIGNED | (3 << 3),
    [
      [1, both],
      [1, osmPath],
    ],
  );
  const tlmOnly = edge(
    1,
    2,
    [
      [20, 0],
      [20, 10],
    ],
    CAT_UNSIGNED,
    [[1, tlmTrack]],
  );
  const signed = edge(
    2,
    3,
    [
      [20, 10],
      [30, 10],
    ],
    1,
    [[1, 1]],
  );

  it("keeps only the OSM-only and swissTLM3D-only stretches, with their attributes", () => {
    const p = enginePieces([unsignedMixed, tlmOnly, signed]);
    expect(p.map((x) => x.origin)).toEqual([ORIGIN_OSM, ORIGIN_TLM]);
    // the OSM-only half of the first edge: from about lon 8.010 to 8.020
    const c = p[0].coords;
    expect(c[0][0]).toBeCloseTo(8.01, 3);
    expect(c[c.length - 1][0]).toBeCloseTo(8.02, 5);
    expect(p[0].sac).toBe(3);
    expect(p[1].way).toBe(2);
  });

  it("sums km per origin", () => {
    const km = originKm([unsignedMixed, tlmOnly]);
    expect(km[ORIGIN_BOTH]).toBeCloseTo(unsignedMixed.len / 2000, 2);
    expect(km[ORIGIN_TLM]).toBeCloseTo(tlmOnly.len / 1000, 3);
  });
});

describe("switch: unsigned ways in the planner", () => {
  // n0 ─signed─ n1 ─signed─ n2, shortcut n0 ─unsigned─ n2 (shorter)
  const s1 = edge(
    0,
    1,
    [
      [0, 0],
      [10, 10],
    ],
    0,
  );
  const s2 = edge(
    1,
    2,
    [
      [10, 10],
      [20, 0],
    ],
    0,
  );
  const u = edge(
    0,
    2,
    [
      [0, 0],
      [20, 0],
    ],
    CAT_UNSIGNED,
  );
  const tx = Math.floor(LON0 / 100_000);
  const ty = Math.floor(LAT0 / 100_000);
  const bin = encodeTile(tx, ty, [s1, s2, u]);
  const graph = () =>
    new TrailGraph(async (key) => (key === tileKey(tx, ty) ? decodeTile(bin) : null));

  it("uses the unsigned shortcut by default, never when switched off", async () => {
    const g = graph();
    const a = (await g.snap(8.0, 46.5, 30))!;
    const b = (await g.snap(8.02, 46.5, 30))!;
    const on = await g.route(a, b, {});
    expect(on.ok).toBe(true);
    if (on.ok) expect(on.leg.pieces.some((p) => p.attr === CAT_UNSIGNED)).toBe(true);
    const off = await g.route(a, b, { noUnsigned: true });
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.leg.pieces.every((p) => p.attr !== CAT_UNSIGNED)).toBe(true);
  });

  it("snaps to signed ways only when switched off", async () => {
    const g = graph();
    const mid = await g.snap(8.01, 46.5, 40);
    expect(mid?.attr).toBe(CAT_UNSIGNED);
    const signedOnly = await g.snap(8.01, 46.5, 1000, true);
    expect(signedOnly?.attr).toBe(0);
  });
});

describe("estimated classification texts", () => {
  // f0 f1 fels geroell wiese wald gletscher nass slope cross grade zmin zmax T reasons dem conf
  const sec = [0, 1, 40, 30, 30, 0, 0, 0, 33, 31, 45, 1850, 2010, 3, 1 | 2 | 4 | 256, 1, 1];

  it("lists the surface shares from large to small, exposure classes", () => {
    expect(sharesText(sec)).toBe("Fels 40 %, Geröll 30 %, Wiese/offen 30 %");
    expect(exposureLabel(31)).toBe("erheblich");
    expect(exposureLabel(-1)).toBe("ungeprüft");
    expect(
      sectionAt(
        [
          [0, 0.5],
          [0.5, 1],
        ],
        0.7,
      ),
    ).toEqual([0.5, 1]);
  });

  it("shows ground and terrain only; own difficulty estimate hidden, OSM sac_scale kept", () => {
    const rows = wayClassRows(sec, 0);
    expect(rows.find((r) => r[0] === "Schwierigkeit")).toBeUndefined();
    expect(rows.find((r) => r[0].startsWith("Untergrund"))![1]).toContain("Bodenbedeckung");
    expect(rows.find((r) => r[0].startsWith("Gelände"))).toBeDefined();
    const withSac = wayClassRows(sec, 4).find((r) => r[0] === "Schwierigkeit")![1];
    expect(withSac).toMatch(/laut OpenStreetMap$/);
    expect(wayClassRows(null)[0][1]).toMatch(/^ungeprüft/);
  });
});
