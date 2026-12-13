import { fmtBytes, fmtCount, fmtDay, groupNetLog, percentOf, type NetDay } from "../logic/settings";
import {
  browserInfo,
  clearApiCache,
  clearTiles,
  isTauri,
  netStatus,
  setOffline,
  storageInfo,
  type StorageInfo,
} from "../platform";
import { escapeHtml } from "./format";
import {
  capSectionHtml,
  onOfflineChange,
  onOfflineClick,
  packSectionHtml,
  standSectionHtml,
  stopOffline,
  wireOffline,
} from "./offline";
import { ICON } from "./icons";
import { showToast } from "./toast";
import "../styles/settings.css";

/** "Einstellungen": storage, clearing caches, offline switch, requests to the outside. */

const NET_DAYS = 7;
let dialog: HTMLDialogElement | null = null;
let opener: HTMLElement | null = null;
let pending: "tiles" | "cache" | null = null;

const err = (e: unknown): string =>
  typeof e === "string" ? e : e instanceof Error ? e.message : "";

function build(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.id = "settings-dialog";
  d.className = "hike-dialog settings-dialog";
  d.setAttribute("aria-labelledby", "st-title");
  d.innerHTML = `<div class="hd-form">
    <div class="hd-head">
      <h2 id="st-title" class="hd-title">Einstellungen</h2>
      <button type="button" class="btn btn-icon hd-x" aria-label="Schliessen" title="Schliessen">${ICON.close}</button>
    </div>
    <div class="hd-body st-body" aria-live="polite"></div>
    <div class="hd-foot"><span class="hd-spacer"></span><button type="button" class="btn st-close">Schliessen</button></div>
  </div>`;
  document.body.append(d);
  d.querySelector(".hd-x")!.addEventListener("click", () => d.close());
  d.querySelector(".st-close")!.addEventListener("click", () => d.close());
  d.addEventListener("mousedown", (e) => {
    if (e.target === d) d.close();
  });
  d.addEventListener("close", () => {
    pending = null;
    stopOffline();
    opener?.focus();
  });
  d.addEventListener("click", (e) => void onClick(e));
  d.addEventListener("change", (e) => void onChange(e));
  return d;
}

export function openSettings(from?: HTMLElement | null): void {
  dialog ??= build();
  opener = from ?? null;
  pending = null;
  if (!dialog.open) dialog.showModal();
  void render();
}

const body = (): HTMLElement => dialog!.querySelector<HTMLElement>(".st-body")!;

const row = (label: string, value: string, hint = ""): string =>
  `<div class="st-row"><dt>${label}</dt><dd>${value}${hint ? `<span class="st-hint">${hint}</span>` : ""}</dd></div>`;

function storageHtml(s: StorageInfo): string {
  const pct = percentOf(s.tiles.bytes, s.tiles.capBytes);
  return `<section class="st-sec" aria-labelledby="st-h-mem">
    <h3 id="st-h-mem">Speicher</h3>
    <dl class="st-list">
      ${row("Kartenkacheln", `${fmtCount(s.tiles.tiles)} Kacheln, ${fmtBytes(s.tiles.bytes)}`, `Obergrenze ${fmtBytes(s.tiles.capBytes)}${pct === null ? "" : `, ${pct} % belegt`}`)}
      ${pct === null ? "" : `<div class="st-bar" role="img" aria-label="Kachel-Speicher zu ${pct} % belegt"><span style="width:${pct}%"></span></div>`}
      ${row("Zwischenspeicher (Wetter, ÖV, Fahrzeit)", `${fmtCount(s.apiEntries)} Antworten, ${fmtBytes(s.apiBytes)}`)}
      ${row("Persönliche Daten", fmtBytes(s.userFileBytes), "Bewertungen, Listen, Wanderjahr, eigene Routen")}
      ${row("Sicherungen", s.backups ? `${fmtCount(s.backups)} Dateien, ${fmtBytes(s.backupsBytes)}` : "keine")}
      ${row("Datenordner", `<code class="st-path">${escapeHtml(s.dataDir || "unbekannt")}</code>`)}
    </dl>
    ${capSectionHtml(s.tiles.capBytes)}
  </section>
  <section class="st-sec" aria-labelledby="st-h-clear">
    <h3 id="st-h-clear">Aufräumen</h3>
    <p class="st-note">Gelöschtes wird bei Bedarf wieder aus dem Netz geladen. Persönliche Daten und Sicherungen werden nie gelöscht.</p>
    ${clearRow("tiles", "Kacheln löschen", "Alle gespeicherten Kartenkacheln entfernen.", "Alle Kacheln löschen? Die Karte lädt sie danach neu (nur online).")}
    ${clearRow("cache", "Zwischenspeicher leeren", "Gespeicherte Antworten von Wetter, ÖV und Fahrzeit entfernen.", "Zwischenspeicher leeren? Offline sind Wetter und Fahrzeiten danach nicht mehr da.")}
  </section>`;
}

function clearRow(key: "tiles" | "cache", label: string, text: string, ask: string): string {
  if (pending === key)
    return `<div class="st-clear st-confirm" role="alertdialog" aria-label="${label}">
      <p>${ask}</p>
      <div class="st-actions"><button type="button" class="btn st-danger" data-do="${key}">${label.replace(/ löschen| leeren/, "")} entfernen</button>
      <button type="button" class="btn" data-cancel>Abbrechen</button></div></div>`;
  return `<div class="st-clear"><p>${text}</p><button type="button" class="btn" data-ask="${key}">${label} …</button></div>`;
}

function netHtml(days: NetDay[], offline: boolean): string {
  const table = days.length
    ? `<table class="st-table"><caption class="visually-hidden">Anfragen nach aussen der letzten ${NET_DAYS} Tage</caption>
      <thead><tr><th scope="col">Tag</th><th scope="col">Dienst</th><th scope="col" class="num">Anfragen</th><th scope="col" class="num">Daten</th></tr></thead>
      <tbody>${days
        .map((d) =>
          d.hosts
            .map(
              (h, i) => `<tr${i === 0 ? ' class="st-first"' : ""}>
        <td>${i === 0 ? fmtDay(d.day) : ""}</td>
        <td>${escapeHtml(h.host)}${h.errors ? `<span class="st-hint">${fmtCount(h.errors)} Fehler</span>` : ""}</td>
        <td class="num">${fmtCount(h.requests)}</td><td class="num">${fmtBytes(h.bytes)}</td></tr>`,
            )
            .join(""),
        )
        .join("")}</tbody></table>`
    : `<p class="st-note">In den letzten ${NET_DAYS} Tagen gab es keine Anfragen nach aussen.</p>`;
  return `<section class="st-sec" aria-labelledby="st-h-off">
    <h3 id="st-h-off">Offline</h3>
    <label class="st-switch"><input type="checkbox" id="st-offline"${offline ? " checked" : ""}>
      <span>Offline-Modus: keine Anfragen nach aussen</span></label>
    <p class="st-note">Es werden nur gespeicherte Kacheln und Antworten verwendet. Die Einstellung bleibt beim nächsten Start erhalten.</p>
  </section>
  <section class="st-sec" aria-labelledby="st-h-net">
    <h3 id="st-h-net">Anfragen nach aussen (${NET_DAYS} Tage)</h3>
    ${table}
    <p class="st-note">Die App fragt nur Kartenserver von swisstopo, die Höhenkacheln von AWS (Terrarium) sowie Open-Meteo (Wetter), transport.opendata.ch (ÖV) und routing.openstreetmap.de (Fahrzeit) an. Dabei gehen Kartenausschnitte und Koordinaten der Orte hinaus. Bewertungen, Notizen, Listen und das Zuhause verlassen den Computer nicht.</p>
  </section>`;
}

async function render(): Promise<void> {
  const el = body();
  if (!isTauri()) {
    const b = await browserInfo();
    el.innerHTML = `<section class="st-sec"><h3>Browser</h3>
      <dl class="st-list">
        ${row("Verbindung", b.online ? "online" : "offline", b.online ? "" : "Gespeicherte Karten und Antworten werden weiter genutzt.")}
        ${row("Browser-Speicher", b.usage === null ? "ungeprüft" : fmtBytes(b.usage), b.quota === null ? "" : `von ${fmtBytes(b.quota)} verfügbar`)}
      </dl>
      <p class="st-note">Bewertungen, Listen und Notizen liegen nur in diesem Browser. Sichern kannst du sie über «Exportieren (JSON)».</p>
      <p class="st-note">Die App-Dateien und Routendaten bleiben nach dem ersten Besuch auch ohne Netz verfügbar (Service-Worker, nur in der veröffentlichten Version).</p>
      <p class="st-note">Kacheln löschen, Offline-Karte Schweiz, Offline-Schalter, Datenordner und die Liste der Anfragen nach aussen gibt es nur in der Desktop-App.</p></section>
      ${await standSectionHtml()}`;
    return;
  }
  el.innerHTML = `<p class="st-note">Wird geladen …</p>`;
  try {
    const [s, n, pack, stand] = await Promise.all([
      storageInfo(),
      netStatus(),
      packSectionHtml(),
      standSectionHtml(),
    ]);
    if (!dialog?.open) return;
    el.innerHTML =
      storageHtml(s) + pack + stand + netHtml(groupNetLog(n.log, Date.now(), NET_DAYS), n.offline);
    wireOffline(el);
  } catch (e) {
    el.innerHTML = `<p class="hd-error" role="alert">Einstellungen konnten nicht gelesen werden${err(e) ? `: ${escapeHtml(err(e))}` : "."}</p>`;
  }
}

async function onClick(e: Event): Promise<void> {
  const p = (e.target as HTMLElement).closest<HTMLElement>("[data-pack], [data-veg]");
  if (p && !p.hasAttribute("disabled")) {
    await onOfflineClick(p);
    return;
  }
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-ask],[data-do],[data-cancel]");
  if (!t) return;
  if (t.dataset.ask) {
    pending = t.dataset.ask as "tiles" | "cache";
    await render();
    dialog?.querySelector<HTMLElement>(".st-confirm .st-danger")?.focus();
  } else if (t.dataset.cancel !== undefined) {
    pending = null;
    await render();
  } else if (t.dataset.do) {
    const what = t.dataset.do;
    pending = null;
    try {
      if (what === "tiles") {
        await clearTiles();
        showToast("Kartenkacheln gelöscht.");
      } else {
        const n = await clearApiCache();
        showToast(`Zwischenspeicher geleert (${fmtCount(n)} Antworten).`);
      }
    } catch (x) {
      showToast(`Löschen fehlgeschlagen${err(x) ? `: ${err(x)}` : "."}`, 6000);
    }
    await render();
  }
}

async function onChange(e: Event): Promise<void> {
  const t = e.target as HTMLInputElement;
  if (await onOfflineChange(t)) return;
  if (t.id !== "st-offline") return;
  try {
    await setOffline(t.checked);
    showToast(t.checked ? "Offline-Modus ein: keine Anfragen nach aussen." : "Offline-Modus aus.");
  } catch (x) {
    t.checked = !t.checked;
    showToast(`Umschalten fehlgeschlagen${err(x) ? `: ${err(x)}` : "."}`, 6000);
  }
}
