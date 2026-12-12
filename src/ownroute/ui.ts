/**
 * "Eigene Route": plan a hike on the signposted network (swissTLM3D) – DECISIONS.md 70.
 *
 * Flow: Ziel (search or map click) → "Wege hierher" (distinct ways from stops, stations, mountain
 * railways and car parks) → pick one (A) → "Gleicher Weg zurück" / "Anderer Endpunkt" (with
 * descent options) / "Nur Hinweg" → figures, profile, save, GPX, phone.
 * Alternatively "Start selbst wählen": A then B by search or click (A*).
 * All graph work runs in the worker (client.ts). Nothing is guessed: points farther than
 * SNAP_MAX_M from a trail are refused, unconnected points give a message and no line.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import { call, lastTiming, warmUp } from "./client";
import type { Leg, Piece, SnapPoint } from "./graph";
import { drawOnce, ACCESS_TYPES } from "./graph";
import type { WayOption } from "./options";
import { catKmOf, CAT_FACTOR } from "./options";
import { figuresOf, profileOf, steepest, type Coord3, type SimpleProfile } from "./stats";
import { KIND_LABEL, parseCoordinates, type Target } from "./search";
import { FLAG_KLETTER } from "./graphcodec";
import {
  GRADE_COLOR,
  GRADE_LABEL,
  GRADE_RANGE,
  PREF_FACTOR,
  SURF_HART,
  SURF_LABEL,
  SURF_NATUR,
  WAY_LABEL,
  joinSegs,
  reverseSegs,
  summarize,
  type WaySeg,
} from "./ways";
import {
  attachOwnLayers,
  clearOwn,
  fitTo,
  setAlternatives,
  setCatalogVisible,
  setCursor,
  setMarks,
  setPin,
  setRoute,
  CAT_COLOR,
} from "./maplayer";
import { ownMode } from "./mode";
import { buildOwnGpx, fileName } from "./export";
import {
  deleteOwnRoute,
  loadOwnRoutes,
  newOwnId,
  onOwnRoutes,
  saveOwnRoute,
  type OwnRoute,
} from "../state/ownroutes";
import { getState, setState, subscribe } from "../state/store";
import { createProfileChart, interpolateAt, type ProfileChart } from "../ui/profile";
import { hourMarks, cumulativeMinutes } from "../logic/hikingtime";
import { downloadText } from "../logic/gpx";
import { escapeHtml, fmtDuration, fmtKm, fmtM } from "../ui/format";
import { openPhoneDialogFor } from "../ui/phone";
import { openHikeDialog } from "../ui/hikelog-form";
import { showToast } from "../ui/toast";

export const SNAP_MAX_M = 150;

const ACCESS_LABEL: Record<(typeof ACCESS_TYPES)[number], string> = {
  bahn: "Bahn",
  bus: "Bus",
  bergbahn: "Bergbahn",
  schiff: "Schiff",
  parkplatz: "Parkplatz",
};
const CAT_LABEL = ["Wanderweg", "Bergwanderweg", "Alpinwanderweg"];
const CAT_KEYS = ["wanderweg", "bergwanderweg", "alpinwanderweg"] as const;
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

interface Pt {
  name: string;
  snap: SnapPoint;
  /** extra line, e.g. "Bus · 40 m bis zum Wanderweg" */
  note?: string;
}

type Step = "target" | "options" | "start" | "end" | "choose" | "other" | "done";

interface Walk {
  coords: Coord3[];
  drawn: { cat: number; coords: [number, number][] }[];
  bKm: number;
  mode: "back" | "other" | "oneway";
  catKm: Record<(typeof CAT_KEYS)[number], number>;
  kletter: boolean;
  /** kind of way, surface, gradient in walking order (null: stored route, not kept) */
  ways: WaySeg[] | null;
}

const S = {
  step: "target" as Step,
  a: null as Pt | null,
  b: null as Pt | null,
  c: null as Pt | null,
  leg1: null as Leg | null,
  leg2: null as Leg | null,
  mode: null as Walk["mode"] | null,
  options: null as WayOption[] | null,
  optDir: "up" as "up" | "down",
  hl: null as number | null,
  avoidAlpine: true,
  avoidHard: false,
  avoidRoads: false,
  msg: null as string | null,
  busy: false,
  savedId: null as string | null,
  savedName: "",
  /** viewing a stored route (no legs) */
  stored: null as OwnRoute | null,
  token: 0,
};

let mapRef: MlMap;
let viewEl: HTMLElement;
let listViewEl: HTMLElement;
let entryEl: HTMLElement;
let contentEl: HTMLElement;
let qInput: HTMLInputElement;
let qLabel: HTMLElement;
let qList: HTMLUListElement;
let qWrap: HTMLElement;
let chart: ProfileChart | null = null;
let chartProfile: SimpleProfile | null = null;
let results: Target[] = [];
let activeIdx = -1;

const lonlat = (c: Coord3): [number, number] => [c[0], c[1]];

/* ------------------------------------------------------------------ mount */

export function mountOwnRoute(
  map: MlMap,
  entry: HTMLElement,
  view: HTMLElement,
  listView: HTMLElement,
): void {
  mapRef = map;
  entryEl = entry;
  viewEl = view;
  listViewEl = listView;
  attachOwnLayers(map);
  view.innerHTML = `
    <div class="own-top"><button type="button" class="btn detail-back own-back">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>Routenliste</button></div>
    <div class="own-body">
      <h2 class="own-title" id="own-title" tabindex="-1">Eigene Route</h2>
      <p class="own-lead">Geplant nur auf dem signalisierten Wanderwegnetz (swissTLM3D, swisstopo) – nie geraten, keine Luftlinien.</p>
      <div class="own-search">
        <label class="own-q-label" for="own-q">Ziel</label>
        <div class="own-q-wrap">
          <input id="own-q" type="search" autocomplete="off" spellcheck="false" role="combobox"
            aria-expanded="false" aria-controls="own-q-list" aria-autocomplete="list"
            placeholder="Gipfel, Hütte, Pass, See, Haltestelle, Koordinaten …" />
          <ul id="own-q-list" class="own-q-list" role="listbox" aria-label="Treffer" hidden></ul>
        </div>
        <p class="own-q-hint">… oder in die Karte klicken.</p>
      </div>
      <div class="own-prefs" role="group" aria-label="Vorlieben">
        <label class="own-alpine"><input type="checkbox" checked /> Alpinwanderwege meiden (nur wenn es keinen anderen Weg gibt)</label>
        <label class="own-pref"><input type="checkbox" data-pref="avoidHard" /> Hartbelag meiden</label>
        <label class="own-pref"><input type="checkbox" data-pref="avoidRoads" /> Fahrwege und Strassen meiden</label>
        <p class="own-small own-pref-note">Gemiedene Wegstücke zählen ${String(PREF_FACTOR).replace(".", ",")}-fach (swissTLM3D Wegart und Belag) – nie verboten, sonst gäbe es oft keine Route.</p>
      </div>
      <div class="own-content" aria-live="polite"></div>
    </div>`;
  contentEl = view.querySelector(".own-content")!;
  qInput = view.querySelector("#own-q")!;
  qLabel = view.querySelector(".own-q-label")!;
  qList = view.querySelector("#own-q-list")!;
  qWrap = view.querySelector(".own-search")!;
  view.querySelector(".own-back")!.addEventListener("click", () => close());
  const alp = view.querySelector<HTMLInputElement>(".own-alpine input")!;
  alp.addEventListener("change", () => {
    S.avoidAlpine = alp.checked;
    void recompute();
  });
  view.querySelectorAll<HTMLInputElement>("[data-pref]").forEach((inp) =>
    inp.addEventListener("change", () => {
      if (inp.dataset.pref === "avoidHard") S.avoidHard = inp.checked;
      else S.avoidRoads = inp.checked;
      void recompute();
    }),
  );
  wireSearch();
  contentEl.addEventListener("click", onContentClick);
  contentEl.addEventListener("mouseover", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-opt]");
    setHl(b ? Number(b.dataset.opt) : null);
  });
  contentEl.addEventListener("focusin", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-opt]");
    if (b) setHl(Number(b.dataset.opt));
  });
  contentEl.addEventListener("mouseleave", () => setHl(null));

  map.on("click", (e) => {
    if (!ownMode.active) return;
    if (S.step === "options" || (S.step === "other" && S.options)) {
      const f = map.queryRenderedFeatures(e.point, { layers: ["own-alt-hit"] })[0];
      if (f) {
        void pickOption(Number(f.properties.i));
        return;
      }
    }
    void onMapPoint(e.lngLat.lng, e.lngLat.lat);
  });
  map.on("mousemove", (e) => {
    if (!ownMode.active || !S.options) return;
    const f = map.queryRenderedFeatures(e.point, { layers: ["own-alt-hit"] })[0];
    map.getCanvas().style.cursor = f ? "pointer" : "crosshair";
    setHl(f ? Number(f.properties.i) : null);
  });
  wireContextMenu(map);

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !ownMode.active || e.defaultPrevented) return;
    if (document.querySelector("dialog[open], .maplibregl-popup")) return;
    if (!qList.hidden) return;
    e.preventDefault();
    close();
  });
  // a catalogue route opened (list, deep link): leave the planner
  subscribe((s, prev) => {
    if (ownMode.active && s.selectedId && s.selectedId !== prev.selectedId) close(false);
  });
  // hikes on own routes ("Mein Wanderjahr") live in the user data
  subscribe((s, prev) => {
    if (s.user === prev.user) return;
    renderEntry();
    if (ownMode.active && S.savedId && s.user[S.savedId] !== prev.user[S.savedId]) render();
  });
  renderEntry();
  onOwnRoutes(renderEntry);
}

const hikeCount = (id: string): number => getState().user[id]?.hikes?.length ?? 0;
const timesWalked = (n: number): string => (n === 1 ? "1× gelaufen" : `${n}× gelaufen`);

/** Open a saved own route (e.g. from "Mein Wanderjahr"). false: not found. */
export function openOwnRoute(id: string): boolean {
  const r = loadOwnRoutes().find((x) => x.id === id);
  if (r) openSaved(r);
  return !!r;
}

/* ------------------------------------------------------------------ entry + saved list */

function renderEntry(): void {
  const saved = loadOwnRoutes();
  entryEl.innerHTML = `
    <button type="button" class="btn btn-primary own-start-btn">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>
      Eigene Route planen</button>
    ${
      saved.length
        ? `<section class="own-saved" aria-labelledby="own-saved-h"><h2 class="own-saved-h" id="own-saved-h">Meine Routen <span class="muted">(${saved.length})</span></h2>
      <ul class="own-saved-list">${saved
        .map(
          (r) => `<li><button type="button" class="own-saved-item" data-own="${escapeHtml(r.id)}">
            <span class="own-saved-name">${escapeHtml(r.name)}</span>
            <span class="own-saved-figs">${fmtKm(r.km)} · ${fmtDuration(r.minutes / 60)} · ↑ ${fmtM(r.up)}${r.mode === "back" ? " · hin und zurück" : ""}${hikeCount(r.id) ? ` · ${timesWalked(hikeCount(r.id))}` : ""}</span></button></li>`,
        )
        .join("")}</ul></section>`
        : ""
    }`;
  entryEl.querySelector(".own-start-btn")!.addEventListener("click", () => open());
  entryEl.querySelectorAll<HTMLElement>("[data-own]").forEach((b) =>
    b.addEventListener("click", () => {
      const r = loadOwnRoutes().find((x) => x.id === b.dataset.own);
      if (r) openSaved(r);
    }),
  );
}

/* ------------------------------------------------------------------ open / close */

function reset(): void {
  S.token++;
  Object.assign(S, {
    step: "target",
    a: null,
    b: null,
    c: null,
    leg1: null,
    leg2: null,
    mode: null,
    options: null,
    hl: null,
    msg: null,
    busy: false,
    savedId: null,
    savedName: "",
    stored: null,
  });
  destroyChart();
  clearOwn();
}

export function open(step: Step = "target"): void {
  warmUp();
  if (getState().selectedId) setState({ selectedId: null });
  if (!ownMode.active) {
    ownMode.active = true;
    reset();
    setCatalogVisible(false);
    listViewEl.hidden = true;
    document.getElementById("log-view")?.setAttribute("hidden", "");
    viewEl.hidden = false;
    mapRef.getCanvas().style.cursor = "crosshair";
  }
  S.step = step;
  render();
  viewEl.closest(".panel")?.scrollTo({ top: 0 });
  qInput.focus();
}

/** Leave the planner (e.g. when "Mein Wanderjahr" opens). */
export const closeOwnRoute = (): void => close(false);

function close(focus = true): void {
  if (!ownMode.active) return;
  ownMode.active = false;
  reset();
  setCatalogVisible(true);
  viewEl.hidden = true;
  listViewEl.hidden = !!getState().selectedId;
  mapRef.getCanvas().style.cursor = "";
  if (focus) entryEl.querySelector<HTMLElement>(".own-start-btn")?.focus();
}

function openSaved(r: OwnRoute): void {
  open("done");
  S.stored = r;
  S.savedId = r.id;
  S.savedName = r.name;
  S.mode = r.mode;
  S.avoidAlpine = r.avoidAlpine;
  render();
  fitTo(r.walked.map(lonlat));
}

/* ------------------------------------------------------------------ search */

function wireSearch(): void {
  let timer = 0;
  let q = 0;
  qInput.addEventListener("input", () => {
    window.clearTimeout(timer);
    const text = qInput.value.trim();
    if (text.length < 2) {
      showResults([]);
      return;
    }
    timer = window.setTimeout(async () => {
      const my = ++q;
      const c = mapRef.getCenter();
      try {
        const res = await call({ type: "search", query: text, center: [c.lng, c.lat], limit: 10 });
        if (my === q) showResults(res);
      } catch {
        showToast("Suche konnte nicht geladen werden.");
      }
    }, 90);
  });
  qInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      syncActive();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const coord = parseCoordinates(qInput.value);
      if (coord && !results.length) {
        showResults([]);
        void onMapPoint(coord[0], coord[1], `Koordinate ${qInput.value.trim()}`);
        return;
      }
      const t = results[activeIdx >= 0 ? activeIdx : 0];
      if (t) chooseTarget(t);
    } else if (e.key === "Escape" && !qList.hidden) {
      e.preventDefault();
      showResults([]);
    }
  });
  qList.addEventListener("mousedown", (e) => e.preventDefault());
  qList.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (li) chooseTarget(results[Number(li.dataset.i)]);
  });
  qInput.addEventListener("blur", () => window.setTimeout(() => showResults([]), 150));
}

function showResults(list: Target[]): void {
  results = list;
  activeIdx = list.length ? 0 : -1;
  const coord = parseCoordinates(qInput.value);
  qList.innerHTML = list
    .map((t, i) => {
      const off = !t.snap;
      const sub = [
        KIND_LABEL[t.kind] + (t.cross ? " mit Gipfelkreuz" : ""),
        t.z != null ? `${nf0.format(t.z)} m` : "",
        t.near ? `bei ${t.near}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const warn = off
        ? `<span class="own-q-off">${t.networkM < 0 ? "über 2 km" : fmtM(t.networkM)} vom Wanderweg</span>`
        : "";
      return `<li role="option" id="own-q-${i}" data-i="${i}" aria-selected="${i === activeIdx}" class="${off ? "is-off" : ""}">
        <span class="own-q-name">${escapeHtml(t.name)}</span><span class="own-q-sub">${escapeHtml(sub)}</span>${warn}</li>`;
    })
    .join("");
  if (!list.length && coord)
    qList.innerHTML = `<li role="option" class="own-q-coord" aria-selected="true">Koordinate übernehmen (Enter)</li>`;
  const show = list.length > 0 || !!coord;
  qList.hidden = !show;
  qInput.setAttribute("aria-expanded", String(show));
  syncActive();
}

function syncActive(): void {
  qList.querySelectorAll<HTMLElement>("[data-i]").forEach((li) => {
    li.setAttribute("aria-selected", String(Number(li.dataset.i) === activeIdx));
  });
  if (activeIdx >= 0) {
    qInput.setAttribute("aria-activedescendant", `own-q-${activeIdx}`);
    qList.querySelector(`#own-q-${activeIdx}`)?.scrollIntoView({ block: "nearest" });
  } else qInput.removeAttribute("aria-activedescendant");
}

function chooseTarget(t: Target): void {
  showResults([]);
  qInput.value = "";
  const label = `${t.name}${t.z != null ? ` (${nf0.format(t.z)} m)` : ""}`;
  if (!t.snap) {
    S.msg = `«${t.name}» liegt ${t.networkM < 0 ? "mehr als 2 km" : fmtM(t.networkM)} vom nächsten signalisierten Wanderweg entfernt. Dorthin wird keine Route geplant – Wege abseits des offiziellen Netzes sind hier nicht erfasst.`;
    render();
    mapRef.easeTo({ center: [t.lon, t.lat], zoom: Math.max(mapRef.getZoom(), 13) });
    return;
  }
  const note = [
    t.kind === "lake"
      ? "nächster Punkt am Wanderweg"
      : KIND_LABEL[t.kind] + (t.cross ? " mit Gipfelkreuz (OpenStreetMap)" : ""),
    t.networkM >= 5 ? `Wanderweg endet ${fmtM(t.networkM)} vom Namenspunkt (swissNAMES3D)` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  void onMapPoint(t.snap[0], t.snap[1], label, note);
}

/* ------------------------------------------------------------------ points */

async function snapAt(lon: number, lat: number): Promise<SnapPoint | null> {
  try {
    return await call({ type: "snap", lon, lat, maxM: SNAP_MAX_M });
  } catch {
    showToast("Wegnetz konnte nicht geladen werden.");
    return null;
  }
}

async function onMapPoint(lon: number, lat: number, name?: string, note?: string): Promise<void> {
  const step = S.step;
  if (!["target", "options", "start", "end", "other"].includes(step)) return;
  const my = ++S.token;
  const snap = await snapAt(lon, lat);
  if (my !== S.token) return;
  if (!snap) {
    S.msg = `Hier ist im Umkreis von ${SNAP_MAX_M} m kein signalisierter Wanderweg (swissTLM3D). Routen werden nur auf dem offiziellen Netz geplant – bitte näher an einem Weg wählen.`;
    render();
    return;
  }
  S.msg = null;
  const pt: Pt = {
    name: name ?? `Punkt auf ${nf0.format(snap.z)} m`,
    snap,
    note: [
      note,
      snap.dist >= 5 ? `${nf0.format(snap.dist)} m vom gewählten Punkt auf den Weg gesetzt` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
  if (step === "target" || step === "options") {
    S.b = pt;
    S.a = null;
    S.leg1 = null;
    setPin("A", null);
    setPin("B", [snap.lon, snap.lat], `Ziel B: ${pt.name}`);
    setRoute([]);
    setMarks([]);
    await loadOptions("up");
  } else if (step === "start") {
    S.a = pt;
    setPin("A", [snap.lon, snap.lat], `Start A: ${pt.name}`);
    S.step = "end";
    render();
    qInput.focus();
  } else if (step === "end") {
    S.b = pt;
    setPin("B", [snap.lon, snap.lat], `Ziel B: ${pt.name}`);
    await routeAB();
  } else if (step === "other") {
    S.c = pt;
    setPin("C", [snap.lon, snap.lat], `Endpunkt: ${pt.name}`);
    await routeBC();
  }
}

/* ------------------------------------------------------------------ computing */

async function loadOptions(dir: "up" | "down"): Promise<void> {
  const target = dir === "up" ? S.b : S.b;
  if (!target) return;
  const my = ++S.token;
  S.optDir = dir;
  S.options = null;
  S.busy = true;
  S.step = dir === "up" ? "options" : "other";
  render();
  try {
    const opts = await call({
      type: "options",
      target: target.snap,
      dir,
      opts: routeOpts(),
    });
    if (my !== S.token) return;
    S.options = opts;
    S.busy = false;
    S.hl = null;
    setAlternatives(
      opts.map((o) => o.leg.coords.map(lonlat)),
      null,
    );
    render();
    const all = opts.flatMap((o) => o.leg.coords.map(lonlat));
    fitTo(all.length ? all : [[target.snap.lon, target.snap.lat]], leftPad());
  } catch (err) {
    console.error(err);
    S.busy = false;
    S.msg = "Wege konnten nicht berechnet werden.";
    render();
  }
}

async function pickOption(i: number): Promise<void> {
  const o = S.options?.[i];
  if (!o) return;
  const typ = ACCESS_LABEL[ACCESS_TYPES[o.access.type]];
  const name = o.access.name || typ;
  const first = o.leg.coords[0];
  const last = o.leg.coords[o.leg.coords.length - 1];
  const p0 = o.leg.pieces[0];
  const pN = o.leg.pieces[o.leg.pieces.length - 1];
  const note = `${typ}${o.access.near ? ` bei ${o.access.near}` : ""} · ${nf0.format(o.access.dist)} m Zugang bis zum Wanderweg (nicht eingerechnet)`;
  if (S.optDir === "up") {
    S.a = {
      name,
      note,
      snap: {
        edge: p0?.edge ?? 0,
        pos: p0?.from ?? 0,
        lon: first[0],
        lat: first[1],
        z: first[2],
        dist: o.access.dist,
        comp: 0,
        attr: p0?.attr ?? 0,
      },
    };
    S.leg1 = o.leg;
    S.options = null;
    setAlternatives([], null);
    setPin("A", lonlat(first), `Start A: ${name}`);
    S.step = "choose";
    showWalk();
  } else {
    S.c = {
      name,
      note,
      snap: {
        edge: pN?.edge ?? 0,
        pos: pN?.to ?? 0,
        lon: last[0],
        lat: last[1],
        z: last[2],
        dist: o.access.dist,
        comp: 0,
        attr: pN?.attr ?? 0,
      },
    };
    S.leg2 = o.leg;
    S.options = null;
    S.mode = "other";
    setAlternatives([], null);
    setPin("C", lonlat(last), `Endpunkt: ${name}`);
    S.step = "done";
    showWalk(true);
  }
}

async function routeAB(): Promise<void> {
  if (!S.a || !S.b) return;
  const my = ++S.token;
  S.busy = true;
  render();
  const r = await call({
    type: "route",
    from: S.a.snap,
    to: S.b.snap,
    opts: routeOpts(),
  });
  if (my !== S.token) return;
  S.busy = false;
  if (!r.ok) {
    S.leg1 = null;
    setRoute([]);
    setMarks([]);
    S.msg = r.message;
    render();
    return;
  }
  S.leg1 = r.leg;
  S.step = "choose";
  showWalk(true);
}

async function routeBC(): Promise<void> {
  if (!S.b || !S.c) return;
  const my = ++S.token;
  S.busy = true;
  render();
  const r = await call({
    type: "route",
    from: S.b.snap,
    to: S.c.snap,
    opts: routeOpts(),
  });
  if (my !== S.token) return;
  S.busy = false;
  if (!r.ok) {
    S.msg = r.message;
    setPin("C", null);
    S.c = null;
    render();
    return;
  }
  S.leg2 = r.leg;
  S.mode = "other";
  S.options = null;
  setAlternatives([], null);
  S.step = "done";
  showWalk(true);
}

function routeOpts(): { avoidAlpine: boolean; avoidHard: boolean; avoidRoads: boolean } {
  return { avoidAlpine: S.avoidAlpine, avoidHard: S.avoidHard, avoidRoads: S.avoidRoads };
}

/** recompute after the "avoid alpine" / preference switches */
async function recompute(): Promise<void> {
  if (S.step === "options" && S.b) return loadOptions("up");
  if (S.step === "other" && S.options) return loadOptions("down");
  if (S.a && S.b && (S.step === "choose" || S.step === "done") && !S.stored) {
    const mode = S.mode;
    await routeAB();
    if (mode === "other" && S.c) await routeBC();
    else if (mode) {
      S.mode = mode;
      S.step = "done";
      showWalk();
    }
  }
}

/* ------------------------------------------------------------------ the walk */

const reversePieces = (ps: Piece[]): Piece[] =>
  [...ps].reverse().map((p) => ({ ...p, from: p.to, to: p.from }));

function currentWalk(): Walk | null {
  if (S.stored) {
    const r = S.stored;
    return {
      coords: r.walked,
      drawn: r.drawn,
      bKm: r.bKm,
      mode: r.mode,
      catKm: r.catKm,
      kletter: false,
      ways: null,
    };
  }
  if (!S.leg1) return null;
  const mode = S.step === "done" ? (S.mode ?? "oneway") : "oneway";
  const l1 = S.leg1;
  let coords = [...l1.coords];
  let pieces = [...l1.pieces];
  let ways = l1.ways ? [l1.ways] : null;
  if (mode === "back") {
    coords = coords.concat([...l1.coords].reverse().slice(1));
    pieces = pieces.concat(reversePieces(l1.pieces));
    if (ways && l1.ways) ways.push(reverseSegs(l1.ways));
  } else if (mode === "other" && S.leg2) {
    coords = coords.concat(S.leg2.coords.slice(1));
    pieces = pieces.concat(S.leg2.pieces);
    if (ways && S.leg2.ways) ways.push(S.leg2.ways);
    else ways = null;
  }
  // drawn once: merged intervals per edge, as geometry from the legs (coordinates already real)
  const drawn = drawnOf(mode === "other" && S.leg2 ? [l1, S.leg2] : [l1]);
  const prof = profileOf(l1.coords);
  return {
    coords,
    drawn,
    bKm: prof.d[prof.d.length - 1] / 1000,
    mode,
    catKm: catKmOf(pieces),
    kletter: pieces.some((p) => p.attr & FLAG_KLETTER),
    ways: ways ? joinSegs(ways) : null,
  };
}

function drawnOf(legs: Leg[]): Walk["drawn"] {
  return drawOnce(
    legs.flatMap((l) => l.pieces),
    legs.flatMap((l) => l.parts),
  );
}

function showWalk(fit = false): void {
  const w = currentWalk();
  if (!w) return;
  setRoute(w.drawn);
  const prof = profileOf(w.coords);
  let marks = hourMarks(prof);
  if (w.mode === "back") {
    const cum = cumulativeMinutes(prof.d, prof.z);
    let iB = prof.d.findIndex((d) => d >= w.bKm * 1000);
    if (iB < 0) iB = prof.d.length - 1;
    marks = marks.filter((m) => m.hours * 60 <= cum[iB] + 0.01);
  }
  setMarks(
    marks.map((m) => ({
      lon: m.lon,
      lat: m.lat,
      label: Number.isInteger(m.hours) ? `${m.hours} h` : `${Math.floor(m.hours) || ""}½ h`.trim(),
    })),
  );
  render();
  if (fit) fitTo(w.coords.map(lonlat), leftPad());
}

function leftPad(): number {
  return 40;
}

/* ------------------------------------------------------------------ rendering */

function setHl(i: number | null): void {
  if (!S.options || i === S.hl) return;
  S.hl = i;
  setAlternatives(
    S.options.map((o) => o.leg.coords.map(lonlat)),
    i,
  );
  contentEl.querySelectorAll<HTMLElement>("[data-opt]").forEach((b) => {
    b.classList.toggle("is-hl", Number(b.dataset.opt) === i);
  });
}

function destroyChart(): void {
  chart?.destroy();
  chart = null;
  chartProfile = null;
  setCursor(null);
}

function ptHtml(letter: string, p: Pt | null, label: string): string {
  if (!p) return "";
  return `<div class="own-pt"><span class="own-pt-pin own-pin-${letter.toLowerCase()}" aria-hidden="true">${letter}</span>
    <span class="own-pt-text"><span class="own-pt-label">${label}</span> <strong>${escapeHtml(p.name)}</strong>${
      p.note ? `<span class="own-pt-note">${escapeHtml(p.note)}</span>` : ""
    }</span></div>`;
}

function optionsHtml(opts: WayOption[], dir: "up" | "down"): string {
  if (!opts.length)
    return `<p class="own-msg">Im Umkreis von 20 km (höchstens 6 h Gehzeit) ist keine Haltestelle, Bergbahn oder kein Parkplatz über das signalisierte Netz erreichbar.</p>`;
  const verb = dir === "up" ? "hinauf" : "hinunter";
  const back = dir === "up" ? "zurück" : "hinauf";
  return `<ol class="own-opts">${opts
    .map((o, i) => {
      const typ = ACCESS_LABEL[ACCESS_TYPES[o.access.type]];
      const name = o.access.name && o.access.name !== typ ? o.access.name : "";
      const hard = o.kletter ? 2 : CAT_KEYS.indexOf(o.hardest);
      const st = o.steepest ? `steilste 100 m: ${nf0.format(Math.abs(o.steepest.grade))} %` : "";
      const also = o.also.length
        ? `<span class="own-opt-also">auch: ${o.also.map((a) => escapeHtml(ACCESS_LABEL[ACCESS_TYPES[a.type]] + (a.name ? ` ${a.name}` : ""))).join(", ")}</span>`
        : "";
      return `<li><button type="button" class="own-opt" data-opt="${i}">
        <span class="own-opt-head"><span class="own-opt-acc own-acc-${ACCESS_TYPES[o.access.type]}">${typ}</span>
          <span class="own-opt-name">${escapeHtml(name)}</span>${o.access.near ? `<span class="own-opt-near">bei ${escapeHtml(o.access.near)}</span>` : ""}</span>
        <span class="own-opt-figs"><strong>${fmtDuration(o.fig.minutes / 60)} ${verb}</strong> · ${fmtDuration(o.minutesReverse / 60)} ${back} · ${fmtKm(o.fig.km)} · ${dir === "up" ? "↑" : "↓"} ${fmtM(dir === "up" ? o.fig.up : o.fig.down)}</span>
        <span class="own-opt-meta"><span class="own-cat own-cat-${hard}">${CAT_LABEL[hard]}${o.kletter ? " mit gesicherter Kletterpartie" : ""}</span> · höchster Punkt ${fmtM(o.fig.high)}${st ? ` · ${st}` : ""}</span>
        ${optWays(o.ways)}${also}</button></li>`;
    })
    .join("")}</ol>
    <p class="own-rule">Reihenfolge: kürzeste Gehzeit (Schweizer Formel), Bergwanderweg-Abschnitte +${Math.round((CAT_FACTOR[1] - 1) * 100)} %, Alpinwanderweg +${Math.round((CAT_FACTOR[2] - 1) * 100)} % abgewertet; fast gleiche Wege (über 70 % gemeinsam) nur einmal. Zugänge: Haltestellen, Bergbahnen (swissNAMES3D), Bahnhöfe und öffentliche Parkplätze (OpenStreetMap) bis 20 km.</p>
    <p class="own-disclaimer">Aus Daten berechnet – keine Empfehlung und keine Sicherheitsbeurteilung. Wetter, Verhältnisse und eigenes Können vor Ort prüfen.</p>`;
}

/** short line per option: main kinds of way and hard surface (only with graph format 2) */
function optWays(w: WayOption["ways"] | undefined): string {
  if (!w || w.km <= 0 || w.way[0] >= w.km - 0.005) return "";
  const top = [1, 2, 3, 4]
    .filter((i) => w.way[i] / w.km >= 0.1)
    .sort((a, b) => w.way[b] - w.way[a])
    .map((i) => `${WAY_LABEL[i]} ${pct(w.way[i], w.km)}`);
  const hard = w.hardShare == null ? "Belag ungeprüft" : `Hartbelag ${pct(w.hardShare, 1)}`;
  return `<span class="own-opt-ways">${[...top, hard].join(" · ")}</span>`;
}

function figuresHtml(w: Walk, prof: SimpleProfile): string {
  const f = figuresOf(prof);
  const st = steepest(prof);
  const cats = CAT_KEYS.map((k, i) =>
    w.catKm[k] > 0.005
      ? `<li><span class="own-cat own-cat-${i}" style="--cat:${CAT_COLOR[i]}">${CAT_LABEL[i]}</span> ${fmtKm(w.catKm[k])}</li>`
      : "",
  ).join("");
  const alpine = w.catKm.alpinwanderweg > 0.005 || w.kletter;
  const berg = w.catKm.bergwanderweg > 0.005;
  return `<dl class="own-figs">
      <div><dt>Distanz</dt><dd>${fmtKm(f.km)}</dd></div>
      <div><dt>Gehzeit</dt><dd>${fmtDuration(f.minutes / 60)}</dd></div>
      <div><dt>Aufstieg</dt><dd>${fmtM(f.up)}</dd></div>
      <div><dt>Abstieg</dt><dd>${fmtM(f.down)}</dd></div>
      <div><dt>Höchster Punkt</dt><dd>${fmtM(f.high)}</dd></div>
      <div><dt>Steilste 100 m</dt><dd>${st ? `${nf0.format(Math.abs(st.grade))} %` : "–"}</dd></div>
    </dl>
    <p class="own-net"><strong>100 % auf signalisiertem Wanderweg</strong> (swissTLM3D, © swisstopo)</p>
    <ul class="own-cats" aria-label="Wegkategorien">${cats}</ul>
    ${
      alpine
        ? `<p class="own-warn" role="note"><strong>Alpinwanderweg</strong> (weiss-blau-weiss): weglose Abschnitte, Schnee- und Gletscherfelder, Kletterstellen möglich. Nur mit Bergerfahrung, trittsicher, schwindelfrei und guter Ausrüstung.</p>`
        : berg
          ? `<p class="own-hint">Bergwanderweg (weiss-rot-weiss): Trittsicherheit und gutes Schuhwerk nötig.</p>`
          : ""
    }
    ${waysHtml(w.ways)}
    <p class="own-small">Gehzeit nach der Formel von SchweizMobil/Schweizer Wanderwege, ohne Pausen. Höhen aus swissTLM3D.</p>`;
}

const pct = (part: number, total: number): string =>
  total > 0 ? `${nf0.format((part / total) * 100)} %` : "–";

/** Kind of way, surface and gradient of the walk (graph format 2) – only real values. */
export function waysHtml(segs: WaySeg[] | null): string {
  if (!segs)
    return `<p class="own-small">Wegart, Belag und Steigung: beim Planen angezeigt, in gespeicherten Routen nicht abgelegt.</p>`;
  const s = summarize(segs);
  if (s.km <= 0) return "";
  const kv = (label: string, km: number, muted = false) =>
    km >= 0.05
      ? `<li${muted ? ' class="muted"' : ""}>${label} <strong>${fmtKm(km)}</strong> <span class="muted">(${pct(km, s.km)})</span></li>`
      : "";
  const wayOrder = [1, 2, 3, 4, 5, 6, 0];
  const ways = wayOrder.map((i) => kv(WAY_LABEL[i], s.way[i], i === 0)).join("");
  const surf = [SURF_HART, SURF_NATUR, 0]
    .map((i) => kv(SURF_LABEL[i], s.surf[i], i === 0))
    .join("");
  const hard =
    s.hardShare == null
      ? "Belag ungeprüft"
      : `Hartbelag ${pct(s.hardShare, 1)} der Strecke mit bekanntem Belag`;
  const bar = [1, 2, 3, 4, 5, 0]
    .filter((i) => s.grade[i] > 0.005)
    .map(
      (i) =>
        `<span class="own-gbar-part" style="flex:${s.grade[i].toFixed(3)};background:${GRADE_COLOR[i]}" title="${GRADE_LABEL[i]}${GRADE_RANGE[i] ? ` (${GRADE_RANGE[i]})` : ""}: ${fmtKm(s.grade[i])}"></span>`,
    )
    .join("");
  const grades = [1, 2, 3, 4, 5, 0]
    .map((i) =>
      s.grade[i] >= 0.05
        ? `<li${i === 0 ? ' class="muted"' : ""}><span class="own-gsw" style="background:${GRADE_COLOR[i]}" aria-hidden="true"></span>${GRADE_LABEL[i]}${GRADE_RANGE[i] ? ` <span class="muted">${GRADE_RANGE[i]}</span>` : ""} <strong>${fmtKm(s.grade[i])}</strong></li>`
        : "",
    )
    .join("");
  // stretches (kind of way + surface + category), in walking order
  const rows: { from: number; to: number; seg: WaySeg }[] = [];
  let run = 0;
  for (const g of segs) {
    const last = rows[rows.length - 1];
    const same =
      last && last.seg.way === g.way && last.seg.surf === g.surf && last.seg.cat === g.cat;
    if (same) {
      last.to = run + g.m;
      last.seg = { ...last.seg, grade: Math.max(last.seg.grade, g.grade) };
    } else rows.push({ from: run, to: run + g.m, seg: { ...g } });
    run += g.m;
  }
  const merged = rows.filter((r) => r.to - r.from >= 20 || rows.length === 1);
  const list = merged
    .map(
      (r) =>
        `<li><span class="own-seg-km">${fmtKm(r.from / 1000)} – ${fmtKm(r.to / 1000)}</span> <span class="own-cat own-cat-${r.seg.cat}">${CAT_LABEL[r.seg.cat]}</span> · ${WAY_LABEL[r.seg.way]} · ${SURF_LABEL[r.seg.surf]}${r.seg.grade ? ` · bis ${GRADE_LABEL[r.seg.grade]}` : ""}</li>`,
    )
    .join("");
  return `<div class="own-ways">
      <h4 class="own-h4">Wegart</h4><ul class="own-kv" aria-label="Wegart">${ways}</ul>
      <h4 class="own-h4">Belag</h4><ul class="own-kv" aria-label="Belag">${surf}</ul>
      <p class="own-small">${hard}.</p>
      <h4 class="own-h4">Steigung je 50 m</h4>
      <div class="own-gbar" role="img" aria-label="Steigungsverteilung">${bar}</div>
      <ul class="own-kv own-grades" aria-label="Steigung">${grades}</ul>
      <details class="own-segs"><summary>Wegstücke (${merged.length})</summary><ol>${list}</ol></details>
      <p class="own-small">Wegart (objektart), Belag (belagsart) und Steigung aus swissTLM3D (© swisstopo); Steigung = Mittel je ≈ 50 m aus den Höhen der 3D-Linien, eigene Klassen. Fehlt ein Wert: «ungeprüft».</p>
    </div>`;
}

function render(): void {
  destroyChart();
  const step = S.step;
  const searching = ["target", "options", "start", "end", "other"].includes(step) && !S.stored;
  qWrap.hidden = !searching;
  qLabel.textContent =
    step === "start"
      ? "Start A"
      : step === "end"
        ? "Ziel B"
        : step === "other"
          ? "Endpunkt (anderer Ort)"
          : step === "options"
            ? "Anderes Ziel"
            : "Ziel";
  viewEl.querySelector<HTMLInputElement>(".own-alpine input")!.checked = S.avoidAlpine;
  viewEl.querySelector<HTMLInputElement>('[data-pref="avoidHard"]')!.checked = S.avoidHard;
  viewEl.querySelector<HTMLInputElement>('[data-pref="avoidRoads"]')!.checked = S.avoidRoads;
  (viewEl.querySelector(".own-prefs") as HTMLElement).hidden = !!S.stored;
  let html = "";
  if (S.msg) html += `<p class="own-msg" role="alert">${escapeHtml(S.msg)}</p>`;
  if (S.busy) html += `<p class="own-busy">Wird berechnet …</p>`;

  if (step === "target") {
    html += `<p class="own-intro">Ziel wählen – danach zeigt die Karte alle sinnvollen Wege hinauf, ab Haltestellen, Bergbahnen und Parkplätzen.</p>
      <button type="button" class="btn btn-link own-link" data-act="own-start">Start selbst wählen (A → B)</button>`;
  } else if (step === "options") {
    html += ptHtml("B", S.b, "Ziel");
    if (S.options) {
      html += `<h3 class="own-h">Wege hierher <span class="muted">(${S.options.length})</span></h3>`;
      html += `<p class="own-small">Weg wählen (Liste oder Linie in der Karte).</p>`;
      html += optionsHtml(S.options, "up");
    }
    html += `<button type="button" class="btn btn-link own-link" data-act="own-start">Start selbst wählen (A → B)</button>`;
  } else if (step === "start" || step === "end") {
    html += ptHtml("A", S.a, "Start");
    html += `<p class="own-intro">${step === "start" ? "Start suchen oder in die Karte klicken." : "Ziel suchen oder in die Karte klicken – der Weg erscheint sofort."}</p>`;
  } else if (step === "choose" || step === "done" || step === "other") {
    const w = currentWalk();
    if (S.stored) {
      html += `<h3 class="own-h own-name">${escapeHtml(S.stored.name)}</h3>`;
      html += ptHtml("A", { name: S.stored.a.name, snap: null as unknown as SnapPoint }, "Start");
      html += ptHtml(
        "B",
        { name: S.stored.b.name, snap: null as unknown as SnapPoint },
        S.stored.mode === "back" ? "Umkehrpunkt" : "Ziel",
      );
      if (S.stored.c)
        html += ptHtml(
          "C",
          { name: S.stored.c.name, snap: null as unknown as SnapPoint },
          "Endpunkt",
        );
    } else {
      html += ptHtml("A", S.a, "Start");
      html += ptHtml("B", S.b, S.mode === "back" && step === "done" ? "Umkehrpunkt" : "Ziel");
      if (S.mode === "other" && step === "done") html += ptHtml("C", S.c, "Endpunkt");
    }
    if (step === "choose") {
      html += `<div class="own-choice" role="group" aria-label="Wie weiter ab B?">
        <button type="button" class="btn own-big" data-act="back">Gleicher Weg zurück</button>
        <button type="button" class="btn own-big" data-act="other">Anderer Endpunkt</button>
      </div>
      <button type="button" class="btn btn-link own-link" data-act="oneway">Fertig – Route endet bei B</button>`;
    }
    if (step === "other") {
      html += `<p class="own-intro">Endpunkt suchen, in die Karte klicken oder einen Weg hinunter wählen.</p>`;
      if (S.options) {
        html += `<h3 class="own-h">Wege hinunter <span class="muted">(${S.options.length})</span></h3>`;
        html += optionsHtml(S.options, "down");
      }
      html += `<button type="button" class="btn btn-link own-link" data-act="choose">Zurück zur Wahl</button>`;
    }
    if (w && step !== "other") {
      const prof = profileOf(w.coords);
      html += `<h3 class="own-h">${step === "choose" ? "Hinweg A → B" : w.mode === "back" ? "Hin und zurück" : w.mode === "other" ? "A → B → Endpunkt" : "A → B"}</h3>`;
      html += figuresHtml(w, prof);
      html += `<div class="own-profile"></div>`;
      if (step === "done") {
        const def =
          S.savedName ||
          (S.a && S.b
            ? `${S.a.name} – ${S.b.name}${w.mode === "back" ? " und zurück" : w.mode === "other" && S.c ? ` – ${S.c.name}` : ""}`
            : "Eigene Route");
        html += `<div class="own-actions">
          <label class="own-name-label" for="own-name">Name</label>
          <input id="own-name" class="own-name-input" type="text" value="${escapeHtml(def)}" maxlength="120" />
          <div class="own-btns">
            <button type="button" class="btn btn-primary" data-act="save">${S.savedId ? "Änderungen speichern" : "In «Meine Routen» speichern"}</button>
            <button type="button" class="btn" data-act="gpx">GPX</button>
            <button type="button" class="btn" data-act="phone">Aufs Handy</button>
            ${S.savedId ? `<button type="button" class="btn" data-act="hike">Gelaufen – eintragen</button>` : ""}
            ${S.savedId ? `<button type="button" class="btn own-del" data-act="delete">Löschen</button>` : ""}
          </div>
          ${S.savedId && hikeCount(S.savedId) ? `<p class="own-small">${timesWalked(hikeCount(S.savedId))} – alle Einträge in «Mein Wanderjahr».</p>` : ""}
          ${S.stored ? "" : `<button type="button" class="btn btn-link own-link" data-act="choose">Andere Wahl ab B</button>`}
          <button type="button" class="btn btn-link own-link" data-act="new">Neue Route</button>
        </div>`;
      }
      if (lastTiming.type === "route" || lastTiming.type === "options")
        html += `<p class="own-timing">Berechnet in ${nf0.format(lastTiming.ms)} ms (${lastTiming.tiles} Kacheln geladen).</p>`;
      contentEl.innerHTML = html;
      const host = contentEl.querySelector<HTMLElement>(".own-profile")!;
      const split =
        w.mode === "back" || w.mode === "other"
          ? {
              km: w.bKm,
              z: prof.z[Math.min(prof.z.length - 1, Math.round((w.bKm * 1000) / 10))] ?? 0,
              kind: (w.mode === "back" ? "turnaround" : "via") as "turnaround" | "via",
            }
          : null;
      chartProfile = prof;
      chart = createProfileChart(
        { source: "swissTLM3D", retrieved: "", sample_step_m: 10, ...prof },
        [],
        (km) => {
          if (km == null || !chartProfile) {
            setCursor(null);
            return;
          }
          const p = interpolateAt(chartProfile, km * 1000);
          setCursor(p ? [p.lon, p.lat] : null);
        },
        split,
      );
      host.append(chart.el);
      return;
    }
  }
  contentEl.innerHTML = html;
}

/* ------------------------------------------------------------------ actions */

function onContentClick(e: MouseEvent): void {
  const opt = (e.target as HTMLElement).closest<HTMLElement>("[data-opt]");
  if (opt) {
    void pickOption(Number(opt.dataset.opt));
    return;
  }
  const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "own-start") {
    S.token++;
    S.options = null;
    S.b = null;
    S.a = null;
    setAlternatives([], null);
    setPin("B", null);
    S.step = "start";
    render();
    qInput.focus();
  } else if (act === "back" || act === "oneway") {
    S.mode = act === "back" ? "back" : "oneway";
    S.leg2 = null;
    S.c = null;
    setPin("C", null);
    S.step = "done";
    showWalk();
  } else if (act === "other") {
    S.mode = null;
    S.leg2 = null;
    S.c = null;
    setPin("C", null);
    void loadOptions("down");
    qInput.focus();
  } else if (act === "choose") {
    S.token++;
    S.options = null;
    S.mode = null;
    S.leg2 = null;
    S.c = null;
    setAlternatives([], null);
    setPin("C", null);
    S.step = "choose";
    showWalk();
  } else if (act === "new") {
    reset();
    render();
    qInput.focus();
  } else if (act === "save") save();
  else if (act === "gpx") {
    const r = toOwnRoute();
    if (r)
      downloadText(fileName(r.name), buildOwnGpx(r.name, r.walked), "application/gpx+xml").then(
        (res) => res === "saved" && showToast("GPX gespeichert."),
        (err: unknown) =>
          showToast(typeof err === "string" ? err : "GPX konnte nicht gespeichert werden."),
      );
  } else if (act === "phone") {
    const r = toOwnRoute();
    if (r)
      openPhoneDialogFor({
        id: fileName(r.name).replace(/\.gpx$/, ""),
        name: r.name,
        start: r.a,
        coords: r.walked.map(lonlat),
        gpx: buildOwnGpx(r.name, r.walked),
      });
  } else if (act === "hike") {
    if (S.savedId)
      openHikeDialog({
        routeId: S.savedId,
        opener: contentEl.querySelector<HTMLElement>("[data-act=hike]"),
      });
  } else if (act === "delete") {
    const b = contentEl.querySelector<HTMLElement>("[data-act=delete]")!;
    const id = S.savedId;
    const n = id ? hikeCount(id) : 0;
    if (b.dataset.confirm !== "1") {
      b.dataset.confirm = "1";
      b.textContent = n
        ? `Wirklich löschen – mit ${n === 1 ? "1 Wanderung" : `${n} Wanderungen`} im Wanderjahr?`
        : "Wirklich löschen?";
      return;
    }
    if (id) {
      if (!deleteOwnRoute(id)) {
        showToast("Löschen nicht möglich.");
        return;
      }
      // its hikes go with it (they cannot be shown without the route)
      if (getState().user[id]) {
        const user = { ...getState().user };
        delete user[id];
        setState({ user });
      }
    }
    showToast("Route gelöscht.");
    close();
  }
}

const r1 = (v: number, k = 1e6) => Math.round(v * k) / k;

function toOwnRoute(): OwnRoute | null {
  const name =
    contentEl.querySelector<HTMLInputElement>("#own-name")?.value.trim() || "Eigene Route";
  if (S.stored) return { ...S.stored, name };
  const w = currentWalk();
  if (!w || !S.a || !S.b) return null;
  const prof = profileOf(w.coords);
  const f = figuresOf(prof);
  const pt = (p: Pt) => ({ name: p.name, lon: r1(p.snap.lon), lat: r1(p.snap.lat) });
  return {
    id: S.savedId ?? newOwnId(),
    name,
    created: new Date().toISOString(),
    a: pt(S.a),
    b: pt(S.b),
    mode: w.mode,
    c: w.mode === "other" && S.c ? pt(S.c) : undefined,
    avoidAlpine: S.avoidAlpine,
    walked: w.coords.map((c) => [r1(c[0]), r1(c[1]), Math.round(c[2] * 10) / 10]),
    drawn: w.drawn.map((d) => ({ cat: d.cat, coords: d.coords.map((c) => [r1(c[0]), r1(c[1])]) })),
    bKm: Math.round(w.bKm * 1000) / 1000,
    km: Math.round(f.km * 100) / 100,
    minutes: Math.round(f.minutes),
    up: Math.round(f.up),
    down: Math.round(f.down),
    high: Math.round(f.high),
    catKm: {
      wanderweg: Math.round(w.catKm.wanderweg * 100) / 100,
      bergwanderweg: Math.round(w.catKm.bergwanderweg * 100) / 100,
      alpinwanderweg: Math.round(w.catKm.alpinwanderweg * 100) / 100,
    },
    network: "swissTLM3D Wanderwege 2026-07-28",
  };
}

function save(): void {
  const r = toOwnRoute();
  if (!r) return;
  if (!saveOwnRoute(r)) {
    showToast("Speichern nicht möglich (Speicher voll?).");
    return;
  }
  S.savedId = r.id;
  S.savedName = r.name;
  if (S.stored) S.stored = r;
  showToast(`«${r.name}» in «Meine Routen» gespeichert.`);
  render();
}

/* ------------------------------------------------------------------ context menu */

function wireContextMenu(map: MlMap): void {
  let popup: maplibregl.Popup | null = null;
  const show = (lngLat: maplibregl.LngLat) => {
    popup?.remove();
    const el = document.createElement("div");
    el.className = "own-ctx";
    el.innerHTML = `<button type="button" class="btn" data-ctx="to">Wege hierher</button>
      <button type="button" class="btn" data-ctx="from">Route von hier</button>`;
    popup = new maplibregl.Popup({ closeButton: true, offset: 8, className: "own-ctx-popup" })
      .setLngLat(lngLat)
      .setDOMContent(el)
      .addTo(map);
    el.addEventListener("click", (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>("[data-ctx]")?.dataset.ctx;
      if (!c) return;
      popup?.remove();
      if (ownMode.active) reset();
      open(c === "to" ? "target" : "start");
      void onMapPoint(lngLat.lng, lngLat.lat);
    });
  };
  map.on("contextmenu", (e) => {
    e.preventDefault();
    show(e.lngLat);
  });
  // long press on touch screens
  let timer = 0;
  map.on("touchstart", (e) => {
    if (e.points.length !== 1) return;
    const at = e.lngLat;
    timer = window.setTimeout(() => show(at), 600);
  });
  for (const ev of ["touchend", "touchmove", "touchcancel"] as const)
    map.on(ev, () => window.clearTimeout(timer));
}
