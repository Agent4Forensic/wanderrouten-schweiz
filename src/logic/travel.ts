import type { Poi, Route, StartPlace } from "../types";
import { haversineKm } from "./geo";

/**
 * "Anreise und Rückreise": links into Google Maps directions, which is the only route planner
 * with a publicly documented link format (https://developers.google.com/maps/documentation/urls/
 * get-started: api=1, origin, destination, travelmode). No SBB link: its deep-link format could not
 * be verified from an official source (DECISIONS Nr. 53). Nothing is fetched – the links only open
 * on click, and only the coordinates of the route start/end (and the chosen "Start ab" place) go
 * into the URL.
 */
export type TravelMode = "transit" | "driving";

export interface TravelLink {
  label: string;
  mode: TravelMode;
  url: string;
}

const GMAPS = "https://www.google.com/maps/dir/?api=1";
const ll = (p: { lat: number; lon: number }) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

export function directionsUrl(
  origin: { lat: number; lon: number } | null,
  destination: { lat: number; lon: number },
  mode: TravelMode,
): string {
  const q = new URLSearchParams();
  // without origin Google uses the device position (asked by the browser, not by this app)
  if (origin) q.set("origin", ll(origin));
  q.set("destination", ll(destination));
  q.set("travelmode", mode);
  return `${GMAPS}&${q.toString()}`;
}

/** Public car park near a route end (pipeline keeps at most two within 400 m of each end). */
export interface ParkingNear {
  poi: Poi;
  distM: number;
}

export function parkingNear(
  pois: Poi[],
  at: { lat: number; lon: number } | null,
  maxM = 450,
): ParkingNear | null {
  if (!at) return null;
  let best: ParkingNear | null = null;
  for (const p of pois) {
    if (p.kind !== "parking") continue;
    const d = haversineKm(at.lat, at.lon, p.lat, p.lon) * 1000;
    if (d <= maxM && (!best || d < best.distM)) best = { poi: p, distM: d };
  }
  return best;
}

/** "kostenlos" / "gebührenpflichtig" / null (unknown) from the OSM fee tag. */
export function parkingFee(p: Poi): string | null {
  return feeText(p.tags.fee);
}

/**
 * Fee of a car park as tagged in OSM (DECISIONS Nr. 111): yes/no as words, a few common values in
 * words, any other value verbatim ("laut OSM: Mo-Sa 07:00-19:00"); null = not tagged (ungeprüft).
 */
export function feeText(fee: string | null | undefined): string | null {
  const f = (fee ?? "").trim();
  if (!f) return null;
  if (f === "no") return "kostenlos";
  if (f === "yes") return "gebührenpflichtig";
  if (f === "donation") return "freiwilliger Beitrag";
  if (f === "blue_zone") return "Blaue Zone (Parkscheibe)";
  if (f === "interval" || f === "conditional") return "zeitweise gebührenpflichtig (laut OSM)";
  return `Gebühr laut OSM: ${f.slice(0, 80)}`;
}

/** "45 Plätze" when the OSM capacity is a whole number; null otherwise (not shown) */
export function capacityText(cap: string | null | undefined): string | null {
  const c = (cap ?? "").trim();
  if (!/^\d{1,5}$/.test(c) || Number(c) <= 0) return null;
  return `${Number(c)
    .toLocaleString("de-CH")
    .replace(/[\u2019]/g, "'")} ${Number(c) === 1 ? "Platz" : "Plätze"}`;
}

/** fee and capacity in one line, "Gebühr ungeprüft" when OSM has no fee */
export function parkingFacts(
  fee: string | null | undefined,
  cap: string | null | undefined,
): string {
  return [feeText(fee) ?? "Gebühr ungeprüft", capacityText(cap)].filter(Boolean).join(", ");
}

/**
 * Outbound: from the "Start ab" place (or the own position, chosen in Google Maps) to the route
 * start. Return: from the route end back to the "Start ab" place (or to the start of a loop).
 */
export function travelLinks(
  r: Route,
  from: StartPlace | null,
  parking: { start?: Poi | null; end?: Poi | null } = {},
): {
  there: TravelLink[];
  back: TravelLink[];
} {
  const there: TravelLink[] = [];
  const back: TravelLink[] = [];
  const origin = from ? { lat: from.lat, lon: from.lon } : null;
  if (r.start)
    for (const mode of ["transit", "driving"] as TravelMode[])
      there.push({
        mode,
        label: mode === "transit" ? "Mit ÖV zum Start" : "Mit dem Auto zum Start",
        // by car straight to the car park at the start, if one is known
        url: directionsUrl(
          origin,
          mode === "driving" && parking.start ? parking.start : r.start,
          mode,
        ),
      });
  const end = r.end ?? r.start;
  if (end && origin)
    for (const mode of ["transit", "driving"] as TravelMode[])
      back.push({
        mode,
        label: mode === "transit" ? "Mit ÖV zurück" : "Mit dem Auto zurück",
        url: directionsUrl(mode === "driving" && parking.end ? parking.end : end, origin, mode),
      });
  return { there, back };
}
