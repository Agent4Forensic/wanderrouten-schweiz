/**
 * Smart choice for point-to-point hikes ("Streckenwanderung"): which way to walk and – by car –
 * where to park. Only real data: the elevation profile (ascent each way), the stations at both
 * ends (OSM, ≤ ~600 m) and public car parks near both ends (OSM). The timetable check follows
 * in the planner for the chosen variant.
 *
 * Rules (shown to the user as reasons):
 * - Direction: walk the other way round when that saves at least 200 m of ascent – start up high
 *   (often by train, bus or cable car) and walk mostly downhill. Mentioned: more descent (knees).
 * - Parking: park where the walk ENDS and go to its start by train/bus in the morning – at the end
 *   of the day the car is waiting, there is no last connection to catch. Needs a car park near the
 *   end and stations at both ends; otherwise park at the start and return by train/bus.
 */
import type { Poi, Profile } from "../types";
import { cumulativeMinutes } from "./hikingtime";

export type ParkAt = "begin" | "finish";

export interface StrategyInput {
  oneWay: boolean;
  car: boolean;
  /** elevation profile in the signposted direction (start → end) */
  profile: Pick<Profile, "d" | "z">;
  ptStart: string | null;
  ptEnd: string | null;
  parkNearStart: boolean;
  parkNearEnd: boolean;
}

export interface Strategy {
  /** walk end → start */
  reverse: boolean;
  /** by car on a point-to-point hike: park at the beginning or at the finish of the walk */
  park: ParkAt | null;
  reasons: string[];
}

export const MIN_ASCENT_GAIN = 200;

export function climb(p: Pick<Profile, "z">): { up: number; down: number } {
  let up = 0;
  let down = 0;
  for (let i = 1; i < p.z.length; i++) {
    const dz = p.z[i] - p.z[i - 1];
    if (dz > 0) up += dz;
    else down -= dz;
  }
  return { up: Math.round(up), down: Math.round(down) };
}

const m = (n: number) => `${new Intl.NumberFormat("de-CH").format(n)} m`;

export function recommend(s: StrategyInput): Strategy {
  if (!s.oneWay) return { reverse: false, park: null, reasons: [] };
  const reasons: string[] = [];
  const { up, down } = climb(s.profile);
  const reverse = up - down >= MIN_ASCENT_GAIN;
  if (reverse)
    reasons.push(
      `Andersherum laufen: ${m(down)} statt ${m(up)} Aufstieg, dafür ${m(up)} bergab – Stöcke helfen den Knien.`,
    );
  else if (down - up >= MIN_ASCENT_GAIN)
    reasons.push(`Diese Richtung geht überwiegend bergab (${m(up)} hinauf, ${m(down)} hinunter).`);
  let park: ParkAt | null = null;
  if (s.car) {
    // in walking direction
    const parkAtFinish = reverse ? s.parkNearStart : s.parkNearEnd;
    const parkAtBegin = reverse ? s.parkNearEnd : s.parkNearStart;
    const stations = !!s.ptStart && !!s.ptEnd && s.ptStart !== s.ptEnd;
    if (stations && parkAtFinish) {
      park = "finish";
      reasons.push(
        "Am Ziel parken und morgens mit Bus oder Bahn zum Start: Nach der Wanderung wartet das Auto – keine letzte Verbindung, die man verpassen kann.",
      );
    } else if (stations) {
      park = "begin";
      reasons.push(
        parkAtBegin
          ? "Am Start parken und vom Ziel mit Bus oder Bahn zurück zum Auto (am Ziel ist kein öffentlicher Parkplatz erfasst)."
          : "Kein öffentlicher Parkplatz an Start oder Ziel erfasst – Parkmöglichkeit vor Ort prüfen; zurück zum Auto mit Bus oder Bahn.",
      );
    } else {
      park = "begin";
      reasons.push(
        "Keine Haltestelle an beiden Enden bekannt – mit dem Auto ist diese Streckenwanderung schwierig; besser mit Bus und Bahn anreisen.",
      );
    }
  }
  return { reverse, park, reasons };
}

/** The walk the other way round: same samples, distances measured from the new start. */
export function reverseProfile<T extends Pick<Profile, "d" | "z" | "lon" | "lat">>(p: T): T {
  const L = p.d[p.d.length - 1] ?? 0;
  return {
    ...p,
    d: [...p.d].reverse().map((d) => L - d),
    z: [...p.z].reverse(),
    lon: [...(p.lon ?? [])].reverse(),
    lat: [...(p.lat ?? [])].reverse(),
  };
}

/** POIs with their position measured from the other end. */
export function reversePois(pois: Poi[], lengthKm: number): Poi[] {
  return pois
    .map((p) => ({ ...p, km: Math.max(0, Math.round((lengthKm - p.km) * 100) / 100) }))
    .sort((a, b) => a.km - b.km);
}

/**
 * Walking minutes the other way round: the formula ratio applied to the route's walking time, so
 * both directions use the same basis (null when the route has no walking time).
 */
export function reverseMinutes(
  p: Pick<Profile, "d" | "z">,
  forwardMin: number | null,
): number | null {
  if (forwardMin == null) return null;
  const fwd = cumulativeMinutes(p.d, p.z);
  const rev = reverseProfile({ ...p, lon: [], lat: [] });
  const back = cumulativeMinutes(rev.d, rev.z);
  const a = fwd[fwd.length - 1];
  const b = back[back.length - 1];
  return a > 0 ? (forwardMin * b) / a : null;
}
