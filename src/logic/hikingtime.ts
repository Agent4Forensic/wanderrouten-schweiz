/**
 * Walking time along the profile with the Swiss hiking-time formula (SchweizMobil/Schweizer
 * Wanderwege; same coefficients and 20 m segments as pipeline/duration.py, DECISIONS Nr. 109),
 * used for the own routes, the hour marks and the day plan. No breaks included.
 */
const C = [
  14.271, 3.6991, 2.5922, -1.4384, 0.32105, 0.81542, -0.090261, -0.20757, 0.010192, 0.028588,
  -0.00057466, -0.0021842, 1.5176e-5, 8.6894e-5, -1.3584e-7, -1.4026e-6,
];
export const SEGMENT_M = 20;

export function minutesPerKm(s: number): number {
  if (s > -4 && s < 4) return C.reduce((a, c, i) => a + c * s ** i, 0);
  return s > 0 ? 17 * s : -9 * s;
}

/** cumulative walking minutes at each profile sample */
export function cumulativeMinutes(d: number[], z: number[]): number[] {
  const out = new Array<number>(d.length).fill(0);
  let i0 = 0;
  let total = 0;
  for (let i = 1; i < d.length; i++) {
    const last = i === d.length - 1;
    if (d[i] - d[i0] >= SEGMENT_M || last) {
      const dd = d[i] - d[i0];
      const seg = dd > 0 ? (dd / 1000) * minutesPerKm(((z[i] - z[i0]) * 10) / dd) : 0;
      // spread the segment's time over its samples
      for (let k = i0 + 1; k <= i; k++) out[k] = total + (seg * (d[k] - d[i0])) / (dd || 1);
      total += seg;
      i0 = i;
    }
  }
  return out;
}

export interface HourMark {
  hours: number;
  lon: number;
  lat: number;
}

/** Points where the walking time passes each full hour (1 h, 2 h, …; every 30 min if short). */
export function hourMarks(p: {
  d: number[];
  z: number[];
  lon: number[];
  lat: number[];
}): HourMark[] {
  if (p.d.length < 2) return [];
  const cum = cumulativeMinutes(p.d, p.z);
  const total = cum[cum.length - 1];
  const step = total < 150 ? 30 : 60;
  const marks: HourMark[] = [];
  let next = step;
  for (let i = 1; i < cum.length && next < total - 10; i++) {
    while (cum[i] >= next && next < total - 10) {
      const f = (next - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      marks.push({
        hours: next / 60,
        lon: p.lon[i - 1] + (p.lon[i] - p.lon[i - 1]) * f,
        lat: p.lat[i - 1] + (p.lat[i] - p.lat[i - 1]) * f,
      });
      next += step;
    }
  }
  return marks;
}
