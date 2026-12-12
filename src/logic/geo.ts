import type { Route } from "../types";
import { START_CITIES } from "./cities";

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

/** Air-line km from a START_CITIES entry to route.start; null if unknown. */
export function distanceFromCity(route: Route, cityId: string | null): number | null {
  if (!cityId || !route.start) return null;
  const c = START_CITIES.find((x) => x.id === cityId);
  if (!c) return null;
  return haversineKm(c.lat, c.lon, route.start.lat, route.start.lon);
}
