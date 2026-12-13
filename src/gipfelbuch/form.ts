/**
 * Entry dialog of the Gipfelbuch: choose a summit (search in swissNAMES3D) or take the one from
 * the map, date (today by default), company and note. Used on the Gipfelbuch page and in the map
 * (quickadd.ts). Styles: form.css (self-contained, also used inside the map app).
 */
import {
  MAX_NAME,
  MAX_NOTE,
  MAX_WITH,
  SOURCE_LABEL,
  fmtEle,
  newId,
  sameAscent,
  today,
  type SummitEntry,
  type SummitSource,
} from "./book";
import { validDate } from "../logic/hikelog";
import { loadPeaks, searchPeaks, withNear, type Peak } from "./peaks";
import "./form.css";

export interface PresetSummit {
  name: string;
  ele: number | null;
  lon: number | null;
  lat: number | null;
  src: SummitSource;
}

export interface EntryDialogOpts {
  /** entry to edit; absent → new entry */
  entry?: SummitEntry;
  /** summit given (from the map): no search */
  preset?: PresetSummit;
  /** the book as it is: to warn about the same ascent twice */
  existing: SummitEntry[];
  opener?: HTMLElement | null;
  onSave: (e: SummitEntry) => void;
  onDelete?: (id: string) => void;
  /** extra content at the start of the footer (e.g. a link to the Gipfelbuch) */
  footStart?: string;
}

const esc = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const CLOSE_SVG =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';

let seq = 0;

function chosenHtml(s: PresetSummit, type = "", near = ""): string {
  const where = [type, near ? `bei ${near}` : ""].filter(Boolean).join(", ");
  return `<p class="gbf-name">${esc(s.name)}</p>
    <p class="gbf-meta"><span class="${s.ele == null ? "gbf-unv" : ""}">${esc(fmtEle(s.ele))}</span>${where ? ` – ${esc(where)}` : ""}</p>
    <p class="gbf-src">${s.src === "own" ? "Eigener Eintrag: Höhe ungeprüft, nicht in der Berglinie." : `Name und Höhe: ${esc(SOURCE_LABEL[s.src])}`}</p>`;
}

export function openEntryDialog(o: EntryDialogOpts): HTMLDialogElement {
  const id = `gbf${++seq}`;
  const editing = !!o.entry;
  let chosen: PresetSummit | null = o.entry
    ? { name: o.entry.name, ele: o.entry.ele, lon: o.entry.lon, lat: o.entry.lat, src: o.entry.src }
    : (o.preset ?? null);
  const searchable = !o.entry && !o.preset;
  const max = today();

  const d = document.createElement("dialog");
  d.className = "gb-dialog";
  d.setAttribute("aria-labelledby", `${id}-t`);
  d.innerHTML = `<form class="hd-form" method="dialog" novalidate>
    <div class="hd-head">
      <h2 id="${id}-t" class="hd-title">${editing ? "Eintrag bearbeiten" : "Gipfel eintragen"}</h2>
      <button type="button" class="btn btn-icon hd-x" aria-label="Schliessen" title="Schliessen">${CLOSE_SVG}</button>
    </div>
    <div class="hd-body">
      <div class="gbf-pick" ${searchable ? "" : "hidden"}>
        <label class="field gbf-field" for="${id}-q"><span>Gipfel</span>
          <input id="${id}-q" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false"
            aria-controls="${id}-list" autocomplete="off" spellcheck="false" maxlength="${MAX_NAME}"
            placeholder="Name, z. B. Säntis" aria-describedby="${id}-qh" />
        </label>
        <p id="${id}-qh" class="gbf-hint">Gipfel der Schweiz aus swissNAMES3D (swisstopo), mit Höhe.</p>
        <ul id="${id}-list" class="gbf-list" role="listbox" aria-label="Gefundene Gipfel" hidden></ul>
      </div>
      <div class="gbf-chosen" ${chosen ? "" : "hidden"}>
        <div class="gbf-chosen-text" aria-live="polite">${chosen ? chosenHtml(chosen) : ""}</div>
        <button type="button" class="btn gbf-change" ${searchable ? "" : "hidden"}>Anderen Gipfel wählen</button>
      </div>
      <div class="hd-grid">
        <label class="field" for="${id}-d"><span>Datum</span>
          <input id="${id}-d" type="date" required max="${max}" value="${esc(o.entry?.date ?? max)}" />
        </label>
        <label class="field" for="${id}-w"><span>Begleitung <small>(optional)</small></span>
          <input id="${id}-w" type="text" maxlength="${MAX_WITH}" autocomplete="off" value="${esc(o.entry?.withWhom ?? "")}" placeholder="z. B. Anna und Reto" />
        </label>
      </div>
      <label class="field" for="${id}-n"><span>Notiz <small>(optional)</small></span>
        <textarea id="${id}-n" rows="3" maxlength="${MAX_NOTE}" placeholder="Wetter, Weg, Aussicht …">${esc(o.entry?.note ?? "")}</textarea>
      </label>
      <p class="hd-error" role="alert" hidden></p>
    </div>
    <div class="hd-foot">
      ${o.footStart ?? ""}
      ${editing && o.onDelete ? '<button type="button" class="btn hd-delete danger gbf-del">Löschen</button>' : ""}
      <span class="hd-spacer"></span>
      <button type="button" class="btn gbf-cancel">Abbrechen</button>
      <button type="submit" class="btn btn-primary">${editing ? "Speichern" : "Eintragen"}</button>
    </div>
  </form>`;
  document.body.append(d);

  const $ = <T extends HTMLElement>(sel: string) => d.querySelector<T>(sel)!;
  const q = $<HTMLInputElement>(`#${id}-q`);
  const list = $<HTMLUListElement>(`#${id}-list`);
  const pick = $(".gbf-pick");
  const chosenBox = $(".gbf-chosen");
  const chosenText = $(".gbf-chosen-text");
  const err = $(".hd-error");
  const dateIn = $<HTMLInputElement>(`#${id}-d`);
  let hits: Peak[] = [];
  let active = -1;
  let places: Awaited<ReturnType<typeof loadPeaks>>["places"] = [];

  const showErr = (msg: string) => {
    err.textContent = msg;
    err.hidden = !msg;
  };
  const close = () => d.close();
  d.addEventListener("close", () => {
    d.remove();
    o.opener?.focus();
  });
  $(".hd-x").addEventListener("click", close);
  $(".gbf-cancel").addEventListener("click", close);
  d.addEventListener("mousedown", (e) => {
    if (e.target === d) close();
  });
  d.querySelector(".gbf-del")?.addEventListener("click", () => {
    if (!o.entry || !o.onDelete) return;
    if (!confirm(`«${o.entry.name}» vom ${o.entry.date.split("-").reverse().join(".")} löschen?`))
      return;
    o.onDelete(o.entry.id);
    close();
  });

  /* ---------- search (combobox) ---------- */
  const setActive = (i: number) => {
    active = i;
    [...list.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
    if (i >= 0) {
      q.setAttribute("aria-activedescendant", `${id}-o${i}`);
      list.children[i]?.scrollIntoView({ block: "nearest" });
    } else q.removeAttribute("aria-activedescendant");
  };
  const openList = (open: boolean) => {
    list.hidden = !open;
    q.setAttribute("aria-expanded", String(open));
    if (!open) setActive(-1);
  };
  const choose = (s: PresetSummit, type = "", near = "") => {
    chosen = s;
    chosenText.innerHTML = chosenHtml(s, type, near);
    chosenBox.hidden = false;
    pick.hidden = true;
    openList(false);
    showErr("");
    dateIn.focus();
  };
  const render = () => {
    const raw = q.value.trim();
    const items = hits.map((p, i) => {
      withNear(p, places);
      const where = [p.type, p.near ? `bei ${p.near}` : ""].filter(Boolean).join(", ");
      return `<li id="${id}-o${i}" role="option" aria-selected="false" data-i="${i}">
        <span class="gbf-o-name">${esc(p.name)}</span><span class="gbf-o-ele">${esc(fmtEle(p.ele))}</span>
        <span class="gbf-o-where">${esc(where)}</span></li>`;
    });
    if (raw.length >= 2)
      items.push(`<li id="${id}-o${hits.length}" role="option" aria-selected="false" data-own="1" class="gbf-own">
        <span class="gbf-o-name">«${esc(raw)}» ohne Höhe eintragen</span><span class="gbf-o-where">Nicht gefunden? Eigener Eintrag, Höhe ungeprüft</span></li>`);
    list.innerHTML = items.join("");
    openList(items.length > 0);
  };
  const pickIndex = (i: number) => {
    const li = list.children[i] as HTMLElement | undefined;
    if (!li) return;
    if (li.dataset.own) {
      const name = q.value.trim().slice(0, MAX_NAME);
      choose({ name, ele: null, lon: null, lat: null, src: "own" });
      return;
    }
    const p = hits[Number(li.dataset.i)];
    choose(
      { name: p.name, ele: p.ele, lon: p.lon, lat: p.lat, src: "swissnames3d" },
      p.type,
      p.near ?? "",
    );
  };
  if (searchable) {
    let data: Awaited<ReturnType<typeof loadPeaks>> | null = null;
    loadPeaks().then(
      (x) => {
        data = x;
        places = x.places;
        if (q.value.trim()) {
          hits = searchPeaks(x.peaks, q.value);
          render();
        }
      },
      () => {
        $(`#${id}-qh`).textContent =
          "Gipfelliste nicht erreichbar – eigener Eintrag ohne Höhe möglich.";
      },
    );
    q.addEventListener("input", () => {
      hits = data ? searchPeaks(data.peaks, q.value) : [];
      render();
    });
    q.addEventListener("keydown", (e) => {
      const n = list.children.length;
      if (e.key === "ArrowDown" && n) {
        e.preventDefault();
        if (list.hidden) openList(true);
        setActive((active + 1) % n);
      } else if (e.key === "ArrowUp" && n) {
        e.preventDefault();
        setActive(active <= 0 ? n - 1 : active - 1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (active >= 0) pickIndex(active);
        else if (n) pickIndex(0);
      } else if (e.key === "Escape" && !list.hidden) {
        e.preventDefault();
        openList(false);
      }
    });
    list.addEventListener("mousedown", (e) => e.preventDefault());
    list.addEventListener("click", (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>("li[role=option]");
      if (li) pickIndex([...list.children].indexOf(li));
    });
    $(".gbf-change").addEventListener("click", () => {
      chosen = null;
      chosenBox.hidden = true;
      pick.hidden = false;
      q.focus();
      q.select();
    });
  }

  /* ---------- save ---------- */
  $<HTMLFormElement>("form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!chosen) {
      showErr("Bitte zuerst einen Gipfel wählen.");
      q.focus();
      return;
    }
    const date = dateIn.value;
    if (!validDate(date)) {
      showErr("Bitte ein gültiges Datum wählen.");
      dateIn.focus();
      return;
    }
    if (date > max) {
      showErr("Das Datum liegt in der Zukunft.");
      dateIn.focus();
      return;
    }
    const entry: SummitEntry = {
      id: o.entry?.id ?? newId(),
      name: chosen.name,
      ele: chosen.ele,
      lon: chosen.lon,
      lat: chosen.lat,
      date,
      src: chosen.src,
      added: o.entry?.added ?? new Date().toISOString(),
    };
    const note = $<HTMLTextAreaElement>(`#${id}-n`).value.trim();
    const withWhom = $<HTMLInputElement>(`#${id}-w`).value.trim();
    if (note) entry.note = note.slice(0, MAX_NOTE);
    if (withWhom) entry.withWhom = withWhom.slice(0, MAX_WITH);
    if (o.existing.some((x) => x.id !== entry.id && sameAscent(x, entry))) {
      showErr(`${entry.name} ist für diesen Tag schon eingetragen.`);
      return;
    }
    o.onSave(entry);
    close();
  });

  d.showModal();
  (searchable ? q : dateIn).focus();
  return d;
}
