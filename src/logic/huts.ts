/**
 * Huts, inns and restaurants (data/huts.json, pipeline/huts.py, DECISIONS Nr. 103): where can I
 * sleep, where do I get food, and which house is just a house. Pure logic: categories, the texts
 * for "Übernachten" / "Essen", the state on the planned day and which base-map building belongs
 * to a place. Nothing is guessed: what the OSM tags do not say stays "ungeprüft".
 */
import type { Poi } from "../types";
import { dateLabel, poiHours, type HoursState } from "./poihours";
import { outOfSeason, parseOpeningHours, spansOn, type ParsedHours } from "./openinghours";

/** stay = sleep and eat, food = food only, bare = unstaffed hut / bivouac (no food, no staff) */
export type HutCat = "stay" | "food" | "bare";

/** food as the tags say; "hut" = staffed mountain hut (OSM definition), no explicit food tag */
export type FoodTag = "yes" | "no" | "hut" | "breakfast" | "unknown";

export interface HutRec {
  id: string;
  x: number;
  y: number;
  c: HutCat;
  /** OSM type: alpine_hut, hotel, guest_house, hostel, wilderness_hut, basic_hut, restaurant, … */
  t: string;
  n?: string;
  /** OSM ele */
  e?: number;
  /** height of the hiking network next to it (no OSM ele; ≤ 60 m away) */
  ez?: number;
  cap?: number;
  win?: number;
  f: FoodTag;
  oh?: string;
  ohk?: string;
  s?: string;
  cd?: string;
  w?: string;
  rw?: string;
  p?: string;
  res?: string;
  priv?: 1;
  fee?: string;
  op?: string;
}

export interface HutsData {
  version: number;
  osm_timestamp?: string;
  attribution?: string;
  huts: HutRec[];
}

export function isHutsData(d: unknown): d is HutsData {
  const o = d as HutsData | null;
  return (
    !!o &&
    typeof o === "object" &&
    o.version === 1 &&
    Array.isArray(o.huts) &&
    o.huts.every(
      (h) =>
        typeof h.x === "number" &&
        typeof h.y === "number" &&
        (h.c === "stay" || h.c === "food" || h.c === "bare"),
    )
  );
}

export const CAT_LABEL: Record<HutCat, string> = {
  stay: "Übernachten und Essen",
  food: "Nur Essen",
  bare: "Unbewartet – kein Essen, kein Personal",
};

const TYPE_LABEL: Record<string, string> = {
  alpine_hut: "Bewartete Berghütte",
  hotel: "Hotel / Berggasthaus",
  guest_house: "Gasthaus, Pension",
  hostel: "Herberge, Lager",
  wilderness_hut: "Unbewartete Hütte, Biwak",
  basic_hut: "Biwak, Schutzhütte",
  restaurant: "Restaurant",
  cafe: "Café",
  biergarten: "Gartenwirtschaft",
  fast_food: "Imbiss, Kiosk",
};
export const typeLabel = (r: HutRec): string => TYPE_LABEL[r.t] ?? CAT_LABEL[r.c];

/** marks when to show a place: staffed huts far out, bivouacs a bit later, the rest close up */
export function hutGroup(r: HutRec): 1 | 2 | 3 | 4 {
  if (r.t === "alpine_hut") return 1;
  if (r.c === "bare") return 2;
  const ele = r.e ?? r.ez ?? 0;
  return ele >= 1200 ? 3 : 4;
}
export const GROUP_MINZOOM: Record<1 | 2 | 3 | 4, number> = { 1: 10, 2: 11, 3: 12, 4: 13 };

export interface Answer {
  /** yes / no / unknown → the badge colour */
  v: "yes" | "no" | "unknown";
  text: string;
}

/** "Übernachten": from the category and the tags; places to sleep if tagged */
export function stayAnswer(r: HutRec): Answer {
  const beds = r.cap ? ` – ${r.cap} Plätze` : "";
  const winter = r.win ? `, Winterraum ${r.win} Plätze` : "";
  if (r.priv) return { v: "no", text: "nicht öffentlich (privat laut OSM)" };
  if (r.c === "stay") return { v: "yes", text: `ja${beds}${winter}` };
  if (r.c === "bare")
    return { v: "yes", text: `einfach, ohne Hüttenwart${beds}${winter} – Schlafsack mitnehmen` };
  return { v: "no", text: "nein – keine Unterkunft erfasst" };
}

/** "Essen": only what the tags say; a staffed hut serves meals while it is staffed */
export function foodAnswer(r: HutRec): Answer {
  switch (r.f) {
    case "yes":
      return { v: "yes", text: r.c === "food" ? `ja (${typeLabel(r)})` : "ja" };
    case "hut":
      return { v: "yes", text: "ja, während die Hütte bewartet ist" };
    case "breakfast":
      return { v: "unknown", text: "Frühstück; übriges Essen ungeprüft" };
    case "no":
      return {
        v: "no",
        text: r.c === "bare" ? "nein – kein Personal, Proviant mitnehmen" : "nein (laut OSM)",
      };
    default:
      return { v: "unknown", text: "ungeprüft – beim Betrieb nachfragen" };
  }
}

/** height text: OSM ele, else the network next to it (marked "ca."), else null */
export function heightText(r: HutRec): string | null {
  const nf = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
  if (r.e != null) return `${nf.format(r.e)} m ü. M.`;
  if (r.ez != null) return `ca. ${nf.format(r.ez)} m ü. M. (Höhe des Wegs daneben)`;
  return null;
}

/** the record as a POI, so the opening-hours code of the route list can read it */
export function asPoi(r: HutRec): Poi {
  const tags: Record<string, string> = {};
  if (r.oh) tags.opening_hours = r.oh;
  if (r.ohk) tags["opening_hours:kitchen"] = r.ohk;
  if (r.s) tags.seasonal = r.s;
  if (r.cd) tags["check_date:opening_hours"] = r.cd;
  if (r.w) tags.website = r.w;
  if (r.p) tags.phone = r.p;
  return {
    kind: r.c === "food" ? "food" : "hut",
    name: r.n ?? null,
    lon: r.x,
    lat: r.y,
    dist_to_track_m: 0,
    km: 0,
    osm: osmUrl(r),
    tags,
  };
}

/**
 * Huts and restaurants along a line (own route, break suggestions of the day plan, Nr. 111): places
 * of data/huts.json within `maxM` of a profile sample, as POIs with km and distance. Unstaffed huts
 * (no food, no staff) are left out – no place for a lunch break.
 */
export function hutsAlong(
  recs: readonly HutRec[],
  prof: { d: number[]; lon: number[]; lat: number[] },
  maxM = 250,
): Poi[] {
  const n = Math.min(prof.d.length, prof.lon.length, prof.lat.length);
  if (n < 2) return [];
  let w = Infinity;
  let e = -Infinity;
  let s = Infinity;
  let no = -Infinity;
  for (let i = 0; i < n; i++) {
    w = Math.min(w, prof.lon[i]);
    e = Math.max(e, prof.lon[i]);
    s = Math.min(s, prof.lat[i]);
    no = Math.max(no, prof.lat[i]);
  }
  const ky = 111_195;
  const kx = ky * Math.cos((((s + no) / 2) * Math.PI) / 180);
  const pad = maxM / ky;
  const padX = maxM / kx;
  const out: Poi[] = [];
  for (const r of recs) {
    if (r.c === "bare" || r.priv) continue;
    if (r.x < w - padX || r.x > e + padX || r.y < s - pad || r.y > no + pad) continue;
    let best = Infinity;
    let bi = -1;
    for (let i = 0; i < n; i++) {
      const dx = (prof.lon[i] - r.x) * kx;
      const dy = (prof.lat[i] - r.y) * ky;
      const d2 = dx * dx + dy * dy;
      if (d2 < best) {
        best = d2;
        bi = i;
      }
    }
    const dist = Math.sqrt(best);
    if (bi < 0 || dist > maxM) continue;
    out.push({ ...asPoi(r), km: prof.d[bi] / 1000, dist_to_track_m: Math.round(dist) });
  }
  return out.sort((a, b) => a.km - b.km);
}

export function osmUrl(r: HutRec): string {
  const typ = r.id.startsWith("w") ? "way" : "node";
  return `https://www.openstreetmap.org/${typ}/${r.id.slice(1)}`;
}

/** "n123" / "w456" from an OSM URL of a route POI (…/node/123, …/way/456); null otherwise */
export function hutIdOfOsm(url: string | null | undefined): string | null {
  const m = /openstreetmap\.org\/(node|way)\/(\d+)/.exec(url ?? "");
  return m ? `${m[1] === "way" ? "w" : "n"}${m[2]}` : null;
}

/** category of a route POI in the map's terms (DECISIONS Nr. 103/111) and the matching record */
export interface PoiHut {
  /** null = hut whose kind is not known (not in data/huts.json) */
  cat: HutCat | null;
  rec: HutRec | null;
}

/**
 * Same categories as the map for the huts and restaurants of a route's "Unterwegs" list: the
 * record of data/huts.json with the same OSM object decides. Without one: a restaurant/café
 * (route POI "food" = OSM amenity restaurant/cafe/biergarten) is "Nur Essen"; a hut stays
 * "Art ungeprüft". Other POI kinds: null.
 */
export function poiHut(p: Poi, byId: ReadonlyMap<string, HutRec> | null): PoiHut | null {
  if (p.kind !== "hut" && p.kind !== "food") return null;
  const id = hutIdOfOsm(p.osm);
  const rec = (id && byId?.get(id)) || null;
  if (rec) return { cat: rec.c, rec };
  return { cat: p.kind === "food" ? "food" : null, rec: null };
}

/** "Übernachten" / "Essen" of a route POI without a record of data/huts.json */
export function poiStayFood(p: Poi): { stay: Answer; food: Answer } {
  if (p.kind === "food")
    return {
      stay: { v: "unknown", text: "ungeprüft" },
      food: { v: "yes", text: "ja (Restaurant, Café oder Gartenwirtschaft laut OSM)" },
    };
  return {
    stay: { v: "unknown", text: "ungeprüft – Art der Hütte nicht erfasst" },
    food: { v: "unknown", text: "ungeprüft – beim Betrieb nachfragen" },
  };
}

/** map state on a day: closed (whole day, per opening hours), open, or unchecked (no / unread hours) */
export type DayState = "open" | "closed" | "unchecked";

export function dayState(r: HutRec, isoDay: string): DayState {
  if (!r.oh) return "unchecked";
  const st: HoursState = poiHours(asPoi(r), isoDay).state;
  if (st === "closed") return "closed";
  if (st === "open" || st === "partial") return "open";
  const d = dayOnlyHours(r.oh);
  if (d) return spansOn(d, isoDay).length ? "open" : "closed";
  return "unchecked";
}

const MON3 = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const DATE_PART = `${MON3}(?: ?\\d{1,2})?(?: ?- ?${MON3}(?: ?\\d{1,2})?| ?- ?\\d{1,2})?`;
const WD_PART = "(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?";
const DAY_ONLY_RULE = new RegExp(
  `^(?:${DATE_PART}(?: ?, ?${DATE_PART})*)?:? ?(?:${WD_PART}(?:,${WD_PART})*)?$`,
);

/**
 * Hut seasons without times ("Jun-Sep", "Jun 15-Oct 15", "May 01-Jul 15 Sa-Su; Jul 16-Sep 30"):
 * the shared parser refuses them (times unknown). Here only the days count: which days the place
 * is open; the times stay "nicht angegeben". null = not of this form.
 */
export function dayOnlyHours(oh: string): ParsedHours | null {
  const rules = oh
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!rules.length || !rules.every((x) => DAY_ONLY_RULE.test(x))) return null;
  return parseOpeningHours(rules.map((x) => `${x.replace(/:$/, "")} 00:00-24:00`).join("; "));
}

/** text for a day-only season on `isoDay`, e.g. "Sa 17.7. offen (Saison Jun–Sep), Zeiten nicht angegeben" */
export function dayOnlyText(oh: string, isoDay: string): { open: boolean; text: string } | null {
  const p = dayOnlyHours(oh);
  if (!p) return null;
  const open = spansOn(p, isoDay).length > 0;
  const season = p.season ? ` (Saison ${p.season})` : "";
  const text = open
    ? `${dateLabel(isoDay)} offen${season}, Tageszeiten nicht angegeben`
    : outOfSeason(p, isoDay)
      ? `${dateLabel(isoDay)} geschlossen – ausserhalb der Saison${season}`
      : `${dateLabel(isoDay)} geschlossen (Ruhetag laut OSM)`;
  return { open, text };
}

/* ---------- which base-map building belongs to a place ---------- */

/** distance limit from the point to the nearest building wall (m) */
export const BUILDING_NEAR_M = 15;
/** the second-nearest building must be at least this much farther, else "unsure" */
export const BUILDING_GAP_M = 8;

type Ring = [number, number][];

function toLocal(lon: number, lat: number, lat0: number): [number, number] {
  return [lon * 111_320 * Math.cos((lat0 * Math.PI) / 180), lat * 110_540];
}

function inRing(p: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi)
      inside = !inside;
  }
  return inside;
}

function distToRing(p: [number, number], ring: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

/**
 * Index of the building (outer rings in lon/lat) that belongs to the point, or null when unsure:
 * the point lies in exactly one building; or no building contains it and the nearest wall is at most
 * {@link BUILDING_NEAR_M} away while every other building is at least {@link BUILDING_GAP_M}
 * farther.
 */
export function matchBuilding(pt: [number, number], buildings: Ring[]): number | null {
  if (!buildings.length) return null;
  const lat0 = pt[1];
  const p = toLocal(pt[0], pt[1], lat0);
  const local = buildings.map((r) => r.map(([x, y]) => toLocal(x, y, lat0)));
  const inside = local.map((r, i) => (inRing(p, r) ? i : -1)).filter((i) => i >= 0);
  if (inside.length === 1) return inside[0];
  if (inside.length > 1) return null;
  const d = local.map((r, i) => ({ i, d: distToRing(p, r) })).sort((a, b) => a.d - b.d);
  if (d[0].d > BUILDING_NEAR_M) return null;
  if (d.length > 1 && d[1].d - d[0].d < BUILDING_GAP_M) return null;
  return d[0].i;
}

/** a ring pushed out from its centre by `m` metres (the highlight sits just outside the walls) */
export function growRing(ring: Ring, m: number): Ring {
  if (ring.length < 3) return ring;
  const lat0 = ring[0][1];
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  const n =
    ring.length - (ring[0][0] === ring.at(-1)?.[0] && ring[0][1] === ring.at(-1)?.[1] ? 1 : 0);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += ring[i][0];
    cy += ring[i][1];
  }
  cx /= n;
  cy /= n;
  return ring.map(([x, y]) => {
    const dx = (x - cx) * kx;
    const dy = (y - cy) * ky;
    const l = Math.hypot(dx, dy) || 1;
    return [x + ((dx / l) * m) / kx, y + ((dy / l) * m) / ky] as [number, number];
  });
}
