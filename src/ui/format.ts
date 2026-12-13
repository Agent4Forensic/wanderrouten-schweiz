const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

/** Swiss style: "1'234" – some engines' ICU data use the typographic "’", normalised here. */
const swiss = (s: string): string => s.replace(/[\u2019\u00a0\u202f]/g, "'");

/** "12.4 km", "1'234.5 km" (de-CH: "." decimals, "'" thousands). */
export const fmtKm = (km: number | null): string =>
  km == null ? "–" : `${swiss(nf1.format(km))} km`;
export const fmtM = (m: number | null): string => (m == null ? "–" : `${swiss(nf0.format(m))} m`);
/** Integer in Swiss style ("1'234"). */
export const fmtInt = (n: number): string => swiss(nf0.format(n));

/** Signpost minutes (Handbuch Signalisation Wanderwege 2013, §2.1.3): rounded to 5 min; from
 * 3 h on, x h 05 min and x h 55 min become the full hour. Same as pipeline/duration.py. */
export function signpostMinutes(h: number): number {
  let m = Math.round((h * 60) / 5) * 5;
  if (m >= 180 && (m % 60 === 5 || m % 60 === 55)) m = Math.round(m / 60) * 60;
  return m;
}

/** 4.5 → "4 h 30 min", 0.75 → "45 min"; rounded like signposts (signpostMinutes). */
export function fmtDuration(h: number | null): string {
  if (h == null) return "–";
  const total = Math.max(5, signpostMinutes(h));
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  if (!hh) return `${mm} min`;
  return mm ? `${hh} h ${String(mm).padStart(2, "0")} min` : `${hh} h`;
}

export const MONTHS = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
];

export const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
