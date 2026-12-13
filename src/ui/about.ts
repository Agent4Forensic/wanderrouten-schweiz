import { version } from "../../package.json";
import { escapeHtml } from "./format";
import { ICON } from "./icons";
import { safeUrl } from "./sources";
import "../styles/about.css";

/** "Über diese App": owner, private project, no warranty, data sources and every shipped program. */

export interface CreditEntry {
  name: string;
  version: string;
  license: string;
  url: string;
  hasText: boolean;
}
export interface Credits {
  npm: CreditEntry[];
  cargo: CreditEntry[];
  missingText: string[];
}

const REPO = "https://github.com/Agent4Forensic/wanderrouten-schweiz";

let dialog: HTMLDialogElement | null = null;
let opener: HTMLElement | null = null;

/** Ridge line of the logo mark: a quiet "Made in Switzerland" seal (no Swiss cross: protected sign). */
const RIDGE = `<svg class="ab-ridge" viewBox="0 0 120 28" aria-hidden="true" focusable="false"><path d="M2 26 L22 12 L30 17 L46 4 L60 15 L70 9 L88 22 L98 16 L118 26" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;

/** One row of the software list. */
export function creditRow(c: CreditEntry): string {
  const url = safeUrl(c.url);
  const name = url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(c.name)}</a>`
    : escapeHtml(c.name);
  return `<li><span class="ab-pkg">${name} <span class="ab-ver">${escapeHtml(c.version)}</span></span><span class="ab-lic">${escapeHtml(c.license)}</span></li>`;
}

/** "MIT: 140 · Apache-2.0 OR MIT: 52 …" – the five most frequent licenses of a list. */
export function licenseSummary(list: CreditEntry[]): string {
  const n = new Map<string, number>();
  for (const c of list) n.set(c.license, (n.get(c.license) ?? 0) + 1);
  return [...n.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([l, k]) => `${escapeHtml(l)} (${k})`)
    .join(", ");
}

function softwareHtml(c: Credits): string {
  const list = (title: string, what: string, items: CreditEntry[]) =>
    `<details class="ab-det"><summary>${title} <span class="ab-count">${items.length} Pakete</span></summary>
      <p class="st-note">${what} Häufigste Lizenzen: ${licenseSummary(items)}.</p>
      <ul class="ab-list">${items.map(creditRow).join("")}</ul></details>`;
  return `<section class="st-sec" aria-labelledby="ab-h-sw">
    <h3 id="ab-h-sw">Verwendete Software</h3>
    <p class="st-note">Die App baut auf freier Software auf. Alle mitgelieferten Pakete stehen unter freien Lizenzen
      (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0 u. a.), die diese Nutzung erlauben; ihre Copyright- und
      Lizenzhinweise sind vollständig in den Lizenztexten enthalten. Pakete unter MPL-2.0 werden unverändert verwendet.</p>
    ${list("Oberfläche und Karte (JavaScript)", "Läuft im Browser bzw. im App-Fenster, z. B. MapLibre GL JS für die 3D-Karte.", c.npm)}
    ${list("Desktop-App (Rust)", "Tauri und die Bibliotheken für Fenster, Speicher und Netz; die Liste enthält die Pakete aller Plattformen (macOS, Windows, Linux).", c.cargo)}
    <p class="st-note">Nicht mitgeliefert: das Anzeigefenster des Betriebssystems (WebKit unter macOS und Linux, WebView2
      unter Windows) sowie Werkzeuge, die nur beim Bauen laufen (Vite, TypeScript, ESLint, Prettier, Vitest, Python mit
      pyproj, osmium u. a.).</p>
    <p><button type="button" class="btn ab-texts" aria-expanded="false">Vollständige Lizenztexte anzeigen</button></p>
    <pre class="ab-pre" hidden></pre>
  </section>`;
}

function staticHtml(): string {
  return `<div class="ab-hero">
      <img class="ab-logo" src="${import.meta.env.BASE_URL}favicon.svg" alt="" width="48" height="48" />
      <div>
        <p class="ab-name">Wanderrouten Schweiz <span class="ab-ver">Version ${escapeHtml(version)}</span></p>
        <p class="ab-made">${RIDGE}<span>Made in Switzerland</span></p>
      </div>
    </div>
    <section class="st-sec" aria-labelledby="ab-h-own">
      <h3 id="ab-h-own">Privates Projekt</h3>
      <p class="st-note">© 2026 Jan (GitHub: Agent4Forensic). Alle Rechte vorbehalten. Ein privates, nicht kommerzielles
        Projekt: keine Bezahlfunktionen, keine Werbung, kein Konto, kein Tracking, kein Verkauf von Daten. Ansehen und
        die App privat nutzen ist erlaubt, alles Weitere nur mit Zustimmung –
        <a href="${REPO}/blob/main/LICENSE.md" target="_blank" rel="noopener">Bedingungen (LICENSE.md)</a>.</p>
    </section>
    <section class="st-sec ab-warn" aria-labelledby="ab-h-risk">
      <h3 id="ab-h-risk">Ohne Gewähr – Nutzung auf eigene Gefahr</h3>
      <p class="st-note">Die App hilft, mögliche Wanderrouten zu sehen, zu finden und zu planen. Für nichts gibt es eine
        Garantie: Wege, Schwierigkeit, Gehzeit, Höhen, Fahrplan, Öffnungszeiten, Wetter und alle anderen Angaben können
        falsch, unvollständig oder veraltet sein. Wer damit plant oder unterwegs ist, tut das auf eigene Gefahr. Vor jeder
        Tour selbst prüfen (Wegzustand, Wetter, Lawinenlage beim SLF, Fahrplan, eigene Fähigkeiten); im Gelände gilt die
        Signalisation vor Ort.</p>
    </section>
    <section class="st-sec" aria-labelledby="ab-h-data">
      <h3 id="ab-h-data">Daten</h3>
      <ul class="ab-data">
        <li>Karten, Höhen, Luftbild, Namen, Wanderwege: © <a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener">swisstopo</a> (offene Behördendaten)</li>
        <li>Routen, Hütten, Bahnen, Haltestellen: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a>, Open Database License (ODbL 1.0)</li>
        <li>Wetter: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) · Fahrplan: <a href="https://transport.opendata.ch/" target="_blank" rel="noopener">transport.opendata.ch</a></li>
      </ul>
      <p class="st-note">Alle Quellen mit Lizenz und Abrufdatum:
        <a href="${REPO}/blob/main/DATA_SOURCES.md" target="_blank" rel="noopener">DATA_SOURCES.md</a>.</p>
    </section>
    <div class="ab-sw"><p class="st-note">Liste der Software wird geladen …</p></div>`;
}

function build(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.id = "about-dialog";
  d.className = "hike-dialog settings-dialog about-dialog";
  d.setAttribute("aria-labelledby", "ab-title");
  d.innerHTML = `<div class="hd-form">
    <div class="hd-head">
      <h2 id="ab-title" class="hd-title">Über diese App</h2>
      <button type="button" class="btn btn-icon hd-x" aria-label="Schliessen" title="Schliessen">${ICON.close}</button>
    </div>
    <div class="hd-body st-body ab-body">${staticHtml()}</div>
    <div class="hd-foot"><span class="hd-spacer"></span><button type="button" class="btn ab-close">Schliessen</button></div>
  </div>`;
  document.body.append(d);
  d.querySelector(".hd-x")!.addEventListener("click", () => d.close());
  d.querySelector(".ab-close")!.addEventListener("click", () => d.close());
  d.addEventListener("mousedown", (e) => {
    if (e.target === d) d.close();
  });
  d.addEventListener("close", () => opener?.focus());
  d.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".ab-texts");
    if (btn) void toggleTexts(btn);
  });
  void import("../data/credits.json").then(
    (m) => {
      d.querySelector(".ab-sw")!.innerHTML = softwareHtml(m.default as Credits);
    },
    () => {
      d.querySelector(".ab-sw")!.innerHTML =
        `<p class="hd-error" role="alert">Die Liste der Software konnte nicht geladen werden.</p>`;
    },
  );
  return d;
}

async function toggleTexts(btn: HTMLButtonElement): Promise<void> {
  const pre = btn.closest("section")!.querySelector<HTMLPreElement>(".ab-pre")!;
  const show = pre.hidden;
  if (show && !pre.textContent) {
    btn.disabled = true;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}third-party-licenses.txt`);
      if (!r.ok) throw new Error(String(r.status));
      pre.textContent = await r.text();
    } catch {
      pre.textContent = "Die Lizenztexte konnten nicht geladen werden.";
    } finally {
      btn.disabled = false;
    }
  }
  pre.hidden = !show;
  btn.setAttribute("aria-expanded", String(show));
  btn.textContent = show ? "Lizenztexte ausblenden" : "Vollständige Lizenztexte anzeigen";
}

export function openAbout(from?: HTMLElement | null): void {
  dialog ??= build();
  opener = from ?? null;
  if (!dialog.open) dialog.showModal();
}
