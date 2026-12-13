/**
 * Photos of places along the routes and of peaks (data/photos.json, pipeline/photos.py).
 * Only openly licensed files from Wikimedia Commons: the Wikidata image (P18) of the object, or a
 * Commons file taken ≤ 300 m from it whose title/category names the place. Pure functions.
 */

/**
 * Photos are hidden for now (Jan, 2026-12-13: a tested photo did not fit the place). Data and code stay;
 * set to true to show the gallery, the photo in POI pop-ups and the peak click with look-around again.
 */
export const PHOTOS_SHOWN = false;

export type PhotoSource = "wikidata-p18" | "commons-geo";
export type PhotoKind = "peak" | "hut" | "viewpoint" | "waterfall" | "lake";

export interface Photo {
  file: string;
  /** thumbnail on upload.wikimedia.org at `thumb_width` px */
  thumb: string;
  w: number | null;
  h: number | null;
  author: string | null;
  license: string;
  license_url: string | null;
  /** file page on Commons */
  page: string | null;
  source: PhotoSource;
  /** commons-geo: name found in the file title or in a category */
  match?: "title" | "category";
  /** photo coordinate (camera or object position on Commons), if any */
  lon?: number;
  lat?: number;
  /** distance photo coordinate → place, m */
  dist_m?: number;
  wikidata?: string;
}

export interface PhotoPlace {
  /** OSM object "node/123", "way/4", "relation/5" */
  id: string;
  kind: PhotoKind;
  name: string | null;
  lon: number;
  lat: number;
  ele?: number;
  wikidata?: string;
  photo: Photo;
}

export interface PhotosData {
  format: 1;
  retrieved: string;
  thumb_width: number;
  rules: { radius_m: number; wikidata_max_m: number; licenses: string; min_width_px: number };
  objects: PhotoPlace[];
  /** route id → [object id, km along the route], sorted by km */
  routes: Record<string, [string, number][]>;
}

export function isPhotosData(d: unknown): d is PhotosData {
  const x = d as Partial<PhotosData> | null;
  return (
    !!x &&
    x.format === 1 &&
    Array.isArray(x.objects) &&
    typeof x.routes === "object" &&
    x.routes !== null &&
    typeof x.thumb_width === "number"
  );
}

export interface PhotoIndex {
  data: PhotosData;
  byId: Map<string, PhotoPlace>;
  /** folded name → peaks with that name */
  peaksByName: Map<string, PhotoPlace[]>;
}

/** Same folding as pipeline/photos.py `fold` (accents, umlaut spellings, punctuation). */
export function foldName(s: string): string {
  const t = s
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ue/g, "u")
    .replace(/ae/g, "a")
    .replace(/oe/g, "o");
  return (t.match(/[a-z0-9]+/g) ?? []).join(" ");
}

export function indexPhotos(data: PhotosData): PhotoIndex {
  const byId = new Map<string, PhotoPlace>();
  const peaksByName = new Map<string, PhotoPlace[]>();
  for (const o of data.objects) {
    byId.set(o.id, o);
    if (o.kind === "peak" && o.name) {
      const k = foldName(o.name);
      const l = peaksByName.get(k);
      if (l) l.push(o);
      else peaksByName.set(k, [o]);
    }
  }
  return { data, byId, peaksByName };
}

/** Great-circle distance in metres. */
export function distM(aLon: number, aLat: number, bLon: number, bLat: number): number {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}

/** OSM object id from a POI link ("https://www.openstreetmap.org/node/1" → "node/1"). */
export function osmIdOf(url: string | null | undefined): string | null {
  const m = /^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/(\d+)$/.exec(url ?? "");
  return m ? `${m[1]}/${m[2]}` : null;
}

export interface GalleryItem {
  place: PhotoPlace;
  km: number;
}

/** Photos along one route, in walking order; at most `max` (peaks and lakes first when cut). */
export function routeGallery(ix: PhotoIndex, routeId: string, max = 8): GalleryItem[] {
  const list = (ix.data.routes[routeId] ?? [])
    .map(([id, km]) => ({ place: ix.byId.get(id), km }))
    .filter((x): x is GalleryItem => !!x.place);
  // the same place twice (e.g. there and back): once, first passage
  const seen = new Set<string>();
  const uniq = list.filter((x) => !seen.has(x.place.id) && !!seen.add(x.place.id));
  if (uniq.length <= max) return uniq;
  const rank: Record<PhotoKind, number> = { peak: 0, lake: 1, waterfall: 2, hut: 3, viewpoint: 4 };
  const keep = new Set(
    [...uniq]
      .sort((a, b) => rank[a.place.kind] - rank[b.place.kind] || a.km - b.km)
      .slice(0, max)
      .map((x) => x.place.id),
  );
  return uniq.filter((x) => keep.has(x.place.id));
}

/**
 * Photo for a peak clicked in the map (swisstopo name and position): an OSM peak with the same
 * name (folded) within `radiusM`. Several: the nearest. No name match → null (no guessing).
 */
export function peakPhoto(
  ix: PhotoIndex,
  name: string | null | undefined,
  lon: number,
  lat: number,
  radiusM = 300,
): PhotoPlace | null {
  if (!name) return null;
  const cands = ix.peaksByName.get(foldName(name)) ?? [];
  let best: PhotoPlace | null = null;
  let bestD = Infinity;
  for (const c of cands) {
    const d = distM(lon, lat, c.lon, c.lat);
    if (d <= radiusM && d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/** Thumbnail of another standard width from the stored one ("…/500px-x.jpg" → "…/250px-x.jpg"). */
export function thumbAt(url: string, from: number, to: number): string {
  // last path part "500px-x.jpg" or, for TIFF/PDF pages, "lossy-page1-500px-x.tif.jpg"
  return url.replace(new RegExp(`/((?:lossy-|lossless-)?(?:page\\d+-)?)${from}px-`), `/$1${to}px-`);
}

export const SOURCE_LABEL: Record<PhotoSource, string> = {
  "wikidata-p18": "Wikidata-Bild des Orts",
  "commons-geo": "Wikimedia Commons, nahe aufgenommen",
};

/** One line under every picture: "Foto: Author, CC BY-SA 4.0, Wikimedia Commons". */
export function attributionText(p: Photo): string {
  return [`Foto: ${p.author ?? "Urheber unbekannt"}`, p.license, "Wikimedia Commons"].join(", ");
}

/** Why this photo belongs to the place (shown with the picture). */
export function provenanceText(p: Photo, place: Pick<PhotoPlace, "kind">): string {
  if (p.source === "wikidata-p18") return "Bild des Orts auf Wikidata";
  const where =
    p.dist_m != null
      ? `${p.dist_m < 20 ? "am Ort" : `${Math.round(p.dist_m / 10) * 10} m vom ${place.kind === "lake" ? "Ufer" : "Ort"}`} aufgenommen`
      : "nahe aufgenommen";
  return `${where}, ${p.match === "category" ? "Commons-Kategorie" : "Dateiname"} nennt den Ort`;
}
