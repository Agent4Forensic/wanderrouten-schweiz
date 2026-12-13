import { xmlEscape } from "../logic/gpx";

export const OWN_GPX_ATTRIBUTION =
  "Wegnetz und Höhen: swissTLM3D Wanderwege © swisstopo – geplant mit Wanderrouten Schweiz";

/**
 * GPX 1.1 for an own route: the whole walk (way back included) with heights from swissTLM3D. With
 * rides (`ranges` = walking parts as index ranges into `walked`) each walking part is its own
 * track segment, so no app draws a straight line where the route goes by lift.
 */
export function buildOwnGpx(
  name: string,
  walked: [number, number, number][],
  ranges: [number, number][] | null = null,
): string {
  const n = xmlEscape(name);
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Wanderrouten Schweiz" xmlns="http://www.topografix.com/GPX/1/1">',
    "  <metadata>",
    `    <name>${n}</name>`,
    `    <desc>${xmlEscape(OWN_GPX_ATTRIBUTION)}</desc>`,
    "  </metadata>",
    "  <trk>",
    `    <name>${n}</name>`,
    "    <type>hiking</type>",
  ];
  const parts = ranges?.length ? ranges : [[0, walked.length - 1] as [number, number]];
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
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "eigene-route") + ".gpx";
