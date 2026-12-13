import type { Route } from "../types";

const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export interface RidgeText {
  /** e.g. "2.3 km (18 %)" or "kein Grat" */
  value: string;
  /** e.g. "Gratwanderung · km 3.1–5.4, km 8.0–9.2" */
  note: string;
}

/**
 * "Gratanteil" for the detail view (DECISIONS Nr. 99). null without data (no profile). Short
 * stretches below 0.05 km read as "kein Grat"; at most `maxSegs` stretches are listed.
 */
export function ridgeText(r: Pick<Route, "ridge">, maxSegs = 4): RidgeText | null {
  const g = r.ridge;
  if (!g) return null;
  if (g.km < 0.05) return { value: "kein Grat", note: "" };
  const pct = Math.round(g.share * 100);
  const segs = g.segments_km
    .slice(0, maxSegs)
    .map(([a, b]) => `km ${nf1.format(a)}–${nf1.format(b)}`)
    .join(", ");
  const more = g.segments_km.length > maxSegs ? " …" : "";
  return {
    value: `${nf1.format(g.km)} km (${pct < 1 ? "< 1" : pct} %)`,
    note: [g.walk ? "Gratwanderung" : "", segs ? segs + more : ""].filter(Boolean).join(" · "),
  };
}
