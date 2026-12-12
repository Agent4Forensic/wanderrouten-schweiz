import type { Poi, PoiKind } from "../types";
import { escapeHtml } from "./format";
import { POI_LABEL } from "./labels";
import { safeUrl } from "./sources";

/** Marker colours per POI kind (distinct from the SAC track colours). */
export const POI_COLOR: Record<PoiKind, string> = {
  hut: "#8a4b14",
  food: "#9d2a8c",
  station: "#33332e",
  stop: "#5f6b73",
  water: "#0b7fb3",
  viewpoint: "#2f7d32",
  peak: "#5b4a2e",
  parking: "#2b4fa8",
};

/** Display order: overnight/food first, transport last. */
export const POI_ORDER: PoiKind[] = [
  "hut",
  "food",
  "water",
  "peak",
  "viewpoint",
  "station",
  "stop",
  "parking",
];

const nfKm = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nfM = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

export const poiName = (p: Poi): string => p.name ?? `${POI_LABEL[p.kind]} (ohne Namen)`;
export const poiKmText = (p: Poi): string => `km ${nfKm.format(p.km)}`;
export const poiDistText = (p: Poi): string =>
  p.dist_to_track_m <= 15 ? "direkt am Weg" : `${nfM.format(p.dist_to_track_m)} m neben dem Weg`;

export function poiWebsite(p: Poi): string | null {
  return safeUrl(p.tags.website ?? p.tags["contact:website"]);
}

/** POIs grouped by kind in POI_ORDER, each group sorted by km; keeps the original index. */
export function groupPois(pois: Poi[]): { kind: PoiKind; items: { poi: Poi; index: number }[] }[] {
  return POI_ORDER.map((kind) => ({
    kind,
    items: pois
      .map((poi, index) => ({ poi, index }))
      .filter((x) => x.poi.kind === kind)
      .sort((a, b) => a.poi.km - b.poi.km),
  })).filter((g) => g.items.length > 0);
}

/** Popup content for a POI marker (DOM, no innerHTML with data). */
export function poiPopupContent(p: Poi): HTMLElement {
  const root = document.createElement("div");
  root.className = "poi-popup";
  const kind = document.createElement("p");
  kind.className = "poi-popup-kind";
  const dot = document.createElement("span");
  dot.className = "poi-dot";
  dot.style.background = POI_COLOR[p.kind];
  kind.append(dot, POI_LABEL[p.kind]);
  const name = document.createElement("p");
  name.className = "poi-popup-name";
  name.textContent = poiName(p);
  const meta = document.createElement("p");
  meta.className = "poi-popup-meta";
  meta.textContent = `${poiKmText(p)} · ${poiDistText(p)}`;
  root.append(kind, name, meta);
  const links = document.createElement("p");
  links.className = "poi-popup-links";
  const osm = safeUrl(p.osm);
  const web = poiWebsite(p);
  for (const [href, text] of [
    [osm, "auf OpenStreetMap"],
    [web, "Website"],
  ] as const) {
    if (!href) continue;
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = text;
    links.append(a);
  }
  if (links.childElementCount) root.append(links);
  return root;
}

export interface PoiHandlers {
  /** highlight a POI on the map (null clears) */
  onHighlight(index: number | null): void;
  /** centre the map on a POI and open its popup */
  onShow(index: number): void;
}

/** "Unterwegs" section: POIs by kind, each entry focusable and linked to the map marker. */
export function renderPoiSection(pois: Poi[], h: PoiHandlers): HTMLElement {
  const sec = document.createElement("section");
  sec.className = "detail-section pois";
  sec.setAttribute("aria-labelledby", "poi-title");
  const groups = groupPois(pois);
  const pin =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="9.5" r="2.5" fill="currentColor"/></svg>';
  sec.innerHTML = `<h3 class="section-title" id="poi-title">Unterwegs <span class="count">${pois.length}</span></h3>
    ${pois.length ? '<p class="section-hint">Auswahl zeigt den Ort auf der Karte. Entfernung = Abstand zum Weg.</p>' : '<p class="section-hint">Keine Hütten, Restaurants oder Haltestellen in der Nähe des Wegs erfasst.</p>'}
    ${groups
      .map(
        (
          g,
        ) => `<h4 class="poi-kind"><span class="poi-dot" style="background:${POI_COLOR[g.kind]}"></span>${escapeHtml(POI_LABEL[g.kind])}</h4>
      <ul class="poi-list">${g.items
        .map(({ poi, index }) => {
          const osm = safeUrl(poi.osm);
          const web = poiWebsite(poi);
          return `<li class="poi-item">
            <button type="button" class="poi-btn" data-poi="${index}">
              ${pin}
              <span class="poi-text"><span class="poi-name">${escapeHtml(poiName(poi))}</span>
              <span class="poi-meta">${escapeHtml(poiKmText(poi))} · ${escapeHtml(poiDistText(poi))}</span></span>
            </button>
            <span class="poi-links">${osm ? `<a href="${escapeHtml(osm)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(poiName(poi))} auf OpenStreetMap">OSM</a>` : ""}${web ? `<a href="${escapeHtml(web)}" target="_blank" rel="noopener noreferrer" aria-label="Website von ${escapeHtml(poiName(poi))}">Web</a>` : ""}</span>
          </li>`;
        })
        .join("")}</ul>`,
      )
      .join("")}`;

  const idxOf = (t: EventTarget | null): number | null => {
    const b = (t as HTMLElement | null)?.closest?.<HTMLElement>(".poi-btn");
    return b ? Number(b.dataset.poi) : null;
  };
  sec.addEventListener("pointerover", (e) => {
    const i = idxOf(e.target);
    if (i != null) h.onHighlight(i);
  });
  sec.addEventListener("pointerout", (e) => {
    if (idxOf(e.target) != null && idxOf(e.relatedTarget) == null) h.onHighlight(null);
  });
  sec.addEventListener("focusin", (e) => {
    const i = idxOf(e.target);
    if (i != null) h.onHighlight(i);
  });
  sec.addEventListener("focusout", (e) => {
    if (idxOf(e.relatedTarget) == null) h.onHighlight(null);
  });
  sec.addEventListener("click", (e) => {
    const i = idxOf(e.target);
    if (i != null) h.onShow(i);
  });
  return sec;
}
