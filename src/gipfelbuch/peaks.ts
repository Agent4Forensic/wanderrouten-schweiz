/**
 * Summit search of the Gipfelbuch: the named summits of swissNAMES3D (© swisstopo) with height and
 * position, from data/summitpaths.json (9'845 summits, the same file as „Weg zum Gipfel“). Each hit
 * names the nearest station (data/places.json) so summits of the same name can be told apart.
 */
import { parseSummitWays, type SummitWayDoc } from "../logic/summitways";

export interface Peak {
  name: string;
  ele: number;
  lon: number;
  lat: number;
  /** swissNAMES3D type: Hauptgipfel, Gipfel, Alpiner Gipfel, Hügel */
  type: string;
  /** nearest station within 15 km, "" if none; filled for shown hits only ({@link withNear}) */
  near?: string;
  /** folded name for the search */
  key: string;
}

export interface Place {
  name: string;
  lon: number;
  lat: number;
}

/** lower case, without accents, ß → ss: "Piz Badïle" and "piz badile" match */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const KM_LAT = 111.2;

/** Nearest place within `maxKm` (plain equirectangular distance, good enough at this scale). */
export function nearestPlace(lon: number, lat: number, places: Place[], maxKm = 15): string {
  const kx = KM_LAT * Math.cos((lat * Math.PI) / 180);
  let best = "";
  let bd = maxKm * maxKm;
  for (const p of places) {
    const dx = (p.lon - lon) * kx;
    const dy = (p.lat - lat) * KM_LAT;
    const d = dx * dx + dy * dy;
    if (d < bd) {
      bd = d;
      best = p.name;
    }
  }
  return best;
}

/** Fill `near` (once per summit). */
export function withNear(p: Peak, places: Place[]): Peak {
  p.near ??= nearestPlace(p.lon, p.lat, places);
  return p;
}

export function buildPeaks(doc: SummitWayDoc): Peak[] {
  return parseSummitWays(doc)
    .filter((s) => s.name && Number.isFinite(s.ele) && Number.isFinite(s.lon))
    .map((s) => ({
      name: s.name,
      ele: s.ele,
      lon: s.lon,
      lat: s.lat,
      type: s.type,
      key: fold(s.name),
    }));
}

/**
 * Hits for a query: whole-name match first, then names starting with it, then a word starting with
 * it, then anywhere; within a group the higher summit first.
 */
export function searchPeaks(peaks: Peak[], query: string, limit = 12): Peak[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const scored: { p: Peak; s: number }[] = [];
  for (const p of peaks) {
    let s = -1;
    if (p.key === q) s = 0;
    else if (p.key.startsWith(q)) s = 1;
    else if (p.key.includes(" " + q)) s = 2;
    else if (p.key.includes(q)) s = 3;
    if (s >= 0) scored.push({ p, s });
  }
  scored.sort((a, b) => a.s - b.s || b.p.ele - a.p.ele || a.p.name.localeCompare(b.p.name));
  return scored.slice(0, limit).map((x) => x.p);
}

export interface PeakData {
  peaks: Peak[];
  places: Place[];
}

let cache: Promise<PeakData> | null = null;

/** Load summits and stations once (relative to the page, works in the app and the web build). */
export function loadPeaks(): Promise<PeakData> {
  cache ??= (async () => {
    const base = document.baseURI;
    const [s, p] = await Promise.all([
      fetch(new URL("./data/summitpaths.json", base)),
      fetch(new URL("./data/places.json", base)).catch(() => null),
    ]);
    if (!s.ok) throw new Error(`summitpaths ${s.status}`);
    const doc = (await s.json()) as SummitWayDoc;
    const places = p?.ok ? ((await p.json()) as Place[]) : [];
    return { peaks: buildPeaks(doc), places };
  })();
  cache.catch(() => (cache = null));
  return cache;
}
