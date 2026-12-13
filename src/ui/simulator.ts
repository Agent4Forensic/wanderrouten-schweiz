import type * as maplibregl from "maplibre-gl";
import type { Route, TrackFeature } from "../types";
import type { OwnRoute } from "../state/ownroutes";
import { walkRanges } from "../ownroute/plan";
import {
  standFigure,
  walkRoute,
  type SimInfo,
  type SimRoute,
  type SimSession,
} from "../map/simulator";
import {
  fmtDist,
  fmtGrade,
  fmtWalkTime,
  SIM_SPEEDS,
  WALK_FAST,
  type SimWaypoint,
} from "../logic/simulator";
import { showToast } from "./toast";
import { escapeHtml } from "./format";
import { createMiniProfile, type MiniProfile } from "./simprofile";

type MlMap = maplibregl.Map;

/**
 * Wandersimulator, controls (DECISIONS Nr. 107): „Ablaufen“ for routes (catalogue and own route)
 * and the figure in the map corner (drag onto the map, as in Street View). The camera work is in
 * src/map/simulator.ts.
 */

let mapRef: MlMap | null = null;
let hud: HTMLElement | null = null;
let sim: SimSession | null = null;
/** mini profile of a route's controls (Nr. 111) */
const minis = new WeakMap<HTMLElement, MiniProfile>();
/** where the focus goes back to when the simulator ends */
let returnFocus: HTMLElement | null = null;

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

const FIGURE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" class="sim-figure-svg"><circle cx="12" cy="4.6" r="2.6"/><path d="M8.6 9.2c0-1 .8-1.8 1.8-1.8h3.2c1 0 1.8.8 1.8 1.8v5.2c0 .6-.5 1.1-1.1 1.1h-.5l-.5 6.1c0 .5-.5.9-1 .9h-.6c-.5 0-1-.4-1-.9l-.5-6.1h-.5c-.6 0-1.1-.5-1.1-1.1z"/></svg>`;

const KIND_LABEL: Record<string, string> = {
  hut: "Hütte",
  food: "Einkehr",
  peak: "Gipfel",
  viewpoint: "Aussicht",
  station: "Bahnhof",
  stop: "Haltestelle",
  water: "Brunnen",
  end: "Ziel",
  start: "Start",
  via: "Zwischenpunkt",
};

/* ------------------------------------------------------------------ public */

export function mountSimulator(map: MlMap): void {
  mapRef = map;
  map.addControl(new FigureControl(), "top-right");
  document.addEventListener("wr:figure", (e) => {
    const d = (e as CustomEvent<{ lon: number; lat: number }>).detail;
    if (d) startFigure(d.lon, d.lat);
  });
}

/** „Ablaufen“ of a catalogue route */
export function simulateCatalogRoute(r: Route, t: TrackFeature): void {
  const pr = t.properties.profile;
  let coords: number[][] = [];
  const rides: number[] = [];
  if (pr?.lon?.length && pr.lat?.length === pr.lon.length)
    coords = pr.lon.map((lon, i) => [lon, pr.lat[i], pr.z[i]]);
  else {
    const g = t.properties.walked_geometry ?? t.geometry;
    if (g.type === "LineString") coords = g.coordinates;
    else
      for (const part of g.coordinates) {
        // pieces of a track that do not touch: jump from one to the next
        if (coords.length) rides.push(coords.length - 1);
        coords.push(...part);
      }
  }
  const wps: SimWaypoint[] = [];
  for (const p of t.properties.pois ?? [])
    if (p.name && KIND_LABEL[p.kind] && p.kind !== "water")
      wps.push({ name: p.name, kind: p.kind, lon: p.lon, lat: p.lat });
  if (r.end && r.type !== "loop")
    wps.push({ name: r.end.name, kind: "end", lon: r.end.lon, lat: r.end.lat });
  simulateRoute({ name: r.name, coords, waypoints: wps, rides });
}

/** „Ablaufen“ of an own route (src/ownroute/ui.ts): the walk, rides in between are skipped */
export function simulateOwnRoute(r: OwnRoute): void {
  const wps: SimWaypoint[] = [];
  if (r.mode !== "back")
    wps.push({
      name: r.b.name,
      kind: r.mode === "other" ? "via" : "end",
      lon: r.b.lon,
      lat: r.b.lat,
    });
  else wps.push({ name: r.b.name, kind: "via", lon: r.b.lon, lat: r.b.lat });
  if (r.c) wps.push({ name: r.c.name, kind: "end", lon: r.c.lon, lat: r.c.lat });
  // between two walks a ride (lift): skipped
  const rides = walkRanges(r)
    .slice(0, -1)
    .map(([, b]) => b);
  simulateRoute({ name: r.name, coords: r.walked, waypoints: wps, rides });
}

/** „Ablaufen“ of any route (own route: src/ownroute/ui.ts) */
export function simulateRoute(route: SimRoute): void {
  const map = mapRef;
  if (!map) return;
  returnFocus = document.activeElement as HTMLElement | null;
  const box = makeHud("route", route.name);
  // small profile with the position (the large one is hidden while walking, Nr. 111)
  const mini = createMiniProfile(route.coords, route.rides ?? [], (f) => sim?.seek(f));
  if (mini) {
    box.querySelector(".sim-ctrls")?.after(mini.el);
    minis.set(box, mini);
  }
  const s = walkRoute(map, route, hooksFor(box));
  if (!s) {
    box.remove();
    showToast("Diese Route ist zu kurz zum Ablaufen.");
    return;
  }
  sim = s;
  mountHud(map, box);
}

/** stand the figure at (lon, lat) */
export function startFigure(lon: number, lat: number): void {
  const map = mapRef;
  if (!map) return;
  returnFocus = document.activeElement as HTMLElement | null;
  const box = makeHud("walk", "Figur");
  sim = standFigure(map, { lon, lat }, hooksFor(box));
  mountHud(map, box);
}

/* ------------------------------------------------------------------ figure in the corner */

class FigureControl implements maplibregl.IControl {
  private el: HTMLElement | null = null;
  onAdd(map: MlMap): HTMLElement {
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl maplibregl-ctrl-group sim-figure-ctrl";
    const label =
      "Figur: auf die Karte ziehen, um dort in Augenhöhe zu stehen und herumzulaufen (Klick: in der Kartenmitte)";
    el.innerHTML = `<button type="button" class="sim-figure-btn" aria-label="${label}" title="${label}">${FIGURE_SVG}</button>`;
    const btn = el.querySelector("button")!;
    wireDrag(map, btn);
    this.el = el;
    return el;
  }
  onRemove(): void {
    this.el?.remove();
  }
}

/** drag the figure from its button onto the map; a click (or Enter) puts it in the map centre */
function wireDrag(map: MlMap, btn: HTMLButtonElement): void {
  let ghost: HTMLElement | null = null;
  let start: { x: number; y: number; id: number } | null = null;
  let dragging = false;
  const container = map.getContainer();
  const inMap = (x: number, y: number) => {
    const r = map.getCanvas().getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragging = false;
    btn.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  btn.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    if (!dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
      dragging = true;
      ghost = document.createElement("div");
      ghost.className = "sim-figure-ghost";
      ghost.innerHTML = FIGURE_SVG;
      document.body.append(ghost);
      container.classList.add("sim-dropping");
    }
    if (ghost) {
      ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      ghost.classList.toggle("sim-figure-ok", inMap(e.clientX, e.clientY));
    }
  });
  const end = (e: PointerEvent, cancel: boolean) => {
    if (!start || e.pointerId !== start.id) return;
    const wasDrag = dragging;
    start = null;
    dragging = false;
    ghost?.remove();
    ghost = null;
    container.classList.remove("sim-dropping");
    if (cancel) return;
    if (!wasDrag) {
      const c = map.getCenter();
      startFigure(c.lng, c.lat);
      return;
    }
    if (!inMap(e.clientX, e.clientY)) return;
    const r = map.getCanvas().getBoundingClientRect();
    const ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
    if (!ll || !Number.isFinite(ll.lng) || !Number.isFinite(ll.lat)) return;
    startFigure(ll.lng, ll.lat);
  };
  btn.addEventListener("pointerup", (e) => end(e, false));
  btn.addEventListener("pointercancel", (e) => end(e, true));
  btn.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    const c = map.getCenter();
    startFigure(c.lng, c.lat);
  });
}

/* ------------------------------------------------------------------ the controls on the map */

function hooksFor(box: HTMLElement) {
  return {
    onInfo: (i: SimInfo) => updateHud(box, i),
    onEnd: () => {
      box.remove();
      if (hud === box) hud = null;
      sim = null;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    },
    owns: (t: EventTarget | null) => t instanceof Node && box.contains(t),
    onKey: (e: KeyboardEvent) => routeKey(box, e),
  };
}

function makeHud(mode: "route" | "walk", name: string): HTMLElement {
  hud?.remove();
  const box = document.createElement("div");
  box.className = `sim-hud sim-${mode}`;
  box.setAttribute("role", "region");
  box.setAttribute(
    "aria-label",
    mode === "route" ? `Route ablaufen: ${name}` : "Figur: umschauen und herumlaufen",
  );
  const speeds = SIM_SPEEDS.map(
    (x) => `<option value="${x}">${x}×${x === 1 ? " Gehtempo" : ""}</option>`,
  ).join("");
  if (mode === "route")
    box.innerHTML = `
      <div class="sim-row sim-top">
        <strong class="sim-name">${escapeHtml(name)}</strong>
        <span class="sim-dir"></span>
        <button type="button" class="btn btn-icon sim-close" aria-label="Ablaufen beenden (Esc)" title="Beenden (Esc)">✕</button>
      </div>
      <div class="sim-row sim-ctrls">
        <button type="button" class="btn btn-primary sim-play" aria-pressed="false">Start</button>
        <label class="sim-speed-l">Tempo <select class="sim-speed">${speeds}</select></label>
        <button type="button" class="btn sim-rev" title="Richtung umkehren (R)">Richtung umkehren</button>
        <input type="range" class="sim-progress" min="0" max="1000" step="1" value="0" aria-label="Position auf der Route" />
      </div>
      <div class="sim-row sim-facts" aria-hidden="false"></div>
      <p class="sim-next"><span class="sim-next-name" aria-live="polite"></span> <span class="sim-next-dist"></span></p>
      <p class="sim-help">Leertaste: Start/Pause · ←/→: springen · ↑/↓: Tempo · R: Richtung · Ziehen: umsehen · Esc: zurück zur Karte</p>`;
  else
    box.innerHTML = `
      <div class="sim-row sim-top">
        <strong class="sim-name">Figur</strong>
        <span class="sim-facts"></span>
        <button type="button" class="btn btn-primary sim-close" aria-label="Zurück zur Karte (Esc)">Zurück zur Karte</button>
      </div>
      <p class="sim-steep" role="alert" hidden>Zu steil – hier geht es nicht weiter.</p>
      <p class="sim-help">W/A/S/D oder Pfeiltasten: laufen (←/→ drehen) · Shift: ${WALK_FAST}× schneller · Maus ziehen: umsehen · Mausrad: Bildwinkel · Esc: zurück</p>`;
  return box;
}

function mountHud(map: MlMap, box: HTMLElement): void {
  hud = box;
  map.getContainer().append(box);
  box.querySelector(".sim-close")?.addEventListener("click", () => sim?.stop());
  const play = box.querySelector<HTMLButtonElement>(".sim-play");
  play?.addEventListener("click", () => sim?.play());
  box.querySelector<HTMLSelectElement>(".sim-speed")?.addEventListener("change", (e) => {
    sim?.setSpeed(Number((e.target as HTMLSelectElement).value));
  });
  box.querySelector(".sim-rev")?.addEventListener("click", () => sim?.reverse());
  const range = box.querySelector<HTMLInputElement>(".sim-progress");
  if (range) {
    range.addEventListener("pointerdown", () => (range.dataset.busy = "1"));
    range.addEventListener("pointerup", () => delete range.dataset.busy);
    range.addEventListener("input", () => sim?.seek(Number(range.value) / 1000));
  }
  (play ?? box.querySelector<HTMLElement>(".sim-close"))?.focus({ preventScroll: true });
}

/** keys while walking a route; false: not ours */
function routeKey(box: HTMLElement, e: KeyboardEvent): boolean {
  if (!sim || sim.mode !== "route") return false;
  const t = e.target as HTMLElement | null;
  // Space/Enter on a button or the tempo list of the controls: the element's own action
  const own = !!t && box.contains(t);
  if (own && (e.key === " " || e.key === "Enter") && t?.closest?.("button, select")) return false;
  // Enter elsewhere (a button of the page under the map) must not start anything new
  if (!own && e.key === "Enter") return true;
  if (t?.closest?.("select") && (e.key === "ArrowUp" || e.key === "ArrowDown")) return false;
  const sel = box.querySelector<HTMLSelectElement>(".sim-speed");
  const range = box.querySelector<HTMLInputElement>(".sim-progress");
  const cur = Number(sel?.value ?? 1);
  const i = SIM_SPEEDS.indexOf(cur as (typeof SIM_SPEEDS)[number]);
  switch (e.code) {
    case "Space":
    case "KeyK":
      sim.play();
      return true;
    case "ArrowRight":
    case "ArrowLeft": {
      const p = Number(range?.value ?? 0) / 1000;
      sim.seek(p + (e.code === "ArrowRight" ? 0.02 : -0.02));
      return true;
    }
    case "ArrowUp":
    case "ArrowDown": {
      const j = Math.max(0, Math.min(SIM_SPEEDS.length - 1, i + (e.code === "ArrowUp" ? 1 : -1)));
      sim.setSpeed(SIM_SPEEDS[j]);
      if (sel) sel.value = String(SIM_SPEEDS[j]);
      return true;
    }
    case "KeyR":
      sim.reverse();
      return true;
    default:
      return false;
  }
}

function updateHud(box: HTMLElement, i: SimInfo): void {
  const facts = box.querySelector<HTMLElement>(".sim-facts");
  const ele = i.ele != null ? `${nf0.format(Math.round(i.ele))} m ü. M.` : "Höhe –";
  if (i.mode === "walk") {
    if (facts)
      facts.textContent = i.arriving
        ? "wird abgesetzt …"
        : `${ele} · Steigung ${fmtGrade(i.grade)}${i.walkMs > 0 ? ` · ${(i.walkMs * 3.6).toFixed(1).replace(".", ",")} km/h` : ""}`;
    const steep = box.querySelector<HTMLElement>(".sim-steep");
    if (steep) steep.hidden = !i.steep;
    return;
  }
  const play = box.querySelector<HTMLButtonElement>(".sim-play");
  if (play) {
    const txt = i.arriving ? "…" : i.playing ? "Pause" : i.ended ? "Nochmals" : "Weiter";
    if (play.textContent !== txt) play.textContent = txt;
    play.setAttribute("aria-pressed", String(i.playing));
  }
  const sel = box.querySelector<HTMLSelectElement>(".sim-speed");
  if (sel && document.activeElement !== sel && sel.value !== String(i.speed))
    sel.value = String(i.speed);
  minis.get(box)?.set(i.progress, i.reversed);
  const range = box.querySelector<HTMLInputElement>(".sim-progress");
  if (range && !range.dataset.busy) {
    range.value = String(Math.round(i.progress * 1000));
    range.setAttribute("aria-valuetext", `${fmtDist(i.totalM - i.restM)} von ${fmtDist(i.totalM)}`);
  }
  const dir = box.querySelector<HTMLElement>(".sim-dir");
  if (dir) dir.textContent = i.reversed ? "Ziel → Start" : "Start → Ziel";
  if (facts)
    facts.innerHTML = i.arriving
      ? "<span>Kamera geht auf Augenhöhe …</span>"
      : [
          `<span>${ele}</span>`,
          `<span>Steigung ${fmtGrade(i.grade)}</span>`,
          `<span>noch ${fmtDist(i.restM)} · ${fmtWalkTime(i.restS)} Gehzeit</span>`,
        ].join("");
  // the live region speaks only when the next point changes, not every metre
  const name = box.querySelector<HTMLElement>(".sim-next-name");
  const dist = box.querySelector<HTMLElement>(".sim-next-dist");
  const txt = i.ended
    ? "Am Ziel."
    : i.next
      ? `Nächster Wegpunkt: ${KIND_LABEL[i.next.kind] ?? ""} ${i.next.name}`
      : "";
  if (name && name.textContent !== txt) name.textContent = txt;
  if (dist) dist.textContent = i.next && !i.ended ? `in ${fmtDist(i.next.distM)}` : "";
}
