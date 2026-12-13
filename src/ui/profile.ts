import type { Poi, Profile } from "../types";
import { escapeHtml, fmtInt } from "./format";
import {
  GRADE_COLOR,
  WAYBAND_COLOR,
  WAYBAND_LABEL,
  gradeBand,
  gradeText,
  kmPerValue,
  onRidge,
  runAt,
  type BandRun,
} from "../logic/routeband";
import { GRADE_LABEL } from "../ownroute/ways";
import type { WayBand } from "./routeband";
import { POI_COLOR } from "./pois";
import { POI_LABEL } from "./labels";
import { levelColor, onWxBand, type BandSeg } from "./wxband";

/* ------------------------------------------------------------------ */
/* Pure helpers (unit-tested in tests/profile.test.ts)                 */
/* ------------------------------------------------------------------ */

/** "Nice" step (1, 2, 2.5, 5 × 10^k) for roughly `count` intervals over `span`. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0) || !(count > 0)) return 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * mag;
}

/** Round away float noise (0.30000000000000004 → 0.3) relative to the step. */
const clean = (v: number, step: number): number => {
  const dec = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  return Number(v.toFixed(Math.min(dec, 10)));
};

/** Evenly spaced round tick values within [min, max] (inclusive), about `count` intervals. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(max - min, count);
  const first = Math.ceil(min / step - 1e-9) * step;
  const out: number[] = [];
  for (let v = first; v <= max + step * 1e-9; v += step) out.push(clean(v, step));
  return out;
}

/** Domain expanded outward to round ticks, plus the ticks themselves. */
export function niceDomain(
  min: number,
  max: number,
  count = 4,
): { lo: number; hi: number; ticks: number[] } {
  if (min > max) [min, max] = [max, min];
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(max - min, count);
  const lo = clean(Math.floor(min / step + 1e-9) * step, step);
  const hi = clean(Math.ceil(max / step - 1e-9) * step, step);
  return { lo, hi, ticks: niceTicks(lo, hi, Math.round((hi - lo) / step)) };
}

/** Index of the value in the ascending array `d` closest to `x` (binary search; clamps). */
export function nearestIndex(d: number[], x: number): number {
  const n = d.length;
  if (n === 0) return -1;
  if (x <= d[0]) return 0;
  if (x >= d[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (d[mid] <= x) lo = mid;
    else hi = mid;
  }
  return x - d[lo] <= d[hi] - x ? lo : hi;
}

/** Position on the track at distance `dMeters` (linear between samples; clamped to the ends). */
export function interpolateAt(
  profile: Pick<Profile, "d" | "z" | "lon" | "lat">,
  dMeters: number,
): { lon: number; lat: number; z: number } | null {
  const { d, z, lon, lat } = profile;
  const n = d.length;
  if (n === 0) return null;
  if (n === 1 || dMeters <= d[0]) return { lon: lon[0], lat: lat[0], z: z[0] };
  if (dMeters >= d[n - 1]) return { lon: lon[n - 1], lat: lat[n - 1], z: z[n - 1] };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (d[mid] <= dMeters) lo = mid;
    else hi = mid;
  }
  const span = d[hi] - d[lo];
  const t = span > 0 ? (dMeters - d[lo]) / span : 0;
  const lerp = (a: number[]) => a[lo] + (a[hi] - a[lo]) * t;
  return { lon: lerp(lon), lat: lerp(lat), z: lerp(z) };
}

/** Indices to draw when a series has more points than pixels (keeps first and last). */
export function sampleIndices(n: number, max: number): number[] {
  if (n <= 0) return [];
  if (n <= max || max < 2) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  const step = (n - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(Math.round(i * step));
  return out;
}

/* ------------------------------------------------------------------ */
/* SVG chart                                                            */
/* ------------------------------------------------------------------ */

const nfKm = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nfTick = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });
/** heights in Swiss style ("1'234", DECISIONS Nr. 109) */
const fmtH = (m: number): string => fmtInt(m);

/** POI kinds marked along the x axis (orientation: where can I stop?). */
const TICK_KINDS = new Set<Poi["kind"]>(["hut", "food", "station"]);

const SVG_NS = "http://www.w3.org/2000/svg";
const M = { top: 10, right: 14, bottom: 26, left: 50 };
const HEIGHT = 150;
/** extra height for the two bands under the x axis ("Weg", "Steigung") */
const BANDS_H = 24;
const BAND_ROW = 6;
/** gradient band: class of each ≈ 100-m window (50 m flickers on a small chart) */
export const GRADE_WIN_M = 100;

export interface ProfileChart {
  el: HTMLElement;
  /** "Weg" band (kind of way / ground): runs, `null` = not available, "loading" = on its way */
  setWayBand(b: WayBand | null | "loading"): void;
  destroy(): void;
}

export interface ProfileOptions {
  /** ridge stretches [from, to] km of this profile (pipeline/ridge.py, DECISIONS Nr. 99) */
  ridge?: [number, number][] | null;
  /** bands "Weg" and "Steigung" under the chart (DECISIONS Nr. 111) */
  bands?: boolean;
}

/**
 * Whole walk of a there-and-back route whose profile covers only the way there (the pipeline stores
 * one direction): the way back is the same samples in reverse – real data, no estimate. Other
 * routes are returned unchanged.
 */
export function walkedProfile<T extends Pick<Profile, "d" | "z" | "lon" | "lat">>(
  p: T,
  route: { type?: string | null; distance_km?: number | null },
): T {
  const n = p.d.length;
  const L = p.d[n - 1] ?? 0;
  const oneWayOnly =
    route.type === "out-and-back" &&
    n > 1 &&
    route.distance_km != null &&
    L / 1000 < route.distance_km * 0.7;
  if (!oneWayOnly) return p;
  const d = [...p.d];
  const z = [...p.z];
  const lon = [...(p.lon ?? [])];
  const lat = [...(p.lat ?? [])];
  for (let i = n - 2; i >= 0; i--) {
    d.push(2 * L - p.d[i]);
    z.push(p.z[i]);
    if (p.lon) lon.push(p.lon[i]);
    if (p.lat) lat.push(p.lat[i]);
  }
  return { ...p, d, z, lon, lat };
}

/** Where the way there ends: turnaround (B) of a there-and-back route, else the highest point. */
export interface ProfileSplit {
  km: number;
  z: number;
  kind: "turnaround" | "summit" | "via";
}

/**
 * Split point of a profile. With a turnaround coordinate: the nearest profile sample (searched away
 * from start and end, so start = end routes do not match their own start); else the highest sample.
 * Null for flat or too short profiles (no meaningful "after the top").
 */
export function profileSplit(
  p: Pick<Profile, "d" | "z" | "lon" | "lat">,
  turnaround: [number, number] | null | undefined,
): ProfileSplit | null {
  const n = p.d.length;
  if (n < 3) return null;
  let best = -1;
  if (turnaround && p.lon?.length === n && p.lat?.length === n) {
    const [tx, ty] = turnaround;
    const k = Math.cos((ty * Math.PI) / 180);
    let bd = Infinity;
    for (let i = Math.floor(n * 0.15); i < Math.ceil(n * 0.85); i++) {
      const dd = ((p.lon[i] - tx) * k) ** 2 + (p.lat[i] - ty) ** 2;
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    if (best >= 0) return { km: p.d[best] / 1000, z: p.z[best], kind: "turnaround" };
  }
  let zMax = -Infinity;
  let zMin = Infinity;
  for (let i = 0; i < n; i++) {
    if (p.z[i] > zMax) {
      zMax = p.z[i];
      best = i;
    }
    if (p.z[i] < zMin) zMin = p.z[i];
  }
  // summit at the very start or end, or hardly any climb: nothing to split
  if (best <= 0 || best >= n - 1 || zMax - zMin < 30) return null;
  return { km: p.d[best] / 1000, z: zMax, kind: "summit" };
}

/**
 * Elevation profile as responsive SVG. Pointer/touch scrubbing and keyboard (role="slider")
 * report the hovered position in km via `onHover` (null when leaving).
 */
export function createProfileChart(
  profile: Profile,
  pois: Poi[],
  onHover: (km: number | null) => void,
  split: ProfileSplit | null = null,
  /** route id: draw the weather band of the day planner for this route (ui/wxband.ts) */
  bandKey: string | null = null,
  opts: ProfileOptions = {},
): ProfileChart {
  const { d, z } = profile;
  const ridge = (opts.ridge ?? []).filter(([a, b]) => b > a);
  const bands = !!opts.bands;
  const H = HEIGHT + (bands ? BANDS_H : 0);
  const MB = M.bottom + (bands ? BANDS_H : 0);
  const gradeRuns: BandRun[] = bands ? gradeBand(d, z, GRADE_WIN_M) : [];
  let wayBand: WayBand | null | "loading" = bands ? "loading" : null;
  const totalM = d[d.length - 1] ?? 0;
  const totalKm = totalM / 1000;
  let zMin = Infinity;
  let zMax = -Infinity;
  for (const v of z) {
    if (v < zMin) zMin = v;
    if (v > zMax) zMax = v;
  }
  const pad = Math.max(20, (zMax - zMin) * 0.12);
  const yDom = niceDomain(zMin - pad, zMax + pad, 4);
  const tickPois = pois.filter((p) => TICK_KINDS.has(p.kind) && p.km <= totalKm + 0.05);

  const el = document.createElement("div");
  el.className = "profile-chart";
  el.tabIndex = 0;
  el.setAttribute("role", "slider");
  el.setAttribute("aria-label", "Höhenprofil – Position entlang der Route");
  el.setAttribute("aria-valuemin", "0");
  el.setAttribute("aria-valuemax", totalKm.toFixed(2));
  el.setAttribute("aria-valuenow", "0");
  el.setAttribute(
    "aria-valuetext",
    `Start, ${fmtH(z[0] ?? 0)} m ü. M. Pfeiltasten bewegen die Position.`,
  );

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "profile-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("height", String(H));
  const plot = document.createElementNS(SVG_NS, "g");
  const cursor = document.createElementNS(SVG_NS, "g");
  cursor.setAttribute("class", "profile-cursor");
  cursor.setAttribute("visibility", "hidden");
  cursor.innerHTML =
    '<line class="profile-cursor-line" y1="0" y2="0"></line><circle class="profile-cursor-dot" r="5"></circle>';
  svg.append(plot, cursor);

  const tip = document.createElement("div");
  tip.className = "profile-tip";
  tip.hidden = true;
  tip.setAttribute("aria-hidden", "true");
  const legend = document.createElement("div");
  legend.className = "profile-legend";
  el.append(svg, tip, legend);

  let width = 0;
  let curKm: number | null = null;
  let wxSegs: BandSeg[] = [];
  const xOf = (km: number) =>
    M.left + (totalKm > 0 ? (km / totalKm) * (width - M.left - M.right) : 0);
  const yOf = (m: number) => M.top + (1 - (m - yDom.lo) / (yDom.hi - yDom.lo)) * (H - M.top - MB);

  /** coloured rectangles of runs in one band row */
  const bandRow = (
    runs: BandRun[],
    y: number,
    color: (v: number) => string,
    title: (r: BandRun) => string,
  ): string =>
    runs
      .map((r) => {
        const x0 = xOf(Math.max(0, r.from));
        const x1 = xOf(Math.min(totalKm, r.to));
        return `<rect x="${x0.toFixed(1)}" y="${y}" width="${Math.max(0.6, x1 - x0).toFixed(1)}" height="${BAND_ROW}" fill="${color(r.v)}"><title>${escapeHtml(title(r))}</title></rect>`;
      })
      .join("");

  function render(): void {
    if (width < M.left + M.right + 20) return;
    svg.setAttribute("width", String(width));
    svg.setAttribute("viewBox", `0 0 ${width} ${H}`);
    const plotW = width - M.left - M.right;
    const base = H - MB;
    const idx = sampleIndices(d.length, Math.max(2, Math.round(plotW * 1.5)));
    // way there (accent) and, after the split point, the way on/back (second colour)
    const cut = split ? split.km * 1000 : Infinity;
    let line = "";
    let back = "";
    let prev = "";
    for (const [j, i] of idx.entries()) {
      const pt = `${xOf(d[i] / 1000).toFixed(1)},${yOf(z[i]).toFixed(1)}`;
      if (d[i] <= cut) line += `${j ? "L" : "M"}${pt}`;
      else back += `${back ? "L" : `M${prev || pt}L`}${pt}`;
      prev = pt;
    }
    const xCut = split ? xOf(split.km).toFixed(1) : xOf(totalKm).toFixed(1);
    const area = `${line}L${xCut},${base}L${M.left},${base}Z`;
    const areaBack = back ? `${back}L${xOf(totalKm).toFixed(1)},${base}L${xCut},${base}Z` : "";
    let splitMark = "";
    if (split) {
      const what =
        split.kind === "turnaround" ? "Umkehrpunkt" : split.kind === "via" ? "B" : "Höchster Punkt";
      const label = `${what} · ${fmtH(split.z)} m`;
      const right = xOf(split.km) > width - M.right - 120;
      splitMark =
        `<line class="profile-split" x1="${xCut}" x2="${xCut}" y1="${M.top}" y2="${base}"/>` +
        `<circle class="profile-split-dot" cx="${xCut}" cy="${yOf(split.z).toFixed(1)}" r="4"/>` +
        `<text class="profile-split-label" x="${xCut}" y="${M.top + 10}" dx="${right ? -6 : 6}" text-anchor="${right ? "end" : "start"}">${label}</text>`;
    }

    const xTicks = niceTicks(0, totalKm, Math.max(2, Math.min(8, Math.floor(plotW / 70))));
    let grid = "";
    for (const [k, t] of yDom.ticks.entries()) {
      const y = yOf(t).toFixed(1);
      const unit = k === yDom.ticks.length - 1 ? " m" : "";
      if (k > 0)
        grid += `<line class="profile-grid" x1="${M.left}" x2="${width - M.right}" y1="${y}" y2="${y}"/>`;
      // lowest tick sits on the x axis: lift its label so it does not collide with the km labels
      grid += `<text class="profile-label" x="${M.left - 6}" y="${y}" dy="${k === 0 ? "-0.2em" : "0.32em"}" text-anchor="end">${fmtH(t)}${unit}</text>`;
    }
    for (const [k, t] of xTicks.entries()) {
      const x = xOf(t).toFixed(1);
      const last = k === xTicks.length - 1;
      grid += `<line class="profile-xtick" x1="${x}" x2="${x}" y1="${base}" y2="${base + 4}"/>`;
      grid += `<text class="profile-label" x="${x}" y="${base + 16}" text-anchor="${last && xOf(t) > width - M.right - 20 ? "end" : "middle"}">${nfTick.format(t)}${last ? " km" : ""}</text>`;
    }
    let marks = "";
    for (const p of tickPois) {
      const x = xOf(Math.min(p.km, totalKm)).toFixed(1);
      const name = escapeHtml(p.name ?? POI_LABEL[p.kind]);
      marks += `<path class="profile-poi" d="M${x},${base - 1}l-4,-7h8z" fill="${POI_COLOR[p.kind]}"><title>${name}</title></path>`;
    }
    // weather per section along the top edge (coloured band, tooltip per section)
    let wx = "";
    if (wxSegs.length) {
      wx = `<g class="profile-wx"><text class="profile-wx-label" x="${M.left - 6}" y="8" text-anchor="end">Wetter</text>`;
      for (const sg of wxSegs) {
        const x0 = xOf(Math.max(0, sg.fromKm));
        const x1 = xOf(Math.min(totalKm, sg.toKm));
        wx += `<rect x="${x0.toFixed(1)}" y="1" width="${Math.max(1, x1 - x0).toFixed(1)}" height="7" rx="1" fill="${levelColor(sg.level)}"><title>${escapeHtml(sg.label)}</title></rect>`;
      }
      wx += `</g>`;
    }
    // ridge stretches: a faint tint behind the profile, "Grat" over the longest one
    let ridgeSvg = "";
    if (ridge.length) {
      let longest = ridge[0];
      for (const r of ridge) {
        const x0 = xOf(Math.max(0, r[0]));
        const x1 = xOf(Math.min(totalKm, r[1]));
        if (r[1] - r[0] > longest[1] - longest[0]) longest = r;
        ridgeSvg += `<rect class="profile-ridge" x="${x0.toFixed(1)}" y="${M.top}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${(base - M.top).toFixed(1)}"><title>Grat km ${nfKm.format(r[0])}–${nfKm.format(r[1])}</title></rect>`;
      }
      const lx0 = xOf(longest[0]);
      if (xOf(longest[1]) - lx0 >= 26)
        ridgeSvg += `<text class="profile-ridge-label" x="${(lx0 + 3).toFixed(1)}" y="${M.top + 9}">Grat</text>`;
    }
    // bands under the x axis: kind of way / ground, gradient class
    let bandSvg = "";
    if (bands) {
      const yW = base + 22;
      const yG = yW + BAND_ROW + 4;
      bandSvg += `<text class="profile-band-label" x="${M.left - 6}" y="${yW + BAND_ROW - 0.5}" text-anchor="end">Weg</text>`;
      bandSvg += `<text class="profile-band-label" x="${M.left - 6}" y="${yG + BAND_ROW - 0.5}" text-anchor="end">Steigung</text>`;
      if (wayBand && wayBand !== "loading")
        bandSvg += bandRow(wayBand.runs, yW, (v) => WAYBAND_COLOR[v], wayTitle);
      else
        bandSvg += `<rect class="profile-band-${wayBand ? "loading" : "none"}" x="${M.left}" y="${yW}" width="${plotW.toFixed(1)}" height="${BAND_ROW}"><title>${wayBand ? "Wegart wird geladen …" : "Wegart: ungeprüft (Wegnetz nicht erreichbar)"}</title></rect>`;
      bandSvg += bandRow(
        gradeRuns,
        yG,
        (v) => GRADE_COLOR[v],
        (r) => `Steigung ${gradeText(r.v)}, km ${nfKm.format(r.from)}–${nfKm.format(r.to)}`,
      );
    }
    plot.innerHTML =
      wx +
      ridgeSvg +
      grid +
      `<path class="profile-area" d="${area}"/><path class="profile-line" d="${line}"/>` +
      (back
        ? `<path class="profile-area profile-area-back" d="${areaBack}"/><path class="profile-line profile-line-back" d="${back}"/>`
        : "") +
      splitMark +
      `<line class="profile-axis" x1="${M.left}" x2="${width - M.right}" y1="${base}" y2="${base}"/>` +
      marks +
      bandSvg;
    renderLegend();
    const cl = cursor.firstElementChild as SVGLineElement;
    cl.setAttribute("y1", String(M.top));
    cl.setAttribute("y2", String(base));
    if (curKm != null) place(curKm);
  }

  function wayTitle(r: BandRun): string {
    return `${r.v ? WAYBAND_LABEL[r.v] : "Wegart ungeprüft (kein Wegnetz-Abschnitt erkannt)"}, km ${nfKm.format(r.from)}–${nfKm.format(r.to)}`;
  }

  /** ridge, kind of way and gradient at `km` – lines for the tip and the screen reader */
  function infoAt(km: number): string[] {
    const out: string[] = [];
    if (onRidge(ridge, km)) out.push("auf dem Grat");
    if (wayBand && wayBand !== "loading") {
      const w = runAt(wayBand.runs, km);
      if (w && w.v) out.push(WAYBAND_LABEL[w.v]);
    }
    const g = runAt(gradeRuns, km);
    if (g && g.v) out.push(`Steigung ${gradeText(g.v)}`);
    return out;
  }

  /** small legend under the chart: only what is drawn */
  function renderLegend(): void {
    const items: string[] = [];
    const sw = (color: string, label: string, cls = "") =>
      `<span class="pl-item${cls}"><i style="background:${color}" aria-hidden="true"></i>${escapeHtml(label)}</span>`;
    if (ridge.length) items.push(sw("var(--profile-ridge)", "Grat", " pl-ridge"));
    const rows: string[] = [];
    if (bands && wayBand && wayBand !== "loading") {
      const km = kmPerValue(wayBand.runs, WAYBAND_LABEL.length);
      const order = [1, 2, 3, 5, 4, 6, 7, 8, 0];
      const ways = order
        .filter((v) => km[v] >= 0.05 || (v && km[v] > 0 && km[v] / Math.max(totalKm, 0.001) > 0.02))
        .map((v) => sw(WAYBAND_COLOR[v], v ? WAYBAND_LABEL[v] : "ungeprüft"));
      if (ways.length) rows.push(`<span class="pl-h">Weg</span>${ways.join("")}`);
    }
    if (bands && gradeRuns.length) {
      const km = kmPerValue(gradeRuns, GRADE_LABEL.length);
      const gs = [1, 2, 3, 4, 5]
        .filter((v) => km[v] >= 0.05)
        .map((v) => sw(GRADE_COLOR[v], GRADE_LABEL[v]));
      if (gs.length) rows.push(`<span class="pl-h">Steigung</span>${gs.join("")}`);
    }
    if (!items.length && !rows.length) {
      legend.replaceChildren();
      return;
    }
    const src = [
      ridge.length ? "Grat: swisstopo-Höhenmodell" : "",
      bands
        ? `Weg: swissTLM3D (© swisstopo) und OpenStreetMap${wayBand && wayBand !== "loading" && wayBand.ground ? ", Fels/Geröll/Gletscher: Schätzung aus der Bodenbedeckung" : ""}`
        : "",
      bands ? "Steigung je ≈ 100 m aus dem Höhenprofil" : "",
    ].filter(Boolean);
    legend.innerHTML =
      (items.length || rows.length
        ? `<p class="pl-row">${items.join("")}${rows.join('<span class="pl-sep" aria-hidden="true"></span>')}</p>`
        : "") + `<p class="pl-src">${escapeHtml(src.join(" · "))}</p>`;
  }

  function place(km: number): void {
    const dm = Math.max(0, Math.min(totalM, km * 1000));
    const i = nearestIndex(d, dm);
    const zz = z[i] ?? 0;
    const x = xOf(dm / 1000);
    const y = yOf(zz);
    const [ln, dot] = cursor.children as unknown as [SVGLineElement, SVGCircleElement];
    ln.setAttribute("x1", x.toFixed(1));
    ln.setAttribute("x2", x.toFixed(1));
    dot.setAttribute("cx", x.toFixed(1));
    dot.setAttribute("cy", y.toFixed(1));
    cursor.setAttribute("visibility", "visible");
    tip.hidden = false;
    const extra = infoAt(dm / 1000);
    tip.innerHTML = `<strong>${fmtH(zz)} m</strong><span>${nfKm.format(dm / 1000)} km</span>${extra.map((t) => `<span class="profile-tip-sub">${escapeHtml(t)}</span>`).join("")}`;
    const tw = tip.offsetWidth || 90;
    const left = Math.max(
      M.left,
      Math.min(width - tw - 4, x + 10 > width - tw - 4 ? x - tw - 10 : x + 10),
    );
    tip.style.transform = `translate(${left.toFixed(0)}px, ${M.top}px)`;
    el.setAttribute("aria-valuenow", (dm / 1000).toFixed(2));
    el.setAttribute(
      "aria-valuetext",
      [`${nfKm.format(dm / 1000)} km, ${fmtH(zz)} m ü. M.`, ...extra].join(", "),
    );
  }

  // rAF-throttled hover reporting (map marker sync)
  let raf = 0;
  let pending: number | null = null;
  const report = (km: number | null) => {
    pending = km;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      onHover(pending);
    });
  };

  function setKm(km: number | null): void {
    curKm = km == null ? null : Math.max(0, Math.min(totalKm, km));
    if (curKm == null) {
      cursor.setAttribute("visibility", "hidden");
      tip.hidden = true;
    } else place(curKm);
    report(curKm);
  }

  const kmFromEvent = (e: PointerEvent): number => {
    const r = svg.getBoundingClientRect();
    const plotW = r.width - M.left - M.right;
    return ((e.clientX - r.left - M.left) / plotW) * totalKm;
  };
  const onMove = (e: PointerEvent) => setKm(kmFromEvent(e));
  const onLeave = () => {
    if (document.activeElement !== el) setKm(null);
  };
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerdown", onMove);
  svg.addEventListener("pointerleave", onLeave);
  svg.addEventListener("pointercancel", onLeave);

  el.addEventListener("keydown", (e) => {
    const step = Math.max(0.05, totalKm / 100);
    const cur = curKm ?? 0;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + (e.shiftKey ? step * 10 : step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown")
      next = cur - (e.shiftKey ? step * 10 : step);
    else if (e.key === "PageUp") next = cur + step * 10;
    else if (e.key === "PageDown") next = cur - step * 10;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = totalKm;
    if (next == null) return;
    e.preventDefault();
    setKm(next);
  });
  el.addEventListener("focus", () => {
    if (curKm == null) setKm(0);
  });
  el.addEventListener("blur", () => setKm(null));

  const ro = new ResizeObserver((entries) => {
    const w = Math.floor(entries[0]?.contentRect.width ?? 0);
    if (w && w !== width) {
      width = w;
      render();
    }
  });
  ro.observe(el);
  const offBand = bandKey
    ? onWxBand((b) => {
        const next = b && b.routeId === bandKey ? b.segs : [];
        if (!next.length && !wxSegs.length) return;
        wxSegs = next;
        render();
      })
    : () => undefined;

  return {
    el,
    setWayBand(b) {
      if (!bands) return;
      wayBand = b;
      render();
    },
    destroy() {
      offBand();
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      onHover(null);
      el.remove();
    },
  };
}
