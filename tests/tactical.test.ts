import { describe, expect, it } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import {
  coverOf,
  gradientAt,
  nearestOnLine,
  slopeClass,
  surroundingsText,
  trailFacts,
  wayKind,
} from "../src/logic/trailinfo";
import { createStyle } from "../src/map/basemap";
import { DEFAULT_OVERLAYS, OVERLAY_LAYERS } from "../src/map/overlays";
import { tacticalLegendHtml, TRAIL_LAYERS } from "../src/map/tactical";

describe("trail facts from the swisstopo base tiles", () => {
  it("maps sac_scale to the signalised category", () => {
    expect(trailFacts({ sac_scale: "hiking", class: "track" }).catLabel).toBe("Wanderweg");
    expect(trailFacts({ sac_scale: "mountain_hiking", class: "path" }).cat).toBe(1);
    expect(trailFacts({ sac_scale: "alpine_hiking", class: "trail" }).catLabel).toBe(
      "Alpinwanderweg",
    );
    expect(trailFacts({ class: "path" }).catLabel).toBe("nicht signalisiert");
  });
  it("names the kind of way, surface and structures only from attributes", () => {
    const road = trailFacts({ sac_scale: "hiking", class: "minor", surface: "paved" });
    expect(road.kindLabel).toBe("Strasse");
    expect(road.surface).toBe("Hartbelag");
    const path = trailFacts({ sac_scale: "hiking", class: "footway", surface: "unpaved" });
    expect(path.kindLabel).toBe("Fussweg / Pfad");
    expect(path.surface).toBe("Naturbelag");
    // no surface attribute: not guessed
    expect(trailFacts({ sac_scale: "alpine_hiking", class: "trail" }).surface).toBe("ungeprüft");
    expect(trailFacts({ class: "unknown_class" }).kindLabel).toBe("ungeprüft");
    expect(trailFacts({ class: "footway", brunnel: "bridge" }).structure).toBe("Brücke");
    expect(trailFacts({ class: "footway", subclass: "steps" }).structure).toBe("Treppe");
    expect(
      trailFacts({ class: "mask_terrain", subclass: "mask_scree_footway", sac_scale: "hiking" }),
    ).toMatchObject({ kind: "pfad", ground: "über Geröll" });
    expect(trailFacts({ class: "mask_terrain", subclass: "mask_rock_footway" }).ground).toBe(
      "über Fels",
    );
  });
  it("sorts every class into exactly one kind", () => {
    expect(wayKind("track")).toBe("fahrweg");
    expect(wayKind("tertiary")).toBe("strasse");
    expect(wayKind("via_ferrata")).toBe("wegspur");
    expect(wayKind(undefined)).toBeNull();
  });
});

describe("gradient along a 3D line", () => {
  // 200 m due north (≈ 0.0018093°), climbing 40 m evenly → 20 %
  const line = {
    lon: [8, 8, 8],
    lat: [46, 46.00090466, 46.00180932],
    z: [1000, 1020, 1040],
  };
  it("measures percent over the window", () => {
    const n = nearestOnLine(line, 8.0001, 46.0009);
    expect(n.dist).toBeLessThan(10);
    expect(n.at).toBeGreaterThan(95);
    expect(gradientAt(line, n.at)).toBeCloseTo(20, 0);
  });
  it("keeps the window inside the line at its ends", () => {
    expect(gradientAt(line, 0)).toBeCloseTo(20, 0);
    expect(gradientAt(line, 200)).toBeCloseTo(20, 0);
  });
  it("refuses lines too short to measure", () => {
    expect(gradientAt({ lon: [8, 8], lat: [46, 46.0001], z: [1, 2] }, 5)).toBeNull();
  });
  it("classes are by absolute value", () => {
    expect(slopeClass(3)).toBe("flach");
    expect(slopeClass(-12)).toBe("mässig steil");
    expect(slopeClass(20)).toBe("steil");
    expect(slopeClass(-30)).toBe("sehr steil");
    expect(slopeClass(55)).toBe("extrem steil");
  });
});

describe("surroundings only from map data", () => {
  it("reads landcover, scree and hachures", () => {
    expect(coverOf("landcover", { class: "wood" })).toBe("wald");
    expect(coverOf("landcover", { class: "ice" })).toBe("gletscher");
    expect(coverOf("scree", { weight: 5 })).toBe("geroell");
    expect(coverOf("hachure", { class: 1 })).toBe("fels");
    expect(coverOf("landcover", { class: "farmland" })).toBeNull();
    expect(coverOf("transportation", {})).toBeNull();
  });
  it("never invents a meadow", () => {
    expect(surroundingsText([])).not.toMatch(/Wiese/);
    expect(surroundingsText(["wald", "fels", "wald"])).toBe("Wald, Fels");
  });
});

describe("one tactical map", () => {
  const style = createStyle();
  it("is a valid MapLibre style", () => {
    expect(validateStyleMin(style)).toEqual([]);
  });
  it("has no raster map looks left (only the check image and the slope layer)", () => {
    const rasters = Object.entries(style.sources)
      .filter(([, s]) => s.type === "raster")
      .map(([k]) => k);
    expect(rasters.sort()).toEqual(["hangneigung", "luftbild"]);
    const hidden = style.layers.filter((l) => l.layout?.visibility === "none").map((l) => l.id);
    expect(hidden).toEqual(expect.arrayContaining(["luftbild", "slope30"]));
  });
  it("draws the hiking network from vector tiles, toggled as one group", () => {
    for (const id of TRAIL_LAYERS) {
      const l = style.layers.find((x) => x.id === id);
      expect(l && "source" in l && l.source).toBe("swissbase");
    }
    // plus the "Weg zum Gipfel" marks (map/summitways.ts, Nr. 101) and the ways only one source
    // knows (map/wayengine.ts, Nr. 108), added at runtime
    expect(OVERLAY_LAYERS.trails).toEqual([
      ...TRAIL_LAYERS,
      "tk-summit-way",
      "we-halo",
      "we-line",
      "we-hit",
    ]);
    expect(DEFAULT_OVERLAYS.trails).toBe(true);
    expect(DEFAULT_OVERLAYS.slope).toBe(false);
    expect(DEFAULT_OVERLAYS.luftbild).toBe(false);
  });
  it("every toggled layer exists in the style (or is added later from the light base map)", () => {
    const ids = new Set(style.layers.map((l) => l.id));
    const later = /^(lifts|pt-stops|trailslope|avalanche|tk-summit-way|huts-|we-)/;
    for (const list of Object.values(OVERLAY_LAYERS))
      for (const id of list) if (!later.test(id)) expect(ids.has(id), id).toBe(true);
  });
  it("legend explains category, kind of way and the slope classes", () => {
    const html = tacticalLegendHtml();
    for (const t of ["Bergwanderweg", "Fahrweg", "Fussweg / Pfad", "Hütte", "Geröll", "30–35°"])
      expect(html).toContain(t);
  });
});
