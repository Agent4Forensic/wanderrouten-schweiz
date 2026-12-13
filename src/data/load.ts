import type { Place, Route, TrackFeature } from "../types";
import { isLiftsData, type LiftsData } from "../logic/lifts";
import { isStopsData, type StopsData } from "../logic/stops";
import { indexPhotos, isPhotosData, PHOTOS_SHOWN, type PhotoIndex } from "../logic/photos";
import { fromLegacy, isOverviewData, type OverviewData } from "../map/overview";

// Relative URLs: work in dev (served from project root), in the static build and inside the Tauri app.
const BASE = "./data/";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const loadRoutes = () => getJson<Route[]>("routes.json");

export const loadPlaces = () => getJson<Place[]>("places.json");

/**
 * Overview lines snapped onto the hiking network (pipeline/snap.py): coarse first (zoomed out),
 * the fine file later from zoom 10. Without them (snap step not run) the old per-route overview.
 */
export async function loadOverview(): Promise<OverviewData> {
  try {
    const d = await getJson<unknown>("overview-coarse.geojson");
    if (isOverviewData(d)) return d;
  } catch {
    // fall through to the old file
  }
  return fromLegacy(
    await getJson<
      GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, { id: string }>
    >("tracks-overview.geojson"),
  );
}

export async function loadOverviewFine(): Promise<OverviewData | null> {
  try {
    const d = await getJson<unknown>("overview-fine.geojson");
    return isOverviewData(d) ? d : null;
  } catch {
    return null;
  }
}

const trackCache = new Map<string, Promise<TrackFeature>>();

export function loadTrack(id: string): Promise<TrackFeature> {
  let p = trackCache.get(id);
  if (!p) {
    p = getJson<{ features: TrackFeature[] }>(`tracks/${id}.geojson`).then((fc) => fc.features[0]);
    trackCache.set(id, p);
    p.catch(() => trackCache.delete(id));
  }
  return p;
}

let liftsP: Promise<LiftsData | null> | null = null;

/** Mountain transport (pipeline/lifts.py), loaded once; null if missing or in an unknown format. */
export function loadLifts(): Promise<LiftsData | null> {
  liftsP ??= getJson<unknown>("lifts.json")
    .then((d) => (isLiftsData(d) ? d : null))
    .catch(() => null);
  return liftsP;
}

let stopsP: Promise<StopsData | null> | null = null;

/** Timetable stops with their lines (pipeline/stops.py), loaded once; null if missing. */
export function loadStops(): Promise<StopsData | null> {
  stopsP ??= getJson<unknown>("stops.json")
    .then((d) => (isStopsData(d) ? d : null))
    .catch(() => null);
  return stopsP;
}

let photosP: Promise<PhotoIndex | null> | null = null;

/**
 * Photo references (pipeline/photos.py: Wikidata image or Commons file near the place), loaded once
 * on first use (detail gallery, peak click); null if missing or in an unknown format.
 */
export function loadPhotos(): Promise<PhotoIndex | null> {
  if (!PHOTOS_SHOWN) return Promise.resolve(null);
  photosP ??= getJson<unknown>("photos.json")
    .then((d) => (isPhotosData(d) ? indexPhotos(d) : null))
    .catch(() => null);
  return photosP;
}
