/**
 * iCalendar (RFC 5545) for the day plan: lines end with CRLF, are folded at 75 octets (UTF-8, never
 * inside a character), text is escaped (\\ ; , and line breaks), local times carry
 * TZID=Europe/Zurich with a VTIMEZONE (so every calendar app shifts them correctly).
 */
import { dayMinToQuery, minToHm } from "./trip";

export interface IcsEvent {
  uid: string;
  /** day of the plan, YYYY-MM-DD */
  date: string;
  /** minutes since midnight of `date` (may run past midnight) */
  startMin: number;
  endMin: number;
  summary: string;
  description?: string;
  location?: string;
  /** http(s) link to the route */
  url?: string;
}

export const TZID = "Europe/Zurich";

const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${TZID}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

/** TEXT value: \\ ; , and line breaks escaped, other control characters dropped */
export function escapeText(s: string): string {
  return (
    s
      .replace(/\r\n?/g, "\n")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
      .replace(/\\/g, "\\\\")
      .replaceAll(";", "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n")
  );
}

const enc = new TextEncoder();

/** Fold one content line: at most 75 octets per line, continuation lines start with one space. */
export function foldLine(line: string): string {
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    // continuation lines carry the leading space in their 75 octets
    const limit = out.length ? 74 : 75;
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** "20261214T073400" for a plan minute (rolls over midnight) */
export function localStamp(date: string, min: number): string {
  const q = dayMinToQuery(date, min);
  const [h, m] = minToHm(((min % 1440) + 1440) % 1440).split(":");
  return `${q.date.replaceAll("-", "")}T${h}${m}00`;
}

/** UTC stamp "20261212T103000Z" */
export function utcStamp(d: Date): string {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

export function buildIcs(events: IcsEvent[], now: Date = new Date(), name = "Wanderung"): string {
  const stamp = utcStamp(now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Wanderrouten Schweiz//Tagesplan//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-TIMEZONE:${TZID}`,
    ...VTIMEZONE,
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${TZID}:${localStamp(e.date, e.startMin)}`,
      `DTEND;TZID=${TZID}:${localStamp(e.date, Math.max(e.endMin, e.startMin + 1))}`,
      `SUMMARY:${escapeText(e.summary)}`,
    );
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.url && /^https?:\/\//.test(e.url)) lines.push(`URL:${e.url.replace(/[\r\n]/g, "")}`);
    lines.push("TRANSP:OPAQUE", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
