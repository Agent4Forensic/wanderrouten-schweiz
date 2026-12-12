/**
 * Texts for mountain transport: info window on the map, section in the route detail, legend.
 * Data: OSM (ODbL) via data/lifts.json; next departures on request from transport.opendata.ch.
 */
import { cachedJson, DAY, HOUR } from "../data/apicache";
import {
  LIFT_KIND_LABEL,
  liftFacts,
  liftName,
  liftsForRoute,
  locationsUrl,
  parseDepartures,
  pickStop,
  stationboardUrl,
  stationName,
  valleyTop,
  ROUTE_LIFT_RADIUS_M,
  STOP_MATCH_M,
  type ApiLocation,
  type LiftRecord,
  type LiftsData,
  type LiftStation,
  type NearLift,
} from "../logic/lifts";
import type { Route } from "../types";
import { liftIndex, showLift } from "../map/lifts";
import { loadLifts } from "../data/load";
import { safeUrl } from "./sources";

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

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

function extA(href: string, text: string): HTMLAnchorElement {
  const a = el("a", undefined, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

/** Info window for a lift; `si` = clicked station (shown first in the timetable buttons). */
export function liftPopupContent(r: LiftRecord, si: number | null, d: LiftsData): HTMLElement {
  const root = el("div", "lift-popup");
  const kind = el("p", "lift-popup-kind", LIFT_KIND_LABEL[r.k]);
  const name = el("p", "lift-popup-name", liftName(r));
  root.append(kind, name);
  if (si != null && r.st[si]) {
    root.append(el("p", "lift-popup-at", `Station: ${stationName(r.st[si])}`));
  }
  const dl = el("dl", "lift-facts");
  for (const f of liftFacts(r)) {
    const row = el("div");
    row.append(el("dt", undefined, f.label), el("dd", f.unknown ? "muted" : undefined, f.value));
    dl.append(row);
  }
  root.append(dl);

  // timetable: on request only (one query to transport.opendata.ch per station)
  const tt = el("div", "lift-timetable");
  const vt = valleyTop(r);
  const order: LiftStation[] = [];
  if (si != null && r.st[si]) order.push(r.st[si]);
  for (const s of vt ? [vt.valley, vt.top] : r.st) if (!order.includes(s)) order.push(s);
  const btns = el("div", "lift-tt-buttons");
  for (const s of order.slice(0, 3)) {
    const b = el("button", "btn btn-small", `Abfahrten ${stationName(s)}`);
    b.type = "button";
    b.addEventListener("click", () => void showDepartures(s, out, b));
    btns.append(b);
  }
  const out = el("div", "lift-tt-out");
  out.setAttribute("aria-live", "polite");
  tt.append(btns, out);
  root.append(tt);

  const links = el("p", "lift-popup-links");
  const web = safeUrl(r.web);
  if (web) links.append(extA(web, "Website"));
  links.append(extA(`https://www.openstreetmap.org/${r.osm}`, "auf OpenStreetMap"));
  root.append(links);
  root.append(
    el(
      "p",
      "lift-popup-src",
      `Quelle: OpenStreetMap-Mitwirkende (ODbL), Stand ${d.source.osm_date?.slice(0, 10) ?? "unbekannt"}. Betriebszeiten und Saison vor der Fahrt beim Betreiber prüfen.`,
    ),
  );
  return root;
}

async function showDepartures(
  s: LiftStation,
  out: HTMLElement,
  btn: HTMLButtonElement,
): Promise<void> {
  btn.disabled = true;
  out.textContent = "Fahrplan wird geladen …";
  try {
    const loc = await cachedJson<{ stations?: ApiLocation[] }>(locationsUrl(s), {
      ttlMs: 30 * DAY,
    });
    const stop = pickStop(s, loc.data.stations);
    if (!stop) {
      out.textContent = `Keine Fahrplan-Haltestelle bis ${STOP_MATCH_M} m von dieser Station gefunden (transport.opendata.ch).`;
      return;
    }
    const board = await cachedJson<Parameters<typeof parseDepartures>[0]>(
      stationboardUrl(stop.id),
      { ttlMs: HOUR / 4 },
    );
    const deps = parseDepartures(board.data);
    out.replaceChildren();
    out.append(
      el(
        "p",
        "lift-tt-head",
        `${stop.name} (${nf0.format(Math.max(10, Math.round(stop.distM / 10) * 10))} m von der Station)`,
      ),
    );
    if (!deps.length) {
      out.append(el("p", "muted", "Keine Abfahrten im Fahrplan gefunden (z. B. ausser Betrieb)."));
    } else {
      const ul = el("ul", "lift-tt-list");
      for (const dp of deps) {
        const t = new Date(dp.time.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
        const time = Number.isNaN(t.getTime())
          ? dp.time
          : t.toLocaleString("de-CH", {
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
            });
        ul.append(el("li", undefined, `${time} · ${dp.line || "Fahrt"} → ${dp.to}`));
      }
      out.append(ul);
    }
    out.append(
      el(
        "p",
        "lift-popup-src",
        `Fahrplan: transport.opendata.ch${board.stale ? " (gespeicherte Antwort, evtl. veraltet)" : ""}.`,
      ),
    );
  } catch {
    out.textContent = "Fahrplan nicht erreichbar.";
  } finally {
    btn.disabled = false;
  }
}

/** Legend block (appended to the map legend). */
export function liftLegendHtml(fromZoom: number): string {
  return `<div class="legend-lifts">
    <p class="legend-head" id="legend-lifts">Bergbahnen (ab Zoom ${fromZoom}, OSM)</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-lifts">
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#2f3b48"/></svg>Seilbahn, Gondel, Sessel (3D: am Seil zwischen Stationen und Masten)</li>
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#2f3b48" stroke-dasharray="7.5 1.8"/></svg>Standseil- und Zahnradbahn</li>
      <li><span class="legend-lift-st" aria-hidden="true"></span>Station – klicken für Infos</li>
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#0e7490;stroke-width:6;opacity:.45"/></svg>Bahn am Start oder Ziel der gewählten Route</li>
    </ul>
  </div>`;
}

// ------------------------------------------------------------------------------------------
// route detail
// ------------------------------------------------------------------------------------------

function nearItem(n: NearLift, onShow: (id: string, si: number) => void): HTMLLIElement {
  const li = el("li", "lift-near");
  const btn = el("button", "lift-near-btn");
  btn.type = "button";
  const r = n.lift;
  const vt = valleyTop(r);
  btn.append(el("span", "lift-near-name", liftName(r)));
  const meta = [
    LIFT_KIND_LABEL[r.k],
    `${stationName(r.st[n.si])} ${nf0.format(Math.max(10, Math.round(n.distM / 10) * 10))} m entfernt`,
    vt ? `${nf0.format(vt.valley.z!)} → ${nf0.format(vt.top.z!)} m ü. M.` : null,
    r.dur != null ? `${nf0.format(r.dur)} min Fahrt` : null,
  ].filter(Boolean);
  btn.append(el("span", "lift-near-meta", meta.join(" · ")));
  btn.title = "Auf der Karte zeigen";
  btn.addEventListener("click", () => onShow(r.id, n.si));
  li.append(btn);
  return li;
}

/** Section "Bergbahnen an Start und Ziel"; nothing when no station is within 300 m. */
export function liftsSection(
  route: Route,
  ix: Parameters<typeof liftsForRoute>[0],
  onShow: (id: string, si: number) => void,
): HTMLElement | null {
  const rl = liftsForRoute(ix, route);
  if (!rl.start.length && !rl.end.length) return null;
  const sec = el("section", "detail-section detail-lifts");
  sec.setAttribute("aria-labelledby", "lifts-title");
  const h = el("h3", "section-title", "Bergbahnen an Start und Ziel");
  h.id = "lifts-title";
  sec.append(h);
  const group = (label: string, items: NearLift[]) => {
    if (!items.length) return;
    sec.append(el("p", "lift-near-head", label));
    const ul = el("ul", "lift-near-list");
    for (const n of items.slice(0, 4)) ul.append(nearItem(n, onShow));
    sec.append(ul);
  };
  const loop = route.type !== "one-way";
  group(loop ? "Beim Start (= Ziel)" : "Beim Start", rl.start);
  group("Beim Ziel", rl.end);
  const hint = el("p", "section-hint");
  hint.textContent = `Station bis ${ROUTE_LIFT_RADIUS_M} m Luftlinie von Start oder Ziel, auf der Karte hervorgehoben (OpenStreetMap, ODbL). Ob die Bahn zur Wanderzeit fährt, ist ungeprüft – Betriebszeiten beim Betreiber prüfen.`;
  sec.append(hint);
  return sec;
}

/** Fill `.detail-lifts-slot` of the open route detail (after the data has loaded). */
export function fillLiftsSlot(detailEl: HTMLElement, route: Route, current: () => boolean): void {
  void Promise.all([loadLifts(), liftIndex()]).then(([d, ix]) => {
    const slot = detailEl.querySelector(".detail-lifts-slot");
    if (!slot || !current()) return;
    const sec = d && ix ? liftsSection(route, ix, showLift) : null;
    if (sec) slot.replaceWith(sec);
    else slot.remove();
  });
}
