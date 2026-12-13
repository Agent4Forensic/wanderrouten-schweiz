/**
 * Texts for mountain transport: info window on the map, section in the route detail, legend.
 * Data: OSM (ODbL) via data/lifts.json; next departures on request from transport.opendata.ch.
 */
import { cachedJson, DAY, HOUR } from "../data/apicache";
import {
  LIFT_KIND_LABEL,
  isSkiLift,
  liftName,
  liftRemarks,
  liftsForRoute,
  liftDepartures,
  locationsUrl,
  parseDepartures,
  plausibleDur,
  stationboardLiftUrl,
  statusFromDepartures,
  statusFromHours,
  type LiftStatus,
  pickStop,
  stationName,
  valleyTop,
  ROUTE_LIFT_RADIUS_M,
  type ApiLocation,
  type LiftRecord,
  type NearLift,
} from "../logic/lifts";
import type { Route } from "../types";
import { liftIndex, showLift } from "../map/lifts";
import { loadLifts } from "../data/load";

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

const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });

/**
 * Info bubble of a lift (Jan 2026-12-13): only name, from valley to top station, height difference,
 * travel time (checked against the line) and whether it runs now – no source block, no timetable
 * buttons (the map attribution names OpenStreetMap). `onClose` closes the bubble.
 */
export function liftBubbleContent(r: LiftRecord, onClose: () => void): HTMLElement {
  const root = el("div", "lift-bubble-body");
  const head = el("div", "lift-bubble-head");
  const titles = el("div");
  titles.append(
    el("p", "lift-popup-kind", LIFT_KIND_LABEL[r.k]),
    el("p", "lift-popup-name", liftName(r)),
  );
  const close = el("button", "lift-bubble-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Info schliessen");
  close.addEventListener("click", onClose);
  head.append(titles, close);
  root.append(head);

  const vt = valleyTop(r);
  const dl = el("dl", "lift-facts");
  const row = (label: string, value: string, muted = false) => {
    const d = el("div");
    d.append(el("dt", undefined, label), el("dd", muted ? "muted" : undefined, value));
    dl.append(d);
  };
  if (vt) {
    row("Von", `${stationName(vt.valley)} · ${nf0.format(vt.valley.z!)} m`);
    row("Bis", `${stationName(vt.top)} · ${nf0.format(vt.top.z!)} m`);
    row("Höhendifferenz", `${nf0.format(vt.rise)} m`);
  } else if (r.st.length >= 2) {
    row("Von", stationName(r.st[0]));
    row("Bis", stationName(r.st[r.st.length - 1]));
  }
  const dur = plausibleDur(r);
  if (!isSkiLift(r.k))
    row("Fahrzeit", dur != null ? `${nf1.format(dur)} min` : "nicht erfasst", dur == null);
  root.append(dl);
  // check against swissTLM3D / BAV (DECISIONS Nr. 106): source and doubts stay visible
  const remarks = liftRemarks(r);
  if (remarks.length) {
    const ul = el("ul", "lift-remarks");
    for (const t of remarks) ul.append(el("li", undefined, t));
    root.append(ul);
  }
  if (isSkiLift(r.k)) {
    // ski lifts are not in the timetable: no request, nothing guessed
    root.append(
      el("p", "lift-status lift-status-unknown", "Betrieb ungeprüft (Skilift, kein Fahrplan)"),
    );
    return root;
  }

  const status = el("p", "lift-status lift-status-wait", "Betrieb wird geprüft …");
  status.setAttribute("aria-live", "polite");
  root.append(status);
  void liftStatus(r).then((st) => {
    status.className = `lift-status lift-status-${st.kind}`;
    status.textContent = st.text;
    status.title = `Quelle: ${st.source}`;
  });
  return root;
}

/** Whether the lift runs: timetable of its valley (or first) station, else OSM hours, else unknown. */
async function liftStatus(r: LiftRecord): Promise<LiftStatus> {
  const now = new Date();
  const vt = valleyTop(r);
  const stations = vt ? [vt.valley, vt.top] : r.st.slice(0, 2);
  for (const s of stations) {
    try {
      const loc = await cachedJson<{ stations?: ApiLocation[] }>(locationsUrl(s), {
        ttlMs: 30 * DAY,
      });
      const stop = pickStop(s, loc.data.stations);
      if (!stop) continue;
      const board = await cachedJson<Parameters<typeof parseDepartures>[0]>(
        stationboardLiftUrl(stop.id, r.k),
        { ttlMs: HOUR / 4 },
      );
      return statusFromDepartures(liftDepartures(parseDepartures(board.data), r.k), now);
    } catch {
      break; // offline: fall back to the opening hours
    }
  }
  return (
    statusFromHours(r.oh, now) ?? {
      kind: "unknown",
      text: "Betrieb ungeprüft – kein Fahrplan und keine Betriebszeiten erfasst",
      source: "keine",
    }
  );
}

export function liftLegendHtml(fromZoom: number): string {
  return `<div class="legend-lifts">
    <p class="legend-head" id="legend-lifts">Bergbahnen (ab Zoom ${fromZoom}, OSM, geprüft mit swisstopo und BAV)</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-lifts">
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#2f3b48"/></svg>Seilbahn, Gondel, Sessel (3D: am Seil zwischen Stationen und Masten)</li>
      <li><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#2f3b48" stroke-dasharray="7.5 1.8"/></svg>Standseil- und Zahnradbahn</li>
      <li class="legend-ski-lifts" hidden><svg class="legend-line" viewBox="0 0 32 8" aria-hidden="true"><line x1="2" y1="4" x2="30" y2="4" style="stroke:#2f3b48;stroke-width:1.2" stroke-dasharray="1 2.5"/></svg>Skilift, Förderband (nur mit „Pisten und Skigebiete“)</li>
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
