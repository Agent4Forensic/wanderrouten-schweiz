/**
 * Winter layers of the one tactical map (DECISIONS Nr. 95): ski pistes and ski areas
 * (data/ski-pistes.json, OSM), ski touring and snowshoe routes (data/ski-tours.json, swisstopo
 * with the SAC), wildlife rest areas (swisstopo WMTS, cantons/BAFU). Pure logic and texts only –
 * the map layers live in map/ski.ts.
 *
 * Nothing is estimated: what the data does not say is shown as "ungeprüft".
 */

/* ---------------------------------------------------------------------------------------------
 * season
 * ------------------------------------------------------------------------------------------- */

/** Ski season on the map: December to April (the months the SLF issues the daily bulletin). */
export const WINTER_MONTHS: ReadonlySet<number> = new Set([12, 1, 2, 3, 4]);
export const isWinterMonth = (month: number): boolean => WINTER_MONTHS.has(month);

/**
 * Whether a winter layer is drawn: its own switch, and – when "automatisch nach Saison" is on –
 * only while the season of the map (`landscapeMonth`, from the season filter) is a winter month.
 */
export function winterLayerOn(own: boolean, auto: boolean, month: number): boolean {
  return own && (!auto || isWinterMonth(month));
}

/* ---------------------------------------------------------------------------------------------
 * data
 * ------------------------------------------------------------------------------------------- */

/** OSM `piste:difficulty` values the pipeline keeps (anything else → unknown). */
export type PisteDifficulty =
  "novice" | "easy" | "intermediate" | "advanced" | "expert" | "freeride" | "extreme";

export interface PisteRecord {
  /** "p" + first OSM way id */
  id: string;
  n?: string;
  ref?: string;
  /** missing = not tagged in OSM → "ungeprüft" */
  dif?: PisteDifficulty | null;
  /** OSM piste:grooming, verbatim */
  groom?: string;
  /** sum of the OSM lines, metres */
  len: number;
  /** lowest / highest point from the swisstopo height model (sampled points) */
  z0?: number;
  z1?: number;
  /** "relation/…" or "way/…" */
  osm: string;
  /** number of OSM ways */
  ways: number;
}

export interface SkiAreaRecord {
  id: string;
  osm: string;
  n?: string;
  web?: string;
  op?: string;
}

export interface SkiPistesData {
  version: number;
  source: { osm: string; osm_date: string | null; heights: string; retrieved: string };
  pistes: PisteRecord[];
  areas: SkiAreaRecord[];
  geo: GeoJSON.FeatureCollection<GeoJSON.LineString, { id: string; d?: PisteDifficulty }>;
  areaGeo: GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { id: string; n?: string }>;
}

export type TourKind = "ski" | "snowshoe";

export interface TourRecord {
  k: TourKind;
  /** route name (German, else the synthesis name) */
  n?: string;
  /** target (summit, hut, pass) and its height */
  t?: string;
  tz?: number;
  /** SAC grade, e.g. "WS+" or "WT3" */
  dif?: string;
  /** metres of ascent / descent, minutes up / down (SAC values) */
  up?: number;
  dn?: number;
  upt?: number;
  dnt?: number;
  /** SAC route portal (German) */
  url?: string;
  uuid?: string;
  /** length of the route lines, metres */
  len: number;
  /** [west, south, east, north] */
  bb: [number, number, number, number];
  z0?: number;
  z1?: number;
}

/** Network segment properties (swisstopo attribute codes, see pipeline/ski.py). */
export interface TourSegProps {
  /** s = ski touring, w = snowshoe, b = both */
  k: "s" | "w" | "b";
  /** foot = "Nur zu Fuss", care = "Erhöhte Vorsicht" */
  a?: "foot" | "care";
  dir?: "up" | "down" | "up_start" | "down_start";
  /** ",3,17," – indices into `routes` */
  r?: string;
}

export interface SkiToursData {
  version: number;
  source: {
    tours: string;
    ski_date: string | null;
    snowshoe_date: string | null;
    heights: string;
    retrieved: string;
  };
  routes: TourRecord[];
  geo: GeoJSON.FeatureCollection<GeoJSON.LineString, TourSegProps>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isFC = (v: unknown): boolean =>
  isObj(v) && v.type === "FeatureCollection" && Array.isArray(v.features);

export function isSkiPistesData(d: unknown): d is SkiPistesData {
  return (
    isObj(d) &&
    d.version === 1 &&
    Array.isArray(d.pistes) &&
    Array.isArray(d.areas) &&
    isFC(d.geo) &&
    isFC(d.areaGeo)
  );
}

export function isSkiToursData(d: unknown): d is SkiToursData {
  return isObj(d) && d.version === 1 && Array.isArray(d.routes) && isFC(d.geo);
}

/** Route indices of a network segment ("," + list + ","); empty for none. */
export function segRoutes(r: string | undefined): number[] {
  if (!r) return [];
  return r
    .split(",")
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0);
}

/** Filter token for a route index (matches the ",i," string of the segments). */
export const routeToken = (i: number): string => `,${i},`;

/* ---------------------------------------------------------------------------------------------
 * colours and labels
 * ------------------------------------------------------------------------------------------- */

/**
 * Swiss piste colours (blue, red, black) as convention, muted to sit calmly on the map; red here
 * marks the piste class, not danger (DECISIONS Nr. 92 keeps red off the hiking trails).
 */
export const PISTE_COLOR = {
  blue: "#2f6db0",
  red: "#b3433b",
  black: "#25282b",
  freeride: "#a8641f",
  unknown: "#8b908d",
} as const;

export function pisteColorKey(d: PisteDifficulty | null | undefined): keyof typeof PISTE_COLOR {
  switch (d) {
    case "novice":
    case "easy":
      return "blue";
    case "intermediate":
      return "red";
    case "advanced":
    case "expert":
    case "extreme":
      return "black";
    case "freeride":
      return "freeride";
    default:
      return "unknown";
  }
}

export const PISTE_LABEL: Record<PisteDifficulty, string> = {
  novice: "sehr leicht (blau)",
  easy: "leicht (blau)",
  intermediate: "mittel (rot)",
  advanced: "schwer (schwarz)",
  expert: "sehr schwer (schwarz)",
  extreme: "extrem (Felder, Couloirs)",
  freeride: "Freeride/Skiroute, nicht präpariert",
};

export const GROOMING_LABEL: Record<string, string> = {
  classic: "präpariert",
  mogul: "Buckelpiste",
  backcountry: "nicht präpariert",
  "classic+skating": "präpariert",
  skating: "präpariert",
  scooter: "präpariert (Schneemobil)",
};

/** Tour network colours: not the piste colours, not red (hiking trails stay distinct). */
export const TOUR_COLOR = { s: "#5b4597", w: "#23735f", b: "#5b4597" } as const;
export const TOUR_KIND_LABEL: Record<TourKind, string> = {
  ski: "Skitour",
  snowshoe: "Schneeschuhtour",
};
export const ACCESS_LABEL = { foot: "Nur zu Fuss", care: "Erhöhte Vorsicht" } as const;
export const DIR_LABEL = {
  up: "Empfohlene Richtung: Aufstieg",
  down: "Empfohlene Richtung: Abfahrt",
  up_start: "Empfohlene Richtung: Aufstieg (Beginn)",
  down_start: "Empfohlene Richtung: Abfahrt (Beginn)",
} as const;

/* ---------------------------------------------------------------------------------------------
 * texts
 * ------------------------------------------------------------------------------------------- */

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const esc = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

export function fmtLength(m: number): string {
  return m < 1000 ? `${nf0.format(Math.round(m / 10) * 10)} m` : `${nf1.format(m / 1000)} km`;
}

export function fmtMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

/** "1'420–2'166 m ü. M. (Höhenmodell swisstopo)" or "ungeprüft". */
export function heightsText(z0?: number, z1?: number): string {
  if (z0 == null || z1 == null) return "ungeprüft";
  return `${nf0.format(z0)}–${nf0.format(z1)} m ü. M. (Höhenmodell swisstopo)`;
}

export function pisteTitle(p: PisteRecord): string {
  const parts = [p.ref, p.n].filter(Boolean);
  return parts.length ? `Piste ${parts.join(" ")}` : "Piste (ohne Namen in OSM)";
}

/** Info window rows of a piste: only values from the data, else "ungeprüft". */
export function pisteFacts(p: PisteRecord): [string, string][] {
  const rows: [string, string][] = [];
  rows.push([
    "Schwierigkeit",
    p.dif ? `${PISTE_LABEL[p.dif]} · OSM ${p.dif}` : "ungeprüft (nicht in OSM)",
  ]);
  rows.push([
    "Länge",
    `${fmtLength(p.len)} (OSM-Linie${p.ways > 1 ? `, ${p.ways} Abschnitte` : ""})`,
  ]);
  rows.push(["Höhe", heightsText(p.z0, p.z1)]);
  if (p.z0 != null && p.z1 != null) rows.push(["Höhendifferenz", `${nf0.format(p.z1 - p.z0)} m`]);
  rows.push([
    "Präparierung",
    p.groom ? (GROOMING_LABEL[p.groom] ?? p.groom) + ` · OSM ${p.groom}` : "ungeprüft",
  ]);
  rows.push(["Offen heute", "ungeprüft – Pistenbericht des Skigebiets"]);
  return rows;
}

const OSM_LINK = (osm: string) => `https://www.openstreetmap.org/${osm}`;

export function pistePopupHtml(p: PisteRecord, areaName?: string): string {
  const rows = pisteFacts(p)
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join("");
  const sw = PISTE_COLOR[pisteColorKey(p.dif)];
  return `<div class="ski-popup">
    <p class="ski-title"><span class="ski-sw" style="background:${sw}"></span>${esc(pisteTitle(p))}</p>
    ${areaName ? `<p class="ski-muted">Skigebiet ${esc(areaName)}</p>` : ""}
    <table class="ski-facts">${rows}</table>
    <p class="ski-links"><a href="${OSM_LINK(p.osm)}" target="_blank" rel="noopener noreferrer">In OpenStreetMap ansehen</a></p>
    <p class="ski-note">Quelle: © OpenStreetMap-Mitwirkende (ODbL); Höhen swisstopo. Pistenfarbe laut OSM, Zustand und Öffnung vor Ort prüfen.</p>
  </div>`;
}

export function tourTitle(r: TourRecord): string {
  return r.n ?? (r.t ? `Route auf ${r.t}` : `${TOUR_KIND_LABEL[r.k]} (ohne Namen)`);
}

/** One route in the info window: values from swisstopo/SAC and the height model only. */
export function tourFacts(r: TourRecord): [string, string][] {
  const rows: [string, string][] = [];
  rows.push(["Art", TOUR_KIND_LABEL[r.k]]);
  if (r.t) rows.push(["Ziel", r.tz ? `${r.t}, ${nf0.format(r.tz)} m` : r.t]);
  rows.push(["Schwierigkeit", r.dif ? `${r.dif} (SAC-Skala)` : "ungeprüft"]);
  rows.push([
    "Aufstieg",
    r.up != null
      ? `${nf0.format(r.up)} Hm${r.upt ? `, ${fmtMinutes(r.upt)}` : ""} (SAC)`
      : "ungeprüft",
  ]);
  if (r.dn != null)
    rows.push([
      r.k === "ski" ? "Abfahrt" : "Abstieg",
      `${nf0.format(r.dn)} Hm${r.dnt ? `, ${fmtMinutes(r.dnt)}` : ""} (SAC)`,
    ]);
  rows.push(["Länge", `${fmtLength(r.len)} (Linie swisstopo)`]);
  rows.push(["Höhe", heightsText(r.z0, r.z1)]);
  return rows;
}

export function segFlags(p: TourSegProps): string[] {
  const out: string[] = [];
  if (p.a) out.push(ACCESS_LABEL[p.a]);
  if (p.dir) out.push(DIR_LABEL[p.dir]);
  return out;
}

/** Most routes listed in one window (a shared valley approach can carry dozens). */
export const MAX_LISTED = 6;

export function tourPopupHtml(p: TourSegProps, routes: TourRecord[], ids: number[]): string {
  const flags = segFlags(p);
  const shown = ids.slice(0, MAX_LISTED);
  const items = shown
    .map((i) => {
      const r = routes[i];
      if (!r) return "";
      const rows = tourFacts(r)
        .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
        .join("");
      return `<li class="ski-route">
        <p class="ski-route-name"><span class="ski-sw" style="background:${TOUR_COLOR[r.k === "ski" ? "s" : "w"]}"></span>${esc(tourTitle(r))}</p>
        <table class="ski-facts">${rows}</table>
        <p class="ski-links"><button type="button" class="ski-show" data-route="${i}">Auf der Karte zeigen</button>${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">SAC-Tourenportal</a>` : ""}</p>
      </li>`;
    })
    .join("");
  const more =
    ids.length > shown.length
      ? `<p class="ski-muted">und ${ids.length - shown.length} weitere Routen auf diesem Stück</p>`
      : "";
  const kind =
    p.k === "w" ? "Schneeschuhroute" : p.k === "b" ? "Ski- und Schneeschuhroute" : "Skitourenroute";
  return `<div class="ski-popup">
    <p class="ski-title">${kind}${ids.length > 1 ? ` · ${ids.length} Routen` : ""}</p>
    ${flags.length ? `<p class="ski-flags">${flags.map(esc).join(" · ")}</p>` : ""}
    ${ids.length ? `<ul class="ski-routes">${items}</ul>${more}` : `<p>Stück im Routennetz ohne Routenangaben (swisstopo: „Keine Routeninfo verfügbar“).</p>`}
    <p class="ski-note">Der Verlauf im Gelände hängt von den Verhältnissen ab. Lawinenbulletin, Hangneigung und Wildruhezonen prüfen. Quelle: swisstopo Skirouten/Schneeschuhrouten mit dem SAC (Opendata BY); Höhen swisstopo.</p>
  </div>`;
}

export function areaPopupHtml(a: SkiAreaRecord): string {
  return `<div class="ski-popup">
    <p class="ski-title">${a.n ? `Skigebiet ${esc(a.n)}` : "Skigebiet (ohne Namen in OSM)"}</p>
    ${a.op ? `<p class="ski-muted">Betreiber ${esc(a.op)}</p>` : ""}
    <p>Fläche aus OSM (<code>landuse=winter_sports</code>). Betriebszeiten und offene Pisten: ungeprüft.</p>
    <p class="ski-links">${a.web ? `<a href="${esc(a.web)}" target="_blank" rel="noopener noreferrer">Website</a> · ` : ""}<a href="${OSM_LINK(a.osm)}" target="_blank" rel="noopener noreferrer">In OpenStreetMap ansehen</a></p>
    <p class="ski-note">Quelle: © OpenStreetMap-Mitwirkende (ODbL).</p>
  </div>`;
}

/* ---------------------------------------------------------------------------------------------
 * legend
 * ------------------------------------------------------------------------------------------- */

const line = (color: string, dash = "", width = 3) =>
  `<svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:${color};stroke-width:${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}/></svg>`;

export function pisteLegendHtml(): string {
  return `<div class="legend-ski-pistes" hidden>
    <p class="legend-head" id="legend-ski-pistes">Pisten und Skigebiete (OSM)</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-ski-pistes">
      <li>${line(PISTE_COLOR.blue)}leicht (blau)</li>
      <li>${line(PISTE_COLOR.red)}mittel (rot)</li>
      <li>${line(PISTE_COLOR.black)}schwer (schwarz)</li>
      <li>${line(PISTE_COLOR.freeride, "5 3")}Freeride/Skiroute, nicht präpariert</li>
      <li>${line(PISTE_COLOR.unknown)}Schwierigkeit ungeprüft</li>
      <li><span class="legend-swatch ski-area-sw" style="height:10px"></span>Skigebiet (Fläche)</li>
    </ul>
    <p class="legend-note">Klick auf eine Piste: Name, Schwierigkeit, Länge, Höhen. Offen oder geschlossen: ungeprüft.</p>
  </div>`;
}

export function tourLegendHtml(): string {
  return `<div class="legend-ski-tours" hidden>
    <p class="legend-head" id="legend-ski-tours">Skitouren und Schneeschuh (swisstopo, SAC)</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-ski-tours">
      <li>${line(TOUR_COLOR.s, "", 2.5)}Skitourenroute</li>
      <li>${line(TOUR_COLOR.w, "", 2.5)}Schneeschuhroute</li>
      <li>${line("#555", "4 3", 2.5)}Erhöhte Vorsicht</li>
      <li>${line("#555", "1 3", 2.5)}Nur zu Fuss</li>
    </ul>
    <p class="legend-note">Klick zeigt die Routen auf dem Stück (SAC-Schwierigkeit, Aufstieg, Höhen). Verlauf je nach Verhältnissen.</p>
  </div>`;
}

export function wildlifeLegendHtml(): string {
  return `<div class="legend-ski-wildlife" hidden>
    <p class="legend-head" id="legend-ski-wildlife">Wildruhezonen und Wildschutzgebiete</p>
    <ul class="legend-list" aria-labelledby="legend-ski-wildlife">
      <li><span class="legend-swatch" style="background:#f4a39a;height:10px"></span>rechtsverbindlich</li>
      <li><span class="legend-swatch" style="background:#fde38a;height:10px"></span>empfohlen</li>
      <li>${line("#3f9a2b", "", 2.5)}erlaubter Weg / erlaubte Route</li>
    </ul>
    <p class="legend-note">Kantone/BAFU über swisstopo. Darin nur erlaubte Routen begehen. Schutzzeiten: <a href="https://www.wildruhezonen.ch" target="_blank" rel="noopener noreferrer">wildruhezonen.ch</a></p>
  </div>`;
}
