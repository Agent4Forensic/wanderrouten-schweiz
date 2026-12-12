import type { Route } from "../src/types";

/** Minimal route factory for logic tests. */
export function mkRoute(p: Partial<Route> & { id: string }): Route {
  return {
    name: p.id,
    region: "Wallis",
    canton: ["VS"],
    start: { name: "Start", lat: 46.5, lon: 7.5 },
    end: { name: "Ziel", lat: 46.51, lon: 7.51 },
    type: "one-way",
    sac: "T2",
    distance_km: 10,
    ascent_m: 500,
    descent_m: 400,
    duration_h: 3,
    season: null,
    family_friendly: null,
    highlights: "",
    notes: "",
    track: null,
    sources: [],
    verification: "computed",
    track_method: "relation",
    osm_relation: null,
    high_point_m: 2000,
    low_point_m: 1500,
    sac_share: {},
    poi_counts: {},
    links: {},
    checks: [],
    ...p,
  };
}
