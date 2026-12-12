import type { Route } from "../types";

const R_EARTH_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance (km) between two WGS84 points. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * WGS84 → LV95 (EPSG:2056) with swisstopo's approximate formulas ("Näherungsformeln",
 * accuracy about 1 m inside Switzerland). Source: swisstopo, "Näherungslösungen für die
 * direkte Transformation CH1903+ ⇔ WGS84".
 */
export function wgs84ToLv95(lat: number, lon: number): { E: number; N: number } {
  const phi = (lat * 3600 - 169028.66) / 10000;
  const lam = (lon * 3600 - 26782.5) / 10000;
  const E =
    2600072.37 + 211455.93 * lam - 10938.51 * lam * phi - 0.36 * lam * phi ** 2 - 44.54 * lam ** 3;
  const N =
    1200147.07 +
    308807.95 * phi +
    3745.25 * lam ** 2 +
    76.63 * phi ** 2 -
    194.56 * lam ** 2 * phi +
    119.79 * phi ** 3;
  return { E, N };
}

/** 2600000.4 → "2'600'000" (Swiss coordinate style, ASCII apostrophe). */
export function fmtLv95(v: number): string {
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
}

/** Air-line km from a place to route.start; null if either is unknown. */
export function distanceFromPlace(
  route: Route,
  place: { lat: number; lon: number } | null,
): number | null {
  if (!place || !route.start) return null;
  return haversineKm(place.lat, place.lon, route.start.lat, route.start.lon);
}

/** Geodesic circle (destination-point formula) as a closed [lon, lat] ring. */
export function circleRing(
  lat: number,
  lon: number,
  radiusKm: number,
  steps = 96,
): [number, number][] {
  const d = radiusKm / R_EARTH_KM;
  const p1 = rad(lat);
  const l1 = rad(lon);
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const brg = (2 * Math.PI * (i % steps)) / steps;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg));
    const l2 =
      l1 +
      Math.atan2(
        Math.sin(brg) * Math.sin(d) * Math.cos(p1),
        Math.cos(d) - Math.sin(p1) * Math.sin(p2),
      );
    ring.push([(l2 * 180) / Math.PI, (p2 * 180) / Math.PI]);
  }
  return ring;
}

/** map.geo.admin.ch link centred on a WGS84 point (format as pipeline/links.py). */
export function mapGeoAdminUrl(lat: number, lon: number, zoom = 8): string {
  const { E, N } = wgs84ToLv95(lat, lon);
  return (
    "https://map.geo.admin.ch/#/map?lang=de" +
    `&center=${Math.round(E)},${Math.round(N)}&z=${zoom}` +
    "&layers=ch.swisstopo.swisstlm3d-wanderwege&bgLayer=ch.swisstopo.pixelkarte-farbe"
  );
}
