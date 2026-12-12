import type { Hike, Route } from "../types";
import { fmtOwnTime, isoDate, parseDurationH } from "../logic/hikelog";
import { loadOwnRoutes, ownRouteById } from "../state/ownroutes";
import { deleteHike, editHike, getState, logHike, routeById } from "../state/store";
import { escapeHtml } from "./format";
import { ICON } from "./icons";
import { fmtDate } from "./list";
import { showToast } from "./toast";

/** Add / edit dialog for one hike plus the compact "Gelaufen" block of the route detail. */

export interface HikeDialogOpts {
  /** route is fixed (detail, edit); without it the user picks one */
  routeId?: string;
  /** index in the route's hike list = edit mode */
  index?: number;
  /** button that opened the dialog: gets the focus back */
  opener?: HTMLElement | null;
}

let dialog: HTMLDialogElement | null = null;
let current: { opts: HikeDialogOpts; opener: HTMLElement | null } | null = null;
let routeLabels = new Map<string, string>();

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

function routeLabel(r: Route): string {
  return `${r.name} (${r.region || r.canton.join(", ")})`;
}

const ownLabel = (name: string): string => `${name} (eigene Route)`;

function build(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.id = "hike-dialog";
  d.className = "hike-dialog";
  d.setAttribute("aria-labelledby", "hd-title");
  d.innerHTML = `<form class="hd-form" novalidate>
    <div class="hd-head">
      <h2 id="hd-title" class="hd-title">Wanderung eintragen</h2>
      <button type="button" class="btn btn-icon hd-x" aria-label="Schliessen" title="Schliessen">${ICON.close}</button>
    </div>
    <div class="hd-body">
      <div class="field hd-route-field">
        <label for="hd-route">Route</label>
        <input id="hd-route" class="hd-route" list="hd-routes" autocomplete="off" placeholder="Name der Route eingeben …" required>
        <datalist id="hd-routes"></datalist>
        <p class="hd-fixed" hidden></p>
      </div>
      <div class="hd-grid">
        <label class="field"><span>Gelaufen am</span><input type="date" class="hd-date" required></label>
        <label class="field"><span>Eigene Zeit (optional)</span><input type="text" class="hd-time" inputmode="decimal" placeholder="z. B. 4:30 oder 4,5" autocomplete="off"></label>
        <label class="field"><span>Bewertung (optional)</span>
          <select class="hd-rating"><option value="">keine Angabe</option>${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} von 5 · ${stars(n)}</option>`).join("")}</select></label>
        <label class="field"><span>Mit wem (optional)</span><input type="text" class="hd-who" maxlength="200" autocomplete="off" placeholder="z. B. Anna, Wandergruppe"></label>
      </div>
      <label class="field"><span>Notiz (optional)</span><textarea class="hd-note" rows="3" maxlength="2000" placeholder="Wetter, Einkehr, Eindrücke …"></textarea></label>
      <p class="hd-error" role="alert" hidden></p>
    </div>
    <div class="hd-foot">
      <button type="button" class="btn hd-delete" hidden>${ICON.close}<span>Löschen</span></button>
      <span class="hd-spacer"></span>
      <button type="button" class="btn hd-cancel">Abbrechen</button>
      <button type="submit" class="btn btn-primary hd-save">Speichern</button>
    </div>
  </form>`;
  document.body.append(d);

  const $ = <T extends HTMLElement>(sel: string) => d.querySelector<T>(sel)!;
  const err = (msg: string, el?: HTMLElement) => {
    const p = $(".hd-error");
    p.textContent = msg;
    p.hidden = !msg;
    el?.focus();
  };

  $(".hd-x").addEventListener("click", () => d.close());
  $(".hd-cancel").addEventListener("click", () => d.close());
  // click on the backdrop closes
  d.addEventListener("mousedown", (e) => {
    if (e.target === d) d.close();
  });
  d.addEventListener("close", () => {
    const c = current;
    current = null;
    const target = c?.opener?.isConnected
      ? c.opener
      : c?.opener?.dataset.fk
        ? document.querySelector<HTMLElement>(`[data-fk="${CSS.escape(c.opener.dataset.fk)}"]`)
        : null;
    (
      target ??
      document.getElementById("log-view")?.querySelector<HTMLElement>("h2") ??
      null
    )?.focus();
  });

  let delTimer = 0;
  const delBtn = $<HTMLButtonElement>(".hd-delete");
  delBtn.addEventListener("click", () => {
    const o = current?.opts;
    if (!o?.routeId || o.index == null) return;
    if (delBtn.dataset.armed !== "1") {
      delBtn.dataset.armed = "1";
      delBtn.querySelector("span")!.textContent = "Wirklich löschen?";
      delBtn.classList.add("danger");
      delTimer = window.setTimeout(() => resetDelete(), 4000);
      return;
    }
    window.clearTimeout(delTimer);
    deleteHike(o.routeId, o.index);
    showToast("Eintrag gelöscht.");
    d.close();
  });
  function resetDelete(): void {
    window.clearTimeout(delTimer);
    delete delBtn.dataset.armed;
    delBtn.querySelector("span")!.textContent = "Löschen";
    delBtn.classList.remove("danger");
  }
  d.addEventListener("close", resetDelete);

  $(".hd-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const o = current?.opts;
    if (!o) return;
    let routeId = o.routeId;
    if (!routeId) {
      const v = $<HTMLInputElement>(".hd-route").value.trim();
      routeId = [...routeLabels].find(([, l]) => l === v)?.[0];
      if (!routeId) return err("Bitte eine Route aus der Vorschlagsliste wählen.", $(".hd-route"));
    }
    const date = $<HTMLInputElement>(".hd-date").value;
    if (!date) return err("Bitte ein Datum angeben.", $(".hd-date"));
    if (date > isoDate()) return err("Das Datum liegt in der Zukunft.", $(".hd-date"));
    const dur = parseDurationH($<HTMLInputElement>(".hd-time").value);
    if (dur === null)
      return err("Eigene Zeit nicht verstanden – z. B. 4:30 oder 4,5 (Stunden).", $(".hd-time"));
    const rating = Number($<HTMLSelectElement>(".hd-rating").value) || undefined;
    const hike: Hike = {
      date,
      note: $<HTMLTextAreaElement>(".hd-note").value,
      withWhom: $<HTMLInputElement>(".hd-who").value,
      rating,
      durationH: dur,
    };
    if (o.index != null) editHike(routeId, o.index, hike);
    else logHike(routeId, hike);
    showToast(o.index != null ? "Änderung gespeichert." : "Wanderung eingetragen.");
    d.close();
  });
  return d;
}

export function openHikeDialog(opts: HikeDialogOpts): void {
  dialog ??= build();
  const d = dialog;
  const $ = <T extends HTMLElement>(sel: string) => d.querySelector<T>(sel)!;
  const { routes, user } = getState();
  const edit = opts.routeId != null && opts.index != null;
  const hike: Hike | undefined = edit ? user[opts.routeId!]?.hikes?.[opts.index!] : undefined;
  if (edit && !hike) return;
  current = { opts, opener: opts.opener ?? (document.activeElement as HTMLElement | null) };

  $("#hd-title").textContent = edit ? "Wanderung bearbeiten" : "Wanderung eintragen";
  $(".hd-save").textContent = edit ? "Speichern" : "Eintragen";
  const fixed = $(".hd-fixed");
  const input = $<HTMLInputElement>(".hd-route");
  if (opts.routeId) {
    const r = routeById(opts.routeId);
    const own = r ? undefined : ownRouteById(opts.routeId);
    fixed.hidden = false;
    fixed.textContent = r ? routeLabel(r) : own ? ownLabel(own.name) : opts.routeId;
    input.hidden = true;
    input.required = false;
    input.value = "";
    d.querySelector<HTMLElement>(".hd-route-field label")!.hidden = true;
  } else {
    fixed.hidden = true;
    input.hidden = false;
    input.required = true;
    input.value = "";
    d.querySelector<HTMLElement>(".hd-route-field label")!.hidden = false;
    // unique labels: add the km when two routes share name and region
    routeLabels = new Map();
    const seen = new Set<string>();
    const add = (id: string, label: string, km: number | null) => {
      let l = label;
      if (seen.has(l)) l += ` · ${km ?? "?"} km`;
      if (seen.has(l)) l += ` · ${id}`;
      seen.add(l);
      routeLabels.set(id, l);
    };
    // own routes first: few, and the ones just planned
    for (const o of loadOwnRoutes()) add(o.id, ownLabel(o.name), Math.round(o.km * 10) / 10);
    for (const r of routes) add(r.id, routeLabel(r), r.distance_km);
    $("#hd-routes").innerHTML = [...routeLabels.values()]
      .map((l) => `<option value="${escapeHtml(l)}"></option>`)
      .join("");
  }
  const date = $<HTMLInputElement>(".hd-date");
  date.max = isoDate();
  date.value = hike?.date ?? isoDate();
  $<HTMLInputElement>(".hd-time").value =
    hike?.durationH != null ? String(hike.durationH).replace(".", ",") : "";
  $<HTMLSelectElement>(".hd-rating").value = hike?.rating ? String(hike.rating) : "";
  $<HTMLInputElement>(".hd-who").value = hike?.withWhom ?? "";
  $<HTMLTextAreaElement>(".hd-note").value = hike?.note ?? "";
  $<HTMLButtonElement>(".hd-delete").hidden = !edit;
  const err = $(".hd-error");
  err.hidden = true;
  err.textContent = "";
  d.showModal();
  (opts.routeId ? date : input).focus();
}

/* ---------- compact block in the route detail ---------- */

export function hikeQuickHtml(): string {
  return `<div class="hike-quick" role="group" aria-labelledby="hq-title">
    <h4 class="hq-title" id="hq-title">Gelaufen</h4>
    <ul class="hike-list" aria-label="Meine Wanderungen auf dieser Route" hidden></ul>
    <div class="hq-add">
      <label class="field"><span>Gelaufen am</span><input type="date" class="hq-date" max="${isoDate()}" value="${isoDate()}"></label>
      <label class="field hq-note-field"><span>Notiz (optional)</span><input type="text" class="hq-note" maxlength="2000" autocomplete="off" placeholder="z. B. Wetter, Einkehr"></label>
      <button type="button" class="btn btn-primary hq-save">${ICON.done}Eintragen</button>
      <button type="button" class="btn hq-more">Mehr Angaben …</button>
    </div>
    <p class="section-hint hq-hint">Eine Route kann mehrfach eingetragen werden. Alle Einträge: «Mein Wanderjahr».</p>
  </div>`;
}

export function wireHikeQuick(root: HTMLElement, routeId: string): void {
  const date = root.querySelector<HTMLInputElement>(".hq-date")!;
  const note = root.querySelector<HTMLInputElement>(".hq-note")!;
  const save = root.querySelector<HTMLButtonElement>(".hq-save")!;
  save.addEventListener("click", () => {
    if (!date.value) {
      date.focus();
      showToast("Bitte ein Datum angeben.");
      return;
    }
    if (date.value > isoDate()) {
      date.focus();
      showToast("Das Datum liegt in der Zukunft.");
      return;
    }
    logHike(routeId, { date: date.value, note: note.value });
    note.value = "";
    date.value = isoDate();
    showToast("Wanderung eingetragen.");
  });
  note.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save.click();
    }
  });
  root
    .querySelector<HTMLButtonElement>(".hq-more")!
    .addEventListener("click", (e) =>
      openHikeDialog({ routeId, opener: e.currentTarget as HTMLElement }),
    );
  root.querySelector(".hike-list")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-edit]");
    if (b) openHikeDialog({ routeId, index: Number(b.dataset.edit), opener: b });
  });
}

/** Re-render the list of this route's hikes (call whenever the user data changes). */
export function syncHikeQuick(root: HTMLElement, routeId: string): void {
  const ul = root.querySelector<HTMLUListElement>(".hike-list");
  if (!ul) return;
  const hikes = getState().user[routeId]?.hikes ?? [];
  ul.hidden = !hikes.length;
  const keep = (document.activeElement as HTMLElement | null)?.dataset?.fk;
  ul.innerHTML = hikes
    .map((h, i) => ({ h, i }))
    .reverse()
    .map(({ h, i }) => {
      const bits = [
        h.durationH != null ? fmtOwnTime(h.durationH) : "",
        h.rating ? `<span aria-label="${h.rating} von 5 Sternen">${stars(h.rating)}</span>` : "",
        h.withWhom ? `mit ${escapeHtml(h.withWhom)}` : "",
      ].filter(Boolean);
      return `<li class="hike-item">
        <div class="hike-main"><strong>${escapeHtml(fmtDate(h.date))}</strong>${bits.length ? `<span class="hike-meta">${bits.join(" · ")}</span>` : ""}
        ${h.note ? `<span class="hike-note">${escapeHtml(h.note)}</span>` : ""}</div>
        <button type="button" class="btn hike-edit" data-edit="${i}" data-fk="hq-${i}" aria-label="Eintrag vom ${escapeHtml(fmtDate(h.date))} bearbeiten">Bearbeiten</button>
      </li>`;
    })
    .join("");
  if (keep) ul.querySelector<HTMLElement>(`[data-fk="${CSS.escape(keep)}"]`)?.focus();
}
