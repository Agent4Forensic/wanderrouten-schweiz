/** Inline SVG icons (stroke style, 24×24 viewBox, decorative: aria-hidden). */
const svg = (body: string, cls = "icon") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICON = {
  bookmark: svg('<path d="M6 3h12v18l-6-4-6 4z"/>'),
  wish: svg(
    '<path d="M12 21s-7-4.4-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.6-9.3 9-9.3 9z"/>',
  ),
  done: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>'),
  compare: svg(
    '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
  ),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  external: svg(
    '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  ),
  pin: svg(
    '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  ),
  route: svg(
    '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>',
  ),
  data: svg('<path d="M12 3v12M7 10l5 5 5-5M4 19h16"/>'),
  settings: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  ),
  chevron: svg('<path d="m6 9 6 6 6-6"/>'),
  locate: svg(
    '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  ),
  home: svg(
    '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  ),
  car: svg(
    '<path d="M5 16.5V12l2-5h10l2 5v4.5"/><path d="M3.5 12h17v4.5h-17z"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/>',
  ),
  train: svg(
    '<rect x="5" y="3" width="14" height="13" rx="3"/><path d="M5 10h14M9 20l-2 2M15 20l2 2M8.5 13h.01M15.5 13h.01"/>',
  ),
  view: svg('<path d="m3 19 6-9 4 5 3-4 5 8z"/><circle cx="17" cy="6" r="2"/>'),
  ridge: svg('<path d="M2 19 8 10l3 3 4-7 7 13"/><path d="m8 10 3 3 4-7" stroke-width="3"/>'),
  award: svg('<circle cx="12" cy="9" r="5"/><path d="m8.5 13-1.5 8 5-3 5 3-1.5-8"/>'),
  signpost: svg('<path d="M12 3v18M5 6h11l3 2.5L16 11H5zM19 13H8l-3 2.5L8 18h11z"/>'),
  globe: svg(
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  ),
  reset: svg('<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5"/>'),
  download: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  upload: svg('<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>'),
  starFilled: svg(
    '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor"/>',
    "star",
  ),
  starEmpty: svg(
    '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    "star",
  ),
};

export function stars(rating: number | undefined): string {
  if (!rating) return "";
  let s = "";
  for (let i = 1; i <= 5; i++) s += i <= rating ? ICON.starFilled : ICON.starEmpty;
  return `<span class="stars stars-own" role="img" aria-label="Eigene Bewertung: ${rating} von 5" title="Eigene Bewertung">${s}</span>`;
}

const nfStar = new Intl.NumberFormat("de-CH", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
export const APP_STARS_HINT =
  "Sterne der App: berechnet aus Quelle, Bekanntheit, Aussicht, Relief, ÖV und Länge (Rang unter den 1'000 Routen) – keine Nutzerbewertungen";

/** App stars 3–5 in half steps (filled overlay clipped to the share), with the number. */
export function appStars(value: number | null | undefined): string {
  if (value == null) return "";
  const five = (icon: string) => icon.repeat(5);
  const n = nfStar.format(value);
  return `<span class="astars" role="img" aria-label="${n} von 5 Sternen (App-Wertung)" title="${APP_STARS_HINT}"><span class="astars-icons" aria-hidden="true"><span class="astars-bg">${five(ICON.starEmpty)}</span><span class="astars-fg" style="width:${(value / 5) * 100}%">${five(ICON.starFilled)}</span></span><span class="astars-n" aria-hidden="true">${n}</span></span>`;
}
