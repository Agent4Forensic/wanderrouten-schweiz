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
  season: { from: number; to: number } | null;
  family_friendly: boolean | null;
  highlights: string;
  notes: string;
  track: string | null;
  sources: Source[];
  verification: Verification;
  track_method: TrackMethod;
  osm_relation: {
    id: number;
    name: string | null;
    url: string;
    network?: string | null;
    website?: string | null;
  } | null;
  high_point_m: number | null;
  low_point_m: number | null;
  /** share of track length per SAC grade (keys T1..T6 or "ohne Angabe"), sums to 1 */
  sac_share: Record<string, number>;
  /** number of POIs per kind along the route */
  poi_counts: Partial<Record<PoiKind, number>>;
  /** official / external links, keyed by link id (see LINK_LABELS in src/ui/labels.ts) */
  links: Record<string, string>;
  /** human-readable caveats for this route (German) */
  checks: string[];
}

export type PoiKind = "hut" | "food" | "station" | "stop" | "water" | "viewpoint";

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
    [k: string]: unknown;
  };
}

/** Personal data, stored only in localStorage. */
export interface UserRouteData {
  /** own rating 1–5 */
  rating?: number;
  /** ISO date (YYYY-MM-DD) when hiked */
  doneOn?: string;
  /** on the wish list ("will ich noch") */
  wish?: boolean;
  /** on the bookmark list (Merkliste) */
  bookmarked?: boolean;
  note?: string;
}

export type UserData = Record<string, UserRouteData>;

export type SortKey = "distance" | "duration" | "difficulty" | "ascent" | "name";

export interface Filters {
  sac: Sac[]; // empty = all
  maxDurationH: number | null;
  region: string | null;
  month: number | null; // 1-12
  /** start city id from START_CITIES */
  fromCity: string | null;
  maxCityKm: number | null;
  family: boolean;
  /** "all" | "bookmarked" | "wish" | "done" | "open" (not done) */
  list: "all" | "bookmarked" | "wish" | "done" | "open";
  query: string;
}

export const DEFAULT_FILTERS: Filters = {
  sac: [],
  maxDurationH: null,
  region: null,
  month: null,
  fromCity: null,
  maxCityKm: null,
  family: false,
  list: "all",
  query: "",
};
