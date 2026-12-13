/**
 * "Weg" band under the elevation profile (DECISIONS Nr. 111): the points of a route matched to the
 * routable network (worker, graph tiles of data/trailgraph) give kind of way and surface; on
 * unsigned ways the way engine's ground (data/wayclass, an estimate) adds rock/scree and glacier.
 * Same for catalogue routes and own routes. Nothing is assumed: points off the network stay
 * "ungeprüft".
 */
import { call } from "../ownroute/client";
import { CAT_MASK, CAT_UNSIGNED } from "../ownroute/graphcodec";
import { sectionAt, wayClassOf, type WaySection } from "../logic/wayclass";
import { groundOf, runsOf, sampleEvery, wayBandClass, type BandRun } from "../logic/routeband";

/** a point counts as "on the way" within this distance of a network edge, m */
export const BAND_MATCH_M = 20;
/** about one point every … m (at most 2500 per route) */
export const BAND_STEP_M = 25;

export interface WayBand {
  runs: BandRun[];
  /** share of the points matched to the network (0–1) */
  matched: number;
  /** some stretches have a ground estimate of the way engine */
  ground: boolean;
}

export async function loadWayBand(p: {
  d: number[];
  lon: number[];
  lat: number[];
}): Promise<WayBand | null> {
  const n = Math.min(p.d.length, p.lon.length, p.lat.length);
  if (n < 2) return null;
  const idx = sampleEvery(p.d.slice(0, n), BAND_STEP_M);
  const lon = idx.map((i) => p.lon[i]);
  const lat = idx.map((i) => p.lat[i]);
  const res = await call({ type: "along", lon, lat, maxM: BAND_MATCH_M });
  // way-engine sections of the unsigned edges (one request per tile, cached in wayclass.ts)
  const secs = new Map<number, Promise<WaySection[] | null>>();
  idx.forEach((_, k) => {
    const e = res.edge[k];
    if (e < 0 || (res.attr[k] & CAT_MASK) !== CAT_UNSIGNED || secs.has(e)) return;
    secs.set(
      e,
      wayClassOf(e, lon[k], lat[k]).catch(() => null),
    );
  });
  const got = new Map<number, WaySection[] | null>();
  await Promise.all([...secs].map(async ([e, pr]) => got.set(e, await pr)));
  let hits = 0;
  let ground = false;
  const cls = idx.map((_, k) => {
    const e = res.edge[k];
    if (e < 0) return 0;
    hits++;
    const g = groundOf(sectionAt(got.get(e) ?? [], res.frac[k]));
    if (g) ground = true;
    return wayBandClass(res.kind[k], g);
  });
  return {
    runs: runsOf(
      idx.map((i) => p.d[i] / 1000),
      cls,
    ),
    matched: hits / idx.length,
    ground,
  };
}
