/**
 * Realistic landscape colours without an aerial photo (DECISIONS Nr. 84).
 *
 * Everything drawn comes from real data – height (terrain model), landcover, rock, scree, glacier and
 * water (swisstopo vector tiles). This module only decides the *colours*: by height and by month.
 *
 * - Summer colours: medians read from SWISSIMAGE samples (16 tiles z14, classes from the swisstopo
 *   vector tiles, 250-m height bands; colour values only, no picture is shown), brightened for the
 *   map (×≈1.35) so that labels and paths stay readable. See DECISIONS Nr. 84.
 * - Other months, snow line, green-up and autumn colours: own derivation from typical values for the
 *   Swiss Alps (marked as such; not a measurement of the current snow cover).
 */

export type Rgb = [number, number, number];

export const hexToRgb = (hex: string): Rgb => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
export const rgbToHex = (c: Rgb): string =>
  "#" +
  c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const mixHex = (a: string, b: string, t: number): string =>
  rgbToHex(mixRgb(hexToRgb(a), hexToRgb(b), Math.max(0, Math.min(1, t))));

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Season of the map from the season filter: the month the landscape is drawn for.
 * - nothing chosen (all year) → today's month
 * - today's month is among the chosen ones → today's month (the real "now")
 * - otherwise the middle of the chosen run of months (Dec, Jan, Feb → Jan), across the year end
 */
export function landscapeMonth(months: readonly number[], today = new Date()): number {
  const now = today.getMonth() + 1;
  const ms = [...new Set(months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort(
    (a, b) => a - b,
  );
  if (!ms.length || ms.includes(now)) return now;
  // longest circular run of consecutive months; its middle month
  let best: number[] = [];
  for (const start of ms) {
    if (ms.includes(((start + 10) % 12) + 1)) continue; // not the start of a run
    const run = [start];
    while (ms.includes((run[run.length - 1] % 12) + 1) && run.length < 12)
      run.push((run[run.length - 1] % 12) + 1);
    if (run.length > best.length) best = run;
  }
  if (!best.length) best = ms; // all 12 months: no run start
  return best[Math.floor((best.length - 1) / 2)];
}

export type SeasonName = "Winter" | "Frühling" | "Sommer" | "Herbst";
export const seasonName = (month: number): SeasonName =>
  month === 12 || month <= 2
    ? "Winter"
    : month <= 5
      ? "Frühling"
      : month <= 8
        ? "Sommer"
        : month <= 11
          ? "Herbst"
          : "Winter";

/**
 * Per month: typical heights (m) for the Swiss Alps, north side – own derivation, see DECISIONS Nr. 84.
 * - `snow0`/`snow1`: snow starts / closed snow cover (seasonal snow line, typical mean values)
 * - `green`: meadows below are green, above still brown (spring) or already yellow (autumn)
 * - `autumn`: 0–1 autumn colour of broadleaf trees; `larch`: 0–1 golden larches; `bare`: 0–1 broadleaf
 *   trees without leaves
 */
export interface MonthLook {
  month: number;
  snow0: number;
  snow1: number;
  green: number;
  /** colour above the green-up line: straw (after snow melt) or tawny (autumn) */
  dormant: "straw" | "tawny";
  autumn: number;
  larch: number;
  bare: number;
}

const LOOKS: Omit<MonthLook, "month">[] = [
  /* Jan */ { snow0: 750, snow1: 1050, green: 400, dormant: "straw", autumn: 0, larch: 0, bare: 1 },
  /* Feb */ { snow0: 850, snow1: 1150, green: 450, dormant: "straw", autumn: 0, larch: 0, bare: 1 },
  /* Mar */ {
    snow0: 1150,
    snow1: 1550,
    green: 650,
    dormant: "straw",
    autumn: 0,
    larch: 0,
    bare: 0.9,
  },
  /* Apr */ {
    snow0: 1600,
    snow1: 2050,
    green: 1000,
    dormant: "straw",
    autumn: 0,
    larch: 0,
    bare: 0.4,
  },
  /* May */ {
    snow0: 2100,
    snow1: 2550,
    green: 1650,
    dormant: "straw",
    autumn: 0,
    larch: 0,
    bare: 0,
  },
  /* Jun */ {
    snow0: 2600,
    snow1: 2950,
    green: 2300,
    dormant: "straw",
    autumn: 0,
    larch: 0,
    bare: 0,
  },
  /* Jul */ {
    snow0: 3000,
    snow1: 3350,
    green: 2900,
    dormant: "straw",
    autumn: 0,
    larch: 0,
    bare: 0,
  },
  /* Aug */ {
    snow0: 3100,
    snow1: 3450,
    green: 2900,
    dormant: "tawny",
    autumn: 0,
    larch: 0,
    bare: 0,
  },
  /* Sep */ {
    snow0: 2900,
    snow1: 3250,
    green: 2250,
    dormant: "tawny",
    autumn: 0.15,
    larch: 0.2,
    bare: 0,
  },
  /* Oct */ {
    snow0: 2300,
    snow1: 2700,
    green: 1500,
    dormant: "tawny",
    autumn: 0.8,
    larch: 1,
    bare: 0.1,
  },
  /* Nov */ {
    snow0: 1400,
    snow1: 1800,
    green: 700,
    dormant: "straw",
    autumn: 0.5,
    larch: 0.4,
    bare: 0.7,
  },
  /* Dec */ { snow0: 900, snow1: 1200, green: 400, dormant: "straw", autumn: 0, larch: 0, bare: 1 },
];

export function monthLook(month: number): MonthLook {
  const m = Math.min(12, Math.max(1, Math.round(month)));
  return { month: m, ...LOOKS[m - 1] };
}

/**
 * Summer colours of open land (meadow, pasture, alpine grass) by height: SWISSIMAGE medians of the
 * class "offen" (no forest, rock, scree, glacier, water, settlement), ×≈1.35 brighter. Above 2'500 m
 * open land is mostly sparse grass between stones (grey in the samples).
 */
export const OPEN_SUMMER: [number, string][] = [
  [200, "#7a9563"],
  [500, "#789463"],
  [750, "#6f8a5b"],
  [1000, "#8c9f76"],
  [1250, "#879375"],
  [1500, "#819670"],
  [1750, "#8b9371"],
  [2000, "#979e77"],
  [2250, "#a9ad8c"],
  [2500, "#bcbdb0"],
  [2750, "#bdbbae"],
  [3250, "#c4bfb2"],
  [4800, "#c4bfb2"],
];
/** dormant meadow after the snow has gone (spring) and before (late autumn) */
const STRAW = "#a9a283";
/** alpine grass in September/October */
const TAWNY = "#b9a676";
/** fresh spring green in the valleys (April/May) */
const SPRING_GREEN = "#86ad5e";
/** snow: slightly blue-white, a touch greyer where it is thin */
export const SNOW = "#f3f6f8";
const SNOW_THIN = "#dfe4e6";

function rampColor(ramp: readonly [number, string][], e: number): Rgb {
  if (e <= ramp[0][0]) return hexToRgb(ramp[0][1]);
  for (let i = 1; i < ramp.length; i++) {
    const [e1, c1] = ramp[i];
    if (e <= e1) {
      const [e0, c0] = ramp[i - 1];
      return mixRgb(hexToRgb(c0), hexToRgb(c1), (e - e0) / (e1 - e0));
    }
  }
  return hexToRgb(ramp[ramp.length - 1][1]);
}

/** Colour of open ground at height `e` (m) in the given month (before the hill shading). */
export function groundColor(e: number, look: MonthLook): Rgb {
  let c = rampColor(OPEN_SUMMER, e);
  // spring: fresher green in the valleys
  if (look.month >= 4 && look.month <= 5)
    c = mixRgb(c, hexToRgb(SPRING_GREEN), 0.45 * (1 - smoothstep(look.green - 400, look.green, e)));
  // winter valleys without snow: dull, yellowish grass
  if (look.bare >= 0.7) c = mixRgb(c, hexToRgb(STRAW), 0.35);
  // above the green-up line: dormant straw or autumn tawny (only up to the rocky zone)
  const dormant =
    smoothstep(look.green - 150, look.green + 250, e) * (1 - smoothstep(2500, 2800, e));
  c = mixRgb(c, hexToRgb(look.dormant === "tawny" ? TAWNY : STRAW), 0.85 * dormant);
  // snow: thin at the snow line, closed above
  const s = smoothstep(look.snow0, look.snow1, e);
  if (s > 0) c = mixRgb(c, mixRgb(hexToRgb(SNOW_THIN), hexToRgb(SNOW), s), s);
  return c;
}

/** heights at which the ground colour is sampled for the colour ramp (m) */
const RAMP_HEIGHTS = [
  -100, 200, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3250, 3500, 4000, 4800,
];

/**
 * Colour ramp (height → colour) for the terrain colouring of the month, as `[height, hex]` stops in
 * rising order. Snow line and green-up line get extra stops, so the transitions stay where they belong.
 */
export function groundRamp(month: number): [number, string][] {
  const look = monthLook(month);
  const hs = new Set(RAMP_HEIGHTS);
  for (const h of [
    look.snow0,
    (look.snow0 + look.snow1) / 2,
    look.snow1,
    look.green - 150,
    look.green + 250,
  ])
    if (h > -100 && h < 4800) hs.add(Math.round(h));
  return [...hs].sort((a, b) => a - b).map((h) => [h, rgbToHex(groundColor(h, look))]);
}

/** MapLibre `color-relief-color` expression for a ramp. */
export function colorReliefExpression(ramp: readonly [number, string][]): unknown[] {
  return ["interpolate", ["linear"], ["elevation"], ...ramp.flat()];
}

/**
 * Colours of the landcover areas by month. Forest is drawn half-transparent over the ground colour,
 * so the height zone shows through: frosted above the snow line, golden in the larch belt in autumn.
 * Summer values from the SWISSIMAGE samples (forest median ≈ #3e4636, brightened); rest derived.
 */
export interface AreaLook {
  forest: string;
  forestOpacity: number;
  /** loose forest, woody plants, scrub (green alder, mountain pine) */
  open: string;
  openOpacity: number;
  rock: string;
  rockDark: string;
  rockOpacity: number;
  scree: string;
  screeOpacity: number;
  glacier: string;
  water: string;
}

export function areaLook(month: number): AreaLook {
  const l = monthLook(month);
  // conifers stay dark; broadleaf adds autumn colour, or bare grey-brown in winter
  let forest = "#566650";
  forest = mixHex(forest, "#7a6338", 0.55 * l.autumn);
  forest = mixHex(forest, "#5d5a4e", 0.45 * l.bare);
  if (l.month >= 4 && l.month <= 6) forest = mixHex(forest, "#5f7a48", 0.35);
  const winter = l.bare >= 0.7;
  return {
    forest,
    forestOpacity: winter ? 0.72 : 0.82,
    open: mixHex(mixHex("#6d7a55", "#8a7440", 0.5 * l.autumn), "#6a6656", 0.4 * l.bare),
    openOpacity: winter ? 0.42 : 0.55,
    rock: winter ? "#b3b4b1" : "#a6a49c",
    // less-lit rock tone darker than before Nr. 97 (SWISSIMAGE: rock in shade down to #2b2f39)
    rockDark: winter ? "#767a7d" : "#686963",
    rockOpacity: winter ? 0.7 : 0.88,
    scree: winter ? "#e6e9ea" : "#b7b5aa",
    screeOpacity: winter ? 0.45 : 0.78,
    glacier: "#eef3f6",
    water: "#86afc6",
  };
}

const rad = Math.PI / 180;

/**
 * Sun position (azimuth from north clockwise, altitude above the horizon, degrees) on the 21st of
 * the month at the given local solar hour, latitude 46.8° N (middle of Switzerland). Simple
 * declination formula (Cooper 1969), accurate to about a degree – enough for shading.
 */
export function sunPosition(
  month: number,
  hour = 14,
  lat = 46.8,
): { azimuth: number; altitude: number } {
  const doy = [21, 52, 80, 111, 141, 172, 202, 233, 264, 294, 325, 355][
    Math.min(12, Math.max(1, month)) - 1
  ];
  const decl = 23.44 * Math.sin(rad * ((360 / 365) * (284 + doy)));
  const ha = 15 * (hour - 12);
  const sinAlt =
    Math.sin(lat * rad) * Math.sin(decl * rad) +
    Math.cos(lat * rad) * Math.cos(decl * rad) * Math.cos(ha * rad);
  const alt = Math.asin(sinAlt);
  const cosAz =
    (Math.sin(decl * rad) - Math.sin(alt) * Math.sin(lat * rad)) /
    (Math.cos(alt) * Math.cos(lat * rad));
  let az = Math.acos(Math.max(-1, Math.min(1, cosAz))) / rad;
  if (ha > 0) az = 360 - az;
  return { azimuth: az, altitude: alt / rad };
}

/** Sky and haze by month: deeper blue in summer, paler and colder in winter. */
export function skyLook(month: number): Record<string, unknown> {
  const winter = seasonName(month) === "Winter";
  const autumn = seasonName(month) === "Herbst";
  return {
    "sky-color": winter ? "#7ea7cf" : "#5a93cf",
    "horizon-color": winter ? "#eef2f5" : autumn ? "#ece9e0" : "#e4ecf2",
    "fog-color": winter ? "#eceff1" : autumn ? "#e7e5dc" : "#e1e7e6",
    "sky-horizon-blend": 0.75,
    "horizon-fog-blend": 0.55,
    "fog-ground-blend": 0.6,
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 6, 1, 10, 0.6, 14, 0.2],
  };
}
