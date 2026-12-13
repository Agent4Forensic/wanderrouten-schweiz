/**
 * Way engine stage 3 (DECISIONS Nr. 108): estimated classification of a way section – surface
 * shares, terrain slope, exposure, height and difficulty T1–T6 with reasons. Written by
 * pipeline/wayclass.py into data/wayclass/<tx>_<ty>.json.gz (same 0.1° tiles as the network
 * graph), loaded only on click. Always an estimate; OSM `sac_scale` takes precedence.
 */
import { SAC_LABEL } from "./trailinfo";

/** one section: [f0, f1, fels, geroell, wiese, wald, gletscher, nass (%), slope°, cross°,
 * grade %, z min, z max, T, reasons, dem, confidence] */
export type WaySection = number[];
export interface WayClassTile {
  v: number;
  e: Record<string, WaySection[]>;
}

export const SHARE_LABEL = ["Fels", "Geröll", "Wiese/offen", "Wald", "Gletscher/Firn", "nass"];
export const REASON_LABEL = [
  "steiles Gelände",
  "Fels",
  "Geröll",
  "Gletscher/Firn",
  "steiler Weg",
  "Höhe",
  "Fahrweg",
  "nass",
  "ausgesetzt",
];
export const DEM_LABEL = ["", "Geländemodell grob (Mapzen z13)", "swissALTI3D 2 m"];
export const CONF_LABEL = ["ungeprüft", "niedrig", "mittel"];

/** section at a fraction (0 = node a) of the edge */
export function sectionAt(secs: WaySection[], frac: number): WaySection | null {
  if (!secs.length) return null;
  for (const s of secs) if (frac <= s[1]) return s;
  return secs[secs.length - 1];
}

export function sharesText(s: WaySection): string {
  const parts = SHARE_LABEL.map((l, i) => [l, s[2 + i]] as const)
    .filter(([, v]) => v >= 5)
    .sort((a, b) => b[1] - a[1])
    .map(([l, v]) => `${l} ${v} %`);
  return parts.join(", ") || "ungeprüft";
}

export function exposureLabel(crossDeg: number): string {
  if (crossDeg < 0) return "ungeprüft";
  if (crossDeg < 20) return "gering";
  if (crossDeg < 30) return "mässig";
  if (crossDeg < 40) return "erheblich";
  return "hoch";
}

export function reasonsText(bits: number): string {
  const out: string[] = [];
  REASON_LABEL.forEach((l, i) => {
    if (bits & (1 << i)) out.push(l);
  });
  return out.join(", ");
}

const nf = (v: number) => Math.round(v).toLocaleString("de-CH");

/** rows [term, value, muted] for the info windows; `sac` = OSM sac_scale 1–6 (0 none) */
export function wayClassRows(s: WaySection | null, sac = 0): [string, string, boolean][] {
  if (!s) return [["Einstufung", "ungeprüft (unter 900 m oder nicht berechnet)", true]];
  const dem = DEM_LABEL[s[15]] ?? "";
  const rows: [string, string, boolean][] = [];
  rows.push(["Untergrund (Schätzung)", `${sharesText(s)} – swissTLM3D Bodenbedeckung`, false]);
  const slope = s[8] >= 0 ? `Hang ≈ ${nf(s[8])}°` : "Hang ungeprüft";
  const cross = s[9] >= 0 ? `quer zum Weg ≈ ${nf(s[9])}°` : "";
  rows.push([
    "Gelände (Schätzung)",
    `${[slope, cross].filter(Boolean).join(", ")}; ausgesetzt: ${exposureLabel(s[9])} (${dem})`,
    false,
  ]);
  rows.push(["Höhe", s[11] === s[12] ? `${nf(s[11])} m` : `${nf(s[11])}–${nf(s[12])} m`, false]);
  const why = reasonsText(s[14]);
  const est = `T${s[13]} (Schätzung${why ? `: ${why}` : ""}; Sicherheit ${CONF_LABEL[s[16]] ?? "ungeprüft"})`;
  if (sac)
    rows.push([
      "Schwierigkeit",
      `${SAC_LABEL[sac]} laut OpenStreetMap (gilt); eigene Schätzung ${est}`,
      false,
    ]);
  else rows.push(["Schwierigkeit", est, false]);
  return rows;
}

const tiles = new Map<string, Promise<WayClassTile | null>>();

/** sections of an edge (looked up in the tile of the click point), null = not classified */
export function wayClassOf(edgeId: number, lon: number, lat: number): Promise<WaySection[] | null> {
  const key = `${Math.floor(lon * 10)}_${Math.floor(lat * 10)}`;
  let p = tiles.get(key);
  if (!p) {
    p = (async () => {
      const res = await fetch(new URL(`./data/wayclass/${key}.json.gz`, document.baseURI));
      if (!res.ok) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      const raw =
        buf[0] === 0x1f && buf[1] === 0x8b
          ? await new Response(
              new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")),
            ).text()
          : new TextDecoder().decode(buf);
      return JSON.parse(raw) as WayClassTile;
    })().catch(() => null);
    tiles.set(key, p);
  }
  return p.then((t) => t?.e[String(edgeId)] ?? null);
}
