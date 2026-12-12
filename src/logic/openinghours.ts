/**
 * Small, deliberate parser for OSM `opening_hours` (https://wiki.openstreetmap.org/wiki/Key:opening_hours).
 * It understands only the common forms and refuses everything else, so nothing is guessed:
 *
 *   rules separated by ";"; each rule = [months or month-days] [weekdays] (times | off | closed | open) | 24/7
 *   - weekdays: Mo-Fr, Sa,Su, Fr-Mo (wraps), PH (public holiday)
 *   - times: 08:00-12:00,13:30-17:00; past midnight (22:00-02:00) and 24:00 as end
 *   - months: Jun-Oct, Nov-Apr (wraps), Jun,Sep; month-days: Dec 25, Dec 24-26
 *   - later rules replace earlier ones for the days they cover (OSM semantics); a day no rule
 *     covers counts as closed
 *
 * Not parsed (-> `null`, caller shows the raw text as "nicht ausgewertet"): comments in quotes,
 * "+", sunrise/sunset, week numbers, years, "[n]" weekday indices, school holidays, "unknown",
 * additional rules after ",".
 *
 * Public holidays: Swiss holidays differ per canton and Easter-based ones move, so only 1 Jan and
 * 25 Dec are applied for `PH`. `phRule` tells the caller to say "Feiertage nicht berücksichtigt".
 */

export interface Span {
  /** minutes since midnight; `to` may be up to 1440 (24:00) or more for past-midnight spans */
  from: number;
  to: number;
}

interface DateRange {
  /** month*100+day */
  from: number;
  to: number;
}

export interface Rule {
  dates: DateRange[] | null;
  /** 0 = Monday … 6 = Sunday; null = every day */
  days: number[] | null;
  ph: boolean;
  /** empty = closed ("off") */
  spans: Span[];
  /** rule applies on public holidays only (PH without weekdays) */
  phOnly: boolean;
  /** follows a "," in the same ";" group: adds its spans where the group's earlier rule matched */
  additive?: boolean;
}

export interface ParsedHours {
  rules: Rule[];
  /** at least one rule mentions PH */
  phRule: boolean;
  /** month/date restriction of the opening rules, e.g. "Jun–Okt" (null = none) */
  season: string | null;
}

const WD = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MON_DE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const SPAN_RE = /^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/;

function parseTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 30) return null; // "24:30" = 00:30 next day
  return h * 60 + min;
}

function parseSpans(tok: string): Span[] | null {
  const out: Span[] = [];
  for (const part of tok.split(",")) {
    const m = SPAN_RE.exec(part);
    if (!m) return null;
    const a = parseTime(m[1]);
    const b = parseTime(m[2]);
    if (a == null || b == null || a === b || a >= 1440) return null;
    // end < start: past midnight ("22:00-02:00")
    out.push({ from: a, to: b > a ? b : b + 1440 });
  }
  return out;
}

function parseWeekdays(tok: string): { days: number[]; ph: boolean } | null {
  const days = new Set<number>();
  let ph = false;
  for (const part of tok.split(",")) {
    if (part === "PH") {
      ph = true;
      continue;
    }
    const m = /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/.exec(part);
    if (!m) return null;
    const a = WD.indexOf(m[1]);
    const b = m[2] ? WD.indexOf(m[2]) : a;
    for (let d = a; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === b) break;
    }
  }
  return { days: [...days].sort(), ph };
}

const M3 = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const DATE_ITEM = `${M3}(?: \\d{1,2})?(?:-(?:${M3}(?: \\d{1,2})?|\\d{1,2}))?`;
const DATE_SEL = new RegExp(`^${DATE_ITEM}(?:,${DATE_ITEM})*(?= |$)`);
const ITEM_RE = new RegExp(`^(${M3})(?: (\\d{1,2}))?(?:-(?:(${M3})(?: (\\d{1,2}))?|(\\d{1,2})))?$`);

/** "Jun-Oct", "Dec 25", "Dec 24-26", "Dec 15-Mar 31,May 01-Nov 10" -> ranges of month*100+day */
function parseDateSelector(sel: string): DateRange[] | null {
  const out: DateRange[] = [];
  for (const item of sel.split(",")) {
    const m = ITEM_RE.exec(item);
    if (!m) return null;
    const m1 = MON.indexOf(m[1]) + 1;
    const d1 = m[2] ? Number(m[2]) : null;
    const m2 = m[3] ? MON.indexOf(m[3]) + 1 : null;
    const d2 = m[4] ? Number(m[4]) : m[5] ? Number(m[5]) : null;
    if ((d1 != null && (d1 < 1 || d1 > 31)) || (d2 != null && (d2 < 1 || d2 > 31))) return null;
    if (m2 == null) {
      // "Jun", "Jun-…"-less forms: whole month, or "Dec 25" / "Dec 24-26"
      if (d1 == null) {
        if (d2 != null) return null;
        out.push({ from: m1 * 100 + 1, to: m1 * 100 + 31 });
      } else out.push({ from: m1 * 100 + d1, to: m1 * 100 + (d2 ?? d1) });
    } else if (d1 == null && d2 == null) out.push({ from: m1 * 100 + 1, to: m2 * 100 + 31 });
    else if (d1 != null && d2 != null) out.push({ from: m1 * 100 + d1, to: m2 * 100 + d2 });
    else return null; // "Jun-Sep 15", "Dec 24-Jan": not unambiguous
  }
  return out;
}

function parseRule(src: string): Rule | null {
  // "Apr-Oct: Mo-Su …" -> colon after a selector is optional syntax; spaces around "-" and ","
  const s = src
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*,\s*/g, ",")
    .replace(/([A-Za-z0-9]):(?=\s)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return null;
  if (s === "24/7")
    return { dates: null, days: null, ph: false, spans: [{ from: 0, to: 1440 }], phOnly: false };
  let rest0 = s;
  let dates: DateRange[] | null = null;
  const dm = DATE_SEL.exec(s);
  if (dm) {
    dates = parseDateSelector(dm[0]);
    if (!dates) return null;
    rest0 = s.slice(dm[0].length).trim();
  }
  const toks = rest0 ? rest0.split(" ") : [];
  let i = 0;
  let days: number[] | null = null;
  let ph = false;
  const wtok = toks[i] ?? "";
  if (/^(Mo|Tu|We|Th|Fr|Sa|Su|PH)/.test(wtok)) {
    const w = parseWeekdays(wtok);
    if (!w) return null;
    days = w.days.length ? w.days : null;
    ph = w.ph;
    i += 1;
  }
  const rest = toks.slice(i);
  let spans: Span[];
  if (rest.length !== 1) return null;
  if (rest[0] === "off" || rest[0] === "closed") spans = [];
  else if (rest[0] === "open") spans = [{ from: 0, to: 1440 }];
  else {
    const sp = parseSpans(rest[0]);
    if (!sp) return null;
    spans = sp;
  }
  return { dates, days, ph, spans, phOnly: ph && days == null };
}

function seasonText(rules: Rule[]): string | null {
  const parts: string[] = [];
  for (const r of rules) {
    if (!r.dates || r.spans.length === 0) continue;
    for (const d of r.dates) {
      const m1 = Math.floor(d.from / 100);
      const m2 = Math.floor(d.to / 100);
      const d1 = d.from % 100;
      const d2 = d.to % 100;
      let lab: string;
      if (d1 === 1 && d2 === 31)
        lab = m1 === m2 ? MON_DE[m1 - 1] : `${MON_DE[m1 - 1]}–${MON_DE[m2 - 1]}`;
      else if (m1 === m2)
        lab = d1 === d2 ? `${d1}. ${MON_DE[m1 - 1]}` : `${d1}.–${d2}. ${MON_DE[m1 - 1]}`;
      else lab = `${d1}. ${MON_DE[m1 - 1]}–${d2}. ${MON_DE[m2 - 1]}`;
      if (!parts.includes(lab)) parts.push(lab);
    }
  }
  return parts.length ? parts.join(", ") : null;
}

/** Parse an OSM opening_hours value; `null` = not safely parseable. */
export function parseOpeningHours(raw: string | null | undefined): ParsedHours | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text || /["+[]|sunrise|sunset|dawn|dusk|unknown|\bSH\b|\bweek\b|\|\|/i.test(text))
    return null;
  const rules: Rule[] = [];
  for (const part of text.split(";")) {
    if (part.trim() === "") continue; // trailing ";"
    // "Mo 08:00-12:00, Tu-Fr 09:00-17:00": a comma after times or off/open starts an additional rule
    const comps = part.replace(/\s+/g, " ").split(/(?<=\d:\d{2}|off|closed|open) ?, ?(?=[A-Za-z])/);
    for (const [i, c] of comps.entries()) {
      const r = parseRule(c);
      if (!r) return null;
      if (i > 0) r.additive = true;
      rules.push(r);
    }
  }
  if (!rules.length) return null;
  return { rules, phRule: rules.some((r) => r.ph), season: seasonText(rules) };
}

/* ---------- evaluation ---------- */

const ymd = (iso: string): { y: number; m: number; d: number } | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
};

/** 0 = Monday … 6 = Sunday of an ISO date (UTC, independent of the time zone) */
export function weekdayOf(iso: string): number {
  const p = ymd(iso);
  if (!p) return 0;
  return (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7;
}

export function addDays(iso: string, n: number): string {
  const p = ymd(iso);
  if (!p) return iso;
  const d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 1 Jan and 25 Dec are public holidays in every canton; others are not decided here. */
export const isSurePublicHoliday = (iso: string): boolean => /-(01-01|12-25)$/.test(iso);

function inDates(ranges: DateRange[], md: number): boolean {
  return ranges.some((r) =>
    r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to,
  );
}

/** Spans of the rules for `iso` itself (`to` may exceed 1440); null if no rule covers the day. */
function ownSpans(p: ParsedHours, iso: string): Span[] | null {
  const dt = ymd(iso);
  if (!dt) return null;
  const md = dt.m * 100 + dt.d;
  const wd = weekdayOf(iso);
  const ph = isSurePublicHoliday(iso);
  let res: Span[] | null = null;
  let hit = false; // an earlier rule of the same ";" group matched this day
  for (const r of p.rules) {
    if (!r.additive) hit = false;
    if (r.dates && !inDates(r.dates, md)) continue;
    const byDay = r.days ? r.days.includes(wd) : !r.phOnly;
    if (!byDay && !(r.ph && ph)) continue;
    res = r.additive && hit && res ? [...res, ...r.spans] : r.spans;
    hit = true;
  }
  return res;
}

/** Open intervals on `iso` in minutes of that day (carry-over from the evening before included). */
export function spansOn(p: ParsedHours, iso: string): Span[] {
  const out: Span[] = [];
  for (const s of ownSpans(p, iso) ?? []) out.push({ from: s.from, to: Math.min(s.to, 1440) });
  for (const s of ownSpans(p, addDays(iso, -1)) ?? [])
    if (s.to > 1440) out.push({ from: 0, to: s.to - 1440 });
  out.sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const s of out) {
    const last = merged[merged.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else merged.push({ ...s });
  }
  return merged;
}

export type OpenState = "open" | "partial" | "closed";

/** Open for the whole window / only partly / not at all (until omitted: a moment in time). */
export function stateDuring(
  p: ParsedHours,
  iso: string,
  from: number,
  until: number = from,
): OpenState {
  const sp = spansOn(p, iso);
  if (until === from) return sp.some((s) => s.from <= from && from < s.to) ? "open" : "closed";
  if (sp.some((s) => s.from <= from && s.to >= until)) return "open";
  if (sp.some((s) => s.from < until && s.to > from)) return "partial";
  return "closed";
}

export const fmtMin = (m: number): string =>
  `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** "09:00–17:00, 18:00–22:00" or "geschlossen" */
export function spansText(sp: Span[]): string {
  return sp.length
    ? sp.map((s) => `${fmtMin(s.from)}–${s.to === 1440 ? "24:00" : fmtMin(s.to)}`).join(", ")
    : "geschlossen";
}

/** Closed because month/date rules exist and none covers the day ("ausserhalb der Saison"). */
export function outOfSeason(p: ParsedHours, iso: string): boolean {
  if (spansOn(p, iso).length) return false;
  const dt = ymd(iso);
  if (!dt) return false;
  const md = dt.m * 100 + dt.d;
  const seasonal = p.rules.filter((r) => r.dates && r.spans.length);
  return seasonal.length > 0 && !seasonal.some((r) => inDates(r.dates ?? [], md));
}
