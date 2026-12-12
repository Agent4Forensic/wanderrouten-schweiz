/**
 * SLF avalanche bulletin (DECISIONS Nr. 86): parse the official GeoJSON of the WSL Institute for
 * Snow and Avalanche Research SLF (CAAMLv6 content, API version 5) into what the map shows – the
 * danger level per warning region, elevations and aspects of the avalanche problems, validity.
 *
 * Source: `https://aws.slf.ch/api/bulletin/caaml/v5/de/geojson` (licence CC BY 4.0, source reference
 * "WSL-Institut für Schnee- und Lawinenforschung SLF" with a link to www.slf.ch is mandatory).
 * Nothing is computed or judged here: levels, elevations, aspects and texts come from the bulletin
 * unchanged. A region without a danger rating stays "keine Gefahrenstufe im Bulletin". Pure logic
 * (no DOM, no MapLibre), tested in Node.
 */

export const SLF_BULLETIN_URL = "https://aws.slf.ch/api/bulletin/caaml/v5/de/geojson";
/** full bulletin (web page of the SLF; the API's PDF endpoint returned a placeholder when checked) */
export const SLF_BULLETIN_PAGE = "https://www.slf.ch/de/lawinenbulletin-und-schneesituation/";
/** the SLF asks data users to link its feedback tool */
export const SLF_FEEDBACK_URL = "https://pro.slf.ch/reply/public/#/";
export const SLF_ATTRIBUTION =
  '<a href="https://www.slf.ch" target="_blank" rel="noopener noreferrer">WSL-Institut für Schnee- und Lawinenforschung SLF</a> (CC BY 4.0)';

/** CAAML/EAWS danger rating values */
export type DangerValue =
  "low" | "moderate" | "considerable" | "high" | "very_high" | "no_snow" | "no_rating";

/** level 1–5; 0 = no level (no snow, no rating, unknown value) */
export const DANGER_LEVEL: Record<string, number> = {
  low: 1,
  moderate: 2,
  considerable: 3,
  high: 4,
  very_high: 5,
};

export const LEVEL_LABEL = [
  "keine Gefahrenstufe",
  "gering",
  "mässig",
  "erheblich",
  "gross",
  "sehr gross",
];

/**
 * Colours of the danger levels. Levels 1–3 as delivered by the SLF in the bulletin (`fill`,
 * checked 13.12.2026: #CCFF66, #FFFF00, #FF9900); 4 and 5 from the EAWS danger scale
 * (avalanches.org), used only if a feature comes without `fill`.
 */
export const LEVEL_COLOR = ["#d9d9d4", "#CCFF66", "#FFFF00", "#FF9900", "#E51C20", "#000000"];

const NO_LEVEL_LABEL: Record<string, string> = {
  no_snow: "kein Schnee",
  no_rating: "keine Beurteilung",
};

export const PROBLEM_LABEL: Record<string, string> = {
  new_snow: "Neuschnee",
  wind_slab: "Triebschnee",
  persistent_weak_layers: "Altschnee",
  wet_snow: "Nassschnee",
  gliding_snow: "Gleitschnee",
  cornices: "Wechten",
  favourable_situation: "günstige Situation",
  no_distinct_avalanche_problem: "kein ausgeprägtes Lawinenproblem",
};

const PERIOD_LABEL: Record<string, string> = {
  all_day: "",
  earlier: "früher am Tag",
  later: "später am Tag",
};

const SUBDIVISION: Record<string, string> = { plus: "+", minus: "-", neutral: "=" };

/** CAAML aspects (N, NE, …) in German, clockwise from north */
export const ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const ASPECT_DE: Record<string, string> = {
  N: "N",
  NE: "NO",
  E: "O",
  SE: "SO",
  S: "S",
  SW: "SW",
  W: "W",
  NW: "NW",
};

/* ---------- raw format (only the fields used) ---------- */

interface RawElevation {
  lowerBound?: string;
  upperBound?: string;
}
interface RawRating {
  mainValue?: string;
  validTimePeriod?: string;
  elevation?: RawElevation;
  aspects?: string[];
  customData?: { CH?: { subdivision?: string } };
}
interface RawProblem {
  problemType?: string;
  validTimePeriod?: string;
  elevation?: RawElevation;
  aspects?: string[];
  dangerRatingValue?: string;
  comment?: string;
}
export interface RawBulletinProps {
  bulletinID?: string;
  lang?: string;
  validTime?: { startTime?: string; endTime?: string };
  nextUpdate?: string;
  publicationTime?: string;
  unscheduled?: boolean;
  regions?: { regionID?: string; name?: string }[];
  dangerRatings?: RawRating[];
  avalancheProblems?: RawProblem[];
  fill?: string | null;
}
export type RawBulletin = GeoJSON.FeatureCollection<GeoJSON.Geometry | null, RawBulletinProps>;

/* ---------- parsed ---------- */

export interface Rating {
  level: number;
  /** "erheblich (3+)" / "kein Schnee" */
  label: string;
  /** "oberhalb von 2200 m", "" = all elevations */
  elevation: string;
  /** "später am Tag", "" = all day */
  period: string;
}

export interface Problem {
  label: string;
  elevation: string;
  /** German aspect names, clockwise from north */
  aspects: string[];
  /** CAAML codes (N, NE, …) for the compass rose */
  aspectCodes: string[];
  period: string;
  level: number;
}

export interface Region {
  id: string;
  name: string;
  /** highest level of the ratings (0 = none) – the colour on the map */
  level: number;
  color: string | null;
  ratings: Rating[];
  problems: Problem[];
  bulletinId: string | null;
}

export interface Bulletin {
  regions: Map<string, Region>;
  /** whole bulletin: window in which all regional parts are valid (latest start, earliest end; ms) */
  validFrom: number | null;
  validTo: number | null;
  nextUpdate: number | null;
  published: number | null;
  unscheduled: boolean;
  /** no active bulletin (the API returns an empty feature list, e.g. outside the season) */
  empty: boolean;
}

const time = (s?: string): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

export function elevationText(e?: RawElevation): string {
  if (!e) return "";
  const v = (s?: string) => (s === "treeline" ? "der Waldgrenze" : s ? `${s} m` : "");
  const lo = v(e.lowerBound);
  const hi = v(e.upperBound);
  if (lo && hi) return `zwischen ${lo} und ${hi}`;
  if (lo) return `oberhalb von ${lo}`;
  if (hi) return `unterhalb von ${hi}`;
  return "";
}

export function ratingLabel(r: RawRating): string {
  const level = DANGER_LEVEL[r.mainValue ?? ""] ?? 0;
  if (!level) return NO_LEVEL_LABEL[r.mainValue ?? ""] ?? "keine Gefahrenstufe";
  const sub = SUBDIVISION[r.customData?.CH?.subdivision ?? ""] ?? "";
  return `${LEVEL_LABEL[level]} (${level}${sub === "=" ? "" : sub})`;
}

const orderAspects = (a?: string[]): string[] =>
  ASPECTS.filter((x) => (a ?? []).includes(x)).map(String);

export function parseBulletin(fc: RawBulletin | null | undefined): Bulletin {
  const regions = new Map<string, Region>();
  let validFrom: number | null = null;
  let validTo: number | null = null;
  let nextUpdate: number | null = null;
  let published: number | null = null;
  let unscheduled = false;
  let rated = 0;
  for (const f of fc?.features ?? []) {
    const p = f.properties ?? {};
    const ratings: Rating[] = (p.dangerRatings ?? []).map((r) => ({
      level: DANGER_LEVEL[r.mainValue ?? ""] ?? 0,
      label: ratingLabel(r),
      elevation: elevationText(r.elevation),
      period: PERIOD_LABEL[r.validTimePeriod ?? ""] ?? "",
    }));
    const problems: Problem[] = (p.avalancheProblems ?? []).map((q) => ({
      label: PROBLEM_LABEL[q.problemType ?? ""] ?? q.problemType ?? "ungeprüft",
      elevation: elevationText(q.elevation),
      aspectCodes: orderAspects(q.aspects),
      aspects: orderAspects(q.aspects).map((a) => ASPECT_DE[a]),
      period: PERIOD_LABEL[q.validTimePeriod ?? ""] ?? "",
      level: DANGER_LEVEL[q.dangerRatingValue ?? ""] ?? 0,
    }));
    const level = Math.max(0, ...ratings.map((r) => r.level));
    if (p.bulletinID) {
      rated++;
      const vf = time(p.validTime?.startTime);
      const vt = time(p.validTime?.endTime);
      const nu = time(p.nextUpdate);
      const pub = time(p.publicationTime);
      // conservative: the window in which every regional bulletin is valid
      if (vf != null) validFrom = validFrom == null ? vf : Math.max(validFrom, vf);
      if (vt != null) validTo = validTo == null ? vt : Math.min(validTo, vt);
      if (nu != null) nextUpdate = nextUpdate == null ? nu : Math.min(nextUpdate, nu);
      if (pub != null) published = published == null ? pub : Math.max(published, pub);
      unscheduled ||= !!p.unscheduled;
    }
    for (const r of p.regions ?? []) {
      if (!r.regionID) continue;
      regions.set(r.regionID, {
        id: r.regionID,
        name: r.name ?? r.regionID,
        level,
        color: p.fill ?? (level ? LEVEL_COLOR[level] : null),
        ratings,
        problems,
        bulletinId: p.bulletinID ?? null,
      });
    }
  }
  return {
    regions,
    validFrom,
    validTo,
    nextUpdate,
    published,
    unscheduled,
    empty: rated === 0,
  };
}

/** Features for the map: one per region polygon with `rid`, `lvl` and `col` (null = no level). */
export function mapFeatures(
  fc: RawBulletin | null | undefined,
  b: Bulletin,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const f of fc?.features ?? []) {
    if (!f.geometry) continue;
    for (const r of f.properties?.regions ?? []) {
      const reg = r.regionID ? b.regions.get(r.regionID) : undefined;
      if (!reg) continue;
      features.push({
        type: "Feature",
        properties: { rid: reg.id, lvl: reg.level, col: reg.color ?? "" },
        geometry: f.geometry,
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export type Validity = "valid" | "expired" | "future" | "unknown" | "none";

/** Is the bulletin valid at `now`? "none" = no active bulletin at all. */
export function validity(b: Bulletin, now: number): Validity {
  if (b.empty) return "none";
  if (b.validFrom == null || b.validTo == null) return "unknown";
  if (now < b.validFrom) return "future";
  if (now >= b.validTo) return "expired";
  return "valid";
}

export const VALIDITY_LABEL: Record<Validity, string> = {
  valid: "gültig",
  expired: "abgelaufen – nicht mehr verwenden",
  future: "noch nicht gültig",
  unknown: "Gültigkeit ungeprüft",
  none: "kein aktuelles Bulletin",
};

/**
 * Cache rule for the stored answer: valid for at most `maxMs`, but a stored answer fetched before
 * the announced next issue (`nextUpdate`) or after its validity ended counts as outdated.
 * Returns the TTL (ms) to pass to `cachedJson` for a second, refreshing look-up.
 */
export function refreshTtl(b: Bulletin, fetchedAt: number, now: number, maxMs: number): number {
  let ttl = maxMs;
  for (const t of [b.nextUpdate, b.validTo])
    if (t != null && now >= t && fetchedAt < t) ttl = Math.min(ttl, Math.max(0, now - t));
  return ttl;
}

const FMT = new Intl.DateTimeFormat("de-CH", {
  timeZone: "Europe/Zurich",
  weekday: "short",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** "Sa., 13.12., 17:00" in Swiss time */
export const fmtTime = (t: number | null): string => (t == null ? "ungeprüft" : FMT.format(t));

/** One line for the status box: validity, issue times. */
export function statusLine(b: Bulletin, now: number): string {
  const v = validity(b, now);
  if (v === "none")
    return "Zurzeit kein Lawinenbulletin (ausserhalb der Saison oder nicht veröffentlicht).";
  const parts = [`${VALIDITY_LABEL[v]}: ${fmtTime(b.validFrom)} bis ${fmtTime(b.validTo)}`];
  if (b.nextUpdate != null && b.nextUpdate > now)
    parts.push(`nächste Ausgabe ${fmtTime(b.nextUpdate)}`);
  if (b.unscheduled) parts.push("ausserplanmässige Ausgabe");
  return parts.join(" · ");
}

/** Count of regions per level (index 0–5), for the legend. */
export function levelCounts(b: Bulletin): number[] {
  const n = [0, 0, 0, 0, 0, 0];
  for (const r of b.regions.values()) n[r.level]++;
  return n;
}

/**
 * Compass rose like in the bulletin: eight sectors, the affected aspects filled. `codes` = CAAML
 * aspects (N, NE, …). Returns an inline SVG string (aria-hidden; the aspects are also in the text).
 */
export function aspectRoseSvg(codes: readonly string[], size = 28): string {
  const c = size / 2;
  const r = c - 1.5;
  const pt = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
  };
  const sectors = ASPECTS.map((a, i) => {
    const mid = i * 45;
    const on = codes.includes(a);
    return `<path d="M${c} ${c} L${pt(mid - 22.5)} A${r} ${r} 0 0 1 ${pt(mid + 22.5)} Z" class="${on ? "ava-asp-on" : "ava-asp-off"}" data-aspect="${a}"/>`;
  }).join("");
  return `<svg class="ava-rose" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${sectors}<text x="${c}" y="6.5" text-anchor="middle">N</text></svg>`;
}
