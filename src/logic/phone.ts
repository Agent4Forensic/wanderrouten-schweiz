/**
 * Links that hand a route over to a phone's navigation app. Built only from real data: the route's
 * start/end points and its track. No server involved – the link travels by QR code or share sheet.
 *
 * Map apps calculate their own path between points; they do not follow the hiking track. So:
 * - "to the start" (car, public transport, on foot) is exact – that is what the apps do best;
 * - the hiking route itself goes to hiking apps as GPX (exact track);
 * - Google Maps "along the route" passes through a few track points and is labelled as approximation.
 */

export type Travel = "transit" | "driving" | "walking";
export type LonLat = [number, number];

const f = (n: number) => n.toFixed(5);

/** Google Maps universal link (opens the app on iPhone and Android when installed, else the web). */
export function googleToStart(lat: number, lon: number, mode: Travel): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${f(lat)},${f(lon)}&travelmode=${mode}`;
}

/** Apple Maps link (opens Apple Karten on iPhone; dirflg r = ÖV, d = Auto, w = zu Fuss). */
export function appleToStart(lat: number, lon: number, mode: Travel, label?: string): string {
  const flag = mode === "transit" ? "r" : mode === "driving" ? "d" : "w";
  const q = label ? `&q=${encodeURIComponent(label)}` : "";
  return `https://maps.apple.com/?daddr=${f(lat)},${f(lon)}&dirflg=${flag}${q}`;
}

/**
 * Points of a track at evenly spaced distance shares (e.g. 0.25, 0.5, 0.75), by walked length –
 * real track points, no interpolation.
 */
export function pointsAlong(coords: LonLat[], shares: number[]): LonLat[] {
  if (coords.length < 2) return [];
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1];
    const [x1, y1] = coords[i];
    const kx = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    cum.push(cum[i - 1] + Math.hypot((x1 - x0) * kx, y1 - y0));
  }
  const total = cum[cum.length - 1];
  return shares.map((s) => {
    const target = s * total;
    let i = cum.findIndex((c) => c >= target);
    if (i < 0) i = coords.length - 1;
    return coords[i];
  });
}

/**
 * Google Maps walking directions from start to end through 3 track points (on phones Google accepts
 * at most 3 waypoints in a link). Approximation: Google picks its own paths between the points.
 */
export function googleAlongRoute(coords: LonLat[]): string | null {
  if (coords.length < 2) return null;
  const [sx, sy] = coords[0];
  const [ex, ey] = coords[coords.length - 1];
  const wps = pointsAlong(coords, [0.25, 0.5, 0.75])
    .map(([x, y]) => `${f(y)},${f(x)}`)
    .join("|");
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${f(sy)},${f(sx)}` +
    `&destination=${f(ey)},${f(ex)}&waypoints=${encodeURIComponent(wps)}&travelmode=walking`
  );
}
