import { describe, expect, it } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import {
  areaPopupHtml,
  fmtLength,
  heightsText,
  isSkiPistesData,
  isSkiToursData,
  isWinterMonth,
  PISTE_COLOR,
  pisteColorKey,
  pisteFacts,
  pisteLegendHtml,
  pistePopupHtml,
  pisteTitle,
  routeToken,
  segRoutes,
  tourFacts,
  tourLegendHtml,
  tourPopupHtml,
  wildlifeLegendHtml,
  winterLayerOn,
  type PisteRecord,
  type TourRecord,
} from "../src/logic/ski";
import {
  pisteLayers,
  pisteLineLayers,
  SKI_LAYERS,
  tourLayers,
  wildlifeLayers,
  wmtsSource,
} from "../src/map/ski";
import { DEFAULT_OVERLAYS, OVERLAY_LABEL } from "../src/map/overlays";

const PISTE: PisteRecord = {
  id: "p1",
  n: "Standard",
  ref: "12",
  dif: "intermediate",
  len: 2380,
  z0: 1712,
  z1: 2166,
  osm: "relation/5",
  ways: 3,
  groom: "classic",
};
const ROUTE: TourRecord = {
  k: "ski",
  n: "Von Engelberg",
  t: "Titlis",
  tz: 3238,
  dif: "WS+",
  up: 1400,
  upt: 270,
  dn: 1400,
  len: 9100,
  bb: [8.39, 46.76, 8.45, 46.8],
  z0: 1010,
  z1: 3238,
  url: "https://www.sac-cas.ch/de/x",
};

describe("season", () => {
  it("winter is December to April", () => {
    expect([12, 1, 2, 3, 4].every(isWinterMonth)).toBe(true);
    expect([5, 6, 7, 8, 9, 10, 11].some(isWinterMonth)).toBe(false);
  });
  it("automatic mode hides winter layers outside the season, own switch always counts", () => {
    expect(winterLayerOn(true, true, 1)).toBe(true);
    expect(winterLayerOn(true, true, 7)).toBe(false);
    expect(winterLayerOn(true, false, 7)).toBe(true);
    expect(winterLayerOn(false, false, 1)).toBe(false);
    expect(winterLayerOn(false, true, 1)).toBe(false);
  });
  it("layer panel defaults: automatic, pistes and tours on, wildlife off", () => {
    expect(DEFAULT_OVERLAYS.winterauto).toBe(true);
    expect(DEFAULT_OVERLAYS.pistes).toBe(true);
    expect(DEFAULT_OVERLAYS.skitours).toBe(true);
    expect(DEFAULT_OVERLAYS.wildlife).toBe(false);
    expect(OVERLAY_LABEL.pistes).toBe("Pisten und Skigebiete");
  });
});

describe("pistes", () => {
  it("Swiss colours by OSM difficulty, unknown stays grey", () => {
    expect(pisteColorKey("easy")).toBe("blue");
    expect(pisteColorKey("novice")).toBe("blue");
    expect(pisteColorKey("intermediate")).toBe("red");
    expect(pisteColorKey("advanced")).toBe("black");
    expect(pisteColorKey("expert")).toBe("black");
    expect(pisteColorKey("freeride")).toBe("freeride");
    expect(pisteColorKey(null)).toBe("unknown");
    expect(pisteColorKey(undefined)).toBe("unknown");
  });
  it("facts only from data, missing values are 'ungeprüft'", () => {
    const f = Object.fromEntries(pisteFacts(PISTE));
    expect(f.Schwierigkeit).toBe("mittel (rot) · OSM intermediate");
    expect(f.Länge).toBe("2.4 km (OSM-Linie, 3 Abschnitte)");
    expect(f.Höhe).toMatch(/^1.712–2.166 m ü\. M\. \(Höhenmodell swisstopo\)$/);
    expect(f.Höhendifferenz).toBe("454 m");
    expect(f.Präparierung).toBe("präpariert · OSM classic");
    expect(f["Offen heute"]).toContain("ungeprüft");
    const bare = Object.fromEntries(
      pisteFacts({ id: "p2", len: 340, osm: "way/2", ways: 1, dif: null }),
    );
    expect(bare.Schwierigkeit).toContain("ungeprüft");
    expect(bare.Höhe).toBe("ungeprüft");
    expect(bare.Höhendifferenz).toBeUndefined();
    expect(bare.Präparierung).toBe("ungeprüft");
    expect(bare.Länge).toBe("340 m (OSM-Linie)");
  });
  it("title and popup", () => {
    expect(pisteTitle(PISTE)).toBe("Piste 12 Standard");
    expect(pisteTitle({ id: "p", len: 1, osm: "way/1", ways: 1 })).toBe(
      "Piste (ohne Namen in OSM)",
    );
    const html = pistePopupHtml({ ...PISTE, n: "<b>x</b>" }, "Engelberg-Titlis");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("Skigebiet Engelberg-Titlis");
    expect(html).toContain("https://www.openstreetmap.org/relation/5");
    expect(html).toContain("OpenStreetMap-Mitwirkende");
    expect(html).toContain(PISTE_COLOR.red);
  });
  it("ski area window", () => {
    const html = areaPopupHtml({ id: "a1", osm: "way/9", n: "Zermatt", web: "https://x.ch" });
    expect(html).toContain("Skigebiet Zermatt");
    expect(html).toContain("ungeprüft");
    expect(areaPopupHtml({ id: "a2", osm: "way/1", web: "javascript:x" })).toContain(
      "ohne Namen in OSM",
    );
  });
  it("lengths and heights", () => {
    expect(fmtLength(84)).toBe("80 m");
    expect(fmtLength(1000)).toBe("1.0 km");
    expect(heightsText(undefined, 2000)).toBe("ungeprüft");
  });
});

describe("tours", () => {
  it("route list of a network piece", () => {
    expect(segRoutes(",3,17,")).toEqual([3, 17]);
    expect(segRoutes(undefined)).toEqual([]);
    expect(segRoutes(",x,2,")).toEqual([2]);
    expect(routeToken(3)).toBe(",3,");
    // ",3," must not match ",13,"
    expect(",13,".includes(routeToken(3))).toBe(false);
  });
  it("facts from swisstopo/SAC, heights from the model, rest ungeprüft", () => {
    const f = Object.fromEntries(tourFacts(ROUTE));
    expect(f.Art).toBe("Skitour");
    expect(f.Ziel).toMatch(/^Titlis, 3.238 m$/);
    expect(f.Schwierigkeit).toBe("WS+ (SAC-Skala)");
    expect(f.Aufstieg).toMatch(/^1.400 Hm, 4 h 30 min \(SAC\)$/);
    expect(f.Abfahrt).toBeDefined();
    const bare = Object.fromEntries(tourFacts({ k: "snowshoe", len: 500, bb: [0, 0, 0, 0] }));
    expect(bare.Art).toBe("Schneeschuhtour");
    expect(bare.Schwierigkeit).toBe("ungeprüft");
    expect(bare.Aufstieg).toBe("ungeprüft");
    expect(bare.Höhe).toBe("ungeprüft");
    expect(bare.Abstieg).toBeUndefined();
  });
  it("popup lists the routes, flags and the cautions", () => {
    const routes = Array.from({ length: 8 }, (_, i) => ({ ...ROUTE, n: `R${i}` }));
    const html = tourPopupHtml(
      { k: "s", a: "care", dir: "up", r: ",0,1,2,3,4,5,6,7," },
      routes,
      [0, 1, 2, 3, 4, 5, 6, 7],
    );
    expect(html).toContain("8 Routen");
    expect(html).toContain("Erhöhte Vorsicht");
    expect(html).toContain("Empfohlene Richtung: Aufstieg");
    expect(html).toContain("und 2 weitere Routen");
    expect(html).toContain('data-route="5"');
    expect(html).not.toContain('data-route="6"');
    expect(html).toContain("Wildruhezonen");
    expect(html).toContain("SAC-Tourenportal");
    const none = tourPopupHtml({ k: "w" }, routes, []);
    expect(none).toContain("Schneeschuhroute");
    expect(none).toContain("ohne Routenangaben");
  });
  it("legends", () => {
    expect(pisteLegendHtml()).toContain("Freeride");
    expect(tourLegendHtml()).toContain("Nur zu Fuss");
    expect(wildlifeLegendHtml()).toContain("rechtsverbindlich");
  });
});

describe("map layers", () => {
  it("are valid MapLibre style and match the toggled ids", () => {
    const fc = { type: "FeatureCollection", features: [] };
    const layers = [...wildlifeLayers(), ...pisteLayers(), ...tourLayers(), ...pisteLineLayers()];
    const style = {
      version: 8,
      glyphs: "https://example.org/{fontstack}/{range}.pbf",
      sources: {
        "ski-wrz": wmtsSource("ch.bafu.wrz-wildruhezonen_portal"),
        "ski-wts": wmtsSource("ch.bafu.wrz-jagdbanngebiete_select"),
        "ski-areas": { type: "geojson", data: fc },
        "ski-pistes": { type: "geojson", data: fc },
        "ski-pistes-named": { type: "geojson", data: fc },
        "ski-tours": { type: "geojson", data: fc },
      },
      layers,
    };
    expect(validateStyleMin(style as never)).toEqual([]);
    const ids = new Set(layers.map((l) => l.id));
    for (const list of Object.values(SKI_LAYERS))
      for (const id of list) expect(ids.has(id)).toBe(true);
    expect(wmtsSource("x").tiles?.[0]).toMatch(/^https:\/\/wmts\.geo\.admin\.ch\/1\.0\.0\/x\//);
  });
});

// node:fs without @types/node (tests only), as in lifts.test.ts
type Fs = { existsSync(p: string): boolean; readFileSync(p: string, enc: string): string };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const existsSync = (p: string) => fs.existsSync(p);
const readFileSync = (p: string, enc: string) => fs.readFileSync(p, enc);

describe("real data files (pipeline/ski.py)", () => {
  const p = new URL("../data/ski-pistes.json", import.meta.url).pathname;
  const t = new URL("../data/ski-tours.json", import.meta.url).pathname;
  it.skipIf(!existsSync(p))("pistes: OSM data with heights from the model", () => {
    const d: unknown = JSON.parse(readFileSync(p, "utf8"));
    expect(isSkiPistesData(d)).toBe(true);
    if (!isSkiPistesData(d)) return;
    expect(d.pistes.length).toBeGreaterThan(3000);
    const ids = new Set(d.pistes.map((x) => x.id));
    for (const f of d.geo.features.slice(0, 500)) expect(ids.has(f.properties.id)).toBe(true);
    for (const x of d.pistes.slice(0, 500)) {
      expect(x.len).toBeGreaterThan(0);
      if (x.z0 != null) expect(x.z1!).toBeGreaterThanOrEqual(x.z0);
    }
    // the First (Grindelwald) and Engelberg have pistes
    const near = (lon: number, lat: number) =>
      d.geo.features.some((f) =>
        f.geometry.coordinates.some(
          ([x, y]) => Math.abs(x - lon) < 0.03 && Math.abs(y - lat) < 0.02,
        ),
      );
    expect(near(8.07, 46.66)).toBe(true);
    expect(near(8.43, 46.79)).toBe(true);
  });
  it.skipIf(!existsSync(t))("tours: every route lies on the network", () => {
    const d: unknown = JSON.parse(readFileSync(t, "utf8"));
    expect(isSkiToursData(d)).toBe(true);
    if (!isSkiToursData(d)) return;
    expect(d.routes.length).toBeGreaterThan(2000);
    const used = new Set<number>();
    for (const f of d.geo.features) for (const i of segRoutes(f.properties.r)) used.add(i);
    expect(used.size).toBe(d.routes.length);
    expect(Math.max(...used)).toBeLessThan(d.routes.length);
    expect(d.source.tours).toContain("Opendata BY");
  });
});
