import type { Place, StartPlace } from "../types";
import { START_CITIES } from "./cities";
import { normalizeText } from "./text";

/** Candidate of the "Start ab" combobox (precomputed normalized name). */
export interface PlaceOption extends StartPlace {
  /** unique key (kind + name) */
  key: string;
  norm: string;
}

const toOption = (p: StartPlace): PlaceOption => ({
  ...p,
  key: `${p.kind}:${p.name}`,
  norm: normalizeText(p.name),
});

/** The 9 big cities first (DECISIONS 32), then all places from places.json in de-CH order. */
export function buildPlaceOptions(places: Place[]): PlaceOption[] {
  const cities = START_CITIES.map((c) =>
    toOption({ name: c.name, lat: c.lat, lon: c.lon, kind: "city" }),
  );
  const coll = new Intl.Collator("de-CH", { sensitivity: "base", numeric: true });
  const seen = new Set<string>();
  const rest: PlaceOption[] = [];
  for (const p of places) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !p.name) continue;
    const o = toOption({ name: p.name, lat: p.lat, lon: p.lon, kind: p.kind });
    if (seen.has(o.key)) continue;
    seen.add(o.key);
    rest.push(o);
  }
  rest.sort((a, b) => coll.compare(a.name, b.name));
  return [...cities, ...rest];
}

/**
 * Type-ahead search (diacritics-insensitive). Ranking: query = whole first word, name starts with
 * the query, a later word starts with it, substring.
 * Empty query → the first `limit` options (the cities).
 */
export function searchPlaces(options: PlaceOption[], query: string, limit = 30): PlaceOption[] {
  const q = normalizeText(query).trim();
  if (!q) return options.slice(0, limit);
  const SEP = /[\s\-./(,]/;
  // 0: whole first word ("Bern" → "Bern Wankdorf"), 1: prefix ("Bernrain"), 2: later word, 3: substring
  const ranks: PlaceOption[][] = [[], [], [], []];
  for (const o of options) {
    const i = o.norm.indexOf(q);
    if (i < 0) continue;
    const end = o.norm[i + q.length];
    if (i === 0) ranks[end === undefined || SEP.test(end) ? 0 : 1].push(o);
    else if (SEP.test(o.norm[i - 1])) ranks[2].push(o);
    else ranks[3].push(o);
  }
  // within a rank: cities first, then shorter names ("Zürich HB" before "Zürich Binz")
  const byLen = (a: PlaceOption, b: PlaceOption) =>
    Number(b.kind === "city") - Number(a.kind === "city") || a.norm.length - b.norm.length;
  for (const r of ranks.slice(0, 3)) r.sort(byLen);
  return ranks.flat().slice(0, limit);
}
