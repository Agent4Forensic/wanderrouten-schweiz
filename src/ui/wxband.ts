/**
 * Weather per section of the planned hike, shared between the day planner (writer), the elevation
 * profile (coloured band) and – optionally – the map (ui/weathermap.ts). Kilometres are in the
 * profile's direction (as signposted); `coords` is the section's track for the map.
 */
export type BandLevel = 0 | 1 | 2 | null;

export interface BandSeg {
  fromKm: number;
  toKm: number;
  level: BandLevel;
  /** short text, e.g. "km 2,5–5,0 · 10:15–11:05: Gewitterrisiko ab 14 Uhr" */
  label: string;
  coords: [number, number][];
}

export interface WxBand {
  routeId: string;
  segs: BandSeg[];
}

let band: WxBand | null = null;
const listeners = new Set<(b: WxBand | null) => void>();

export function setWxBand(b: WxBand | null): void {
  band = b;
  listeners.forEach((l) => l(band));
}

export const getWxBand = (): WxBand | null => band;

/** Called now and on every change; returns the unsubscribe function. */
export function onWxBand(fn: (b: WxBand | null) => void): () => void {
  listeners.add(fn);
  fn(band);
  return () => listeners.delete(fn);
}

/** colours of the levels (green / amber / red; grey = no forecast), as in the day picker */
export const LEVEL_COLOR = {
  0: "#2f8f4e",
  1: "#d89b1d",
  2: "#b93a32",
  none: "#9a9a90",
} as const;

export const levelColor = (l: BandLevel): string => (l == null ? LEVEL_COLOR.none : LEVEL_COLOR[l]);
