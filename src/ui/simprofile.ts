/**
 * Small elevation profile in the controls of the Wandersimulator (DECISIONS Nr. 111): the large
 * profile is hidden while walking, so the bar shows the route's heights with the current position
 * – the part already walked darker, a line where the walker is. A click jumps there. Drawn in
 * the current walking direction (after "Richtung umkehren" mirrored).
 */
import { buildTrack, trackLength } from "../logic/simulator";
import { fmtInt } from "./format";
import "../styles/simprofile.css";

const SVG_NS = "http://www.w3.org/2000/svg";
/** viewBox of the chart; stretched to the bar's width (preserveAspectRatio none) */
const VW = 600;
const VH = 40;
const PAD = 3;

export interface MiniProfile {
  el: HTMLElement;
  /** progress 0–1 in walking direction; `reversed` = walking against the data's direction */
  set(progress: number, reversed: boolean): void;
}

/**
 * SVG paths (area and line) of a profile in a VW × VH box; heights scaled between their min and
 * max; `gap[i]` = a ride after point i (no line across it). Pure, for tests.
 */
export function miniPaths(
  s: number[],
  z: number[],
  gap: boolean[] = [],
  w = VW,
  h = VH,
): { area: string; line: string; zMin: number; zMax: number } {
  const n = Math.min(s.length, z.length);
  if (n < 2) return { area: "", line: "", zMin: NaN, zMax: NaN };
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let i = 0; i < n; i++)
    if (Number.isFinite(z[i])) {
      zMin = Math.min(zMin, z[i]);
      zMax = Math.max(zMax, z[i]);
    }
  if (!Number.isFinite(zMin)) return { area: "", line: "", zMin: NaN, zMax: NaN };
  const span = Math.max(20, zMax - zMin);
  const L = s[n - 1] - s[0] || 1;
  const x = (i: number) => (((s[i] - s[0]) / L) * w).toFixed(1);
  const y = (i: number) =>
    (PAD + (1 - ((Number.isFinite(z[i]) ? z[i] : zMin) - zMin) / span) * (h - 2 * PAD)).toFixed(1);
  // at most ~2 points per unit of width
  const stride = Math.max(1, Math.floor(n / (w * 2)));
  let line = `M${x(0)},${y(0)}`;
  let area = `M${x(0)},${h}L${x(0)},${y(0)}`;
  for (let i = stride; i < n; i += stride) {
    const j = Math.min(i, n - 1);
    const jump = gap.slice(j - stride, j).some(Boolean);
    line += `${jump ? "M" : "L"}${x(j)},${y(j)}`;
    area += `L${x(j)},${y(j)}`;
  }
  if ((n - 1) % stride) {
    line += `L${x(n - 1)},${y(n - 1)}`;
    area += `L${x(n - 1)},${y(n - 1)}`;
  }
  area += `L${x(n - 1)},${h}Z`;
  return { area, line, zMin, zMax };
}

/** mini profile of a route (coords [lon, lat, z?]); null when there are no heights */
export function createMiniProfile(
  coords: ArrayLike<ArrayLike<number>>,
  rides: number[],
  onSeek: (progress: number) => void,
): MiniProfile | null {
  const fwd = buildTrack(coords, 25, new Set(rides));
  if (fwd.s.length < 2 || !fwd.z.some(Number.isFinite)) return null;
  const L = trackLength(fwd);
  const el = document.createElement("div");
  el.className = "sim-mini";
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${VW} ${VH}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "sim-mini-svg");
  const lo = document.createElement("span");
  const hi = document.createElement("span");
  lo.className = "sim-mini-lo";
  hi.className = "sim-mini-hi";
  el.append(svg, hi, lo);
  el.title = "Höhenprofil – Klick: dorthin springen";
  let drawnRev: boolean | null = null;
  let clip: SVGRectElement | null = null;
  let cursor: SVGLineElement | null = null;

  const draw = (rev: boolean) => {
    const s = rev ? fwd.s.map((v) => L - v).reverse() : fwd.s;
    const z = rev ? [...fwd.z].reverse() : fwd.z;
    const gap = rev ? fwd.gap.map((_, i) => fwd.gap[fwd.gap.length - 2 - i] ?? false) : fwd.gap;
    const p = miniPaths(s, z, gap);
    const id = `sim-mini-clip-${Math.random().toString(36).slice(2, 8)}`;
    svg.innerHTML = `<defs><clipPath id="${id}"><rect x="0" y="0" width="0" height="${VH}"/></clipPath></defs>
      <path class="sim-mini-area" d="${p.area}"/>
      <path class="sim-mini-area sim-mini-done" d="${p.area}" clip-path="url(#${id})"/>
      <path class="sim-mini-line" d="${p.line}" vector-effect="non-scaling-stroke"/>
      <line class="sim-mini-cursor" x1="0" x2="0" y1="0" y2="${VH}" vector-effect="non-scaling-stroke"/>`;
    clip = svg.querySelector("clipPath rect");
    cursor = svg.querySelector(".sim-mini-cursor");
    hi.textContent = Number.isFinite(p.zMax) ? `${fmtInt(p.zMax)} m` : "";
    lo.textContent = Number.isFinite(p.zMin) ? `${fmtInt(p.zMin)} m` : "";
    drawnRev = rev;
  };

  el.addEventListener("pointerdown", (e) => {
    const r = svg.getBoundingClientRect();
    if (r.width <= 0) return;
    e.preventDefault();
    onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
  });

  return {
    el,
    set(progress, reversed) {
      if (drawnRev !== reversed) draw(reversed);
      const x = (Math.max(0, Math.min(1, progress)) * VW).toFixed(1);
      clip?.setAttribute("width", x);
      cursor?.setAttribute("x1", x);
      cursor?.setAttribute("x2", x);
    },
  };
}
