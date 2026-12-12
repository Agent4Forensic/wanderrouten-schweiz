import { describe, expect, it } from "vitest";
import {
  decodeTile,
  encodeTile,
  gunzipIfNeeded,
  type DecodedTile,
  type GraphEdge,
} from "../src/ownroute/graphcodec";
import { TrailGraph, type SnapPoint } from "../src/ownroute/graph";
import {
  GRADE_LABEL,
  PREF_FACTOR,
  SURF_HART,
  SURF_NATUR,
  WAY_FAHRWEG,
  WAY_PFAD,
  WAY_STRASSE,
  gradeRuns,
  joinSegs,
  kindRuns,
  partPrefFactor,
  prefFactor,
  reverseSegs,
  segmentsOfPart,
  summarize,
  type WaySeg,
} from "../src/ownroute/ways";
import { graphFactsAt, SLOPE_CLASSES } from "../src/logic/trailinfo";
import { edgeSlopeFeatures, tilesFor, trailSlopeLegendHtml } from "../src/map/trailslope";
import { lv95ToWgs } from "../src/ownroute/search";

const K = (way: number, surf: number) => way | (surf << 3);
const ROAD = K(WAY_STRASSE, SURF_HART);
const PATH = K(WAY_PFAD, SURF_NATUR);
const TRACK_HARD = K(WAY_FAHRWEG, SURF_HART);

const LON0 = 8_000_000;
const LAT0 = 46_500_000;
let nextId = 0;
function edge(
  a: number,
  b: number,
  pts: [number, number, number][],
  extra: Partial<GraphEdge> = {},
): GraphEdge {
  const lon = Int32Array.from(pts.map((p) => LON0 + p[0] * 1000));
  const lat = Int32Array.from(pts.map((p) => LAT0 + p[1] * 1000));
  const z = Int32Array.from(pts.map((p) => p[2] * 10));
  let len = 0;
  for (let i = 1; i < pts.length; i++)
    len += Math.hypot((pts[i][0] - pts[i - 1][0]) * 76.5, (pts[i][1] - pts[i - 1][1]) * 111.2);
  const t = Math.round(len * 0.86);
  return {
    id: nextId++,
    a,
    b,
    attr: 0,
    comp: 0,
    len,
    tf: t,
    tb: t,
    up: 0,
    down: 0,
    lon,
    lat,
    z,
    ...extra,
  };
}
const runs = (len: number[], kind: number[]) => ({
  runLen: Uint32Array.from(len),
  runKind: Uint8Array.from(kind),
});

describe("tile format 2 (kind of way, surface, gradient)", () => {
  const e = edge(0, 1, [
    [0, 0, 1000],
    [1, 0, 1010],
  ]);
  const dm = Math.round(e.len * 10);
  const v2: GraphEdge = {
    ...e,
    ...runs([400, dm - 400], [TRACK_HARD, PATH]),
    gradeMax: 28.7,
    gradeWin: Uint8Array.from([1, 3]),
  };

  it("round-trips the new values", () => {
    const t = decodeTile(encodeTile(80, 465, [v2]));
    const d = t.edges[0];
    expect(Array.from(d.runLen!)).toEqual([400, dm - 400]);
    expect(Array.from(d.runKind!)).toEqual([TRACK_HARD, PATH]);
    expect(d.gradeMax).toBeCloseTo(28.7, 5);
    expect(Array.from(d.gradeWin!)).toEqual([1, 3]);
    expect(Array.from(d.lon)).toEqual(Array.from(v2.lon));
  });

  it("still reads format 1: same edge, new values absent = ungeprüft", () => {
    const raw = encodeTile(80, 465, [v2], 1);
    expect(raw[4]).toBe(1);
    const d = decodeTile(raw).edges[0];
    expect(d.runLen).toBeUndefined();
    expect(d.gradeWin).toBeUndefined();
    expect(d.tf).toBe(v2.tf);
    expect(kindRuns(d)).toEqual([{ f0: 0, f1: 1, v: 0 }]);
    expect(gradeRuns(d)).toEqual([{ f0: 0, f1: 1, v: 0 }]);
    expect(graphFactsAt(d, 0.5)).toBeNull();
    const segs = segmentsOfPart(d, 0, 50, 100);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ way: 0, surf: 0, grade: 0 });
  });

  it("refuses unknown formats", () => {
    const raw = encodeTile(80, 465, [v2]);
    raw[4] = 3;
    expect(() => decodeTile(raw)).toThrow(/Kachelformat 3/);
  });
});

describe("segments and summary", () => {
  // 100 m edge: 40 m hard cart track, 60 m natural path; windows flach | flach | steil (≈ 33 m)
  const e = edge(
    0,
    1,
    [
      [0, 0, 1000],
      [1, 0, 1000],
    ],
    { ...runs([400, 600], [TRACK_HARD, PATH]), gradeWin: Uint8Array.from([1, 1, 3]) },
  );

  it("cuts a part at kind runs and gradient windows, in walking order", () => {
    const s = segmentsOfPart(e, 20, 80, 100);
    expect(s.map((x) => [Math.round(x.m), x.way, x.surf, x.grade])).toEqual([
      [20, WAY_FAHRWEG, SURF_HART, 1],
      [27, WAY_PFAD, SURF_NATUR, 1],
      [13, WAY_PFAD, SURF_NATUR, 3],
    ]);
    const back = segmentsOfPart(e, 80, 20, 100);
    expect(back.map((x) => x.grade)).toEqual([3, 1, 1]);
    expect(back.map((x) => Math.round(x.m))).toEqual([13, 27, 20]);
  });

  it("summary: km per kind, surface, gradient; hard share only of known surface", () => {
    const segs: WaySeg[] = [
      { m: 1000, cat: 0, kletter: false, way: WAY_STRASSE, surf: SURF_HART, grade: 1 },
      { m: 3000, cat: 1, kletter: false, way: WAY_PFAD, surf: SURF_NATUR, grade: 3 },
      { m: 1000, cat: 1, kletter: false, way: WAY_PFAD, surf: 0, grade: 0 },
    ];
    const s = summarize(segs);
    expect(s.km).toBeCloseTo(5);
    expect(s.cat).toEqual([1, 4, 0]);
    expect(s.way[WAY_PFAD]).toBeCloseTo(4);
    expect(s.surf[0]).toBeCloseTo(1); // ungeprüft listed, not guessed
    expect(s.hardShare).toBeCloseTo(0.25);
    expect(s.grade[0]).toBeCloseTo(1);
    expect(s.grade[3]).toBeCloseTo(3);
    expect(summarize([]).hardShare).toBeNull();
  });

  it("joins legs and reverses the way back", () => {
    const a: WaySeg = { m: 10, cat: 0, kletter: false, way: 1, surf: 2, grade: 1 };
    const b: WaySeg = { ...a, grade: 2 };
    const j = joinSegs([[a], [{ ...a }, b]]);
    expect(j.map((x) => x.m)).toEqual([20, 10]);
    expect(reverseSegs(j).map((x) => x.grade)).toEqual([2, 1]);
    expect(j[0].m).toBe(20); // not mutated
  });

  it("gradient labels are the same classes as the click info", () => {
    expect(GRADE_LABEL.slice(1)).toEqual(SLOPE_CLASSES.map((c) => c.label));
  });

  it("click facts from the graph: kind with the swissTLM3D value, surface, window class", () => {
    const f = graphFactsAt({ ...e, gradeMax: 31 }, 0.9)!;
    expect(f.way).toBe("Pfad (swissTLM3D «1m Weg»)");
    expect(f.surface).toBe("Naturbelag");
    expect(f.gradeClass).toBe("steil (15–25 %)");
    expect(f.gradeMax).toBe(31);
    expect(graphFactsAt(e, 0.1)!.surface).toBe("Hartbelag");
  });
});

describe("preferences in the A* costs", () => {
  it("factor only for avoided values; ungeprüft is never avoided", () => {
    expect(prefFactor(ROAD, {})).toBe(1);
    expect(prefFactor(ROAD, { avoidRoads: true })).toBe(PREF_FACTOR);
    expect(prefFactor(ROAD, { avoidHard: true })).toBe(PREF_FACTOR);
    expect(prefFactor(ROAD, { avoidHard: true, avoidRoads: true })).toBe(PREF_FACTOR);
    expect(prefFactor(PATH, { avoidHard: true, avoidRoads: true })).toBe(1);
    expect(prefFactor(K(WAY_FAHRWEG, SURF_NATUR), { avoidHard: true })).toBe(1);
    expect(prefFactor(K(WAY_FAHRWEG, SURF_NATUR), { avoidRoads: true })).toBe(PREF_FACTOR);
    expect(prefFactor(0, { avoidHard: true, avoidRoads: true })).toBe(1);
    const half = edge(0, 1, [[0, 0, 0], [1, 0, 0]], runs([500, 500], [ROAD, PATH])); // prettier-ignore
    expect(partPrefFactor(half, 0, 1, { avoidRoads: true })).toBeCloseTo(1.25);
    expect(partPrefFactor(half, 0.5, 1, { avoidRoads: true })).toBeCloseTo(1);
  });

  // n0 ──road (≈ 1000 m)── n1, and a path detour n0 – n2 – n1 (≈ 1330 m), and a long path
  // detour n0 – n3 – n1 (≈ 2040 m)
  function net(withDetour: boolean): TrailGraph {
    const L = (a: number, b: number, pts: [number, number, number][], kind: number) => {
      const e = edge(a, b, pts);
      return { ...e, ...runs([Math.round(e.len * 10)], [kind]) };
    };
    const es: GraphEdge[] = [
      L(
        0,
        1,
        [
          [0, 0, 500],
          [13, 0, 500],
        ],
        ROAD,
      ),
      L(
        0,
        3,
        [
          [0, 0, 500],
          [6.5, 8, 500],
        ],
        PATH,
      ),
      L(
        3,
        1,
        [
          [6.5, 8, 500],
          [13, 0, 500],
        ],
        PATH,
      ),
    ];
    if (withDetour)
      es.push(
        L(
          0,
          2,
          [
            [0, 0, 500],
            [6.5, 4, 500],
          ],
          PATH,
        ),
        L(
          2,
          1,
          [
            [6.5, 4, 500],
            [13, 0, 500],
          ],
          PATH,
        ),
      );
    const g = new TrailGraph(async () => null);
    g.addTile({ tx: 80, ty: 465, edges: es });
    return g;
  }
  const pt = (g: TrailGraph, node: 0 | 1): SnapPoint => {
    const road = [...g.edges.values()][0];
    const i = node === 0 ? 0 : road.lon.length - 1;
    return {
      edge: road.id,
      pos: node === 0 ? 0 : g.totalOf(road),
      lon: road.lon[i] / 1e6,
      lat: road.lat[i] / 1e6,
      z: 500,
      dist: 0,
      comp: 0,
      attr: 0,
    };
  };
  const kmOn = async (g: TrailGraph, o: object) => {
    const r = await g.route(pt(g, 0), pt(g, 1), o);
    if (!r.ok) throw new Error(r.message);
    return summarize(r.leg.ways ?? []);
  };

  it("takes the road by default and a path up to 1.5× longer when roads are avoided", async () => {
    const g = net(true);
    const def = await kmOn(g, {});
    expect(def.way[WAY_STRASSE]).toBeGreaterThan(0.9);
    const avoid = await kmOn(g, { avoidRoads: true });
    expect(avoid.way[WAY_STRASSE]).toBe(0);
    expect(avoid.way[WAY_PFAD]).toBeGreaterThan(1.2);
    const hard = await kmOn(g, { avoidHard: true });
    expect(hard.surf[SURF_HART]).toBe(0);
  });

  it("never forbids: without a reasonable detour the road stays (there is a route)", async () => {
    const g = net(false); // only the 2× longer detour
    const avoid = await kmOn(g, { avoidRoads: true, avoidHard: true });
    expect(avoid.way[WAY_STRASSE]).toBeGreaterThan(0.9);
  });
});

describe("map layer «Steigung der Wege»", () => {
  it("one line piece per run of equal class, ungeprüft windows left out", () => {
    const e = edge(
      0,
      1,
      [
        [0, 0, 0],
        [1, 0, 0],
        [2, 0, 0],
      ],
      { gradeWin: Uint8Array.from([2, 2, 0, 5]) },
    );
    const f = edgeSlopeFeatures(e);
    expect(f.map((x) => x.properties.g)).toEqual([2, 5]);
    const [first, last] = f;
    expect(first.geometry.coordinates[0][0]).toBeCloseTo(8, 6);
    expect(first.geometry.coordinates.at(-1)![0]).toBeCloseTo(8.001, 6); // half of the edge
    expect(last.geometry.coordinates[0][0]).toBeCloseTo(8.0015, 6);
    expect(edgeSlopeFeatures({ ...e, gradeWin: undefined })).toEqual([]);
  });

  it("tiles of the view, nearest first and limited", () => {
    const t = tilesFor(7.95, 46.45, 8.15, 46.65);
    expect(t[0]).toEqual([80, 465]);
    expect(t).toHaveLength(3 * 3);
    expect(tilesFor(5, 45, 11, 48, 36)).toHaveLength(36);
  });

  it("legend names the five classes and «ungeprüft»", () => {
    const html = trailSlopeLegendHtml();
    for (const c of SLOPE_CLASSES) expect(html).toContain(c.label);
    expect(html).toContain("ungeprüft");
  });
});

/* ---------- real data (data/trailgraph, format 2) ---------- */
type Fs = {
  existsSync(p: string): boolean;
  readFileSync(p: string, enc?: string): Uint8Array & string;
};
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const DIR = new URL("../data/trailgraph/", import.meta.url).pathname;
const real =
  fs.existsSync(DIR + "index.json") &&
  JSON.parse(fs.readFileSync(DIR + "index.json", "utf8")).format >= 2;

describe.skipIf(!real)("real network, format 2", () => {
  function realGraph(): TrailGraph {
    const idx = JSON.parse(fs.readFileSync(DIR + "index.json", "utf8"));
    return new TrailGraph(
      async (key): Promise<DecodedTile | null> => {
        const p = `${DIR}t/${key}.bin.gz`;
        if (!fs.existsSync(p)) return null;
        return decodeTile(await gunzipIfNeeded(new Uint8Array(fs.readFileSync(p))));
      },
      new Set(Object.keys(idx.tiles)),
    );
  }

  it("First → Faulhorn: summary covers the whole leg; preferences change costs only", async () => {
    const g = realGraph();
    const [l1, b1] = lv95ToWgs(2647085, 1167810);
    const [l2, b2] = lv95ToWgs(2642883, 1169443);
    const a = (await g.snap(l1, b1, 150))!;
    const b = (await g.snap(l2, b2, 150))!;
    const r = await g.route(a, b);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = summarize(r.leg.ways ?? []);
    const legKm = r.leg.pieces.reduce((x, p) => x + Math.abs(p.to - p.from), 0) / 1000;
    expect(s.km).toBeCloseTo(legKm, 3);
    expect(s.way[0]).toBeLessThan(0.01); // kind of way known everywhere on this route
    expect(s.grade.slice(1).reduce((x, y) => x + y, 0)).toBeGreaterThan(0.95 * s.km);
    const r2 = await g.route(a, b, { avoidHard: true, avoidRoads: true });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    const s2 = summarize(r2.leg.ways ?? []);
    expect(s2.way[WAY_FAHRWEG] + s2.way[WAY_STRASSE]).toBeLessThanOrEqual(
      s.way[WAY_FAHRWEG] + s.way[WAY_STRASSE] + 1e-6,
    );
    console.log(
      `First→Faulhorn ${s.km.toFixed(2)} km: Pfad ${s.way[WAY_PFAD].toFixed(2)}, Fahrweg ${s.way[WAY_FAHRWEG].toFixed(2)}, Strasse ${s.way[WAY_STRASSE].toFixed(2)}, Hartbelag ${((s.hardShare ?? 0) * 100).toFixed(0)} %; ` +
        `mit Vorlieben ${s2.km.toFixed(2)} km, Fahrweg+Strasse ${(s2.way[WAY_FAHRWEG] + s2.way[WAY_STRASSE]).toFixed(2)} km`,
    );
  });
});
