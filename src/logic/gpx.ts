// STUB – implemented by the list/filter workstream. Keep the exported signatures.
import type { Route, TrackFeature } from "../types";

/** GPX 1.1 document (string) for one route: <trk> with elevations from the profile where available. */
export function buildGpx(_route: Route, _track: TrackFeature): string {
  return "";
}

/** Triggers a client-side download "<route.id>.gpx". */
export function downloadGpx(_route: Route, _track: TrackFeature): void {}
