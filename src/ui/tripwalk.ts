import { call } from "../ownroute/client";
import {
  airDistance,
  airWalk,
  countsAsWalk,
  networkWalk,
  SNAP_M,
  type StopWalk,
} from "../logic/access";

/**
 * Walk between a stop and a trailhead for the day plan: path over the local hiking network (routing
 * worker of "Eigene Route"); not connected, worker/tiles unavailable or too slow → straight line,
 * labelled as an estimate. Answers are kept for the session (the plan is recomputed on every switch).
 */
const cache = new Map<string, StopWalk | null>();
const TIMEOUT_MS = 6000;

type P = { lon: number; lat: number };

async function viaNetwork(a: P, b: P, airM: number): Promise<StopWalk | null> {
  const [sa, sb] = await Promise.all([
    call({ type: "snap", lon: a.lon, lat: a.lat, maxM: SNAP_M }),
    call({ type: "snap", lon: b.lon, lat: b.lat, maxM: SNAP_M }),
  ]);
  if (!sa || !sb) return null;
  const res = await call({ type: "route", from: sa, to: sb, opts: {} });
  if (!res.ok) return null;
  return networkWalk(res.leg.coords, sa.dist + sb.dist, airM);
}

/** null = too short (< 50 m) to count */
export async function stopWalk(a: P, b: P): Promise<StopWalk | null> {
  const key = [a.lon, a.lat, b.lon, b.lat].map((x) => x.toFixed(5)).join(",");
  if (cache.has(key)) return cache.get(key)!;
  const airM = airDistance(a, b);
  let w: StopWalk | null = null;
  // very short: no network search needed – nothing to show either way
  if (airM >= 20) {
    try {
      w = await Promise.race([
        viaNetwork(a, b, airM),
        new Promise<null>((r) => setTimeout(() => r(null), TIMEOUT_MS)),
      ]);
    } catch {
      w = null;
    }
    w ??= airWalk(airM);
  }
  const out = countsAsWalk(w) ? w : null;
  cache.set(key, out);
  return out;
}
