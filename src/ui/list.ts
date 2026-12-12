import { START_CITIES } from "../logic/cities";
import { activeFilterCount, filterRoutes } from "../logic/filter";
import { distanceFromCity, fmtLv95, wgs84ToLv95 } from "../logic/geo";
import { distanceSortFallsBack, sortRoutes } from "../logic/sort";
import {
  getState,
  MAX_COMPARE,
  setState,
  subscribe,
  toggleCompare,
  updateUser,
} from "../state/store";
import type { State } from "../state/store";
import type { Route, SortKey, UserRouteData } from "../types";
import { resetFilters } from "./filters";
import { seasonCovers } from "../logic/filter";
import { escapeHtml, fmtDuration, fmtKm, fmtM, MONTHS } from "./format";
import { ICON, stars } from "./icons";
import {
  METHOD_LABEL,
  SAC_COLOR,
  SAC_LABEL,
  SAC_UNKNOWN_COLOR,
  TYPE_LABEL,
  VERIFICATION_HINT,
  VERIFICATION_LABEL,
} from "./labels";
import { showToast } from "./toast";

const SORT_LABEL: Record<SortKey, string> = {
  name: "Name",
  distance: "Entfernung",
  duration: "Gehzeit",
  difficulty: "Schwierigkeit",
  ascent: "Aufstieg",
};

const dateFmt = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const kmFmt = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

export function fmtDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
}

/** SAC badge HTML (shared with compare). */
export function sacBadge(sac: Route["sac"]): string {
  if (!sac)
    return `<span class="sac-badge" style="background:${SAC_UNKNOWN_COLOR}" title="SAC-Grad unbekannt">–</span>`;
  const light = sac === "T1" || sac === "T2" ? " sac-light" : "";
  return `<span class="sac-badge${light}" style="background:${SAC_COLOR[sac]}" title="${escapeHtml(SAC_LABEL[sac])}">${sac}</span>`;
}

function seasonBar(r: Route): string {
  const s = r.season;
  const cells = MONTHS.map((m, i) => {
    const mo = i + 1;
    const on = s
      ? s.from <= s.to
        ? mo >= s.from && mo <= s.to
        : mo >= s.from || mo <= s.to
      : false;
    return `<span class="sb-cell${s ? (on ? " on" : "") : " unknown"}" title="${m}">${m[0]}</span>`;
  }).join("");
  const label = s
    ? `Saison (geschätzt) ${MONTHS[s.from - 1]}–${MONTHS[s.to - 1]}`
    : "Saison ungeprüft";
  const now = new Date().getMonth() + 1;
  const status = s
    ? seasonCovers(s, now)
      ? `<span class="sb-now sb-in">jetzt Saison</span>`
      : `<span class="sb-now sb-out">${escapeHtml(MONTHS[now - 1])}: ausserhalb</span>`
    : "";
  return `<div class="season-bar" role="img" aria-label="${escapeHtml(label + (s ? (seasonCovers(s, now) ? ", jetzt in Saison" : `, im ${MONTHS[now - 1]} ausserhalb der Saison`) : ""))}" title="Schätzung nach höchstem Punkt – Schneelage vor Ort prüfen"><span class="sb-cells" aria-hidden="true">${cells}</span><span class="sb-label" aria-hidden="true">${escapeHtml(label)}</span>${status ? `<span aria-hidden="true">${status}</span>` : ""}</div>`;
}

function figures(r: Route): string {
  if (r.verification === "unverified" || r.track_method === "none")
    return `<p class="rc-nodata">Kein Verlauf gefunden – keine Kennzahlen.</p>`;
  const item = (label: string, value: string) =>
    `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`;
  return `<dl class="rc-figs">
    ${item("Distanz", fmtKm(r.distance_km))}
    ${item("Gehzeit", fmtDuration(r.duration_h))}
    ${item("Auf / Ab", `${fmtM(r.ascent_m)} / ${fmtM(r.descent_m)}`)}
    ${item("Höchster Pkt.", fmtM(r.high_point_m))}
  </dl>`;
}

function userBadges(r: Route, u: UserRouteData | undefined): string {
  const name = escapeHtml(r.name);
  const wish = !!u?.wish;
  const done = !!u?.doneOn;
  return `<div class="rc-user">
    <button type="button" class="btn ub ub-wish" data-action="wish" aria-pressed="${wish}" aria-label="Will ich noch: ${name}">${ICON.wish}<span aria-hidden="true">Will ich</span></button>
    <button type="button" class="btn ub ub-done" data-action="done" aria-pressed="${done}" aria-label="Gelaufen: ${name}">${ICON.done}<span aria-hidden="true">${done ? `Gelaufen am ${escapeHtml(fmtDate(u!.doneOn!))}` : "Gelaufen"}</span></button>
    ${u?.rating ? stars(u.rating) : ""}
  </div>`;
}

function card(r: Route, s: State, cityName: string | null): string {
  const u = s.user[r.id];
  const bookmarked = !!u?.bookmarked;
  const inCompare = s.compareIds.includes(r.id);
  const id = escapeHtml(r.id);
  const titleId = `rc-t-${id}`;
  const sub = [r.region, r.canton.join(", "), TYPE_LABEL[r.type]].filter(Boolean).join(" · ");
  const dist = cityName ? distanceFromCity(r, s.filters.fromCity) : null;
  const lv = r.start ? wgs84ToLv95(r.start.lat, r.start.lon) : null;
  const mapLink = r.links?.map_geo_admin;
  const classes = ["route-card"];
  if (r.id === s.selectedId) classes.push("is-selected");
  if (r.id === s.hoverId) classes.push("is-hover");

  return `<li class="${classes.join(" ")}" data-id="${id}">
  <article class="rc" aria-labelledby="${titleId}">
    <div class="rc-head">
      ${sacBadge(r.sac)}
      <h2 class="rc-title" id="${titleId}"><button type="button" class="rc-main" data-action="select">${escapeHtml(r.name)}</button></h2>
      <button type="button" class="btn btn-icon rc-bookmark" data-action="bookmark" aria-pressed="${bookmarked}"
        aria-label="Merkliste: ${escapeHtml(r.name)}" title="${bookmarked ? "Von der Merkliste entfernen" : "Auf die Merkliste"}">${ICON.bookmark}</button>
    </div>
    <p class="rc-sub">${escapeHtml(sub)}${
      dist != null
        ? ` <span class="rc-dist">· ${kmFmt.format(dist)} km Luftlinie ab ${escapeHtml(cityName!)}</span>`
        : ""
    }</p>
    <div class="rc-meta">
      <span class="chip verif verif-${r.verification}" title="${escapeHtml(VERIFICATION_HINT[r.verification])}">${VERIFICATION_LABEL[r.verification]}</span>
      <span class="rc-method">${escapeHtml(METHOD_LABEL[r.track_method])}</span>
      ${r.track_method === "routed" ? `<span class="chip rc-routed" title="Verlauf im Wegnetz geroutet, nicht aus einer offiziellen Route – Sichtprüfung offen">${ICON.route}Verlauf geroutet</span>` : ""}
    </div>
    ${figures(r)}
    ${seasonBar(r)}
    ${userBadges(r, u)}
    <div class="rc-foot">
      ${
        lv
          ? `<span class="rc-lv95" title="Startpunkt ${escapeHtml(r.start!.name)} in Landeskoordinaten LV95">${ICON.pin}<span class="visually-hidden">Start LV95: </span><span class="mono">${fmtLv95(lv.E)} / ${fmtLv95(lv.N)}</span></span>`
          : `<span class="rc-lv95 muted">Start unbekannt</span>`
      }
      <span class="rc-actions">
        ${
          mapLink
            ? `<a class="btn btn-icon rc-geo" href="${escapeHtml(mapLink)}" target="_blank" rel="noopener" aria-label="${escapeHtml(r.name)} auf map.geo.admin.ch öffnen (neues Fenster)" title="map.geo.admin.ch">${ICON.external}</a>`
            : ""
        }
        <button type="button" class="btn rc-compare" data-action="compare" aria-pressed="${inCompare}"
          aria-label="Vergleich: ${escapeHtml(r.name)}">${ICON.compare}<span aria-hidden="true">Vergleich</span></button>
      </span>
    </div>
  </article>
</li>`;
}

export function mountList(toolbarEl: HTMLElement, listEl: HTMLElement): void {
  toolbarEl.innerHTML = `
    <p class="lt-count" id="result-count" aria-live="polite" aria-atomic="true"></p>
    <button type="button" class="btn lt-reset" hidden>${ICON.reset}Filter zurücksetzen</button>
    <div class="lt-sort">
      <label for="sort-select">Sortieren</label>
      <select id="sort-select" class="f-select">
        ${(Object.keys(SORT_LABEL) as SortKey[])
          .map((k) => `<option value="${k}">${SORT_LABEL[k]}</option>`)
          .join("")}
      </select>
    </div>
    <p class="f-hint lt-hint" id="sort-hint" hidden>Entfernung braucht eine Startstadt (Weitere Filter) – sortiert nach Name.</p>`;
  const count = toolbarEl.querySelector<HTMLElement>("#result-count")!;
  const sortSel = toolbarEl.querySelector<HTMLSelectElement>("#sort-select")!;
  const sortHint = toolbarEl.querySelector<HTMLElement>("#sort-hint")!;
  const resetBtn = toolbarEl.querySelector<HTMLButtonElement>(".lt-reset")!;
  resetBtn.addEventListener("click", () => {
    resetFilters();
    document.querySelector<HTMLInputElement>("#search")?.focus();
  });
  sortSel.addEventListener("change", () => setState({ sort: sortSel.value as SortKey }));
  const scroller = (): HTMLElement | null => listEl.closest<HTMLElement>(".panel");

  function render(): void {
    const s = getState();
    const shown = sortRoutes(filterRoutes(s.routes, s.filters, s.user), s.sort, s.filters);
    const cityName = START_CITIES.find((c) => c.id === s.filters.fromCity)?.name ?? null;

    sortSel.value = s.sort;
    sortHint.hidden = !distanceSortFallsBack(s.sort, s.filters);
    resetBtn.hidden = activeFilterCount(s.filters) === 0 && !s.filters.query;
    const total = s.routes.length;
    count.textContent =
      shown.length === total ? `${total} Routen` : `${shown.length} von ${total} Routen`;

    // keep focus and scroll position across the rebuild
    const active = document.activeElement as HTMLElement | null;
    const focusLi = active && listEl.contains(active) ? active.closest<HTMLElement>("li") : null;
    const focusKey = focusLi ? { id: focusLi.dataset.id, action: active!.dataset.action } : null;
    const sc = scroller();
    const top = sc?.scrollTop ?? 0;

    listEl.innerHTML = shown.length
      ? shown.map((r) => card(r, s, cityName)).join("")
      : `<li class="list-empty">
          <p><strong>Keine Route passt.</strong><br>Filter lockern oder zurücksetzen.</p>
          <button type="button" class="btn btn-primary" data-action="reset">${ICON.reset}Filter zurücksetzen</button>
        </li>`;

    if (sc) sc.scrollTop = top;
    if (focusKey) {
      const li = [...listEl.querySelectorAll<HTMLElement>("li[data-id]")].find(
        (x) => x.dataset.id === focusKey.id,
      );
      const target =
        (focusKey.action && li?.querySelector<HTMLElement>(`[data-action="${focusKey.action}"]`)) ||
        li?.querySelector<HTMLElement>(".rc-main");
      target?.focus({ preventScroll: true });
    }
  }

  function setMarker(cls: string, prevId: string | null, id: string | null): void {
    if (prevId) listEl.querySelector(`li[data-id="${CSS.escape(prevId)}"]`)?.classList.remove(cls);
    if (id) listEl.querySelector(`li[data-id="${CSS.escape(id)}"]`)?.classList.add(cls);
  }

  listEl.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!t) return;
    const action = t.dataset.action;
    if (action === "reset") {
      resetFilters();
      return;
    }
    const id = t.closest<HTMLElement>("li")?.dataset.id;
    if (!id) return;
    if (action === "select") setState({ selectedId: id });
    else if (action === "bookmark")
      updateUser(id, { bookmarked: !getState().user[id]?.bookmarked });
    else if (action === "wish") updateUser(id, { wish: !getState().user[id]?.wish });
    else if (action === "done") {
      if (getState().user[id]?.doneOn) updateUser(id, { doneOn: undefined });
      else {
        const d = new Date();
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        updateUser(id, { doneOn: iso, wish: false });
        showToast("Als gelaufen gespeichert (heute) – Datum in den Details änderbar.");
      }
    } else if (action === "compare") {
      const ids = getState().compareIds;
      if (!ids.includes(id) && ids.length >= MAX_COMPARE) {
        showToast(`Höchstens ${MAX_COMPARE} Routen vergleichen – zuerst eine entfernen.`);
        return;
      }
      toggleCompare(id);
    }
  });

  // hover/focus → hoverId (map highlight). Only toggles classes, no rebuild.
  const hoverTo = (id: string | null) => {
    if (getState().hoverId !== id) setState({ hoverId: id });
  };
  listEl.addEventListener("mouseover", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-id]");
    if (li) hoverTo(li.dataset.id!);
  });
  listEl.addEventListener("mouseleave", () => hoverTo(null));
  listEl.addEventListener("focusin", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-id]");
    hoverTo(li?.dataset.id ?? null);
  });
  listEl.addEventListener("focusout", (e) => {
    if (!listEl.contains(e.relatedTarget as Node | null)) hoverTo(null);
  });

  render();
  subscribe((s, prev) => {
    if (
      s.routes !== prev.routes ||
      s.filters !== prev.filters ||
      s.sort !== prev.sort ||
      s.user !== prev.user ||
      s.compareIds !== prev.compareIds
    ) {
      render();
      return;
    }
    if (s.hoverId !== prev.hoverId) setMarker("is-hover", prev.hoverId, s.hoverId);
    if (s.selectedId !== prev.selectedId) setMarker("is-selected", prev.selectedId, s.selectedId);
  });
}
