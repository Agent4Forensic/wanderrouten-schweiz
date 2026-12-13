import {
  badges,
  fmtOwnTime,
  inYear,
  isoDate,
  loggedHikes,
  monthStreaks,
  monthly,
  neverVisitedRegions,
  regionCounts,
  similarRoutes,
  statsOf,
  timeline,
  yearsWithHikes,
  ownAsHiked,
  type HikedRoute,
  type LoggedHike,
} from "../logic/hikelog";
import { closeOwnRoute, openOwnRoute } from "../ownroute/ui";
import { loadOwnRoutes, onOwnRoutes } from "../state/ownroutes";
import { storedFigures } from "../ownroute/plan";
import { getState, setFilters, setState, subscribe, routeById } from "../state/store";
import { escapeHtml, fmtKm, fmtM, MONTHS } from "./format";
import { openHikeDialog } from "./hikelog-form";
import { ICON } from "./icons";
import { fmtDate } from "./list";

/** "Mein Wanderjahr": log page in the left panel (replaces list / detail while open). Deep link #log. */

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });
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
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
const plural = (n: number, one: string, many: string) => `${nf0.format(n)} ${n === 1 ? one : many}`;

type Metric = "count" | "km";

/** Catalogue routes and own routes ("Meine Routen") – own routes looked up once per call. */
function hikedFinder(): (id: string) => HikedRoute | undefined {
  // figures of own routes from their stored walk with the current rule (Nr. 111)
  const own = new Map(
    loadOwnRoutes().map((r) => [r.id, ownAsHiked({ ...r, ...(storedFigures(r) ?? {}) })]),
  );
  return (id) => routeById(id) ?? own.get(id);
}

export function mountHikelog(el: HTMLElement, listView: HTMLElement, btn: HTMLButtonElement): void {
  const workspace = document.querySelector<HTMLElement>(".workspace");
  const countEl = btn.querySelector<HTMLElement>(".ub-count")!;
  let isOpen = false;
  let year: number | null | undefined; // undefined = not chosen yet (default on first render)
  let metric: Metric = "count";

  const visible = () => isOpen && !getState().selectedId;

  /* ---------- html ---------- */
  function statsHtml(list: LoggedHike[], scope: string, all: LoggedHike[]): string {
    const s = statsOf(list);
    const tile = (label: string, value: string, sub = "") =>
      `<div class="lg-stat"><dt>${label}</dt><dd><span class="lg-val">${value}</span>${sub ? `<span class="lg-sub">${sub}</span>` : ""}</dd></div>`;
    const hours = Math.round(s.hours * 10) / 10;
    return `<dl class="lg-stats" aria-label="Zusammenfassung ${escapeHtml(scope)}">
      ${tile("Wanderungen", nf0.format(s.count), `auf ${plural(s.routes, "Route", "Routen")}`)}
      ${tile("Strecke", `${nf1.format(s.km)}<small> km</small>`)}
      ${tile("Aufstieg", `${nf0.format(s.ascentM)}<small> m</small>`)}
      ${tile("Gehzeit", `${nf1.format(hours)}<small> h</small>`, s.hoursEstimated ? `${s.hoursEstimated} von ${s.count} nach Routenangabe` : "alles eigene Zeiten")}
      ${tile("Höchster Punkt", s.highest ? `${nf0.format(s.highest.m)}<small> m</small>` : "–", s.highest ? escapeHtml(s.highest.route.name) : "")}
      ${tile("Längste Wanderung", s.longest ? `${nf1.format(s.longest.route.distance_km ?? 0)}<small> km</small>` : "–", s.longest ? escapeHtml(s.longest.route.name) : "")}
    </dl>
    ${
      s.regions.length
        ? `<p class="lg-where"><strong>Regionen:</strong> ${s.regions.map(escapeHtml).join(", ")}<br><strong>Kantone:</strong> ${s.cantons.map(escapeHtml).join(", ")}</p>`
        : ""
    }
    ${streakHtml(all)}
    <p class="lg-hint">Strecke, Aufstieg und Höchster Punkt sind die Werte der Routen, nicht deine gemessene Tour. Jede Wiederholung zählt erneut.</p>`;
  }

  function streakHtml(all: LoggedHike[]): string {
    const st = monthStreaks(
      all.map((l) => l.hike.date),
      isoDate(),
    );
    return `<p class="lg-streak">${
      st.current
        ? `<strong>Serie: ${plural(st.current, "Monat", "Monate")} in Folge</strong> mit mindestens einer Wanderung`
        : `<strong>Keine laufende Serie.</strong> Eine Wanderung in diesem oder dem letzten Monat startet sie`
    } · Längste Serie: ${plural(st.longest, "Monat", "Monate")}</p>`;
  }

  function chartHtml(all: LoggedHike[], scope: string): string {
    const m = monthly(all, year ?? null);
    const vals = metric === "count" ? m.count : m.km.map((v) => Math.round(v));
    const unit = metric === "count" ? "Wanderungen" : "km";
    const max = Math.max(1, ...vals);
    const W = 480;
    const H = 170;
    const top = 22;
    const base = H - 26;
    const bw = 26;
    const step = W / 12;
    const bars = vals
      .map((v, i) => {
        const h = v ? Math.max(3, (v / max) * (base - top)) : 0;
        const x = i * step + (step - bw) / 2;
        return `<g><title>${MONTH_NAMES[i]}: ${nf0.format(v)} ${unit}</title>
          ${v ? `<rect class="lg-bar" x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="4"/>` : `<rect class="lg-bar-zero" x="${x}" y="${base - 2}" width="${bw}" height="2" rx="1"/>`}
          ${v ? `<text class="lg-bar-val" x="${x + bw / 2}" y="${base - h - 5}" text-anchor="middle">${nf0.format(v)}</text>` : ""}
          <text class="lg-bar-lbl" x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${MONTHS[i]}</text></g>`;
      })
      .join("");
    const label = `${unit} pro Monat, ${scope}: ${vals.map((v, i) => `${MONTH_NAMES[i]} ${nf0.format(v)}`).join(", ")}`;
    return `<section class="lg-section" aria-labelledby="lg-h-chart">
      <div class="lg-section-head">
        <h3 id="lg-h-chart">Pro Monat</h3>
        <div class="lg-seg" role="radiogroup" aria-label="Anzeige">
          <button type="button" role="radio" aria-checked="${metric === "count"}" data-metric="count" data-fk="metric-count">Wanderungen</button>
          <button type="button" role="radio" aria-checked="${metric === "km"}" data-metric="km" data-fk="metric-km">Kilometer</button>
        </div>
      </div>
      <figure class="lg-chart">
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}"><line class="lg-axis" x1="0" x2="${W}" y1="${base}" y2="${base}"/>${bars}</svg>
        <figcaption class="lg-hint">${metric === "count" ? "Anzahl Wanderungen" : "Kilometer (Routenlänge)"} je Monat, ${escapeHtml(scope)}.</figcaption>
      </figure>
      <details class="lg-table-wrap"><summary data-fk="chart-table">Zahlen als Tabelle</summary>
        <table class="lg-table"><caption class="visually-hidden">${escapeHtml(label)}</caption>
          <thead><tr><th scope="col">Monat</th><th scope="col">Wanderungen</th><th scope="col">Kilometer</th></tr></thead>
          <tbody>${m.count.map((c, i) => `<tr><th scope="row">${MONTH_NAMES[i]}</th><td>${c}</td><td>${nf0.format(Math.round(m.km[i]))}</td></tr>`).join("")}</tbody></table>
      </details>
    </section>`;
  }

  function badgesHtml(all: LoggedHike[], regions: string[]): string {
    const bs = badges(all, regions);
    const got = bs.filter((b) => b.earnedOn).length;
    return `<section class="lg-section" aria-labelledby="lg-h-badges">
      <div class="lg-section-head"><h3 id="lg-h-badges">Meilensteine</h3><span class="lg-count">${got} von ${bs.length}</span></div>
      <ul class="lg-badges">${bs
        .map((b) => {
          const p = b.progress;
          return `<li class="lg-badge${b.earnedOn ? " on" : ""}">
            <span class="lg-badge-icon" aria-hidden="true">${b.earnedOn ? ICON.done : ICON.pin}</span>
            <span class="lg-badge-body"><strong>${escapeHtml(b.label)}</strong>
            <span class="lg-badge-sub">${b.earnedOn ? `<span class="visually-hidden">Erreicht am </span>${escapeHtml(fmtDate(b.earnedOn))}` : `<span class="visually-hidden">Noch nicht erreicht: </span>${escapeHtml(b.hint)}`}</span>
            ${!b.earnedOn && p ? `<progress max="${p.target}" value="${p.value}" aria-label="${escapeHtml(b.label)}: ${nf0.format(p.value)} von ${nf0.format(p.target)} ${p.unit}"></progress>` : ""}</span></li>`;
        })
        .join("")}</ul></section>`;
  }

  function whereHtml(all: LoggedHike[]): string {
    const { routes, filters } = getState();
    const rc = regionCounts(all);
    const st = statsOf(all);
    const never = neverVisitedRegions(
      routes,
      rc.map((r) => r.region),
    );
    const on = filters.list === "done";
    return `<section class="lg-section" aria-labelledby="lg-h-where">
      <div class="lg-section-head"><h3 id="lg-h-where">Wo war ich schon?</h3></div>
      <button type="button" class="btn lg-map-toggle" data-act="map" data-fk="map-toggle" aria-pressed="${on}">${ICON.pin}<span>Gelaufene Routen auf der Karte</span></button>
      <p class="lg-hint">${on ? "Karte und Routenliste zeigen nur Routen, die du gelaufen bist. Nochmals drücken, um alle Routen zu zeigen." : "Zeigt nur deine gelaufenen Routen auf der Karte und in der Routenliste."}</p>
      <h4 class="lg-sub-h">Besuchte Regionen (${rc.length} von ${rc.length + never.length})</h4>
      <ul class="lg-chips">${rc.map((r) => `<li class="lg-chip">${escapeHtml(r.region)} <b>${r.count}</b></li>`).join("")}</ul>
      <p class="lg-where"><strong>Kantone:</strong> ${st.cantons.map(escapeHtml).join(", ") || "–"}</p>
      ${never.length ? `<h4 class="lg-sub-h">Noch nie in</h4><ul class="lg-chips never">${never.map((r) => `<li class="lg-chip">${escapeHtml(r)}</li>`).join("")}</ul>` : `<p class="lg-where">Du warst in allen Regionen der Routenliste.</p>`}

    </section>`;
  }

  function similarHtml(all: LoggedHike[]): string {
    const { user, routes } = getState();
    const sim = similarRoutes(all, user, routes);
    if (!sim) return "";
    const b = sim.base;
    return `<section class="lg-section" aria-labelledby="lg-h-sim">
      <div class="lg-section-head"><h3 id="lg-h-sim">Ähnlich wie «${escapeHtml(b.name)}»</h3></div>
      <p class="lg-hint">Einfache Regel, keine Empfehlung: gleiche Region (${escapeHtml(b.region)}), gleicher SAC-Grad (${b.sac ?? "ohne Angabe"}), Länge höchstens 30 % anders als ${fmtKm(b.distance_km)}, von dir noch nicht gelaufen. Ausgangsroute: deine beste Bewertung (ab 4 von 5).</p>
      <ul class="lg-similar">${sim.items.map((r) => `<li><button type="button" class="lg-link" data-route="${r.id}" data-fk="sim-${r.id}">${escapeHtml(r.name)}</button> <span class="lg-facts">${fmtKm(r.distance_km)} · ${fmtM(r.ascent_m)} Aufstieg</span></li>`).join("")}</ul>
    </section>`;
  }

  function timelineHtml(list: LoggedHike[]): string {
    const t = timeline(list);
    return `<section class="lg-section" aria-labelledby="lg-h-tl">
      <div class="lg-section-head"><h3 id="lg-h-tl">Verlauf</h3></div>
      ${t
        .map(
          (y) => `<div class="tl-year"><h4 class="tl-year-h">${y.year}</h4>
        ${y.months
          .map((mo) => {
            const km = mo.items.reduce((a, l) => a + (l.route.distance_km ?? 0), 0);
            return `<div class="tl-month"><h5 class="tl-month-h">${MONTH_NAMES[mo.month - 1]}<span>${plural(mo.items.length, "Wanderung", "Wanderungen")} · ${nf0.format(Math.round(km))} km</span></h5>
            <ul class="tl-list">${mo.items.map(itemHtml).join("")}</ul></div>`;
          })
          .join("")}</div>`,
        )
        .join("")}
    </section>`;
  }

  function itemHtml(l: LoggedHike): string {
    const { hike: h, route: r } = l;
    const day = new Date(`${h.date}T12:00:00`);
    const dayTxt = day.toLocaleDateString("de-CH", {
      weekday: "short",
      day: "numeric",
      month: "numeric",
    });
    const facts = [
      fmtKm(r.distance_km),
      r.ascent_m != null ? `${nf0.format(r.ascent_m)} m Aufstieg` : "",
      h.durationH != null ? `${fmtOwnTime(h.durationH)} eigene Zeit` : "",
      h.rating
        ? `<span aria-label="${h.rating} von 5 Sternen" class="tl-stars">${stars(h.rating)}</span>`
        : "",
      h.withWhom ? `mit ${escapeHtml(h.withWhom)}` : "",
    ].filter(Boolean);
    const fk = `${l.routeId}:${l.index}`;
    return `<li class="tl-item">
      <time class="tl-date" datetime="${h.date}">${escapeHtml(dayTxt)}</time>
      <div class="tl-main">
        <button type="button" class="lg-link tl-route" ${r.own ? "data-own" : "data-route"}="${l.routeId}" data-fk="open-${fk}">${escapeHtml(r.name)}</button>${r.own ? ` <span class="lg-facts">eigene Route</span>` : ""}
        <span class="lg-facts">${facts.join(" · ")}</span>
        ${h.note ? `<p class="tl-note">${escapeHtml(h.note)}</p>` : ""}
      </div>
      <button type="button" class="btn tl-edit" data-edit="${fk}" data-fk="edit-${fk}" aria-label="Eintrag ${escapeHtml(fmtDate(h.date))}, ${escapeHtml(r.name)} bearbeiten">Bearbeiten</button>
    </li>`;
  }

  function emptyHtml(): string {
    return `<section class="lg-empty" aria-labelledby="lg-h-empty">
      <div class="lg-empty-art" aria-hidden="true">${ICON.route}</div>
      <h3 id="lg-h-empty">Dein Wanderjahr beginnt mit der ersten Wanderung</h3>
      <p>Trage ein, welche Routen du gelaufen bist. Daraus entstehen Jahresübersicht, Monatsdiagramm, Verlauf und Meilensteine. Alles bleibt in diesem Browser.</p>
      <div class="lg-empty-actions">
        <button type="button" class="btn btn-primary" data-act="add" data-fk="add-empty">${ICON.done}Erste Wanderung eintragen</button>
        <button type="button" class="btn" data-act="close" data-fk="to-list">Routen ansehen</button>
      </div>
      <p class="lg-hint">Auch möglich: in der Routenliste «Gelaufen» antippen oder eine Export-Datei über «Meine Daten» importieren.</p>
    </section>`;
  }

  /* ---------- render ---------- */
  function render(): void {
    const { user, routes } = getState();
    const all = loggedHikes(user, hikedFinder());
    const years = yearsWithHikes(all);
    if (year === undefined)
      year = years.includes(new Date().getFullYear()) ? new Date().getFullYear() : null;
    if (year != null && !years.includes(year)) year = null;
    const scope = year == null ? "alle Jahre" : String(year);
    const sel = inYear(all, year);
    const regions = [...new Set(routes.map((r) => r.region).filter(Boolean))];

    const active = document.activeElement as HTMLElement | null;
    const fk = active && el.contains(active) ? (active.dataset.fk ?? active.id) : "";

    el.innerHTML = `<header class="lg-head">
      <button type="button" class="btn lg-back" data-act="close" data-fk="back">${ICON.chevron}<span>Routenliste</span></button>
      <h2 class="lg-title" id="lg-title" tabindex="-1">Mein Wanderjahr</h2>
      <div class="lg-tools">
        ${years.length ? `<label class="lg-year"><span class="visually-hidden">Zeitraum</span><select id="lg-year" data-fk="year"><option value="">Alle Jahre</option>${years.map((y) => `<option value="${y}"${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label>` : ""}
        <button type="button" class="btn btn-primary" data-act="add" data-fk="add">${ICON.done}<span>Wanderung eintragen</span></button>
      </div>
    </header>
    <div class="lg-body">${
      all.length
        ? `<section class="lg-section" aria-labelledby="lg-h-sum"><div class="lg-section-head"><h3 id="lg-h-sum">Zusammenfassung <span class="lg-scope">${escapeHtml(scope)}</span></h3></div>
          ${sel.length ? statsHtml(sel, scope, all) : `<p class="lg-where">Im Jahr ${year} noch keine Wanderung eingetragen.</p>`}</section>
          ${chartHtml(all, scope)}
          ${whereHtml(all)}
          ${badgesHtml(all, regions)}
          ${similarHtml(all)}
          ${sel.length ? timelineHtml(sel) : ""}`
        : emptyHtml()
    }</div>`;

    if (fk) {
      const t = el.querySelector<HTMLElement>(`[data-fk="${CSS.escape(fk)}"], #${CSS.escape(fk)}`);
      t?.focus({ preventScroll: true });
    }
  }

  /* ---------- show / hide ---------- */
  function sync(focus: "title" | "none" = "none"): void {
    const show = visible();
    const wasHidden = el.hidden;
    el.hidden = !show;
    btn.setAttribute("aria-pressed", String(isOpen));
    btn.setAttribute("aria-expanded", String(isOpen));
    workspace?.classList.toggle("is-log", show);
    if (show) {
      listView.hidden = true;
      if (wasHidden) render();
      if (focus === "title")
        el.querySelector<HTMLElement>("#lg-title")?.focus({ preventScroll: true });
    } else if (!isOpen && wasHidden === false) {
      listView.hidden = !!getState().selectedId;
    }
    if (show !== !wasHidden) requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  }

  function open(): void {
    if (isOpen && visible()) return;
    isOpen = true;
    closeOwnRoute(); // the planner and the log share the panel
    if (getState().selectedId) setState({ selectedId: null });
    if (!/route=/.test(location.hash)) history.replaceState(null, "", "#log");
    sync("title");
    el.closest(".panel")?.scrollTo({ top: 0 });
  }

  function close(returnFocus = true): void {
    if (!isOpen) return;
    isOpen = false;
    el.hidden = true;
    listView.hidden = !!getState().selectedId;
    workspace?.classList.remove("is-log");
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-expanded", "false");
    if (location.hash === "#log")
      history.replaceState(null, "", location.pathname + location.search);
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    if (returnFocus) btn.focus();
  }

  /* ---------- events ---------- */
  btn.addEventListener("click", () => (isOpen ? close() : open()));

  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const ownBtn = t.closest<HTMLElement>("[data-own]");
    if (ownBtn) {
      // own route: shown in the planner (the log closes, like opening a catalogue route)
      close(false);
      if (!openOwnRoute(ownBtn.dataset.own!)) open();
      return;
    }
    const routeBtn = t.closest<HTMLElement>("[data-route]");
    if (routeBtn) {
      setState({ selectedId: routeBtn.dataset.route! });
      return;
    }
    const edit = t.closest<HTMLElement>("[data-edit]");
    if (edit) {
      const [id, idx] = edit.dataset.edit!.split(":");
      openHikeDialog({ routeId: id, index: Number(idx), opener: edit });
      return;
    }
    const metricBtn = t.closest<HTMLElement>("[data-metric]");
    if (metricBtn) {
      metric = metricBtn.dataset.metric as Metric;
      render();
      return;
    }
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "close") close();
    else if (act === "add") openHikeDialog({ opener: t.closest<HTMLElement>("[data-act]") });
    else if (act === "map") {
      setFilters({ list: getState().filters.list === "done" ? "all" : "done" });
    }
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "lg-year") {
      const v = (t as HTMLSelectElement).value;
      year = v ? Number(v) : null;
      render();
    }
  });
  // radio-style buttons: arrows move the choice
  el.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches(".lg-seg [role=radio]") && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
      e.preventDefault();
      metric = metric === "count" ? "km" : "count";
      render();
      el.querySelector<HTMLElement>(`[data-metric="${metric}"]`)?.focus();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !visible()) return;
    if (document.querySelector("dialog[open], .maplibregl-popup, .ub-menu:not([hidden])")) return;
    e.preventDefault();
    close();
  });

  window.addEventListener("hashchange", () => {
    if (location.hash === "#log") open();
    else if (isOpen && !/route=/.test(location.hash)) close(false);
  });

  /* ---------- state ---------- */
  function syncCount(): void {
    const { user, routes } = getState();
    const n = loggedHikes(user, hikedFinder()).length;
    void routes;
    countEl.textContent = String(n);
    btn.setAttribute("aria-label", `Mein Wanderjahr: ${plural(n, "Wanderung", "Wanderungen")}`);
  }
  syncCount();
  subscribe((s, prev) => {
    if (s.user !== prev.user || s.routes !== prev.routes) syncCount();
    if (s.selectedId !== prev.selectedId && isOpen) {
      const wasDetail = !!prev.selectedId;
      sync();
      if (!s.selectedId && wasDetail) {
        if (!/#log/.test(location.hash)) history.replaceState(null, "", "#log");
        // back from a route: focus returns to the entry that opened it
        const id = prev.selectedId!;
        const target =
          el.querySelector<HTMLElement>(`[data-route="${CSS.escape(id)}"]`) ??
          el.querySelector<HTMLElement>("#lg-title");
        target?.focus({ preventScroll: true });
      }
      return;
    }
    if (
      visible() &&
      (s.user !== prev.user || s.routes !== prev.routes || s.filters.list !== prev.filters.list)
    )
      render();
  });

  // own routes renamed, deleted or imported
  onOwnRoutes(() => {
    syncCount();
    if (visible()) render();
  });

  if (location.hash === "#log") open();
}
