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

/**
 * Pieces of the profile's line for the ridge stretches `segs` (km), as [lon, lat] lists; the ends are
 * interpolated between profile points. For the map line over the selected route (DECISIONS Nr. 111).
 */
export function ridgeLines(
  p: { d: number[]; lon: number[]; lat: number[] },
  segs: readonly (readonly [number, number])[],
): [number, number][][] {
  const n = p.d.length;
  const at = (m: number, i: number): [number, number] => {
    const t = p.d[i + 1] > p.d[i] ? (m - p.d[i]) / (p.d[i + 1] - p.d[i]) : 0;
    return [p.lon[i] + (p.lon[i + 1] - p.lon[i]) * t, p.lat[i] + (p.lat[i + 1] - p.lat[i]) * t];
  };
  const out: [number, number][][] = [];
  for (const [a, b] of segs) {
    const m0 = Math.max(a * 1000, p.d[0] ?? 0);
    const m1 = Math.min(b * 1000, p.d[n - 1] ?? 0);
    if (n < 2 || m1 <= m0) continue;
    let i = 0;
    while (i < n - 2 && p.d[i + 1] <= m0) i++;
    const line: [number, number][] = [at(m0, i)];
    let k = i;
    while (k < n - 2 && p.d[k + 1] < m1) {
      k++;
      line.push([p.lon[k], p.lat[k]]);
    }
    line.push(at(m1, k));
    out.push(line);
  }
  return out;
}
