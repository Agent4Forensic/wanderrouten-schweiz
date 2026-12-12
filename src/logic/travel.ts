import type { Route, StartPlace } from "../types";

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

/**
 * Outbound: from the "Start ab" place (or the own position, chosen in Google Maps) to the route
 * start. Return: from the route end back to the "Start ab" place (or to the start of a loop).
 */
export function travelLinks(
  r: Route,
  from: StartPlace | null,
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
        url: directionsUrl(origin, r.start, mode),
      });
  const end = r.end ?? r.start;
  if (end && origin)
    for (const mode of ["transit", "driving"] as TravelMode[])
      back.push({
        mode,
        label: mode === "transit" ? "Mit ÖV zurück" : "Mit dem Auto zurück",
        url: directionsUrl(end, origin, mode),
      });
  return { there, back };
}
