import type {
  NetLevel,
  Network,
  PoiKind,
  RouteType,
  Sac,
  Tier,
  TrackMethod,
  Verification,
} from "../types";

/** Track colours per SAC grade (CSS vars in tokens.css hold the same values). */
export const SAC_COLOR: Record<Sac, string> = {
  T1: "#c9a227",
  T2: "#b07a2a",
  T3: "#8a5236",
  T4: "#4f6f99",
  T5: "#34507a",
  T6: "#4e3d6b",
};
export const SAC_UNKNOWN_COLOR = "#6b6b63";

export const SAC_LABEL: Record<Sac, string> = {
  T1: "T1 Wandern",
  T2: "T2 Bergwandern",
  T3: "T3 anspruchsvolles Bergwandern",
  T4: "T4 Alpinwandern",
  T5: "T5 anspruchsvolles Alpinwandern",
  T6: "T6 schwieriges Alpinwandern",
};

export const TYPE_LABEL: Record<RouteType, string> = {
  loop: "Rundweg",
  "one-way": "Streckenwanderung",
  "out-and-back": "Hin und zurück",
};

export const VERIFICATION_LABEL: Record<Verification, string> = {
  verified: "geprüft",
  computed: "berechnet",
  unverified: "ungeprüft",
};

export const VERIFICATION_HINT: Record<Verification, string> = {
  verified: "Alle Werte aus offizieller Quelle bestätigt.",
  computed:
    "Werte aus offenen Daten berechnet (Track, Höhenmodell, Formel). Quellen im Quellenpanel.",
  unverified: "Kein gesicherter Verlauf – Werte fehlen oder sind nicht überprüft.",
};

export const METHOD_LABEL: Record<TrackMethod, string> = {
  relation: "OSM-Wanderroute",
  clipped: "Teilstück einer OSM-Wanderroute",
  routed: "Geroutet im Wegnetz",
  none: "Kein Verlauf",
};

export const POI_LABEL: Record<PoiKind, string> = {
  hut: "Hütte",
  food: "Restaurant/Café",
  station: "Bahn/Bergbahn",
  stop: "Haltestelle",
  water: "Trinkwasser",
  viewpoint: "Aussichtspunkt",
  peak: "Gipfel",
  parking: "Parkplatz",
};

export const FIELD_LABEL: Record<string, string> = {
  track: "Routenverlauf",
  distance_km: "Distanz",
  ascent_m: "Aufstieg",
  descent_m: "Abstieg",
  duration_h: "Gehzeit",
  sac: "SAC-Grad",
  start: "Start",
  end: "Ziel",
  type: "Routenform",
  season: "Saison",
  family_friendly: "Familientauglich",
  official: "Angaben Betreiber",
};

export const TIER_LABEL: Record<Tier, string> = {
  empfohlen: "Empfohlen",
  schweizmobil: "SchweizMobil",
  osm: "Weitere OSM-Routen",
};

export const TIER_HINT: Record<Tier, string> = {
  empfohlen: "Kuratierter Klassiker mit öffentlicher Quelle",
  schweizmobil: "Offiziell signalisierte Route von SchweizMobil (Wanderland)",
  osm: "Weitere benannte Wanderroute aus OpenStreetMap",
};

export const NET_LEVEL_LABEL: Record<NetLevel, string> = {
  national: "national",
  regional: "regional",
  lokal: "lokal",
};

export const NETWORK_LABEL: Record<Network, string> = {
  iwn: "international",
  nwn: "national",
  rwn: "regional",
  lwn: "lokal",
};

/** Keys of Route.links (filled by pipeline/links.py). */
export const LINK_LABELS: Record<string, string> = {
  map_geo_admin: "map.geo.admin.ch (Landeskarte)",
  schweizmobil: "SchweizMobil-Karte",
  osm: "OpenStreetMap",
  sbb: "SBB-Fahrplan zum Start",
  meteo: "MeteoSchweiz",
  osm_relation: "OSM-Routenrelation",
  website: "Website der Route",
};
