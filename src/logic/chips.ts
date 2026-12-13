import { SCENERY_LABEL, ALL_TIERS, DEFAULT_FILTERS, type Filters } from "../types";
import { NET_LEVEL_LABEL, TIER_LABEL, TYPE_LABEL } from "../ui/labels";

/** Removable summary of one active filter ("chip" above the list). */
export interface FilterChip {
  key: string;
  label: string;
}

const MONTH = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];
const LIST: Record<Exclude<Filters["list"], "all">, string> = {
  bookmarked: "Merkliste",
  wish: "Will ich noch",
  done: "Erledigt",
  open: "Noch nicht gemacht",
};
const nf = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });

/** Active filters as chips, in the order of the filter panel. */
export function filterChips(f: Filters): FilterChip[] {
  const c: FilterChip[] = [];
  if (f.start) c.push({ key: "start", label: `Start ab ${f.start.name} · ${f.radiusKm} km` });
  if (ALL_TIERS.some((t) => !f.tiers.includes(t)))
    c.push({ key: "tiers", label: `Quelle: ${f.tiers.map((t) => TIER_LABEL[t]).join(", ")}` });
  if (f.sac.length) c.push({ key: "sac", label: `SAC ${f.sac.join(", ")}` });
  if (f.maxDurationH != null)
    c.push({ key: "maxDurationH", label: `bis ${nf.format(f.maxDurationH)} h` });
  if (f.minDistanceKm != null && f.maxDistanceKm != null)
    c.push({ key: "length", label: `Länge ${f.minDistanceKm}–${f.maxDistanceKm} km` });
  else if (f.minDistanceKm != null)
    c.push({ key: "length", label: `Länge ab ${f.minDistanceKm} km` });
  else if (f.maxDistanceKm != null)
    c.push({ key: "length", label: `Länge bis ${f.maxDistanceKm} km` });
  if (f.minStars != null) c.push({ key: "minStars", label: `ab ${nf.format(f.minStars)} Sterne` });
  if (f.maxAscentM != null) c.push({ key: "maxAscentM", label: `bis ${f.maxAscentM} m Aufstieg` });
  const m = (v: number) => nf.format(v);
  if (f.minHighM != null && f.maxHighM != null)
    c.push({ key: "high", label: `Höchster Punkt ${m(f.minHighM)}–${m(f.maxHighM)} m` });
  else if (f.minHighM != null)
    c.push({ key: "high", label: `Höchster Punkt ab ${m(f.minHighM)} m` });
  else if (f.maxHighM != null)
    c.push({ key: "high", label: `Höchster Punkt bis ${m(f.maxHighM)} m` });
  if (f.region) c.push({ key: "region", label: f.region });
  if (f.types.length) c.push({ key: "types", label: f.types.map((t) => TYPE_LABEL[t]).join(", ") });
  if (f.networks.length)
    c.push({
      key: "networks",
      label: `Netz ${f.networks.map((n) => NET_LEVEL_LABEL[n]).join(", ")}`,
    });
  if (f.view) c.push({ key: "view", label: "Aussicht" });
  if (f.scenery.length)
    c.push({ key: "scenery", label: f.scenery.map((t) => SCENERY_LABEL[t]).join(" + ") });
  if (f.ptStart) c.push({ key: "ptStart", label: "ÖV am Start" });
  if (f.known) c.push({ key: "known", label: "Bekannt" });
  if (f.months.length) c.push({ key: "months", label: `Saison ${seasonLabel(f.months)}` });
  if (f.family) c.push({ key: "family", label: "Familientauglich" });
  if (f.ridge) c.push({ key: "ridge", label: "Gratwanderung" });
  if (f.list !== "all") c.push({ key: "list", label: LIST[f.list] });
  if (f.query) c.push({ key: "query", label: `«${f.query}»` });
  return c;
}

/** Filters with the chip's filter reset to its default. */
/**
 * Short label of chosen months: runs of consecutive months (also across the year end) as "Dez–Feb",
 * single months by name, e.g. [1, 2, 7, 12] → "Dez–Feb, Jul".
 */
export function seasonLabel(months: number[]): string {
  const set = new Set(months);
  if (set.size >= 12) return "ganzes Jahr";
  // start of a run: month whose predecessor is not chosen
  const prev = (m: number) => ((m + 10) % 12) + 1;
  const next = (m: number) => (m % 12) + 1;
  const runs: string[] = [];
  for (let m = 1; m <= 12; m++) {
    if (!set.has(m) || set.has(prev(m))) continue;
    let end = m;
    while (set.has(next(end)) && next(end) !== m) end = next(end);
    const short = (x: number) => MONTH[x - 1].slice(0, 3);
    const label = end === m ? short(m) : `${short(m)}–${short(end)}`;
    // a run across the year end (Dez–Feb) reads first, like the calendar year it opens
    if (end < m) runs.unshift(label);
    else runs.push(label);
  }
  return runs.join(", ");
}

export function removeChip(f: Filters, key: string): Filters {
  if (key === "length") return { ...f, minDistanceKm: null, maxDistanceKm: null };
  if (key === "high") return { ...f, minHighM: null, maxHighM: null };
  if (!(key in DEFAULT_FILTERS) || key === "radiusKm") return f;
  const k = key as keyof Filters;
  const def = DEFAULT_FILTERS[k];
  return { ...f, [k]: Array.isArray(def) ? [...def] : def };
}
