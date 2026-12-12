/**
 * Search over the targets file (data/trailgraph/targets.json.gz, pipeline/targets.py): names from
 * swissNAMES3D, OSM summit crosses, stations. Pure functions – used in the worker.
 */

export const TARGET_KINDS = [
  "peak",
  "pass",
  "viewpoint",
  "hut",
  "inn",
  "lift",
  "boat",
  "station",
  "waterfall",
  "place",
  "lake",
] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

export const KIND_LABEL: Record<TargetKind, string> = {
  peak: "Gipfel",
  pass: "Pass",
  viewpoint: "Aussichtspunkt",
  hut: "Hütte",
  inn: "Berggasthaus",
  lift: "Bergbahn",
  boat: "Schiffstation",
  station: "Bahnhof",
  waterfall: "Wasserfall",
  place: "Ort",
  lake: "See",
};

/** [name, kind, lon, lat, z|null, network_m (-1 = > 2 km), near, cross, snapLon?, snapLat?] */
export type TargetRow = [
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
];

export interface Target {
  name: string;
  kind: TargetKind;
  lon: number;
  lat: number;
  z: number | null;
  /** distance to the signposted network in metres; -1 = more than 2 km */
  networkM: number;
  near: string;
  cross: boolean;
  /** nearest network point (if within the snap limit) */
  snap: [number, number] | null;
}

export const fold = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");

export function rowToTarget(r: TargetRow): Target {
  return {
    name: r[0],
    kind: TARGET_KINDS[r[1]] ?? "place",
    lon: r[2],
    lat: r[3],
    z: r[4],
    networkM: r[5],
    near: r[6],
    cross: r[7] === 1,
    snap: r[8] != null && r[9] != null ? [r[8], r[9]] : null,
  };
}

/** words that filter by kind instead of matching names */
const KIND_WORDS: [RegExp, (r: TargetRow) => boolean][] = [
  [/^gipfelkreuz$|^kreuz$/, (r) => r[7] === 1],
  [/^gipfel$|^berg$|^spitze$/, (r) => r[1] === 0],
  [/^hutte$|^huette$|^hutten$/, (r) => r[1] === 3 || r[1] === 4],
  [/^see$/, (r) => r[1] === 10],
  [/^pass$/, (r) => r[1] === 1],
  [/^aussicht(spunkt)?$/, (r) => r[1] === 2],
  [/^bahnhof$|^station$/, (r) => r[1] === 7 || r[1] === 5],
];

export interface SearchIndex {
  rows: TargetRow[];
  folded: string[];
  /** name variants: the whole name, each part of "A / B / C" (languages), without a leading article */
  alts: string[][];
}

const ARTICLE = /^(?:le|la|les|l'|il|lo|el)\s*/;

function variants(folded: string): string[] {
  const out = new Set<string>([folded]);
  for (const part of folded.split(/\s+\/\s+/)) {
    const p = part.trim();
    if (!p) continue;
    out.add(p);
    // "Le Moléson" is an exact match for "Moléson"
    const bare = p.replace(ARTICLE, "");
    if (bare && bare !== p) out.add(bare);
  }
  return [...out];
}

export function buildIndex(rows: TargetRow[]): SearchIndex {
  const folded = rows.map((r) => fold(r[0]));
  return { rows, folded, alts: folded.map(variants) };
}

/**
 * Order among places of the same name: the summit before the pass/hut/viewpoint of that name, before
 * the village, before the station or cable car named after it ("Titlis" peak before "Titlis" lift).
 */
const KIND_RANK: Record<number, number> = {
  0: 0, // peak
  1: 0.3, // pass
  2: 0.3, // viewpoint
  3: 0.3, // hut
  4: 0.4, // inn
  8: 0.3, // waterfall
  10: 0.3, // lake
  9: 0.5, // place
  5: 0.8, // lift
  6: 0.8, // boat
  7: 0.8, // station
};

/** score of one name variant for the search terms (lower = better), null = no match */
function nameScore(name: string, terms: string[], phrase: string): number | null {
  let s = 0;
  for (const t of terms) {
    const at = name.indexOf(t);
    if (at < 0) return null;
    s += at === 0 ? (name.length === t.length ? 0 : 1) : /[\s\-/(']/.test(name[at - 1]) ? 2 : 4;
    // only in brackets: a qualifier, e.g. the valley station "Zermatt (Matterhorn Talstat.)"
    const open = name.lastIndexOf("(", at);
    if (open >= 0 && name.indexOf(")", open) >= at) s += 1.5;
  }
  if (name === phrase)
    s -= 2; // exact name first
  else if (name.startsWith(phrase)) s -= 1;
  return s;
}

/** Best matches for a query, near `center` first among equal matches. */
export function searchTargets(
  idx: SearchIndex,
  query: string,
  center: [number, number] | null,
  limit = 12,
): Target[] {
  const phrase = fold(query).trim();
  const words = fold(query)
    .split(/[\s,]+/)
    .filter(Boolean);
  const filters: ((r: TargetRow) => boolean)[] = [];
  const terms: string[] = [];
  for (const w of words) {
    const k = KIND_WORDS.find(([re]) => re.test(w));
    if (k) filters.push(k[1]);
    else terms.push(w);
  }
  if (!terms.length && !filters.length) return [];
  const scored: [number, number][] = [];
  for (let i = 0; i < idx.rows.length; i++) {
    const r = idx.rows[i];
    if (filters.length && !filters.every((f) => f(r))) continue;
    if (!idx.folded[i].includes(terms[0] ?? "")) continue; // quick reject
    let s = Infinity;
    for (const name of idx.alts[i]) {
      const v = nameScore(name, terms, phrase);
      if (v != null && v < s) s = v;
    }
    if (s === Infinity) continue;
    const exact = s <= -2;
    // not on the network: still listed (with explanation), lower – but a summit of exactly this
    // name stays above huts, villages and stations named after it
    if (r[8] == null) s += exact && r[1] === 0 ? 1 : 3;
    s += KIND_RANK[r[1]] ?? 0.5;
    if (center) {
      const dx = (r[2] - center[0]) * 0.68;
      const dy = r[3] - center[1];
      s += Math.min(3, Math.sqrt(dx * dx + dy * dy) / 0.5); // ~ +1 per 55 km
    }
    scored.push([s, i]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map(([, i]) => rowToTarget(idx.rows[i]));
}

/** "46.6234, 8.0512" (WGS84) or "2'640'000 / 1'160'000" (LV95) → [lon, lat] */
export function parseCoordinates(q: string): [number, number] | null {
  const nums = q.replace(/['’]/g, "").match(/-?\d+(?:[.,]\d+)?/g);
  if (!nums || nums.length !== 2) return null;
  const [a, b] = nums.map((n) => Number(n.replace(",", ".")));
  if (a > 2_400_000 && a < 2_900_000 && b > 1_000_000 && b < 1_350_000) return lv95ToWgs(a, b);
  if (b > 2_400_000 && b < 2_900_000 && a > 1_000_000 && a < 1_350_000) return lv95ToWgs(b, a);
  if (a >= 45 && a <= 48.5 && b >= 5 && b <= 11) return [b, a];
  if (b >= 45 && b <= 48.5 && a >= 5 && a <= 11) return [a, b];
  return null;
}

/** swisstopo approximate formulas (≈ 1 m in Switzerland) */
export function lv95ToWgs(E: number, N: number): [number, number] {
  const y = (E - 2_600_000) / 1e6;
  const x = (N - 1_200_000) / 1e6;
  const lam = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3;
  const phi =
    16.9023892 +
    3.238272 * x -
    0.270978 * y * y -
    0.002528 * x * x -
    0.0447 * y * y * x -
    0.014 * x ** 3;
  return [(lam * 100) / 36, (phi * 100) / 36];
}
