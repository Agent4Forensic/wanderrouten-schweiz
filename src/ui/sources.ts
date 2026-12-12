import type { Route, RouteDetail } from "../types";
import { MONTHS, escapeHtml, fmtDuration, fmtKm, fmtM } from "./format";
import {
  FIELD_LABEL,
  METHOD_LABEL,
  SAC_LABEL,
  TYPE_LABEL,
  VERIFICATION_HINT,
  VERIFICATION_LABEL,
} from "./labels";

/** Only http(s) URLs may become links (data could hold anything). */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Short readable link text: host without "www." (+ first path segment for code hosts). */
export function linkText(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const UNCHECKED = new Set(["season", "family_friendly"]);

/** Displayed value of a route field in the sources table. */
export function fieldValue(route: Route, field: string): string {
  switch (field) {
    case "track":
      return METHOD_LABEL[route.track_method];
    case "distance_km":
      return fmtKm(route.distance_km);
    case "ascent_m":
      return fmtM(route.ascent_m);
    case "descent_m":
      return fmtM(route.descent_m);
    case "duration_h":
      return fmtDuration(route.duration_h);
    case "sac":
      return route.sac ? SAC_LABEL[route.sac] : "ohne Angabe";
    case "start":
      return route.start?.name ?? "–";
    case "end":
      return route.end?.name ?? "–";
    case "type":
      return TYPE_LABEL[route.type];
    case "season":
      return route.season
        ? `${MONTHS[route.season.from - 1]}–${MONTHS[route.season.to - 1]} (Schätzung)`
        : "ungeprüft";
    case "family_friendly":
      return route.family_friendly == null
        ? "ungeprüft"
        : route.family_friendly
          ? "ja (Schätzung)"
          : "nein (Schätzung)";
    case "official":
      return officialText(route.official) ?? "–";
    default:
      return "–";
  }
}

/** "52,0 km · 1'550 m auf · 1'300 m ab" from the operator figures; null if none. */
export function officialText(o: Route["official"]): string | null {
  if (!o) return null;
  const parts = [
    o.distance_km != null ? fmtKm(o.distance_km) : null,
    o.duration_h != null ? fmtDuration(o.duration_h) : null,
    o.ascent_m != null ? `${fmtM(o.ascent_m)} auf` : null,
    o.descent_m != null ? `${fmtM(o.descent_m)} ab` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

const fmtDate = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso || "–";
};

/** "Quellen & Prüfstatus" panel as HTML (all data escaped). */
export function sourcesHtml(route: Route, detail: RouteDetail | null): string {
  const sources = detail?.sources ?? [];
  const rows = sources.filter((s) => !UNCHECKED.has(s.field));
  // season / family are always listed last: estimates (DECISIONS 39) or explicitly unchecked
  for (const f of UNCHECKED) {
    const s = sources.find((x) => x.field === f);
    rows.push(s ?? { field: f, url: "", retrieved: "", note: "keine offene Quelle – ungeprüft" });
  }
  const body = rows
    .map((s) => {
      const url = safeUrl(s.url);
      const src = url
        ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(linkText(url))}</a>`
        : s.url
          ? `<code>${escapeHtml(s.url)}</code>`
          : "–";
      const unchecked = UNCHECKED.has(s.field);
      const value = unchecked
        ? `<span class="tag-unchecked">ungeprüft</span>`
        : escapeHtml(fieldValue(route, s.field));
      return `<div role="row" class="src-row${unchecked ? " is-unchecked" : ""}">
        <span role="rowheader" class="src-field">${escapeHtml(FIELD_LABEL[s.field] ?? s.field)}</span>
        <span role="cell" class="src-value" data-label="Wert">${value}</span>
        <span role="cell" class="src-link" data-label="Quelle">${src}</span>
        <span role="cell" class="src-date" data-label="Abgerufen">${escapeHtml(fmtDate(s.retrieved))}</span>
        <span role="cell" class="src-note" data-label="Hinweis">${escapeHtml(s.note ?? "–")}</span>
      </div>`;
    })
    .join("");

  const rel = route.osm_relation;
  const relUrl = safeUrl(rel?.url);
  const relLine =
    rel && relUrl
      ? `<p class="src-rel">OSM-Routenrelation: <a href="${escapeHtml(relUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(rel.name ?? `r${rel.id}`)} (r${rel.id})</a>${rel.network ? ` · Netz ${escapeHtml(rel.network)}` : ""}</p>`
      : "";

  return `<details class="detail-section sources">
    <summary><h3 class="section-title">Quellen &amp; Prüfstatus</h3></summary>
    <div class="sources-body">
      <p class="src-status"><span class="verif verif-${route.verification}">${escapeHtml(VERIFICATION_LABEL[route.verification])}</span>
        ${escapeHtml(VERIFICATION_HINT[route.verification])}</p>
      <p>Verlauf: <strong>${escapeHtml(METHOD_LABEL[route.track_method])}</strong>. ${escapeHtml(METHOD_HINT[route.track_method])}</p>
      ${relLine}
      ${detail ? "" : `<p class="src-loading">Quellenangaben werden geladen …</p>`}
      ${
        rows.length
          ? `<div role="table" class="src-table" aria-label="Quellen je Feld">
        <div role="row" class="src-row src-head">
          <span role="columnheader">Feld</span><span role="columnheader">Wert</span><span role="columnheader">Quelle</span><span role="columnheader">Abgerufen</span><span role="columnheader">Hinweis</span>
        </div>${body}</div>`
          : ""
      }
      <p class="src-foot">Routen- und POI-Daten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap-Mitwirkende</a> (ODbL), Höhen © swisstopo.</p>
    </div>
  </details>`;
}

const METHOD_HINT: Record<Route["track_method"], string> = {
  relation: "Der Verlauf stammt direkt aus einer in OpenStreetMap erfassten Wanderroute.",
  clipped: "Ausschnitt einer OSM-Wanderroute zwischen Start und Ziel.",
  routed:
    "Weg im OSM-Wegnetz zwischen Start und Ziel, mit Vorrang für das signalisierte Wanderwegnetz (swisstopo swissTLM3D) – vor Ort mit der Wegweisung abgleichen.",
  none: "Für diese Route wurde kein gesicherter Verlauf gefunden.",
};
