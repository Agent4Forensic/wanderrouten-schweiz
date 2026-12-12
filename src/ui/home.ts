/**
 * "Mein Zuhause" in the UI: the box above the filters (set, change, delete the home; progress of
 * the car table), the line on every route card, the section in the route detail and a short text
 * for the map popup (homeLine, used by map/layers.ts).
 */
import { cachedJson, DAY } from "../data/apicache";
import {
  addressSearchUrl,
  crowKm,
  FAR_SNAP_M,
  fmtCrow,
  fmtTravel,
  HOME_KIND_LABEL,
  nearSwitzerland,
  parseAddresses,
  PT_TIME,
  type Home,
  type LocationsAnswer,
} from "../logic/home";
import { buildPlaceOptions, searchPlaces, type PlaceOption } from "../logic/places";
import type { HomeSort } from "../logic/sort";
import {
  computeDrives,
  driveFor,
  getHome,
  homeProgress,
  loadPtFor,
  ptFor,
  setHome,
  subscribeHome,
} from "../state/home";
import { setFilters } from "../state/store";
import type { Place, Route } from "../types";
import { escapeHtml } from "./format";
import { ICON } from "./icons";
import { showToast } from "./toast";

const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const dayFmt = new Intl.DateTimeFormat("de-CH", {
  weekday: "short",
  day: "numeric",
  month: "numeric",
});

const OSRM_CREDIT = `Fahrzeit: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM/FOSSGIS</a>, Daten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende (<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Karte verbessern</a>)`;
const PT_CREDIT = `Fahrplan: <a href="https://transport.opendata.ch/" target="_blank" rel="noopener">transport.opendata.ch</a>`;

/** Values for sorting by "from home" (null without home). */
export function homeSort(): HomeSort | null {
  const h = getHome();
  if (!h) return null;
  return {
    car: (r) => driveFor(r)?.min ?? null,
    crow: (r) => crowKm(h, r),
  };
}

/* ---------- short texts: card, map popup ---------- */

interface Parts {
  crow: string | null;
  car: string | null;
  pt: string | null;
}

function parts(r: Route): Parts | null {
  const h = getHome();
  if (!h) return null;
  const km = crowKm(h, r);
  const d = driveFor(r);
  const p = ptFor(r);
  const running = homeProgress().running;
  return {
    crow: km == null ? null : `${fmtCrow(km)} Luftlinie`,
    car:
      d === undefined
        ? r.start && running
          ? "Auto …"
          : null
        : d === null
          ? "Auto: keine Strasse"
          : `Auto ${fmtTravel(d.min)}`,
    pt: p ? `ÖV ${fmtTravel(p.min)}` : null,
  };
}

/**
 * One line for the map popup of a route, e.g. "Ab Zuhause: 42 km Luftlinie · Auto 50 min".
 * null without home. (Used by map/layers.ts.)
 */
export function homeLine(r: Route): string | null {
  const p = parts(r);
  if (!p) return null;
  const xs = [p.crow, p.car, p.pt].filter(Boolean);
  return xs.length ? `Ab Zuhause: ${xs.join(" · ")}` : null;
}

/** `<li>` for the facts of a route card (empty without home). */
export function homeFactHtml(r: Route): string {
  const p = parts(r);
  if (!p) return "";
  const xs = [p.crow, p.car, p.pt].filter((x): x is string => !!x);
  if (!xs.length) return "";
  const title =
    "Ab Mein Zuhause. Auto: Schätzung ohne Verkehr und Parkplatzsuche. ÖV: typische Reisezeit (Werktag morgens), nur für schon geöffnete Routen.";
  return `<li class="rc-home" title="${escapeHtml(title)}">${ICON.home}<span><span class="visually-hidden">Ab Zuhause: </span>${escapeHtml(xs.join(" · "))}</span></li>`;
}

/* ---------- detail section ---------- */

function detailInner(r: Route, ptState: "idle" | "loading" | "error"): string {
  const h = getHome();
  if (!h) return "";
  const km = crowKm(h, r);
  const d = driveFor(r);
  const pr = homeProgress();
  let car: string;
  if (!r.start) car = `<span class="muted">Start unbekannt</span>`;
  else if (d === undefined)
    car = pr.running
      ? `<span class="muted">wird im Hintergrund berechnet …</span>`
      : `<span class="muted">noch nicht berechnet${pr.error ? ` – ${escapeHtml(pr.error)}` : ""}</span>`;
  else if (d === null) car = `<span class="muted">keine Strassenverbindung gefunden</span>`;
  else
    car = `${escapeHtml(fmtTravel(d.min))} · ${escapeHtml(nf1.format(d.km))} km <span class="muted">(Schätzung ohne Verkehr und Parkplatzsuche${
      d.snapM > FAR_SNAP_M
        ? `; nächste Strasse ${escapeHtml(nf1.format(d.snapM / 1000))} km vom Start`
        : ""
    })</span>`;

  let pt: string;
  const p = ptFor(r);
  if (!r.pt_start) pt = `<span class="muted">keine Haltestelle beim Start erfasst</span>`;
  else if (!h.station) pt = `<span class="muted">Haltestelle beim Zuhause noch unbekannt</span>`;
  else if (p) {
    const day = dayFmt.format(new Date(`${p.date}T12:00:00`));
    pt = `${escapeHtml(fmtTravel(p.min))}${p.transfers ? `, ${p.transfers} ${p.transfers === 1 ? "Umstieg" : "Umstiege"}` : ", direkt"} <span class="muted">(${escapeHtml(p.from)} → ${escapeHtml(p.to)}; schnellste Verbindung ab ${PT_TIME} am ${escapeHtml(day)}, ohne Fusswege zur Haltestelle)</span>`;
  } else if (p === null)
    pt = `<span class="muted">keine Verbindung gefunden (${escapeHtml(h.station)} → ${escapeHtml(r.pt_start)})</span>`;
  else if (ptState === "error")
    pt = `<span class="muted">Fahrplan nicht erreichbar</span> <button type="button" class="btn btn-small home-pt-retry">Erneut versuchen</button>`;
  else pt = `<span class="muted">wird abgefragt …</span>`;

  return `<h3 class="section-title" id="home-detail-title">${ICON.home}Ab Zuhause <span class="muted home-detail-from">(${escapeHtml(h.name)})</span></h3>
    <dl class="home-figs">
      <div><dt>Luftlinie</dt><dd>${km == null ? `<span class="muted">Start unbekannt</span>` : escapeHtml(`${nf0.format(Math.max(1, km))} km`)}</dd></div>
      <div><dt>Auto</dt><dd>${car}</dd></div>
      <div><dt>Bus und Bahn</dt><dd><span class="home-pt-label">typische Reisezeit (Werktag morgens):</span> ${pt}</dd></div>
    </dl>
    <p class="section-hint">${OSRM_CREDIT}. ${PT_CREDIT}. Bis zum Startpunkt der Route bzw. zur Haltestelle beim Start; der genaue Plan für einen Tag steht im Tagesplaner.</p>`;
}

/**
 * Fill the "Ab Zuhause" slot of an opened route; asks the timetable once (cache-first) and keeps
 * itself up to date while the slot is in the page.
 */
export function mountHomeDetail(slot: HTMLElement, r: Route): void {
  let ptState: "idle" | "loading" | "error" = "idle";
  const render = () => {
    if (!getHome()) {
      slot.hidden = true;
      slot.replaceChildren();
      return;
    }
    slot.hidden = false;
    slot.innerHTML = detailInner(r, ptState);
  };
  const loadPt = (force = false) => {
    const h = getHome();
    if (!h?.station || !r.pt_start) return;
    if (!force && ptFor(r) !== undefined) return;
    ptState = "loading";
    render();
    loadPtFor(r, force)
      .then(() => {
        ptState = "idle";
        if (slot.isConnected) render();
      })
      .catch(() => {
        ptState = "error";
        if (slot.isConnected) render();
      });
  };
  slot.classList.add("detail-section", "home-detail");
  slot.setAttribute("aria-labelledby", "home-detail-title");
  slot.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".home-pt-retry")) loadPt(true);
  });
  const un = subscribeHome(() => {
    if (!slot.isConnected) {
      un();
      return;
    }
    render();
    loadPt();
  });
  render();
  loadPt();
}

/* ---------- the box: set / change / delete ---------- */

const MAX_HITS = 8;

/** Mount the "Mein Zuhause" box. `placesP`: stations and places (data/places.json). */
export function mountHome(el: HTMLElement, placesP: Promise<Place[]>): void {
  let options: PlaceOption[] = buildPlaceOptions([]);
  placesP.then(
    (p) => {
      options = buildPlaceOptions(p);
    },
    () => undefined,
  );
  let editing = false;
  let hits: Home[] = [];
  let note = "";

  el.setAttribute("aria-labelledby", "home-title");

  function placeHits(q: string): Home[] {
    return searchPlaces(options, q, MAX_HITS).map((o) => ({
      name: o.name,
      lat: o.lat,
      lon: o.lon,
      kind: o.kind === "geo" ? "geo" : o.kind,
      // a station or city is its own start for bus and train
      station: o.name,
    }));
  }

  function hitsHtml(): string {
    if (!hits.length)
      return `<li class="home-hit-empty muted">Kein Treffer – Adresse online suchen?</li>`;
    return hits
      .map(
        (h, i) =>
          `<li><button type="button" class="home-hit" data-i="${i}"><span>${escapeHtml(h.name)}</span><span class="home-hit-kind">${HOME_KIND_LABEL[h.kind]}</span></button></li>`,
      )
      .join("");
  }

  function progressHtml(): string {
    const p = homeProgress();
    if (p.error)
      return `<p class="home-progress is-error" role="status">${escapeHtml(p.error)} <button type="button" class="btn btn-small" data-cmd="retry">Erneut versuchen</button></p>`;
    if (p.running)
      return `<p class="home-progress" role="status">Fahrzeiten mit dem Auto: ${nf0.format(p.done)} von ${nf0.format(p.total)} Startpunkten berechnet … <progress max="${p.total}" value="${p.done}"></progress></p>`;
    if (p.total)
      return `<p class="home-progress muted">Fahrzeiten mit dem Auto für ${nf0.format(p.done)} Startpunkte gespeichert.</p>`;
    return "";
  }

  function render(): void {
    const h = getHome();
    const focusQuery = document.activeElement?.id === "home-q";
    const q = el.querySelector<HTMLInputElement>("#home-q")?.value ?? "";
    if (editing) {
      el.innerHTML = `<h2 class="home-title" id="home-title">${ICON.home}Mein Zuhause ${h ? "ändern" : "festlegen"}</h2>
        <label class="visually-hidden" for="home-q">Ort, Haltestelle oder Adresse</label>
        <input id="home-q" class="f-input home-q" type="search" autocomplete="off" placeholder="Ort, Haltestelle oder Adresse" value="${escapeHtml(q)}" aria-describedby="home-note" aria-controls="home-hits" />
        <ul class="home-hits" id="home-hits" aria-label="Treffer">${hitsHtml()}</ul>
        <div class="home-actions">
          <button type="button" class="btn btn-small" data-cmd="address">Adresse online suchen</button>
          <button type="button" class="btn btn-small" data-cmd="geo">${ICON.locate}Mein Standort</button>
          <button type="button" class="btn btn-small" data-cmd="cancel">Abbrechen</button>
        </div>
        <p class="f-hint" id="home-note">${note ? `${escapeHtml(note)} ` : ""}Orte und Haltestellen werden auf diesem Gerät gesucht. „Adresse online suchen“ schickt nur den Suchtext an transport.opendata.ch. Das Zuhause bleibt auf diesem Gerät; für die Fahrzeiten gehen nur seine Koordinaten, auf ~100 m gerundet, an die Dienste.</p>`;
      const inp = el.querySelector<HTMLInputElement>("#home-q")!;
      if (focusQuery || !q) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
      return;
    }
    if (!h) {
      el.innerHTML = `<h2 class="home-title" id="home-title">${ICON.home}Mein Zuhause</h2>
        <p class="home-intro">Einmal festlegen – dann zeigt jede Route Luftlinie, Fahrzeit mit dem Auto und Reisezeit mit Bus und Bahn.</p>
        <button type="button" class="btn btn-small" data-cmd="edit">Zuhause festlegen</button>`;
      return;
    }
    el.innerHTML = `<h2 class="home-title" id="home-title">${ICON.home}Mein Zuhause</h2>
      <p class="home-current"><strong>${escapeHtml(h.name)}</strong> <span class="muted">(${HOME_KIND_LABEL[h.kind]}${h.station && h.station !== h.name ? ` · ÖV ab ${escapeHtml(h.station)}` : ""}${!h.station ? " · Haltestelle wird gesucht …" : ""})</span></p>
      ${progressHtml()}
      <div class="home-actions">
        <button type="button" class="btn btn-small" data-cmd="edit">Ändern</button>
        <button type="button" class="btn btn-small" data-cmd="asStart" title="Umkreis-Filter „Start ab“ auf das Zuhause setzen">Als „Start ab“</button>
        <button type="button" class="btn btn-small" data-cmd="delete">Löschen</button>
      </div>`;
  }

  function choose(h: Home): void {
    editing = false;
    hits = [];
    note = "";
    setHome(h);
    showToast(`Zuhause: ${h.name} – Fahrzeiten werden im Hintergrund berechnet.`);
    el.querySelector<HTMLButtonElement>('[data-cmd="edit"]')?.focus();
  }

  async function searchAddress(): Promise<void> {
    const q = el.querySelector<HTMLInputElement>("#home-q")?.value.trim() ?? "";
    if (q.length < 3) {
      note = "Bitte mindestens 3 Zeichen eingeben.";
      render();
      return;
    }
    note = "Suche …";
    render();
    try {
      const r = await cachedJson<LocationsAnswer>(addressSearchUrl(q), { ttlMs: 30 * DAY });
      hits = parseAddresses(r.data, MAX_HITS);
      note = hits.length ? "" : "Keine Adresse gefunden.";
    } catch {
      note = "Adresssuche nicht erreichbar.";
    }
    if (editing) render();
  }

  function locate(): void {
    if (!("geolocation" in navigator)) {
      note = "Standort ist hier nicht verfügbar.";
      render();
      return;
    }
    note = "Standort wird ermittelt …";
    render();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        if (!nearSwitzerland(lat, lon)) {
          note = "Standort liegt ausserhalb der Schweiz.";
          render();
          return;
        }
        choose({ name: "Mein Standort", lat, lon, kind: "geo", station: null });
      },
      () => {
        note = "Standort nicht ermittelbar.";
        render();
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  }

  el.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== "home-q") return;
    hits = t.value.trim() ? placeHits(t.value) : [];
    note = "";
    el.querySelector("#home-hits")!.innerHTML = hitsHtml();
  });
  el.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "home-q" && e.key === "Enter") {
      e.preventDefault();
      if (hits[0]) choose(hits[0]);
      else void searchAddress();
    } else if (editing && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      editing = false;
      render();
      el.querySelector<HTMLButtonElement>('[data-cmd="edit"]')?.focus();
    }
  });
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const hit = t.closest<HTMLElement>(".home-hit");
    if (hit) {
      const h = hits[Number(hit.dataset.i)];
      if (h) choose(h);
      return;
    }
    const cmd = t.closest<HTMLElement>("[data-cmd]")?.dataset.cmd;
    const h = getHome();
    switch (cmd) {
      case "edit":
        editing = true;
        hits = [];
        note = "";
        render();
        break;
      case "cancel":
        editing = false;
        render();
        el.querySelector<HTMLButtonElement>('[data-cmd="edit"]')?.focus();
        break;
      case "address":
        void searchAddress();
        break;
      case "geo":
        locate();
        break;
      case "delete":
        if (h && confirm(`Zuhause „${h.name}“ und die gespeicherten Fahrzeiten löschen?`)) {
          setHome(null);
          el.querySelector<HTMLButtonElement>('[data-cmd="edit"]')?.focus();
        }
        break;
      case "asStart":
        // an address is not passed on as a name (the trip planner sends "Start ab" names to the
        // timetable): its station stands in, else it counts like the own position
        if (h)
          setFilters({
            start:
              h.kind === "station" || h.kind === "city"
                ? { name: h.name, lat: h.lat, lon: h.lon, kind: h.kind }
                : h.station
                  ? { name: h.station, lat: h.lat, lon: h.lon, kind: "station" }
                  : { name: "Mein Zuhause", lat: h.lat, lon: h.lon, kind: "geo" },
          });
        break;
      case "retry":
        void computeDrives();
        break;
    }
  });

  subscribeHome(() => {
    if (!editing) render();
  });
  render();
}
