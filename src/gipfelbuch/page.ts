/**
 * Gipfelbuch page (gipfelbuch.html, DECISIONS Nr. 104): Berglinie, figures, list by year, small
 * map, entry dialog, export/import. Deep links: `#e=<id>` selects an entry, `#neu` opens the dialog.
 */
import { saveTextFile } from "../platform/files";
import { openAbout } from "../ui/about";
import { showToast } from "../ui/toast";
import {
  BOOK_KEY,
  SOURCE_LABEL,
  bookStats,
  exportBook,
  fmtDateLong,
  fmtEle,
  fmtInt,
  groupByYear,
  mergeBook,
  parseBookImport,
  today,
  yearOf,
  yearsOf,
  type SummitEntry,
} from "./book";
import { renderChart, wireChart } from "./chart";
import { openEntryDialog } from "./form";
import { createMiniMap, type MiniMap } from "./minimap";
import { deleteEntry, getBook, onBook, reloadBook, setBook, upsertEntry } from "./store";

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} fehlt`);
  return el as T;
};
const esc = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const MONTHS_SHORT = [
  "Jan.",
  "Feb.",
  "März",
  "Apr.",
  "Mai",
  "Juni",
  "Juli",
  "Aug.",
  "Sept.",
  "Okt.",
  "Nov.",
  "Dez.",
];
const dayMonth = (d: string) => {
  const [, m, day] = d.split("-").map(Number);
  return `${day}. ${MONTHS_SHORT[m - 1]}`;
};
const monthYear = (d: string) => {
  const [y, m] = d.split("-").map(Number);
  return `${MONTHS_SHORT[m - 1]} ${y}`;
};

let year: number | null = null;
let selected: string | null = null;
let firstChart = true;
let mini: MiniMap | null = null;

const visible = (): SummitEntry[] => {
  const all = getBook();
  return year == null ? all : all.filter((e) => yearOf(e) === year);
};

/* ---------- header: lede, figures, years ---------- */

function renderHead(): void {
  const all = getBook();
  const st = bookStats(all);
  const lede = $("gb-lede");
  if (!st.count)
    lede.textContent = "Bestiegene Gipfel mit Datum – als Berglinie nach Zeit und Höhe.";
  else {
    const last = all[all.length - 1];
    lede.textContent =
      `${st.count === 1 ? "Ein Gipfel" : `${fmtInt(st.count)} Gipfel`} seit ${monthYear(st.first!)}. ` +
      `Zuletzt: ${last.name}, ${fmtDateLong(last.date)}.`;
  }

  const list = visible();
  const s = bookStats(list);
  const figs = $("gb-figs");
  figs.hidden = !st.count;
  const scope = year == null ? "" : ` ${year}`;
  figs.innerHTML = st.count
    ? `<div class="gb-fig"><dt>Gipfel${scope}</dt><dd><span class="gb-num">${fmtInt(s.count)}</span>${
        s.distinct < s.count
          ? `<span class="gb-fig-sub">${fmtInt(s.distinct)} verschiedene</span>`
          : ""
      }</dd></div>
      <div class="gb-fig"><dt>Höchster Gipfel${scope}</dt><dd>${
        s.highest
          ? `<button type="button" class="gb-fig-link" data-id="${esc(s.highest.id)}">${esc(s.highest.name)}</button><span class="gb-num">${esc(fmtEle(s.highest.ele))}</span>`
          : `<span class="gb-fig-sub">keine geprüfte Höhe</span>`
      }</dd></div>
      <div class="gb-fig"><dt>Summe der Gipfelhöhen${scope}</dt><dd><span class="gb-num">${fmtInt(s.sumEle)} m</span>${
        s.unverified
          ? `<span class="gb-fig-sub">${s.unverified} ohne geprüfte Höhe nicht mitgezählt</span>`
          : `<span class="gb-fig-sub">Höhen über Meer, keine Aufstiegsmeter</span>`
      }</dd></div>`
    : "";

  const years = yearsOf(all).sort((a, b) => a - b);
  const yb = $("gb-years");
  yb.hidden = years.length < 2;
  yb.innerHTML = [null, ...years]
    .map(
      (y) =>
        `<button type="button" class="gb-year" data-year="${y ?? ""}" aria-pressed="${y === year}">${y ?? "Alle Jahre"}</button>`,
    )
    .join("");
}

/* ---------- chart ---------- */

function renderBerglinie(): void {
  const box = $("gb-chart");
  const list = visible();
  const cap = $("gb-cap");
  if (!getBook().length) {
    box.classList.remove("is-scroll");
    box.innerHTML = emptyHtml();
    cap.hidden = true;
    box
      .querySelector(".gb-empty-add")
      ?.addEventListener("click", (e) => addEntry(e.currentTarget as HTMLElement));
    return;
  }
  cap.hidden = false;
  renderChart(box, list, {
    range: year == null ? undefined : [`${year}-01-01`, `${year}-12-31`],
    selected,
    onSelect: select,
    animate: firstChart,
  });
  firstChart = false;
  const unv = list.filter((e) => e.ele == null).length;
  cap.textContent =
    "Jede Spitze ist ein bestiegener Gipfel: links früher, rechts später, Höhe massstäblich. " +
    "Täler und die Ketten dahinter sind gezeichnet, nicht gemessen." +
    (unv
      ? ` Ringe auf der Zeitachse: ${unv === 1 ? "ein Gipfel" : `${unv} Gipfel`} ohne geprüfte Höhe.`
      : "");
  const hint = document.createElement("span");
  hint.className = "gb-scrollhint";
  hint.textContent = " Seitlich wischen für die übrigen Gipfel.";
  cap.append(hint);
}

function emptyHtml(): string {
  return `<div class="gb-empty">
    <svg class="gb-empty-art" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 120 L0 96 L60 82 L110 90 L170 58 L215 74 L262 40 L300 62 L352 50 L400 78 L455 60 L520 86 L600 74 L600 120 Z" />
    </svg>
    <div class="gb-empty-text">
      <p class="gb-empty-h">Noch kein Gipfel eingetragen.</p>
      <p>Gipfel suchen und mit Datum eintragen – oder auf der Karte einen Gipfelnamen anklicken und
        „Im Gipfelbuch eintragen“ wählen. Daraus wächst hier die Berglinie.</p>
      <button type="button" class="btn btn-primary gb-empty-add">Ersten Gipfel eintragen</button>
    </div>
  </div>`;
}

/* ---------- list by year ---------- */

function renderList(): void {
  const groups = groupByYear(visible());
  const box = $("gb-years-list");
  if (!groups.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = groups
    .map(({ year: y, entries }) => {
      const st = bookStats(entries);
      const hi = st.highest ? `, höchster: ${esc(st.highest.name)}` : "";
      return `<section class="gb-year-sec" aria-labelledby="gb-y${y}">
        <h3 class="gb-year-h" id="gb-y${y}">${y} <span class="gb-year-n">${entries.length} ${entries.length === 1 ? "Gipfel" : "Gipfel"}${hi}</span></h3>
        <ol class="gb-entries" reversed>${entries
          .map(
            (
              e,
            ) => `<li><button type="button" class="gb-entry" data-id="${esc(e.id)}" aria-pressed="${e.id === selected}">
              <span class="gb-e-date">${esc(dayMonth(e.date))}</span>
              <span class="gb-e-name">${esc(e.name)}</span>
              <span class="gb-e-ele${e.ele == null ? " is-unv" : ""}">${esc(e.ele == null ? "ungeprüft" : fmtEle(e.ele))}</span>
              ${e.withWhom || e.note ? `<span class="gb-e-more">${esc([e.withWhom ? `mit ${e.withWhom}` : "", e.note ?? ""].filter(Boolean).join(" – "))}</span>` : ""}
            </button></li>`,
          )
          .join("")}</ol></section>`;
    })
    .join("");
}

/* ---------- detail ---------- */

function renderDetail(): void {
  const box = $("gb-detail");
  const e = getBook().find((x) => x.id === selected);
  if (!e) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  const pos =
    e.lon != null && e.lat != null
      ? `${e.lat.toFixed(5).replace(".", ",")}° N, ${e.lon.toFixed(5).replace(".", ",")}° O`
      : "";
  box.innerHTML = `<h2 class="gb-d-name">${esc(e.name)}</h2>
    <p class="gb-d-ele${e.ele == null ? " is-unv" : ""}">${e.ele == null ? "Höhe ungeprüft" : `${esc(fmtEle(e.ele))} ü. M.`}</p>
    <dl class="gb-d-list">
      <div><dt>Bestiegen</dt><dd>${esc(fmtDateLong(e.date))}</dd></div>
      ${e.withWhom ? `<div><dt>Begleitung</dt><dd>${esc(e.withWhom)}</dd></div>` : ""}
      ${e.note ? `<div><dt>Notiz</dt><dd class="gb-d-note">${esc(e.note)}</dd></div>` : ""}
      ${pos ? `<div><dt>Lage</dt><dd>${pos}</dd></div>` : ""}
      <div><dt>Name und Höhe</dt><dd>${esc(SOURCE_LABEL[e.src])}</dd></div>
    </dl>
    <div class="gb-d-actions">
      ${pos ? '<button type="button" class="btn gb-d-map">Auf Karte zeigen</button>' : ""}
      <button type="button" class="btn gb-d-edit">Bearbeiten</button>
      <button type="button" class="btn gb-d-del">Löschen</button>
    </div>`;
  box.querySelector(".gb-d-map")?.addEventListener("click", () => {
    mini?.focus(e);
    $("gb-map").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  box
    .querySelector(".gb-d-edit")!
    .addEventListener("click", (ev) => editEntry(e, ev.currentTarget as HTMLElement));
  box.querySelector(".gb-d-del")!.addEventListener("click", () => removeEntry(e));
}

/* ---------- actions ---------- */

function renderAll(): void {
  renderHead();
  renderBerglinie();
  renderList();
  renderDetail();
  mini?.show(visible(), selected);
}

function select(id: string): void {
  selected = selected === id ? null : id;
  const e = getBook().find((x) => x.id === id);
  history.replaceState(
    null,
    "",
    selected ? `#e=${encodeURIComponent(selected)}` : location.pathname + location.search,
  );
  renderBerglinie();
  renderList();
  renderDetail();
  mini?.show(visible(), selected);
  if (selected && e) mini?.focus(e);
  // keep the keyboard where it was
  const again = document.querySelector<HTMLElement>(`#gb-chart [data-id="${CSS.escape(id)}"]`);
  if (document.activeElement === document.body && again) again.focus();
}

function saved(ok: boolean, msg: string): void {
  showToast(
    ok ? msg : "Gipfelbuch konnte auf diesem Gerät nicht gespeichert werden.",
    ok ? 3500 : 6000,
  );
}

function addEntry(opener: HTMLElement | null): void {
  openEntryDialog({
    existing: getBook(),
    opener,
    onSave: (e) => {
      selected = e.id;
      if (year != null && yearOf(e) !== year) year = null;
      saved(upsertEntry(e), `${e.name} eingetragen.`);
    },
  });
}

function editEntry(e: SummitEntry, opener: HTMLElement | null): void {
  openEntryDialog({
    entry: e,
    existing: getBook(),
    opener,
    onSave: (x) => saved(upsertEntry(x), "Eintrag gespeichert."),
    onDelete: (id) => {
      selected = null;
      saved(deleteEntry(id), `${e.name} gelöscht.`);
    },
  });
}

function removeEntry(e: SummitEntry): void {
  if (!confirm(`«${e.name}» vom ${fmtDateLong(e.date)} aus dem Gipfelbuch löschen?`)) return;
  selected = null;
  saved(deleteEntry(e.id), `${e.name} gelöscht.`);
}

async function exportFile(): Promise<void> {
  const list = getBook();
  try {
    const res = await saveTextFile(
      `gipfelbuch-${today()}.json`,
      exportBook(list),
      "application/json",
    );
    if (res === "cancelled") return;
    showToast(
      `${list.length} ${list.length === 1 ? "Gipfel" : "Gipfel"} ${res === "saved" ? "gespeichert" : "exportiert"}.`,
    );
  } catch (err) {
    showToast(`Export fehlgeschlagen${typeof err === "string" ? `: ${err}` : "."}`, 6000);
  }
}

async function importFile(f: File): Promise<void> {
  let text: string;
  try {
    text = await f.text();
  } catch {
    showToast("Datei konnte nicht gelesen werden.");
    return;
  }
  const res = parseBookImport(text);
  if (!res.ok) {
    showToast(`Import fehlgeschlagen: ${res.error}`, 6000);
    return;
  }
  const m = mergeBook(getBook(), res.entries);
  year = null;
  const ok = setBook(m.entries);
  saved(
    ok,
    m.added || m.updated
      ? `${m.added} neu${m.updated ? `, ${m.updated} aktualisiert` : ""} importiert.`
      : "Nichts Neues – alle Gipfel der Datei sind schon eingetragen.",
  );
}

/* ---------- start ---------- */

export function mountGipfelbuch(): void {
  const book = getBook();
  const h = /e=([a-z0-9-]+)/.exec(location.hash);
  if (h && book.some((e) => e.id === h[1])) selected = h[1];

  wireChart($("gb-chart"), select);
  $("gb-add").addEventListener("click", (e) => addEntry(e.currentTarget as HTMLElement));
  $("gb-export").addEventListener("click", () => void exportFile());
  const file = $<HTMLInputElement>("gb-file");
  $("gb-import").addEventListener("click", () => {
    file.value = "";
    file.click();
  });
  file.addEventListener("change", () => {
    const f = file.files?.[0];
    if (f) void importFile(f);
  });
  $("gb-about").addEventListener("click", (e) => openAbout(e.currentTarget as HTMLElement));
  $("gb-years").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-year]");
    if (!b) return;
    year = b.dataset.year ? Number(b.dataset.year) : null;
    if (selected && !visible().some((x) => x.id === selected)) selected = null;
    renderAll();
    $("gb-years")
      .querySelector<HTMLElement>(`[data-year="${year ?? ""}"]`)
      ?.focus();
  });
  $("gb-figs").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-id]");
    if (b?.dataset.id) select(b.dataset.id);
  });
  $("gb-years-list").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".gb-entry");
    if (b?.dataset.id) {
      select(b.dataset.id);
      // one column: the details stand above the list
      if (selected && matchMedia("(max-width: 960px)").matches)
        $("gb-detail").scrollIntoView({ block: "start", behavior: "smooth" });
      document
        .querySelector<HTMLElement>(`.gb-entry[data-id="${CSS.escape(b.dataset.id)}"]`)
        ?.focus({ preventScroll: true });
    }
  });

  onBook(() => renderAll());
  // the book changed in another tab (or the map page): show it
  window.addEventListener("storage", (e) => {
    if (e.key === BOOK_KEY) reloadBook();
  });

  renderAll();
  try {
    mini = createMiniMap($("gb-map"), select);
    mini.show(visible(), selected);
  } catch (err) {
    console.warn("Karte nicht verfügbar", err);
    $("gb-map").innerHTML = '<p class="gb-map-off">Karte nicht verfügbar (WebGL fehlt).</p>';
  }

  // the chart follows the width of the page
  let lastW = $("gb-chart").clientWidth;
  let raf = 0;
  new ResizeObserver(() => {
    const w = $("gb-chart").clientWidth;
    if (Math.abs(w - lastW) < 2 || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      lastW = $("gb-chart").clientWidth;
      if (getBook().length) renderBerglinie();
    });
  }).observe($("gb-chart"));

  if (location.hash === "#neu") addEntry($("gb-add"));
}
