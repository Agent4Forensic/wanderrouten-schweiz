/**
 * Weather for a route from Open-Meteo (free, no key, CC BY 4.0; forecast models incl. MeteoSwiss
 * ICON-CH). Fetched only when a route is opened, for its highest point at that height.
 * The day rating is our own rule of thumb for planning, not an official warning.
 */
export interface WeatherDay {
  date: string; // YYYY-MM-DD
  code: number;
  tMax: number | null;
  tMin: number | null;
  precipMm: number | null;
  precipProb: number | null;
  gustKmh: number | null;
  sunH: number | null;
  /** local time "HH:MM" */
  sunset: string | null;
}
export interface WeatherNow {
  temp: number | null;
  code: number;
  windKmh: number | null;
}
export interface Weather {
  elevation: number | null;
  now: WeatherNow | null;
  days: WeatherDay[];
}
export type DayRating = "good" | "fair" | "poor";

const API = "https://api.open-meteo.com/v1/forecast";

export function weatherUrl(lat: number, lon: number, elevation: number | null): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: "temperature_2m,weather_code,wind_speed_10m",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunshine_duration,sunset",
    timezone: "Europe/Zurich",
    forecast_days: "7",
  });
  if (elevation != null) q.set("elevation", String(Math.round(elevation)));
  return `${API}?${q}`;
}

interface OmResponse {
  elevation?: number;
  current?: { temperature_2m?: number; weather_code?: number; wind_speed_10m?: number };
  daily?: {
    time?: string[];
    weather_code?: (number | null)[];
    temperature_2m_max?: (number | null)[];
    temperature_2m_min?: (number | null)[];
    precipitation_sum?: (number | null)[];
    precipitation_probability_max?: (number | null)[];
    wind_gusts_10m_max?: (number | null)[];
    sunshine_duration?: (number | null)[];
    sunset?: (string | null)[];
  };
}

export function parseWeather(j: OmResponse): Weather {
  const d = j.daily ?? {};
  const at = <T>(a: (T | null)[] | undefined, i: number): T | null => a?.[i] ?? null;
  return {
    elevation: j.elevation ?? null,
    now: j.current
      ? {
          temp: j.current.temperature_2m ?? null,
          code: j.current.weather_code ?? -1,
          windKmh: j.current.wind_speed_10m ?? null,
        }
      : null,
    days: (d.time ?? []).map((date, i) => {
      const sun = at(d.sunshine_duration, i);
      return {
        date,
        code: at(d.weather_code, i) ?? -1,
        tMax: at(d.temperature_2m_max, i),
        tMin: at(d.temperature_2m_min, i),
        precipMm: at(d.precipitation_sum, i),
        precipProb: at(d.precipitation_probability_max, i),
        gustKmh: at(d.wind_gusts_10m_max, i),
        sunH: sun == null ? null : sun / 3600,
        sunset: at(d.sunset, i)?.slice(11, 16) ?? null,
      };
    }),
  };
}

const THUNDER = (c: number) => c >= 95;
const SNOW = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;

/**
 * Rule of thumb for hiking:
 * - good: little rain (≤ 30 % and < 1 mm), gusts < 50 km/h, no thunderstorm/snow
 * - poor: thunderstorm, snowfall, ≥ 5 mm rain, rain ≥ 70 % or gusts ≥ 70 km/h
 * - fair: everything in between
 */
export function rateDay(d: WeatherDay): DayRating {
  const prob = d.precipProb ?? 0;
  const mm = d.precipMm ?? 0;
  const gust = d.gustKmh ?? 0;
  if (THUNDER(d.code) || SNOW(d.code) || mm >= 5 || prob >= 70 || gust >= 70) return "poor";
  if (prob <= 30 && mm < 1 && gust < 50) return "good";
  return "fair";
}

/**
 * Index of the first good day (else the first fair day, else the first possible day).
 * `fromIndex` skips days that are over for a hike (today after late morning).
 */
export function bestDay(days: WeatherDay[], fromIndex = 0): number {
  const ok = (r: DayRating) => days.findIndex((d, i) => i >= fromIndex && rateDay(d) === r);
  const good = ok("good");
  if (good >= 0) return good;
  const fair = ok("fair");
  return fair >= 0 ? fair : Math.min(fromIndex, Math.max(0, days.length - 1));
}

/** latest sensible start of a day hike today */
export const LATEST_START = "11:00";

/** WMO weather code in plain German */
export function weatherText(code: number): string {
  if (code === 0) return "sonnig";
  if (code === 1) return "meist sonnig";
  if (code === 2) return "teils bewölkt";
  if (code === 3) return "bedeckt";
  if (code === 45 || code === 48) return "Nebel";
  if (code >= 51 && code <= 57) return "Nieselregen";
  if (code >= 61 && code <= 67) return "Regen";
  if (code >= 71 && code <= 77) return "Schnee";
  if (code >= 80 && code <= 82) return "Regenschauer";
  if (code === 85 || code === 86) return "Schneeschauer";
  if (code >= 95) return "Gewitter";
  return "unbekannt";
}

const cache = new Map<string, { at: number; data: Promise<Weather> }>();
const TTL_MS = 30 * 60 * 1000;

export function loadWeather(lat: number, lon: number, elevation: number | null): Promise<Weather> {
  const url = weatherUrl(lat, lon, elevation);
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const data = fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`Wetter ${r.status}`);
      return r.json() as Promise<OmResponse>;
    })
    .then(parseWeather);
  data.catch(() => cache.delete(url));
  cache.set(url, { at: Date.now(), data });
  return data;
}
