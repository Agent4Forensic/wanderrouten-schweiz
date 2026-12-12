import qrcode from "qrcode-generator";
import { buildGpx, downloadText } from "../logic/gpx";
import {
  appleToStart,
  googleAlongRoute,
  googleToStart,
  type LonLat,
  type Travel,
} from "../logic/phone";
import { currentPlanFor, planEvents } from "../logic/dayplan";
import { buildIcs } from "../logic/ics";
import type { Route, TrackFeature } from "../types";
import { escapeHtml } from "./format";
import { showToast } from "./toast";

/**
 * "Aufs Handy": plan on the computer, continue on the phone.
 * 1. Navigation to the start in Apple Karten or Google Maps – by QR code (phone camera) or link.
 * 2. The hiking route itself as GPX for hiking apps – shared straight to the phone where the system
 *    offers it (AirDrop on the Mac, "Teilen" on Windows), else as download.
 * 3. Google Maps along the route – an approximation, labelled as such.
 */

type App = "apple" | "google";
interface Prefs {
  app: App;
  travel: Travel;
}
const KEY = "wr.phone.v1";

function loadPrefs(): Prefs {
  const isApple = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const fallback: Prefs = { app: isApple ? "apple" : "google", travel: "transit" };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Prefs> | null;
    return {
      app: p?.app === "apple" || p?.app === "google" ? p.app : fallback.app,
      travel: p?.travel === "driving" || p?.travel === "walking" ? p.travel : "transit",
    };
  } catch {
    return fallback;
  }
}

function qrSvg(text: string): string {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

function lineOf(t: TrackFeature): LonLat[] {
  const g = t.properties.walked_geometry ?? t.geometry;
  return g.type === "LineString" ? g.coordinates : g.coordinates.flat();
}

const seg = (name: string, items: [string, string][], cur: string) =>
  `<div class="ph-seg" role="radiogroup" aria-label="${name}">${items
    .map(
      ([v, l]) =>
        `<button type="button" role="radio" data-v="${v}" aria-checked="${v === cur}">${l}</button>`,
    )
    .join("")}</div>`;

export function openPhoneDialog(r: Route, t: TrackFeature): void {
  openPhoneDialogFor({
    id: r.id,
    name: r.name,
    start: r.start,
    coords: lineOf(t),
    gpx: buildGpx(r, t),
  });
}

/** What the dialog needs – also used for own routes (src/ownroute). */
export interface PhoneTarget {
  id: string;
  name: string;
  start: { name: string; lon: number; lat: number } | null | undefined;
  coords: LonLat[];
  gpx: string;
}

export function openPhoneDialogFor(r: PhoneTarget): void {
  const coords = r.coords;
  const start =
    r.start ?? (coords[0] ? { name: r.name, lon: coords[0][0], lat: coords[0][1] } : null);
  if (!start) return;
  const prefs = loadPrefs();
  const along = googleAlongRoute(coords);
  const gpxName = `${r.id}.gpx`;
  const gpx = r.gpx;
  const plan = currentPlanFor(r.id);
  const file = new File([gpx], gpxName, { type: "application/gpx+xml" });
  const canShare =
    typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

  const d = document.createElement("dialog");
  d.className = "hike-dialog ph-dialog";
  d.setAttribute("aria-labelledby", "ph-title");
  d.innerHTML = `
    <div class="hd-form">
      <div class="hd-head">
        <h2 class="hd-title" id="ph-title">Aufs Handy</h2>
        <button type="button" class="btn btn-ghost ph-close" aria-label="Schliessen">✕</button>
      </div>
      <div class="hd-body ph-body">
        <section class="ph-sec">
          <h3>Zum Start navigieren</h3>
          <p class="muted">${escapeHtml(start.name)} – mit der Handy-Kamera scannen, die Navigation öffnet sich.</p>
          <div class="ph-controls">
            ${seg(
              "App",
              [
                ["apple", "Apple Karten"],
                ["google", "Google Maps"],
              ],
              prefs.app,
            )}
            ${seg(
              "Anreise",
              [
                ["transit", "ÖV"],
                ["driving", "Auto"],
                ["walking", "zu Fuss"],
              ],
              prefs.travel,
            )}
          </div>
          <div class="ph-qr-row">
            <div class="ph-qr" data-qr="start"></div>
            <div class="ph-qr-side">
              <button type="button" class="btn ph-copy" data-copy="start">Link kopieren</button>
              <a class="ph-link" data-link="start" target="_blank" rel="noopener">Link öffnen</a>
            </div>
          </div>
        </section>
        <section class="ph-sec">
          <h3>Die Wanderroute</h3>
          <p class="muted">Der genaue Weg als GPX-Datei – öffnen in einer Wander-App wie SchweizMobil, Komoot,
          Outdooractive, OsmAnd oder Organic Maps.</p>
          <button type="button" class="btn btn-primary ph-gpx">${
            canShare ? "GPX ans Handy senden (Teilen / AirDrop)" : "GPX herunterladen"
          }</button>
          ${
            canShare
              ? ""
              : `<p class="muted small">Danach per E-Mail, Messenger oder Cloud aufs Handy schicken.</p>`
          }
        </section>
        ${
          plan
            ? `<section class="ph-sec">
          <h3>Tagesplan im Kalender</h3>
          <p class="muted">Der Plan vom ${escapeHtml(plan.date.split("-").reverse().join("."))} (Anreise, Wanderung, Rückfahrt) als Kalenderdatei
          mit Abfahrt, Gleis und Umstiegen – öffnen im Kalender des Handys.</p>
          <button type="button" class="btn ph-ics">Kalendereintrag (.ics)</button>
        </section>`
            : ""
        }
        ${
          along
            ? `<details class="ph-sec ph-along">
          <summary>Wanderung in Google Maps (Näherung)</summary>
          <p class="ph-warn" role="note">Google Maps führt über eigene Wege durch fünf Punkte dieser Route und
          kann abweichen. Massgebend ist die Wanderroute bzw. die GPX-Datei – nicht zur Navigation im Gelände.</p>
          <div class="ph-qr-row">
            <div class="ph-qr" data-qr="along"></div>
            <div class="ph-qr-side">
              <button type="button" class="btn ph-copy" data-copy="along">Link kopieren</button>
              <a class="ph-link" data-link="along" target="_blank" rel="noopener">Link öffnen</a>
            </div>
          </div>
        </details>`
            : ""
        }
      </div>
    </div>`;
  document.body.append(d);

  const links: Record<string, string> = { along: along ?? "" };
  const render = () => {
    links.start =
      prefs.app === "apple"
        ? appleToStart(start.lat, start.lon, prefs.travel, start.name)
        : googleToStart(start.lat, start.lon, prefs.travel);
    for (const [k, url] of Object.entries(links)) {
      const box = d.querySelector<HTMLElement>(`[data-qr="${k}"]`);
      if (box && url) {
        box.innerHTML = qrSvg(url);
        box.querySelector("svg")?.setAttribute("role", "img");
        box.querySelector("svg")?.setAttribute("aria-label", "QR-Code mit dem Link");
      }
      const a = d.querySelector<HTMLAnchorElement>(`[data-link="${k}"]`);
      if (a) a.href = url;
    }
    d.querySelectorAll<HTMLElement>(".ph-seg [data-v]").forEach((b) => {
      const v = b.dataset.v;
      b.setAttribute("aria-checked", String(v === prefs.app || v === prefs.travel));
    });
  };
  render();

  d.querySelectorAll<HTMLElement>(".ph-seg [data-v]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = b.dataset.v!;
      if (v === "apple" || v === "google") prefs.app = v;
      else prefs.travel = v as Travel;
      localStorage.setItem(KEY, JSON.stringify(prefs));
      render();
    }),
  );
  d.querySelectorAll<HTMLElement>(".ph-copy").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(links[b.dataset.copy!]);
        b.textContent = "Kopiert";
      } catch {
        b.textContent = "Kopieren nicht möglich";
      }
    }),
  );
  d.querySelector(".ph-gpx")!.addEventListener("click", async () => {
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: r.name });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      if ((await downloadText(gpxName, gpx, "application/gpx+xml")) === "saved")
        showToast("GPX gespeichert.");
    } catch (err) {
      showToast(typeof err === "string" ? err : "GPX konnte nicht gespeichert werden.");
    }
  });
  d.querySelector(".ph-ics")?.addEventListener("click", async () => {
    if (!plan) return;
    try {
      const ics = buildIcs(planEvents(plan), new Date(), plan.routeName);
      if (
        (await downloadText(`${plan.routeId}-${plan.date}.ics`, ics, "text/calendar")) === "saved"
      )
        showToast("Kalendereintrag gespeichert.");
    } catch (err) {
      showToast(typeof err === "string" ? err : "Kalendereintrag konnte nicht gespeichert werden.");
    }
  });
  const close = () => d.close();
  d.querySelector(".ph-close")!.addEventListener("click", close);
  d.addEventListener("click", (e) => {
    if (e.target === d) close();
  });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}
