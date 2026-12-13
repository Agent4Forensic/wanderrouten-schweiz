import { figuresText, GPX_NS, gpxWpt, xmlEscape } from "../logic/gpx";
import { figuresOf, profileOf } from "./stats";

export const OWN_GPX_ATTRIBUTION =
  "Wegnetz und Höhen: swissTLM3D Wanderwege © swisstopo – geplant mit Wanderrouten Schweiz";
/** Unsigned paths in a plan come from OpenStreetMap (DECISIONS Nr. 101). */
export const OWN_GPX_OSM = "nicht signalisierte Wege © OpenStreetMap-Mitwirkende (ODbL)";

/**
 * GPX 1.1 for an own route: the whole walk (way back included) with heights from swissTLM3D. With
 * rides (`ranges` = walking parts as index ranges into `walked`) each walking part is its own
 * track segment, so no app draws a straight line or counts metres where the route goes by lift;
 * the stations are waypoints. Figures in <desc> follow the app (walking parts only).
 */
export function buildOwnGpx(
  name: string,
  walked: [number, number, number][],
  ranges: [number, number][] | null = null,
): string {
  const n = xmlEscape(name);
  const parts = ranges?.length ? ranges : [[0, walked.length - 1] as [number, number]];
  let km = 0;
  let minutes = 0;
  let up = 0;
  let down = 0;
  for (const [a, b] of parts) {
    const f = figuresOf(profileOf(walked.slice(a, b + 1)));
    km += f.km;
    minutes += f.minutes;
    up += f.up;
    down += f.down;
  }
  const figs = figuresText({ km, minutes, up, down });
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx ${GPX_NS}>`,
    "  <metadata>",
    `    <name>${n}</name>`,
    `    <desc>${xmlEscape(`${figs}${parts.length > 1 ? " (nur Fusswege, Bahnfahrten nicht eingerechnet)" : ""}. ${OWN_GPX_ATTRIBUTION}; ${OWN_GPX_OSM}. Werte berechnet, keine Gewähr.`)}</desc>`,
    '    <copyright author="swisstopo">',
    "      <license>https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste</license>",
    "    </copyright>",
    '    <link href="https://www.openstreetmap.org/copyright">',
    `      <text>${xmlEscape(OWN_GPX_OSM)}</text>`,
    "    </link>",
    "  </metadata>",
  ];
  const first = walked[0];
  const last = walked[walked.length - 1];
  if (first) out.push(gpxWpt(first[0], first[1], "Start", "Flag, Green", first[2]));
  for (let i = 0; i + 1 < parts.length; i++) {
    const a = walked[parts[i][1]];
    const b = walked[parts[i + 1][0]];
    if (a) out.push(gpxWpt(a[0], a[1], `Bahn ${i + 1}: einsteigen`, "Ground Transportation", a[2]));
    if (b) out.push(gpxWpt(b[0], b[1], `Bahn ${i + 1}: aussteigen`, "Ground Transportation", b[2]));
  }
  if (last && walked.length > 1) out.push(gpxWpt(last[0], last[1], "Ziel", "Flag, Red", last[2]));
  out.push(
    "  <trk>",
    `    <name>${n}</name>`,
    `    <desc>${xmlEscape(figs)}</desc>`,
    "    <type>hiking</type>",
  );
  for (const [a, b] of parts) {
    out.push("    <trkseg>");
    for (const [lon, lat, z] of walked.slice(a, b + 1))
      out.push(
        `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${z.toFixed(1)}</ele></trkpt>`,
      );
    out.push("    </trkseg>");
  }
  out.push("  </trk>", "</gpx>", "");
  return out.join("\n");
}

export const fileName = (name: string): string =>
  (name
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "eigene-route") + ".gpx";
