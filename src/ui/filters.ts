import { START_CITIES } from "../logic/cities";
import { getState, setFilters, setState, subscribe } from "../state/store";
import { DEFAULT_FILTERS, type Filters, type Sac } from "../types";
import { escapeHtml } from "./format";
import { ICON } from "./icons";
import { SAC_COLOR, SAC_LABEL } from "./labels";

const SACS: Sac[] = ["T1", "T2", "T3", "T4", "T5", "T6"];
const HOURS = [2, 3, 4, 5, 6, 8];
const KMS = [25, 50, 75, 100, 150];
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

const opt = (value: string, label: string) =>
  `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;

/** Reset all filters incl. the full-text query (also used by the list's empty state). */
export function resetFilters(): void {
  setState({ filters: { ...DEFAULT_FILTERS } });
}

export function mountFilters(el: HTMLElement, searchInput: HTMLInputElement): void {
  const regions = [...new Set(getState().routes.map((r) => r.region))].sort((a, b) =>
    a.localeCompare(b, "de-CH"),
  );
  el.setAttribute("role", "search");
  el.setAttribute("aria-label", "Routen filtern");
  el.innerHTML = `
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
    <div class="f-row">
      <div class="f-field">
        <label class="f-label" for="f-duration">Gehzeit bis</label>
        <select id="f-duration" class="f-select">
          ${opt("", "egal")}${HOURS.map((h) => opt(String(h), `${h} h`)).join("")}
        </select>
      </div>
      <div class="f-field">
        <label class="f-label" for="f-region">Region</label>
        <select id="f-region" class="f-select">
          ${opt("", "alle Regionen")}${regions.map((r) => opt(r, r)).join("")}
        </select>
      </div>
    </div>
    <details class="f-more">
      <summary><span>Weitere Filter</span><span class="f-more-count"></span>${ICON.chevron}</summary>
      <div class="f-more-body">
        <div class="f-row">
          <div class="f-field">
            <label class="f-label" for="f-city">Ab Stadt</label>
            <select id="f-city" class="f-select">
              ${opt("", "keine")}${START_CITIES.map((c) => opt(c.id, c.name)).join("")}
            </select>
          </div>
          <div class="f-field">
            <label class="f-label" for="f-km">Luftlinie bis</label>
            <select id="f-km" class="f-select">
              ${opt("", "egal")}${KMS.map((k) => opt(String(k), `${k} km`)).join("")}
            </select>
          </div>
        </div>
        <p class="f-hint" id="f-city-hint" hidden>Stadt wählen, um nach Luftlinie zu filtern.</p>
        <div class="f-row">
          <div class="f-field">
            <label class="f-label" for="f-month">Monat</label>
            <select id="f-month" class="f-select" aria-describedby="f-month-hint">
              ${opt("", "egal")}${MONTH_NAMES.map((m, i) => opt(String(i + 1), m)).join("")}
            </select>
          </div>
          <div class="f-field">
            <label class="f-label" for="f-list">Meine Liste</label>
            <select id="f-list" class="f-select">
              ${(Object.keys(LIST_LABEL) as Filters["list"][]).map((k) => opt(k, LIST_LABEL[k])).join("")}
            </select>
          </div>
        </div>
        <p class="f-hint" id="f-month-hint">Saison geschätzt aus dem höchsten Punkt der Route – Schneelage vor Ort prüfen.</p>
        <div class="f-check">
          <input type="checkbox" id="f-family" aria-describedby="f-family-hint" />
          <label for="f-family">Nur familientaugliche Routen</label>
        </div>
        <p class="f-hint" id="f-family-hint"></p>
      </div>
    </details>
`;

  const q = <T extends Element>(sel: string) => el.querySelector<T>(sel)!;
  const chips = [...el.querySelectorAll<HTMLButtonElement>(".sac-chip")];
  const selDuration = q<HTMLSelectElement>("#f-duration");
  const selRegion = q<HTMLSelectElement>("#f-region");
  const selCity = q<HTMLSelectElement>("#f-city");
  const selKm = q<HTMLSelectElement>("#f-km");
  const selMonth = q<HTMLSelectElement>("#f-month");
  const selList = q<HTMLSelectElement>("#f-list");
  const family = q<HTMLInputElement>("#f-family");
  const familyHint = q<HTMLElement>("#f-family-hint");
  const cityHint = q<HTMLElement>("#f-city-hint");
  const more = q<HTMLDetailsElement>(".f-more");
  const moreCount = q<HTMLElement>(".f-more-count");

  const num = (v: string) => (v === "" ? null : Number(v));

  chips.forEach((c) =>
    c.addEventListener("click", () => {
      const s = c.dataset.sac as Sac;
      const cur = getState().filters.sac;
      const next = cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s];
      setFilters({ sac: SACS.filter((x) => next.includes(x)) });
    }),
  );
  selDuration.addEventListener("change", () =>
    setFilters({ maxDurationH: num(selDuration.value) }),
  );
  selRegion.addEventListener("change", () => setFilters({ region: selRegion.value || null }));
  selCity.addEventListener("change", () => setFilters({ fromCity: selCity.value || null }));
  selKm.addEventListener("change", () => setFilters({ maxCityKm: num(selKm.value) }));
  selMonth.addEventListener("change", () => setFilters({ month: num(selMonth.value) }));
  selList.addEventListener("change", () => setFilters({ list: selList.value as Filters["list"] }));
  family.addEventListener("change", () => setFilters({ family: family.checked }));

  // full-text search, debounced
  let timer: number | undefined;
  searchInput.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => setFilters({ query: searchInput.value.trim() }), 150);
  });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      window.clearTimeout(timer);
      setFilters({ query: searchInput.value.trim() });
    }
  });

  const secondaryActive = (f: Filters) =>
    (f.month != null ? 1 : 0) +
    (f.fromCity && f.maxCityKm != null ? 1 : 0) +
    (f.family ? 1 : 0) +
    (f.list !== "all" ? 1 : 0);

  function sync(): void {
    const { filters: f, routes } = getState();
    chips.forEach((c) =>
      c.setAttribute("aria-pressed", String(f.sac.includes(c.dataset.sac as Sac))),
    );
    selDuration.value = f.maxDurationH == null ? "" : String(f.maxDurationH);
    selRegion.value = f.region ?? "";
    selCity.value = f.fromCity ?? "";
    selKm.value = f.maxCityKm == null ? "" : String(f.maxCityKm);
    selMonth.value = f.month == null ? "" : String(f.month);
    selList.value = f.list;
    cityHint.hidden = !(f.maxCityKm != null && !f.fromCity);

    // family: disabled while no route carries a checked value
    const anyFamilyData = routes.some((r) => r.family_friendly != null);
    family.disabled = !anyFamilyData && !f.family;
    family.checked = f.family;
    familyHint.textContent = anyFamilyData
      ? "Schätzung: T1/T2, bis 3 h, je höchstens 500 m Auf- und Abstieg."
      : "Keine geprüften Angaben vorhanden.";

    const n = secondaryActive(f);
    moreCount.textContent = n ? `${n} aktiv` : "";

    if (document.activeElement !== searchInput && searchInput.value.trim() !== f.query)
      searchInput.value = f.query;
  }

  searchInput.value = getState().filters.query;
  sync();
  // restored filters (localStorage) stay visible
  if (secondaryActive(getState().filters)) more.open = true;
  subscribe((s, prev) => {
    if (s.filters !== prev.filters || s.routes !== prev.routes) sync();
  });
}
