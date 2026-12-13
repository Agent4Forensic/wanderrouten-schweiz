import type { Poi, Route, RouteDetail, TrackFeature, UserRouteData } from "../types";
import { fillLiftsSlot } from "./lifts";
import { SCENERY_HINT, SCENERY_LABEL } from "../types";
import {
  getState,
  routeById,
  setState,
  subscribe,
  toggleCompare,
  updateUser,
} from "../state/store";
import { loadPhotos, loadTrack } from "../data/load";
import { downloadGpx } from "../logic/gpx";
import { openPhoneDialog } from "./phone";
import { fitSelection, highlightPoi, showPoi, viewSelectionIn3d } from "../map/layers";
import { MONTHS, escapeHtml, fmtDuration, fmtInt, fmtKm, fmtM } from "./format";
import { seasonCovers } from "../logic/filter";
import { ridgeText } from "../logic/ridge";
import {
  METHOD_LABEL,
  SAC_COLOR,
  SAC_LABEL,
  SAC_UNKNOWN_COLOR,
  TYPE_LABEL,
  VERIFICATION_HINT,
  VERIFICATION_LABEL,
  LINK_LABELS,
  NETWORK_LABEL,
  TIER_HINT,
  TIER_LABEL,
} from "./labels";
import { createProfileChart, type ProfileChart, profileSplit, walkedProfile } from "./profile";
import { setPlannedDay } from "../logic/poihours";
import { renderPoiSection } from "./pois";
import { renderPhotoGallery } from "./photos";
import { osmIdOf, routeGallery } from "../logic/photos";
import { showPhotoPlace } from "../map/peakphoto";
import { fieldValue, officialText, safeUrl, sourcesHtml } from "./sources";
import { showToast } from "./toast";
import { appStars, ICON } from "./icons";
import { tierBadge } from "./list";
import { mapGeoAdminUrl } from "../logic/geo";
import {
  capacityText,
  parkingFee,
  parkingNear,
  travelLinks,
  type TravelLink,
} from "../logic/travel";
import { fillPlanner, plannerHtml } from "./planner";
import { hikeQuickHtml, syncHikeQuick, wireHikeQuick } from "./hikelog-form";
import { mountHomeDetail } from "./home";
import { simulateCatalogRoute } from "./simulator";
import { loadWayBand } from "./routeband";
import { loadHuts } from "../map/huts";
import type { HutRec } from "../logic/huts";
import { loadCrosses } from "../data/summitcross";
import { crossAt, CROSS_TEXT } from "../logic/summitcross";

/* inline icons (decorative, aria-hidden) */
const ic = (d: string, extra = "") =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${extra}>${d}</svg>`;
const I = {
  back: ic('<path d="M15 18l-6-6 6-6"/>'),
  phone: ic('<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>'),
  download: ic('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  compare: ic(
    '<rect x="3" y="5" width="7" height="14" rx="1.5"/><rect x="14" y="5" width="7" height="14" rx="1.5"/>',
  ),
  map: ic('<path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z"/><path d="M9 4v14M15 6v14"/>'),
  star: '<svg class="icon star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/></svg>',
  info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  ext: ic(
    '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  ),
  chevron: ic('<path d="M6 9l6 6 6-6"/>'),
  mountain: ic('<path d="M3 20l6-10 4 6 3-4 5 8z"/><path d="M8 12l1-2 1.5 2"/>'),
  close: ic('<path d="M6 6l12 12M18 6L6 18"/>'),
  walk: ic(
    '<circle cx="13" cy="4" r="2"/><path d="M9 21l2-6 3 3v4M7 12l3-4 4 1 2 3 3 1M11 15l1-5"/>',
  ),
};

const MOBILE = "(max-width: 800px)";

function headerHtml(r: Route): string {
  const sacColor = r.sac ? SAC_COLOR[r.sac] : SAC_UNKNOWN_COLOR;
  const sacText = r.sac ? SAC_LABEL[r.sac].replace(/^T\d\s/, "") : "SAC-Grad ohne Angabe";
  const where = [r.region, r.canton.join(", ")].filter(Boolean).join(" · ");
  return `<header class="detail-head">
    <h2 class="detail-title" id="detail-title" tabindex="-1">${escapeHtml(r.name)}</h2>
    ${where ? `<p class="detail-where">${escapeHtml(where)}</p>` : ""}
    <div class="detail-badges">
      <span class="detail-sac"><span class="sac-badge${r.sac === "T1" || r.sac === "T2" ? " sac-light" : ""}" style="background:${sacColor}">${r.sac ?? "–"}</span>
      <span class="detail-sac-text">${escapeHtml(sacText)}</span></span>
      <span class="chip verif verif-${r.verification}">${escapeHtml(VERIFICATION_LABEL[r.verification])}</span>
      <span class="chip chip-method">${escapeHtml(METHOD_LABEL[r.track_method])}</span>
    </div>
    ${
      r.scenery?.length
        ? `<ul class="detail-scenery" aria-label="Highlights">${r.scenery.map((t) => `<li class="chip" title="${escapeHtml(SCENERY_HINT[t])}">${escapeHtml(SCENERY_LABEL[t])}</li>`).join("")}</ul>`
        : ""
    }
    <p class="verif-hint">${escapeHtml(VERIFICATION_HINT[r.verification])}</p>
    ${provenanceHtml(r)}
    <div class="detail-checks-slot"></div>
  </header>`;
}

const extLink = (url: string, text: string) =>
  `<a class="ext-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}${I.ext}<span class="visually-hidden"> (öffnet in neuem Fenster)</span></a>`;

/** Where the route comes from: tier, why (curated), network/ref with the operator website. */
function provenanceHtml(r: Route): string {
  const parts: string[] = [];
  if (r.tier === "empfohlen") {
    const why = r.why ? escapeHtml(r.why) : escapeHtml(TIER_HINT.empfohlen);
    const url = safeUrl(r.why_url);
    parts.push(`<p class="prov-why">${why}${url ? ` ${extLink(url, "Quelle")}` : ""}</p>`);
  }
  if (r.network || r.ref) {
    const label = `${r.tier === "schweizmobil" ? "SchweizMobil-Route" : "Signalisierte Route"}${r.ref ? ` Nr. ${r.ref}` : ""}${r.network ? `, ${NETWORK_LABEL[r.network]}` : ""}`;
    const web = safeUrl(r.osm_relation?.website);
    parts.push(
      `<p class="prov-net">${escapeHtml(label)}${web ? ` ${extLink(web, "Website der Route")}` : ""}</p>`,
    );
  }
  if (r.wikidata && /^Q\d+$/.test(r.wikidata))
    parts.push(
      `<p class="prov-wiki">Bekannt: ${extLink(`https://www.wikidata.org/wiki/${r.wikidata}`, `Wikidata ${r.wikidata}`)}</p>`,
    );
  if (r.stars != null)
    parts.push(
      `<p class="prov-stars">${appStars(r.stars)} <span class="muted">App-Wertung, keine Nutzerbewertung</span></p>`,
    );
  if (Number.isFinite(r.score))
    parts.push(
      `<p class="prov-score muted" title="Auswahlwert aus Quelle, Bekanntheit, Aussicht, Relief, ÖV und Länge – keine Bewertung">Auswahlwert ${Math.round(r.score)} von 100 – daraus die Sterne (oberste 10 % = 5, nächste 20 % = 4,5, nächste 30 % = 4, nächste 25 % = 3,5, Rest = 3)</p>`,
    );
  return `<div class="detail-prov">
    <div class="detail-badges">${tierBadge(r)}<span class="visually-hidden">${escapeHtml(TIER_LABEL[r.tier])}</span></div>
    ${parts.join("")}
  </div>`;
}

/** "ÖV am Start/Ziel" (nearest stop by name; null = none within ~600 m). */
function ptHtml(r: Route): string {
  // one-way routes show start and end stop side by side
  const wide = r.type !== "one-way";
  const row = (label: string, v: string | null) =>
    `<div class="fig${wide ? " fig-wide" : ""}"><dt>${label}</dt><dd>${v ? escapeHtml(v) : '<span class="muted">keine Haltestelle in der Nähe</span>'}</dd></div>`;
  return row("ÖV am Start", r.pt_start) + (r.type === "one-way" ? row("ÖV am Ziel", r.pt_end) : "");
}

/** Share on the signposted network (swisstopo swissTLM3D) with categories and off-network stretches. */
function trailFig(r: Route): string {
  const t = r.trail_network;
  if (!t || t.share == null) return "";
  const pct = Math.floor(t.share * 100);
  const c = t.categories;
  const cats = [
    c.wanderweg >= 0.1 ? `Wanderweg ${fmtKm(c.wanderweg)}` : "",
    c.bergwanderweg >= 0.1 ? `Bergwanderweg ${fmtKm(c.bergwanderweg)}` : "",
    c.alpinwanderweg >= 0.1 ? `Alpinwanderweg ${fmtKm(c.alpinwanderweg)}` : "",
  ].filter(Boolean);
  const off = t.off_km
    .slice(0, 4)
    .map(([a, b]) => `km ${a.toFixed(1)}–${b.toFixed(1)}`)
    .join(", ");
  const notes = [
    cats.join(" · "),
    off ? `abseits: ${off}${t.off_km.length > 4 ? " …" : ""}` : "",
    t.outside_km >= 0.1 ? `${fmtKm(t.outside_km)} ausserhalb der Schweiz nicht geprüft` : "",
    "Abgleich mit swisstopo swissTLM3D",
  ].filter(Boolean);
  const value = pct >= 99 ? "fast ganz (≥ 99 %)" : `${pct} %`;
  return `<div class="fig fig-wide${pct < 90 ? " fig-warn" : ""}"><dt>Auf signalisiertem Wanderweg</dt><dd>${escapeHtml(value)}<small>${escapeHtml(notes.join(" · "))}</small></dd></div>`;
}

/** "Gratanteil" from the swisstopo height model (pipeline/ridge.py, DECISIONS Nr. 99). */
function ridgeFig(r: Route): string {
  const t = ridgeText(r);
  if (!t) return "";
  const how =
    "aus dem swisstopo-Höhenmodell berechnet: Gelände fällt quer zum Weg beidseits ab (30 m und 60 m), Tunnel nicht erkannt";
  const note = [t.note, how].filter(Boolean).join(" · ");
  return `<div class="fig fig-wide"><dt>Gratanteil</dt><dd>${escapeHtml(t.value)}<small>${escapeHtml(note)}</small></dd></div>`;
}

function figuresHtml(r: Route): string {
  const fig = (label: string, value: string, note = "", wide = false) =>
    `<div class="fig${wide ? " fig-wide" : ""}"><dt>${label}</dt><dd>${escapeHtml(value)}${note ? `<small>${note}</small>` : ""}</dd></div>`;
  const hard = r.sac === "T4" || r.sac === "T5" || r.sac === "T6";
  return `<section class="detail-section" aria-labelledby="fig-title">
    <h3 class="section-title visually-hidden" id="fig-title">Kennzahlen</h3>
    <dl class="figures">
      ${fig("Distanz", fmtKm(r.distance_km), officialNote(r, "distance_km"))}
      ${fig("Gehzeit", fmtDuration(r.duration_h), ["nach SchweizMobil-Formel, ohne Pausen", officialNote(r, "duration_h")].filter(Boolean).join(" · "))}
      ${fig("Aufstieg", fmtM(r.ascent_m), ["swisstopo-Höhenmodell, alle 20 m", officialNote(r, "ascent_m")].filter(Boolean).join(" · "))}
      ${fig("Abstieg", fmtM(r.descent_m), officialNote(r, "descent_m"))}
      ${fig("Höchster Punkt", r.high_point_m == null ? "–" : `${fmtInt(r.high_point_m)} m ü. M.`)}
      ${fig("Tiefster Punkt", r.low_point_m == null ? "–" : `${fmtInt(r.low_point_m)} m ü. M.`)}
      ${fig("Saison", fieldValue(r, "season"), seasonNow(r))}
      ${fig("Familientauglich", fieldValue(r, "family_friendly"), "T1/T2, bis 3 h, je ≤ 500 m")}
      ${trailFig(r)}
      ${ridgeFig(r)}
      ${fig("Routenform", TYPE_LABEL[r.type], "", true)}
      ${ptHtml(r)}
      <div class="fig fig-wide"><dt>Start → Ziel</dt><dd>${escapeHtml(r.start?.name ?? "–")} <span aria-hidden="true">→</span><span class="visually-hidden">bis</span> ${escapeHtml(r.type === "loop" ? (r.start?.name ?? "–") : (r.end?.name ?? "–"))}</dd></div>
    </dl>
    ${officialText(r.official) ? `<p class="section-hint">${I.info}„Angabe Betreiber (OSM)“: Zahlen an der OSM-Relation, nur zum Vergleich – die App rechnet selbst aus Track und Höhenmodell.</p>` : ""}
    ${hard ? `<p class="section-hint">${I.info}Bei ${r.sac} unterschätzt die Formel die Gehzeit oft – im Gelände mehr Zeit einplanen.</p>` : ""}
  </section>`;
}

function mineHtml(r: Route): string {
  const n = `rating-${r.id}`;
  const stars = [1, 2, 3, 4, 5]
    .map(
      (v) =>
        `<input type="radio" class="visually-hidden" name="${n}" id="${n}-${v}" value="${v}"><label for="${n}-${v}" class="star-label" title="${v} von 5">${I.star}<span class="visually-hidden">${v} von 5 Sternen</span></label>`,
    )
    .join("");
  return `<section class="detail-section mine" aria-labelledby="mine-title">
    <h3 class="section-title" id="mine-title">Meine Wanderung</h3>
    <fieldset class="rating">
      <legend>Eigene Bewertung</legend>
      <div class="rating-stars">${stars}</div>
      <button type="button" class="btn btn-icon rating-clear" aria-label="Bewertung entfernen" title="Bewertung entfernen">${I.close}</button>
    </fieldset>
    ${hikeQuickHtml()}
    <div class="mine-row">
      <div class="mine-toggles">
        <button type="button" class="btn toggle-btn" data-flag="wish" aria-pressed="false">${ICON.wish}Will ich noch</button>
        <button type="button" class="btn toggle-btn" data-flag="bookmarked" aria-pressed="false">${ICON.bookmark}Merkliste</button>
      </div>
    </div>
    <label class="field">
      <span>Persönliche Notiz</span>
      <textarea class="note-input" rows="3" placeholder="z. B. Einkehr, Wetter, Begleitung"></textarea>
    </label>
    <p class="section-hint">Nur in diesem Browser gespeichert.</p>
  </section>`;
}

function textListHtml(title: string, text: string): string {
  const parts = text
    .split(" · ")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return "";
  return `<div class="text-block"><h4>${title}</h4><ul>${parts.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul></div>`;
}

function linksHtml(r: Route, detail: RouteDetail | null): string {
  const links: Record<string, string> = { ...(detail?.links ?? {}) };
  if (!links.map_geo_admin && r.start)
    links.map_geo_admin = mapGeoAdminUrl(r.start.lat, r.start.lon);
  if (!links.osm_relation && r.osm_relation?.url) links.osm_relation = r.osm_relation.url;
  if (!links.website && r.osm_relation?.website) links.website = r.osm_relation.website;
  const items = Object.entries(links)
    .map(([k, url]) => [k, safeUrl(url)] as const)
    .filter((x): x is readonly [string, string] => !!x[1])
    .map(([k, url]) => `<li>${extLink(url, LINK_LABELS[k] ?? k)}</li>`)
    .join("");
  return `<section class="detail-section detail-links" aria-labelledby="links-title">
    <h3 class="section-title" id="links-title">Offizielle Stellen &amp; Karten</h3>
    ${items ? `<ul class="link-list">${items}</ul>` : ""}
    <p class="section-hint">${I.info}Wetter und Sperrungen vor der Tour bei den offiziellen Stellen prüfen – die App zeigt keine Live-Daten.</p>
  </section>`;
}

/** "Anreise und Rückreise": stops at both ends plus route-planner links (logic/travel.ts). */
function travelHtml(r: Route, pois: Poi[] | null = null): string {
  if (!r.start) return "";
  const from = getState().filters.start;
  const endPt = r.end ?? r.start;
  const parkStart = pois ? parkingNear(pois, r.start) : null;
  const parkEnd = pois ? parkingNear(pois, endPt) : null;
  const { there, back } = travelLinks(r, from, {
    start: parkStart?.poi ?? null,
    end: parkEnd?.poi ?? null,
  });
  const nf = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
  const parkLine = (label: string, p: ReturnType<typeof parkingNear>) => {
    if (!pois) return "";
    if (!p)
      return `<div><dt>${label}</dt><dd><span class="muted">kein öffentlicher Parkplatz in OpenStreetMap erfasst (bis 400 m)</span></dd></div>`;
    // fee and capacity only as tagged in OSM, else "Gebühr ungeprüft" (Nr. 111)
    const fee = parkingFee(p.poi);
    const cap = capacityText(p.poi.tags.capacity);
    const extra = [
      p.poi.name ? escapeHtml(p.poi.name) : null,
      `${nf.format(Math.max(10, Math.round(p.distM / 10) * 10))} m entfernt`,
      escapeHtml(fee ?? "Gebühr ungeprüft"),
      cap,
      p.poi.tags.park_ride && p.poi.tags.park_ride !== "no" ? "Park+Rail" : null,
    ].filter(Boolean);
    const osm = safeUrl(p.poi.osm);
    return `<div><dt>${label}</dt><dd>${extra.join(" · ")}${osm ? ` ${extLink(osm, "OSM")}` : ""}</dd></div>`;
  };
  const link = (l: TravelLink) =>
    `<li>${extLink(l.url, `${l.label}${from && l.label.endsWith("Start") ? ` ab ${from.name}` : ""}${l.label.endsWith("zurück") && from ? ` nach ${from.name}` : ""}`)}</li>`;
  const endName = (r.end ?? r.start).name;
  const loop = r.type !== "one-way";
  return `<section class="detail-section detail-travel" aria-labelledby="travel-title">
    <h3 class="section-title" id="travel-title">Anreise und Rückreise</h3>
    <dl class="travel-ends">
      <div><dt>Hin: Start</dt><dd>${escapeHtml(r.start.name)}${r.pt_start ? `<span class="muted"> · ÖV: ${escapeHtml(r.pt_start)}</span>` : '<span class="muted"> · keine Haltestelle in der Nähe</span>'}</dd></div>
      <div><dt>Zurück: ${loop ? "Ziel = Start" : "Ziel"}</dt><dd>${escapeHtml(endName)}${(loop ? r.pt_start : r.pt_end) ? `<span class="muted"> · ÖV: ${escapeHtml((loop ? r.pt_start : r.pt_end) ?? "")}</span>` : '<span class="muted"> · keine Haltestelle in der Nähe</span>'}</dd></div>
      ${parkLine("Parkplatz beim Start", parkStart)}
      ${r.type === "one-way" ? parkLine("Parkplatz beim Ziel", parkEnd) : ""}
    </dl>
    <ul class="link-list">${there.map(link).join("")}${back.map(link).join("")}</ul>
    <p class="section-hint">${I.info}${
      from
        ? `Verbindungen ab „${escapeHtml(from.name)}“ (Feld „Start ab“).`
        : "Ohne „Start ab“ fragt der Routenplaner nach deinem Standort. Für die Rückreise oben einen Startort wählen."
    } Die Links öffnen Google Maps; mit dem Auto geht es direkt zum Parkplatz beim Start, falls einer erfasst ist. Fahrpläne und Parkregeln vor der Tour prüfen.</p>
  </section>`;
}

function checksHtml(detail: RouteDetail | null): string {
  const checks = detail?.checks ?? [];
  return checks.length
    ? `<ul class="detail-checks" aria-label="Hinweise zu dieser Route">${checks
        .map((c) => `<li>${I.info}<span>${escapeHtml(c)}</span></li>`)
        .join("")}</ul>`
    : "";
}

function aboutHtml(detail: RouteDetail | null): string {
  if (!detail || !(detail.highlights || detail.notes)) return "";
  return `<section class="detail-section" aria-labelledby="about-title"><h3 class="section-title" id="about-title">Highlights &amp; Hinweise</h3>${textListHtml("Highlights", detail.highlights)}${textListHtml("Hinweise", detail.notes)}</section>`;
}

/** Fill the parts that come from the track file (RouteDetail). */
function fillDetail(el: HTMLElement, r: Route, detail: RouteDetail | null): void {
  const put = (sel: string, html: string) => {
    const slot = el.querySelector(sel);
    if (!slot) return;
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    slot.replaceWith(tpl.content);
  };
  put(".detail-checks-slot", checksHtml(detail));
  put(".detail-about-slot", aboutHtml(detail));
  put(".detail-sources-slot", sourcesHtml(r, detail));
  put(".detail-links-slot", linksHtml(r, detail));
}

function detailHtml(r: Route): string {
  const hasTrack = !!r.track;
  return `<div class="detail-bar">
      <button type="button" class="btn detail-back">${I.back}Zurück zur Liste</button>
    </div>
    <article class="detail-body" aria-labelledby="detail-title">
      ${headerHtml(r)}
      ${
        hasTrack
          ? figuresHtml(r)
          : `<div class="detail-reason" role="note"><p><strong>Kein gesicherter Routenverlauf.</strong></p><p>${escapeHtml(r.status_note || "Für diese Route liegen keine geprüften Daten vor.")}</p><p>Distanz, Gehzeit und Höhenprofil werden deshalb nicht angezeigt.</p></div>`
      }
      <div class="detail-profile-slot"></div>
      <div class="detail-actions" role="group" aria-label="Aktionen">
        ${hasTrack ? `<button type="button" class="btn btn-primary act-phone">${I.phone}Aufs Handy</button>` : ""}
        ${hasTrack ? `<button type="button" class="btn act-gpx">${I.download}GPX herunterladen</button>` : ""}
        <button type="button" class="btn act-compare" aria-pressed="false">${I.compare}Zum Vergleich</button>
        ${hasTrack ? `<button type="button" class="btn act-fit">${I.map}Auf Karte zeigen</button>` : ""}
        ${hasTrack ? `<button type="button" class="btn act-3d">${I.mountain}Route in 3D ansehen</button>` : ""}
        ${hasTrack ? `<button type="button" class="btn act-sim" title="In Augenhöhe automatisch ablaufen (Wandersimulator)">${I.walk}Ablaufen</button>` : ""}
      </div>
      <section class="home-detail-slot" hidden></section>
      ${hasTrack ? plannerHtml() : ""}
      ${travelHtml(r)}
      <div class="detail-lifts-slot"></div>
      <div class="detail-about-slot"></div>
      <div class="detail-photos-slot"></div>
      <div class="detail-pois-slot"></div>
      ${mineHtml(r)}
      <div class="detail-sources-slot"></div>
      <div class="detail-links-slot"></div>
    </article>`;
}

export function mountDetail(
  detailEl: HTMLElement,
  listViewEl: HTMLElement,
  profileDockEl: HTMLElement,
): void {
  let current: string | null = null;
  let returnFocus: HTMLElement | null = null;
  let chart: ProfileChart | null = null;
  let token = 0;
  let noteTimer: number | undefined;
  let flushNote: (() => void) | null = null;
  let dockOpen = true;
  const mq = matchMedia(MOBILE);

  /* ---------- profile card (lives in the map dock on desktop, in the detail on mobile) ---------- */
  const card = document.createElement("section");
  card.className = "profile-card";
  card.setAttribute("aria-labelledby", "profile-title");
  card.innerHTML = `<div class="profile-head">
      <h2 class="profile-title" id="profile-title">Höhenprofil</h2>
      <p class="profile-sum"></p>
      <button type="button" class="btn btn-icon profile-toggle" aria-expanded="true" aria-controls="profile-body" aria-label="Höhenprofil einklappen">${I.chevron}</button>
      <button type="button" class="btn btn-icon profile-close" aria-label="Route abwählen" title="Route abwählen (Esc)">${I.close}</button>
    </div>
    <div class="profile-body" id="profile-body">
      <p class="visually-hidden profile-desc"></p>
      <div class="profile-host"></div>
    </div>`;
  const cardBody = card.querySelector<HTMLElement>(".profile-body")!;
  const cardHost = card.querySelector<HTMLElement>(".profile-host")!;
  const cardToggle = card.querySelector<HTMLButtonElement>(".profile-toggle")!;
  cardToggle.addEventListener("click", () => {
    dockOpen = !dockOpen;
    syncDockOpen();
    if (!dockOpen) setState({ profileHoverKm: null });
  });
  card
    .querySelector(".profile-close")!
    .addEventListener("click", () => setState({ selectedId: null }));
  function syncDockOpen(): void {
    cardToggle.setAttribute("aria-expanded", String(dockOpen));
    cardToggle.setAttribute(
      "aria-label",
      dockOpen ? "Höhenprofil einklappen" : "Höhenprofil ausklappen",
    );
    cardBody.hidden = !dockOpen;
    card.classList.toggle("is-collapsed", !dockOpen);
  }

  function placeProfile(): void {
    if (!chart) {
      card.remove();
      profileDockEl.hidden = true;
      return;
    }
    // the profile lives in the route panel on the left, next to the figures – the map stays free
    const slot = detailEl.querySelector(".detail-profile-slot");
    profileDockEl.hidden = true;
    if (slot) slot.append(card);
  }
  mq.addEventListener("change", placeProfile);

  function showProfile(r: Route, t: TrackFeature): void {
    const one = t.properties.profile;
    if (!one || one.d.length < 2) return;
    // there-and-back: the way back too, so the turnaround and what follows are visible
    const p = walkedProfile(one, r);
    const turn =
      p !== one
        ? ([one.lon[one.lon.length - 1], one.lat[one.lat.length - 1]] as [number, number])
        : t.properties.display?.turnaround;
    // ridge stretches (km of the stored profile); there and back: mirrored on the way back
    const oneKm = one.d[one.d.length - 1] / 1000;
    const segs = r.ridge?.segments_km ?? [];
    const ridge =
      p !== one
        ? [...segs, ...segs.map(([a, b]) => [2 * oneKm - b, 2 * oneKm - a] as [number, number])]
        : segs;
    chart = createProfileChart(
      p,
      t.properties.pois,
      (km) => {
        if (getState().profileHoverKm !== km) setState({ profileHoverKm: km });
      },
      p !== one
        ? { km: one.d[one.d.length - 1] / 1000, z: one.z[one.z.length - 1], kind: "turnaround" }
        : profileSplit(p, turn),
      r.id,
      { ridge, bands: true },
    );
    cardHost.replaceChildren(chart.el);
    // "Weg" band: the route matched to the network (worker), filled in when ready
    const mine = chart;
    loadWayBand(p)
      .then((b) => {
        if (chart === mine) mine.setWayBand(b);
      })
      .catch(() => {
        if (chart === mine) mine.setWayBand(null);
      });
    const lenKm = p.d[p.d.length - 1] / 1000;
    card.querySelector(".profile-sum")!.textContent =
      `${r.name} · ${fmtKm(lenKm)}${p !== one ? " (hin und zurück)" : ""}`;
    let hi = -Infinity;
    for (const z of p.z) hi = Math.max(hi, z);
    card.querySelector(".profile-desc")!.textContent =
      `Höhenprofil über ${fmtKm(lenKm)}: Start auf ${fmtInt(p.z[0])} m, Ziel auf ${fmtInt(p.z[p.z.length - 1])} m, höchster Punkt ${fmtInt(hi)} m ü. M.${ridge.length ? ` Gratabschnitte: ${ridge.map(([a, b]) => `km ${fmtKm(a).replace(" km", "")} bis ${fmtKm(b)}`).join(", ")}.` : ""}`;
    syncDockOpen();
    placeProfile();
  }

  function hideProfile(): void {
    chart?.destroy();
    chart = null;
    placeProfile();
  }

  /* ---------- open / close ---------- */
  function open(id: string): void {
    const r = routeById(id);
    if (!r) {
      setState({ selectedId: null });
      return;
    }
    const wasOpen = current != null;
    flushNote?.();
    hideProfile();
    if (!wasOpen) {
      const a = document.activeElement;
      returnFocus = a instanceof HTMLElement && listViewEl.contains(a) ? a : null;
    }
    current = id;
    const my = ++token;
    detailEl.innerHTML = detailHtml(r);
    wire(r);
    fillLiftsSlot(detailEl, r, () => my === token);
    const homeSlot = detailEl.querySelector<HTMLElement>(".home-detail-slot");
    if (homeSlot) mountHomeDetail(homeSlot, r);
    syncMine();
    syncCompare();
    listViewEl.hidden = true;
    detailEl.hidden = false;
    detailEl.closest(".panel")?.scrollTo({ top: 0 });
    detailEl.querySelector<HTMLElement>("#detail-title")?.focus({ preventScroll: true });
    history.replaceState(null, "", `#route=${id}`);

    if (r.track) {
      loadTrack(r.id)
        .then((t) => {
          if (my !== token) return;
          fillDetail(detailEl, r, t.properties.detail ?? null);
          showProfile(r, t);
          setPlannedDay(null); // opening hours: today until a day is chosen in "Tag planen"
          const plan = detailEl.querySelector<HTMLElement>(".detail-plan");
          if (plan) fillPlanner(plan, r, t, () => my === token);
          // with the track's POIs: car parks at start/end, car links straight to them
          const travel = detailEl.querySelector(".detail-travel");
          if (travel) {
            const tpl = document.createElement("template");
            tpl.innerHTML = travelHtml(r, t.properties.pois ?? []);
            travel.replaceWith(tpl.content);
          }
          const pois = t.properties.pois ?? [];
          void loadPhotos().then((ix) => {
            if (my !== token || !ix) return;
            detailEl.querySelector(".detail-photos-slot")?.replaceWith(
              renderPhotoGallery(routeGallery(ix, r.id), {
                onShow: showPhotoPlace,
                onHighlight: (p) => {
                  const i = p ? pois.findIndex((q) => osmIdOf(q.osm) === p.id) : -1;
                  highlightPoi(i >= 0 ? i : null);
                },
              }),
            );
          });
          // "Unterwegs" with the map's categories (huts.json, loaded with the map anyway);
          // without it the route's own kinds
          void hutsById().then((huts) => {
            if (my !== token) return;
            const sec = renderPoiSection(
              pois,
              {
                onHighlight: highlightPoi,
                onShow: showPoi,
              },
              t.properties.osm_extract?.timestamp ?? null,
              huts,
            );
            detailEl.querySelector(".detail-pois-slot")?.replaceWith(sec);
            markCrosses(sec, pois);
          });
        })
        .catch(() => {
          if (my !== token) return;
          fillDetail(detailEl, r, null);
          showToast("Routenverlauf konnte nicht geladen werden.");
        });
    } else {
      fillDetail(detailEl, r, null);
    }
  }

  function close(prevId: string | null): void {
    flushNote?.();
    token++;
    current = null;
    hideProfile();
    highlightPoi(null);
    detailEl.hidden = true;
    detailEl.replaceChildren();
    listViewEl.hidden = false;
    if (/route=/.test(location.hash))
      history.replaceState(null, "", location.pathname + location.search);
    restoreFocus(prevId);
  }

  function restoreFocus(prevId: string | null): void {
    let target: HTMLElement | null = returnFocus?.isConnected ? returnFocus : null;
    if (!target && prevId) {
      const sel = `[data-id="${CSS.escape(prevId)}"], [data-route-id="${CSS.escape(prevId)}"]`;
      const card = listViewEl.querySelector<HTMLElement>(sel);
      target = card?.matches("a, button, [tabindex]")
        ? card
        : (card?.querySelector<HTMLElement>("a, button, [tabindex]") ?? null);
    }
    if (!target) target = document.getElementById("route-panel");
    returnFocus = null;
    target?.focus();
  }

  /* ---------- events ---------- */
  function wire(r: Route): void {
    detailEl.querySelector(".detail-back")!.addEventListener("click", () => {
      setState({ selectedId: null });
    });
    detailEl.querySelector(".act-phone")?.addEventListener("click", async () => {
      try {
        openPhoneDialog(r, await loadTrack(r.id));
      } catch {
        showToast("Route konnte nicht geladen werden.");
      }
    });
    detailEl.querySelector(".act-gpx")?.addEventListener("click", async () => {
      try {
        if ((await downloadGpx(r, await loadTrack(r.id))) === "saved")
          showToast("GPX gespeichert.");
      } catch (err) {
        showToast(typeof err === "string" ? err : "GPX konnte nicht erstellt werden.");
      }
    });
    detailEl.querySelector(".act-compare")!.addEventListener("click", () => toggleCompare(r.id));
    detailEl.querySelector(".act-fit")?.addEventListener("click", () => fitSelection(true));
    detailEl.querySelector(".act-3d")?.addEventListener("click", () => viewSelectionIn3d());
    detailEl.querySelector(".act-sim")?.addEventListener("click", async () => {
      try {
        simulateCatalogRoute(r, await loadTrack(r.id));
      } catch {
        showToast("Route konnte nicht geladen werden.");
      }
    });

    // Meine Wanderung
    detailEl
      .querySelectorAll<HTMLInputElement>(".rating-stars input")
      .forEach((inp) =>
        inp.addEventListener("change", () => updateUser(r.id, { rating: Number(inp.value) })),
      );
    detailEl.querySelector(".rating-clear")!.addEventListener("click", () => {
      updateUser(r.id, { rating: undefined });
      detailEl.querySelector<HTMLInputElement>(".rating-stars input")?.focus();
    });
    wireHikeQuick(detailEl, r.id);
    detailEl.querySelectorAll<HTMLButtonElement>(".toggle-btn").forEach((b) =>
      b.addEventListener("click", () => {
        const flag = b.dataset.flag as "wish" | "bookmarked";
        const on = b.getAttribute("aria-pressed") !== "true";
        updateUser(r.id, { [flag]: on || undefined });
      }),
    );
    const note = detailEl.querySelector<HTMLTextAreaElement>(".note-input")!;
    const save = () => {
      window.clearTimeout(noteTimer);
      flushNote = null;
      const v = note.value.trim() ? note.value : undefined;
      if ((getState().user[r.id]?.note ?? undefined) !== v) updateUser(r.id, { note: v });
    };
    note.addEventListener("input", () => {
      window.clearTimeout(noteTimer);
      flushNote = save;
      noteTimer = window.setTimeout(save, 700);
    });
    note.addEventListener("blur", save);
  }

  function syncMine(): void {
    if (!current) return;
    const u: UserRouteData = getState().user[current] ?? {};
    const rating = u.rating ?? 0;
    detailEl.querySelectorAll<HTMLInputElement>(".rating-stars input").forEach((inp) => {
      const v = Number(inp.value);
      inp.checked = v === rating;
      inp.nextElementSibling?.classList.toggle("on", v <= rating);
    });
    const clear = detailEl.querySelector<HTMLButtonElement>(".rating-clear");
    if (clear) clear.hidden = !rating;
    syncHikeQuick(detailEl, current);
    detailEl.querySelectorAll<HTMLButtonElement>(".toggle-btn").forEach((b) => {
      b.setAttribute("aria-pressed", String(!!u[b.dataset.flag as "wish" | "bookmarked"]));
    });
    const note = detailEl.querySelector<HTMLTextAreaElement>(".note-input");
    if (note && document.activeElement !== note) note.value = u.note ?? "";
  }

  function syncCompare(): void {
    if (!current) return;
    const b = detailEl.querySelector<HTMLButtonElement>(".act-compare");
    if (!b) return;
    const on = getState().compareIds.includes(current);
    b.setAttribute("aria-pressed", String(on));
    b.lastChild!.textContent = on ? "Im Vergleich" : "Zum Vergleich";
  }

  // Esc anywhere deselects the route (not while a dialog, menu or map popup handles it)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !getState().selectedId) return;
    if (document.querySelector("dialog[open], .maplibregl-popup")) return;
    e.preventDefault();
    setState({ selectedId: null });
  });

  subscribe((s, prev) => {
    if (s.selectedId !== prev.selectedId) {
      if (s.selectedId) open(s.selectedId);
      else close(prev.selectedId);
      return;
    }
    if (!current) return;
    if (s.user !== prev.user) syncMine();
    if (s.compareIds !== prev.compareIds) syncCompare();
  });

  // deep links typed or pasted into the address bar (replaceState above does not fire this)
  window.addEventListener("hashchange", () => {
    const m = /route=([a-z0-9-]+)/.exec(location.hash);
    const id = m && routeById(m[1]) ? m[1] : null;
    if (id !== getState().selectedId) setState({ selectedId: id });
  });

  const initial = getState().selectedId;
  if (initial) open(initial);
}

let hutsMap: Promise<ReadonlyMap<string, HutRec> | null> | null = null;
/** data/huts.json by id (same file as the map symbols), null if it cannot be read */
function hutsById(): Promise<ReadonlyMap<string, HutRec> | null> {
  hutsMap ??= loadHuts().then((d) => (d ? new Map(d.huts.map((h) => [h.id, h])) : null));
  return hutsMap;
}

/** summits of the list with a cross in OSM (`summit:cross=yes`): "Gipfelkreuz (OpenStreetMap)" */
function markCrosses(sec: HTMLElement, pois: Poi[]): void {
  if (!sec.querySelector("[data-cross]")) return;
  void loadCrosses().then((rows) => {
    for (const el of sec.querySelectorAll<HTMLElement>("[data-cross]")) {
      const p = pois[Number(el.dataset.cross)];
      if (!p || !crossAt(rows, p.lon, p.lat, p.name)) continue;
      el.textContent = CROSS_TEXT;
      el.hidden = false;
    }
  });
}

/** "Jetzt (Dezember): ausserhalb der geschätzten Saison" – checked automatically against today. */
function seasonNow(r: Route): string {
  if (!r.season) return "";
  const m = new Date().getMonth() + 1;
  const name = MONTHS[m - 1];
  return seasonCovers(r.season, m)
    ? `jetzt (${name}) in der Saison – Schneelage prüfen`
    : `jetzt (${name}) ausserhalb der Saison`;
}

/** Operator figure (OSM relation) as a comparison note, e.g. "Angabe Betreiber (OSM): 52,0 km". */
function officialNote(
  r: Route,
  k: "distance_km" | "ascent_m" | "descent_m" | "duration_h",
): string {
  const v = r.official?.[k];
  if (v == null) return "";
  const txt = k === "distance_km" ? fmtKm(v) : k === "duration_h" ? fmtDuration(v) : fmtM(v);
  return `Angabe Betreiber (OSM): ${escapeHtml(txt)}`;
}
