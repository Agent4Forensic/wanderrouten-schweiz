/**
 * Opening hours of a hut / restaurant for a given day (and time or break window), from the OSM tags
 * of the POI (`opening_hours`, `opening_hours:kitchen`, `seasonal`, `check_date:opening_hours`).
 * Nothing is guessed: no value -> "ungeprüft"; value not parseable -> raw text, "nicht ausgewertet".
 */
import type { Poi } from "../types";
import {
  outOfSeason,
  parseOpeningHours,
  spansOn,
  spansText,
  stateDuring,
  weekdayOf,
  type ParsedHours,
} from "./openinghours";

export type HoursState = "open" | "partial" | "closed" | "unparsed" | "unchecked";

export interface PoiHours {
  state: HoursState;
  /** one German sentence, e.g. "am 20.12. 10:00–11:00 geöffnet (Mo–So 09:00–17:00)" */
  text: string;
  /** season as text if known ("Jun–Okt", "Sommersaison") */
  season: string | null;
  /** extra line for the kitchen, if tagged */
  kitchen: string | null;
  /** raw OSM value, shown with the sentence */
  raw: string | null;
  /** hint to add (public holidays not evaluated) */
  note: string | null;
  website: string | null;
  phone: string | null;
}

const WD_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const SEASONAL: Record<string, string> = {
  summer: "Sommersaison",
  winter: "Wintersaison",
  spring: "Frühlingssaison",
  autumn: "Herbstsaison",
  yes: "saisonal",
  dry_season: "Trockenzeit",
  wet_season: "Regenzeit",
};

/** kinds for which opening hours are asked for */
export const hoursKind = (p: Poi): boolean => p.kind === "hut" || p.kind === "food";

export function dateLabel(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${WD_DE[weekdayOf(iso)]} ${d}.${m}.`;
}

/** tel: number from an OSM phone tag; null unless it only holds digits and phone punctuation */
export function phoneOf(p: Poi): { text: string; href: string } | null {
  const raw = (p.tags.phone ?? p.tags["contact:phone"] ?? "").split(";")[0].trim();
  if (!/^\+?[\d\s()/.-]{6,30}$/.test(raw)) return null;
  return { text: raw, href: `tel:${raw.replace(/[^\d+]/g, "")}` };
}

const label = (st: "open" | "partial" | "closed"): string =>
  st === "open" ? "geöffnet" : st === "partial" ? "nur teilweise geöffnet" : "geschlossen";

function evalOne(
  parsed: ParsedHours,
  date: string,
  from: number | null,
  until: number | null,
): { state: HoursState; text: string; note: string | null } {
  const sp = spansOn(parsed, date);
  const day = dateLabel(date);
  const note = parsed.phRule ? "Feiertage nicht berücksichtigt" : null;
  const hours = outOfSeason(parsed, date)
    ? `ausserhalb der Saison${parsed.season ? ` (${parsed.season})` : ""}`
    : spansText(sp);
  if (from == null) {
    return {
      state: sp.length ? "open" : "closed",
      text: sp.length ? `${day} geöffnet ${hours}` : `${day} ${hours}`,
      note,
    };
  }
  const st = stateDuring(parsed, date, from, until ?? from);
  const when = `${day} ${String(Math.floor(from / 60)).padStart(2, "0")}:${String(from % 60).padStart(2, "0")}`;
  return { state: st, text: `${when} ${label(st)} (${hours})`, note };
}

/**
 * Hours of `poi` on `date` (YYYY-MM-DD): at minute `from` (or for the window from–until), without
 * `from` for the whole day.
 */
export function poiHours(
  poi: Poi,
  date: string,
  fromMin: number | null = null,
  untilMin: number | null = null,
): PoiHours {
  // the day plan works with fractional minutes
  const from = fromMin == null ? null : Math.round(fromMin);
  const until = untilMin == null ? null : Math.round(untilMin);
  const raw = poi.tags.opening_hours?.trim() || null;
  const kitchenRaw = poi.tags["opening_hours:kitchen"]?.trim() || null;
  const seasonalTag = poi.tags.seasonal?.trim() || null;
  const seasonalText = seasonalTag ? (SEASONAL[seasonalTag] ?? null) : null;
  const web = poi.tags.website ?? poi.tags["contact:website"] ?? null;
  const base = {
    raw,
    kitchen: null as string | null,
    season: seasonalText,
    website: web,
    phone: phoneOf(poi)?.text ?? null,
  };
  let kitchen: string | null = null;
  if (kitchenRaw) {
    const kp = parseOpeningHours(kitchenRaw);
    if (kp) {
      const e = evalOne(kp, date, from, until);
      kitchen = `Küche: ${e.text}`;
    } else kitchen = `Küche: ${kitchenRaw} (nicht ausgewertet)`;
  }
  if (!raw) {
    return {
      ...base,
      kitchen,
      state: "unchecked",
      text: "Öffnungszeiten ungeprüft – beim Betrieb nachfragen",
      note: null,
    };
  }
  const parsed = parseOpeningHours(raw);
  if (!parsed) {
    return {
      ...base,
      kitchen,
      state: "unparsed",
      text: `Öffnungszeiten laut OSM: ${raw} (nicht ausgewertet)`,
      note: null,
    };
  }
  const e = evalOne(parsed, date, from, until);
  return {
    ...base,
    kitchen,
    season: parsed.season ? `Saison ${parsed.season}` : seasonalText,
    state: e.state,
    text: e.text,
    note: e.note,
  };
}

export const STALE_HINT =
  "OSM-Öffnungszeiten werden von Freiwilligen gepflegt und können veraltet sein.";

/** "Stand des Auszugs" as dd.mm.yyyy from an ISO timestamp */
export function extractDateText(ts: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ts ?? "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

/* ---- the day shown in the POI list follows the day chosen in "Tag planen" ---- */

let plannedDay: string | null = null;
const listeners = new Set<(d: string | null) => void>();

export const getPlannedDay = (): string | null => plannedDay;
export function setPlannedDay(d: string | null): void {
  plannedDay = d;
  for (const l of [...listeners]) l(d);
}
export function onPlannedDay(l: (d: string | null) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
