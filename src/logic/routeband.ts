/**
 * Bands under the elevation profile (DECISIONS Nr. 111): kind of way / ground and gradient class
 * along a route, as runs in km. Pure logic, no DOM.
 *
 * - **Weg:** kind of way and surface of the routable network (swissTLM3D `objektart`/`belagsart`,
 *   OpenStreetMap for unsigned ways – graph format 2, ways.ts) at points of the route matched to
 *   the network; for unsigned ways above 900 m the dominant ground from the way engine
 *   (DECISIONS Nr. 108, swissTLM3D land cover, an estimate). No own difficulty estimate.
 * - **Steigung:** class of each ≈ 100-m window of the route's own profile (the same heights as the
 *   figures), the classes of the planner (ways.ts `GRADE_RANGE`).
 */
import { GRADE_COLOR, GRADE_LABEL, GRADE_RANGE, SURF_HART, SURF_NATUR } from "../ownroute/ways";

/** one stretch with the same value; km from the start of the profile */
export interface BandRun {
  from: number;
  to: number;
  v: number;
}

/* ---------------------------------------------------------------- gradient */

/** gradient class 1–5 of an absolute gradient in % (ways.ts GRADE_RANGE), 0 = not a number */
export function gradeClass(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  const a = Math.abs(pct);
  return a < 5 ? 1 : a < 15 ? 2 : a < 25 ? 3 : a < 40 ? 4 : 5;
}

/**
 * Gradient runs of a profile: windows of about `win` metres (whole sample steps, at least one),
 * each with the class of its mean gradient; equal neighbours merged.
 */
export function gradeBand(d: number[], z: number[], win = 100): BandRun[] {
  const n = Math.min(d.length, z.length);
  if (n < 2) return [];
  const out: BandRun[] = [];
  let i = 0;
  while (i < n - 1) {
    let j = i + 1;
    while (j < n - 1 && d[j] - d[i] < win) j++;
    const dist = d[j] - d[i];
    const v = dist > 0 ? gradeClass(((z[j] - z[i]) / dist) * 100) : 0;
    push(out, d[i] / 1000, d[j] / 1000, v);
    i = j;
  }
  return out;
}

function push(out: BandRun[], from: number, to: number, v: number): void {
  const last = out[out.length - 1];
  if (last && last.v === v && Math.abs(last.to - from) < 1e-9) last.to = to;
  else out.push({ from, to, v });
}

/* ---------------------------------------------------------------- kind of way / ground */

/** classes of the "Weg" band (index = value) */
export const WAYBAND_LABEL = [
  "ungeprüft",
  "Pfad",
  "Wegspur",
  "Fahrweg, Naturstrasse",
  "Hartbelag",
  "Strasse (Belag ungeprüft)",
  "Platz, Verbindung",
  "Fels, Geröll (Schätzung)",
  "Gletscher, Firn (Schätzung)",
];
/** earth tones, apart from the purple gradient ramp; asphalt grey; ice blue; [0] pale */
export const WAYBAND_COLOR = [
  "#e2e1dc",
  "#8a6a45",
  "#bf9f74",
  "#d8c9a3",
  "#6e7378",
  "#9a9ea2",
  "#c4c4be",
  "#4f5561",
  "#9cc3dc",
];
export const WB_NONE = 0;
export const WB_PFAD = 1;
export const WB_SPUR = 2;
export const WB_FAHRWEG = 3;
export const WB_HART = 4;
export const WB_STRASSE = 5;
export const WB_PLATZ = 6;
export const WB_FELS = 7;
export const WB_EIS = 8;

/** dominant ground of a way-engine section: 0 none, 1 rock/scree, 2 glacier/firn (≥ 50 %) */
export function groundOf(sec: ArrayLike<number> | null | undefined): 0 | 1 | 2 {
  if (!sec || sec.length < 8) return 0;
  if (sec[6] >= 50) return 2;
  return sec[2] + sec[3] >= 50 ? 1 : 0;
}

/**
 * Band class of a point: `kind` = kind byte of the graph run (bits 0–2 way, 3–4 surface; < 0 = not
 * on the network), `ground` from {@link groundOf}. Rock and ice of the way engine win over the
 * kind of way (they matter more on foot); a hard surface wins over the kind of way; a road
 * without a known surface stays "Belag ungeprüft".
 */
export function wayBandClass(kind: number, ground: 0 | 1 | 2 = 0): number {
  if (kind < 0) return WB_NONE;
  if (ground === 2) return WB_EIS;
  if (ground === 1) return WB_FELS;
  const way = kind & 7;
  const surf = (kind >> 3) & 3;
  if (surf === SURF_HART) return WB_HART;
  if (way === 1) return WB_PFAD;
  if (way === 4) return WB_SPUR;
  if (way === 2) return WB_FAHRWEG;
  if (way === 3) return surf === SURF_NATUR ? WB_FAHRWEG : WB_STRASSE;
  if (way === 5 || way === 6) return WB_PLATZ;
  return WB_NONE;
}

/**
 * Runs from values at sample positions (km, ascending): each sample covers half the way to its
 * neighbours. Runs shorter than `minKm` (a junction, a bridge) take the value of the longer
 * neighbour.
 */
export function runsOf(km: number[], v: number[], minKm = 0.04): BandRun[] {
  const n = Math.min(km.length, v.length);
  if (!n) return [];
  let out: BandRun[] = [];
  for (let i = 0; i < n; i++) {
    const from = i === 0 ? km[0] : (km[i - 1] + km[i]) / 2;
    const to = i === n - 1 ? km[n - 1] : (km[i] + km[i + 1]) / 2;
    push(out, from, to, v[i]);
  }
  // absorb short runs, shortest first, until none is left (or only one run)
  for (let guard = 0; guard < 10_000 && out.length > 1; guard++) {
    let k = -1;
    let best = minKm;
    out.forEach((r, i) => {
      const len = r.to - r.from;
      if (len < best) {
        best = len;
        k = i;
      }
    });
    if (k < 0) break;
    const prev = out[k - 1];
    const next = out[k + 1];
    const into =
      prev && next ? (prev.to - prev.from >= next.to - next.from ? prev : next) : (prev ?? next)!;
    if (into === prev) prev.to = out[k].to;
    else next.from = out[k].from;
    out.splice(k, 1);
    // neighbours may now have the same value
    const merged: BandRun[] = [];
    for (const r of out) push(merged, r.from, r.to, r.v);
    out = merged;
  }
  return out;
}

/** the run at `km` (null outside) */
export function runAt(runs: BandRun[], km: number): BandRun | null {
  for (const r of runs) if (km >= r.from - 1e-9 && km <= r.to + 1e-9) return r;
  return null;
}

/** km per value (index = value) */
export function kmPerValue(runs: BandRun[], size: number): number[] {
  const out = new Array<number>(size).fill(0);
  for (const r of runs) if (r.v >= 0 && r.v < size) out[r.v] += r.to - r.from;
  return out;
}

/** "steil (15–25 %)" */
export const gradeText = (v: number): string =>
  v > 0 ? `${GRADE_LABEL[v]} (${GRADE_RANGE[v]})` : "ungeprüft";
export { GRADE_COLOR, GRADE_LABEL };

/** is `km` on one of the ridge stretches ([from, to] km, pipeline/ridge.py)? */
export function onRidge(segments: [number, number][] | null | undefined, km: number): boolean {
  return !!segments?.some(([a, b]) => km >= a && km <= b);
}

/**
 * Evenly spaced sample indices of a profile, about every `stepM` metres and at most `max` of them
 * (first and last included) – the points matched to the network.
 */
export function sampleEvery(d: number[], stepM: number, max = 2500): number[] {
  const n = d.length;
  if (!n) return [];
  const L = d[n - 1] - d[0];
  const step = Math.max(stepM, L / Math.max(1, max - 1));
  const out = [0];
  let next = d[0] + step;
  for (let i = 1; i < n - 1; i++)
    if (d[i] >= next - 1e-6) {
      out.push(i);
      next = d[i] + step;
    }
  if (n > 1) out.push(n - 1);
  return out;
}
