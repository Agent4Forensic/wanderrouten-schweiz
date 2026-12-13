/**
 * "Ganzer Tag mit Anreise" for an own route (DECISIONS Nr. 93): the controls of the day planner
 * (ÖV/Auto, "Am Start um"/"Losfahren um", time – same stored settings `wr.trip.v1`), a date, the
 * car park in the valley (public car parks from OSM, nearest first), and the timeline from day.ts.
 * Origin: "Mein Zuhause", else the place of "Start ab". Calendar entry (.ics) as in the planner.
 */
import { cachedJson, DAY } from "../data/apicache";
import { loadConnections } from "../logic/connections";
import { loadDrive } from "../logic/car";
import {
  loadPrefs,
  minToHm,
  planBreaks,
  poiLabel,
  savePrefs,
  walkProfile,
  type TripPrefs,
} from "../logic/trip";
import { loadJson, saveJson } from "../logic/storage";
import { hutIdOfOsm, hutsAlong, typeLabel, type HutRec } from "../logic/huts";
import { loadHuts } from "../map/huts";
import { TRANSPORT_API, locationsUrl, pickStop, type ApiLocation } from "../logic/lifts";
import { planEvents, plainLines, type DayPlan } from "../logic/dayplan";
import { buildIcs } from "../logic/ics";
import { downloadText } from "../logic/gpx";
import { getHome } from "../state/home";
import { getState } from "../state/store";
import { escapeHtml } from "../ui/format";
import { showToast } from "../ui/toast";
import { stopWalk } from "../ui/tripwalk";
import { call } from "./client";
import { fmtMinutes } from "../logic/connections";
import {
  planDay,
  type DayBreak,
  type DayOrigin,
  type DayPart,
  type DayResult,
  type DayServices,
  type Place,
} from "./day";
import { rideHours, type Ride, type RideNet } from "./rides";
import { distM, type SimpleProfile } from "./stats";
import { parkingFacts } from "../logic/travel";

const esc = escapeHtml;
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });

export interface DayContext {
  id: string;
  name: string;
  start: Place;
  end: Place;
  parts: (
    | { kind: "walk"; from: string; to: string; minutes: number; km: number }
    | { kind: "ride"; rideId: string; ride: Ride | null }
  )[];
  net: RideNet | null;
  /** the walk's joined profile (all walking sections), for the break suggestions */
  profile: SimpleProfile | null;
}

/** "Pausen einplanen (Schätzung)" – on by default, remembered (Nr. 111) */
export const BREAKS_KEY = "wr.ownday.breaks.v1";
const breaksOn = (): boolean => loadJson<boolean>(BREAKS_KEY, true) !== false;
const nf1 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * Break suggestions for an own route: the rule of the catalogue day planner (logic/trip.ts
 * `planBreaks`) on the walk's profile, with the huts and restaurants of data/huts.json along it
 * (≤ 250 m). Always an estimate, labelled so.
 */
async function breakPlan(ctx: DayContext): Promise<DayBreak[]> {
  const p = ctx.profile;
  if (!p || p.d.length < 2) return [];
  const total = ctx.parts.reduce((m, x) => m + (x.kind === "walk" ? x.minutes : 0), 0);
  const cum = walkProfile(p, total);
  const data = await loadHuts();
  const pois = data ? hutsAlong(data.huts, p) : [];
  const byOsm = new Map<string, HutRec>((data?.huts ?? []).map((h) => [h.id, h]));
  return planBreaks(pois, p.d, cum).breaks.map((b) => {
    const what =
      b.kind === "lunch"
        ? "Mittagspause"
        : b.kind === "picnic"
          ? "Picknick (Proviant)"
          : "Kurze Pause";
    const id = b.poi ? hutIdOfOsm(b.poi.osm) : null;
    const rec = id ? byOsm.get(id) : null;
    // unnamed places by their kind ("Gasthaus, Pension"), not just "Hütte"
    const place = b.poi ? (b.poi.name ?? (rec ? typeLabel(rec) : poiLabel(b.poi))) : null;
    return {
      walkMin: b.walkMin,
      minutes: b.minutes,
      km: b.km,
      title: `${what} (Schätzung): ${place ?? "unterwegs"}`,
      place: place ?? "ungefähr Halbzeit",
      lines: [
        b.poi
          ? `bei km ${nf1.format(b.km)}${rec ? ` · ${typeLabel(rec)}` : ""}${b.poi.dist_to_track_m > 15 ? ` · ${b.poi.dist_to_track_m} m neben dem Weg` : ""}`
          : `bei km ${nf1.format(b.km)} (ungefähr Halbzeit, keine Einkehr am Weg erfasst)`,
      ],
    };
  });
}

/** car parks considered: within this distance of the Start (straight line) */
export const PARK_RADIUS_M = 1500;
/** a timetable stop counts for the Start/Ziel within this distance */
export const STOP_RADIUS_M = 1500;

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

let date = todayIso();
/** chosen car park per start (session) */
const parkChoice = new Map<string, number>();

function origin(): DayOrigin | null {
  const h = getHome();
  if (h) return { name: h.name, lat: h.lat, lon: h.lon, station: h.station };
  const s = getState().filters.start;
  if (s && s.kind !== "geo")
    return { name: s.name, lat: s.lat, lon: s.lon, station: s.kind === "station" ? s.name : null };
  if (s) return { name: s.name, lat: s.lat, lon: s.lon, station: null };
  return null;
}

/* ---------- services (real requests, cache-first) ---------- */

async function stopNear(p: { lon: number; lat: number }): Promise<Place | null> {
  const url = `${TRANSPORT_API}/locations?x=${p.lat.toFixed(4)}&y=${p.lon.toFixed(4)}&type=station`;
  const r = await cachedJson<{ stations?: ApiLocation[] }>(url, { ttlMs: 30 * DAY });
  let best: Place | null = null;
  let bd = Infinity;
  for (const s of r.data.stations ?? []) {
    const x = s.coordinate?.x;
    const y = s.coordinate?.y;
    if (!s.id || !s.name || x == null || y == null) continue;
    const d = distM(p.lon, p.lat, y, x);
    if (d <= STOP_RADIUS_M && d < bd) {
      bd = d;
      best = { name: s.name, lon: y, lat: x };
    }
  }
  return best;
}

async function stationStop(st: { lon: number; lat: number }): Promise<string | null> {
  const s = { c: [st.lon, st.lat] as [number, number] };
  const r = await cachedJson<{ stations?: ApiLocation[] }>(locationsUrl(s), { ttlMs: 30 * DAY });
  return pickStop(s, r.data.stations)?.name ?? null;
}

const services: DayServices = {
  drive: (a, b) => loadDrive(a, b),
  connections: (from, to, d, time, arrival) => loadConnections(from, to, d, time, arrival),
  stopNear,
  walk: (a, b) => stopWalk(a, b),
  async rideStops(r: Ride) {
    const [a, b] = await Promise.all([stationStop(r.from), stationStop(r.to)]);
    return a && b && a !== b ? { from: a, to: b } : null;
  },
};

/* ---------- UI ---------- */

export function mountDay(
  host: HTMLElement,
  ctx: DayContext,
  open: boolean,
  onToggle: (open: boolean) => void,
): void {
  host.innerHTML = `<details class="own-day"${open ? " open" : ""}>
    <summary>Ganzer Tag mit Anreise</summary>
    <div class="own-day-body"></div>
  </details>`;
  const det = host.querySelector<HTMLDetailsElement>("details")!;
  const body = host.querySelector<HTMLElement>(".own-day-body")!;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    void build(body, ctx);
  };
  det.addEventListener("toggle", () => {
    onToggle(det.open);
    if (det.open) start();
  });
  if (open) start();
}

async function build(body: HTMLElement, ctx: DayContext): Promise<void> {
  const p = loadPrefs();
  const o = origin();
  const parks = await call({
    type: "near",
    lon: ctx.start.lon,
    lat: ctx.start.lat,
    radiusM: PARK_RADIUS_M,
    types: [4],
    limit: 5,
  }).catch(() => []);
  const key = `${ctx.start.lon.toFixed(4)},${ctx.start.lat.toFixed(4)}`;
  const parkName = (a: (typeof parks)[number]) =>
    `${a.name || "Parkplatz ohne Namen"}${a.near ? ` (${a.near})` : ""} – ${nf0.format(Math.round(a.airM / 10) * 10)} m vom Start · ${parkingFacts(a.fee, a.capacity)}`;
  body.innerHTML = `
    <p class="own-small">${o ? `Ab <strong>${esc(o.name)}</strong> (${getHome() ? "Mein Zuhause" : "Start ab"}).` : "Kein Zuhause festgelegt – „Mein Zuhause“ in der Routenliste setzen, dann mit Hin- und Rückreise."}</p>
    <div class="trip-ctl own-day-ctl">
      <label class="own-day-date"><span class="visually-hidden">Tag</span><input type="date" class="trip-time-in own-day-date-in" value="${date}" required></label>
      <div class="trip-mode" role="radiogroup" aria-label="Verkehrsmittel">
        <button type="button" role="radio" data-mode="pt" aria-checked="${p.mode === "pt"}">ÖV</button>
        <button type="button" role="radio" data-mode="car" aria-checked="${p.mode === "car"}">Auto</button>
      </div>
      <label><span class="visually-hidden">Zeitangabe</span>
        <select class="trip-anchor-sel">
          <option value="arrive"${p.anchor === "arrive" ? " selected" : ""}>Am Start um</option>
          <option value="depart"${p.anchor === "depart" ? " selected" : ""}>Losfahren um</option>
        </select></label>
      <label><span class="visually-hidden">Uhrzeit</span>
        <input type="time" class="trip-time-in own-day-time" step="300" value="${p.time}" required></label>
    </div>
    <label class="own-day-breaks"><input type="checkbox" class="own-day-breaks-in"${breaksOn() ? " checked" : ""}> Pausen einplanen <span class="muted">(Schätzung)</span></label>
    <label class="own-day-park"${p.mode === "car" ? "" : " hidden"}><span>Parkplatz</span>
      <select class="trip-anchor-sel own-day-park-sel">${
        parks.length
          ? parks
              .map(
                (a, i) =>
                  `<option value="${i}"${(parkChoice.get(key) ?? 0) === i ? " selected" : ""}>${esc(parkName(a))}</option>`,
              )
              .join("")
          : `<option value="-1">kein öffentlicher Parkplatz (OSM) im Umkreis von ${nf0.format(PARK_RADIUS_M)} m</option>`
      }</select></label>
    <div class="trip-out" aria-live="polite"><p class="muted">Zeitplan wird berechnet …</p></div>`;
  const out = body.querySelector<HTMLElement>(".trip-out")!;
  const modeBtns = [...body.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  const sel = body.querySelector<HTMLSelectElement>(".trip-anchor-sel")!;
  const time = body.querySelector<HTMLInputElement>(".own-day-time")!;
  const dateIn = body.querySelector<HTMLInputElement>(".own-day-date-in")!;
  const parkWrap = body.querySelector<HTMLElement>(".own-day-park")!;
  const parkSel = body.querySelector<HTMLSelectElement>(".own-day-park-sel")!;
  const breaksIn = body.querySelector<HTMLInputElement>(".own-day-breaks-in")!;
  let seq = 0;
  let last: { res: DayResult; prefs: TripPrefs } | null = null;
  const run = async () => {
    const my = ++seq;
    const prefs = loadPrefs();
    parkWrap.hidden = prefs.mode !== "car";
    out.setAttribute("aria-busy", "true");
    const pi = Number(parkSel.value);
    const pk = parks[pi];
    const parts: DayPart[] = [];
    for (const x of ctx.parts) {
      if (x.kind === "walk") parts.push(x);
      else if (x.ride)
        parts.push({
          kind: "ride",
          ride: x.ride,
          hours: ctx.net ? rideHours(ctx.net, x.ride) : [],
        });
    }
    const missing = ctx.parts.some((x) => x.kind === "ride" && !x.ride);
    try {
      const breaks = breaksIn.checked ? await breakPlan(ctx).catch(() => []) : [];
      const res = await planDay(
        {
          date,
          prefs,
          origin: o,
          start: ctx.start,
          end: ctx.end,
          parts,
          breaks,
          park: pk
            ? {
                name: pk.name || "ohne Namen",
                lon: pk.lon,
                lat: pk.lat,
                fee: pk.fee,
                capacity: pk.capacity,
              }
            : null,
        },
        services,
      );
      if (missing)
        res.notes.unshift(
          "Eine Bahn der gespeicherten Route fehlt in den Bahndaten – ihre Fahrt ist nicht eingerechnet.",
        );
      if (my !== seq) return;
      last = { res, prefs };
      out.innerHTML = resultHtml(res, prefs);
    } catch (e) {
      console.error(e);
      if (my === seq)
        out.innerHTML = `<p class="own-msg">Zeitplan konnte nicht berechnet werden.</p>`;
    } finally {
      if (my === seq) out.removeAttribute("aria-busy");
    }
  };
  const update = (patch: Partial<TripPrefs>) => {
    savePrefs({ ...loadPrefs(), ...patch });
    void run();
  };
  modeBtns.forEach((b, i) => {
    b.addEventListener("click", () => {
      modeBtns.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      update({ mode: b.dataset.mode === "car" ? "car" : "pt" });
    });
    b.addEventListener("keydown", (e) => {
      const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!k) return;
      e.preventDefault();
      const n = modeBtns[(i + k + modeBtns.length) % modeBtns.length];
      n.focus();
      n.click();
    });
  });
  sel.addEventListener("change", () =>
    update({ anchor: sel.value === "depart" ? "depart" : "arrive" }),
  );
  time.addEventListener("change", () => {
    if (/^\d{2}:\d{2}$/.test(time.value)) update({ time: time.value.slice(0, 5) });
  });
  dateIn.addEventListener("change", () => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateIn.value)) {
      date = dateIn.value;
      void run();
    }
  });
  breaksIn.addEventListener("change", () => {
    saveJson(BREAKS_KEY, breaksIn.checked);
    void run();
  });
  parkSel.addEventListener("change", () => {
    parkChoice.set(key, Number(parkSel.value));
    void run();
  });
  out.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".trip-ics") && last) void saveIcs(ctx, last.res);
  });
  await run();
}

function resultHtml(res: DayResult, prefs: TripPrefs): string {
  const cell = (k: string, v: string) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const travel =
    res.leave != null && res.home != null
      ? res.hikeStart - res.leave + (res.home - res.hikeEnd)
      : null;
  const sum = `<dl class="trip-sum">
    ${cell("Unterwegs", res.leave != null && res.home != null ? `${minToHm(res.leave)}–${minToHm(res.home)}` : `${minToHm(res.hikeStart)}–${minToHm(res.hikeEnd)}<span class="muted"> (ohne Anreise)</span>`)}
    ${cell("Reisezeit hin + zurück", travel != null ? fmtMinutes(travel) : "–")}
    ${cell("Gehzeit", fmtMinutes(res.walkMin))}
    ${cell("Pausen", res.breakMin ? `${fmtMinutes(res.breakMin)} <span class="muted">(Schätzung)</span>` : "keine")}
    ${cell("Bahn (Fahrt + Warten)", res.rideMin || res.waitMin ? fmtMinutes(res.rideMin + res.waitMin) : res.ridesUnknown ? "ungeprüft" : "–")}
  </dl>`;
  const tl = `<ol class="trip-tl">${res.steps
    .filter((s) => Number.isFinite(s.at))
    .map(
      (s) =>
        `<li class="${s.cls}${s.warn ? " is-warn" : ""}"><span class="tl-t">${s.cls === "is-walk" ? "" : minToHm(s.at)}</span><div class="tl-c"><span class="tl-title">${esc(s.title)}</span>${s.lines.map((l, i) => `<span class="${i === 0 && s.cls === "is-travel" ? "tl-line" : "tl-meta"}">${esc(l)}</span>`).join("")}</div></li>`,
    )
    .join("")}</ol>`;
  const notes = res.notes.length
    ? `<ul class="trip-notes">${res.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`
    : "";
  const src = [
    res.attrib.includes("pt")
      ? `Fahrplan: <a href="https://transport.opendata.ch/" target="_blank" rel="noopener">transport.opendata.ch</a>.`
      : "",
    res.attrib.includes("car")
      ? `Autoroute: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM/FOSSGIS</a>, Daten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende (<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Karte verbessern</a>).`
      : "",
    `Parkplätze und Bergbahnen: OpenStreetMap (ODbL); Betriebszeiten nur, wo in OSM erfasst.`,
  ].join(" ");
  void prefs;
  return `${sum}${tl}${notes}<p class="trip-src">${src}</p>
    <p class="trip-ics-row"><button type="button" class="btn trip-ics">Als Kalendereintrag (.ics)</button></p>`;
}

async function saveIcs(ctx: DayContext, res: DayResult): Promise<void> {
  const plan: DayPlan = {
    routeId: ctx.id,
    routeName: ctx.name,
    date,
    link: null,
    startName: ctx.start.name,
    hikeStart: res.hikeStart,
    hikeEnd: res.hikeEnd,
    home: res.home,
    steps: res.steps
      .filter((s) => Number.isFinite(s.at))
      .map((s) => ({
        at: s.at,
        until: s.until,
        leg: s.leg,
        lines: plainLines(
          `<span>${esc(s.title)}</span>${s.lines.map((l) => `<span>${esc(l)}</span>`).join("")}`,
        ),
      })),
  };
  try {
    const ics = buildIcs(planEvents(plan), new Date(), ctx.name);
    if ((await downloadText(`${ctx.id}-${date}.ics`, ics, "text/calendar")) === "saved")
      showToast("Kalendereintrag gespeichert.");
  } catch (err) {
    showToast(typeof err === "string" ? err : "Kalendereintrag konnte nicht gespeichert werden.");
  }
}
