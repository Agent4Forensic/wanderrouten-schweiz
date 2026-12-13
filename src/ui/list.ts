import { filterChips, removeChip } from "../logic/chips";
import { activeFilterCount, filterRoutes, seasonCovers, viewCount } from "../logic/filter";
import { distanceFromPlace, fmtLv95, mapGeoAdminUrl, wgs84ToLv95 } from "../logic/geo";
import { homeSortFallsBack, nearSortFallsBack, sortRoutes } from "../logic/sort";
import { subscribeHome } from "../state/home";
import { homeFactHtml, homeSort } from "./home";
import {
  getState,
  MAX_COMPARE,
  setFilters,
  setState,
  subscribe,
  toggleCompare,
  updateUser,
} from "../state/store";
import type { State } from "../state/store";
import { RADII_KM, type Route, type SortKey, type UserRouteData } from "../types";
import { resetFilters } from "./filters";
import { escapeHtml, fmtDuration, fmtInt, fmtKm, fmtM, MONTHS } from "./format";
import { appStars, ICON, stars } from "./icons";
import {
  NETWORK_LABEL,
  SAC_COLOR,
  SAC_LABEL,
  SAC_UNKNOWN_COLOR,
  TIER_HINT,
  TYPE_LABEL,
  VERIFICATION_HINT,
  VERIFICATION_LABEL,
} from "./labels";
import { showToast } from "./toast";

/** Cards rendered per page (never thousands at once). */
export const PAGE_SIZE = 50;

const SORT_LABEL: Record<SortKey, string> = {
  relevance: "Beste zuerst (Sterne)",
  near: "Nähe zum Start",
  duration: "Gehzeit",
  difficulty: "Schwierigkeit",
  ascent: "Aufstieg",
  length: "Distanz",
  highDesc: "Höchster Punkt (hoch zuerst)",
  highAsc: "Höchster Punkt (tief zuerst)",
  name: "Name",
  homeCar: "Fahrzeit Auto ab Zuhause",
  homeCrow: "Luftlinie ab Zuhause",
};

const dateFmt = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const kmFmt = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const intFmt = new Intl.NumberFormat("de-CH");

export function fmtDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : dateFmt.format(d);
}

/** Source badge: "Empfohlen" (title = why), "SchweizMobil 44 · regional" or "OSM-Route". */
export function tierBadge(r: Route): string {
  if (r.tier === "empfohlen")
    return `<span class="tier tier-empfohlen" title="${escapeHtml(r.why ?? TIER_HINT.empfohlen)}">${ICON.award}Empfohlen</span>`;
  if (r.tier === "schweizmobil") {
    const net = r.network ? ` · ${NETWORK_LABEL[r.network]}` : "";
    return `<span class="tier tier-schweizmobil" title="${escapeHtml(TIER_HINT.schweizmobil)}">${ICON.signpost}SchweizMobil${r.ref ? ` ${escapeHtml(r.ref)}` : ""}${net}</span>`;
  }
  return `<span class="tier tier-osm" title="${escapeHtml(TIER_HINT.osm)}">OSM-Route</span>`;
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
  const nowM = new Date().getMonth() + 1;
  const inNow = s ? seasonCovers(s, nowM) : null;
  const cells = MONTHS.map((m, i) => {
    const mo = i + 1;
    const on = s
      ? s.from <= s.to
        ? mo >= s.from && mo <= s.to
        : mo >= s.from || mo <= s.to
      : false;
    const cur = mo === nowM ? " now" : "";
    return `<span class="sb-cell${s ? (on ? " on" : "") : " unknown"}${cur}" title="${m}">${m[0]}</span>`;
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
  return `<div class="season-bar${inNow === false ? " is-out" : inNow ? " is-in" : ""}" role="img" aria-label="${escapeHtml(label + (s ? (seasonCovers(s, now) ? ", jetzt in Saison" : `, im ${MONTHS[now - 1]} ausserhalb der Saison`) : ""))}" title="Schätzung nach höchstem Punkt – Schneelage vor Ort prüfen"><span class="sb-cells" aria-hidden="true">${cells}</span><span class="sb-label" aria-hidden="true">${escapeHtml(label)}</span>${status ? `<span aria-hidden="true">${status}</span>` : ""}</div>`;
}

function figures(r: Route): string {
  if (r.verification === "unverified" || r.track_method === "none")
    return `<p class="rc-nodata">Kein Verlauf gefunden – keine Kennzahlen.</p>`;
  const item = (label: string, value: string) =>
    `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`;
  return `<dl class="rc-figs">
    ${item("Distanz", fmtKm(r.distance_km))}
    ${item("Gehzeit", fmtDuration(r.duration_h))}
    ${item("Auf / Ab", `${r.ascent_m == null ? "–" : fmtInt(Math.round(r.ascent_m))} / ${fmtM(r.descent_m)}`)}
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

function card(r: Route, s: State): string {
  const u = s.user[r.id];
  const bookmarked = !!u?.bookmarked;
  const inCompare = s.compareIds.includes(r.id);
  const id = escapeHtml(r.id);
  const titleId = `rc-t-${id}`;
  const sub = [r.region, r.canton.join(", "), TYPE_LABEL[r.type]].filter(Boolean).join(" · ");
  const st = s.filters.start;
  const dist = st ? distanceFromPlace(r, st) : null;
  const lv = r.start ? wgs84ToLv95(r.start.lat, r.start.lon) : null;
  const mapLink = r.start ? mapGeoAdminUrl(r.start.lat, r.start.lon, 9) : null;
  const views = viewCount(r);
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
        ? ` <span class="rc-dist">· ${kmFmt.format(dist)} km ab ${escapeHtml(st!.name)}</span>`
        : ""
    }</p>
    <div class="rc-meta">
      ${appStars(r.stars)}
      ${tierBadge(r)}
      ${r.wikidata && r.tier !== "empfohlen" ? `<span class="chip rc-known" title="Mit Lexikon-Eintrag (Wikidata)">bekannt</span>` : ""}
      ${r.verification === "unverified" ? `<span class="chip verif verif-unverified" title="${escapeHtml(VERIFICATION_HINT.unverified)}">${VERIFICATION_LABEL.unverified}</span>` : ""}
      ${r.track_method === "routed" ? `<span class="chip rc-routed" title="Verlauf im Wegnetz geroutet, nicht aus einer offiziellen Route – Sichtprüfung offen">${ICON.route}Verlauf geroutet</span>` : ""}
    </div>
    ${figures(r)}
    <ul class="rc-facts">
      ${homeFactHtml(r)}
      <li class="${r.pt_start ? "" : "muted"}">${ICON.train}<span>${r.pt_start ? `<span class="visually-hidden">ÖV am Start: </span>${escapeHtml(r.pt_start)}` : "keine Haltestelle beim Start"}</span></li>
      ${views ? `<li>${ICON.view}<span>${views} ${views === 1 ? "Aussichtspunkt/Gipfel" : "Aussichtspunkte/Gipfel"}</span></li>` : ""}
      ${
        lv
          ? `<li class="rc-lv95" title="Startpunkt ${escapeHtml(r.start!.name)} in Landeskoordinaten LV95">${ICON.pin}<span><span class="visually-hidden">Start LV95: </span><span class="mono">${fmtLv95(lv.E)} / ${fmtLv95(lv.N)}</span></span></li>`
          : `<li class="rc-lv95 muted">${ICON.pin}<span>Start unbekannt</span></li>`
      }
    </ul>
    ${seasonBar(r)}
    <div class="rc-foot">
      ${userBadges(r, u)}
      <span class="rc-actions">
        ${
          mapLink
            ? `<a class="btn btn-icon rc-geo" href="${escapeHtml(mapLink)}" target="_blank" rel="noopener" aria-label="Start von ${escapeHtml(r.name)} auf map.geo.admin.ch öffnen (neues Fenster)" title="map.geo.admin.ch">${ICON.external}</a>`
            : ""
        }
        <button type="button" class="btn rc-compare" data-action="compare" aria-pressed="${inCompare}"
          aria-label="Vergleich: ${escapeHtml(r.name)}" title="Zum Vergleich">${ICON.compare}<span aria-hidden="true">Vergleich</span></button>
      </span>
    </div>
  </article>
</li>`;
}

export function mountList(toolbarEl: HTMLElement, listEl: HTMLElement): void {
  toolbarEl.innerHTML = `
    <p class="lt-count" id="result-count" aria-live="polite" aria-atomic="true"></p>
    <div class="lt-sort">
      <label for="sort-select">Sortieren</label>
      <select id="sort-select" class="f-select">
        ${(Object.keys(SORT_LABEL) as SortKey[])
          .map((k) => `<option value="${k}">${SORT_LABEL[k]}</option>`)
          .join("")}
      </select>
    </div>
    <p class="f-hint lt-hint" id="sort-hint" hidden>„Nähe“ braucht einen Startort (Start ab) – sortiert nach Relevanz.</p>
    <p class="f-hint lt-hint" id="sort-hint-home" hidden>Diese Sortierung braucht „Mein Zuhause“ (oben) – sortiert nach Relevanz.</p>
    <ul class="lt-chips" aria-label="Aktive Filter" hidden></ul>
    <button type="button" class="btn lt-reset" hidden>${ICON.reset}Filter zurücksetzen</button>`;
  const count = toolbarEl.querySelector<HTMLElement>("#result-count")!;
  const sortSel = toolbarEl.querySelector<HTMLSelectElement>("#sort-select")!;
  const sortHint = toolbarEl.querySelector<HTMLElement>("#sort-hint")!;
  const sortHintHome = toolbarEl.querySelector<HTMLElement>("#sort-hint-home")!;
  const resetBtn = toolbarEl.querySelector<HTMLButtonElement>(".lt-reset")!;
  const chipList = toolbarEl.querySelector<HTMLUListElement>(".lt-chips")!;
  resetBtn.addEventListener("click", () => {
    resetFilters();
    document.querySelector<HTMLInputElement>("#search")?.focus();
  });
  sortSel.addEventListener("change", () => setState({ sort: sortSel.value as SortKey }));
  chipList.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-chip]");
    if (!b) return;
    const all = [...chipList.querySelectorAll<HTMLButtonElement>("[data-chip]")];
    const idx = all.indexOf(b);
    setFilters(removeChip(getState().filters, b.dataset.chip!));
    // keep keyboard focus in the chip row (next chip, else the search field)
    const next = chipList.querySelectorAll<HTMLButtonElement>("[data-chip]");
    (
      next[Math.min(idx, next.length - 1)] ?? document.querySelector<HTMLElement>("#search")
    )?.focus();
  });
  const scroller = (): HTMLElement | null => listEl.closest<HTMLElement>(".panel");

  let shown: Route[] = [];
  let limit = PAGE_SIZE;

  const moreItem = (): string => {
    const rest = shown.length - limit;
    if (rest <= 0) return "";
    const n = Math.min(PAGE_SIZE, rest);
    return `<li class="list-more"><button type="button" class="btn list-more-btn" data-action="more">Weitere ${n} anzeigen <span class="muted">(${intFmt.format(rest)} übrig)</span></button></li>`;
  };

  function emptyHtml(s: State): string {
    const st = s.filters.start;
    const bigger = st ? RADII_KM.find((k) => k > s.filters.radiusKm) : undefined;
    return `<li class="list-empty">
      <p><strong>Keine Route passt.</strong><br>${
        st
          ? `Im Umkreis von ${s.filters.radiusKm} km ab ${escapeHtml(st.name)} liegt kein passender Start.`
          : "Filter lockern oder zurücksetzen."
      }</p>
      ${bigger ? `<button type="button" class="btn" data-action="radius" data-km="${bigger}">Umkreis auf ${bigger} km erweitern</button>` : ""}
      <button type="button" class="btn btn-primary" data-action="reset">${ICON.reset}Filter zurücksetzen</button>
    </li>`;
  }

  /** Recompute the result list (filters, sort, routes changed). */
  function compute(): void {
    const s = getState();
    shown = sortRoutes(filterRoutes(s.routes, s.filters, s.user), s.sort, s.filters, homeSort());
  }

  function renderToolbar(): void {
    const s = getState();
    sortSel.value = s.sort;
    sortHint.hidden = !nearSortFallsBack(s.sort, s.filters);
    sortHintHome.hidden = !homeSortFallsBack(s.sort, homeSort());
    resetBtn.hidden = activeFilterCount(s.filters) === 0 && !s.filters.query;
    const total = s.routes.length;
    const st = s.filters.start;
    const base =
      shown.length === total
        ? `${intFmt.format(total)} Routen`
        : `${intFmt.format(shown.length)} von ${intFmt.format(total)} Routen`;
    count.textContent = st ? `${base} · ${s.filters.radiusKm} km ab ${st.name}` : base;
    const chips = filterChips(s.filters);
    chipList.hidden = chips.length === 0;
    chipList.innerHTML = chips
      .map(
        (c) =>
          `<li><button type="button" class="fchip" data-chip="${escapeHtml(c.key)}" aria-label="Filter entfernen: ${escapeHtml(c.label)}"><span>${escapeHtml(c.label)}</span>${ICON.close}</button></li>`,
      )
      .join("");
  }

  /** Rebuild the rendered cards (0..limit), keeping focus and scroll position. */
  function render(): void {
    const s = getState();
    const active = document.activeElement as HTMLElement | null;
    const focusLi = active && listEl.contains(active) ? active.closest<HTMLElement>("li") : null;
    const focusKey = focusLi ? { id: focusLi.dataset.id, action: active!.dataset.action } : null;
    const sc = scroller();
    const top = sc?.scrollTop ?? 0;

    listEl.innerHTML = shown.length
      ? shown
          .slice(0, limit)
          .map((r) => card(r, s))
          .join("") + moreItem()
      : emptyHtml(s);

    if (sc) sc.scrollTop = top;
    if (focusKey) {
      const li = focusKey.id
        ? listEl.querySelector<HTMLElement>(`li[data-id="${CSS.escape(focusKey.id)}"]`)
        : listEl.querySelector<HTMLElement>("li.list-more");
      const target =
        (focusKey.action && li?.querySelector<HTMLElement>(`[data-action="${focusKey.action}"]`)) ||
        li?.querySelector<HTMLElement>(".rc-main");
      target?.focus({ preventScroll: true });
    }
    observeMore();
  }

  /** Append the next page without touching the rendered cards. */
  function loadMore(focusFirst: boolean): void {
    if (limit >= shown.length) return;
    const s = getState();
    const from = limit;
    limit = Math.min(shown.length, limit + PAGE_SIZE);
    const moreLi = listEl.querySelector("li.list-more");
    const html = shown
      .slice(from, limit)
      .map((r) => card(r, s))
      .join("");
    const tpl = document.createElement("template");
    tpl.innerHTML = html + moreItem();
    const firstNew = tpl.content.firstElementChild as HTMLElement | null;
    moreLi?.replaceWith(tpl.content);
    if (focusFirst)
      firstNew?.querySelector<HTMLElement>(".rc-main")?.focus({ preventScroll: false });
    observeMore();
  }

  // auto-load when the "more" button comes near the visible area (the button stays for keyboard
  // users). Root = the panel when it scrolls itself (desktop), else the viewport (mobile).
  let io: IntersectionObserver | null = null;
  let ioRoot: Element | null | undefined;
  function observeMore(): void {
    if (typeof IntersectionObserver !== "function") return;
    const sc = scroller();
    const ov = sc ? getComputedStyle(sc).overflowY : "";
    const root = sc && (ov === "auto" || ov === "scroll") ? sc : null;
    if (!io || root !== ioRoot) {
      io?.disconnect();
      ioRoot = root;
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((en) => en.isIntersecting)) loadMore(false);
        },
        { root, rootMargin: "0px 0px 400px 0px" },
      );
    }
    io.disconnect();
    const more = listEl.querySelector("li.list-more");
    if (more) io.observe(more);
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
    if (action === "more") {
      loadMore(true);
      return;
    }
    if (action === "radius") {
      setFilters({ radiusKm: Number(t.dataset.km) });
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

  compute();
  renderToolbar();
  render();
  // "Mein Zuhause" set, changed or more driving times arrived: new figures (and order, if sorted by it)
  let homeFrame = 0;
  subscribeHome(() => {
    cancelAnimationFrame(homeFrame);
    homeFrame = requestAnimationFrame(() => {
      const s = getState();
      if (s.sort === "homeCar" || s.sort === "homeCrow") {
        compute();
        renderToolbar();
      }
      render();
    });
  });
  subscribe((s, prev) => {
    if (s.routes !== prev.routes || s.filters !== prev.filters || s.sort !== prev.sort) {
      compute();
      limit = PAGE_SIZE;
      renderToolbar();
      render();
      if (s.filters !== prev.filters || s.sort !== prev.sort)
        scroller()?.scrollTo({ top: listTop() });
      return;
    }
    if (s.user !== prev.user) {
      // list filters (Merkliste …) depend on user data
      if (s.filters.list !== "all") {
        compute();
        renderToolbar();
      }
      render();
      return;
    }
    if (s.compareIds !== prev.compareIds) {
      render();
      return;
    }
    if (s.hoverId !== prev.hoverId) setMarker("is-hover", prev.hoverId, s.hoverId);
    if (s.selectedId !== prev.selectedId) setMarker("is-selected", prev.selectedId, s.selectedId);
  });

  /** Scroll offset that keeps the filters out of view only if the user had scrolled past them. */
  function listTop(): number {
    const sc = scroller();
    if (!sc) return 0;
    const tb = toolbarEl.offsetTop;
    return Math.min(sc.scrollTop, tb);
  }
}
