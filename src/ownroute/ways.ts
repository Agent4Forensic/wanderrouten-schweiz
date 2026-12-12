/**
 * Kind of way, surface and gradient along the hiking network (graph format 2, DECISIONS.md 82):
 * segments of a planned route, the summary per route and the optional preferences of the planner.
 *
 * Sources (pipeline/trailgraph.py): kind of way = swissTLM3D `objektart` ("1m Weg" → Pfad,
 * "2m Weg" → Fahrweg, "… Strasse" → Strasse, "Markierte Spur" → Wegspur), surface = swissTLM3D
 * `belagsart` ("Hart"/"Natur"; "k_W" = keine Wertangabe → ungeprüft), gradient = class of each
 * ≈ 50-m window from the heights of the 3D lines. Format-1 tiles or missing values: "ungeprüft".
 */
import { CAT_MASK, FLAG_KLETTER, type GraphEdge } from "./graphcodec";

export const WAY_PFAD = 1;
export const WAY_FAHRWEG = 2;
export const WAY_STRASSE = 3;
export const WAY_SPUR = 4;
export const WAY_KEYS = [
  "ungeprueft",
  "pfad",
  "fahrweg",
  "strasse",
  "wegspur",
  "platz",
  "verbindung",
] as const;
export const WAY_LABEL = [
  "ungeprüft",
  "Pfad",
  "Fahrweg",
  "Strasse",
  "Wegspur",
  "Platz",
  "Verbindung",
];
/** original swissTLM3D values, for the "Quelle" lines */
export const WAY_SOURCE = [
  "",
  "1m Weg",
  "2m Weg",
  "3–10m Strasse",
  "Markierte Spur",
  "Platz",
  "Verbindung",
];

export const SURF_HART = 1;
export const SURF_NATUR = 2;
export const SURF_LABEL = ["ungeprüft", "Hartbelag", "Naturbelag"];

/** gradient classes (own classes, absolute %; same as the click info, DECISIONS.md 78) */
export const GRADE_LABEL = [
  "ungeprüft",
  "flach",
  "mässig steil",
  "steil",
  "sehr steil",
  "extrem steil",
];
export const GRADE_RANGE = ["", "unter 5 %", "5–15 %", "15–25 %", "25–40 %", "ab 40 %"];
/** calm sequential purple ramp, light → dark – no yellow/red/blue, which mean the category on the map (map layer, planner bar); [0] = ungeprüft */
export const GRADE_COLOR = ["#b9b9b4", "#ddd5ea", "#b9a3d6", "#8f6bbf", "#6a3d9a", "#3b0f5c"];

export const wayOf = (kind: number): number => kind & 7;
export const surfOf = (kind: number): number => (kind >> 3) & 3;

/** Graph edge has the format-2 values. */
export const hasWays = (e: GraphEdge): boolean => !!e.runLen?.length;

interface Run {
  /** fractions of the edge (0 = node a, 1 = node b) */
  f0: number;
  f1: number;
  v: number;
}

/** Kind runs of an edge as fractions; format 1: one run "ungeprüft". */
export function kindRuns(e: GraphEdge): Run[] {
  if (!e.runLen?.length || !e.runKind) return [{ f0: 0, f1: 1, v: 0 }];
  let total = 0;
  for (const m of e.runLen) total += m;
  if (total <= 0) return [{ f0: 0, f1: 1, v: e.runKind[0] ?? 0 }];
  const out: Run[] = [];
  let acc = 0;
  for (let i = 0; i < e.runLen.length; i++) {
    const f0 = acc / total;
    acc += e.runLen[i];
    out.push({ f0, f1: i === e.runLen.length - 1 ? 1 : acc / total, v: e.runKind[i] });
  }
  return out;
}

/** Gradient windows of an edge as fractions; format 1: one window "ungeprüft". */
export function gradeRuns(e: GraphEdge): Run[] {
  const w = e.gradeWin;
  if (!w?.length) return [{ f0: 0, f1: 1, v: 0 }];
  const out: Run[] = [];
  for (let i = 0; i < w.length; i++) {
    const last = out[out.length - 1];
    if (last && last.v === w[i]) last.f1 = (i + 1) / w.length;
    else out.push({ f0: i / w.length, f1: (i + 1) / w.length, v: w[i] });
  }
  return out;
}

const valueAt = (runs: Run[], f: number): number => {
  for (const r of runs) if (f < r.f1) return r.v;
  return runs[runs.length - 1].v;
};

/** One stretch of a route with the same values. */
export interface WaySeg {
  /** metres */
  m: number;
  /** category 0–2 (Wanderweg, Bergwanderweg, Alpinwanderweg) */
  cat: number;
  kletter: boolean;
  /** kind of way 0–6 (WAY_LABEL) */
  way: number;
  /** surface 0–2 (SURF_LABEL) */
  surf: number;
  /** gradient class 0–5 (GRADE_LABEL) */
  grade: number;
}

const sameSeg = (a: WaySeg, b: WaySeg): boolean =>
  a.cat === b.cat &&
  a.kletter === b.kletter &&
  a.way === b.way &&
  a.surf === b.surf &&
  a.grade === b.grade;

/**
 * Segments of an edge part walked from `from` to `to` (metres along the edge geometry of total
 * length `total`), in walking order. Boundaries: kind runs and gradient windows.
 */
export function segmentsOfPart(e: GraphEdge, from: number, to: number, total: number): WaySeg[] {
  const L = total || 1;
  const lo = Math.max(0, Math.min(1, Math.min(from, to) / L));
  const hi = Math.max(0, Math.min(1, Math.max(from, to) / L));
  if (hi - lo <= 0) return [];
  const kr = kindRuns(e);
  const gr = gradeRuns(e);
  const cuts = new Set<number>([lo, hi]);
  for (const r of [...kr, ...gr]) for (const f of [r.f0, r.f1]) if (f > lo && f < hi) cuts.add(f);
  const pts = [...cuts].sort((a, b) => a - b);
  const cat = e.attr & CAT_MASK;
  const kletter = !!(e.attr & FLAG_KLETTER);
  const out: WaySeg[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const mid = (pts[i] + pts[i + 1]) / 2;
    const k = valueAt(kr, mid);
    const seg: WaySeg = {
      m: (pts[i + 1] - pts[i]) * L,
      cat,
      kletter,
      way: wayOf(k),
      surf: surfOf(k),
      grade: valueAt(gr, mid),
    };
    const last = out[out.length - 1];
    if (last && sameSeg(last, seg)) last.m += seg.m;
    else out.push(seg);
  }
  return to >= from ? out : out.reverse();
}

/** Concatenate segment lists, merging neighbours with the same values. */
export function joinSegs(lists: WaySeg[][]): WaySeg[] {
  const out: WaySeg[] = [];
  for (const l of lists)
    for (const s of l) {
      const last = out[out.length - 1];
      if (last && sameSeg(last, s)) last.m += s.m;
      else out.push({ ...s });
    }
  return out;
}

export const reverseSegs = (segs: WaySeg[]): WaySeg[] => [...segs].reverse().map((s) => ({ ...s }));

export interface WaySummary {
  km: number;
  /** km per category (index = category) */
  cat: number[];
  /** km per kind of way (index = WAY_LABEL) */
  way: number[];
  /** km per surface (index = SURF_LABEL) */
  surf: number[];
  /** km per gradient class (index = GRADE_LABEL) */
  grade: number[];
  /** share of hard surface among the km with a known surface (null: no known surface) */
  hardShare: number | null;
}

export function summarize(segs: WaySeg[]): WaySummary {
  const s: WaySummary = {
    km: 0,
    cat: [0, 0, 0],
    way: WAY_LABEL.map(() => 0),
    surf: SURF_LABEL.map(() => 0),
    grade: GRADE_LABEL.map(() => 0),
    hardShare: null,
  };
  for (const g of segs) {
    const km = g.m / 1000;
    s.km += km;
    s.cat[g.cat] += km;
    s.way[g.way] += km;
    s.surf[g.surf] += km;
    s.grade[g.grade] += km;
  }
  const known = s.surf[SURF_HART] + s.surf[SURF_NATUR];
  s.hardShare = known > 0 ? s.surf[SURF_HART] / known : null;
  return s;
}

/* ---------- preferences of the planner ---------- */

export interface WayPrefs {
  /** stretches with hard surface (swissTLM3D belagsart "Hart") cost ×PREF_FACTOR */
  avoidHard?: boolean;
  /** cart tracks and roads (objektart "2m Weg", "… Strasse") cost ×PREF_FACTOR */
  avoidRoads?: boolean;
}

/**
 * Cost factor of an avoided stretch. Never a ban: a ban would leave many places without a route
 * (villages, valley floors and passes are often reachable only on roads). A detour on another
 * way is taken while it is at most 50 % longer in walking time.
 */
export const PREF_FACTOR = 1.5;

/** factor for one kind byte (an "ungeprüft" value is not avoided: nothing is assumed) */
export function prefFactor(kind: number, o: WayPrefs): number {
  const way = wayOf(kind);
  if (o.avoidRoads && (way === WAY_FAHRWEG || way === WAY_STRASSE)) return PREF_FACTOR;
  if (o.avoidHard && surfOf(kind) === SURF_HART) return PREF_FACTOR;
  return 1;
}

/** Length-weighted factor of the edge part between fractions lo and hi (lo < hi). */
export function partPrefFactor(e: GraphEdge, lo: number, hi: number, o: WayPrefs): number {
  if (!(o.avoidHard || o.avoidRoads) || !hasWays(e) || hi - lo <= 0) return 1;
  let w = 0;
  for (const r of kindRuns(e)) {
    const ov = Math.min(hi, r.f1) - Math.max(lo, r.f0);
    if (ov > 0) w += ov * prefFactor(r.v, o);
  }
  return w / (hi - lo);
}
