/**
 * The route plan of "Eigene Route" as data (DECISIONS Nr. 93): a list of points – Start,
 * Zwischenpunkte, Ziel – and between two points a section on foot (signposted network, A*) or
 * with a mountain railway (ride from station X to station Y, rides.ts). Pure logic: point list
 * operations, the order of sections, variants (alles zu Fuss / hinauf / hinunter / beides mit
 * Bahn), totals and the stored format (with migration of routes saved before Nr. 93).
 */
import type { SnapPoint } from "./graph";
import { distM, figuresOf, profileOf, type Coord3 } from "./stats";
import type { Ride } from "./rides";

export interface PlanPoint {
  id: string;
  name: string;
  /** on the network (snapped) or the station position */
  lon: number;
  lat: number;
  z?: number;
  note?: string;
  /** point on the network (null: not snapped yet, e.g. loaded from storage, or station off the net) */
  snap?: SnapPoint | null;
  /** inserted with a ride (station); removed together with it */
  ride?: boolean;
}

export type LegSpec = { mode: "walk" } | { mode: "lift"; ride: string };

/** "point": ends at the Ziel; "loop": back to the Start (Rundweg); "back": same way back */
export type EndMode = "point" | "loop" | "back";

export interface Plan {
  /** [Start, …Zwischenpunkte, Ziel]; Start and Ziel may be empty while planning (length ≥ 2) */
  points: (PlanPoint | null)[];
  end: EndMode;
  /** section between two points by key `a>b` (point ids); missing = on foot */
  legs: Record<string, LegSpec>;
}

let seq = 0;
export const newPointId = (): string =>
  `p${(++seq).toString(36)}${Date.now().toString(36).slice(-3)}`;

export const emptyPlan = (): Plan => ({ points: [null, null], end: "point", legs: {} });

export const legKey = (a: { id: string }, b: { id: string }): string => `${a.id}>${b.id}`;

/** Ziel row needed? (loop and same-way-back end at the Start) */
export const endsAtStart = (p: Plan): boolean => p.end !== "point";

/** The set points when Start (and, unless the route ends at the Start, Ziel) are there. */
export function filled(p: Plan): PlanPoint[] | null {
  if (!p.points[0]) return null;
  if (!endsAtStart(p) && !p.points[p.points.length - 1]) return null;
  return p.points.filter((x): x is PlanPoint => !!x);
}

export interface Section {
  a: PlanPoint;
  b: PlanPoint;
  spec: LegSpec;
  /** for "back": index of the forward section this one retraces (reversed) */
  mirror?: number;
}

/**
 * Sections in walking order. "loop": a closing section back to the Start; "back": every
 * forward section again in reverse order (computed as the forward result reversed).
 */
export function sections(p: Plan): Section[] {
  const pts = filled(p);
  if (!pts || pts.length < 1) return [];
  const seq: PlanPoint[] = [...pts];
  if (p.end === "loop" && seq.length >= 2) seq.push(seq[0]);
  const out: Section[] = [];
  for (let i = 0; i + 1 < seq.length; i++) {
    const a = seq[i];
    const b = seq[i + 1];
    out.push({ a, b, spec: p.legs[legKey(a, b)] ?? { mode: "walk" } });
  }
  if (p.end === "back") {
    const n = out.length;
    for (let i = n - 1; i >= 0; i--)
      out.push({ a: out[i].b, b: out[i].a, spec: out[i].spec, mirror: i });
  }
  return out;
}

/** drop leg specs whose pair no longer exists (after moving or removing points) */
function pruneLegs(p: Plan): Plan {
  const keep: Record<string, LegSpec> = {};
  const pts = p.points.filter((x): x is PlanPoint => !!x);
  const seq = p.end === "loop" && pts.length >= 2 ? [...pts, pts[0]] : pts;
  for (let i = 0; i + 1 < seq.length; i++) {
    const k = legKey(seq[i], seq[i + 1]);
    if (p.legs[k]) keep[k] = p.legs[k];
  }
  // stations of a ride that no longer has its lift section go with it
  const inRide = new Set<string>();
  for (const k of Object.keys(keep)) for (const id of k.split(">")) inRide.add(id);
  const points = p.points.filter((x) => !x || !x.ride || inRide.has(x.id));
  while (points.length < 2) points.push(null);
  return { ...p, points, legs: keep };
}

/** set (or replace) the point at index i */
export function setPoint(p: Plan, i: number, pt: PlanPoint): Plan {
  const points = [...p.points];
  points[i] = pt;
  return pruneLegs({ ...p, points });
}

/** index for the Ziel row (last); with loop/back the Ziel row is not used */
export const lastIndex = (p: Plan): number => p.points.length - 1;

/** Where a new point goes when nothing is selected: empty Start, empty Ziel, else a Zwischenpunkt. */
export function nextSlot(p: Plan): { kind: "set"; i: number } | { kind: "via" } {
  if (!p.points[0]) return { kind: "set", i: 0 };
  if (!endsAtStart(p) && !p.points[lastIndex(p)]) return { kind: "set", i: lastIndex(p) };
  return { kind: "via" };
}

/**
 * Insert a Zwischenpunkt where it lengthens the way least (straight-line detour between the
 * neighbours). With a loop the gap back to the Start counts too.
 */
export function insertVia(p: Plan, pt: PlanPoint): Plan {
  const pts = p.points;
  const set = pts.map((x, i) => ({ x, i })).filter((e) => !!e.x) as { x: PlanPoint; i: number }[];
  if (set.length < 2 && !endsAtStart(p)) {
    // only one point so far: becomes the Ziel / Start slot
    const s = nextSlot(p);
    if (s.kind === "set") return setPoint(p, s.i, pt);
  }
  const d = (a: PlanPoint, b: PlanPoint) => distM(a.lon, a.lat, b.lon, b.lat);
  let bestAt = pts.length - (endsAtStart(p) ? 0 : 1);
  let best = Infinity;
  const gaps: [PlanPoint, PlanPoint, number][] = [];
  for (let k = 0; k + 1 < set.length; k++) gaps.push([set[k].x, set[k + 1].x, set[k + 1].i]);
  if (endsAtStart(p) && set.length >= 1) gaps.push([set[set.length - 1].x, set[0].x, pts.length]);
  for (const [a, b, at] of gaps) {
    // never between the two stations of a ride
    if (p.legs[legKey(a, b)]?.mode === "lift") continue;
    const cost = d(a, pt) + d(pt, b) - d(a, b);
    if (cost < best) {
      best = cost;
      bestAt = at;
    }
  }
  const points = [...pts];
  points.splice(bestAt, 0, pt);
  return pruneLegs({ ...p, points });
}

/** Remove a point: Start and Ziel rows stay (empty), a Zwischenpunkt goes; a ride goes as a whole. */
export function removePoint(p: Plan, i: number): Plan {
  const points = [...p.points];
  const isEnd = i === 0 || (!endsAtStart(p) && i === points.length - 1);
  if (isEnd || points.length <= 2) points[i] = null;
  else points.splice(i, 1);
  return pruneLegs({ ...p, points });
}

/** blocks of point indices: a ride's two stations move together */
function blocks(p: Plan): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < p.points.length; i++) {
    const a = p.points[i];
    const b = p.points[i + 1];
    if (a && b && p.legs[legKey(a, b)]?.mode === "lift") {
      out.push([i, i + 1]);
      i++;
    } else out.push([i]);
  }
  return out;
}

/** Move a point one place up (-1) or down (+1); a ride moves as a pair and is never split. */
export function movePoint(p: Plan, i: number, dir: -1 | 1): Plan {
  const bl = blocks(p);
  const k = bl.findIndex((b) => b.includes(i));
  const j = k + dir;
  if (k < 0 || j < 0 || j >= bl.length) return p;
  [bl[k], bl[j]] = [bl[j], bl[k]];
  const points = bl.flat().map((x) => p.points[x]);
  return pruneLegs({ ...p, points });
}

export function setEnd(p: Plan, end: EndMode): Plan {
  if (end === p.end) return p;
  let points = [...p.points];
  // loop/back: no separate Ziel row – an empty one goes, a set one stays as turnaround
  if (end !== "point" && points.length > 2 && points[points.length - 1] == null)
    points = points.slice(0, -1);
  return pruneLegs({ ...p, end, points });
}

/** Gap index (into sections() without the "back" mirror) that fits a ride best. */
export function bestGapFor(
  p: Plan,
  from: { lon: number; lat: number },
  to: { lon: number; lat: number },
): number {
  const secs = sections({ ...p, end: p.end === "back" ? "point" : p.end });
  if (!secs.length) return 0;
  const d = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
    distM(a.lon, a.lat, b.lon, b.lat);
  let best = Infinity;
  let at = 0;
  secs.forEach((s, k) => {
    if (s.spec.mode === "lift") return;
    const cost = d(s.a, from) + d(to, s.b) - d(s.a, s.b);
    if (cost < best) {
      best = cost;
      at = k;
    }
  });
  return at;
}

/** the two station points of a ride (new ids; snapped later) */
export function ridePoints(r: Ride): [PlanPoint, PlanPoint] {
  return [
    {
      id: newPointId(),
      name: r.from.name,
      lon: r.from.lon,
      lat: r.from.lat,
      z: r.from.z,
      ride: true,
    },
    { id: newPointId(), name: r.to.name, lon: r.to.lon, lat: r.to.lat, z: r.to.z, ride: true },
  ];
}

/** a neighbour this close to a station is used as the station (no extra point) */
export const SAME_PLACE_M = 60;

/**
 * Insert a ride into gap `gap` (order of sections): … a → [X ═ Bahn ═ Y] → b …
 * A neighbour already at the station (≤ SAME_PLACE_M) is reused. Without a Start the ride's
 * valley station becomes the Start; an empty Ziel row stays empty.
 */
export function insertRide(p: Plan, r: Ride, gap?: number): Plan {
  let [x, y] = ridePoints(r);
  const trailingEmpty = !endsAtStart(p) && !p.points[p.points.length - 1];
  const pts = p.points.filter((q): q is PlanPoint => !!q);
  const secs = sections({ ...p, end: p.end === "back" ? "point" : p.end });
  let at: number;
  let next: PlanPoint | undefined;
  if (!p.points[0]) {
    at = 0;
    next = pts[0];
  } else if (!secs.length) {
    at = pts.length;
    next = undefined;
  } else {
    const g = Math.max(0, Math.min(gap ?? bestGapFor(p, r.from, r.to), secs.length - 1));
    const s = secs[g];
    at = pts.indexOf(s.a) + 1;
    next = s.b;
  }
  const prev = at > 0 ? pts[at - 1] : undefined;
  const close = (q: PlanPoint | undefined, s: PlanPoint) =>
    !!q && distM(q.lon, q.lat, s.lon, s.lat) <= SAME_PLACE_M;
  const ins: PlanPoint[] = [];
  if (close(prev, x)) x = prev!;
  else {
    if (at === 0) x.ride = undefined; // the Start stays when the ride is removed
    ins.push(x);
  }
  if (close(next, y)) y = next!;
  else {
    if (at === pts.length && !trailingEmpty && !endsAtStart(p) && pts.length) y.ride = undefined;
    ins.push(y);
  }
  pts.splice(at, 0, ...ins);
  const points: (PlanPoint | null)[] = [...pts];
  if (trailingEmpty) points.push(null);
  while (points.length < 2) points.push(null);
  return pruneLegs({
    ...p,
    points,
    legs: { ...p.legs, [legKey(x, y)]: { mode: "lift", ride: r.id } },
  });
}

/** Set section `gap` on foot, or with ride r (stations become points as in insertRide). */
export function setSectionMode(p: Plan, gap: number, r: Ride | null): Plan {
  const secs = sections({ ...p, end: p.end === "back" ? "point" : p.end });
  const s = secs[gap];
  if (!s) return p;
  if (!r) {
    const legs = { ...p.legs };
    delete legs[legKey(s.a, s.b)];
    return pruneLegs({ ...p, legs });
  }
  return insertRide(p, r, gap);
}

/** Same plan on foot only: rides and their station points removed. */
export function walkOnly(p: Plan): Plan {
  return pruneLegs({ ...p, legs: {}, points: p.points.filter((x) => !x?.ride) });
}

export const hasRide = (p: Plan): boolean => Object.values(p.legs).some((l) => l.mode === "lift");

/* ---------- variants ---------- */

export type VariantKey = "walk" | "up" | "down" | "both";

export const VARIANT_LABEL: Record<VariantKey, string> = {
  walk: "Alles zu Fuss",
  up: "Hinauf mit Bahn",
  down: "Hinunter mit Bahn",
  both: "Hinauf und hinunter mit Bahn",
};

export interface VariantSpec {
  key: VariantKey;
  plan: Plan;
  up: Ride | null;
  down: Ride | null;
}

/**
 * The variant plans for a hike, from its walk-only form: the ride up goes into the first gap
 * (after the Start), the ride down into the last one (before the Ziel or back to the Start).
 * With "gleicher Weg zurück" a ride up is also taken down again (the way back retraces it); the
 * variants with only one ride then become a Rundweg (up by lift, down on foot, or the other way).
 */
export function variantPlans(base: Plan, up: Ride | null, down: Ride | null): VariantSpec[] {
  const walk = walkOnly(base);
  const out: VariantSpec[] = [{ key: "walk", plan: walk, up: null, down: null }];
  const lastGap = (p: Plan) =>
    sections({ ...p, end: p.end === "back" ? "point" : p.end }).length - 1;
  if (walk.end === "back") {
    const loop = { ...walk, end: "loop" as const };
    if (up) out.push({ key: "up", plan: insertRide(loop, up, 0), up, down: null });
    if (down)
      out.push({ key: "down", plan: insertRide(loop, down, lastGap(loop)), up: null, down });
    if (up) out.push({ key: "both", plan: insertRide(walk, up, 0), up, down: up });
    return out;
  }
  if (up) out.push({ key: "up", plan: insertRide(walk, up, 0), up, down: null });
  if (down) out.push({ key: "down", plan: insertRide(walk, down, lastGap(walk)), up: null, down });
  if (up && down) {
    const withUp = insertRide(walk, up, 0);
    out.push({ key: "both", plan: insertRide(withUp, down, lastGap(withUp)), up, down });
  }
  return out;
}

/** a ride saves enough walking to be offered */
export const MIN_SAVE_MIN = 20;
/** rides start/end at most this far (straight line) from the Start/Ziel */
export const VARIANT_NEAR_M = 1500;
/** and gain at least this much height */
export const VARIANT_MIN_RISE_M = 150;

export interface WalkEval {
  minutes: number;
}

type Ll = { lon: number; lat: number };

/**
 * Best ride up from the Start (first gap a → b) and down to the end (last gap a → b), judged by the
 * walking time saved on the network: walk(a, b) in minutes, null if not connected. Rides up come
 * from `upFrom(point)` (rides starting near the point); rides down are rides up from the end,
 * reversed. Only rides with real station heights, rising at least VARIANT_MIN_RISE_M, starting
 * within VARIANT_NEAR_M and saving at least MIN_SAVE_MIN minutes.
 */
export async function pickVariantRides(
  first: { a: Ll; b: Ll } | null,
  last: { a: Ll; b: Ll } | null,
  upFrom: (near: Ll) => Ride[],
  reverse: (r: Ride) => Ride,
  walk: (a: Ll, b: Ll) => Promise<number | null>,
  tries = 4,
): Promise<{
  up: { ride: Ride; saved: number } | null;
  down: { ride: Ride; saved: number } | null;
}> {
  const d = (a: Ll, b: Ll) => distM(a.lon, a.lat, b.lon, b.lat);
  const rising = (near: Ll) =>
    upFrom(near).filter(
      (r) => r.rise != null && r.rise >= VARIANT_MIN_RISE_M && d(near, r.from) <= VARIANT_NEAR_M,
    );
  const best = async (gap: { a: Ll; b: Ll }, rides: Ride[]) => {
    const air = (r: Ride) => d(gap.a, r.from) + d(r.to, gap.b);
    const ranked = rides
      .filter((r) => air(r) < d(gap.a, gap.b))
      .sort((x, y) => air(x) - air(y))
      .slice(0, tries);
    if (!ranked.length) return null;
    const direct = await walk(gap.a, gap.b);
    if (direct == null) return null;
    let top: { ride: Ride; saved: number } | null = null;
    for (const r of ranked) {
      const w1 = d(gap.a, r.from) < 30 ? 0 : await walk(gap.a, r.from);
      const w2 = d(r.to, gap.b) < 30 ? 0 : await walk(r.to, gap.b);
      if (w1 == null || w2 == null) continue;
      const saved = direct - (w1 + w2);
      if (saved >= MIN_SAVE_MIN && (!top || saved > top.saved)) top = { ride: r, saved };
    }
    return top;
  };
  const up = first ? await best(first, rising(first.a)) : null;
  const down = last ? await best(last, rising(last.b).map(reverse)) : null;
  return { up, down };
}

/* ---------- totals ---------- */

export interface WalkFigures {
  km: number;
  minutes: number;
  up: number;
  down: number;
  high: number;
}

/** Walking figures of a plan: sum of the walked sections (rides not counted). */
export function sumFigures(parts: WalkFigures[]): WalkFigures {
  return parts.reduce(
    (s, f) => ({
      km: s.km + f.km,
      minutes: s.minutes + f.minutes,
      up: s.up + f.up,
      down: s.down + f.down,
      high: Math.max(s.high, f.high),
    }),
    { km: 0, minutes: 0, up: 0, down: 0, high: -Infinity },
  );
}

/* ---------- stored format ---------- */

export interface StoredPoint {
  name: string;
  lon: number;
  lat: number;
  ride?: boolean;
}

/**
 * Sections of a saved route (format 2): walking parts as index ranges into `walked`, rides with
 * their stations, OSM time and drawing. Readers before Nr. 93 ignore these fields.
 */
export type StoredLeg =
  | { mode: "walk"; from: number; to: number }
  | {
      mode: "lift";
      ride: string;
      name: string;
      fromName: string;
      toName: string;
      minutes: number | null;
      lines: [number, number][][];
    };

interface StoredLike {
  a: { name: string; lon: number; lat: number };
  b: { name: string; lon: number; lat: number };
  c?: { name: string; lon: number; lat: number };
  mode: "back" | "other" | "oneway";
  walked: [number, number, number][];
  v?: number;
  points?: StoredPoint[];
  end?: EndMode;
  legs?: StoredLeg[];
  /** ride id per section (sections() order without the way back), null = on foot */
  sectionRides?: (string | null)[];
}

/**
 * Plan of a saved route. Routes saved before Nr. 93 have A, B (turnaround or Ziel) and maybe C:
 * "back" → Start A, Ziel B, gleicher Weg zurück; "other" → A, B, C; "oneway" → A, B.
 * Rides of format 2 come back as lift sections when the lift still exists (rideExists).
 */
export function planFromStored(
  r: StoredLike,
  rideExists: (id: string) => boolean = () => true,
): Plan {
  const pt = (q: { name: string; lon: number; lat: number; ride?: boolean }): PlanPoint => ({
    id: newPointId(),
    name: q.name,
    lon: q.lon,
    lat: q.lat,
    ride: q.ride || undefined,
  });
  if (r.v === 2 && Array.isArray(r.points) && r.points.length) {
    const points = r.points.map(pt);
    const end: EndMode = r.end === "loop" || r.end === "back" ? r.end : "point";
    const legs: Record<string, LegSpec> = {};
    const seq = end === "loop" ? [...points, points[0]] : points;
    (r.sectionRides ?? []).forEach((rideId, i) => {
      if (rideId && seq[i] && seq[i + 1] && rideExists(rideId))
        legs[legKey(seq[i], seq[i + 1])] = { mode: "lift", ride: rideId };
    });
    return pruneLegs({ points, end, legs });
  }
  if (r.mode === "back") return { points: [pt(r.a), pt(r.b)], end: "back", legs: {} };
  if (r.mode === "other" && r.c)
    return { points: [pt(r.a), pt(r.b), pt(r.c)], end: "point", legs: {} };
  return { points: [pt(r.a), pt(r.b)], end: "point", legs: {} };
}

/** Walking ranges of a saved route ([from, to] indices into walked); old routes: one range. */
export function walkRanges(r: { walked: unknown[]; legs?: StoredLeg[] }): [number, number][] {
  const ranges = (r.legs ?? [])
    .filter((l): l is Extract<StoredLeg, { mode: "walk" }> => l.mode === "walk")
    .map((l) => [l.from, l.to] as [number, number])
    .filter(([a, b]) => a >= 0 && b < r.walked.length && b > a);
  return ranges.length ? ranges : r.walked.length ? [[0, r.walked.length - 1]] : [];
}

/**
 * Figures of a saved route computed again from its stored walk (DECISIONS Nr. 111): routes saved
 * before Nr. 109 carry figures of the old rule (smoothed heights, 5-m threshold); the walk itself
 * ([lon, lat, z], heights to 0.1 m) is unchanged, so the current rule gives the current figures.
 * Same sum over the walking sections as while planning; null without a walk.
 */
export function storedFigures(r: {
  walked: Coord3[] | [number, number, number][];
  legs?: StoredLeg[];
}): WalkFigures | null {
  const ranges = walkRanges(r);
  if (!ranges.length) return null;
  return sumFigures(
    ranges.map(([a, b]) => {
      const f = figuresOf(profileOf(r.walked.slice(a, b + 1) as Coord3[]));
      return { km: f.km, minutes: f.minutes, up: f.up, down: f.down, high: f.high };
    }),
  );
}
