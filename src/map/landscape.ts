import type * as maplibregl from "maplibre-gl";
import {
  areaLook,
  mixHex,
  colorReliefExpression,
  groundRamp,
  monthLook,
  seasonName,
  skyLook,
  sunPosition,
} from "../logic/landscape";
import { RELIEF_SRC } from "./tactical";

type MlMap = maplibregl.Map;
type Layer = maplibregl.LayerSpecification;

/**
 * Realistic terrain without an aerial photo (DECISIONS Nr. 84): ground colour by height and month
 * (MapLibre `color-relief` on the terrain model), forest/wood, rock, scree, glacier and water as
 * material colours from the swisstopo vector data, light by the sun in 3D, sky by season.
 * All changes are paint properties on existing layers: switching month or mode rebuilds no tile.
 */
export const RELIEF_TILES =
  "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.relief.vt/v1.0.0/tiles.json";

/** own layers of the realistic look (drawn below the swisstopo line work and the overlays) */
export const REAL_LAYERS = ["real-ground", "real-wood", "real-forest", "real-scree", "real-rock"];
/** paper-map fills of swisstopo's light base map that cover the ground colour */
export const PAPER_LAYERS = ["plan-hillshade_grey", "plan-hillshade_yellow", "plan-landcover"];

const ROCK_FILTER = ["==", ["get", "mask"], "rock"];
const SCREE_FILTER = ["==", ["get", "mask"], "scree"];

export function realLayers(month: number): Layer[] {
  const a = areaLook(month);
  const L = (l: unknown) => l as Layer;
  return [
    L({
      id: "real-ground",
      type: "color-relief",
      source: "hillshade",
      paint: {
        "color-relief-color": colorReliefExpression(groundRamp(month)),
        "color-relief-opacity": 1,
      },
    }),
    L({
      id: "real-wood",
      type: "fill",
      source: "swissbase",
      "source-layer": "landcover",
      filter: ["match", ["get", "subclass"], ["loose_forest", "woody_plant", "scrub"], true, false],
      paint: { "fill-color": a.open, "fill-opacity": a.openOpacity, "fill-antialias": false },
    }),
    L({
      id: "real-forest",
      type: "fill",
      source: "swissbase",
      "source-layer": "landcover",
      filter: ["==", ["get", "subclass"], "forest"],
      paint: { "fill-color": a.forest, "fill-opacity": a.forestOpacity, "fill-antialias": false },
    }),
    // scree and rock: swisstopo relief masks; within rock the swisstopo shading (luminosity) gives
    // the texture of ribs and gullies – real data, no invented noise
    L({
      id: "real-scree",
      type: "fill",
      source: RELIEF_SRC,
      "source-layer": "hillshade",
      minzoom: 9,
      filter: SCREE_FILTER,
      paint: {
        "fill-color": a.scree,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 10, a.screeOpacity],
        "fill-antialias": false,
      },
    }),
    L({
      id: "real-rock",
      type: "fill",
      source: RELIEF_SRC,
      "source-layer": "hillshade",
      minzoom: 9,
      filter: ROCK_FILTER,
      paint: {
        "fill-color": rockColor(a.rock, a.rockDark),
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 10, a.rockOpacity],
        "fill-antialias": false,
      },
    }),
  ];
}

/**
 * Rock colour from the swisstopo relief: within the rock mask the relief has two tones only
 * (luminosity 4 lit, 2 less lit; the rest of the structure is in the hachures and the hill
 * shading). Before Nr. 97 both mapped to nearly the same light grey, so rock looked flat; now the
 * two tones are set apart (style decision, Nr. 97).
 */
const rockColor = (light: string, dark: string) => [
  "match",
  ["to-number", ["get", "luminosity"], 0],
  4,
  light,
  2,
  mixHex(light, dark, 0.75),
  dark,
];

export interface LandscapeHandle {
  setMonth(month: number): void;
  setRealistic(on: boolean): void;
  /** 3D on/off: light from the sun (3D) or the classic north-west light (2D) */
  setTerrain(on: boolean): void;
  month(): number;
}

/**
 * Wire the realistic look. Layers come with the style ({@link realLayers}); the paper fills of the
 * base map arrive later (`addPlanLayers`) – call {@link LandscapeHandle.setRealistic} again then.
 */
export function attachLandscape(
  map: MlMap,
  opts: { month: number; realistic: boolean; terrain: boolean },
): LandscapeHandle {
  let month = opts.month;
  let realistic = opts.realistic;
  let terrain = opts.terrain;
  const set = (id: string, prop: string, v: unknown) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop as never, v as never);
  };
  /** the paper map's hachure colour, to restore it when the realistic look is switched off */
  let hachureInk: { v: unknown } | null = null;
  const vis = (id: string, on: boolean) => {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  };

  function applyColors(): void {
    const a = areaLook(month);
    set("real-ground", "color-relief-color", colorReliefExpression(groundRamp(month)));
    set("real-forest", "fill-color", a.forest);
    set("real-forest", "fill-opacity", a.forestOpacity);
    set("real-wood", "fill-color", a.open);
    set("real-wood", "fill-opacity", a.openOpacity);
    set("real-scree", "fill-color", a.scree);
    set("real-scree", "fill-opacity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      9,
      0,
      10,
      a.screeOpacity,
    ]);
    set("real-rock", "fill-color", rockColor(a.rock, a.rockDark));
    set("real-rock", "fill-opacity", [
      "interpolate",
      ["linear"],
      ["zoom"],
      9,
      0,
      10,
      a.rockOpacity,
    ]);
    if (realistic) {
      set("tk-glacier", "fill-color", a.glacier);
      set("tk-glacier", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 6, 0.75, 12, 0.92]);
      set("lakes", "fill-color", a.water);
      set("lakes", "fill-outline-color", "#6f9db8");
      set("plan-water", "fill-color", a.water);
      // swisstopo scree dots and rock hachures stay as tactical marks, but quieter on the materials
      for (const id of ["plan-scree_z11", "plan-scree_z13", "plan-scree_z15", "plan-scree_z17"])
        set(id, "fill-opacity", ["interpolate", ["linear"], ["zoom"], 11, 0, 12, 0.12, 14, 0.16]);
      set("plan-hachure", "fill-opacity", [
        "interpolate",
        ["linear"],
        ["zoom"],
        9,
        0,
        11,
        0.12,
        14,
        0.16,
        16,
        0.12,
      ]);
      // hachures as rock structure: dark rock grey instead of the ink of the paper map (Nr. 97)
      if (!hachureInk && map.getLayer("plan-hachure"))
        hachureInk = { v: map.getPaintProperty("plan-hachure", "fill-color") ?? "#000000" };
      set("plan-hachure", "fill-color", "#3f3d38");
      map.setSky(skyLook(month) as maplibregl.SkySpecification);
    }
    applyLight();
  }

  /** Hill shading: 2D classic light from the north-west (no relief inversion), 3D light from the sun. */
  function applyLight(): void {
    if (!map.getLayer("relief")) return;
    if (!realistic) {
      // paper look of DECISIONS Nr. 78
      set("relief", "hillshade-method", "multidirectional");
      set("relief", "hillshade-illumination-direction", 335);
      set("relief", "hillshade-illumination-altitude", 45);
      set("relief", "hillshade-exaggeration", [
        "interpolate",
        ["linear"],
        ["zoom"],
        6,
        0.6,
        9,
        0.38,
        12,
        0.2,
      ]);
      set("relief", "hillshade-shadow-color", "rgba(55, 66, 78, 0.38)");
      set("relief", "hillshade-highlight-color", "rgba(255, 250, 240, 0.12)");
      set("relief", "hillshade-accent-color", "rgba(20, 24, 30, 0.15)");
      return;
    }
    const sun = sunPosition(month);
    const dir = terrain ? sun.azimuth : 315;
    // low winter sun: longer, harder shadows; clamp so north faces never go black
    const alt = terrain ? Math.max(18, Math.min(50, sun.altitude)) : 40;
    set("relief", "hillshade-method", "multidirectional");
    set("relief", "hillshade-illumination-anchor", "map");
    // one light, like the paper look (MapLibre interpolates paint values of the same length only)
    set("relief", "hillshade-illumination-direction", dir);
    set("relief", "hillshade-illumination-altitude", alt);
    set("relief", "hillshade-shadow-color", "rgba(24, 34, 48, 0.5)");
    set("relief", "hillshade-highlight-color", "rgba(255, 246, 225, 0.22)");
    set("relief", "hillshade-accent-color", "rgba(20, 26, 34, 0.2)");
    set("relief", "hillshade-exaggeration", [
      "interpolate",
      ["linear"],
      ["zoom"],
      6,
      0.7,
      9,
      0.55,
      12,
      0.5,
      15,
      0.45,
    ]);
  }

  function applyMode(): void {
    for (const id of REAL_LAYERS) vis(id, realistic);
    for (const id of PAPER_LAYERS) vis(id, !realistic);
    if (!realistic) {
      // back to the paper colours of DECISIONS Nr. 78
      set("tk-glacier", "fill-color", "#e9f3f9");
      set("tk-glacier", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 6, 0.55, 12, 0.7]);
      set("lakes", "fill-color", "#c4dced");
      set("lakes", "fill-outline-color", "#93bedf");
      set("plan-water", "fill-color", [
        "interpolate",
        ["exponential", 1.5],
        ["zoom"],
        4,
        "rgb(209, 228, 240)",
        10,
        "rgb(199, 224, 245)",
      ]);
      for (const id of ["plan-scree_z11", "plan-scree_z13", "plan-scree_z15", "plan-scree_z17"])
        set(id, "fill-opacity", ["interpolate", ["linear"], ["zoom"], 11, 0, 12, 0.2, 14, 0.25]);
      set("plan-hachure", "fill-opacity", [
        "interpolate",
        ["linear"],
        ["zoom"],
        9,
        0,
        11,
        0.28,
        14,
        0.3,
        16,
        0.2,
      ]);
      if (hachureInk) set("plan-hachure", "fill-color", hachureInk.v);
    }
    applyColors();
    document.dispatchEvent(new CustomEvent("wr:landscape", { detail: { month, realistic } }));
  }

  applyMode();
  return {
    setMonth(m) {
      if (m === month) return;
      month = m;
      applyColors();
      document.dispatchEvent(new CustomEvent("wr:landscape", { detail: { month, realistic } }));
    },
    setRealistic(on) {
      realistic = on;
      applyMode();
    },
    setTerrain(on) {
      terrain = on;
      applyLight();
    },
    month: () => month,
  };
}

const MONTH_NAME = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];

/** Legend section for the realistic terrain (season, snow line, what the colours mean). */
export function landscapeLegendHtml(month: number): string {
  const l = monthLook(month);
  const snow =
    l.snow0 >= 2900
      ? `Schnee erst ab ≈ ${Math.round(l.snow0 / 100) * 100} m`
      : `Schnee ab ≈ ${Math.round(l.snow0 / 100) * 100} m`;
  return `<p class="legend-head" id="legend-real">Gelände: ${seasonName(month)} (${MONTH_NAME[month - 1]})</p>
    <p class="legend-note">Farben nach Höhe und Jahreszeit, Wald, Fels, Geröll, Gletscher und Gewässer aus den swisstopo-Daten.
    ${snow} – typischer Wert für den Monat, keine aktuelle Schneelage. Saison wie im Filter „Saison“.</p>`;
}
