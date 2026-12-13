/**
 * Einstellungen: „Offline-Karte Schweiz“ (desktop app: Rust loader with estimate first, progress,
 * cancel, continue), „Kachel-Obergrenze“ and „Datenstand“ (every local source with its date;
 * outdated sources are marked instead of shown silently).
 */
import { fmtBytes, fmtCount } from "../logic/settings";
import {
  answersRow,
  datedRow,
  fmtDuration,
  linesOf,
  NETWORK_OUTDATED_DAYS,
  OSM_OUTDATED_DAYS,
  packPercent,
  PHASE_LABEL,
  ROUTE_CELL_Z,
  routeCells,
  timetableRow,
  tilesRow,
  type StandRow,
} from "../logic/offline";
import { loadLifts, loadStops } from "../data/load";
import {
  dataStatus,
  isTauri,
  packCancel,
  packEstimate,
  packStart,
  packStatus,
  setTileCap,
  vegCancel,
  vegDownload,
  vegImport,
  vegStatus,
  type PackEstimate,
  type VegStatus,
  type PackOptions,
  type PackStatus,
} from "../platform";
import { escapeHtml } from "./format";
import { showToast } from "./toast";

const GB = 1024 ** 3;
export const CAP_CHOICES_GB = [1, 2, 4, 8, 16, 32];

const choice = { zAll: 12, zRoutes: 14 };
let estimate: PackEstimate | null = null;
let estimateKey = "";
let cells: [number, number][] | null = null;
let poll = 0;

const err = (e: unknown): string =>
  typeof e === "string" ? e : e instanceof Error ? e.message : "";

/** route cells of all catalogue routes (local file, loaded once) */
async function routeCellsOnce(): Promise<[number, number][]> {
  if (cells) return cells;
  try {
    const res = await fetch("./data/tracks-overview.geojson");
    cells = res.ok ? routeCells(linesOf(await res.json())) : [];
  } catch {
    cells = [];
  }
  return cells;
}

async function options(): Promise<PackOptions> {
  return {
    zAll: choice.zAll,
    zRoutes: Math.max(choice.zAll, choice.zRoutes),
    routeCells: choice.zRoutes > choice.zAll ? await routeCellsOnce() : [],
    routeCellZ: ROUTE_CELL_Z,
  };
}

const zSelect = (id: string, from: number, value: number, label: string): string =>
  `<label class="st-field"><span>${label}</span><select id="${id}">${[10, 11, 12, 13, 14]
    .filter((z) => z >= from)
    .map((z) => `<option value="${z}"${z === value ? " selected" : ""}>Zoom ${z}</option>`)
    .join("")}</select></label>`;

/** per layer: sums over the zoom levels */
function estimateTable(e: PackEstimate): string {
  const by = new Map<
    string,
    { label: string; tiles: number; local: number; bytes: number; from: Set<string> }
  >();
  for (const r of e.rows) {
    const g = by.get(r.layer) ?? { label: r.label, tiles: 0, local: 0, bytes: 0, from: new Set() };
    g.tiles += r.tiles;
    g.local += r.local;
    g.bytes += r.missingBytes;
    if (r.tiles > r.local)
      g.from.add(
        r.avgFrom === "gemessen"
          ? "gemessen"
          : r.avgFrom.startsWith("Zoom")
            ? "gemessen (Nachbarstufe)"
            : r.avgFrom,
      );
    by.set(r.layer, g);
  }
  const rows = [...by.values()]
    .map(
      (
        g,
      ) => `<tr><td>${escapeHtml(g.label)}${g.from.size ? `<span class="st-hint">Grösse: ${[...g.from].join(", ")}</span>` : ""}</td>
      <td class="num">${fmtCount(g.tiles)}</td><td class="num">${fmtCount(g.local)}</td><td class="num">≈ ${fmtBytes(g.bytes)}</td></tr>`,
    )
    .join("");
  return `<table class="st-table st-est"><caption class="visually-hidden">Schätzung des Offline-Pakets</caption>
    <thead><tr><th scope="col">Ebene</th><th scope="col" class="num">Kacheln</th><th scope="col" class="num">schon da</th><th scope="col" class="num">noch zu laden</th></tr></thead>
    <tbody>${rows}<tr class="st-first"><td><strong>Zusammen</strong></td><td class="num">${fmtCount(e.tiles)}</td><td class="num">${fmtCount(e.local)}</td><td class="num"><strong>≈ ${fmtBytes(e.missingBytes)}</strong></td></tr></tbody></table>
    <p class="st-note">Schätzung: Kacheln je Zoomstufe × mittlere Grösse (gemessen in deinem Speicher; wo zu wenige Kacheln da sind, Referenzmessung vom 12.12.2026). Ganzes Paket ≈ ${fmtBytes(e.totalBytes)}. Dauer ${fmtDuration(e.etaS)} bei ${String(e.ratePerS).replace(".", ",")} Kacheln/s.</p>`;
}

function statusHtml(s: PackStatus): string {
  const pct = packPercent(s);
  const active = s.phase === "running" || s.phase === "planning" || s.phase === "paused";
  const what =
    s.kind === "base"
      ? "Übersicht (automatisch, Karte bis Zoom 12, Höhen bis 13)"
      : "Gewähltes Paket";
  const numbers =
    s.total > 0
      ? `${fmtCount(s.local + s.downloaded + s.failed)} von ${fmtCount(s.total)} Kacheln (${fmtCount(s.downloaded)} geladen, ${fmtBytes(s.bytes)}${s.failed ? `, ${fmtCount(s.failed)} fehlgeschlagen` : ""})`
      : "";
  return `<div class="st-pack-status" data-phase="${s.phase}">
    <p class="st-pack-line"><strong>${what}:</strong> ${PHASE_LABEL[s.phase] ?? s.phase}${active && s.zoom ? `, Zoom ${s.zoom}` : ""}</p>
    ${s.phase === "idle" ? "" : `<div class="st-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Fortschritt ${pct} %"><span style="width:${pct}%"></span></div>`}
    ${numbers ? `<p class="st-note">${numbers}</p>` : ""}
    ${s.message ? `<p class="st-note st-warn">${escapeHtml(s.message)}</p>` : ""}
  </div>`;
}

function actionsHtml(s: PackStatus, e: PackEstimate | null): string {
  const active = s.phase === "running" || s.phase === "planning" || s.phase === "paused";
  if (active) return `<button type="button" class="btn" data-pack="cancel">Abbrechen</button>`;
  const resume = s.kind === "user" && (s.phase === "stopped" || s.phase === "cancelled");
  const btns: string[] = [];
  if (resume && s.options)
    btns.push(
      `<button type="button" class="btn btn-primary" data-pack="resume">Fortsetzen</button>`,
    );
  if (e && !e.fits)
    btns.push(
      `<button type="button" class="btn" data-pack="cap" data-bytes="${e.neededCapBytes}">Obergrenze auf ${fmtBytes(e.neededCapBytes)} erhöhen</button>`,
    );
  btns.push(
    `<button type="button" class="btn${resume ? "" : " btn-primary"}" data-pack="start"${e && (!e.fits || e.missing === 0) ? " disabled" : ""}>Karte offline speichern</button>`,
  );
  return btns.join("");
}

const VEG_PHASE: Record<VegStatus["phase"], string> = {
  missing: "nicht geladen",
  loading: "wird geladen",
  ready: "bereit",
  failed: "nicht geladen",
  cancelled: "abgebrochen",
};

/** „Bäume (Vegetationsdaten)“: the pack of the 3D trees (DECISIONS Nr. 94) */
export function vegHtml(v: VegStatus | null): string {
  if (!v) return "";
  const pct =
    v.bytesTotal && v.bytesTotal > 0
      ? Math.min(100, Math.round((100 * v.bytesDone) / v.bytesTotal))
      : 0;
  const line =
    v.phase === "ready"
      ? `${fmtCount(v.blocks)} Blöcke entlang aller Routen, ${fmtBytes(v.fileBytes)}`
      : v.phase === "loading"
        ? `${fmtBytes(v.bytesDone)}${v.bytesTotal ? ` von ${fmtBytes(v.bytesTotal)}` : ""}`
        : "Ohne Paket nutzen die Bäume das Beispielgebiet Grindelwald und sonst die Höhenstufen.";
  const btns =
    v.phase === "loading"
      ? `<button type="button" class="btn" data-veg="cancel">Abbrechen</button>`
      : v.phase === "ready"
        ? ""
        : `<button type="button" class="btn" data-veg="download">Laden</button><button type="button" class="btn" data-veg="import">Datei wählen …</button>`;
  return `<div class="st-veg" data-phase="${v.phase}">
    <p class="st-pack-line"><strong>Bäume (Vegetationsdaten):</strong> ${VEG_PHASE[v.phase]}</p>
    ${v.phase === "loading" ? `<div class="st-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Fortschritt ${pct} %"><span style="width:${pct}%"></span></div>` : ""}
    <p class="st-note">${line}. Eine Datei (LFI © BAFU/WSL, SWISSIMAGE © swisstopo), einmal geladen; wird auch beim ersten Einschalten der Bäume geladen.</p>
    ${v.message ? `<p class="st-note st-warn">${escapeHtml(v.message)}</p>` : ""}
    ${btns ? `<div class="st-actions">${btns}</div>` : ""}
  </div>`;
}

/** Section „Offline-Karte Schweiz“ (desktop app). */
export async function packSectionHtml(): Promise<string> {
  const s = await packStatus();
  const v = await vegStatus().catch(() => null);
  return `<section class="st-sec st-pack" aria-labelledby="st-h-pack">
    <h3 id="st-h-pack">Offline-Karte Schweiz</h3>
    <p class="st-note">Karte, Relief und Höhen für die ganze Schweiz auf diesem Computer speichern, damit sie ohne Netz da sind. Feinere Stufen nur entlang der Routen (≈ 0,5 km beidseits). Geladen wird langsam im Hintergrund (Rücksicht auf die Server), pausiert, solange du die Karte bewegst; Abbrechen und später Fortsetzen lädt nur, was fehlt.</p>
    <div class="st-pack-form">
      ${zSelect("st-zall", 10, choice.zAll, "Ganze Schweiz bis")}
      ${zSelect("st-zroutes", choice.zAll, Math.max(choice.zAll, choice.zRoutes), "Entlang der Routen bis")}
    </div>
    <p class="st-note">Zoom 12 ≈ Talschaften, Zoom 14 ≈ einzelne Wege (die Server haben höchstens Zoom 14, feiner zeichnet die Karte daraus).</p>
    ${choice.zAll >= 13 ? `<p class="st-note st-warn">Ganze Schweiz ab Zoom 13 sind zehntausende Kacheln. swisstopo verlangt für Offline-Nutzung den Downloadservice, für die Vektorkarte gibt es keinen. Grosse Mengen deshalb nur nach Rücksprache (info@geo.admin.ch).</p>` : ""}
    <div class="st-pack-est" aria-live="polite">${estimate && estimateKey === JSON.stringify(choice) ? estimateTable(estimate) + capNote(estimate) : `<p class="st-note">Grösse wird geschätzt …</p>`}</div>
    <div class="st-pack-live" aria-live="polite">${statusHtml(s)}</div>
    <div class="st-actions st-pack-actions">${actionsHtml(s, estimate)}</div>
    <div class="st-veg-live" aria-live="polite">${vegHtml(v)}</div>
  </section>`;
}

function capNote(e: PackEstimate): string {
  if (e.fits) return "";
  return `<p class="st-note st-warn">Die Kachel-Obergrenze (${fmtBytes(e.capBytes)}) reicht dafür nicht: belegt ${fmtBytes(e.usedBytes)}, dazu ≈ ${fmtBytes(e.missingBytes)}.</p>`;
}

/** Section „Kachel-Obergrenze“ (desktop app). */
export function capSectionHtml(capBytes: number): string {
  const gb = Math.round(capBytes / GB);
  const list = CAP_CHOICES_GB.includes(gb)
    ? CAP_CHOICES_GB
    : [...CAP_CHOICES_GB, gb].sort((a, b) => a - b);
  return `<label class="st-field st-cap"><span>Kachel-Obergrenze</span><select id="st-cap">${list
    .map((g) => `<option value="${g}"${g === gb ? " selected" : ""}>${g} GB</option>`)
    .join("")}</select></label>
    <p class="st-note">Darüber werden die ältesten Kacheln entfernt, zuerst die ausserhalb der Schweiz.</p>`;
}

const STATE_CLASS: Record<string, string> = {
  aktuell: "ok",
  veraltet: "old",
  abgelaufen: "bad",
  "noch nicht gültig": "old",
  ungeprüft: "unk",
};

function standTable(rows: StandRow[]): string {
  return `<table class="st-table st-stand"><caption class="visually-hidden">Datenstand der lokalen Quellen</caption>
    <thead><tr><th scope="col">Quelle</th><th scope="col">Stand</th><th scope="col">Zustand</th></tr></thead>
    <tbody>${rows
      .map(
        (
          r,
        ) => `<tr><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.stand)}${r.hint ? `<span class="st-hint">${escapeHtml(r.hint)}</span>` : ""}</td>
      <td><span class="st-state st-state-${STATE_CLASS[r.state] ?? "unk"}">${r.state}</span></td></tr>`,
      )
      .join("")}</tbody></table>`;
}

/** rows of the data files shipped with the app (both platforms) */
async function fileRows(now: number): Promise<StandRow[]> {
  const [lifts, stops, graph] = await Promise.all([
    loadLifts(),
    loadStops(),
    fetch("./data/trailgraph/index.json")
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{ built?: string; source?: { item_datetime?: string } }>)
          : null,
      )
      .catch(() => null),
  ]);
  return [
    datedRow(
      "Routen, Bergbahnen, Öffnungszeiten (OSM-Auszug Schweiz)",
      lifts?.source.osm_date,
      OSM_OUTDATED_DAYS,
      now,
      "Geofabrik-Auszug, © OpenStreetMap-Mitwirkende.",
    ),
    datedRow(
      "Wanderwegnetz (swissTLM3D Wanderwege)",
      graph?.source?.item_datetime,
      NETWORK_OUTDATED_DAYS,
      now,
      graph?.built
        ? `Graph gebaut ${graph.built.split("-").reverse().join(".")}, © swisstopo.`
        : "© swisstopo.",
    ),
    timetableRow(stops?.source ?? null, now),
  ];
}

/** Section „Datenstand“: desktop with tiles and stored answers, browser only the data files. */
export async function standSectionHtml(): Promise<string> {
  const now = Date.now();
  const rows = await fileRows(now);
  let extra = "";
  if (isTauri()) {
    try {
      const d = await dataStatus();
      for (const t of d.tiles)
        rows.push(
          tilesRow(t, t.source === "resources" ? d.resourceValidDays : d.tileValidDays, d.now),
        );
      for (const a of d.api) rows.push(answersRow(a, d.now));
      if (d.pack.doneAt)
        extra = `<p class="st-note">Offline-Paket vollständig seit ${new Date(d.pack.doneAt).toLocaleDateString("de-CH")}.</p>`;
    } catch (e) {
      extra = `<p class="hd-error">Kachel-Stand nicht lesbar${err(e) ? `: ${escapeHtml(err(e))}` : ""}</p>`;
    }
  }
  return `<section class="st-sec" aria-labelledby="st-h-stand">
    <h3 id="st-h-stand">Datenstand</h3>
    ${standTable(rows)}${extra}
    <p class="st-note">Routen, Wegnetz, Haltestellen und Bergbahnen liegen in der App und brauchen kein Netz. Aus dem Netz kommen nur fehlende Kartenkacheln, Wetter, Abfahrten und Fahrzeiten.</p>
  </section>`;
}

/* ---------- behaviour ---------- */

let rootRef: HTMLElement | null = null;

async function refreshEstimate(): Promise<void> {
  const key = JSON.stringify(choice);
  try {
    const e = await packEstimate(await options());
    if (key !== JSON.stringify(choice)) return; // changed meanwhile
    estimate = e;
    estimateKey = key;
  } catch (x) {
    estimate = null;
    const el = rootRef?.querySelector(".st-pack-est");
    if (el)
      el.innerHTML = `<p class="hd-error">Schätzung fehlgeschlagen${err(x) ? `: ${escapeHtml(err(x))}` : ""}</p>`;
    return;
  }
  await refreshPack();
}

/** re-render only the pack section (keeps focus elsewhere in the dialog) */
async function refreshPack(): Promise<void> {
  const sec = rootRef?.querySelector(".st-pack");
  if (!sec) return;
  const focusId = (document.activeElement as HTMLElement | null)?.id;
  sec.outerHTML = await packSectionHtml();
  if (focusId) rootRef?.querySelector<HTMLElement>(`#${focusId}`)?.focus();
  schedulePoll();
}

function schedulePoll(): void {
  window.clearTimeout(poll);
  if (!rootRef?.isConnected || !rootRef.closest("dialog")?.open) return;
  poll = window.setTimeout(() => {
    void (async () => {
      const s = await packStatus().catch(() => null);
      const vl = rootRef?.querySelector(".st-veg-live");
      const v = await vegStatus().catch(() => null);
      if (
        vl &&
        v &&
        (v.phase === "loading" || vl.firstElementChild?.getAttribute("data-phase") !== v.phase)
      )
        vl.innerHTML = vegHtml(v);
      const live = rootRef?.querySelector(".st-pack-live");
      const acts = rootRef?.querySelector(".st-pack-actions");
      if (!s || !live || !acts) return;
      const was = live.firstElementChild?.getAttribute("data-phase");
      live.innerHTML = statusHtml(s);
      if (was !== s.phase) {
        acts.innerHTML = actionsHtml(s, estimate);
        if (s.phase === "done" || s.phase === "cancelled" || s.phase === "stopped") {
          estimateKey = "";
          void refreshEstimate();
          return;
        }
      }
      schedulePoll();
    })();
  }, 1000);
}

/** Wire the sections inside `root` (the settings body). Call after rendering. */
export function wireOffline(root: HTMLElement): void {
  rootRef = root;
  if (!isTauri()) return;
  if (estimateKey !== JSON.stringify(choice)) void refreshEstimate();
  schedulePoll();
}

export function stopOffline(): void {
  window.clearTimeout(poll);
}

/** change events of the settings dialog; true if handled */
export async function onOfflineChange(t: HTMLInputElement | HTMLSelectElement): Promise<boolean> {
  if (t.id === "st-zall" || t.id === "st-zroutes") {
    const v = Number(t.value);
    if (t.id === "st-zall") {
      choice.zAll = v;
      choice.zRoutes = Math.max(v, choice.zRoutes);
    } else choice.zRoutes = v;
    estimate = null;
    await refreshPack();
    await refreshEstimate();
    return true;
  }
  if (t.id === "st-cap") {
    try {
      const cap = await setTileCap(Number(t.value) * GB);
      showToast(`Kachel-Obergrenze ${fmtBytes(cap)}.`);
      estimateKey = "";
      await refreshEstimate();
    } catch (x) {
      showToast(`Obergrenze nicht geändert${err(x) ? `: ${err(x)}` : "."}`, 6000);
    }
    return true;
  }
  return false;
}

/** click events; true if handled (the caller re-renders the storage numbers when `true`) */
export async function onOfflineClick(t: HTMLElement): Promise<boolean> {
  const veg = t.dataset.veg;
  if (veg) {
    try {
      if (veg === "cancel") await vegCancel();
      else if (veg === "import") {
        const v = await vegImport();
        if (v.phase === "ready")
          showToast(`Vegetationsdaten bereit (${fmtCount(v.blocks)} Blöcke).`);
      } else {
        await vegDownload();
        showToast("Vegetationsdaten werden im Hintergrund geladen.");
      }
    } catch (x) {
      showToast(err(x) || "Fehlgeschlagen.", 8000);
    }
    await refreshPack();
    return true;
  }
  const what = t.dataset.pack;
  if (!what) return false;
  try {
    if (what === "cancel") {
      await packCancel();
      showToast("Wird abgebrochen …");
    } else if (what === "cap") {
      const cap = await setTileCap(Number(t.dataset.bytes));
      showToast(`Kachel-Obergrenze ${fmtBytes(cap)}.`);
      estimateKey = "";
      const sel = rootRef?.querySelector<HTMLSelectElement>("#st-cap");
      if (sel) sel.outerHTML = capSectionHtml(cap).match(/<select[\s\S]*?<\/select>/)?.[0] ?? "";
      await refreshEstimate();
      return true;
    } else {
      const opts = what === "resume" ? (await packStatus()).options : await options();
      if (!opts) return true;
      await packStart(opts);
      showToast("Karte wird im Hintergrund gespeichert.");
    }
  } catch (x) {
    showToast(err(x) || "Fehlgeschlagen.", 8000);
  }
  await refreshPack();
  return true;
}
