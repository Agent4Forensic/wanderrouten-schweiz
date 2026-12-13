/**
 * Berglinie as SVG (layout in ridge.ts): three ranges, the front one through the climbed summits,
 * names above like on a panorama board. Each summit is a focusable button: arrows move between
 * summits, Enter or a click selects.
 */
import { fmtDateLong, fmtEle, fmtInt, type SummitEntry } from "./book";
import { layoutRidge, ridgeWidth, ROW_H, type RidgeLayout, type RidgePeak } from "./ridge";

const esc = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const r1 = (v: number) => Math.round(v * 10) / 10;

export interface ChartOpts {
  range?: [string, string];
  selected: string | null;
  onSelect: (id: string) => void;
  /** grow in once (first render) */
  animate: boolean;
}

function peakSvg(p: RidgePeak, L: RidgeLayout, sel: boolean): string {
  const label = `${p.name}, ${fmtEle(p.ele)}, ${fmtDateLong(p.date)}`;
  const tipY = r1(p.y);
  const rowY = 14 + p.row * ROW_H;
  let text: string;
  if (p.row >= 0) {
    // leader from below the label to just above the summit
    const y1 = rowY + 30;
    const y2 = tipY - 7;
    const lead =
      y2 - y1 > 2
        ? `<line class="gb-lead" x1="${r1(p.x)}" y1="${y1}" x2="${r1(p.x)}" y2="${r1(y2)}"/>`
        : "";
    text = `${lead}<text class="gb-lbl" x="${r1(p.labelX)}" y="${rowY + 12}" text-anchor="${p.anchor}">
      <tspan class="gb-lbl-name">${esc(p.name)}</tspan>
      <tspan class="gb-lbl-sub" x="${r1(p.labelX)}" dy="15">${esc(p.sub)}</tspan></text>`;
  } else {
    // no room in the rows: the label shows on hover, focus and selection
    const tx = Math.min(Math.max(p.x, 70), L.width - 70);
    text = `<g class="gb-tip"><text class="gb-lbl" x="${r1(tx)}" y="${r1(tipY - 26)}" text-anchor="middle">
      <tspan class="gb-lbl-name">${esc(p.name)}</tspan>
      <tspan class="gb-lbl-sub" x="${r1(tx)}" dy="14">${esc(p.sub)}</tspan></text></g>`;
  }
  // click areas: the summit down to the axis, and the label box (they never overlap a neighbour's)
  const hitTop = tipY - 16;
  const labelHit = p.box
    ? `<rect class="gb-hit gb-hit-lbl" x="${r1(p.box.l)}" y="${rowY - 2}" width="${r1(p.box.r - p.box.l)}" height="34"/>`
    : "";
  return `<g class="gb-peak${sel ? " is-sel" : ""}${p.row < 0 ? " is-compact" : ""}" data-id="${esc(p.id)}" tabindex="${sel ? 0 : -1}" role="button" aria-label="${esc(label)}" aria-pressed="${sel}">
    <rect class="gb-hit" x="${r1(p.x - 20)}" y="${r1(hitTop)}" width="40" height="${r1(L.baseY - hitTop)}"/>${labelHit}
    ${text}
    <path class="gb-mark" d="M${r1(p.x)} ${r1(tipY - 1)} l-5 -8 h10 z"/>
  </g>`;
}

export function chartSvg(
  entries: SummitEntry[],
  width: number,
  height: number,
  o: ChartOpts,
): string {
  const L = layoutRidge(entries, { width, height, range: o.range });
  if (!L) return "";
  const sel = o.selected;
  const grid = L.grid
    .map(
      (g) =>
        `<line class="gb-grid" x1="0" x2="${L.width}" y1="${r1(g.y)}" y2="${r1(g.y)}"/><text class="gb-grid-lbl" x="${L.width - 6}" y="${r1(g.y - 4)}" text-anchor="end">${fmtInt(g.ele)} m</text>`,
    )
    .join("");
  const ticks = L.ticks
    .map(
      (t) =>
        `<line class="gb-tick${t.major ? " is-major" : ""}" x1="${r1(t.x)}" x2="${r1(t.x)}" y1="${L.baseY}" y2="${L.baseY + (t.major ? 9 : 5)}"/>` +
        (t.label
          ? `<text class="gb-tick-lbl${t.major ? " is-major" : ""}" x="${r1(t.x)}" y="${L.baseY + 24}" text-anchor="${t.x < 20 ? "start" : "middle"}">${t.label}</text>`
          : ""),
    )
    .join("");
  const flats = L.flats
    .map(
      (f) =>
        `<g class="gb-flat${f.id === sel ? " is-sel" : ""}" data-id="${esc(f.id)}" tabindex="-1" role="button" aria-label="${esc(`${f.name}, Höhe ungeprüft, ${fmtDateLong(f.date)}`)}" aria-pressed="${f.id === sel}">
        <rect class="gb-hit" x="${r1(f.x - 12)}" y="${L.baseY - 16}" width="24" height="24"/>
        <circle cx="${r1(f.x)}" cy="${L.baseY - 5}" r="4"/></g>`,
    )
    .join("");
  // first focusable summit: the selected one, else the latest
  const order = [...L.peaks.map((p) => p.id), ...L.flats.map((f) => f.id)];
  const focusId = sel && order.includes(sel) ? sel : (L.peaks.at(-1)?.id ?? L.flats.at(-1)?.id);
  const peaks = L.peaks.map((p) => peakSvg(p, L, p.id === sel)).join("");
  const svg = `<svg class="gb-svg${o.animate ? " is-new" : ""}" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" role="group" aria-label="Berglinie: ${L.peaks.length} Gipfel nach Datum und Höhe">
    <defs>
      <linearGradient id="gb-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="gb-sky-a"/><stop offset="1" class="gb-sky-b"/></linearGradient>
      <linearGradient id="gb-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="gb-front-a"/><stop offset="1" class="gb-front-b"/></linearGradient>
    </defs>
    <rect class="gb-sky" x="0" y="0" width="${L.width}" height="${L.baseY}" fill="url(#gb-sky)"/>
    <g class="gb-range">
      <path class="gb-far" d="${L.far}"/>
      <path class="gb-mid" d="${L.mid}"/>
      <path class="gb-front" d="${L.front}" fill="url(#gb-front)"/>
      ${L.snow.map((d) => `<path class="gb-snow" d="${d}"/>`).join("")}
    </g>
    ${grid}
    <line class="gb-axis" x1="0" x2="${L.width}" y1="${L.baseY}" y2="${L.baseY}"/>
    ${ticks}
    ${flats}
    ${peaks}
  </svg>`;
  return svg.replace(
    `data-id="${esc(focusId ?? "")}" tabindex="-1"`,
    `data-id="${esc(focusId ?? "")}" tabindex="0"`,
  );
}

/** Draw into `box` (scrolls sideways when the summits need more room than there is). */
export function renderChart(box: HTMLElement, entries: SummitEntry[], o: ChartOpts): void {
  const avail = box.clientWidth || 900;
  const nPeaks = entries.filter((e) => e.ele != null).length;
  const width = ridgeWidth(nPeaks, avail);
  const height = avail < 600 ? 320 : 380;
  const keepScroll = box.scrollLeft;
  box.innerHTML = chartSvg(entries, width, height, o);
  box.classList.toggle("is-scroll", width > avail + 1);
  if (width > avail + 1) {
    // newest on the right: show it first, or keep the place after a change
    const selEl = o.selected
      ? box.querySelector<SVGGElement>(`[data-id="${CSS.escape(o.selected)}"]`)
      : null;
    if (selEl) {
      const x = selEl.getBBox().x;
      if (x < box.scrollLeft || x > box.scrollLeft + avail - 60) box.scrollLeft = x - avail / 2;
      else box.scrollLeft = keepScroll;
    } else box.scrollLeft = keepScroll || width;
  }
}

/** Click, Enter/Space and arrow keys on the summits of the chart (wire once per box). */
export function wireChart(box: HTMLElement, onSelect: (id: string) => void): void {
  const items = () => [...box.querySelectorAll<SVGGElement>(".gb-peak, .gb-flat")];
  box.addEventListener("click", (e) => {
    const g = (e.target as Element).closest<SVGGElement>("[data-id]");
    if (g?.dataset.id) onSelect(g.dataset.id);
  });
  box.addEventListener("keydown", (e) => {
    const g = (e.target as Element).closest<SVGGElement>("[data-id]");
    if (!g) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (g.dataset.id) onSelect(g.dataset.id);
      return;
    }
    // peaks by x, then the marks without height
    const list = items().sort((a, b) => a.getBBox().x - b.getBBox().x);
    const i = list.indexOf(g);
    let j = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = Math.min(list.length - 1, i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = Math.max(0, i - 1);
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = list.length - 1;
    if (j < 0) return;
    e.preventDefault();
    for (const x of list) x.setAttribute("tabindex", "-1");
    list[j].setAttribute("tabindex", "0");
    list[j].focus();
  });
}
