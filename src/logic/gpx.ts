import { saveTextFile, type SaveResult } from "../platform/files";
import type { Profile, Route, TrackFeature } from "../types";

export const GPX_ATTRIBUTION = "© OpenStreetMap-Mitwirkende (ODbL), Höhen © swisstopo";

/** XML text/attribute escaping. */
export const xmlEscape = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!,
  );

/** Max distance (m) between a track point and a profile sample to borrow its elevation. */
const MAX_ELE_DIST_M = 250;
const CELL = 0.002; // ~ 150–220 m grid cells for the nearest-sample lookup

/** Nearest-profile-sample elevation lookup (grid buckets, falls back to "none"). */
function makeEleLookup(p: Profile | undefined): (lon: number, lat: number) => number | null {
  const n = p ? Math.min(p.lon?.length ?? 0, p.lat?.length ?? 0, p.z?.length ?? 0) : 0;
  if (!p || !n) return () => null;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = `${Math.floor(p.lon[i] / CELL)}:${Math.floor(p.lat[i] / CELL)}`;
    const b = grid.get(k);
    if (b) b.push(i);
    else grid.set(k, [i]);
  }
  return (lon, lat) => {
    const cx = Math.floor(lon / CELL);
    const cy = Math.floor(lat / CELL);
    const kx = Math.cos((lat * Math.PI) / 180);
    let best = -1;
    let bestD = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
          const ex = (p.lon[i] - lon) * kx;
          const ey = p.lat[i] - lat;
          const d = ex * ex + ey * ey;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    if (best < 0) return null;
    const meters = Math.sqrt(bestD) * 111_320;
    return meters <= MAX_ELE_DIST_M ? p.z[best] : null;
  };
}

const coord = (v: number) => v.toFixed(6);

/** GPX 1.1 document (string) for one route: <trk> with elevations from the profile where available. */
export function buildGpx(route: Route, track: TrackFeature): string {
  // the full walked line (the drawn geometry may leave out pieces walked twice)
  const g = track.properties.walked_geometry ?? track.geometry;
  const lines: [number, number][][] = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  const ele = makeEleLookup(track.properties?.profile);
  const name = xmlEscape(route.name);
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Wanderrouten Schweiz" xmlns="http://www.topografix.com/GPX/1/1" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
    "  <metadata>",
    `    <name>${name}</name>`,
    `    <desc>${xmlEscape(GPX_ATTRIBUTION)}</desc>`,
    '    <copyright author="OpenStreetMap-Mitwirkende">',
    "      <license>https://opendatacommons.org/licenses/odbl/1-0/</license>",
    "    </copyright>",
    '    <link href="https://www.openstreetmap.org/copyright">',
    `      <text>${xmlEscape(GPX_ATTRIBUTION)}</text>`,
    "    </link>",
    "  </metadata>",
    "  <trk>",
    `    <name>${name}</name>`,
    "    <type>hiking</type>",
  ];
  for (const line of lines) {
    if (!line.length) continue;
    out.push("    <trkseg>");
    for (const [lon, lat] of line) {
      const z = ele(lon, lat);
      out.push(
        z == null
          ? `      <trkpt lat="${coord(lat)}" lon="${coord(lon)}"/>`
          : `      <trkpt lat="${coord(lat)}" lon="${coord(lon)}"><ele>${z.toFixed(1)}</ele></trkpt>`,
      );
    }
    out.push("    </trkseg>");
  }
  out.push("  </trk>", "</gpx>", "");
  return out.join("\n");
}

/**
 * Save text as a file: browser download (`<a download>`), in the desktop app the system's save
 * dialog (platform/files.ts). Throws a German message when the desktop app cannot write the file.
 */
export function downloadText(filename: string, text: string, mime: string): Promise<SaveResult> {
  return saveTextFile(filename, text, mime);
}

/** Triggers a client-side download "<route.id>.gpx". */
export function downloadGpx(route: Route, track: TrackFeature): Promise<SaveResult> {
  return downloadText(`${route.id}.gpx`, buildGpx(route, track), "application/gpx+xml");
}
