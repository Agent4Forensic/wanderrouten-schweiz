/**
 * Rides with mountain transport for the planner ("von Station X bis Station Y mit der Bahn"),
 * pure logic on data/lifts.json (OSM, DECISIONS Nr. 75).
 *
 * - A section is one lift between two of its stations (aerial lift, funicular, rack railway).
 * - A ride chains sections: the next one starts ≤ CHAIN_M from where the last one stopped and
 *   keeps the vertical direction (needs station heights; without them no chain is formed – nothing
 *   is guessed). Example: Firstbahn Grindelwald → Bort → Schreckfeld → First (three OSM ways).
 * - Times only from OSM (`duration` per lift, full lift only); otherwise null = "nicht erfasst".
 * - Private lifts (OSM access=private/no) are left out.
 */
import {
  distM,
  isRideable,
  liftName,
  stationName,
  type LiftKind,
  type LiftRecord,
  type LiftsData,
} from "../logic/lifts";

/** stations of two lifts this close count as one place to change */
export const CHAIN_M = 100;
/** at most this many sections in one ride */
export const MAX_SECTIONS = 4;

export interface RideSection {
  liftId: string;
  /** station indices in lift.st */
  from: number;
  to: number;
}

export interface RideStop {
  name: string;
  lon: number;
  lat: number;
  /** height m ü. M. (OSM ele or swisstopo height model), undefined = unknown */
  z?: number;
}

export interface Ride {
  /** stable id, also stored with saved routes: "w1:0>1|w2:0>1" */
  id: string;
  sections: RideSection[];
  from: RideStop;
  to: RideStop;
  /** "Firstbahn" or "Firstbahn, Oberjoch" */
  name: string;
  kinds: LiftKind[];
  /** sum of OSM `duration` of the sections; null if one of them is not tagged */
  minutes: number | null;
  /** to.z − from.z; null when a height is unknown */
  rise: number | null;
  /** intermediate stations where the ride passes (changes between sections) */
  via: string[];
}

export interface RideNet {
  lifts: Map<string, LiftRecord>;
  /** OSM line geometry per lift id */
  lines: Map<string, [number, number][][]>;
  stations: { liftId: string; si: number; lon: number; lat: number }[];
  cells: Map<string, number[]>;
}

const CELL = 0.01;
const cellKey = (lon: number, lat: number) => `${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`;

export function rideNet(data: LiftsData): RideNet {
  const lifts = new Map<string, LiftRecord>();
  const lines = new Map<string, [number, number][][]>();
  const stations: RideNet["stations"] = [];
  const cells = new Map<string, number[]>();
  for (const l of data.lifts) {
    if (l.priv || !isRideable(l)) continue; // ski lifts, works lifts, out of service (Nr. 106)
    lifts.set(l.id, l);
    l.st.forEach((s, si) => {
      const i = stations.push({ liftId: l.id, si, lon: s.c[0], lat: s.c[1] }) - 1;
      const k = cellKey(s.c[0], s.c[1]);
      const list = cells.get(k);
      if (list) list.push(i);
      else cells.set(k, [i]);
    });
  }
  for (const f of data.geo.features) {
    const id = String(f.properties.id);
    if (!lifts.has(id)) continue;
    const list = lines.get(id) ?? [];
    list.push(f.geometry.coordinates as [number, number][]);
    lines.set(id, list);
  }
  return { lifts, lines, stations, cells };
}

/** station indices (into net.stations) within radiusM of a point */
export function stationsNear(
  net: RideNet,
  lon: number,
  lat: number,
  radiusM: number,
): { i: number; d: number }[] {
  const r = Math.ceil(radiusM / 700) + 1;
  const cx = Math.floor(lon / CELL);
  const cy = Math.floor(lat / CELL);
  const out: { i: number; d: number }[] = [];
  for (let dx = -r; dx <= r; dx++)
    for (let dy = -r; dy <= r; dy++)
      for (const i of net.cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
        const s = net.stations[i];
        const d = distM([lon, lat], [s.lon, s.lat]);
        if (d <= radiusM) out.push({ i, d });
      }
  return out.sort((a, b) => a.d - b.d);
}

const stopOf = (l: LiftRecord, si: number): RideStop => ({
  name: stationName(l.st[si]),
  lon: l.st[si].c[0],
  lat: l.st[si].c[1],
  z: l.st[si].z,
});

/** OSM duration counts only for a whole lift (two stations, end to end) */
const sectionMinutes = (l: LiftRecord): number | null =>
  l.st.length === 2 && l.dur != null ? l.dur : null;

function makeRide(net: RideNet, sections: RideSection[]): Ride {
  const first = net.lifts.get(sections[0].liftId)!;
  const last = net.lifts.get(sections[sections.length - 1].liftId)!;
  const from = stopOf(first, sections[0].from);
  const to = stopOf(last, sections[sections.length - 1].to);
  const names: string[] = [];
  const kinds: LiftKind[] = [];
  let minutes: number | null = 0;
  const via: string[] = [];
  sections.forEach((s, k) => {
    const l = net.lifts.get(s.liftId)!;
    const n = liftName(l);
    if (!names.includes(n)) names.push(n);
    if (!kinds.includes(l.k)) kinds.push(l.k);
    const m = sectionMinutes(l);
    minutes = minutes == null || m == null ? null : minutes + m;
    if (k > 0) via.push(stationName(l.st[s.from]));
  });
  return {
    id: sections.map((s) => `${s.liftId}:${s.from}>${s.to}`).join("|"),
    sections,
    from,
    to,
    name: names.join(", "),
    kinds,
    minutes,
    rise: from.z != null && to.z != null ? to.z - from.z : null,
    via,
  };
}

/** sign of the height change of a section: 1 up, -1 down, 0 unknown/flat */
function dirOf(l: LiftRecord, from: number, to: number): number {
  const a = l.st[from].z;
  const b = l.st[to].z;
  if (a == null || b == null || Math.abs(b - a) < 1) return 0;
  return b > a ? 1 : -1;
}

/**
 * All rides starting at station `si` of lift `liftId`: every other station of the same lift, and
 * chains onwards (same vertical direction, change ≤ CHAIN_M, at most MAX_SECTIONS sections).
 */
export function ridesFrom(net: RideNet, liftId: string, si: number): Ride[] {
  const out: Ride[] = [];
  const walk = (path: RideSection[], dir: number) => {
    out.push(makeRide(net, path));
    if (path.length >= MAX_SECTIONS || dir === 0) return;
    const last = path[path.length - 1];
    const l = net.lifts.get(last.liftId)!;
    const end = l.st[last.to];
    const used = new Set(path.map((p) => p.liftId));
    for (const { i } of stationsNear(net, end.c[0], end.c[1], CHAIN_M)) {
      const s = net.stations[i];
      if (used.has(s.liftId)) continue;
      const nl = net.lifts.get(s.liftId)!;
      for (let tj = 0; tj < nl.st.length; tj++) {
        if (tj === s.si) continue;
        if (dirOf(nl, s.si, tj) !== dir) continue;
        walk([...path, { liftId: s.liftId, from: s.si, to: tj }], dir);
      }
    }
  };
  const l = net.lifts.get(liftId);
  if (!l) return out;
  for (let tj = 0; tj < l.st.length; tj++) {
    if (tj === si) continue;
    walk([{ liftId, from: si, to: tj }], dirOf(l, si, tj));
  }
  return out;
}

/** Rides starting at a station within radiusM of a point (all directions). */
export function ridesStartingNear(net: RideNet, lon: number, lat: number, radiusM: number): Ride[] {
  const seen = new Set<string>();
  const out: Ride[] = [];
  for (const { i } of stationsNear(net, lon, lat, radiusM)) {
    const s = net.stations[i];
    for (const r of ridesFrom(net, s.liftId, s.si))
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
  }
  return out;
}

/** Rides from near `a` to near `b` (each end within radiusM), closest ends first. */
export function ridesBetween(
  net: RideNet,
  a: { lon: number; lat: number },
  b: { lon: number; lat: number },
  radiusM: number,
): Ride[] {
  const near = (p: { lon: number; lat: number }, s: RideStop) =>
    distM([p.lon, p.lat], [s.lon, s.lat]);
  return ridesStartingNear(net, a.lon, a.lat, radiusM)
    .filter((r) => near(b, r.to) <= radiusM)
    .sort(
      (x, y) =>
        near(a, x.from) + near(b, x.to) - (near(a, y.from) + near(b, y.to)) ||
        x.sections.length - y.sections.length,
    );
}

/**
 * Rides for the list "Bahnen in der Nähe": starting within radiusM of one of the points, only the
 * longest ride per lift group and direction (e.g. Firstbahn Grindelwald → First, not → Bort), both
 * directions, nearest first.
 */
export function ridesForList(
  net: RideNet,
  points: { lon: number; lat: number }[],
  radiusM: number,
  max = 8,
): { ride: Ride; distM: number }[] {
  const best = new Map<string, { ride: Ride; distM: number }>();
  for (const p of points)
    for (const r of ridesStartingNear(net, p.lon, p.lat, radiusM)) {
      const d = distM([p.lon, p.lat], [r.from.lon, r.from.lat]);
      // group: first section's lift group (name) + start station + vertical direction
      const dir = r.rise == null ? 0 : Math.sign(r.rise);
      const key = `${r.from.lon.toFixed(4)},${r.from.lat.toFixed(4)}:${r.name.split(",")[0]}:${dir}`;
      const prev = best.get(key);
      const span = Math.abs(r.rise ?? 0);
      if (
        !prev ||
        span > Math.abs(prev.ride.rise ?? 0) + 0.5 ||
        (Math.abs(span - Math.abs(prev.ride.rise ?? 0)) <= 0.5 && d < prev.distM)
      )
        best.set(key, { ride: r, distM: Math.min(d, prev?.distM ?? Infinity) });
    }
  return [...best.values()]
    .sort((a, b) => a.distM - b.distM || (b.ride.rise ?? 0) - (a.ride.rise ?? 0))
    .slice(0, max);
}

/** Ride from its id (stored routes); null if the lift data changed. */
export function rideById(net: RideNet, id: string): Ride | null {
  const sections: RideSection[] = [];
  for (const part of id.split("|")) {
    const m = /^(.+):(\d+)>(\d+)$/.exec(part);
    if (!m) return null;
    const l = net.lifts.get(m[1]);
    const from = Number(m[2]);
    const to = Number(m[3]);
    if (!l || !l.st[from] || !l.st[to] || from === to) return null;
    sections.push({ liftId: m[1], from, to });
  }
  return sections.length ? makeRide(net, sections) : null;
}

/** The same ride in the other direction (e.g. down again). */
export function reverseRide(net: RideNet, r: Ride): Ride {
  return makeRide(
    net,
    [...r.sections].reverse().map((s) => ({ liftId: s.liftId, from: s.to, to: s.from })),
  );
}

/* ---------- geometry ---------- */

function nearestOnLine(
  line: [number, number][],
  p: [number, number],
): { d: number; seg: number; t: number } {
  let best = { d: Infinity, seg: 0, t: 0 };
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_540;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = (line[i][0] - p[0]) * kx;
    const ay = (line[i][1] - p[1]) * ky;
    const bx = (line[i + 1][0] - p[0]) * kx;
    const by = (line[i + 1][1] - p[1]) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best.d) best = { d, seg: i, t };
  }
  return best;
}

const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [
  a[0] + t * (b[0] - a[0]),
  a[1] + t * (b[1] - a[1]),
];

/** the OSM line between two stations (the line closest to both, sliced, in riding order) */
export function sectionLine(net: RideNet, s: RideSection, tolM = 150): [number, number][] | null {
  const l = net.lifts.get(s.liftId);
  if (!l) return null;
  const a = l.st[s.from].c;
  const b = l.st[s.to].c;
  let best: {
    line: [number, number][];
    pa: ReturnType<typeof nearestOnLine>;
    pb: ReturnType<typeof nearestOnLine>;
  } | null = null;
  for (const line of net.lines.get(s.liftId) ?? []) {
    if (line.length < 2) continue;
    const pa = nearestOnLine(line, a);
    const pb = nearestOnLine(line, b);
    if (pa.d > tolM || pb.d > tolM) continue;
    if (!best || pa.d + pb.d < best.pa.d + best.pb.d) best = { line, pa, pb };
  }
  if (!best) return null;
  const { line, pa, pb } = best;
  const posA = pa.seg + pa.t;
  const posB = pb.seg + pb.t;
  const out: [number, number][] = [lerp(line[pa.seg], line[pa.seg + 1], pa.t)];
  if (posA <= posB) for (let i = pa.seg + 1; i <= pb.seg; i++) out.push(line[i]);
  else for (let i = pa.seg; i > pb.seg; i--) out.push(line[i]);
  out.push(lerp(line[pb.seg], line[pb.seg + 1], pb.t));
  return out;
}

/**
 * Drawing of a ride: the OSM lines between the stations. An aerial lift without a matching line
 * is drawn station to station (a cable runs straight between supports); rails without one are
 * left out rather than drawn straight.
 */
export function rideLine(net: RideNet, r: Ride): [number, number][][] {
  const out: [number, number][][] = [];
  for (const s of r.sections) {
    const line = sectionLine(net, s);
    const l = net.lifts.get(s.liftId)!;
    if (line) out.push(line);
    else if (l.k !== "funicular" && l.k !== "rack") out.push([l.st[s.from].c, l.st[s.to].c]);
  }
  return out;
}

/** OSM opening_hours of the lifts of a ride (verbatim, per lift; missing = not tagged) */
export function rideHours(net: RideNet, r: Ride): { name: string; oh: string | null }[] {
  const seen = new Set<string>();
  const out: { name: string; oh: string | null }[] = [];
  for (const s of r.sections) {
    if (seen.has(s.liftId)) continue;
    seen.add(s.liftId);
    const l = net.lifts.get(s.liftId)!;
    out.push({ name: liftName(l), oh: l.oh ?? null });
  }
  return out;
}

/** plain description: "Firstbahn: Grindelwald (Firstbahn) → First" */
export const rideLabel = (r: Ride): string => `${r.name}: ${r.from.name} → ${r.to.name}`;
