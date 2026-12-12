/**
 * The computed day plan as data (for "Aufs Handy" → calendar entry). Built by the planner (ui/trip.ts)
 * from its timeline; here it becomes up to three calendar events: way there, hike, way back. Only
 * what the plan knows goes in – a missing platform is left out, nothing is made up.
 */
import type { IcsEvent } from "./ics";
import { minToHm } from "./trip";

export interface PlanStep {
  /** clock minutes (since midnight of the plan's day) */
  at: number;
  /** end of this step, where it has one (ride arrival, end of a walk) */
  until?: number;
  leg: "out" | "hike" | "back";
  /** plain text lines (title first) */
  lines: string[];
}

export interface DayPlan {
  routeId: string;
  routeName: string;
  /** YYYY-MM-DD */
  date: string;
  /** http(s) link to the route, null in the desktop app */
  link: string | null;
  startName: string;
  hikeStart: number;
  hikeEnd: number;
  /** arrival at home when the way back is known */
  home: number | null;
  steps: PlanStep[];
}

/** HTML snippet of the timeline → plain text lines (tags dropped, entities resolved) */
export function plainLines(html: string): string[] {
  return html
    .replace(/<\/(span|div|li|p)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function describe(steps: PlanStep[]): string {
  return steps
    .map((s) => [`${minToHm(s.at)} ${s.lines[0]}`, ...s.lines.slice(1)].join("\n"))
    .join("\n");
}

export function planEvents(p: DayPlan): IcsEvent[] {
  const base = (key: string, startMin: number, endMin: number, summary: string): IcsEvent => ({
    uid: `${p.routeId}-${p.date}-${key}@wanderrouten-schweiz`,
    date: p.date,
    startMin,
    endMin,
    summary,
    url: p.link ?? undefined,
  });
  const foot = p.link ? `\nRoute: ${p.link}` : "";
  const out = p.steps.filter((s) => s.leg === "out");
  const hike = p.steps.filter((s) => s.leg === "hike");
  const back = p.steps.filter((s) => s.leg === "back");
  const events: IcsEvent[] = [];
  if (out.length) {
    const e = base(
      "out",
      Math.min(...out.map((s) => s.at)),
      p.hikeStart,
      `Anreise: ${p.routeName}`,
    );
    e.description =
      describe(out) + `\nBeginn der Wanderung ${minToHm(p.hikeStart)}: ${p.startName}${foot}`;
    events.push(e);
  }
  const h = base("hike", p.hikeStart, p.hikeEnd, `Wanderung: ${p.routeName}`);
  h.description = describe(hike) + foot;
  h.location = p.startName;
  events.push(h);
  if (back.length) {
    const end = Math.max(p.hikeEnd, p.home ?? 0, ...back.map((s) => s.until ?? s.at));
    const e = base("back", p.hikeEnd, end, `Rückfahrt: ${p.routeName}`);
    e.description = describe(back) + foot;
    events.push(e);
  }
  return events;
}

/** plan of the route currently shown in "Tag planen" (read by "Aufs Handy") */
let current: DayPlan | null = null;
export const setCurrentPlan = (p: DayPlan | null): void => {
  current = p;
};
export const currentPlanFor = (routeId: string): DayPlan | null =>
  current && current.routeId === routeId ? current : null;
