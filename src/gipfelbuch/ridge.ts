/**
 * The Berglinie of the Gipfelbuch (DECISIONS Nr. 104), pure geometry: each climbed summit is a peak
 * of a mountain silhouette, x = date, y = height. Labels stand above the range like on a panorama
 * board, in up to {@link MAX_ROWS} rows with thin lines down to their peak.
 *
 * - The time axis stays true where there is room; summits closer than {@link MIN_GAP} px are pushed
 *   apart, and the date ticks follow the same (monotone, piecewise linear) mapping.
 * - Saddles between summits are shaped from the two heights and their distance only; the two
 *   ranges behind are drawn from the same numbers (decoration, no data). Heights of the peaks
 *   are the recorded ones, nothing is estimated.
 */
import type { SummitEntry } from "./book";
import { fmtDateShort } from "./book";

export const MIN_GAP = 46;
export const MAX_ROWS = 3;
export const ROW_H = 40;
export const AXIS_H = 34;
export const PAD_X = 28;
/** peaks from this height get a snow cap (drawing only) */
export const SNOW_FROM = 3000;

export interface RidgePeak {
  id: string;
  name: string;
  ele: number;
  date: string;
  x: number;
  y: number;
  /** label row from the top, -1 = no room (label only on focus/hover) */
  row: number;
  labelX: number;
  anchor: "start" | "middle" | "end";
  /** label box (x range), null when the label has no row */
  box: { l: number; r: number } | null;
  sub: string;
}

export interface RidgeTick {
  x: number;
  label: string;
  major: boolean;
}

export interface RidgeGrid {
  y: number;
  ele: number;
}

export interface RidgeLayout {
  width: number;
  height: number;
  /** y of the time axis (bottom of the silhouette) */
  baseY: number;
  /** y of the highest peak */
  topY: number;
  floor: number;
  peaks: RidgePeak[];
  /** entries without checked height: a mark on the time axis */
  flats: { id: string; name: string; date: string; x: number }[];
  front: string;
  mid: string;
  far: string;
  snow: string[];
  ticks: RidgeTick[];
  grid: RidgeGrid[];
  rows: number;
}

export interface RidgeOpts {
  width: number;
  height: number;
  /** show this date range (e.g. a whole year), else the span of the entries plus a margin */
  range?: [string, string];
}

const DAY = 86_400_000;
const dayNo = (d: string): number => {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, day) / DAY;
};
const dateOf = (n: number): Date => new Date(n * DAY);

/** Width the chart needs for `n` summits (scrolls sideways on small screens). */
export function ridgeWidth(n: number, available: number): number {
  return Math.max(Math.round(available), Math.round(2 * PAD_X + Math.max(0, n - 1) * MIN_GAP + 40));
}

/** deterministic −1…1 from a string (shape of shoulders; same book → same drawing) */
export function jitter(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/**
 * Positions along the axis: true to the date, at least `gap` apart, inside [left, right].
 * `raw` must be sorted ascending.
 */
export function relax(raw: number[], gap: number, left: number, right: number): number[] {
  const x = raw.map((v) => Math.min(right, Math.max(left, v)));
  for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + gap);
  for (let i = x.length - 1; i >= 0; i--) {
    const lim = i === x.length - 1 ? right : x[i + 1] - gap;
    x[i] = Math.min(x[i], lim);
  }
  for (let i = 0; i < x.length; i++) x[i] = Math.max(x[i], left, i ? x[i - 1] + gap : left);
  return x;
}

/** Piecewise linear, monotone mapping day → x through the anchors (sorted by day). */
export function makeScale(anchors: [number, number][]): (t: number) => number {
  const a = anchors.filter((p, i) => i === 0 || p[0] > anchors[i - 1][0]);
  return (t: number) => {
    if (t <= a[0][0]) return a[0][1];
    for (let i = 1; i < a.length; i++) {
      if (t <= a[i][0]) {
        const [t0, x0] = a[i - 1];
        const [t1, x1] = a[i];
        return x0 + ((t - t0) / (t1 - t0)) * (x1 - x0);
      }
    }
    return a[a.length - 1][1];
  };
}

/** Label width estimate (system font, 13 px bold name, 12 px second line). */
export function labelWidth(name: string, sub: string): number {
  return Math.max(name.length * 7.6, sub.length * 6.3) + 14;
}

export interface LabelBox {
  l: number;
  r: number;
  anchor: "start" | "middle" | "end";
}

/**
 * Greedy rows: each label (in x order) goes to the first row where one of its placements –
 * centred over its summit, left of it or right of it – does not touch an earlier label.
 * Returns row (-1 = no room) and the chosen placement.
 */
export function assignRows(
  labels: LabelBox[][],
  maxRows = MAX_ROWS,
  space = 8,
): { row: number; box: LabelBox | null }[] {
  const ends: number[] = Array.from({ length: maxRows }, () => -Infinity);
  return labels.map((cands) => {
    for (let r = 0; r < maxRows; r++) {
      const fit = cands.find((b) => b.l >= ends[r] + space);
      if (fit) {
        ends[r] = fit.r;
        return { row: r, box: fit };
      }
    }
    return { row: -1, box: null };
  });
}

/** Placements of a label of width `w` for a summit at `x`: centred, to the left, to the right. */
export function labelBoxes(x: number, w: number, width: number): LabelBox[] {
  const clamp = (l: number) => Math.max(2, Math.min(width - 2 - w, l));
  const mk = (l: number, anchor: LabelBox["anchor"]): LabelBox => {
    const c = clamp(l);
    return { l: c, r: c + w, anchor: c !== l && anchor === "middle" ? "start" : anchor };
  };
  return [mk(x - w / 2, "middle"), mk(x + 8 - w, "end"), mk(x - 8, "start")];
}

const round500 = (v: number) => Math.floor(v / 500) * 500;

type Pt = [number, number];

/**
 * A silhouette through the summits `tops` ([x, ele], sorted by x): saddles between them, a
 * shoulder on each flank. Returns the outline points (x, ele) from the left to the right edge.
 */
export function ridgePoints(
  tops: { x: number; ele: number; key: string }[],
  floor: number,
  width: number,
): Pt[] {
  if (!tops.length) return [];
  const pts: Pt[] = [];
  const lift = (e: number, f: number) => floor + (e - floor) * f;
  const first = tops[0];
  const startE = lift(first.ele, 0.3 + 0.08 * jitter(first.key, 7));
  pts.push([0, startE]);
  // a long way in before the first summit: low foothills
  const headHumps = Math.min(3, Math.floor(first.x / 170));
  for (let h = 1; h <= headHumps; h++) {
    const seg = first.x / (headHumps + 1);
    const j = jitter(first.key, 30 + h);
    pts.push([seg * (h - 0.5), startE + (first.ele - startE) * (0.05 + 0.06 * j)]);
    pts.push([seg * (h + 0.1 * j), startE + (first.ele - startE) * (0.22 + 0.1 * h + 0.08 * j)]);
  }
  let prev: Pt = pts[pts.length - 1];
  for (let i = 0; i < tops.length; i++) {
    const p = tops[i];
    // shoulder on the way up
    const k = jitter(p.key, 1);
    const sx = prev[0] + (p.x - prev[0]) * (0.55 + 0.12 * k);
    const se = prev[1] + (p.ele - prev[1]) * (0.62 + 0.1 * jitter(p.key, 2));
    if (p.x - prev[0] > 18) pts.push([sx, se]);
    pts.push([p.x, p.ele]);
    const next = tops[i + 1];
    if (next) {
      const dx = next.x - p.x;
      const lower = Math.min(p.ele, next.ele);
      const depth = 0.16 + 0.42 * Math.min(1, dx / 150);
      const saddleE = lift(lower, 1 - depth) + (lower - floor) * 0.03 * jitter(p.key + next.key, 3);
      // saddle nearer to the lower summit
      const w = 0.5 + 0.18 * Math.max(-1, Math.min(1, (p.ele - next.ele) / 1200));
      // long gaps: lower, nameless humps in between, so the range does not run as one ramp
      const humps = Math.min(3, Math.floor(dx / 170));
      const saddleX = humps ? p.x + dx * (0.5 / (humps + 1)) * 1.2 : p.x + dx * w;
      // shoulder on the way down
      const dk = jitter(p.key, 4);
      pts.push([
        p.x + (saddleX - p.x) * (0.45 + 0.1 * dk),
        p.ele + (saddleE - p.ele) * (0.5 + 0.1 * dk),
      ]);
      pts.push([saddleX, saddleE]);
      prev = [saddleX, saddleE];
      for (let h = 1; h <= humps; h++) {
        const j = jitter(p.key + next.key, 10 + h);
        const hx = p.x + (dx * (h + 0.1 * j)) / (humps + 1);
        const he = saddleE + (lower - saddleE) * (0.4 + 0.22 * j);
        const vx = hx + dx / (humps + 1) / 2;
        const ve = saddleE + (lower - saddleE) * (0.08 + 0.1 * jitter(next.key, 20 + h));
        pts.push([hx, he]);
        if (h < humps || vx < next.x - 30) {
          pts.push([vx, ve]);
          prev = [vx, ve];
        } else prev = [hx, he];
      }
    } else {
      const endE = lift(p.ele, 0.28 + 0.08 * jitter(p.key, 5));
      const rest = width - p.x;
      const tailHumps = Math.min(3, Math.floor(rest / 170));
      if (tailHumps) {
        // a long way out after the last summit: foothills, lower towards the edge
        const seg = rest / (tailHumps + 1);
        pts.push([p.x + seg * 0.4, p.ele + (endE - p.ele) * 0.55]);
        for (let h = 1; h <= tailHumps; h++) {
          const j = jitter(p.key, 40 + h);
          pts.push([p.x + seg * (h - 0.3), endE + (p.ele - endE) * (0.06 + 0.06 * j)]);
          pts.push([
            p.x + seg * (h + 0.15 * j),
            endE + (p.ele - endE) * (0.42 - 0.1 * h + 0.08 * j),
          ]);
        }
      } else if (rest > 18) pts.push([p.x + rest * 0.42, p.ele + (endE - p.ele) * 0.55]);
      pts.push([width, endE]);
    }
  }
  return pts;
}

/** The range behind: one summit in each saddle of `pts`, a little lower than its neighbours. */
function behind(
  tops: { x: number; ele: number; key: string }[],
  floor: number,
  width: number,
  f: number,
  salt: string,
) {
  const out: { x: number; ele: number; key: string }[] = [];
  if (!tops.length) return out;
  const firstX = tops[0].x;
  if (firstX > 50)
    out.push({
      x: firstX * 0.45,
      ele: floor + (tops[0].ele - floor) * (f - 0.08),
      key: salt + "a",
    });
  for (let i = 0; i + 1 < tops.length; i++) {
    const a = tops[i];
    const b = tops[i + 1];
    const hi = Math.max(a.ele, b.ele);
    const lo = Math.min(a.ele, b.ele);
    const x = a.x + (b.x - a.x) * (0.5 + 0.12 * jitter(a.key + salt, 9));
    out.push({ x, ele: floor + (lo - floor) * f + (hi - lo) * 0.2, key: a.key + salt });
  }
  const last = tops[tops.length - 1];
  if (width - last.x > 50)
    out.push({
      x: last.x + (width - last.x) * 0.55,
      ele: floor + (last.ele - floor) * (f - 0.05),
      key: salt + "z",
    });
  return out;
}

const f1 = (v: number) => Math.round(v * 10) / 10;

function areaPath(pts: Pt[], y: (e: number) => number, baseY: number): string {
  if (!pts.length) return "";
  const line = pts.map(([x, e], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y(e))}`).join(" ");
  return `${line} L${f1(pts[pts.length - 1][0])} ${f1(baseY)} L${f1(pts[0][0])} ${f1(baseY)} Z`;
}

/** Snow cap below a summit (pixel points before, at and after the summit). */
export function snowCap(prev: Pt, tip: Pt, next: Pt, f: number): string {
  const L: Pt = [tip[0] + (prev[0] - tip[0]) * f, tip[1] + (prev[1] - tip[1]) * f];
  const R: Pt = [tip[0] + (next[0] - tip[0]) * f, tip[1] + (next[1] - tip[1]) * f];
  const m1: Pt = [
    L[0] + (R[0] - L[0]) * 0.3,
    Math.max(L[1], R[1]) - Math.abs(L[1] - tip[1]) * 0.35,
  ];
  const m2: Pt = [L[0] + (R[0] - L[0]) * 0.62, Math.min(L[1], R[1]) + 2];
  const p = (q: Pt) => `${f1(q[0])} ${f1(q[1])}`;
  return `M${p(L)} L${p(tip)} L${p(R)} L${p(m2)} L${p(m1)} Z`;
}

/** Lay out the Berglinie. Entries without height are marks on the axis, not peaks. */
export function layoutRidge(entries: SummitEntry[], opts: RidgeOpts): RidgeLayout | null {
  if (!entries.length) return null;
  const list = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.added.localeCompare(b.added),
  );
  const width = Math.max(opts.width, 200);
  const height = Math.max(opts.height, 200);
  const days = list.map((e) => dayNo(e.date));
  let t0: number;
  let t1: number;
  if (opts.range) {
    t0 = dayNo(opts.range[0]);
    t1 = dayNo(opts.range[1]);
  } else {
    const span = days[days.length - 1] - days[0];
    const pad = Math.max(24, span * 0.06);
    t0 = days[0] - pad;
    t1 = days[days.length - 1] + pad;
  }
  const left = PAD_X;
  const right = width - PAD_X;
  const lin = (t: number) => left + ((t - t0) / Math.max(1, t1 - t0)) * (right - left);

  const peaksIn = list.map((e, i) => ({ e, t: days[i] })).filter((p) => p.e.ele != null);
  const xs = relax(
    peaksIn.map((p) => lin(p.t)),
    MIN_GAP,
    left,
    right,
  );
  const scale = makeScale([
    [t0, left],
    ...peaksIn.map((p, i): [number, number] => [p.t, xs[i]]),
    [t1, right],
  ]);

  // labels: rows above the range
  const subs = peaksIn.map(
    (p) =>
      `${new Intl.NumberFormat("de-CH").format(Math.round(p.e.ele!))} m, ${fmtDateShort(p.e.date)}`,
  );
  const placed = assignRows(
    peaksIn.map((p, i) => labelBoxes(xs[i], labelWidth(p.e.name, subs[i]), width)),
  );
  const rows = placed.map((p) => p.row);
  const usedRows = Math.max(1, ...rows.map((r) => r + 1));
  const topY = 14 + usedRows * ROW_H + 18;
  const baseY = height - AXIS_H;

  const eles = peaksIn.map((p) => p.e.ele!);
  const maxE = eles.length ? Math.max(...eles) : 1000;
  const minE = eles.length ? Math.min(...eles) : 0;
  const floor = Math.max(0, round500(minE * 0.5));
  const span = Math.max(200, maxE - floor);
  const y = (e: number) => baseY - ((e - floor) / span) * (baseY - topY);

  const tops = peaksIn.map((p, i) => ({ x: xs[i], ele: p.e.ele!, key: p.e.id }));
  const frontPts = ridgePoints(tops, floor, width);
  const midTops = behind(tops, floor, width, 0.86, "m");
  const farTops = behind(midTops.length > 1 ? midTops : tops, floor, width, 0.9, "f");

  const peaks: RidgePeak[] = peaksIn.map((p, i) => {
    const b = placed[i].box;
    const anchor: RidgePeak["anchor"] = b?.anchor ?? "middle";
    return {
      id: p.e.id,
      name: p.e.name,
      ele: p.e.ele!,
      date: p.e.date,
      x: xs[i],
      y: y(p.e.ele!),
      row: rows[i],
      labelX: !b
        ? xs[i]
        : anchor === "start"
          ? b.l + 7
          : anchor === "end"
            ? b.r - 7
            : (b.l + b.r) / 2,
      anchor,
      box: b ? { l: b.l, r: b.r } : null,
      sub: subs[i],
    };
  });

  // snow caps from the front outline in pixels
  const snow: string[] = [];
  const px = frontPts.map(([x, e]): Pt => [x, y(e)]);
  for (const p of peaks) {
    if (p.ele < SNOW_FROM) continue;
    const i = frontPts.findIndex(([x, e]) => x === p.x && e === p.ele);
    if (i <= 0 || i >= px.length - 1) continue;
    const f = Math.min(0.5, 0.26 + (p.ele - SNOW_FROM) / 4500);
    snow.push(snowCap(px[i - 1], px[i], px[i + 1], f));
  }

  // time axis: years, and months when the range is short enough
  const ticks: RidgeTick[] = [];
  const d0 = dateOf(t0);
  const d1 = dateOf(t1);
  const monthly = t1 - t0 <= 800;
  const mEnd = d1.getUTCFullYear() * 12 + d1.getUTCMonth();
  for (let k = d0.getUTCFullYear() * 12 + d0.getUTCMonth() + 1; k <= mEnd; k++) {
    const yy = Math.floor(k / 12);
    const mm = k % 12;
    const t = Date.UTC(yy, mm, 1) / DAY;
    if (t <= t0 || t > t1) continue;
    const major = mm === 0;
    if (!major && !monthly) continue;
    ticks.push({ x: scale(t), label: major ? String(yy) : MONTH_ABBR[mm], major });
  }
  // a range without a new year inside: name the year at the start
  if (!ticks.some((t) => t.major))
    ticks.unshift({ x: left, label: String(dateOf(t0 + 1).getUTCFullYear()), major: true });
  // the year at the start when the first new year is far in
  const firstMajor = ticks.find((t) => t.major);
  if (
    firstMajor &&
    firstMajor.x - left > 90 &&
    firstMajor.label !== String(dateOf(t0 + 1).getUTCFullYear())
  )
    ticks.unshift({ x: left, label: String(dateOf(t0 + 1).getUTCFullYear()), major: true });
  // labels: years first, months only where there is room next to them
  const taken: number[] = [];
  const free = (x: number, d: number) => taken.every((p) => Math.abs(p - x) >= d);
  for (const t of ticks.filter((t) => t.major)) {
    if (free(t.x, 44)) taken.push(t.x);
    else t.label = "";
  }
  for (const t of ticks.filter((t) => !t.major)) {
    if (free(t.x, 34)) taken.push(t.x);
    else t.label = "";
  }

  const step = span > 2600 ? 1000 : 500;
  const grid: RidgeGrid[] = [];
  for (let e = Math.ceil((floor + 1) / step) * step; e <= maxE; e += step)
    grid.push({ y: y(e), ele: e });

  const flats = list
    .map((e, i) => ({ e, t: days[i] }))
    .filter((p) => p.e.ele == null)
    .map((p) => ({ id: p.e.id, name: p.e.name, date: p.e.date, x: scale(p.t) }));

  return {
    width,
    height,
    baseY,
    topY,
    floor,
    peaks,
    flats,
    front: areaPath(frontPts, y, baseY),
    mid: areaPath(ridgePoints(midTops, floor, width), y, baseY),
    far: areaPath(ridgePoints(farTops, floor, width), y, baseY),
    snow,
    ticks,
    grid,
    rows: usedRows,
  };
}

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
];
