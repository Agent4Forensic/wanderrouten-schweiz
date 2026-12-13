import { TRANSIT_MINUTES, transitKm, transitPresetFor } from "../logic/transit";
import { tierCounts } from "../logic/filter";
import { currentSeason, sanitizeMonths } from "../logic/filterstate";
import { STAR_OPTIONS } from "../logic/stars";
import { buildPlaceOptions, searchPlaces, type PlaceOption } from "../logic/places";
import { getState, setFilters, subscribe } from "../state/store";
import {
  SCENERY_HINT,
  SCENERY_LABEL,
  SCENERY_TAGS,
  type SceneryTag,
  ALL_TIERS,
  DEFAULT_FILTERS,
  RADII_KM,
  RADIUS_RANGE,
  type Filters,
  type NetLevel,
  type Place,
  type RouteType,
  type Sac,
  type StartPlace,
  type Tier,
} from "../types";
import { escapeHtml } from "./format";
import { ICON } from "./icons";
import { NET_LEVEL_LABEL, SAC_COLOR, SAC_LABEL, TIER_HINT, TIER_LABEL, TYPE_LABEL } from "./labels";

/** on/off filters of the quick row (data-flag) */
type FlagKey = "view" | "ptStart" | "known" | "ridge";

const SACS: Sac[] = ["T1", "T2", "T3", "T4", "T5", "T6"];
const HOURS = [2, 3, 4, 5, 6, 8];
const LEN_KM = [3, 5, 8, 10, 12, 15, 20, 25, 30, 40];
const nfStar = new Intl.NumberFormat("de-CH", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const ASCENT_M = [300, 500, 800, 1000, 1500];
const HIGH_M = [500, 800, 1000, 1200, 1500, 1800, 2000, 2200, 2500, 2800, 3000];
const TYPES: RouteType[] = ["loop", "one-way", "out-and-back"];
const NETS: NetLevel[] = ["national", "regional", "lokal"];
/**
 * Month colours after the Swiss year: cold blue in winter, green in spring, warm orange in high
 * summer, brown in autumn. Dark enough for white text when chosen.
 */
const MONTH_COLORS = [
  "#2f5f9e",
  "#3a6aa8",
  "#3d7c8c",
  "#3d7a57",
  "#577a26",
  "#866a00",
  "#a35200",
  "#9e4810",
  "#8c5d12",
  "#7a582c",
  "#566479",
  "#34578e",
];

const MONTH_NAMES = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];
export const LIST_LABEL: Record<Filters["list"], string> = {
  all: "Alle Routen",
  bookmarked: "Merkliste",
  wish: "Will ich noch",
  done: "Erledigt",
  open: "Noch nicht gemacht",
};
const KIND_LABEL: Record<StartPlace["kind"], string> = {
  city: "Stadt",
  station: "Bahnhof",
  geo: "Standort",
};
const MAX_OPTIONS = 40;
const nfInt = new Intl.NumberFormat("de-CH");

const opt = (value: string, label: string) =>
  `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;

/** Reset all filters incl. the full-text query (also used by the list's empty state). */
export function resetFilters(): void {
  setFilters({ ...DEFAULT_FILTERS, tiers: [...ALL_TIERS] });
}

/** Visible tier name in the filter (short form; the accessible name stays the full label). */
const tierName = (t: Tier): string =>
  t === "osm"
    ? `<span class="visually-hidden">Weitere </span>OSM-Routen`
    : escapeHtml(TIER_LABEL[t]);

const toggleBtn = (cls: string, data: string, label: string, extra = "") =>
  `<button type="button" class="tgl ${cls}" ${data} aria-pressed="false"${extra}>${label}</button>`;

export function mountFilters(
  el: HTMLElement,
  searchInput: HTMLInputElement,
  places: Promise<Place[]>,
): void {
  const regions = [...new Set(getState().routes.map((r) => r.region))].sort((a, b) =>
    a.localeCompare(b, "de-CH"),
  );
  el.setAttribute("role", "search");
  el.setAttribute("aria-label", "Routen filtern");
  el.innerHTML = `
    <div class="f-start" role="group" aria-labelledby="f-start-label">
      <div class="f-start-row">
        <div class="f-field f-start-field">
          <label class="f-label" id="f-start-label" for="f-start">Start ab</label>
          <div class="cb">
            ${ICON.pin}
            <input id="f-start" class="cb-input" type="text" role="combobox" autocomplete="off"
              spellcheck="false" aria-autocomplete="list" aria-expanded="false" aria-controls="f-start-list"
              aria-describedby="f-start-hint" placeholder="Ort oder Bahnhof …" />
            <button type="button" class="cb-clear" aria-label="Startort entfernen" hidden>${ICON.close}</button>
            <ul class="cb-list" id="f-start-list" role="listbox" aria-label="Startorte" hidden></ul>
          </div>
        </div>
        <div class="f-field f-radius-field">
          <label class="f-label" for="f-radius">Umkreis</label>
          <div class="f-km">
            <input id="f-radius" class="f-select f-num" type="number" inputmode="numeric"
              min="${RADIUS_RANGE[0]}" max="${RADIUS_RANGE[1]}" step="1" aria-describedby="f-radius-unit" />
            <span class="f-unit" id="f-radius-unit">km</span>
          </div>
        </div>
      </div>
      <div class="f-start-tools">
        <input id="f-radius-range" class="f-range" type="range" min="${RADIUS_RANGE[0]}" max="${RADIUS_RANGE[1]}" step="1"
          list="f-radius-marks" aria-label="Umkreis in Kilometern" />
        <button type="button" class="btn f-geo">${ICON.locate}Mein Standort</button>
      </div>
      <div class="f-transit" role="group" aria-labelledby="f-transit-label">
        <span class="f-label f-transit-label" id="f-transit-label">Mit Bus und Bahn in</span>
        ${TRANSIT_MINUTES.map(
          (m) =>
            `<button type="button" class="tgl f-transit-btn" data-min="${m}" aria-pressed="false" title="≈ ${transitKm(m)} km Luftlinie (Schätzung)">${m < 60 ? `${m} min` : `${m / 60} h`.replace(".5", "½")}</button>`,
        ).join("")}
      </div>
      <p class="f-hint f-transit-note" aria-live="polite" hidden></p>
      <datalist id="f-radius-marks">${RADII_KM.map((k) => `<option value="${k}"></option>`).join("")}</datalist>
      <p class="f-hint" id="f-start-hint" aria-live="polite">Luftlinie zum Startpunkt der Route.</p>
    </div>
    <fieldset class="f-tiers">
      <legend class="f-label">Quelle</legend>
      <div class="tgl-row tier-grid">
        ${ALL_TIERS.map((t) =>
          toggleBtn(
            `tgl-tier tgl-tier-${t}`,
            `data-tier="${t}"`,
            `<span class="tgl-name">${tierName(t)}</span><span class="tgl-n" aria-hidden="true"></span><span class="visually-hidden tgl-n-sr"></span>`,
            ` title="${escapeHtml(TIER_HINT[t])}"`,
          ),
        ).join("")}
      </div>
    </fieldset>
    <fieldset class="f-sac">
      <legend class="f-label">Schwierigkeit <abbr title="Schweizer Alpen-Club">SAC</abbr></legend>
      <div class="sac-chips">
        ${SACS.map(
          (s) => `<button type="button" class="sac-chip" data-sac="${s}" aria-pressed="false"
            style="--sac:${SAC_COLOR[s]};--sac-ink:${s === "T1" ? "var(--stone-900)" : "#fff"}" title="${escapeHtml(SAC_LABEL[s])}">
            <span class="sac-dot" aria-hidden="true"></span>${s}<span class="visually-hidden"> ${escapeHtml(SAC_LABEL[s].slice(3))}</span></button>`,
        ).join("")}
      </div>
    </fieldset>
    <div class="f-grid">
      <fieldset class="f-pair">
        <legend class="f-label">Länge <span class="f-unit-note">km</span></legend>
        <div class="f-pair-row">
          <label class="visually-hidden" for="f-dist-min">Länge mindestens (km)</label>
          <select id="f-dist-min" class="f-select">
            ${opt("", "ab egal")}${LEN_KM.map((k) => opt(String(k), `ab ${k}`)).join("")}
          </select>
          <label class="visually-hidden" for="f-dist">Länge höchstens (km)</label>
          <select id="f-dist" class="f-select">
            ${opt("", "bis egal")}${LEN_KM.map((k) => opt(String(k), `bis ${k}`)).join("")}
          </select>
        </div>
      </fieldset>
      <fieldset class="f-pair">
        <legend class="f-label" title="Höhe des höchsten Punkts der Route in m ü. M.">Höhe <span class="f-unit-note">m, höchster Punkt<span class="visually-hidden"> der Route</span></span></legend>
        <div class="f-pair-row">
          <label class="visually-hidden" for="f-high-min">Höchster Punkt mindestens (m)</label>
          <select id="f-high-min" class="f-select">
            ${opt("", "ab egal")}${HIGH_M.map((m) => opt(String(m), `ab ${nfInt.format(m)}`)).join("")}
          </select>
          <label class="visually-hidden" for="f-high-max">Höchster Punkt höchstens (m)</label>
          <select id="f-high-max" class="f-select">
            ${opt("", "bis egal")}${HIGH_M.map((m) => opt(String(m), `bis ${nfInt.format(m)}`)).join("")}
          </select>
        </div>
      </fieldset>
      <div class="f-field">
        <label class="f-label" for="f-duration">Gehzeit bis</label>
        <select id="f-duration" class="f-select">
          ${opt("", "egal")}${HOURS.map((h) => opt(String(h), `${h} h`)).join("")}
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="f-ascent">Aufstieg bis</label>
        <select id="f-ascent" class="f-select">
          ${opt("", "egal")}${ASCENT_M.map((m) => opt(String(m), `${nfInt.format(m)} m`)).join("")}
        </select>
      </div>
      <div class="f-field f-span2">
        <label class="f-label" for="f-region">Region</label>
        <select id="f-region" class="f-select">
          ${opt("", "alle Regionen")}${regions.map((r) => opt(r, r)).join("")}
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="f-stars">Sterne ab</label>
        <select id="f-stars" class="f-select" aria-describedby="f-stars-hint">
          ${opt("", "egal")}${STAR_OPTIONS.map((v) => opt(String(v), `${nfStar.format(v)} ★`)).join("")}
        </select>
      </div>
      <p class="f-hint f-stars-hint" id="f-stars-hint">App-Sterne aus Quelle, Bekanntheit, Aussicht, Relief, ÖV und Länge – keine Nutzerbewertungen.</p>
    </div>
    <div class="tgl-row f-quick" role="group" aria-label="Eigenschaften">
      ${toggleBtn("tgl-flag", 'data-flag="view"', `${ICON.view}Aussicht`, ' title="Mindestens ein Aussichtspunkt oder benannter Gipfel am Weg"')}
      ${toggleBtn("tgl-flag", 'data-flag="ptStart"', `${ICON.train}ÖV am Start`, ' title="Bahnhof oder Haltestelle beim Start"')}
      ${toggleBtn("tgl-flag", 'data-flag="known"', `${ICON.award}Bekannt`, ' title="Mit Lexikon-Eintrag (Wikidata) oder kuratierter Klassiker"')}
      ${toggleBtn("tgl-flag", 'data-flag="ridge"', `${ICON.ridge}Gratwanderung`, ' title="Mindestens 1 km und 10 % der Strecke auf einem Grat (kurze Routen: 0,5 km und 25 %) – berechnet aus dem swisstopo-Höhenmodell (Gelände fällt quer zum Weg beidseits ab)"')}
    </div>
    <div class="tgl-row f-scenery" role="group" aria-labelledby="f-scenery-label">
      <span class="f-label" id="f-scenery-label">Highlights</span>
      ${SCENERY_TAGS.map((t) => toggleBtn("tgl-scenery", `data-scenery="${t}"`, SCENERY_LABEL[t], ` title="${SCENERY_HINT[t]}"`)).join("")}
    </div>
    <div class="f-season" role="group" aria-labelledby="f-season-label" aria-describedby="f-season-hint">
      <div class="f-season-head">
        <span class="f-label" id="f-season-label">Saison</span>
        <span class="f-season-quick">
          <button type="button" class="f-season-all" data-season="now" aria-pressed="false" title="Aktueller Monat und die nächsten zwei">Jetzt</button>
          <button type="button" class="f-season-all" data-season="all" aria-pressed="false">Alle Monate</button>
        </span>
      </div>
      <div class="f-season-cells">
        ${MONTH_NAMES.map((m, i) => `<button type="button" class="f-season-cell${i + 1 === new Date().getMonth() + 1 ? " now" : ""}" style="--mc:${MONTH_COLORS[i]}" data-month="${i + 1}" aria-pressed="false" title="${m}${i + 1 === new Date().getMonth() + 1 ? " (jetzt)" : ""}" aria-label="${m}">${m[0]}</button>`).join("")}
      </div>
      <p class="f-hint" id="f-season-hint">Routen, die in einem der gewählten Monate in Saison sind (mehrere wählbar) – geschätzt aus dem höchsten Punkt, Schneelage vor Ort prüfen.</p>
    </div>
    <details class="f-more">
      <summary><span>Weitere Filter</span><span class="f-more-count"></span>${ICON.chevron}</summary>
      <div class="f-more-body">
        <fieldset>
          <legend class="f-label">Routenform</legend>
          <div class="tgl-row">
            ${TYPES.map((t) => toggleBtn("tgl-type", `data-type="${t}"`, escapeHtml(TYPE_LABEL[t]))).join("")}
          </div>
        </fieldset>
        <fieldset>
          <legend class="f-label">Signalisiertes Netz</legend>
          <div class="tgl-row">
            ${NETS.map((n) => toggleBtn("tgl-net", `data-net="${n}"`, escapeHtml(NET_LEVEL_LABEL[n]))).join("")}
          </div>
        </fieldset>
        <div class="f-row">
          <div class="f-field">
            <label class="f-label" for="f-list">Meine Liste</label>
            <select id="f-list" class="f-select">
              ${(Object.keys(LIST_LABEL) as Filters["list"][]).map((k) => opt(k, LIST_LABEL[k])).join("")}
            </select>
          </div>
        </div>
        <div class="f-check">
          <input type="checkbox" id="f-family" aria-describedby="f-family-hint" />
          <label for="f-family">Nur familientaugliche Routen</label>
        </div>
        <p class="f-hint" id="f-family-hint"></p>
      </div>
    </details>
`;

  const q = <T extends Element>(sel: string) => el.querySelector<T>(sel)!;
  const qa = <T extends Element>(sel: string) => [...el.querySelectorAll<T>(sel)];
  const chips = qa<HTMLButtonElement>(".sac-chip");
  const tierBtns = qa<HTMLButtonElement>(".tgl-tier");
  const flagBtns = qa<HTMLButtonElement>(".tgl-flag");
  const typeBtns = qa<HTMLButtonElement>(".tgl-type");
  const netBtns = qa<HTMLButtonElement>(".tgl-net");
  const selDuration = q<HTMLSelectElement>("#f-duration");
  const selRegion = q<HTMLSelectElement>("#f-region");
  const inRadius = q<HTMLInputElement>("#f-radius");
  const rangeRadius = q<HTMLInputElement>("#f-radius-range");
  const selDist = q<HTMLSelectElement>("#f-dist");
  const selDistMin = q<HTMLSelectElement>("#f-dist-min");
  const selStars = q<HTMLSelectElement>("#f-stars");
  const selHighMin = q<HTMLSelectElement>("#f-high-min");
  const selHighMax = q<HTMLSelectElement>("#f-high-max");
  const selAscent = q<HTMLSelectElement>("#f-ascent");
  const seasonBtns = qa<HTMLButtonElement>(".f-season [data-month]");
  const seasonQuick = qa<HTMLButtonElement>(".f-season [data-season]");
  const selList = q<HTMLSelectElement>("#f-list");
  const family = q<HTMLInputElement>("#f-family");
  const familyHint = q<HTMLElement>("#f-family-hint");
  const startHint = q<HTMLElement>("#f-start-hint");
  const geoBtn = q<HTMLButtonElement>(".f-geo");
  const more = q<HTMLDetailsElement>(".f-more");
  const moreCount = q<HTMLElement>(".f-more-count");

  const num = (v: string) => (v === "" ? null : Number(v));
  const toggleIn = <T>(list: T[], v: T, order: T[]): T[] => {
    const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
    return order.filter((x) => next.includes(x));
  };

  chips.forEach((c) =>
    c.addEventListener("click", () =>
      setFilters({ sac: toggleIn(getState().filters.sac, c.dataset.sac as Sac, SACS) }),
    ),
  );
  tierBtns.forEach((b) =>
    b.addEventListener("click", () => {
      const next = toggleIn(getState().filters.tiers, b.dataset.tier as Tier, ALL_TIERS);
      // at least one source stays on: switching off the last one shows that source only
      setFilters({ tiers: next.length ? next : [b.dataset.tier as Tier] });
    }),
  );
  const sceneryBtns = qa<HTMLButtonElement>(".tgl-scenery");
  sceneryBtns.forEach((b) =>
    b.addEventListener("click", () => {
      const t = b.dataset.scenery as SceneryTag;
      const cur = getState().filters.scenery;
      setFilters({ scenery: cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t] });
    }),
  );
  flagBtns.forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.flag as FlagKey;
      setFilters({ [k]: !getState().filters[k] });
    }),
  );
  typeBtns.forEach((b) =>
    b.addEventListener("click", () =>
      setFilters({ types: toggleIn(getState().filters.types, b.dataset.type as RouteType, TYPES) }),
    ),
  );
  netBtns.forEach((b) =>
    b.addEventListener("click", () =>
      setFilters({
        networks: toggleIn(getState().filters.networks, b.dataset.net as NetLevel, NETS),
      }),
    ),
  );
  selDuration.addEventListener("change", () =>
    setFilters({ maxDurationH: num(selDuration.value) }),
  );
  selRegion.addEventListener("change", () => setFilters({ region: selRegion.value || null }));
  const clampKm = (v: string): number | null => {
    const n = Math.round(Number(v));
    if (!v || !Number.isFinite(n)) return null;
    return Math.min(RADIUS_RANGE[1], Math.max(RADIUS_RANGE[0], n));
  };
  const transitBtns = [...el.querySelectorAll<HTMLButtonElement>(".f-transit-btn")];
  transitBtns.forEach((b) =>
    b.addEventListener("click", () => setFilters({ radiusKm: transitKm(Number(b.dataset.min)) })),
  );
  // slider: live while dragging (cheap filter over 1'000 routes); number field: on change/Enter
  rangeRadius.addEventListener("input", () => {
    const km = clampKm(rangeRadius.value);
    if (km != null) setFilters({ radiusKm: km });
  });
  inRadius.addEventListener("change", () => {
    const km = clampKm(inRadius.value);
    if (km != null) setFilters({ radiusKm: km });
    else inRadius.value = String(getState().filters.radiusKm);
  });
  // length range: keep min ≤ max by moving the other end
  selDist.addEventListener("change", () => {
    const max = num(selDist.value);
    const min = getState().filters.minDistanceKm;
    setFilters({
      maxDistanceKm: max,
      ...(max != null && min != null && min > max ? { minDistanceKm: null } : {}),
    });
  });
  selDistMin.addEventListener("change", () => {
    const min = num(selDistMin.value);
    const max = getState().filters.maxDistanceKm;
    setFilters({
      minDistanceKm: min,
      ...(min != null && max != null && max < min ? { maxDistanceKm: null } : {}),
    });
  });
  selStars.addEventListener("change", () => setFilters({ minStars: num(selStars.value) }));
  // height range: keep min ≤ max by clearing the other end
  selHighMin.addEventListener("change", () => {
    const min = num(selHighMin.value);
    const max = getState().filters.maxHighM;
    setFilters({
      minHighM: min,
      ...(min != null && max != null && max < min ? { maxHighM: null } : {}),
    });
  });
  selHighMax.addEventListener("change", () => {
    const max = num(selHighMax.value);
    const min = getState().filters.minHighM;
    setFilters({
      maxHighM: max,
      ...(max != null && min != null && min > max ? { minHighM: null } : {}),
    });
  });
  selAscent.addEventListener("change", () => setFilters({ maxAscentM: num(selAscent.value) }));
  // months toggle one by one; several can be chosen at once
  seasonBtns.forEach((b) =>
    b.addEventListener("click", () => {
      const m = Number(b.dataset.month);
      const cur = getState().filters.months;
      setFilters({
        months: sanitizeMonths(cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]),
      });
    }),
  );
  seasonQuick.forEach((b) =>
    b.addEventListener("click", () =>
      setFilters({ months: b.dataset.season === "now" ? currentSeason() : [] }),
    ),
  );
  selList.addEventListener("change", () => setFilters({ list: selList.value as Filters["list"] }));
  family.addEventListener("change", () => setFilters({ family: family.checked }));

  // full-text search, debounced
  let timer: number | undefined;
  searchInput.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => setFilters({ query: searchInput.value.trim() }), 180);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      window.clearTimeout(timer);
      setFilters({ query: searchInput.value.trim() });
    }
  });

  const startBox = mountStartCombobox(el, places);

  /* ---------- own position: only on explicit click, stays in this browser ---------- */
  geoBtn.addEventListener("click", () => {
    if (!("geolocation" in navigator)) {
      startHint.textContent =
        "Standort ist in diesem Browser nicht verfügbar – bitte Ort eingeben.";
      return;
    }
    geoBtn.disabled = true;
    geoBtn.setAttribute("aria-busy", "true");
    startHint.textContent = "Standort wird ermittelt …";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        geoBtn.disabled = false;
        geoBtn.removeAttribute("aria-busy");
        const { latitude: lat, longitude: lon } = pos.coords;
        const inCh = lat > 45.7 && lat < 47.9 && lon > 5.8 && lon < 10.6;
        setFilters({ start: { name: "Mein Standort", lat, lon, kind: "geo" } });
        startHint.textContent = inCh
          ? "Standort gesetzt (nur lokal verwendet, nicht gespeichert)."
          : "Standort liegt ausserhalb der Schweiz – evtl. keine Routen im Umkreis.";
      },
      (err) => {
        geoBtn.disabled = false;
        geoBtn.removeAttribute("aria-busy");
        startHint.textContent =
          err.code === err.PERMISSION_DENIED
            ? "Standortzugriff nicht erlaubt – bitte Ort oder Bahnhof eingeben."
            : "Standort nicht ermittelbar – bitte Ort oder Bahnhof eingeben.";
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  });

  const secondaryActive = (f: Filters) =>
    (f.types.length ? 1 : 0) +
    (f.networks.length ? 1 : 0) +
    (f.months.length ? 1 : 0) +
    (f.family ? 1 : 0) +
    (f.list !== "all" ? 1 : 0);

  const pressed = (b: HTMLElement, on: boolean) => b.setAttribute("aria-pressed", String(on));

  function syncCounts(): void {
    const { routes, filters, user } = getState();
    const counts = tierCounts(routes, filters, user);
    tierBtns.forEach((b) => {
      const n = counts[b.dataset.tier as Tier];
      b.querySelector(".tgl-n")!.textContent = nfInt.format(n);
      b.querySelector(".tgl-n-sr")!.textContent = ` (${nfInt.format(n)} Routen)`;
    });
  }

  function sync(): void {
    const { filters: f, routes } = getState();
    chips.forEach((c) => pressed(c, f.sac.includes(c.dataset.sac as Sac)));
    tierBtns.forEach((b) => pressed(b, f.tiers.includes(b.dataset.tier as Tier)));
    flagBtns.forEach((b) => pressed(b, !!f[b.dataset.flag as FlagKey]));
    sceneryBtns.forEach((b) => pressed(b, f.scenery.includes(b.dataset.scenery as SceneryTag)));
    typeBtns.forEach((b) => pressed(b, f.types.includes(b.dataset.type as RouteType)));
    netBtns.forEach((b) => pressed(b, f.networks.includes(b.dataset.net as NetLevel)));
    selDuration.value = f.maxDurationH == null ? "" : String(f.maxDurationH);
    selRegion.value = f.region ?? "";
    if (document.activeElement !== inRadius) inRadius.value = String(f.radiusKm);
    rangeRadius.value = String(f.radiusKm);
    rangeRadius.setAttribute("aria-valuetext", `${f.radiusKm} km`);
    const preset = transitPresetFor(f.radiusKm);
    transitBtns.forEach((b) => pressed(b, Number(b.dataset.min) === preset));
    const note = q<HTMLElement>(".f-transit-note");
    note.hidden = preset == null;
    if (preset != null)
      note.textContent = `${preset} min mit Bus und Bahn ≈ ${f.radiusKm} km Luftlinie – grobe Schätzung. Die echte Verbindung steht bei jeder Route.`;
    selDist.value = f.maxDistanceKm == null ? "" : String(f.maxDistanceKm);
    selDistMin.value = f.minDistanceKm == null ? "" : String(f.minDistanceKm);
    selStars.value = f.minStars == null ? "" : String(f.minStars);
    selHighMin.value = f.minHighM == null ? "" : String(f.minHighM);
    selHighMax.value = f.maxHighM == null ? "" : String(f.maxHighM);
    selAscent.value = f.maxAscentM == null ? "" : String(f.maxAscentM);
    seasonBtns.forEach((b) => pressed(b, f.months.includes(Number(b.dataset.month))));
    const now = currentSeason();
    seasonQuick.forEach((b) =>
      pressed(
        b,
        b.dataset.season === "all"
          ? !f.months.length
          : f.months.length === now.length && now.every((m) => f.months.includes(m)),
      ),
    );
    selList.value = f.list;
    startBox.sync(f.start);
    if (!f.start && !geoBtn.disabled) startHint.textContent = "Luftlinie zum Startpunkt der Route.";
    pressed(geoBtn, f.start?.kind === "geo");

    const anyFamilyData = routes.some((r) => r.family_friendly != null);
    family.disabled = !anyFamilyData && !f.family;
    family.checked = f.family;
    familyHint.textContent = anyFamilyData
      ? "Schätzung: T1/T2, bis 3 h, je höchstens 500 m Auf- und Abstieg."
      : "Keine geprüften Angaben vorhanden.";

    const n = secondaryActive(f);
    moreCount.textContent = n ? `${n} aktiv` : "";
    syncCounts();

    if (document.activeElement !== searchInput && searchInput.value.trim() !== f.query)
      searchInput.value = f.query;
  }

  searchInput.value = getState().filters.query;
  sync();
  // restored filters (localStorage) stay visible
  if (secondaryActive(getState().filters)) more.open = true;
  subscribe((s, prev) => {
    if (s.filters !== prev.filters || s.routes !== prev.routes) sync();
    else if (s.user !== prev.user && s.filters.list !== "all") syncCounts();
  });
}

/**
 * "Start ab" combobox (WAI-ARIA 1.2 combobox with listbox popup, list autocomplete).
 * Keyboard: ↓/↑ move, Enter selects, Esc closes (2nd Esc restores the text), Home/End in the input.
 */
function mountStartCombobox(
  root: HTMLElement,
  placesP: Promise<Place[]>,
): { sync: (start: StartPlace | null) => void } {
  const input = root.querySelector<HTMLInputElement>("#f-start")!;
  const list = root.querySelector<HTMLUListElement>("#f-start-list")!;
  const clear = root.querySelector<HTMLButtonElement>(".cb-clear")!;
  let options: PlaceOption[] = buildPlaceOptions([]);
  let shown: PlaceOption[] = [];
  let active = -1;
  let current: StartPlace | null = null;

  placesP
    .then((p) => {
      options = buildPlaceOptions(p);
      if (!list.hidden) render(input.value);
    })
    .catch(() => {
      /* keep the 9 cities */
    });

  const isOpen = () => !list.hidden;
  function open(): void {
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function close(): void {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function render(query: string): void {
    shown = searchPlaces(options, query, MAX_OPTIONS);
    active = -1;
    input.removeAttribute("aria-activedescendant");
    list.innerHTML = shown.length
      ? shown
          .map((o, i) => {
            const sel = current?.name === o.name && current.kind === o.kind;
            return `<li role="option" id="f-start-opt-${i}" class="cb-opt" data-i="${i}" aria-selected="${sel}">
              <span class="cb-name">${escapeHtml(o.name)}</span><span class="cb-kind">${KIND_LABEL[o.kind]}</span></li>`;
          })
          .join("")
      : `<li class="cb-empty" role="presentation">Kein Ort gefunden</li>`;
    open();
  }
  function setActive(i: number): void {
    if (!shown.length) return;
    active = (i + shown.length) % shown.length;
    list.querySelectorAll(".cb-opt.is-active").forEach((x) => x.classList.remove("is-active"));
    const li = list.querySelector<HTMLElement>(`#f-start-opt-${active}`);
    li?.classList.add("is-active");
    input.setAttribute("aria-activedescendant", `f-start-opt-${active}`);
    li?.scrollIntoView({ block: "nearest" });
  }
  function choose(o: PlaceOption): void {
    close();
    setFilters({ start: { name: o.name, lat: o.lat, lon: o.lon, kind: o.kind } });
    input.value = o.name;
  }
  function restore(): void {
    input.value = current?.name ?? "";
  }

  input.addEventListener("input", () => render(input.value));
  input.addEventListener("focus", () => input.select());
  input.addEventListener("click", () => {
    if (!isOpen()) render(input.value === current?.name ? "" : input.value);
  });
  input.addEventListener("keydown", (e) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (!isOpen()) render(input.value === current?.name ? "" : input.value);
        setActive(active + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (!isOpen()) render(input.value === current?.name ? "" : input.value);
        setActive(active < 0 ? shown.length - 1 : active - 1);
        break;
      case "Enter":
        if (isOpen()) {
          e.preventDefault();
          const o = shown[active >= 0 ? active : 0];
          if (o && input.value.trim()) choose(o);
          else if (!input.value.trim()) {
            close();
            setFilters({ start: null });
          }
        }
        break;
      case "Escape":
        if (isOpen()) {
          e.preventDefault();
          e.stopPropagation();
          close();
        } else if (input.value !== (current?.name ?? "")) {
          e.preventDefault();
          restore();
        }
        break;
      case "Tab":
        close();
        break;
    }
  });
  input.addEventListener("blur", () => {
    close();
    if (!input.value.trim() && current) setFilters({ start: null });
    else restore();
  });
  // mousedown: keep focus in the input so blur does not close before the click lands
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>(".cb-opt");
    if (li) choose(shown[Number(li.dataset.i)]);
  });
  clear.addEventListener("click", () => {
    setFilters({ start: null });
    input.value = "";
    input.focus();
  });

  return {
    sync(start) {
      current = start;
      clear.hidden = !start;
      if (document.activeElement !== input) restore();
    },
  };
}
