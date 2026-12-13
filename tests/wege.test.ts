/**
 * Paths outside the signed network, summit check, planner rules (DECISIONS Nr. 101).
 */
import { describe, expect, it } from "vitest";
import {
  CAT_UNSIGNED,
  CATEGORY_KEYS,
  decodeTile,
  encodeTile,
  sacOf,
  SAC_SHIFT,
  visOf,
  VIS_SHIFT,
  type GraphEdge,
} from "../src/ownroute/graphcodec";
import { TrailGraph, UNSIGNED_PENALTY, FAINT_PENALTY, ALPINE_PENALTY } from "../src/ownroute/graph";
import { catKmOf, hardestOf, levelOf, scoreOf } from "../src/ownroute/options";
import {
  parseSummitWays,
  summitWayFacts,
  summitWayIcon,
  summitWayText,
  type SummitWayDoc,
} from "../src/logic/summitways";
import { unsignedKindLabel } from "../src/logic/trailinfo";
import { trailLayers, UNSIGNED_CLASSES, UNSIGNED_LAYERS, TRAIL_LAYERS } from "../src/map/tactical";
import { overlayLayers } from "../src/map/overlays";

const osm = (sac = 0, vis = 0) => CAT_UNSIGNED | (sac << SAC_SHIFT) | (vis << VIS_SHIFT);

describe("graph attribute of unsigned edges", () => {
  it("carries OSM sac_scale and trail_visibility and survives the tile codec", () => {
    const a = osm(3, 1);
    expect(a).toBeLessThan(256);
    expect([sacOf(a), visOf(a)]).toEqual([3, 1]);
    // signed edges never report OSM values, even with bits set
    expect(sacOf(1 | (5 << SAC_SHIFT))).toBe(0);
    const e: GraphEdge = {
      id: 1,
      a: 0,
      b: 1,
      attr: osm(6, 3),
      comp: 0,
      len: 10,
      tf: 9,
      tb: 9,
      up: 0,
      down: 0,
      lon: Int32Array.of(8_000_000, 8_000_100),
      lat: Int32Array.of(46_500_000, 46_500_000),
      z: Int32Array.of(10000, 10000),
    };
    const back = decodeTile(encodeTile(80, 465, [e])).edges[0];
    expect([sacOf(back.attr), visOf(back.attr)]).toEqual([6, 3]);
    expect(CATEGORY_KEYS[CAT_UNSIGNED]).toBe("nicht_signalisiert");
  });
});

describe("planner rules for unsigned stretches", () => {
  const piece = (attr: number, m: number) => ({ edge: 1, from: 0, to: m, attr });
  it("counts their km separately and rates difficulty by OSM sac_scale", () => {
    const km = catKmOf([piece(0, 1000), piece(osm(2), 500)]);
    expect(km.wanderweg).toBeCloseTo(1);
    expect(km.nicht_signalisiert).toBeCloseTo(0.5);
    expect(levelOf(osm(1))).toBe(0);
    expect(levelOf(osm(0))).toBe(1); // ungeprüft → like a Bergwanderweg
    expect(levelOf(osm(4))).toBe(2);
    expect(hardestOf([piece(0, 10), piece(osm(5), 10)])).toBe("alpinwanderweg");
    // unsigned is never "the hardest category" by itself
    expect(hardestOf([piece(osm(1), 10)])).toBe("wanderweg");
  });
  it("orders a way with unsigned stretches behind the same way on the signed network", () => {
    expect(scoreOf(60, [piece(osm(2), 1000)])).toBeGreaterThan(scoreOf(60, [piece(0, 1000)]));
  });
  it("costs more on the router, more again when OSM marks the path as hard to see", () => {
    const g = new TrailGraph(async () => null);
    const mk = (attr: number): GraphEdge => ({
      id: 1,
      a: 0,
      b: 1,
      attr,
      comp: 0,
      len: 100,
      tf: 100,
      tb: 100,
      up: 0,
      down: 0,
      lon: Int32Array.of(8_000_000, 8_001_300),
      lat: Int32Array.of(46_500_000, 46_500_000),
      z: Int32Array.of(0, 0),
    });
    const L = g.totalOf(mk(0));
    const base = g.partCost(mk(0), 0, L, {});
    expect(g.partCost(mk(osm(2, 1)), 0, L, {})).toBeCloseTo(base * UNSIGNED_PENALTY);
    expect(g.partCost(mk(osm(2, 3)), 0, L, {})).toBeCloseTo(
      base * UNSIGNED_PENALTY * FAINT_PENALTY,
    );
    expect(g.partCost(mk(osm(4, 1)), 0, L, { avoidAlpine: true })).toBeCloseTo(
      base * UNSIGNED_PENALTY * ALPINE_PENALTY,
    );
  });
});

describe("unsigned paths on the tactical map", () => {
  const ids = (ls: { id: string }[]) => ls.map((l) => l.id);
  it("draws them below the signed network and only where sac_scale is missing", () => {
    const layers = trailLayers();
    const order = ids(layers);
    for (const id of UNSIGNED_LAYERS) {
      expect(order.indexOf(id)).toBeLessThan(order.indexOf("tk-trail-road"));
      const l = layers.find((x) => x.id === id) as { filter: unknown };
      expect(JSON.stringify(l.filter)).toContain('["!",["has","sac_scale"]]');
    }
    expect(TRAIL_LAYERS).toEqual(expect.arrayContaining(UNSIGNED_LAYERS));
    // swisstopo draws paths across rock and scree (mask_terrain) not at all: here they are drawn
    expect(UNSIGNED_CLASSES).toContain("mask_terrain");
    expect(ids(overlayLayers())).toEqual(expect.arrayContaining(UNSIGNED_LAYERS));
  });
  it("names the kind of an unsigned way from class and subclass", () => {
    expect(unsignedKindLabel({ class: "mask_terrain", subclass: "mask_rock_footway" })).toBe(
      "Fussweg / Pfad über Fels",
    );
    expect(unsignedKindLabel({ class: "mask_terrain", subclass: "mask_scree_track" })).toBe(
      "Fahrweg über Geröll",
    );
    expect(unsignedKindLabel({ class: "trail" })).toBe("Wegspur");
    expect(unsignedKindLabel({ class: "via_ferrata" })).toBe("Klettersteig");
    expect(unsignedKindLabel({ class: "track" })).toBe("Fahrweg");
  });
});

describe("path to the summit (data/summitpaths.json)", () => {
  const doc: SummitWayDoc = {
    fields: [
      "name",
      "ele",
      "lon",
      "lat",
      "type",
      "status",
      "dist_m",
      "src",
      "cat",
      "hw",
      "sac",
      "vis",
      "osm_dist_m",
      "aerial",
      "future_field",
    ],
    rules: { at_top_m: 40, near_m: 250 },
    rows: [
      ["Schafnase", 2011, 8.1069, 46.8122, "Gipfel", "weg", 4, "osm", 3, "path", 3, 0, 4, 1, "x"],
      ["Gipfel B", 2500, 8, 46, "Hauptgipfel", "nah", 120, "tlm", 1, "", 0, 0, 300, 0, "x"],
      ["Gipfel C", 2600, 8, 46, "Gipfel", "keiner", -1, "", -1, "", 0, 0, -1, 0, "x"],
    ],
  };
  const [a, b, c] = parseSummitWays(doc);
  it("reads rows by the field list of the file", () => {
    expect(a).toMatchObject({ name: "Schafnase", status: "weg", src: "osm", sac: 3, aerial: 1 });
    expect(b.dist).toBe(120);
  });
  it("says only what the data hold – unknown stays ungeprüft", () => {
    expect(summitWayText(a)).toBe("Pfad (nicht signalisiert, OpenStreetMap) bis zum Gipfel");
    expect(summitWayText(b)).toContain("Bergwanderweg (signalisiert) bis ca. 120 m");
    expect(summitWayText(c)).toMatch(/Kein Weg .* erfasst .* ungeprüft/);
    const facts = summitWayFacts(a);
    expect(facts[0][1]).toBe("T3 anspruchsvolles Bergwandern (OSM)");
    // no OSM visibility: the aerial estimate, always labelled as such
    expect(facts[1][1]).toBe("Spur sichtbar – geschätzt aus Luftbild");
    expect(summitWayFacts({ ...a, aerial: 0 })[1]).toEqual(["Sichtbarkeit", "ungeprüft", true]);
    expect(summitWayFacts(b)).toEqual([]);
  });
  it("marks only summits with a path", () => {
    expect([a, b, c].map(summitWayIcon)).toEqual(["sw-unsigned", "sw-near", null]);
    expect(summitWayIcon({ ...b, status: "weg" })).toBe("sw-signed");
  });
});
