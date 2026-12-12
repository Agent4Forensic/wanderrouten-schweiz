import { xmlEscape } from "../logic/gpx";

export const OWN_GPX_ATTRIBUTION =
  "Wegnetz und Höhen: swissTLM3D Wanderwege © swisstopo – geplant mit Wanderrouten Schweiz";

/** GPX 1.1 for an own route: the whole walk (way back included) with heights from swissTLM3D. */
export function buildOwnGpx(name: string, walked: [number, number, number][]): string {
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
    "    <trkseg>",
  ];
  for (const [lon, lat, z] of walked)
    out.push(
      `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${z.toFixed(1)}</ele></trkpt>`,
    );
  out.push("    </trkseg>", "  </trk>", "</gpx>", "");
  return out.join("\n");
}

export const fileName = (name: string): string =>
  (name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "eigene-route") + ".gpx";
