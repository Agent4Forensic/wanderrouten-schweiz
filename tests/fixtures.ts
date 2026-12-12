import type { Route, RouteDetail } from "../src/types";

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
    track: null,
    verification: "computed",
    track_method: "relation",
    osm_relation: null,
    high_point_m: 2000,
    low_point_m: 1500,
    poi_counts: {},
    tier: "schweizmobil",
    network: "rwn",
    ref: null,
    wikidata: null,
    why: null,
    why_url: null,
    official: null,
    pt_start: null,
    pt_end: null,
    status_note: null,
    score: 50,
    ...p,
  };
}

export function mkDetail(p: Partial<RouteDetail> = {}): RouteDetail {
  return { sources: [], links: {}, checks: [], highlights: "", notes: "", sac_share: {}, ...p };
}

/** Deterministic pseudo-random route set across Switzerland (perf tests). */
export function syntheticRoutes(n: number): Route[] {
  let seed = 42;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const sacs = ["T1", "T2", "T3", "T4", "T5", "T6", null] as const;
  const tiers = ["empfohlen", "schweizmobil", "osm"] as const;
  const regions = ["Wallis", "Berner Oberland", "Graubünden", "Tessin", "Jura", "Zentralschweiz"];
  const out: Route[] = [];
  for (let i = 0; i < n; i++) {
    const lat = 45.85 + rnd() * 1.95;
    const lon = 6.0 + rnd() * 4.4;
    out.push(
      mkRoute({
        id: `r${i}`,
        name: `Wanderung ${regions[i % regions.length]} Nr. ${i} über Älpli`,
        region: regions[i % regions.length],
        start: { name: `Ort ${i}`, lat, lon },
        sac: sacs[i % sacs.length],
        tier: tiers[i % 3],
        network: i % 4 === 0 ? null : (["nwn", "rwn", "lwn"] as const)[i % 3],
        distance_km: Math.round(rnd() * 400) / 10,
        duration_h: rnd() * 10,
        ascent_m: Math.round(rnd() * 2000),
        pt_start: i % 2 ? `Haltestelle ${i}` : null,
        wikidata: i % 7 === 0 ? `Q${i}` : null,
        poi_counts: { viewpoint: i % 3, peak: i % 5 === 0 ? 1 : 0 },
        score: rnd() * 100,
      }),
    );
  }
  return out;
}
