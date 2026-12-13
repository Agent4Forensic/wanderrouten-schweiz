/**
 * Texts and symbols for huts, inns and restaurants (DECISIONS Nr. 103): info window, legend.
 * The map symbols (map/huts.ts) are drawn on a canvas with the same shapes as the SVGs here:
 *   Übernachten + Essen – filled house (rust brown) with a bed
 *   Nur Essen           – round sign (violet) with fork and knife
 *   Unbewartet          – empty house (outline only, slate): no staff, no food
 * Form and colour both differ (readable with colour blindness). Closed on the planned day: faded
 * and struck through. Data: OpenStreetMap (ODbL) via data/huts.json.
 */
import {
  CAT_LABEL,
  dayOnlyText,
  dayState,
  foodAnswer,
  heightText,
  asPoi,
  osmUrl,
  stayAnswer,
  typeLabel,
  type Answer,
  type HutCat,
  type HutRec,
} from "../logic/huts";
import { dateLabel, poiHours } from "../logic/poihours";
import { hoursHtml, todayIso } from "./pois";
import { safeUrl } from "./sources";

export const HUT_COLOR: Record<HutCat, string> = {
  stay: "#9a3412",
  food: "#6d28d9",
  bare: "#334155",
};

const HOUSE = "M9 1.6 L16.6 8.4 L14.8 8.4 L14.8 16.4 L3.2 16.4 L3.2 8.4 L1.4 8.4 Z";

/** the map symbol as inline SVG (legend, info window); `closed` = faded and struck through */
export function hutSymbolSvg(cat: HutCat, closed = false, size = 18): string {
  const c = HUT_COLOR[cat];
  let body: string;
  if (cat === "stay")
    body = `<path d="${HOUSE}" fill="#fff" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/>
      <path d="${HOUSE}" fill="${c}" stroke="${c}" stroke-width="1.4" stroke-linejoin="round"/>
      <path d="M5.6 11 V15.2 M5.6 14.6 H12.6 V13.4 M7.4 13 H12.6" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="7.3" cy="11.6" r="0.85" fill="#fff"/>`;
  else if (cat === "food")
    body = `<circle cx="9" cy="9" r="7.4" fill="${c}" stroke="#fff" stroke-width="1.6"/>
      <path d="M6.3 4.6 V13.4 M5 4.6 V7.2 Q5 8.2 6.3 8.2 Q7.6 8.2 7.6 7.2 V4.6 M11.6 13.4 V4.6 Q13.2 6 12.8 9 L11.6 9" fill="none" stroke="#fff" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  else
    body = `<path d="${HOUSE}" fill="#fff" stroke="#fff" stroke-width="3.4" stroke-linejoin="round"/>
      <path d="${HOUSE}" fill="#fff" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/>`;
  const strike = closed
    ? `<path d="M2 16.5 L16.5 2" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="M2 16.5 L16.5 2" stroke="#1f2937" stroke-width="1.6" stroke-linecap="round"/>`
    : "";
  return `<svg class="hut-sym" width="${size}" height="${size}" viewBox="0 0 18 18" aria-hidden="true" focusable="false"><g${closed ? ' opacity="0.6"' : ""}>${body}</g>${strike}</svg>`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function row(dl: HTMLElement, label: string, a: Answer): void {
  const r = el("div", "hut-row");
  r.append(el("dt", "", label));
  const dd = el("dd", `hut-ans is-${a.v}`);
  dd.textContent = a.text;
  r.append(dd);
  dl.append(r);
}

/** Info window: kind, name, Übernachten, Essen, hours on the planned day, height, links. */
export function hutPopupContent(r: HutRec, plannedDay: string | null): HTMLElement {
  const root = el("div", "hut-popup");
  const day = plannedDay ?? todayIso();
  const st = dayState(r, day);
  const kind = el("p", "hut-popup-kind");
  kind.insertAdjacentHTML("afterbegin", hutSymbolSvg(r.c, st === "closed", 16));
  kind.append(` ${CAT_LABEL[r.c]}`);
  root.append(kind, el("p", "hut-popup-name", r.n ?? `${typeLabel(r)} (ohne Namen)`));
  const sub = [typeLabel(r), heightText(r), r.op ?? null].filter(Boolean).join(" · ");
  root.append(el("p", "hut-popup-meta", sub));

  const dl = el("dl", "hut-facts");
  row(dl, "Übernachten", stayAnswer(r));
  row(dl, "Essen", foodAnswer(r));
  root.append(dl);

  // opening hours on the planned day ("Tag planen"), else today; unknown = "ungeprüft"
  const h = poiHours(asPoi(r), day);
  const oh = el("p", "hut-popup-hours poi-popup-hours");
  const prefix =
    h.state === "unchecked" || h.state === "unparsed"
      ? ""
      : plannedDay && plannedDay !== todayIso()
        ? "Geplanter Tag:"
        : "Heute:";
  const season = h.state === "unparsed" && r.oh ? dayOnlyText(r.oh, day) : null;
  if (season) {
    const main = el("span", `oh-main is-${season.open ? "open" : "closed"}`, season.text);
    oh.append(main, el("span", "oh-line", `Laut OSM: ${r.oh}`));
  } else oh.innerHTML = hoursHtml(asPoi(r), h, prefix);
  root.append(oh);
  if (r.c === "bare" && (r.fee || r.res)) {
    const bits = [
      r.fee === "yes" ? "kostenpflichtig" : r.fee === "no" ? "kostenlos" : null,
      r.res === "required" ? "Reservation nötig" : r.res === "no" ? "keine Reservation" : null,
    ].filter(Boolean);
    if (bits.length) root.append(el("p", "hut-popup-meta", `Laut OSM: ${bits.join(", ")}`));
  }

  const links = el("p", "hut-popup-links");
  const pairs: [string | null, string][] = [
    // with unknown hours the website already stands in the hours block
    [
      !season && (h.state === "unchecked" || h.state === "unparsed") ? null : safeUrl(r.w),
      "Website",
    ],
    [safeUrl(r.rw), "Reservieren"],
    [safeUrl(osmUrl(r)), "auf OpenStreetMap"],
  ];
  for (const [href, text] of pairs) {
    if (!href) continue;
    const a = el("a", "", text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    links.append(a);
  }
  if (links.childElementCount) root.append(links);
  root.append(
    el(
      "p",
      "hut-popup-src",
      `Angaben: OpenStreetMap-Mitwirkende (ODbL), ${dateLabel(day)} ausgewertet. Vor dem Aufbruch beim Betrieb nachfragen.`,
    ),
  );
  return root;
}

/** legend rows (also used inside the tactical legend in place of the old "Hütte") */
export function hutLegendItemsHtml(): string {
  return `<li><span class="legend-sym" aria-hidden="true">${hutSymbolSvg("stay")}</span>Übernachten und Essen: bewartete Hütte, Berggasthaus, Hotel</li>
      <li><span class="legend-sym" aria-hidden="true">${hutSymbolSvg("food")}</span>Nur Essen: Restaurant, Café, Alpbeizli</li>
      <li><span class="legend-sym" aria-hidden="true">${hutSymbolSvg("bare")}</span>Unbewartet: Biwak, Schutzhütte – kein Essen, kein Personal</li>
      <li><span class="legend-sym" aria-hidden="true">${hutSymbolSvg("stay", true)}</span>Am geplanten Tag geschlossen (laut Öffnungszeiten)</li>
      <li class="legend-note">Häuser ohne Zeichen: nichts erfasst. Ab Zoom 15 ist das Haus selbst eingefärbt. Klick: Übernachten, Essen, Öffnungszeit. Ohne Angabe gilt „ungeprüft“. Daten: OpenStreetMap</li>`;
}
