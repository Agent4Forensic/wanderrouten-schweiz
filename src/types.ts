/** Data contract. Mirrors data/routes.schema.json (pipeline output). */

export type Sac = "T1" | "T2" | "T3" | "T4" | "T5" | "T6";
export type RouteType = "loop" | "one-way" | "out-and-back";
export type Verification = "verified" | "computed" | "unverified";
export type TrackMethod = "relation" | "clipped" | "routed" | "none";

export interface Point {
  name: string;
  lat: number;
  lon: number;
}

export interface Source {
  field: string;
  url: string;
  retrieved: string;
  note?: string;
}

/** Where a route comes from (see pipeline/catalog.py). */
export type Tier = "empfohlen" | "schweizmobil" | "osm";
export type Network = "nwn" | "rwn" | "lwn" | "iwn";

/** Figures published with the OSM relation by the operator (e.g. SchweizMobil) – comparison only. */
export interface OfficialFigures {
  distance_km: number | null;
  ascent_m: number | null;
  descent_m: number | null;
  duration_h: number | null;
}

/** One entry of data/routes.json (summary; thousands of these). Details: RouteDetail. */
export interface Route {
  id: string;
  name: string;
  region: string;
  canton: string[];
  start: Point | null;
  end: Point | null;
  type: RouteType;
  sac: Sac | null;
  distance_km: number | null;
  ascent_m: number | null;
  descent_m: number | null;
  duration_h: number | null;
  /** estimate (pipeline/season.py) */
  season: { from: number; to: number } | null;
  /** estimate (pipeline/season.py) */
  family_friendly: boolean | null;
  track: string | null;
  verification: Verification;
  track_method: TrackMethod;
  osm_relation: {
    id: number;
    name: string | null;
    url: string;
    network?: string | null;
    ref?: string | null;
    operator?: string | null;
    website?: string | null;
  } | null;
  high_point_m: number | null;
  low_point_m: number | null;
  /** number of POIs per kind along the route */
  poi_counts: Partial<Record<PoiKind, number>>;
  /** empfohlen = curated classic; schweizmobil = official signposted network; osm = other */
  tier: Tier;
  network: Network | null;
  /** route number of the signposted network (e.g. SchweizMobil "50") */
  ref: string | null;
  /** Wikidata item of the trail (= has encyclopedia coverage → "bekannt") */
  wikidata: string | null;
  /** curated routes: why recommended + public source */
  why: string | null;
  why_url: string | null;
  official: OfficialFigures | null;
  /** nearest named station/stop at start / end (≤ ~600 m), null if none */
  /** landscape highlights near the track (pipeline): lake, glacier, waterfall, summit, panorama */
  scenery?: SceneryTag[] | null;
  /** match with the official hiking network swissTLM3D (pipeline/trail_network.py), null without track */
  trail_network?: TrailNetwork | null;
  /** stretches on a ridge, computed from the swisstopo height model (pipeline/ridge.py), null without profile */
  ridge?: RouteRidge | null;
  pt_start: string | null;
  pt_end: string | null;
  /** reason when there is no track (verification "unverified") */
  status_note: string | null;
  /** selection score 0–100 (pipeline/catalog.py score_route; not a rating) */
  score: number;
  /** app stars 3–5 (half steps) from the score rank, set on load (logic/stars.ts); not a rating */
  stars?: number | null;
}

/** Detail data of a route: data/tracks/<id>.geojson → features[0].properties.detail */
export interface RouteDetail {
  sources: Source[];
  /** official / external links, keyed by link id (see LINK_LABELS in src/ui/labels.ts) */
  links: Record<string, string>;
  /** human-readable caveats (German) */
  checks: string[];
  highlights: string;
  notes: string;
  /** share of track length per SAC grade (keys T1..T6 or "ohne Angabe"), sums to 1 */
  sac_share: Record<string, number>;
}

/** data/places.json – start places for the "Start ab" filter (railway stations in CH). */
export interface Place {
  name: string;
  kind: "station" | "city";
  lat: number;
  lon: number;
}

export type PoiKind =
  | "hut"
  | "food"
  | "station"
  | "stop"
  | "water"
  | "viewpoint"
  | "peak"
  /** public car park near start or end (OSM amenity=parking, no private access) */
  | "parking";

export interface Poi {
  kind: PoiKind;
  name: string | null;
  lon: number;
  lat: number;
  dist_to_track_m: number;
  /** position along the track from its start, km */
  km: number;
  osm: string;
  tags: Record<string, string>;
}

export interface Profile {
  source: string;
  retrieved: string;
  sample_step_m: number;
  /** cumulative distance (m) */
  d: number[];
  /** elevation (m, smoothed) */
  z: number[];
  lon: number[];
  lat: number[];
}

export interface TrailNetwork {
  /** share of the walked track (within Switzerland) on the signposted network, 0–1; null if too little in CH */
  share: number | null;
  /** stretches ≥ 50 m off the network, [from km, to km] */
  off_km: [number, number][];
  /** km per category */
  categories: { wanderweg: number; bergwanderweg: number; alpinwanderweg: number };
  /** km outside Switzerland (no network data there) */
  outside_km: number;
}

export interface RouteRidge {
  /** km on a ridge (terrain falls away on both sides) */
  km: number;
  /** share of the route length, 0–1 */
  share: number;
  /** ridge stretches [from km, to km] along the profile */
  segments_km: [number, number][];
  /** counts as "Gratwanderung" (pipeline threshold, DECISIONS Nr. 99) */
  walk: boolean;
}

/** Detail file data/tracks/<id>.geojson → features[0] */
export interface TrackFeature {
  type: "Feature";
  geometry:
    | { type: "LineString"; coordinates: [number, number][] }
    | { type: "MultiLineString"; coordinates: [number, number][][] };
  properties: {
    id: string;
    method: TrackMethod;
    profile: Profile;
    pois: Poi[];
    /** OSM extract the track and its POIs come from (opening hours = state of this date) */
    osm_extract?: { url: string; timestamp: string };
    detail: RouteDetail;
    /** full walked line when the drawn `geometry` leaves out repeated pieces (pipeline/display.py) */
    walked_geometry?: TrackFeature["geometry"] | null;
    /** drawing info: start A, turnaround B for there-and-back routes */
    display?: {
      deduplicated: boolean;
      start: [number, number];
      turnaround: [number, number] | null;
      note: string | null;
    };
    [k: string]: unknown;
  };
}

/** One logged hike of a route (a route can be hiked several times). Stored only in localStorage. */
export interface Hike {
  /** ISO date (YYYY-MM-DD) */
  date: string;
  note?: string;
  /** own rating of this hike, 1–5 */
  rating?: number;
  /** free text, e.g. names */
  withWhom?: string;
  /** own walking time in hours (optional) */
  durationH?: number;
}

/** Personal data, stored only in localStorage. */
export interface UserRouteData {
  /** own rating 1–5 */
  rating?: number;
  /** logged hikes, sorted by date ascending (logic/hikelog.ts normalizeEntry keeps this) */
  hikes?: Hike[];
  /**
   * Date of the latest hike (YYYY-MM-DD). Derived from `hikes` and kept in sync by the store, so the list
   * filter "Erledigt" and the route cards keep working. Old data (v1) had only this field.
   */
  doneOn?: string;
  /** on the wish list ("will ich noch") */
  wish?: boolean;
  /** on the bookmark list (Merkliste) */
  bookmarked?: boolean;
  note?: string;
}

export type UserData = Record<string, UserRouteData>;

/** "relevance" = selection score (desc); "near" = air-line from the start place; "length" = route km. */
export type SortKey =
  | "relevance"
  | "near"
  | "duration"
  | "difficulty"
  | "ascent"
  | "length"
  /** highest point, high first / low first */
  | "highDesc"
  | "highAsc"
  | "name"
  /** from "Mein Zuhause": driving time (car table), straight-line distance */
  | "homeCar"
  | "homeCrow";

/** Start place of the "Start ab" filter: a place from places.json / START_CITIES or the own position. */
export interface StartPlace {
  name: string;
  lat: number;
  lon: number;
  /** "geo" = own position (navigator.geolocation; never persisted) */
  kind: "city" | "station" | "geo";
}

/** Signposted network level as offered in the filter (iwn counts as national). */
export type NetLevel = "national" | "regional" | "lokal";

export interface Filters {
  sac: Sac[]; // empty = all
  maxDurationH: number | null;
  minDistanceKm: number | null;
  maxDistanceKm: number | null;
  /** minimum app stars (3.5 … 5) */
  minStars: number | null;
  maxAscentM: number | null;
  /** highest point of the route (m a.s.l.) at least / at most */
  minHighM: number | null;
  maxHighM: number | null;
  region: string | null;
  /** season: routes in season in any of these months (1–12); empty = all months */
  months: number[];
  /** "Start ab": routes whose start lies within radiusKm (air-line) of this place */
  start: StartPlace | null;
  radiusKm: number;
  /** source tiers shown (exact set; the UI keeps at least one) */
  tiers: Tier[];
  /** route forms; empty = all */
  types: RouteType[];
  /** network levels; empty = all (routes without network are then excluded) */
  networks: NetLevel[];
  /** ≥ 1 viewpoint or named peak along the route */
  view: boolean;
  /** landscape highlights the route must all have */
  scenery: SceneryTag[];
  /** public transport stop near the start */
  ptStart: boolean;
  /** "bekannt": Wikidata item or curated */
  known: boolean;
  family: boolean;
  /** only ridge walks ("Gratwanderung", Route.ridge.walk) */
  ridge: boolean;
  /** "all" | "bookmarked" | "wish" | "done" | "open" (not done) */
  list: "all" | "bookmarked" | "wish" | "done" | "open";
  query: string;
}

export const ALL_TIERS: Tier[] = ["empfohlen", "schweizmobil", "osm"];

export type SceneryTag = "panorama" | "lake" | "glacier" | "waterfall" | "summit";
export const SCENERY_TAGS: SceneryTag[] = ["panorama", "lake", "glacier", "waterfall", "summit"];
export const SCENERY_LABEL: Record<SceneryTag, string> = {
  panorama: "Panorama",
  lake: "See",
  glacier: "Gletschersicht",
  waterfall: "Wasserfall",
  summit: "Gipfel",
};
export const SCENERY_HINT: Record<SceneryTag, string> = {
  panorama:
    "Mehrere Aussichtspunkte oder Gipfel, bzw. hoch gelegen mit Aussichtspunkt (Faustregel)",
  lake: "See in höchstens 300 m Entfernung vom Weg",
  glacier: "Gletscher in höchstens 1,5 km Entfernung",
  waterfall: "Wasserfall in höchstens 200 m Entfernung",
  summit: "Weg führt über oder dicht an einem benannten Gipfel vorbei",
};
/** quick choices for the "Start ab" radius; any whole km in RADIUS_RANGE is allowed */
export const RADII_KM = [5, 10, 15, 20, 30, 50, 75, 100];
export const RADIUS_RANGE: [min: number, max: number] = [1, 150];

export const DEFAULT_FILTERS: Filters = {
  sac: [],
  maxDurationH: null,
  minDistanceKm: null,
  maxDistanceKm: null,
  minStars: null,
  maxAscentM: null,
  minHighM: null,
  maxHighM: null,
  region: null,
  months: [],
  start: null,
  radiusKm: 20,
  tiers: [...ALL_TIERS],
  types: [],
  networks: [],
  view: false,
  scenery: [],
  ptStart: false,
  known: false,
  family: false,
  ridge: false,
  list: "all",
  query: "",
};
