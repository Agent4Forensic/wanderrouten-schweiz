/**
 * "Eigene Route": plan a hike on the signposted network (swissTLM3D) – DECISIONS.md 70, 82, 93.
 *
 * One list of points: Start, Zwischenpunkte, Ziel (or back to the Start: Rundweg / gleicher Weg
 * zurück). Points by search or map click, dragged on the map, moved with ↑/↓, removed with ×.
 * Between two points a section on foot (A* on the network) or with a mountain railway from station
 * X to station Y (OSM lifts, rides.ts) – drawn as a ride, not counted in walking time and
 * ascent, but in the day plan. With lifts near the route the planner offers variants (alles zu
 * Fuss / hinauf / hinunter / beides mit Bahn). Only a Ziel set: "Wege hierher" as suggestion.
 * The whole day with getting there (car park in the valley or bus/train) is in dayui.ts.
 *
 * Nothing is guessed: points farther than SNAP_MAX_M from a trail are refused, unconnected points
 * give a message and no line; lift times only from the timetable or OSM.
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import { call, lastTiming, warmUp } from "./client";
import type { Leg, Piece, SnapPoint } from "./graph";
import { drawOnce, ACCESS_TYPES } from "./graph";
import type { WayOption } from "./options";
import { catKmOf, CAT_FACTOR } from "./options";
import {
  figuresOf,
  joinProfiles,
  profileOf,
  steepest,
  type Coord3,
  type Figures,
  type SimpleProfile,
} from "./stats";
import { KIND_LABEL, parseCoordinates, type Target } from "./search";
import { CATEGORY_KEYS, CAT_MASK, CAT_UNSIGNED, FLAG_KLETTER } from "./graphcodec";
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
  setPoints,
  setRides,
  setRoute,
  CAT_COLOR,
  type MapPoint,
} from "./maplayer";
import { ownMode } from "./mode";
import { buildOwnGpx, fileName } from "./export";
import {
  emptyPlan,
  endsAtStart,
  filled,
  hasRide,
  insertRide,
  insertVia,
  lastIndex,
  legKey,
  movePoint,
  newPointId,
  nextSlot,
  pickVariantRides,
  planFromStored,
  removePoint,
  sections,
  setEnd,
  setPoint,
  setSectionMode,
  sumFigures,
  variantPlans,
  walkOnly,
  walkRanges,
  storedFigures,
  VARIANT_LABEL,
  VARIANT_NEAR_M,
  type EndMode,
  type Plan,
  type PlanPoint,
  type Section,
  type StoredLeg,
  type VariantKey,
  type WalkFigures,
} from "./plan";
import {
  reverseRide,
  rideById,
  rideLine,
  rideNet,
  ridesBetween,
  ridesForList,
  ridesFrom,
  ridesStartingNear,
  stationsNear,
  type Ride,
  type RideNet,
} from "./rides";
import { LIFT_KIND_LABEL } from "../logic/lifts";
import { loadLifts, loadStops } from "../data/load";
import {
  ACCESS_LABEL as CONN_LABEL,
  ACCESS_M,
  accessLevel,
  addSteepness,
  bestIndex,
  bestReasons,
  scoreVariant,
  steepness,
  type Access,
  type Score,
  type Steepness,
} from "./best";
import { indexStops, MAJOR_MODES, stopLines, stopsNear, type StopIndex } from "../logic/stops";
import { liftAtPoint } from "../map/lifts";
import { openPeak, peakAt, startLookAround, type PeakHit } from "../map/peakphoto";
import { PHOTOS_SHOWN } from "../logic/photos";
import { hasSummitCross } from "../data/summitcross";
import { CROSS_TEXT } from "../logic/summitcross";
import { mountDay, type DayContext } from "./dayui";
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
import { loadWayBand } from "../ui/routeband";
import { cumulativeMinutes } from "../logic/hikingtime";
import { downloadText } from "../logic/gpx";
import { escapeHtml, fmtDuration, fmtKm, fmtM } from "../ui/format";
import { openPhoneDialogFor } from "../ui/phone";
import { openHikeDialog } from "../ui/hikelog-form";
import { showToast } from "../ui/toast";
import { simulateOwnRoute, startFigure } from "../ui/simulator";

export const SNAP_MAX_M = 150;
/** a lift station may lie a bit farther from the network (station building, square) */
export const STATION_SNAP_M = 300;
/** "Bahn" for a section: stations at most this far from the two points */
export const RIDE_PICK_M = 1000;

const ACCESS_LABEL: Record<(typeof ACCESS_TYPES)[number], string> = {
  bahn: "Bahn",
  bus: "Bus",
  bergbahn: "Bergbahn",
  schiff: "Schiff",
  parkplatz: "Parkplatz",
};
const CAT_LABEL = ["Wanderweg", "Bergwanderweg", "Alpinwanderweg", "nicht signalisiert"];
const CAT_KEYS = CATEGORY_KEYS;
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const esc = escapeHtml;

/* ------------------------------------------------------------------ state */

type SecResult =
  | { kind: "walk"; leg: Leg; prof: SimpleProfile; fig: Figures }
  | { kind: "ride"; ride: Ride; lines: [number, number][][] }
  | { kind: "error"; message: string };

interface VariantView {
  key: VariantKey;
  plan: Plan;
  sig: string;
  fig: WalkFigures | null;
  rides: Ride[];
  error: string | null;
  steep: Steepness | null;
  start: Access;
  end: Access;
  score: Score | null;
}

const S = {
  plan: emptyPlan(),
  /** row whose point the next search result / map click sets (null: next empty slot or Zwischenpunkt) */
  active: null as number | null,
  results: [] as SecResult[],
  /** section index → ride choice offered (several rides between two points) */
  rideChoice: null as { gap: number; rides: Ride[] } | null,
  options: null as WayOption[] | null,
  hl: null as number | null,
  variants: null as VariantView[] | null,
  variantsBusy: false,
  /** index of the recommended variant in `variants` (-1: none) and why */
  bestVariant: -1,
  bestWhy: [] as string[],
  /** take the best variant automatically (off once Jan picks another one himself) */
  autoBest: true,
  /** variants to show again after taking one (no second computation for the same hike) */
  keepVariants: null as { list: VariantView[]; best: number; why: string[] } | null,
  avoidAlpine: true,
  avoidHard: false,
  avoidRoads: false,
  /** switch "Nicht signalisierte Wege im Planer" (Nr. 108), on by default */
  useUnsigned: true,
  msg: null as string | null,
  busy: false,
  savedId: null as string | null,
  savedName: "",
  /** viewing a stored route as saved (no recomputation until "Bearbeiten") */
  stored: null as OwnRoute | null,
  token: 0,
};

let mapRef: MlMap;
let viewEl: HTMLElement;
let listViewEl: HTMLElement;
let entryEl: HTMLElement;
let pointsEl: HTMLElement;
let contentEl: HTMLElement;
let qList: HTMLUListElement;
let chart: ProfileChart | null = null;
let chartProfile: SimpleProfile | null = null;
let results: Target[] = [];
let activeIdx = -1;
let searchRow: number | null = null;
let net: RideNet | null = null;
let netReady: Promise<RideNet | null> | null = null;

const lonlat = (c: Coord3): [number, number] => [c[0], c[1]];

function rides(): Promise<RideNet | null> {
  netReady ??= loadLifts()
    .then((d) => (net = d ? rideNet(d) : null))
    .catch(() => null);
  return netReady;
}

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
      <p class="own-lead">Start, Ziel und Zwischenpunkte setzen – suchen oder in die Karte klicken, Punkte auf der Karte ziehen. Abschnitte zu Fuss (signalisiertes Wanderwegnetz swissTLM3D, wenn nötig auch nicht signalisierte Wege aus OpenStreetMap und swissTLM3D – mit Warnung; Schalter unter „Vorlieben“) oder mit der Bahn.</p>
      <div class="own-points" role="group" aria-label="Punkte der Route"></div>
      <ul id="own-q-list" class="own-q-list" role="listbox" aria-label="Treffer" hidden></ul>
      <details class="own-prefs-box">
        <summary>Vorlieben</summary>
        <div class="own-prefs" role="group" aria-label="Vorlieben">
          <label class="own-alpine"><input type="checkbox" checked /> Alpinwanderwege meiden (nur wenn es keinen anderen Weg gibt)</label>
          <label class="own-pref"><input type="checkbox" data-pref="avoidHard" /> Hartbelag meiden</label>
          <label class="own-pref"><input type="checkbox" data-pref="avoidRoads" /> Fahrwege und Strassen meiden</label>
          <label class="own-pref own-pref-unsigned"><input type="checkbox" checked /> Nicht signalisierte Wege im Planer (OpenStreetMap, swissTLM3D – mit Warnung)</label>
          <p class="own-small own-pref-note">Gemiedene Wegstücke zählen ${String(PREF_FACTOR).replace(".", ",")}-fach (swissTLM3D Wegart und Belag) – nie verboten, sonst gäbe es oft keine Route.</p>
        </div>
      </details>
      <div class="own-content" aria-live="polite"></div>
    </div>`;
  pointsEl = view.querySelector(".own-points")!;
  contentEl = view.querySelector(".own-content")!;
  qList = view.querySelector("#own-q-list")!;
  view.querySelector(".own-back")!.addEventListener("click", () => close());
  const alp = view.querySelector<HTMLInputElement>(".own-alpine input")!;
  alp.addEventListener("change", () => {
    S.avoidAlpine = alp.checked;
    void recompute();
  });
  const uns = view.querySelector<HTMLInputElement>(".own-pref-unsigned input")!;
  uns.addEventListener("change", () => void setUseUnsigned(uns.checked));
  view.querySelectorAll<HTMLInputElement>("[data-pref]").forEach((inp) =>
    inp.addEventListener("change", () => {
      if (inp.dataset.pref === "avoidHard") S.avoidHard = inp.checked;
      else S.avoidRoads = inp.checked;
      void recompute();
    }),
  );
  wirePoints();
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
    if (S.options) {
      const f = map.queryRenderedFeatures(e.point, { layers: ["own-alt-hit"] })[0];
      if (f) {
        void pickOption(Number(f.properties.i));
        return;
      }
    }
    // a named peak: Ziel/Zwischenpunkt there or its window as in the catalogue (Nr. 114)
    const peak = peakAt(e.point);
    if (peak) {
      peakPopup(peak);
      return;
    }
    if (S.stored) return; // saved route: "Bearbeiten" first
    const lift = liftAtPoint(e.point);
    if (lift) {
      void liftPopup(lift.id, lift.si, e.lngLat);
      return;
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

function savedFigs(r: OwnRoute): string {
  const end =
    r.v === 2
      ? r.end === "loop"
        ? " · Rundweg"
        : r.end === "back"
          ? " · hin und zurück"
          : ""
      : r.mode === "back"
        ? " · hin und zurück"
        : "";
  const lifts = r.legs?.filter((l) => l.mode === "lift").length ?? 0;
  // figures from the stored walk with the current rule (Nr. 109/111), not the stored ones
  const f = storedFigures(r) ?? r;
  return `${fmtKm(f.km)} · ${fmtDuration(f.minutes / 60)} · ↑ ${fmtM(f.up)}${end}${lifts ? ` · ${lifts === 1 ? "1 Bahn" : `${lifts} Bahnen`}` : ""}${hikeCount(r.id) ? ` · ${timesWalked(hikeCount(r.id))}` : ""}`;
}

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
          (r) => `<li><button type="button" class="own-saved-item" data-own="${esc(r.id)}">
            <span class="own-saved-name">${esc(r.name)}</span>
            <span class="own-saved-figs">${savedFigs(r)}</span></button></li>`,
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
    plan: emptyPlan(),
    active: null,
    results: [],
    rideChoice: null,
    options: null,
    hl: null,
    variants: null,
    variantsBusy: false,
    bestVariant: -1,
    bestWhy: [],
    autoBest: true,
    keepVariants: null,
    msg: null,
    busy: false,
    savedId: null,
    savedName: "",
    stored: null,
  });
  destroyChart();
  clearOwn();
}

/** Open the planner. `focus`: which row gets the cursor (default: Start). */
export function open(focus: number | null = 0): void {
  warmUp();
  void rides();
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
  S.active = focus;
  render();
  viewEl.closest(".panel")?.scrollTo({ top: 0 });
  if (focus != null) focusRow(focus);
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
  open(null);
  S.stored = r;
  S.savedId = r.id;
  S.savedName = r.name;
  S.avoidAlpine = r.avoidAlpine;
  S.plan = planFromStored(r, () => true);
  render();
  fitTo(r.walked.map(lonlat));
}

/** saved route → editable plan (recomputed on the current network and lift data) */
async function editStored(): Promise<void> {
  const r = S.stored;
  if (!r) return;
  const n = await rides();
  S.stored = null;
  S.plan = planFromStored(r, (id) => !!n && !!rideById(n, id));
  await recompute(true);
}

/* ------------------------------------------------------------------ point list */

function rowLabel(p: Plan, i: number): string {
  if (i === 0) return "Start";
  if (!endsAtStart(p) && i === lastIndex(p)) return "Ziel";
  if (p.end === "back" && i === lastIndex(p)) return "Umkehrpunkt";
  return "Zwischenpunkt";
}

/** pin letters A, B, C … by row (an empty Start row keeps its A) */
function letters(p: Plan): Map<number, string> {
  const m = new Map<number, string>();
  p.points.forEach((_, i) => m.set(i, String.fromCharCode(65 + (i % 26))));
  return m;
}

function pinKind(p: Plan, i: number): MapPoint["kind"] {
  const x = p.points[i];
  if (i === 0) return "start";
  if (!endsAtStart(p) && i === lastIndex(p)) return "end";
  return x?.ride ? "station" : "via";
}

function secText(r: SecResult | undefined, s: Section): string {
  if (!r) return S.busy ? "wird berechnet …" : "";
  if (r.kind === "error") return `<span class="own-sec-err">${esc(r.message)}</span>`;
  if (r.kind === "walk")
    return `${fmtDuration(r.fig.minutes / 60)} · ${fmtKm(r.fig.km)} · ↑ ${fmtM(r.fig.up)} ↓ ${fmtM(r.fig.down)}`;
  const rd = r.ride;
  const time =
    rd.minutes != null
      ? `Fahrzeit laut OSM ${nf0.format(rd.minutes)} min`
      : "Fahrzeit nicht erfasst";
  void s;
  return `<strong>${esc(rd.name)}</strong> · ${esc(rd.from.name)} → ${esc(rd.to.name)}${rd.via.length ? ` <span class="muted">(über ${esc(rd.via.join(", "))})</span>` : ""} · ${time}${rd.rise != null ? ` · ${rd.rise > 0 ? "↑" : "↓"} ${fmtM(Math.abs(rd.rise))}` : ""}`;
}

function sectionRow(gap: number, s: Section): string {
  const r = S.results[gap];
  const lift = s.spec.mode === "lift";
  const choice =
    S.rideChoice?.gap === gap
      ? `<div class="own-ride-choice" role="group" aria-label="Bahn wählen">${S.rideChoice.rides
          .map(
            (rd, k) =>
              `<button type="button" class="btn own-ride-pick" data-ride-pick="${k}">${esc(rd.name)}: ${esc(rd.from.name)} → ${esc(rd.to.name)}</button>`,
          )
          .join(
            "",
          )}<button type="button" class="btn btn-link own-link" data-ride-cancel>abbrechen</button></div>`
      : "";
  return `<li class="own-sec ${lift ? "is-ride" : "is-walk"}" data-gap="${gap}">
    <span class="own-sec-line" aria-hidden="true"></span>
    <div class="own-sec-body">
      <div class="own-seg own-sec-mode" role="radiogroup" aria-label="Abschnitt ${gap + 1}: zu Fuss oder mit Bahn">
        <button type="button" role="radio" aria-checked="${!lift}" data-mode="walk" data-gap="${gap}">zu Fuss</button>
        <button type="button" role="radio" aria-checked="${lift}" data-mode="lift" data-gap="${gap}">mit Bahn</button>
      </div>
      <span class="own-sec-text">${secText(r, s)}</span>
      ${choice}
    </div></li>`;
}

function pointRow(p: Plan, i: number, letter: string | undefined): string {
  const x = p.points[i];
  const label = rowLabel(p, i);
  const n = p.points.length;
  const id = `own-pt-${i}`;
  const ph =
    i === 0
      ? "Start: Ort, Haltestelle, Bergbahn, Gipfel … oder Klick in die Karte"
      : label === "Ziel"
        ? "Ziel: Gipfel, Hütte, See … oder Klick in die Karte"
        : "Zwischenpunkt suchen oder Klick in die Karte";
  const canUp = i > 0;
  const canDown = i < n - 1;
  return `<li class="own-row${S.active === i ? " is-active" : ""}${x?.ride ? " is-station" : ""}" data-row="${i}">
    <span class="own-pin own-pin-${pinKind(p, i)} own-row-pin" aria-hidden="true">${letter ?? "·"}</span>
    <div class="own-row-main">
      <label class="own-row-label" for="${id}">${label}${x?.ride ? ` <span class="muted">· Station</span>` : ""}</label>
      <div class="own-q-wrap">
        <input id="${id}" class="own-q" type="search" autocomplete="off" spellcheck="false" role="combobox"
          aria-expanded="false" aria-controls="own-q-list" aria-autocomplete="list" data-row="${i}"
          value="${esc(x?.name ?? "")}" placeholder="${esc(ph)}" />
      </div>
      ${x?.note ? `<span class="own-pt-note">${esc(x.note)}</span>` : ""}
    </div>
    <div class="own-row-tools">
      <button type="button" class="own-tool" data-up="${i}" aria-label="${label} nach oben" title="Nach oben"${canUp ? "" : " disabled"}>↑</button>
      <button type="button" class="own-tool" data-down="${i}" aria-label="${label} nach unten" title="Nach unten"${canDown ? "" : " disabled"}>↓</button>
      <button type="button" class="own-tool" data-del="${i}" aria-label="${label} entfernen" title="Entfernen"${x || n > 2 ? "" : " disabled"}>×</button>
    </div></li>`;
}

function renderPoints(): void {
  const p = S.plan;
  // keep what is being typed
  const focused = document.activeElement as HTMLInputElement | null;
  const typing =
    focused?.classList.contains("own-q") && pointsEl.contains(focused)
      ? { row: Number(focused.dataset.row), value: focused.value, sel: focused.selectionStart }
      : null;
  if (qList.parentElement !== viewEl.querySelector(".own-body"))
    viewEl.querySelector(".own-body")!.append(qList);
  if (S.stored) {
    pointsEl.innerHTML = "";
    pointsEl.hidden = true;
    return;
  }
  pointsEl.hidden = false;
  const lt = letters(p);
  const secs = sections({ ...p, end: p.end === "back" ? "point" : p.end });
  const rows: string[] = [];
  for (let i = 0; i < p.points.length; i++) {
    rows.push(pointRow(p, i, lt.get(i)));
    const a = p.points[i];
    const b = p.points.slice(i + 1).find(Boolean);
    if (!a || !b) continue;
    // the section from this point to the next set one
    const k = secs.findIndex((s) => s.a === a && s.b === b);
    if (k >= 0) rows.push(sectionRow(k, secs[k]));
  }
  if (p.end === "loop" && secs.length >= 2) {
    const k = secs.length - 1;
    rows.push(sectionRow(k, secs[k]));
    rows.push(
      `<li class="own-row own-row-end"><span class="own-pin own-pin-start own-row-pin" aria-hidden="true">A</span><div class="own-row-main"><span class="own-row-label">Ziel</span><span>= Start (Rundweg)</span></div></li>`,
    );
  }
  if (p.end === "back" && secs.length >= 1)
    rows.push(
      `<li class="own-row own-row-end"><span class="own-pin own-pin-start own-row-pin" aria-hidden="true">A</span><div class="own-row-main"><span class="own-row-label">Ziel</span><span>= Start, auf gleichem Weg zurück${hasRide(p) ? " (auch die Bahnen)" : ""}</span></div></li>`,
    );
  const end = (v: EndMode, label: string) =>
    `<button type="button" role="radio" aria-checked="${p.end === v}" data-end="${v}">${label}</button>`;
  pointsEl.innerHTML = `<ol class="own-list">${rows.join("")}</ol>
    <div class="own-list-tools">
      <button type="button" class="btn own-add-via">+ Zwischenpunkt</button>
      <div class="own-seg own-end" role="radiogroup" aria-label="Ende der Route">
        ${end("point", "Ende am Ziel")}${end("loop", "Rundweg zum Start")}${end("back", "Gleicher Weg zurück")}
      </div>
    </div>
    <p class="own-q-hint">Klick in die Karte setzt ${S.active != null ? `«${rowLabel(p, S.active)}»` : nextSlot(p).kind === "set" ? `«${rowLabel(p, (nextSlot(p) as { i: number }).i)}»` : "einen Zwischenpunkt (dort, wo er den Weg am wenigsten verlängert)"}. Klick auf eine Bahn in der Karte: Fahrt einfügen.</p>`;
  if (typing) {
    const inp = pointsEl.querySelector<HTMLInputElement>(`input[data-row="${typing.row}"]`);
    if (inp) {
      inp.value = typing.value;
      inp.focus();
      if (typing.sel != null) inp.setSelectionRange(typing.sel, typing.sel);
      const wrap = inp.closest(".own-q-wrap");
      if (!qList.hidden && wrap) wrap.append(qList);
    }
  }
}

function focusRow(i: number): void {
  const inp = pointsEl.querySelector<HTMLInputElement>(`input[data-row="${i}"]`);
  inp?.focus();
  inp?.select();
}

function wirePoints(): void {
  let timer = 0;
  let q = 0;
  pointsEl.addEventListener("focusin", (e) => {
    const inp = (e.target as HTMLElement).closest<HTMLInputElement>("input.own-q");
    if (!inp) return;
    const i = Number(inp.dataset.row);
    if (S.active !== i) {
      S.active = i;
      pointsEl
        .querySelectorAll(".own-row")
        .forEach((r) =>
          r.classList.toggle("is-active", (r as HTMLElement).dataset.row === String(i)),
        );
    }
  });
  pointsEl.addEventListener("input", (e) => {
    const inp = e.target as HTMLInputElement;
    if (!inp.classList.contains("own-q")) return;
    window.clearTimeout(timer);
    const text = inp.value.trim();
    searchRow = Number(inp.dataset.row);
    if (text.length < 2) {
      showResults([], inp);
      return;
    }
    timer = window.setTimeout(async () => {
      const my = ++q;
      const c = mapRef.getCenter();
      try {
        const res = await call({ type: "search", query: text, center: [c.lng, c.lat], limit: 10 });
        if (my === q) showResults(res, inp);
      } catch {
        showToast("Suche konnte nicht geladen werden.");
      }
    }, 90);
  });
  pointsEl.addEventListener("keydown", (e) => {
    const inp = e.target as HTMLInputElement;
    if (!inp.classList?.contains("own-q")) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      syncActive(inp);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const coord = parseCoordinates(inp.value);
      const row = Number(inp.dataset.row);
      if (coord && !results.length) {
        showResults([], inp);
        void onMapPoint(coord[0], coord[1], `Koordinate ${inp.value.trim()}`, undefined, row);
        return;
      }
      const t = results[activeIdx >= 0 ? activeIdx : 0];
      if (t) chooseTarget(t, row);
    } else if (e.key === "Escape" && !qList.hidden) {
      e.preventDefault();
      showResults([], inp);
    }
  });
  pointsEl.addEventListener(
    "blur",
    (e) => {
      const inp = e.target as HTMLInputElement;
      if (!inp.classList?.contains("own-q")) return;
      window.setTimeout(() => {
        if (document.activeElement !== inp) showResults([], inp);
        // typed text not taken: show the point's name again
        const i = Number(inp.dataset.row);
        if (
          document.activeElement !== inp &&
          S.plan.points[i] &&
          inp.value !== S.plan.points[i]!.name
        )
          inp.value = S.plan.points[i]!.name;
      }, 160);
    },
    true,
  );
  qList.addEventListener("mousedown", (e) => e.preventDefault());
  qList.addEventListener("click", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (li && searchRow != null) chooseTarget(results[Number(li.dataset.i)], searchRow);
  });
  pointsEl.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const b = t.closest<HTMLElement>("button");
    if (!b) return;
    if (b.dataset.up) return edit(movePoint(S.plan, Number(b.dataset.up), -1));
    if (b.dataset.down) return edit(movePoint(S.plan, Number(b.dataset.down), 1));
    if (b.dataset.del) {
      const i = Number(b.dataset.del);
      S.active = null;
      return edit(removePoint(S.plan, i));
    }
    if (b.dataset.end) return edit(setEnd(S.plan, b.dataset.end as EndMode));
    if (b.classList.contains("own-add-via")) {
      const points = [...S.plan.points];
      const at = endsAtStart(S.plan) ? points.length : points.length - 1;
      points.splice(at, 0, null);
      S.plan = { ...S.plan, points };
      S.active = at;
      renderPoints();
      focusRow(at);
      return;
    }
    if (b.dataset.mode) {
      const gap = Number(b.dataset.gap);
      if (b.dataset.mode === "walk") {
        S.rideChoice = null;
        return edit(setSectionMode(S.plan, gap, null));
      }
      void chooseRideFor(gap);
      return;
    }
    if (b.dataset.ridePick && S.rideChoice) {
      const r = S.rideChoice.rides[Number(b.dataset.ridePick)];
      const gap = S.rideChoice.gap;
      S.rideChoice = null;
      return edit(setSectionMode(S.plan, gap, r));
    }
    if (b.hasAttribute("data-ride-cancel")) {
      S.rideChoice = null;
      renderPoints();
    }
  });
  // radio groups: arrow keys move between options
  pointsEl.addEventListener("keydown", (e) => {
    const b = e.target as HTMLElement;
    if (b.getAttribute?.("role") !== "radio") return;
    const k =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!k) return;
    e.preventDefault();
    const all = [...b.parentElement!.querySelectorAll<HTMLElement>("[role=radio]")];
    const n = all[(all.indexOf(b) + k + all.length) % all.length];
    n.click();
    window.setTimeout(() => {
      const sel = n.dataset.end
        ? `[data-end="${n.dataset.end}"]`
        : `[data-mode="${n.dataset.mode}"][data-gap="${n.dataset.gap}"]`;
      pointsEl.querySelector<HTMLElement>(sel)?.focus();
    }, 0);
  });
}

function showResults(list: Target[], typed: HTMLInputElement): void {
  // the list may have been re-rendered while the search ran: use the live input of that row
  const inp =
    pointsEl.querySelector<HTMLInputElement>(`input[data-row="${typed.dataset.row}"]`) ?? typed;
  results = list;
  activeIdx = list.length ? 0 : -1;
  const coord = parseCoordinates(inp.value);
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
        <span class="own-q-name">${esc(t.name)}</span><span class="own-q-sub">${esc(sub)}</span>${warn}</li>`;
    })
    .join("");
  if (!list.length && coord)
    qList.innerHTML = `<li role="option" class="own-q-coord" aria-selected="true">Koordinate übernehmen (Enter)</li>`;
  const show = list.length > 0 || !!coord;
  // the list sits right under the row being typed in
  const wrap = inp.closest(".own-q-wrap");
  if (show && wrap && qList.parentElement !== wrap) wrap.append(qList);
  qList.hidden = !show;
  inp.setAttribute("aria-expanded", String(show));
  syncActive(inp);
}

function syncActive(inp: HTMLInputElement): void {
  qList.querySelectorAll<HTMLElement>("[data-i]").forEach((li) => {
    li.setAttribute("aria-selected", String(Number(li.dataset.i) === activeIdx));
  });
  if (activeIdx >= 0) {
    inp.setAttribute("aria-activedescendant", `own-q-${activeIdx}`);
    qList.querySelector(`#own-q-${activeIdx}`)?.scrollIntoView({ block: "nearest" });
  } else inp.removeAttribute("aria-activedescendant");
}

function chooseTarget(t: Target, row: number): void {
  const inp = pointsEl.querySelector<HTMLInputElement>(`input[data-row="${row}"]`);
  if (inp) showResults([], inp);
  const label = `${t.name}${t.z != null ? ` (${nf0.format(t.z)} m)` : ""}`;
  if (!t.snap) {
    S.msg = `«${t.name}» liegt ${t.networkM < 0 ? "mehr als 2 km" : fmtM(t.networkM)} vom nächsten erfassten Weg (signalisiert oder OpenStreetMap) entfernt. Dorthin wird keine Route geplant – hier ist kein Weg erfasst.`;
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
  void onMapPoint(t.snap[0], t.snap[1], label, note, row);
}

/* ------------------------------------------------------------------ points from map/search */

async function snapAt(lon: number, lat: number, maxM = SNAP_MAX_M): Promise<SnapPoint | null> {
  try {
    return await call({ type: "snap", lon, lat, maxM, signedOnly: !S.useUnsigned });
  } catch {
    showToast("Wegnetz konnte nicht geladen werden.");
    return null;
  }
}

/** Put a point (map click, search, drag): into `row`, the active row, the next empty slot or as Zwischenpunkt. */
async function onMapPoint(
  lon: number,
  lat: number,
  name?: string,
  note?: string,
  row: number | null = S.active,
  keepId?: string,
): Promise<void> {
  if (S.stored) return;
  const my = ++S.token;
  const snap = await snapAt(lon, lat);
  if (my !== S.token) return;
  if (!snap) {
    S.msg = S.useUnsigned
      ? `Hier ist im Umkreis von ${SNAP_MAX_M} m kein erfasster Weg (swissTLM3D, OpenStreetMap). Routen werden nur auf erfassten Wegen geplant – bitte näher an einem Weg wählen.`
      : `Hier ist im Umkreis von ${SNAP_MAX_M} m kein signalisierter Wanderweg. Nicht signalisierte Wege sind unter „Vorlieben“ ausgeschaltet.`;
    render();
    return;
  }
  S.msg = null;
  const pt: PlanPoint = {
    id: keepId ?? newPointId(),
    name: name ?? `Punkt auf ${nf0.format(snap.z)} m`,
    lon: snap.lon,
    lat: snap.lat,
    z: snap.z,
    snap,
    note: [
      note,
      snap.dist >= 5 ? `${nf0.format(snap.dist)} m vom gewählten Punkt auf den Weg gesetzt` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
  let plan: Plan;
  if (row != null && row < S.plan.points.length) plan = setPoint(S.plan, row, pt);
  else {
    const slot = nextSlot(S.plan);
    plan = slot.kind === "set" ? setPoint(S.plan, slot.i, pt) : insertVia(S.plan, pt);
  }
  S.active = null;
  await edit(plan, true);
  // next empty row gets the cursor (Start set → Ziel)
  const slot = nextSlot(S.plan);
  if (slot.kind === "set" && !S.options) focusRow(slot.i);
}

/** a point dragged on the map */
function onDrag(key: string, lon: number, lat: number): void {
  const i = S.plan.points.findIndex((x) => x?.id === key);
  if (i < 0) return;
  const old = S.plan.points[i]!;
  // a dragged station is an ordinary point now (its ride goes)
  void onMapPoint(lon, lat, undefined, undefined, i, old.ride ? undefined : old.id);
}

/* ------------------------------------------------------------------ rides */

async function chooseRideFor(gap: number): Promise<void> {
  const n = await rides();
  const secs = sections({ ...S.plan, end: S.plan.end === "back" ? "point" : S.plan.end });
  const s = secs[gap];
  if (!n || !s) {
    if (!n) showToast("Bahndaten konnten nicht geladen werden.");
    return;
  }
  const list = ridesBetween(n, s.a, s.b, RIDE_PICK_M).slice(0, 6);
  if (!list.length) {
    S.msg = `Keine Bahn verbindet «${s.a.name}» und «${s.b.name}» (Stationen höchstens ${fmtM(RIDE_PICK_M)} von beiden Punkten, Bergbahnen aus OpenStreetMap). Eine Bahn in der Karte anklicken oder unten bei «Bahnen in der Nähe» einfügen.`;
    render();
    return;
  }
  if (list.length === 1) return edit(setSectionMode(S.plan, gap, list[0]));
  S.rideChoice = { gap, rides: list };
  renderPoints();
  pointsEl.querySelector<HTMLElement>("[data-ride-pick]")?.focus();
}

/** click on a lift in the map: offer the rides on it (both directions, whole line) */
async function liftPopup(liftId: string, si: number | null, at: maplibregl.LngLat): Promise<void> {
  const n = await rides();
  if (!n) return;
  const l = n.lifts.get(liftId);
  if (!l) return;
  const starts = si != null ? [si] : l.st.map((_, i) => i);
  const all = starts.flatMap((i) => ridesFrom(n, liftId, i));
  // per start station the longest ride in each direction, plus this lift alone
  const pick = new Map<string, Ride>();
  for (const r of all) {
    const dir = Math.sign(r.rise ?? 0);
    const k = `${r.from.lon},${r.from.lat}:${dir}`;
    const prev = pick.get(k);
    if (!prev || Math.abs(r.rise ?? 0) > Math.abs(prev.rise ?? 0)) pick.set(k, r);
    if (r.sections.length === 1) pick.set(`${k}:one:${r.to.lon}`, r);
  }
  const list = [...pick.values()].slice(0, 6);
  const el = document.createElement("div");
  el.className = "own-ctx own-lift-ctx";
  el.innerHTML = `<p class="own-ctx-h"><strong>${esc(l.n ?? LIFT_KIND_LABEL[l.k])}</strong> <span class="muted">${esc(LIFT_KIND_LABEL[l.k])}</span></p>
    ${list.map((r, k) => `<button type="button" class="btn" data-ride="${k}">${esc(r.from.name)} → ${esc(r.to.name)}${r.sections.length > 1 ? ` <span class="muted">(${r.sections.length} Sektionen)</span>` : ""}</button>`).join("")}
    <p class="own-small">Fahrt in die Route einfügen (OpenStreetMap).</p>`;
  const popup = new maplibregl.Popup({ closeButton: true, offset: 8, className: "own-ctx-popup" })
    .setLngLat(at)
    .setDOMContent(el)
    .addTo(mapRef);
  el.querySelector<HTMLElement>("button")?.focus();
  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ride]");
    if (!b) return;
    popup.remove();
    void edit(insertRide(S.plan, list[Number(b.dataset.ride)]), true);
  });
}

/** Put a point as Start, Ziel or Zwischenpunkt (context menu, peak window). */
function placeAs(
  c: "from" | "end" | "via",
  lon: number,
  lat: number,
  name?: string,
  note?: string,
): void {
  if (c === "from") {
    void onMapPoint(lon, lat, name, note, 0);
    return;
  }
  if (c === "end") {
    if (endsAtStart(S.plan)) S.plan = setEnd(S.plan, "point");
    void onMapPoint(lon, lat, name, note, lastIndex(S.plan));
    return;
  }
  S.active = null;
  const slot = nextSlot(S.plan);
  void onMapPoint(lon, lat, name, note, slot.kind === "set" ? slot.i : S.plan.points.length + 1);
}

let peakPop: maplibregl.Popup | null = null;

/**
 * Click on a named peak in the planner (DECISIONS Nr. 114): Start/Ziel/Zwischenpunkt there, plus
 * what the summit window of the catalogue offers (map/peakcross.ts): look around, Gipfelbuch.
 */
function peakPopup(h: PeakHit): void {
  peakPop?.remove();
  const name = h.name ?? "Gipfel";
  const ele = h.ele != null ? `${nf0.format(h.ele)} m` : "";
  const label = ele ? `${name} (${ele})` : name;
  const edit = !S.stored;
  const noStart = !S.plan.points[0];
  const el = document.createElement("div");
  el.className = "own-ctx own-peak-ctx";
  el.innerHTML = `<p class="own-ctx-h"><strong>${esc(name)}</strong>${ele ? ` <span class="muted">${esc(ele)}</span>` : ""}</p>
    <p class="own-small own-peak-cross" hidden></p>
    ${
      edit
        ? `${noStart ? `<button type="button" class="btn" data-peak="from">Start hier</button>` : ""}
      <button type="button" class="btn" data-peak="end">Ziel hier</button>
      ${noStart ? "" : `<button type="button" class="btn" data-peak="via">Zwischenpunkt hier</button>`}`
        : ""
    }
    <button type="button" class="btn" data-peak="look">Hinstellen und umschauen</button>
    ${PHOTOS_SHOWN ? `<button type="button" class="btn" data-peak="photo">Foto</button>` : ""}
    <button type="button" class="btn" data-peak="book">Im Gipfelbuch eintragen</button>
    <p class="own-small">Name und Höhe: swisstopo.${edit ? ` Der Punkt kommt auf den nächsten erfassten Weg (höchstens ${SNAP_MAX_M} m).` : ""}</p>`;
  const cross = el.querySelector<HTMLElement>(".own-peak-cross")!;
  void hasSummitCross(h.lon, h.lat, h.name).then((yes) => {
    cross.textContent = yes ? CROSS_TEXT : "";
    cross.hidden = !yes;
  });
  peakPop = new maplibregl.Popup({ closeButton: true, offset: 10, className: "own-ctx-popup" })
    .setLngLat([h.lon, h.lat])
    .setDOMContent(el)
    .addTo(mapRef);
  el.querySelector<HTMLElement>("button")?.focus();
  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-peak]");
    const c = b?.dataset.peak;
    if (!b || !c) return;
    if (c === "book") {
      void import("../gipfelbuch/quickadd").then((m) =>
        m.openQuickAdd({ name, ele: h.ele, lon: h.lon, lat: h.lat }, b),
      );
      return;
    }
    peakPop?.remove();
    if (c === "look") startLookAround({ lon: h.lon, lat: h.lat, ele: h.ele, name: h.name });
    else if (c === "photo") void openPeak(h);
    else if (c === "from" || c === "end" || c === "via") placeAs(c, h.lon, h.lat, label, "Gipfel");
  });
}

/* ------------------------------------------------------------------ computing */

function routeOpts(): {
  avoidAlpine: boolean;
  avoidHard: boolean;
  avoidRoads: boolean;
  noUnsigned: boolean;
} {
  return {
    avoidAlpine: S.avoidAlpine,
    avoidHard: S.avoidHard,
    avoidRoads: S.avoidRoads,
    noUnsigned: !S.useUnsigned,
  };
}

/** Switch "Nicht signalisierte Wege im Planer": off → points on unsigned ways move to the nearest signed way. */
async function setUseUnsigned(on: boolean): Promise<void> {
  S.useUnsigned = on;
  if (!on && !S.stored) {
    let plan = S.plan;
    for (let i = 0; i < plan.points.length; i++) {
      const p = plan.points[i];
      if (!p?.snap || (p.snap.attr & CAT_MASK) !== CAT_UNSIGNED) continue;
      const snap = await snapAt(p.lon, p.lat);
      if (snap) plan = setPoint(plan, i, { ...p, lon: snap.lon, lat: snap.lat, z: snap.z, snap });
    }
    S.plan = plan;
  }
  await recompute();
}

const legCache = new Map<
  string,
  Promise<{ ok: true; leg: Leg } | { ok: false; message: string }>
>();
const snapKey = (s: SnapPoint) => `${s.edge}:${s.pos.toFixed(1)}`;

function walkLeg(
  a: SnapPoint,
  b: SnapPoint,
): Promise<{ ok: true; leg: Leg } | { ok: false; message: string }> {
  const o = routeOpts();
  const k = `${snapKey(a)}>${snapKey(b)}|${+o.avoidAlpine}${+o.avoidHard}${+o.avoidRoads}${+o.noUnsigned}`;
  let p = legCache.get(k);
  if (!p) {
    p = call({ type: "route", from: a, to: b, opts: o }).then((r) =>
      r.ok ? { ok: true as const, leg: r.leg } : { ok: false as const, message: r.message },
    );
    p.catch(() => legCache.delete(k));
    legCache.set(k, p);
    if (legCache.size > 400) legCache.delete(legCache.keys().next().value!);
  }
  return p;
}

/** snap points without one (stations: wider radius); returns false when one is off the network */
async function ensureSnaps(p: Plan): Promise<void> {
  await Promise.all(
    p.points.map(async (x) => {
      if (!x || x.snap !== undefined) return;
      x.snap = await snapAt(x.lon, x.lat, x.ride ? STATION_SNAP_M : SNAP_MAX_M);
      if (x.snap && x.ride && x.snap.dist >= 20)
        x.note = `Station · ${nf0.format(x.snap.dist)} m bis zum Wanderweg (nicht eingerechnet)`;
    }),
  );
}

const revLeg = (l: Leg): Leg => ({
  pieces: [...l.pieces].reverse().map((p) => ({ ...p, from: p.to, to: p.from })),
  parts: [...l.parts].reverse().map((c) => [...c].reverse()),
  coords: [...l.coords].reverse(),
  cost: l.cost,
  ways: l.ways ? reverseSegs(l.ways) : undefined,
});

/** results of all sections of a plan (walk: A*, ride: lift data) */
async function computeSections(p: Plan, n: RideNet | null): Promise<SecResult[]> {
  await ensureSnaps(p);
  const secs = sections(p);
  const out: SecResult[] = [];
  for (const [k, s] of secs.entries()) {
    if (s.mirror != null) {
      const f = out[s.mirror];
      if (f.kind === "walk") {
        const leg = revLeg(f.leg);
        const prof = profileOf(leg.coords);
        out.push({ kind: "walk", leg, prof, fig: figuresOf(prof) });
      } else if (f.kind === "ride" && n) {
        const ride = reverseRide(n, f.ride);
        out.push({ kind: "ride", ride, lines: rideLine(n, ride) });
      } else out.push(f);
      continue;
    }
    if (s.spec.mode === "lift") {
      const ride = n ? rideById(n, s.spec.ride) : null;
      out.push(
        ride
          ? { kind: "ride", ride, lines: rideLine(n!, ride) }
          : {
              kind: "error",
              message:
                "Bahn nicht mehr in den Bahndaten (OpenStreetMap) – Abschnitt zu Fuss planen.",
            },
      );
      continue;
    }
    if (!s.a.snap || !s.b.snap) {
      const off = !s.a.snap ? s.a : s.b;
      out.push({
        kind: "error",
        message: `«${off.name}» liegt mehr als ${fmtM(off.ride ? STATION_SNAP_M : SNAP_MAX_M)} vom nächsten erfassten Weg entfernt – kein Fussweg geplant.`,
      });
      continue;
    }
    if (s.a.snap.edge === s.b.snap.edge && Math.abs(s.a.snap.pos - s.b.snap.pos) < 1) {
      const c: Coord3 = [s.a.lon, s.a.lat, s.a.snap.z];
      const leg: Leg = { pieces: [], parts: [], coords: [c, c], cost: 0, ways: [] };
      const prof = profileOf(leg.coords);
      out.push({ kind: "walk", leg, prof, fig: figuresOf(prof) });
      continue;
    }
    const r = await walkLeg(s.a.snap, s.b.snap);
    if (!r.ok) out.push({ kind: "error", message: r.message });
    else {
      const prof = profileOf(r.leg.coords);
      out.push({ kind: "walk", leg: r.leg, prof, fig: figuresOf(prof) });
    }
    void k;
  }
  return out;
}

/** apply a plan change and recompute */
async function edit(plan: Plan, fit = false): Promise<void> {
  S.plan = plan;
  S.rideChoice = null;
  await recompute(fit);
}

async function recompute(fit = false): Promise<void> {
  if (S.stored) return;
  const my = ++S.token;
  const p = S.plan;
  S.variants = null;
  // only a Ziel: suggest ways up ("Wege hierher")
  const onlyTarget =
    !p.points[0] &&
    !endsAtStart(p) &&
    !!p.points[lastIndex(p)] &&
    p.points.filter(Boolean).length === 1;
  if (onlyTarget) {
    S.results = [];
    drawPlan();
    await loadOptions(p.points[lastIndex(p)]!);
    return;
  }
  if (S.options) {
    S.options = null;
    setAlternatives([], null);
  }
  const secs = sections(p);
  if (!secs.length) {
    S.results = [];
    S.busy = false;
    drawPlan();
    render();
    return;
  }
  S.busy = true;
  drawPlan();
  render();
  const n = await rides();
  const res = await computeSections(p, n);
  if (my !== S.token) return;
  S.results = res;
  S.busy = false;
  drawPlan();
  render();
  const w = currentWalk();
  if (fit && w) fitTo([...w.coords.map(lonlat), ...w.rideLines.flat()], 40);
  const kept = S.keepVariants;
  S.keepVariants = null;
  if (kept && !S.results.some((r) => r.kind === "error")) {
    S.variants = kept.list;
    S.bestVariant = kept.best;
    S.bestWhy = kept.why;
    render();
    return;
  }
  void computeVariants(my);
}

/* ------------------------------------------------------------------ the walk (all sections) */

interface Walk {
  /** walking coordinates of all walk sections in order (joints shared) */
  coords: Coord3[];
  /** index ranges in coords per walking section */
  ranges: [number, number][];
  profiles: SimpleProfile[];
  drawn: { cat: number; coords: [number, number][] }[];
  catKm: Record<(typeof CAT_KEYS)[number], number>;
  kletter: boolean;
  ways: WaySeg[] | null;
  fig: WalkFigures;
  rides: Ride[];
  rideLines: [number, number][][];
  /** km of the turnaround (gleicher Weg zurück) in the joined profile */
  turnKm: number | null;
  errors: string[];
}

function currentWalk(): Walk | null {
  const res = S.results;
  if (!res.length) return null;
  const coords: Coord3[] = [];
  const ranges: [number, number][] = [];
  const profiles: SimpleProfile[] = [];
  const pieces: Piece[] = [];
  const parts: Coord3[][] = [];
  const segs: WaySeg[][] = [];
  const figs: WalkFigures[] = [];
  const ridesList: Ride[] = [];
  const rideLines: [number, number][][] = [];
  const errors: string[] = [];
  let waysOk = true;
  let turnKm: number | null = null;
  let km = 0;
  const secs = sections(S.plan);
  res.forEach((r, k) => {
    if (S.plan.end === "back" && secs[k]?.mirror != null && turnKm == null) turnKm = km;
    if (r.kind === "error") {
      errors.push(r.message);
      return;
    }
    if (r.kind === "ride") {
      ridesList.push(r.ride);
      rideLines.push(...r.lines);
      return;
    }
    const c = r.leg.coords;
    const last = coords[coords.length - 1];
    const join = last && c.length && last[0] === c[0][0] && last[1] === c[0][1];
    const from = join ? coords.length - 1 : coords.length;
    coords.push(...(join ? c.slice(1) : c));
    ranges.push([from, coords.length - 1]);
    profiles.push(r.prof);
    pieces.push(...r.leg.pieces);
    parts.push(...r.leg.parts);
    if (r.leg.ways) segs.push(r.leg.ways);
    else waysOk = false;
    figs.push(r.fig);
    km += r.fig.km;
  });
  const fig = sumFigures(figs);
  return {
    coords,
    ranges,
    profiles,
    drawn: drawOnce(pieces, parts),
    catKm: catKmOf(pieces),
    kletter: pieces.some((p) => p.attr & FLAG_KLETTER),
    ways: waysOk ? joinSegs(segs) : null,
    fig,
    rides: ridesList,
    rideLines,
    turnKm,
    errors,
  };
}

/** hour marks along the walking time (rides add no walking time) */
function walkMarks(profiles: SimpleProfile[]): { label: string; lon: number; lat: number }[] {
  const total = profiles.reduce((s, p) => s + (cumulativeMinutes(p.d, p.z).at(-1) ?? 0), 0);
  const step = total < 150 ? 30 : 60;
  const out: { label: string; lon: number; lat: number }[] = [];
  let off = 0;
  let next = step;
  for (const p of profiles) {
    const cum = cumulativeMinutes(p.d, p.z);
    for (let i = 1; i < cum.length && next < total - 10; i++)
      while (off + cum[i] >= next && next < total - 10) {
        const f = (next - off - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
        const h = next / 60;
        out.push({
          label: Number.isInteger(h) ? `${h} h` : `${Math.floor(h) || ""}½ h`.trim(),
          lon: p.lon[i - 1] + (p.lon[i] - p.lon[i - 1]) * f,
          lat: p.lat[i - 1] + (p.lat[i] - p.lat[i - 1]) * f,
        });
        next += step;
      }
    off += cum.at(-1) ?? 0;
  }
  return out;
}

function drawPlan(): void {
  const p = S.plan;
  const lt = letters(p);
  const pts: MapPoint[] = [];
  p.points.forEach((x, i) => {
    if (!x) return;
    pts.push({
      key: x.id,
      label: lt.get(i)!,
      kind: pinKind(p, i),
      lon: x.lon,
      lat: x.lat,
      title: `${rowLabel(p, i)} ${lt.get(i)}: ${x.name}`,
    });
  });
  setPoints(pts, S.stored ? null : onDrag);
  const w = currentWalk();
  if (!w) {
    setRoute([]);
    setMarks([]);
    setRides([]);
    return;
  }
  setRoute(w.drawn);
  const back = p.end === "back";
  // with "gleicher Weg zurück" the marks only on the way there
  setMarks(walkMarks(back ? w.profiles.slice(0, Math.ceil(w.profiles.length / 2)) : w.profiles));
  setRides(
    S.results
      .filter((r): r is Extract<SecResult, { kind: "ride" }> => r.kind === "ride")
      .map((r) => ({ label: r.ride.name, lines: r.lines })),
  );
}

/* ------------------------------------------------------------------ "Wege hierher" */

async function loadOptions(target: PlanPoint): Promise<void> {
  await ensureSnaps({ ...S.plan, points: [target] });
  if (!target.snap) return;
  const my = ++S.token;
  S.options = null;
  S.busy = true;
  render();
  try {
    const opts = await call({ type: "options", target: target.snap, dir: "up", opts: routeOpts() });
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
    fitTo(all.length ? all : [[target.lon, target.lat]], 40);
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
  const p0 = o.leg.pieces[0];
  const start: PlanPoint = {
    id: newPointId(),
    name,
    lon: first[0],
    lat: first[1],
    z: first[2],
    note: `${typ}${o.access.near ? ` bei ${o.access.near}` : ""} · ${nf0.format(o.access.dist)} m Zugang bis zum Wanderweg (nicht eingerechnet)`,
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
  const target = S.plan.points[lastIndex(S.plan)]!;
  // the way is known: keep it for the section start → Ziel
  if (target.snap)
    legCache.set(
      `${snapKey(start.snap!)}>${snapKey(target.snap)}|${+S.avoidAlpine}${+S.avoidHard}${+S.avoidRoads}${+!S.useUnsigned}`,
      Promise.resolve({ ok: true as const, leg: o.leg }),
    );
  S.options = null;
  setAlternatives([], null);
  let plan = setPoint(S.plan, 0, start);
  // a mountain station: the ride up from the valley belongs to the way (the variants show the rest)
  const n = await rides();
  if (n && ACCESS_TYPES[o.access.type] === "bergbahn") {
    const up = rideUpTo(n, o.access.lon, o.access.lat);
    if (up) {
      const valley: PlanPoint = {
        id: newPointId(),
        name: up.from.name,
        lon: up.from.lon,
        lat: up.from.lat,
        z: up.from.z,
      };
      plan = {
        ...plan,
        points: [valley, ...plan.points],
        legs: { ...plan.legs, [legKey(valley, start)]: { mode: "lift", ride: up.id } },
      };
      showToast(
        `Bahn hinauf eingefügt: ${up.name}. Im Abschnitt auf «zu Fuss» umstellen, wenn Sie hinauf wandern.`,
      );
    }
  }
  await edit(plan, true);
}

/** the longest ride up ending at a mountain station near a point (≤ 300 m: station names in
 * swissNAMES3D and OSM sit on different buildings, e.g. First and First (Oberjoch)) */
function rideUpTo(n: RideNet, lon: number, lat: number): Ride | null {
  let best: Ride | null = null;
  for (const { i } of stationsNear(n, lon, lat, 300)) {
    const s = n.stations[i];
    for (const r of ridesFrom(n, s.liftId, s.si)) {
      if (r.rise == null || r.rise > -50) continue;
      if (!best || Math.abs(r.rise) > Math.abs(best.rise ?? 0)) best = r;
    }
  }
  return best ? reverseRide(n, best) : null;
}

/* ------------------------------------------------------------------ variants */

const planSig = (p: Plan): string =>
  sections(p)
    .map(
      (s) =>
        `${s.a.lon.toFixed(4)},${s.a.lat.toFixed(4)}${s.spec.mode === "lift" ? "=" + s.spec.ride : "-"}`,
    )
    .join("|") + `|${p.end}`;

let stopIx: Promise<StopIndex | null> | null = null;

/** Bus and train connection at a point, from the local timetable stops (lifts do not count). */
async function accessAt(q: { lon: number; lat: number }): Promise<Access> {
  stopIx ??= loadStops()
    .then((d) => (d ? indexStops(d) : null))
    .catch(() => null);
  const ix = await stopIx;
  if (!ix) return { level: "unknown", lines: 0, rail: false, nearestM: null, stop: null };
  const near = stopsNear(ix, q.lon, q.lat, ACCESS_M)
    .map(({ i, distM }) => {
      const row = ix.data.stops[i];
      const lines = stopLines(ix.data, row).filter(
        (l) => !l.endsHere && l.mode !== "aerial" && l.mode !== "funicular",
      );
      return {
        distM,
        name: row[0],
        lines: lines.map((l) => String(l.index)),
        rail: lines.some((l) => MAJOR_MODES.has(l.mode)),
      };
    })
    .filter((x) => x.lines.length > 0);
  return accessLevel(near);
}

async function computeVariants(my: number): Promise<void> {
  const n = await rides();
  const p = S.plan;
  const base = walkOnly(p);
  const fw = sections({ ...base, end: base.end === "back" ? "point" : base.end });
  const closing = sections({ ...base, end: base.end === "back" ? "loop" : base.end });
  if (!n || fw.length < 1 || S.results.some((r) => r.kind === "error")) return;
  // only when a lift is near the start or the end at all
  const first = fw[0];
  const last = closing[closing.length - 1];
  const near = (q: { lon: number; lat: number }) =>
    stationsNear(n, q.lon, q.lat, VARIANT_NEAR_M).length > 0;
  if (!near(first.a) && !near(last.b)) return;
  S.variantsBusy = true;
  render();
  const walkMin = async (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
    const [sa, sb] = await Promise.all([
      snapAt(a.lon, a.lat, STATION_SNAP_M),
      snapAt(b.lon, b.lat, STATION_SNAP_M),
    ]);
    if (!sa || !sb) return null;
    if (sa.edge === sb.edge && Math.abs(sa.pos - sb.pos) < 1) return 0;
    const r = await walkLeg(sa, sb);
    return r.ok ? figuresOf(profileOf(r.leg.coords)).minutes : null;
  };
  try {
    const picked = await pickVariantRides(
      { a: first.a, b: first.b },
      { a: last.a, b: last.b },
      (q) => ridesStartingNear(n, q.lon, q.lat, VARIANT_NEAR_M),
      (r) => reverseRide(n, r),
      walkMin,
    );
    if (my !== S.token) return;
    if (!picked.up && !picked.down) {
      S.variantsBusy = false;
      S.variants = [];
      render();
      return;
    }
    const specs = variantPlans(p, picked.up?.ride ?? null, picked.down?.ride ?? null);
    const views: VariantView[] = [];
    for (const v of specs) {
      const res = await computeSections(v.plan, n);
      if (my !== S.token) return;
      const err = res.find((r) => r.kind === "error");
      const walks = res.filter((r): r is Extract<SecResult, { kind: "walk" }> => r.kind === "walk");
      const figs = walks.map((r) => r.fig);
      const rideList = res
        .filter((r): r is Extract<SecResult, { kind: "ride" }> => r.kind === "ride")
        .map((r) => r.ride);
      const steep = err ? null : addSteepness(walks.map((r) => steepness(r.prof)));
      const vs = sections(v.plan);
      const start = await accessAt(vs[0].a);
      const end = await accessAt(vs[vs.length - 1].b);
      const fig = err ? null : sumFigures(figs);
      views.push({
        steep,
        start,
        end,
        score:
          fig && steep
            ? scoreVariant({
                walkMin: fig.minutes,
                steep,
                rides: rideList.map((r) => r.minutes),
                start,
                end,
              })
            : null,
        key: v.key,
        plan: v.plan,
        sig: planSig(v.plan),
        fig,
        rides: rideList,
        error: err && err.kind === "error" ? err.message : null,
      });
    }
    S.variants = views;
    const scores = views.map((v) => v.score);
    const bi = bestIndex(scores);
    S.bestVariant = bi;
    S.bestWhy =
      bi >= 0
        ? bestReasons(
            scores[bi]!,
            scores.filter((x, i): x is Score => !!x && i !== bi),
            (m) => fmtDuration(m / 60),
          )
        : [];
    // take the best one at once, unless Jan chose a variant himself
    // (a ride Jan set himself – "von dieser Station bis dieser" – is never replaced)
    if (bi >= 0 && S.autoBest && !hasRide(S.plan) && views[bi].sig !== planSig(S.plan)) {
      S.variantsBusy = false;
      S.keepVariants = { list: views, best: bi, why: S.bestWhy };
      S.plan = views[bi].plan;
      void recompute();
      return;
    }
  } catch (e) {
    console.error(e);
    S.variants = [];
  }
  S.variantsBusy = false;
  render();
}

function variantsHtml(): string {
  if (S.variantsBusy && !S.variants)
    return `<section class="own-variants" aria-label="Varianten"><h3 class="own-h">Varianten mit Bahn</h3><p class="own-busy">Bahnen in der Nähe werden geprüft …</p></section>`;
  const vs = S.variants;
  if (!vs || !vs.length) return "";
  const cur = planSig(S.plan);
  const cards = vs
    .map((v, k) => {
      const on = v.sig === cur;
      const f = v.fig;
      const rideTxt = v.rides.length
        ? v.rides.map((r) => `${esc(r.name)}: ${esc(r.from.name)} → ${esc(r.to.name)}`).join("<br>")
        : "keine Bahn";
      const best = k === S.bestVariant;
      const st = v.steep;
      const steepTxt =
        st == null
          ? ""
          : st.steepKm < 0.05
            ? "keine steilen Abschnitte"
            : `${fmtKm(st.steepKm)} steil (ab 25 %)${st.veryKm >= 0.05 ? `, davon ${fmtKm(st.veryKm)} sehr steil (ab 40 %)` : ""}`;
      const acc = (a: Access) =>
        a.level === "none" || a.level === "unknown"
          ? CONN_LABEL[a.level]
          : `${CONN_LABEL[a.level]} (${esc(a.stop ?? "")}, ${a.rail ? "Bahn/Schiff, " : ""}${a.lines} ${a.lines === 1 ? "Linie" : "Linien"})`;
      return `<li class="own-var${on ? " is-on" : ""}${best ? " is-best" : ""}">
        <h4 class="own-var-h">${VARIANT_LABEL[v.key]}${best ? ` <span class="own-var-best">Empfohlen</span>` : ""}</h4>
        ${best && S.bestWhy.length ? `<p class="own-var-why">${esc(S.bestWhy.join(", "))}</p>` : ""}
        ${
          f
            ? `<dl class="own-var-figs"><div><dt>Gehzeit</dt><dd>${fmtDuration(f.minutes / 60)}</dd></div><div><dt>Aufstieg</dt><dd>${fmtM(f.up)}</dd></div><div><dt>Abstieg</dt><dd>${fmtM(f.down)}</dd></div><div><dt>Distanz</dt><dd>${fmtKm(f.km)}</dd></div></dl>`
            : `<p class="own-small">${esc(v.error ?? "nicht berechenbar")}</p>`
        }
        <p class="own-var-rides">${rideTxt}</p>
        ${steepTxt ? `<p class="own-small">Wege: ${steepTxt}</p>` : ""}
        <p class="own-small">Anbindung Start: ${acc(v.start)}${endsAtStart(v.plan) ? "" : `<br>Anbindung Ziel: ${acc(v.end)}`}</p>
        ${on ? `<span class="own-var-cur">gewählt</span>` : `<button type="button" class="btn own-var-take" data-variant="${k}"${f ? "" : " disabled"}>Übernehmen</button>`}
      </li>`;
    })
    .join("");
  return `<section class="own-variants" aria-labelledby="own-var-title">
    <h3 class="own-h" id="own-var-title">Varianten mit Bahn</h3>
    <ul class="own-var-list">${cards}</ul>
    <p class="own-small">Bahnen aus OpenStreetMap, Stationen höchstens ${fmtKm(VARIANT_NEAR_M / 1000)} vom Start bzw. Ziel; nur angeboten, wenn sie mindestens 20 min Gehzeit sparen. Bahnfahrten zählen nicht zu Gehzeit, Auf- und Abstieg. Betrieb und Fahrplan: siehe «Ganzer Tag».</p>
    <p class="own-small">«Empfohlen» wird automatisch gewählt: geringster Aufwand aus Gehzeit, steilen Abschnitten (Zuschlag), Bahnfahrten (Fahrzeit und Warten) und Bus-/Bahnanbindung von Start und Ziel (Linien an Haltestellen bis ${ACCESS_M} m; Takt ungeprüft). Wählst du selbst eine andere Variante, bleibt sie.</p>
  </section>`;
}

/* ------------------------------------------------------------------ lifts near the route */

function nearLiftsHtml(): string {
  const pts = filled(S.plan) ?? S.plan.points.filter((x): x is PlanPoint => !!x);
  if (!net || !pts.length) return "";
  const list = ridesForList(net, pts, RIDE_PICK_M, 8);
  if (!list.length) return "";
  return `<details class="own-near"${hasRide(S.plan) ? "" : " open"}>
    <summary>Bahnen in der Nähe <span class="muted">(${list.length})</span></summary>
    <ul class="own-near-list">${list
      .map(
        (
          { ride: r, distM },
          k,
        ) => `<li><span class="own-near-text"><strong>${esc(r.name)}</strong> ${esc(r.from.name)} → ${esc(r.to.name)}
          <span class="muted">${r.kinds.map((x) => LIFT_KIND_LABEL[x]).join(", ")}${r.rise != null ? ` · ${r.rise > 0 ? "↑" : "↓"} ${fmtM(Math.abs(r.rise))}` : ""}${r.minutes != null ? ` · ${nf0.format(r.minutes)} min laut OSM` : " · Fahrzeit nicht erfasst"} · Station ${fmtM(distM)} von einem Punkt</span></span>
          <button type="button" class="btn own-near-add" data-near="${k}">Einfügen</button></li>`,
      )
      .join("")}</ul>
    <p class="own-small">Bergbahnen aus OpenStreetMap (ODbL). Einfügen setzt Tal- und Bergstation als Punkte mit einem Bahnabschnitt dazwischen.</p>
  </details>`;
}

/* ------------------------------------------------------------------ rendering */

/** steepest 100 m over all walking parts (never across a ride) */
function steepestOf(profiles: SimpleProfile[]): { grade: number; km: number } | null {
  let best: { grade: number; km: number } | null = null;
  for (const p of profiles) {
    const s = steepest(p);
    if (s && (!best || Math.abs(s.grade) > Math.abs(best.grade))) best = s;
  }
  return best;
}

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

function optionsHtml(opts: WayOption[]): string {
  if (!opts.length)
    return `<p class="own-msg">Im Umkreis von 20 km (höchstens 6 h Gehzeit) ist keine Haltestelle, Bergbahn oder kein Parkplatz über das Wegnetz erreichbar.</p>`;
  return `<ol class="own-opts">${opts
    .map((o, i) => {
      const typ = ACCESS_LABEL[ACCESS_TYPES[o.access.type]];
      const name = o.access.name && o.access.name !== typ ? o.access.name : "";
      const hard = o.kletter ? 2 : CAT_KEYS.indexOf(o.hardest);
      const st = o.steepest ? `steilste 100 m: ${nf0.format(Math.abs(o.steepest.grade))} %` : "";
      const also = o.also.length
        ? `<span class="own-opt-also">auch: ${o.also.map((a) => esc(ACCESS_LABEL[ACCESS_TYPES[a.type]] + (a.name ? ` ${a.name}` : ""))).join(", ")}</span>`
        : "";
      return `<li><button type="button" class="own-opt" data-opt="${i}">
        <span class="own-opt-head"><span class="own-opt-acc own-acc-${ACCESS_TYPES[o.access.type]}">${typ}</span>
          <span class="own-opt-name">${esc(name)}</span>${o.access.near ? `<span class="own-opt-near">bei ${esc(o.access.near)}</span>` : ""}</span>
        <span class="own-opt-figs"><strong>${fmtDuration(o.fig.minutes / 60)} hinauf</strong> · ${fmtDuration(o.minutesReverse / 60)} zurück · ${fmtKm(o.fig.km)} · ↑ ${fmtM(o.fig.up)}</span>
        <span class="own-opt-meta"><span class="own-cat own-cat-${hard}">${CAT_LABEL[hard]}${o.kletter ? " mit gesicherter Kletterpartie" : ""}</span> · höchster Punkt ${fmtM(o.fig.high)}${st ? ` · ${st}` : ""}</span>
        ${optWays(o.ways)}${also}</button></li>`;
    })
    .join("")}</ol>
    <p class="own-rule">Reihenfolge: kürzeste Gehzeit (Schweizer Formel), Bergwanderweg-Abschnitte +${Math.round((CAT_FACTOR[1] - 1) * 100)} %, Alpinwanderweg +${Math.round((CAT_FACTOR[2] - 1) * 100)} %, nicht signalisierte Wege (OpenStreetMap) +${Math.round((CAT_FACTOR[3] - 1) * 100)} % abgewertet; fast gleiche Wege (über 70 % gemeinsam) nur einmal. Zugänge: Haltestellen, Bergbahnen (swissNAMES3D), Bahnhöfe und öffentliche Parkplätze (OpenStreetMap) bis 20 km. Eine Bergstation als Start bringt die Bahn hinauf gleich mit.</p>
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

function figuresHtml(
  f: { km: number; minutes: number; up: number; down: number; high: number },
  st: { grade: number } | null,
  catKm: Record<(typeof CAT_KEYS)[number], number>,
  kletter: boolean,
  ways: WaySeg[] | null,
  rideList: Ride[],
): string {
  const cats = CAT_KEYS.map((k, i) =>
    catKm[k] > 0.005
      ? `<li><span class="own-cat own-cat-${i}" style="--cat:${CAT_COLOR[i]}">${CAT_LABEL[i]}</span> ${fmtKm(catKm[k])}</li>`
      : "",
  ).join("");
  const alpine = catKm.alpinwanderweg > 0.005 || kletter;
  const berg = catKm.bergwanderweg > 0.005;
  const walkKm = CAT_KEYS.reduce((sum, k) => sum + catKm[k], 0);
  const unsignedKm = catKm.nicht_signalisiert;
  const signedShare = walkKm > 0 ? 1 - unsignedKm / walkKm : 1;
  const ridesTxt = rideList.length
    ? `<ul class="own-rides" aria-label="Bahnfahrten">${rideList
        .map(
          (r) =>
            `<li><span class="own-ride-sw" aria-hidden="true"></span>${esc(r.name)}: ${esc(r.from.name)} → ${esc(r.to.name)}${r.rise != null ? ` <span class="muted">(${r.rise > 0 ? "↑" : "↓"} ${fmtM(Math.abs(r.rise))})</span>` : ""}</li>`,
        )
        .join(
          "",
        )}</ul><p class="own-small">Bahnfahrten (gestrichelt) zählen nicht zu Distanz, Gehzeit, Auf- und Abstieg.${rideList.some((r) => r.kinds.includes("chair_lift") && (r.rise ?? 0) < 0) ? " Talfahrt mit Sesselbahn: ob erlaubt, ungeprüft." : ""}</p>`
    : "";
  return `<dl class="own-figs">
      <div><dt>Distanz zu Fuss</dt><dd>${fmtKm(f.km)}</dd></div>
      <div><dt>Gehzeit</dt><dd>${fmtDuration(f.minutes / 60)}</dd></div>
      <div><dt>Aufstieg</dt><dd>${fmtM(f.up)}</dd></div>
      <div><dt>Abstieg</dt><dd>${fmtM(f.down)}</dd></div>
      <div><dt>Höchster Punkt</dt><dd>${Number.isFinite(f.high) ? fmtM(f.high) : "–"}</dd></div>
      <div><dt>Steilste 100 m</dt><dd>${st ? `${nf0.format(Math.abs(st.grade))} %` : "–"}</dd></div>
    </dl>
    ${ridesTxt}
    ${
      unsignedKm > 0.005
        ? `<p class="own-net"><strong>Fusswege ${nf0.format(Math.min(99, Math.floor(signedShare * 100)))} % auf signalisiertem Wanderweg</strong> (swissTLM3D, © swisstopo)</p>
    <p class="own-warn own-unsigned" role="alert"><strong>${fmtKm(unsignedKm)} nicht signalisiert</strong> – Weg aus OpenStreetMap (© OpenStreetMap-Mitwirkende) oder nur auf der Landeskarte (swissTLM3D), keine Wegweiser und Markierungen, Zustand ungeprüft. Gehzeit mit Höhen aus dem Geländemodell (≈ 15 m) bzw. swissTLM3D geschätzt. Auf der Karte grau mit weissen Lücken.</p>`
        : `<p class="own-net"><strong>Fusswege 100 % auf signalisiertem Wanderweg</strong> (swissTLM3D, © swisstopo)</p>`
    }
    <ul class="own-cats" aria-label="Wegkategorien">${cats}</ul>
    ${
      alpine
        ? `<p class="own-warn" role="note"><strong>Alpinwanderweg</strong> (weiss-blau-weiss): weglose Abschnitte, Schnee- und Gletscherfelder, Kletterstellen möglich. Nur mit Bergerfahrung, trittsicher, schwindelfrei und guter Ausrüstung.</p>`
        : berg
          ? `<p class="own-hint">Bergwanderweg (weiss-rot-weiss): Trittsicherheit und gutes Schuhwerk nötig.</p>`
          : ""
    }
    ${waysHtml(ways)}
    <p class="own-small">Gehzeit nach der Formel von SchweizMobil/Schweizer Wanderwege, ohne Pausen. Höhen aus swissTLM3D${unsignedKm > 0.005 ? ", auf nicht signalisierten Abschnitten aus dem Geländemodell (Mapzen Terrain Tiles, Schätzung)" : ""}.</p>`;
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
      <p class="own-small">Wegart (objektart), Belag (belagsart) und Steigung aus swissTLM3D (© swisstopo); Steigung = Mittel je ≈ 50 m aus den Höhen der 3D-Linien, eigene Klassen. Nicht signalisierte Abschnitte: Wegart und Belag aus OpenStreetMap, Steigung aus dem Geländemodell (Schätzung). Fehlt ein Wert: «ungeprüft».</p>
    </div>`;
}

function defaultName(): string {
  const pts = filled(S.plan);
  if (!pts?.length) return "Eigene Route";
  const a = pts[0].name.replace(/ \(\d.*\)$/, "");
  const far = pts.length > 1 ? pts[pts.length - 1].name.replace(/ \(\d.*\)$/, "") : "";
  return S.plan.end === "loop"
    ? `Rundweg ${a} – ${far}`
    : S.plan.end === "back"
      ? `${a} – ${far} und zurück`
      : `${a} – ${far}`;
}

function actionsHtml(): string {
  const def = S.savedName || defaultName();
  return `<div class="own-actions">
    <label class="own-name-label" for="own-name">Name</label>
    <input id="own-name" class="own-name-input" type="text" value="${esc(def)}" maxlength="120" />
    <div class="own-btns">
      ${S.stored ? `<button type="button" class="btn btn-primary" data-act="edit">Bearbeiten</button>` : ""}
      <button type="button" class="btn${S.stored ? "" : " btn-primary"}" data-act="save">${S.savedId ? "Änderungen speichern" : "In «Meine Routen» speichern"}</button>
      <button type="button" class="btn" data-act="gpx">GPX</button>
      <button type="button" class="btn" data-act="phone">Aufs Handy</button>
      <button type="button" class="btn" data-act="simulate" title="In Augenhöhe automatisch ablaufen (Wandersimulator)">Ablaufen</button>
      ${S.savedId ? `<button type="button" class="btn" data-act="hike">Gelaufen – eintragen</button>` : ""}
      ${S.savedId ? `<button type="button" class="btn own-del" data-act="delete">Löschen</button>` : ""}
    </div>
    ${S.savedId && hikeCount(S.savedId) ? `<p class="own-small">${timesWalked(hikeCount(S.savedId))} – alle Einträge in «Mein Wanderjahr».</p>` : ""}
    <button type="button" class="btn btn-link own-link" data-act="new">Neue Route</button>
  </div>`;
}

/** profile chart + day plan hosts after the HTML is in place */
function mountChart(
  prof: SimpleProfile,
  split: { km: number; z: number; kind: "turnaround" | "via" } | null,
): void {
  const host = contentEl.querySelector<HTMLElement>(".own-profile");
  if (!host || prof.d.length < 2) return;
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
    null,
    { bands: true },
  );
  host.append(chart.el);
  // "Weg" band under the profile (DECISIONS Nr. 111): the walk matched to the network
  const mine = chart;
  loadWayBand(prof)
    .then((b) => {
      if (chart === mine) mine.setWayBand(b);
    })
    .catch(() => {
      if (chart === mine) mine.setWayBand(null);
    });
}

function storedView(r: OwnRoute): string {
  const ranges = walkRanges(r);
  const profs = ranges.map(([a, b]) => profileOf(r.walked.slice(a, b + 1)));
  const lifts = (r.legs ?? []).filter(
    (l): l is Extract<StoredLeg, { mode: "lift" }> => l.mode === "lift",
  );
  const pts = r.v === 2 && r.points?.length ? r.points : [r.a, r.b, ...(r.c ? [r.c] : [])];
  const endTxt =
    r.v === 2
      ? r.end === "loop"
        ? "Rundweg, zurück zum Start"
        : r.end === "back"
          ? "auf gleichem Weg zurück"
          : ""
      : r.mode === "back"
        ? "auf gleichem Weg zurück"
        : "";
  return `<h3 class="own-h own-name">${esc(r.name)}</h3>
    <ol class="own-stored-pts">${pts.map((p, i) => `<li><span class="own-pin own-pin-${i === 0 ? "start" : i === pts.length - 1 && !endTxt ? "end" : "via"} own-row-pin" aria-hidden="true">${String.fromCharCode(65 + i)}</span> ${esc(p.name)}</li>`).join("")}</ol>
    ${endTxt ? `<p class="own-small">${endTxt}</p>` : ""}
    ${figuresHtml(
      storedFigures(r) ?? { km: r.km, minutes: r.minutes, up: r.up, down: r.down, high: r.high },
      steepestOf(profs),
      { ...r.catKm, nicht_signalisiert: r.catKm.nicht_signalisiert ?? 0 },
      false,
      null,
      lifts.map(
        (l) =>
          ({
            id: l.ride,
            name: l.name,
            from: { name: l.fromName, lon: 0, lat: 0 },
            to: { name: l.toName, lon: 0, lat: 0 },
            sections: [],
            kinds: [],
            minutes: l.minutes,
            rise: null,
            via: [],
          }) as Ride,
      ),
    )}
    <div class="own-profile"></div>
    ${actionsHtml()}
    <div class="own-day-host"></div>`;
}

function render(): void {
  destroyChart();
  const prefsBox = viewEl.querySelector<HTMLElement>(".own-prefs-box")!;
  prefsBox.hidden = !!S.stored;
  viewEl.querySelector<HTMLInputElement>(".own-alpine input")!.checked = S.avoidAlpine;
  viewEl.querySelector<HTMLInputElement>('[data-pref="avoidHard"]')!.checked = S.avoidHard;
  viewEl.querySelector<HTMLInputElement>('[data-pref="avoidRoads"]')!.checked = S.avoidRoads;
  viewEl.querySelector<HTMLInputElement>(".own-pref-unsigned input")!.checked = S.useUnsigned;
  renderPoints();
  let html = "";
  if (S.msg) html += `<p class="own-msg" role="alert">${esc(S.msg)}</p>`;
  if (S.busy) html += `<p class="own-busy">Wird berechnet …</p>`;

  if (S.stored) {
    const r = S.stored;
    contentEl.innerHTML = html + storedView(r);
    const ranges = walkRanges(r);
    mountChart(joinProfiles(ranges.map(([a, b]) => profileOf(r.walked.slice(a, b + 1)))), null);
    setRides(
      (r.legs ?? [])
        .filter((l): l is Extract<StoredLeg, { mode: "lift" }> => l.mode === "lift")
        .map((l) => ({ label: l.name, lines: l.lines })),
    );
    setRoute(r.drawn);
    setMarks([]);
    const pts = r.v === 2 && r.points?.length ? r.points : [r.a, r.b, ...(r.c ? [r.c] : [])];
    setPoints(
      pts.map((p, i) => ({
        key: `s${i}`,
        label: String.fromCharCode(65 + i),
        kind: i === 0 ? "start" : i === pts.length - 1 ? "end" : "via",
        lon: p.lon,
        lat: p.lat,
        title: p.name,
      })),
      null,
    );
    mountDayHost(storedDayContext(r));
    return;
  }

  const p = S.plan;
  const pts = p.points.filter(Boolean);
  if (S.options && !p.points[0]) {
    const z = p.points[lastIndex(p)]!;
    html += `<h3 class="own-h">Wege hierher <span class="muted">(${S.options.length})</span></h3>`;
    html += `<p class="own-small">Vorschläge zum Ziel «${esc(z.name)}» – einen wählen (Liste oder Linie in der Karte) oder selbst einen Start setzen.</p>`;
    html += optionsHtml(S.options);
    contentEl.innerHTML = html;
    return;
  }
  if (!pts.length) {
    html += `<p class="own-intro">Tipp: Nur ein Ziel setzen – dann zeigt die Karte alle sinnvollen Wege hinauf, ab Haltestellen, Bergbahnen und Parkplätzen.</p>`;
    html += nearLiftsHtml();
    contentEl.innerHTML = html;
    return;
  }
  const w = currentWalk();
  if (w?.errors.length)
    html += w.errors.map((m) => `<p class="own-msg" role="alert">${esc(m)}</p>`).join("");
  html += nearLiftsHtml();
  if (!w || !w.coords.length) {
    if (!S.busy && pts.length === 1 && !sections(p).length)
      html += `<p class="own-intro">${p.points[0] ? "Jetzt das Ziel setzen" : "Jetzt den Start setzen"} – suchen oder in die Karte klicken.</p>`;
    contentEl.innerHTML = html;
    return;
  }
  html += variantsHtml();
  const prof = joinProfiles(w.profiles);
  const title =
    p.end === "back"
      ? "Hin und zurück"
      : p.end === "loop"
        ? "Rundweg"
        : `${filled(p)?.length ?? 0} Punkte, Start → Ziel`;
  html += `<h3 class="own-h">${title}</h3>`;
  html += figuresHtml(w.fig, steepestOf(w.profiles), w.catKm, w.kletter, w.ways, w.rides);
  html += `<div class="own-profile"></div>`;
  html += actionsHtml();
  html += `<div class="own-day-host"></div>`;
  if (lastTiming.type === "route" || lastTiming.type === "options")
    html += `<p class="own-timing">Berechnet in ${nf0.format(lastTiming.ms)} ms (${lastTiming.tiles} Kacheln geladen).</p>`;
  contentEl.innerHTML = html;
  const split =
    p.end === "back" && w.turnKm != null
      ? {
          km: w.turnKm,
          z: prof.z[Math.min(prof.z.length - 1, Math.round((w.turnKm * 1000) / 10))] ?? 0,
          kind: "turnaround" as const,
        }
      : null;
  mountChart(prof, split);
  mountDayHost(planDayContext(w));
}

/* ------------------------------------------------------------------ day plan */

let dayOpen = false;

function mountDayHost(ctx: DayContext | null): void {
  const host = contentEl.querySelector<HTMLElement>(".own-day-host");
  if (!host || !ctx) return;
  mountDay(host, ctx, dayOpen, (o) => (dayOpen = o));
}

function planDayContext(w: Walk): DayContext | null {
  const pts = filled(S.plan);
  if (!pts?.length || w.errors.length) return null;
  const secs = sections(S.plan);
  const parts: DayContext["parts"] = [];
  S.results.forEach((r, k) => {
    const s = secs[k];
    if (r.kind === "walk") {
      // each section its own line (the turnaround and every Zwischenpunkt stay visible)
      parts.push({
        kind: "walk",
        from: s.a.name,
        to: s.b.name,
        minutes: r.fig.minutes,
        km: r.fig.km,
      });
    } else if (r.kind === "ride") parts.push({ kind: "ride", rideId: r.ride.id, ride: r.ride });
  });
  const start = pts[0];
  const end = endsAtStart(S.plan) ? pts[0] : pts[pts.length - 1];
  return {
    id: S.savedId ?? "own-plan",
    name: contentEl.querySelector<HTMLInputElement>("#own-name")?.value || defaultName(),
    start: { name: start.name, lon: start.lon, lat: start.lat },
    end: { name: end.name, lon: end.lon, lat: end.lat },
    parts,
    net,
    profile: joinProfiles(w.profiles),
  };
}

function storedDayContext(r: OwnRoute): DayContext | null {
  const ranges = walkRanges(r);
  if (!ranges.length) return null;
  const parts: DayContext["parts"] = [];
  const legs = r.legs?.length
    ? r.legs
    : [{ mode: "walk" as const, from: ranges[0][0], to: ranges[0][1] }];
  const pts = r.v === 2 && r.points?.length ? r.points : [r.a, r.b, ...(r.c ? [r.c] : [])];
  for (const l of legs) {
    if (l.mode === "walk") {
      const f = figuresOf(profileOf(r.walked.slice(l.from, l.to + 1)));
      const prev = parts[parts.length - 1];
      if (prev && prev.kind === "walk") {
        prev.minutes += f.minutes;
        prev.km += f.km;
      } else parts.push({ kind: "walk", from: "", to: "", minutes: f.minutes, km: f.km });
    } else {
      const ride = net ? rideById(net, l.ride) : null;
      parts.push({ kind: "ride", rideId: l.ride, ride });
    }
  }
  const endP =
    r.v === 2
      ? r.end === "point"
        ? pts[pts.length - 1]
        : pts[0]
      : r.mode === "back"
        ? r.a
        : r.mode === "other" && r.c
          ? r.c
          : r.b;
  for (const p of parts) if (p.kind === "walk" && !p.to) p.to = endP.name;
  return {
    id: r.id,
    name: r.name,
    start: { name: pts[0].name, lon: pts[0].lon, lat: pts[0].lat },
    end: { name: endP.name, lon: endP.lon, lat: endP.lat },
    parts,
    net,
    profile: joinProfiles(ranges.map(([a, b]) => profileOf(r.walked.slice(a, b + 1)))),
  };
}

/* ------------------------------------------------------------------ actions */

function onContentClick(e: MouseEvent): void {
  const opt = (e.target as HTMLElement).closest<HTMLElement>("[data-opt]");
  if (opt) {
    void pickOption(Number(opt.dataset.opt));
    return;
  }
  const near = (e.target as HTMLElement).closest<HTMLElement>("[data-near]");
  if (near && net) {
    const pts = filled(S.plan) ?? S.plan.points.filter((x): x is PlanPoint => !!x);
    const r = ridesForList(net, pts, RIDE_PICK_M, 8)[Number(near.dataset.near)];
    if (r) void edit(insertRide(S.plan, r.ride), true);
    return;
  }
  const v = (e.target as HTMLElement).closest<HTMLElement>("[data-variant]");
  if (v && S.variants) {
    const view = S.variants[Number(v.dataset.variant)];
    if (view) {
      // the list of variants stays as it was (same hike); a pick of his own ends the automatic choice
      S.autoBest = Number(v.dataset.variant) === S.bestVariant;
      S.keepVariants = { list: S.variants, best: S.bestVariant, why: S.bestWhy };
      S.plan = view.plan;
      void recompute();
    }
    return;
  }
  const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "new") {
    reset();
    S.active = 0;
    render();
    focusRow(0);
  } else if (act === "edit") void editStored();
  else if (act === "save") save();
  else if (act === "gpx") {
    const r = toOwnRoute();
    if (r)
      downloadText(
        fileName(r.name),
        buildOwnGpx(r.name, r.walked, walkRanges(r)),
        "application/gpx+xml",
      ).then(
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
        gpx: buildOwnGpx(r.name, r.walked, walkRanges(r)),
      });
  } else if (act === "simulate") {
    const r = toOwnRoute();
    if (r) simulateOwnRoute(r);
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

/** The plan as saved route (format 2; A/B/C/mode filled for older readers). */
function toOwnRoute(): OwnRoute | null {
  const name =
    contentEl.querySelector<HTMLInputElement>("#own-name")?.value.trim() || "Eigene Route";
  if (S.stored) return { ...S.stored, name };
  const w = currentWalk();
  const pts = filled(S.plan);
  if (!w || !pts?.length || !w.coords.length || w.errors.length) return null;
  const pt = (p: PlanPoint) => ({ name: p.name, lon: r1(p.lon), lat: r1(p.lat) });
  const secs = sections(S.plan);
  const legs: StoredLeg[] = [];
  let wi = 0;
  S.results.forEach((r) => {
    if (r.kind === "walk") {
      const [from, to] = w.ranges[wi++];
      legs.push({ mode: "walk", from, to });
    } else if (r.kind === "ride")
      legs.push({
        mode: "lift",
        ride: r.ride.id,
        name: r.ride.name,
        fromName: r.ride.from.name,
        toName: r.ride.to.name,
        minutes: r.ride.minutes,
        lines: r.lines.map((l) => l.map((c) => [r1(c[0]), r1(c[1])] as [number, number])),
      });
  });
  const fwd = sections({ ...S.plan, end: S.plan.end === "back" ? "point" : S.plan.end });
  void secs;
  const last = pts[pts.length - 1];
  return {
    id: S.savedId ?? newOwnId(),
    name,
    created: new Date().toISOString(),
    a: pt(pts[0]),
    b: pt(endsAtStart(S.plan) ? last : last),
    // older readers: "back" for the same way back, otherwise a plain walk to B
    mode: S.plan.end === "back" && pts.length === 2 && !hasRide(S.plan) ? "back" : "oneway",
    avoidAlpine: S.avoidAlpine,
    walked: w.coords.map((c) => [r1(c[0]), r1(c[1]), Math.round(c[2] * 10) / 10]),
    drawn: w.drawn.map((d) => ({ cat: d.cat, coords: d.coords.map((c) => [r1(c[0]), r1(c[1])]) })),
    bKm: Math.round((w.turnKm ?? w.fig.km) * 1000) / 1000,
    km: Math.round(w.fig.km * 100) / 100,
    minutes: Math.round(w.fig.minutes),
    up: Math.round(w.fig.up),
    down: Math.round(w.fig.down),
    high: Math.round(Number.isFinite(w.fig.high) ? w.fig.high : 0),
    catKm: {
      wanderweg: Math.round(w.catKm.wanderweg * 100) / 100,
      bergwanderweg: Math.round(w.catKm.bergwanderweg * 100) / 100,
      alpinwanderweg: Math.round(w.catKm.alpinwanderweg * 100) / 100,
      nicht_signalisiert: Math.round(w.catKm.nicht_signalisiert * 100) / 100,
    },
    network: "swissTLM3D Wanderwege 2026-07-28",
    v: 2,
    points: pts.map((p) => ({ ...pt(p), ...(p.ride ? { ride: true } : {}) })),
    end: S.plan.end,
    sectionRides: fwd.map((s) => (s.spec.mode === "lift" ? s.spec.ride : null)),
    legs,
  };
}

function save(): void {
  const r = toOwnRoute();
  if (!r) {
    showToast("Erst eine vollständige Route planen (Start und Ziel, alle Abschnitte berechnet).");
    return;
  }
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
      <button type="button" class="btn" data-ctx="from">Start hier</button>
      ${ownMode.active && !S.stored ? `<button type="button" class="btn" data-ctx="end">Ziel hier</button><button type="button" class="btn" data-ctx="via">Zwischenpunkt hier</button>` : ""}
      <button type="button" class="btn" data-ctx="stand">Hier hinstellen</button>`;
    popup = new maplibregl.Popup({ closeButton: true, offset: 8, className: "own-ctx-popup" })
      .setLngLat(lngLat)
      .setDOMContent(el)
      .addTo(map);
    el.addEventListener("click", (e) => {
      const c = (e.target as HTMLElement).closest<HTMLElement>("[data-ctx]")?.dataset.ctx;
      if (!c) return;
      popup?.remove();
      if (c === "stand") {
        // Wandersimulator: the figure stands here (ui/simulator.ts)
        startFigure(lngLat.lng, lngLat.lat);
        return;
      }
      if (c === "to" || !ownMode.active || S.stored) {
        if (ownMode.active) reset();
        open(null);
      }
      if (c === "to") {
        // only a Ziel: "Wege hierher"
        void onMapPoint(lngLat.lng, lngLat.lat, undefined, undefined, lastIndex(S.plan));
      } else if (c === "from" || c === "end" || c === "via") placeAs(c, lngLat.lng, lngLat.lat);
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
