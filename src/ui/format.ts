const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

/** "12,4 km" style (de-CH uses "." decimals, "’" thousands). */
export const fmtKm = (km: number | null): string => (km == null ? "–" : `${nf1.format(km)} km`);
export const fmtM = (m: number | null): string => (m == null ? "–" : `${nf0.format(m)} m`);

/** 4.5 → "4 h 30 min", 0.75 → "45 min"; rounded to 5 minutes like signposts. */
export function fmtDuration(h: number | null): string {
  if (h == null) return "–";
  const total = Math.max(5, Math.round((h * 60) / 5) * 5);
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
