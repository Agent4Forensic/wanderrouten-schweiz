import { saveTextFile, type SaveResult } from "../platform/files";
import type { Profile, Route, TrackFeature } from "../types";
import { fmtDuration, fmtKm, fmtM } from "../ui/format";

export const GPX_ATTRIBUTION = "© OpenStreetMap-Mitwirkende (ODbL), Höhen © swisstopo";
export const GPX_NS =
  'version="1.1" creator="Wanderrouten Schweiz" xmlns="http://www.topografix.com/GPX/1/1" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd"';

/** XML text/attribute escaping (attributes are always in double quotes, so "'" stays as it is:
 * "1'234 m" reads right even in apps that show the raw text). */
export const xmlEscape = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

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

const EARTH_R = 6_371_000;
function haversine(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLon = (b[0] - a[0]) * r;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(s)));
}

interface Seg {
  pts: [number, number][];
  ele: (number | null)[];
  /** index of the line vertex each point belongs to (inserted samples: the vertex after them) */
  vi?: number[];
}

/** Largest length mismatch (track vs profile) for which elevations are taken along the way. */
const MAX_LEN_MISMATCH = 0.03;

/**
 * The line with elevations by distance along it, interpolated in the profile (sampled every ~10 m along
 * the same walked line), plus the profile samples between the vertices. Avoids the nearest-sample error
 * where a route passes close to itself at another height (switchbacks, ways back) and keeps the ups and
 * downs of long straight pieces, so a watch gets the same ascent as the app. `null` when the profile does
 * not belong to this line.
 */
export function elevationsAlong(line: [number, number][], p: Profile | undefined): Seg | null {
  const n = p ? Math.min(p.d?.length ?? 0, p.z?.length ?? 0) : 0;
  if (!p || n < 2 || line.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + haversine(line[i - 1], line[i]));
  const len = cum[cum.length - 1];
  const total = p.d[n - 1];
  if (!(len > 0) || !(total > 0) || Math.abs(len / total - 1) > MAX_LEN_MISMATCH) return null;
  const k = total / len; // line metres → profile metres
  const zAt = (s: number, j: number): [number, number] => {
    while (j < n - 2 && p.d[j + 1] < s) j++;
    const d0 = p.d[j];
    const d1 = p.d[j + 1];
    const f = d1 > d0 ? Math.min(1, Math.max(0, (s - d0) / (d1 - d0))) : 0;
    return [p.z[j] + (p.z[j + 1] - p.z[j]) * f, j];
  };
  const pts: [number, number][] = [];
  const ele: number[] = [];
  const vi: number[] = [];
  let j = 0;
  let q = 1; // next profile sample to insert between vertices
  for (let i = 0; i < line.length; i++) {
    const s = cum[i] * k;
    // profile samples strictly between the previous vertex and this one (same line, every ~10 m):
    // they keep the ups and downs that long straight pieces of the line would skip
    if (i > 0) {
      const s0 = cum[i - 1] * k;
      while (q < n - 1 && p.d[q] <= s0 + 1) q++;
      const a = line[i - 1];
      const b = line[i];
      const span = cum[i] - cum[i - 1];
      while (q < n - 1 && p.d[q] < s - 1) {
        // position on this piece of the line (the profile's own positions are rounded)
        const f = span > 0 ? (p.d[q] / k - cum[i - 1]) / span : 0;
        pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        ele.push(p.z[q]);
        vi.push(i);
        q++;
      }
    }
    const [z, jj] = zAt(s, j);
    j = jj;
    pts.push(line[i]);
    ele.push(z);
    vi.push(i);
  }
  return { pts, ele, vi };
}

/**
 * Several lines (a relation with gaps): the profile runs along all of them in order, gaps
 * included (pipeline: the track is resampled as one line). Heights along the joined line, then
 * split again; samples inside a gap are dropped – nobody walks there.
 */
export function elevationsAlongParts(
  lines: [number, number][][],
  p: Profile | undefined,
): Seg[] | null {
  const joined = lines.flat();
  const along = elevationsAlong(joined, p);
  if (!along?.vi) return null;
  const startOf: number[] = [];
  lines.forEach((l, k) => l.forEach(() => startOf.push(k)));
  const firstVertex = new Set<number>();
  let off = 0;
  for (const l of lines) {
    firstVertex.add(off);
    off += l.length;
  }
  const out: Seg[] = lines.map(() => ({ pts: [], ele: [] }));
  along.pts.forEach((pt, n) => {
    const v = along.vi![n];
    const inserted = n + 1 < along.pts.length && along.vi![n + 1] === v;
    if (inserted && firstVertex.has(v)) return; // sample on the gap before a new line
    out[startOf[v]].pts.push(pt);
    out[startOf[v]].ele.push(along.ele[n]);
  });
  return out;
}

/**
 * The whole walk as a watch should get it: the walked line(s); for an out-and-back route whose track
 * holds only the way there, the way back is appended (same points reversed), so length and ascent match
 * the route.
 */
export function walkSegments(route: Route, track: TrackFeature): Seg[] {
  const walked = track.properties.walked_geometry;
  const g = walked ?? track.geometry;
  const lines: [number, number][][] = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  const prof = track.properties?.profile;
  const near = makeEleLookup(prof);
  const parts = lines.filter((l) => l.length);
  const segs: Seg[] =
    (parts.length === 1
      ? (() => {
          const a = elevationsAlong(parts[0], prof);
          return a ? [{ pts: a.pts, ele: a.ele }] : null;
        })()
      : elevationsAlongParts(parts, prof)) ??
    parts.map((l) => ({ pts: l, ele: l.map(([lon, lat]) => near(lon, lat)) }));
  if (route.type === "out-and-back" && !walked && segs.length === 1) {
    const s = segs[0];
    const back = s.pts.slice(0, -1).reverse();
    const backEle = s.ele.slice(0, -1).reverse();
    segs[0] = { pts: [...s.pts, ...back], ele: [...s.ele, ...backEle] };
  }
  return segs;
}

/** GPX 1.1 waypoint (child order as in the XSD: ele, name, desc, sym). */
export function gpxWpt(
  lon: number,
  lat: number,
  name: string,
  sym: string,
  ele: number | null = null,
  desc = "",
): string {
  return (
    `  <wpt lat="${coord(lat)}" lon="${coord(lon)}">` +
    (ele == null ? "" : `<ele>${ele.toFixed(1)}</ele>`) +
    `<name>${xmlEscape(name)}</name>` +
    (desc ? `<desc>${xmlEscape(desc)}</desc>` : "") +
    `<sym>${sym}</sym></wpt>`
  );
}

/** Figures as one line for <desc> (same rounding as the app). */
export function figuresText(f: {
  km: number | null;
  minutes: number | null;
  up: number | null;
  down: number | null;
}): string {
  return [
    fmtKm(f.km),
    `Gehzeit ${fmtDuration(f.minutes == null ? null : f.minutes / 60)} (Schweizer Wanderzeit-Formel, ohne Pausen)`,
    `Aufstieg ${fmtM(f.up)}`,
    `Abstieg ${fmtM(f.down)}`,
  ].join(" · ");
}

/** Stations count as waypoints only this close to the start or the end of the track (km). */
const STATION_END_KM = 0.5;

/** Named huts on the way and stations at its ends (route POIs, OSM), each name once. */
function poiWaypoints(track: TrackFeature): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const d = track.properties?.profile?.d;
  const endKm = d?.length ? d[d.length - 1] / 1000 : Infinity;
  for (const p of track.properties?.pois ?? []) {
    if (!p.name || (p.kind !== "hut" && p.kind !== "station")) continue;
    if (p.kind === "station" && p.km > STATION_END_KM && p.km < endKm - STATION_END_KM) continue;
    const key = `${p.kind}:${p.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ele = Number.parseFloat(p.tags?.ele ?? "");
    out.push(
      gpxWpt(
        p.lon,
        p.lat,
        p.kind === "hut" ? `Hütte: ${p.name}` : `Bahn: ${p.name}`,
        p.kind === "hut" ? "Lodge" : "Ground Transportation",
        Number.isFinite(ele) ? ele : null,
        `km ${p.km.toFixed(1)} · © OpenStreetMap-Mitwirkende`,
      ),
    );
  }
  return out;
}

/**
 * GPX 1.1 document (string) for one route: metadata with licence, waypoints (start, goal or
 * turning point, named huts and stations on the way), the whole walk as <trk> with heights.
 */
export function buildGpx(route: Route, track: TrackFeature): string {
  const segs = walkSegments(route, track);
  const name = xmlEscape(route.name);
  const figs = figuresText({
    km: route.distance_km,
    minutes: route.duration_h == null ? null : route.duration_h * 60,
    up: route.ascent_m,
    down: route.descent_m,
  });
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx ${GPX_NS}>`,
    "  <metadata>",
    `    <name>${name}</name>`,
    `    <desc>${xmlEscape(`${figs}. Weg ${GPX_ATTRIBUTION}. Werte berechnet, keine Gewähr – Wegzustand und Sperrungen vor Ort prüfen.`)}</desc>`,
    '    <copyright author="OpenStreetMap-Mitwirkende">',
    "      <license>https://opendatacommons.org/licenses/odbl/1-0/</license>",
    "    </copyright>",
    '    <link href="https://www.openstreetmap.org/copyright">',
    `      <text>${xmlEscape(GPX_ATTRIBUTION)}</text>`,
    "    </link>",
    "  </metadata>",
  ];
  const first = segs[0]?.pts[0];
  const firstEle = segs[0]?.ele[0] ?? null;
  const lastSeg = segs[segs.length - 1];
  const last = lastSeg?.pts[lastSeg.pts.length - 1];
  const lastEle = lastSeg?.ele[lastSeg.ele.length - 1] ?? null;
  if (first)
    out.push(
      gpxWpt(
        first[0],
        first[1],
        `Start: ${route.start?.name ?? route.name}`,
        "Flag, Green",
        firstEle,
      ),
    );
  if (route.type === "out-and-back" && segs.length === 1) {
    const pts = segs[0].pts;
    const mid = Math.floor((pts.length - 1) / 2);
    out.push(gpxWpt(pts[mid][0], pts[mid][1], "Umkehrpunkt", "Summit", segs[0].ele[mid]));
  }
  if (last && route.type !== "out-and-back" && route.type !== "loop")
    out.push(
      gpxWpt(last[0], last[1], `Ziel: ${route.end?.name ?? route.name}`, "Flag, Red", lastEle),
    );
  out.push(...poiWaypoints(track));
  out.push(
    "  <trk>",
    `    <name>${name}</name>`,
    `    <desc>${xmlEscape(figs)}</desc>`,
    "    <type>hiking</type>",
  );
  for (const s of segs) {
    out.push("    <trkseg>");
    s.pts.forEach(([lon, lat], i) => {
      const z = s.ele[i];
      out.push(
        z == null
          ? `      <trkpt lat="${coord(lat)}" lon="${coord(lon)}"/>`
          : `      <trkpt lat="${coord(lat)}" lon="${coord(lon)}"><ele>${z.toFixed(1)}</ele></trkpt>`,
      );
    });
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
