import { getState } from "../state/store";
import type { Poi, Route, TrackFeature } from "../types";
import {
  firstRide,
  fmtMinutes,
  loadConnections,
  nearestStation,
  type Connection,
} from "../logic/connections";
import { loadDrive, parkWalkMinutes, type Drive } from "../logic/car";
import { parkingFacts, parkingNear, type ParkingNear } from "../logic/travel";
import {
  BREAK_MIN,
  dayMinToQuery,
  dayTotals,
  daylight,
  hikeOnClock,
  hmToMin,
  isoToDayMin,
  latestStart,
  loadPrefs,
  minToHm,
  outboundQuery,
  pickOutbound,
  pickReturn,
  planBreaks,
  poiLabel,
  savePrefs,
  walkProfile,
  type TripPrefs,
} from "../logic/trip";
import { escapeHtml } from "./format";
import { hoursHtml } from "./pois";
import { extractDateText, hoursKind, poiHours } from "../logic/poihours";
import { stopWalk } from "./tripwalk";
import { findStop, walkBasis, walkMeta, type StopWalk } from "../logic/access";
import {
  planEvents,
  plainLines,
  setCurrentPlan,
  type DayPlan,
  type PlanStep,
} from "../logic/dayplan";
import { buildIcs } from "../logic/ics";
import { downloadText } from "../logic/gpx";
import { showToast } from "./toast";
import { walkedProfile } from "./profile";
import { createWeatherPanel, type WxContext } from "./routeweather";
import { debounce, dialRange, keyStep, stepLabel, stepTime, STEPS } from "../logic/startdial";
import {
  recommend,
  reverseMinutes,
  reversePois,
  reverseProfile,
  type ParkAt,
  type Strategy,
} from "../logic/strategy";

/**
 * Trip planner inside "Tag planen": mode ÖV/Auto, "Am Start um" / "Losfahren um", and for the
 * chosen weather day one timeline: leave home → trailhead → hike with break suggestions at real
 * POIs → end → back home. Pure logic in logic/trip.ts.
 */
export interface TripDay {
  date: string;
  sunset: string | null;
  /** for the start-time suggestion (not before dawn) */
  sunrise?: string | null;
}

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const nowMin = () => new Date().getHours() * 60 + new Date().getMinutes();
const esc = escapeHtml;

/** Controls + output region. Call `fillTrip` afterwards. */
export function tripHtml(): string {
  const p = loadPrefs();
  return `<div class="trip" aria-labelledby="trip-title">
    <h4 class="trip-h" id="trip-title">Zeitplan für den Tag</h4>
    <div class="trip-ctl">
      <div class="trip-mode" role="radiogroup" aria-label="Verkehrsmittel">
        <button type="button" role="radio" data-mode="pt" aria-checked="${p.mode === "pt"}">ÖV</button>
        <button type="button" role="radio" data-mode="car" aria-checked="${p.mode === "car"}">Auto</button>
      </div>
      <label class="trip-anchor"><span class="visually-hidden">Zeitangabe</span>
        <select class="trip-anchor-sel">
          <option value="arrive"${p.anchor === "arrive" ? " selected" : ""}>Am Start um</option>
          <option value="depart"${p.anchor === "depart" ? " selected" : ""}>Losfahren um</option>
        </select>
      </label>
      <label class="trip-time"><span class="visually-hidden">Uhrzeit</span>
        <input type="time" class="trip-time-in" step="300" value="${p.time}" required>
      </label>
    </div>
    ${dialHtml(p)}
    <div class="trip-wx" aria-live="polite" hidden></div>
    <div class="trip-out" aria-live="polite"><p class="muted">Zeitplan wird berechnet …</p></div>
  </div>`;
}

const anchorText = (p: TripPrefs) => (p.anchor === "depart" ? "Losfahren um" : "Am Start um");

/** Start-time control: slider (5-min steps) and buttons for ±5 min, ±10 min and ±1 h. */
function dialHtml(p: TripPrefs): string {
  const v = hmToMin(p.time);
  const { lo, hi } = dialRange(v);
  const btn = (d: number) =>
    `<button type="button" class="trip-step" data-d="${d}" aria-label="${stepLabel(d)}">${stepLabel(d).replace(" min", "")}</button>`;
  const ticks: string[] = [];
  for (let t = lo; t <= hi; t += 180) ticks.push(`<span>${minToHm(t)}</span>`);
  return `<div class="trip-dial" role="group" aria-label="Startzeit einstellen">
    <div class="trip-dial-row">
      ${STEPS.filter((d) => d < 0)
        .map(btn)
        .join("")}
      <output class="trip-dial-val" aria-hidden="true"><strong>${p.time}</strong><span>${anchorText(p)}</span></output>
      ${STEPS.filter((d) => d > 0)
        .map(btn)
        .join("")}
    </div>
    <input type="range" class="trip-range" min="${lo}" max="${hi}" step="5" value="${v}"
      aria-label="Startzeit, ${anchorText(p)}" aria-valuetext="${p.time}">
    <div class="trip-dial-scale" aria-hidden="true">${ticks.join("")}</div>
    <p class="trip-dial-hint">Pfeiltasten ±5 min, mit Umschalt ±10 min, Bild auf/ab ±1 h</p>
  </div>`;
}

export function fillTrip(
  root: HTMLElement,
  r: Route,
  t: TrackFeature,
  day: TripDay,
  alive: () => boolean,
): void {
  const out = root.querySelector<HTMLElement>(".trip-out")!;
  const modeBtns = [...root.querySelectorAll<HTMLButtonElement>(".trip-mode [data-mode]")];
  const sel = root.querySelector<HTMLSelectElement>(".trip-anchor-sel")!;
  const inp = root.querySelector<HTMLInputElement>(".trip-time-in")!;
  const range = root.querySelector<HTMLInputElement>(".trip-range")!;
  const dialVal = root.querySelector<HTMLElement>(".trip-dial-val")!;
  const wx = createWeatherPanel(
    root.querySelector<HTMLElement>(".trip-wx")!,
    (hm) => {
      // suggestion accepted by the user: trailhead time = suggested start
      sel.value = "arrive";
      setTime(hmToMin(hm), true);
      update({ anchor: "arrive", time: hm });
    },
    alive,
  );
  /** start time of the last computed plan (for the instant weather preview) */
  let shownTime: number | null = null;
  let seq = 0;
  const choice: Choice = { reverse: null, park: null };
  let plan: DayPlan | null = null;
  // variant buttons are re-rendered with the result: one delegated listener
  out.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".trip-ics")) {
      void saveIcs(plan);
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-rev],[data-park]");
    if (!b) return;
    if (b.dataset.rev) choice.reverse = b.dataset.rev === "1";
    if (b.dataset.park) choice.park = b.dataset.park === "finish" ? "finish" : "begin";
    run();
  });
  const run = () => {
    const my = ++seq;
    const p = loadPrefs();
    out.setAttribute("aria-busy", "true");
    void computeAndRender(r, t, day, p, choice)
      .then((res) => {
        if (my === seq && alive()) {
          out.innerHTML = res.html;
          plan = res.plan;
          setCurrentPlan(plan);
          shownTime = hmToMin(p.time);
          wx.update(res.wx);
        }
      })
      .finally(() => {
        if (my === seq) out.removeAttribute("aria-busy");
      });
  };
  const update = (patch: Partial<TripPrefs>) => {
    savePrefs({ ...loadPrefs(), ...patch });
    run();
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
  sel.addEventListener("change", () => {
    update({ anchor: sel.value === "depart" ? "depart" : "arrive" });
    setTime(hmToMin(loadPrefs().time), false);
  });
  inp.addEventListener("change", () => {
    if (/^\d{2}:\d{2}$/.test(inp.value)) {
      setTime(hmToMin(inp.value), false);
      update({ time: inp.value.slice(0, 5) });
    }
  });
  // start-time control: display and weather follow at once, timetable queries are debounced
  const later = debounce((hm: string) => update({ time: hm }), 450);
  /** show `min` in input, slider and label; `commit` stores and recomputes (debounced) */
  function setTime(min: number, commit: boolean): void {
    const hm = minToHm(min);
    const p = loadPrefs();
    const anchorTxt = anchorText({ ...p, anchor: sel.value === "depart" ? "depart" : "arrive" });
    const { lo, hi } = dialRange(min);
    range.min = String(lo);
    range.max = String(hi);
    range.value = String(min);
    range.setAttribute("aria-valuetext", hm);
    range.setAttribute("aria-label", `Startzeit, ${anchorTxt}`);
    inp.value = hm;
    dialVal.innerHTML = `<strong>${hm}</strong><span>${anchorTxt}</span>`;
    if (!commit) return;
    if (shownTime != null) wx.preview(min - shownTime);
    later(hm);
  }
  const current = () => Number(range.value);
  root
    .querySelectorAll<HTMLButtonElement>(".trip-step")
    .forEach((b) =>
      b.addEventListener("click", () => setTime(stepTime(current(), Number(b.dataset.d)), true)),
    );
  range.addEventListener("input", () => setTime(stepTime(current(), 0), true));
  range.addEventListener("keydown", (e) => {
    const k = keyStep(e.key, e.shiftKey);
    if (k == null) return;
    e.preventDefault();
    const v =
      k === "lo" ? Number(range.min) : k === "hi" ? Number(range.max) : stepTime(current(), k);
    setTime(v, true);
  });
  run();
}

/** Calendar file of the plan: browser download, desktop app via the save dialog. */
async function saveIcs(plan: DayPlan | null): Promise<void> {
  if (!plan) return;
  try {
    const ics = buildIcs(planEvents(plan), new Date(), plan.routeName);
    if ((await downloadText(`${plan.routeId}-${plan.date}.ics`, ics, "text/calendar")) === "saved")
      showToast("Kalendereintrag gespeichert.");
  } catch (err) {
    showToast(typeof err === "string" ? err : "Kalendereintrag konnte nicht gespeichert werden.");
  }
}

/* ---------- computing ---------- */

/**
 * Way-there connection. "Am Start um": the last one arriving in time; when nothing arrives that
 * early on this day (e.g. a cable car starts later), the first one of the day instead – with a note.
 */
async function outbound(
  from: string,
  to: string,
  date: string,
  p: TripPrefs,
  notes: string[],
): Promise<Connection | null> {
  const q = outboundQuery(p);
  const c = pickOutbound(await loadConnections(from, to, date, q.time, q.arrival), date, p);
  if (c || p.anchor !== "arrive") return c;
  const early = Math.max(0, hmToMin(p.time) - 120);
  const later = pickReturn(await loadConnections(from, to, date, minToHm(early)), date, early);
  if (later)
    notes.push(
      `Vor ${p.time} kommt keine Verbindung nach ${esc(to)} an – die erste ist um ${minToHm(isoToDayMin(later.arrival, date))} dort.`,
    );
  return later;
}

interface Step {
  /** clock minutes */
  at: number;
  /** end (ride arrival, end of a walk) */
  until?: number;
  /** part of the day, default "hike" */
  leg?: PlanStep["leg"];
  cls: string;
  title: string;
  body?: string;
}

const legLine = (c: Connection) => {
  const lines = (c.legs ?? []).filter((l) => l.line).map((l) => l.line!);
  return (lines.length ? lines : c.products).join(" → ");
};

function ptStep(c: Connection, date: string, from: string, to: string, title: string): Step {
  const ride = firstRide(c);
  const plat = ride?.platform ?? c.platform ?? null;
  const first = ride
    ? `${esc(ride.line ?? "")}${ride.direction ? ` Richtung ${esc(ride.direction)}` : ""}${plat ? `, ${/^[A-Z]$/.test(plat) ? "Kante" : "Gleis"} ${esc(plat)}` : ""}`
    : "";
  const leadWalk = c.legs?.[0] && !c.legs[0].line ? c.legs[0].walkMin : null;
  return {
    at: isoToDayMin(c.departure, date),
    until: isoToDayMin(c.arrival, date),
    cls: "is-travel",
    title: `${title} ab ${esc(ride && !leadWalk ? ride.from || from : from)}`,
    body: `${first ? `<span class="tl-line">${first}</span>` : ""}${leadWalk ? ` <span class="muted">(vorher ${leadWalk} min zu Fuss)</span>` : ""}
      <span class="tl-meta">${fmtMinutes(c.minutes)} Fahrt · ${c.transfers ? `${c.transfers}× umsteigen` : "direkt"}${legLine(c) ? ` · ${esc(legLine(c))}` : ""} · an ${esc(to)} ${minToHm(isoToDayMin(c.arrival, date))}</span>`,
  };
}

const parkText = (pk: ParkingNear | null, where: "Start" | "Ziel") =>
  pk
    ? `Parkplatz${pk.poi.name ? ` ${esc(pk.poi.name)}` : ""} (${esc(parkingFacts(pk.poi.tags.fee, pk.poi.tags.capacity))}, ${nf0.format(Math.max(10, Math.round(pk.distM / 10) * 10))} m vom ${where})`
    : `${where === "Start" ? "Startpunkt" : "Ziel"} (kein öffentlicher Parkplatz in OSM erfasst)`;

/** Variant choice for point-to-point hikes, with the reasons for the recommendation. */
function strategyHtml(
  r: Route,
  rec: Strategy,
  reverse: boolean,
  park: ParkAt,
  car: boolean,
): string {
  const a = esc(r.start?.name ?? "Start");
  const b = esc(r.end?.name ?? "Ziel");
  const tag = (on: boolean) => (on ? ` <span class="trip-rec-tag">empfohlen</span>` : "");
  const btn = (attr: string, on: boolean, label: string) =>
    `<button type="button" role="radio" ${attr} aria-checked="${on}">${label}</button>`;
  return `<div class="trip-strat">
    <div class="trip-strat-row"><span class="trip-strat-k" id="trip-dir-k">Richtung</span>
      <div class="trip-seg" role="radiogroup" aria-labelledby="trip-dir-k">
        ${btn('data-rev="0"', !reverse, `${a} → ${b}${tag(!rec.reverse)}`)}
        ${btn('data-rev="1"', reverse, `${b} → ${a}${tag(rec.reverse)}`)}
      </div></div>
    ${
      car
        ? `<div class="trip-strat-row"><span class="trip-strat-k" id="trip-park-k">Auto parken</span>
      <div class="trip-seg" role="radiogroup" aria-labelledby="trip-park-k">
        ${btn('data-park="begin"', park === "begin", `am Start${tag(rec.park === "begin")}`)}
        ${btn('data-park="finish"', park === "finish", `am Ziel, mit ÖV zum Start${tag(rec.park === "finish")}`)}
      </div></div>`
        : ""
    }
    ${rec.reasons.length ? `<ul class="trip-strat-why">${rec.reasons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
  </div>`;
}

const driveMeta = (d: Drive) =>
  `${fmtMinutes(d.minutes)} · ${nf0.format(d.km)} km <span class="muted">(ohne Verkehr, Schätzung)</span>`;

/** per-route choice in the open detail; null = follow the recommendation */
interface Choice {
  reverse: boolean | null;
  park: ParkAt | null;
}

/** minutes between parking and the train/bus departure (find the stop, ticket) */
const PARK_BUFFER_MIN = 10;

async function computeAndRender(
  r: Route,
  t: TrackFeature,
  day: TripDay,
  p: TripPrefs,
  choice: Choice,
): Promise<{ html: string; plan: DayPlan | null; wx: WxContext | null }> {
  const prof = t.properties.profile;
  // no elevation profile for this track: no timetable from guesses
  if (!prof?.d?.length)
    return {
      html: `<p class="muted">Für diese Route fehlt das Höhenprofil – ohne es gibt es keinen Zeitplan.</p>`,
      plan: null,
      wx: null,
    };
  // ---- variant: walking direction and (by car) where to park
  const oneWay = r.type === "one-way";
  const allPois: Poi[] = t.properties.pois ?? [];
  const rec = recommend({
    oneWay,
    car: p.mode === "car",
    profile: prof,
    ptStart: r.pt_start,
    ptEnd: r.pt_end,
    parkNearStart: !!parkingNear(allPois, r.start),
    parkNearEnd: !!parkingNear(allPois, r.end),
  });
  const reverse = oneWay && (choice.reverse ?? rec.reverse);
  const park: ParkAt = choice.park ?? rec.park ?? "begin";
  const lenKm = prof.d[prof.d.length - 1] / 1000;
  const wp = reverse ? reverseProfile(prof) : prof;
  const pois = reverse ? reversePois(allPois, lenKm) : allPois;
  // walk begins at S, finishes at F (in walking direction)
  const S = reverse ? r.end : r.start;
  const F = oneWay ? (reverse ? r.start : r.end) : r.start;
  const stS = reverse ? r.pt_end : r.pt_start;
  const stF = oneWay ? (reverse ? r.pt_start : r.pt_end) : r.pt_start;
  const fwdMin = r.duration_h != null ? r.duration_h * 60 : null;
  const cum = walkProfile(wp, reverse ? reverseMinutes(prof, fwdMin) : fwdMin);
  const walkMin = cum[cum.length - 1] ?? 0;
  const plan = planBreaks(pois, wp.d, cum);
  const from = getState().filters.start;
  const anchor = hmToMin(p.time);
  const loop = !oneWay;
  const carAtFinish = p.mode === "car" && oneWay && park === "finish";
  const notes: string[] = [];
  const steps: Step[] = [];
  let leave: number | null = null;
  let trailhead = anchor;
  let home: number | null = null;
  let travelKnown = false;
  const attrib = new Set<string>();

  if (day.date === todayIso() && anchor < nowMin())
    notes.push(
      `Heute ist ${p.time} schon vorbei – Zeit anpassen oder oben einen anderen Tag wählen.`,
    );

  // ---- way there
  let ptOrigin: string | null = null;
  const parkPoint = carAtFinish ? F : S;
  const pk = parkingNear(allPois, parkPoint);
  const walkFromPark = pk ? parkWalkMinutes(pk.distM) : 0;
  const carDest = pk ? { lat: pk.poi.lat, lon: pk.poi.lon } : parkPoint;
  const parkWhere = carAtFinish ? "Ziel" : "Start";
  // walks between stop and trailhead / finish (real positions; network path or labelled estimate)
  const stopAtS = findStop(allPois, stS, S);
  const stopAtF = findStop(allPois, loop ? stS : stF, F ?? S);
  const arrivesByPt = !!from && !!stS && (p.mode === "pt" || carAtFinish);
  const walkIn: StopWalk | null = arrivesByPt && stopAtS && S ? await stopWalk(stopAtS, S) : null;
  const backByPt = !!from && (p.mode === "pt" || (oneWay && !carAtFinish));
  const walkOut: StopWalk | null =
    backByPt && stopAtF && (F ?? S) ? await stopWalk(stopAtF, (F ?? S)!) : null;
  const wi = walkIn?.min ?? 0;
  const wo = walkOut?.min ?? 0;
  if ((arrivesByPt && stS && !stopAtS) || (backByPt && (loop ? stS : stF) && !stopAtF))
    notes.push(
      "Position der Haltestelle unbekannt – Fussweg zwischen Haltestelle und Weg nicht eingerechnet.",
    );
  if (!from) {
    notes.push(
      "Für Hin- und Rückreise oben bei „Start ab“ einen Ort wählen. Bis dahin beginnt der Zeitplan am Start.",
    );
  } else if (p.mode === "pt") {
    attrib.add("pt");
    if (!stS)
      notes.push("Keine Haltestelle am Start bekannt – Anreise über die Links unten suchen.");
    else {
      try {
        ptOrigin = from.kind === "geo" ? await nearestStation(from.lat, from.lon) : from.name;
        if (!ptOrigin) throw new Error("keine Haltestelle");
        const c = await outbound(ptOrigin, stS, day.date, withArrival(p, anchor, wi), notes);
        if (c) {
          leave = isoToDayMin(c.departure, day.date);
          const atStop = isoToDayMin(c.arrival, day.date);
          trailhead = atStop + wi;
          travelKnown = true;
          steps.push({ ...ptStep(c, day.date, ptOrigin, stS, "Abfahrt"), leg: "out" });
          if (walkIn) steps.push(accessStep(walkIn, atStop, stS, S?.name ?? "Start", "out"));
          if (p.anchor === "arrive" && anchor - trailhead > 20)
            notes.push(
              `Ankunft schon ${minToHm(trailhead)}; die nächste Verbindung wäre zu spät für ${p.time}.`,
            );
        } else notes.push("Keine passende ÖV-Verbindung gefunden – Zeit ändern.");
      } catch {
        notes.push("Fahrplan gerade nicht erreichbar – Verbindung über die Links unten suchen.");
      }
    }
  } else if (S && carDest) {
    attrib.add("car");
    try {
      const d = await loadDrive(from, carDest);
      if (!d) notes.push("Keine Autoroute gefunden – Anfahrt über den Link unten suchen.");
      else if (carAtFinish) {
        // drive to the end of the walk, then by train/bus to its start
        attrib.add("pt");
        const need = Math.ceil(d.minutes) + walkFromPark + PARK_BUFFER_MIN;
        let c: Connection | null = null;
        if (p.anchor === "arrive") {
          c = await outbound(stF!, stS!, day.date, withArrival(p, anchor, wi), notes);
        } else {
          const ready = anchor + need;
          const q = dayMinToQuery(day.date, ready);
          c = pickReturn(await loadConnections(stF!, stS!, q.date, q.time), day.date, ready);
        }
        if (!c) notes.push("Keine ÖV-Verbindung vom Parkplatz am Ziel zum Start gefunden.");
        else {
          const dep = isoToDayMin(c.departure, day.date);
          leave = p.anchor === "arrive" ? Math.floor((dep - need) / 5) * 5 : anchor;
          const atStop = isoToDayMin(c.arrival, day.date);
          trailhead = atStop + wi;
          travelKnown = true;
          steps.push({
            at: leave,
            leg: "out",
            cls: "is-travel",
            title: `Losfahren ab ${esc(from.name)}`,
            body: `<span class="tl-line">Auto bis ${parkText(pk, "Ziel")}</span><span class="tl-meta">${driveMeta(d)}${pk ? ` · dann ca. ${walkFromPark} min zu Fuss` : ""} zur Haltestelle ${esc(stF!)}</span>`,
          });
          steps.push({ ...ptStep(c, day.date, stF!, stS!, "Mit Bus/Bahn zum Start"), leg: "out" });
          if (walkIn) steps.push(accessStep(walkIn, atStop, stS!, S?.name ?? "Start", "out"));
        }
      } else {
        const need = Math.ceil(d.minutes) + walkFromPark;
        if (p.anchor === "arrive") {
          leave = Math.floor((anchor - need) / 5) * 5;
          trailhead = anchor;
        } else {
          leave = anchor;
          trailhead = anchor + need;
        }
        travelKnown = true;
        steps.push({
          at: leave,
          leg: "out",
          cls: "is-travel",
          title: `Losfahren ab ${esc(from.name)}`,
          body: `<span class="tl-line">Auto bis ${parkText(pk, "Start")}</span><span class="tl-meta">${driveMeta(d)}${pk ? ` · dann ca. ${walkFromPark} min zu Fuss zum Start` : ""}</span>`,
        });
      }
    } catch {
      notes.push("Anreise gerade nicht berechenbar (Routing oder Fahrplan nicht erreichbar).");
    }
  }
  if (from && !travelKnown && p.anchor === "depart")
    notes.push(`Reisezeit unbekannt: Der Zeitplan beginnt um ${p.time} am Start.`);

  // ---- the hike
  const hike = hikeOnClock(trailhead, walkMin, plan.breaks);
  steps.push({
    at: hike.start,
    cls: "is-start",
    title: `Start: ${esc(S?.name ?? "Startpunkt")}`,
  });
  let lastWalk = 0;
  let lastKm = 0;
  for (const b of hike.breaks) {
    steps.push(walkStep(b.walkMin - lastWalk, b.km - lastKm));
    const what =
      b.kind === "lunch"
        ? "Mittagspause"
        : b.kind === "picnic"
          ? "Picknick (Proviant)"
          : "Kurze Pause";
    steps.push({
      at: b.at,
      cls: `is-break is-${b.kind}`,
      title: `${what}: ${esc(poiLabel(b.poi))}`,
      body: `<span class="tl-meta">${minToHm(b.at)}–${minToHm(b.until)} · ${b.minutes} min · bei km ${nf1.format(b.km)}${b.poi ? (b.poi.name ? ` · ${kindText(b.poi)}` : "") : " (ungefähr Halbzeit)"}</span>${hoursLine(b.poi, day.date, b.at, b.until)}`,
    });
    lastWalk = b.walkMin;
    lastKm = b.km;
  }
  const distKm = r.distance_km ?? lenKm;
  steps.push(walkStep(walkMin - lastWalk, distKm - lastKm));
  const endName = (F ?? S)?.name ?? "Ziel";
  steps.push({
    at: hike.end,
    cls: "is-end",
    title: `Ziel: ${esc(endName)}`,
    body: plan.foodAtEnd
      ? `<span class="tl-meta">Einkehr am Ziel: ${esc(poiLabel(plan.foodAtEnd))}</span>${hoursLine(plan.foodAtEnd, day.date, hike.end, null)}`
      : undefined,
  });

  // ---- way back
  if (from && p.mode === "pt" && ptOrigin) {
    const backStop = loop ? stS : stF;
    if (!backStop)
      notes.push("Keine Haltestelle am Ziel bekannt – Rückfahrt über die Links unten suchen.");
    else {
      try {
        const ready = hike.end + wo;
        const q = dayMinToQuery(day.date, ready);
        const c = pickReturn(
          await loadConnections(backStop, ptOrigin, q.date, q.time),
          day.date,
          ready,
        );
        if (c) {
          if (walkOut) steps.push(accessStep(walkOut, hike.end, endName, backStop, "back"));
          steps.push({ ...ptStep(c, day.date, backStop, ptOrigin, "Rückfahrt"), leg: "back" });
          home = isoToDayMin(c.arrival, day.date);
        } else notes.push("Keine Rückverbindung gefunden.");
      } catch {
        notes.push("Fahrplan für die Rückfahrt gerade nicht erreichbar.");
      }
    }
  } else if (from && p.mode === "car" && travelKnown && carDest) {
    try {
      let at = hike.end;
      if (oneWay && !carAtFinish) {
        // the car is at the start: back there by train/bus first
        attrib.add("pt");
        if (!stF || !stS || stF === stS) {
          notes.push(
            "Streckenwanderung: Das Auto steht am Start. Eine ÖV-Verbindung zurück zum Start ist nicht bekannt.",
          );
          at = NaN;
        } else {
          const ready = hike.end + wo;
          const q = dayMinToQuery(day.date, ready);
          const c = pickReturn(await loadConnections(stF, stS, q.date, q.time), day.date, ready);
          if (!c) {
            notes.push("Keine ÖV-Verbindung zurück zum Auto am Start gefunden.");
            at = NaN;
          } else {
            if (walkOut) steps.push(accessStep(walkOut, hike.end, endName, stF, "back"));
            steps.push({ ...ptStep(c, day.date, stF, stS, "Mit ÖV zurück zum Auto"), leg: "back" });
            at = isoToDayMin(c.arrival, day.date);
          }
        }
      }
      if (Number.isFinite(at)) {
        const d = await loadDrive(carDest, from);
        if (d) {
          const go = at + walkFromPark;
          steps.push({
            at: go,
            leg: "back",
            cls: "is-travel",
            title: `Heimfahrt ab ${pk ? "Parkplatz" : parkWhere === "Ziel" ? "Ziel" : "Startpunkt"}`,
            body: `<span class="tl-meta">${carAtFinish ? "Das Auto wartet am Ziel · " : ""}${driveMeta(d)}</span>`,
          });
          home = go + Math.ceil(d.minutes);
        } else notes.push("Keine Autoroute für die Heimfahrt gefunden.");
      }
    } catch {
      notes.push("Rückweg gerade nicht berechenbar (Fahrplan oder Routing nicht erreichbar).");
    }
  }
  if (home != null && from)
    steps.push({ at: home, leg: "back", cls: "is-home", title: `Zurück in ${esc(from.name)}` });

  // ---- summary, checks
  const tot = dayTotals(hike, travelKnown ? leave : null, home);
  const light = daylight(hike.end, day.sunset);
  const latest = latestStart(hike, day.sunset);
  const lightHtml =
    light === "late"
      ? `<p class="plan-verdict is-poor">Achtung: Ankunft am Ziel ${minToHm(hike.end)}, erst nach Sonnenuntergang (${esc(day.sunset!)}). Mit diesen Pausen spätestens um ${minToHm(latest!)} am Start sein oder kürzere Route wählen.</p>`
      : light === "tight"
        ? `<p class="plan-verdict is-fair">Knapp: Ankunft am Ziel ${minToHm(hike.end)}, Sonnenuntergang ${esc(day.sunset!)}. Lieber früher starten.</p>`
        : light === "ok"
          ? `<p class="trip-ok">Ankunft am Ziel vor Sonnenuntergang (${esc(day.sunset!)}).</p>`
          : "";
  if (!plan.foodOnWay) notes.push("Keine Einkehr am Weg erfasst – Proviant mitnehmen.");

  const cell = (k: string, v: string) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const sum = `<dl class="trip-sum">
    ${cell("Unterwegs", tot.leave != null && tot.home != null ? `${minToHm(tot.leave)}–${minToHm(tot.home)}` : `${minToHm(hike.start)}–${minToHm(hike.end)}<span class="muted"> (nur Wanderung)</span>`)}
    ${cell("Reisezeit hin + zurück", tot.travelMin != null ? fmtMinutes(tot.travelMin) : "–")}
    ${cell("Gehzeit", fmtMinutes(tot.walkMin))}
    ${cell("Pausen", tot.breakMin ? fmtMinutes(tot.breakMin) : "keine")}
  </dl>`;
  const tl = `<ol class="trip-tl">${steps
    .map(
      (s) =>
        `<li class="${s.cls}"><span class="tl-t">${s.cls === "is-walk" ? "" : minToHm(s.at)}</span><div class="tl-c"><span class="tl-title">${s.title}</span>${s.body ?? ""}</div></li>`,
    )
    .join("")}</ol>`;
  const src = [
    attrib.has("pt")
      ? `Fahrplan: <a href="https://transport.opendata.ch/" target="_blank" rel="noopener">transport.opendata.ch</a>.`
      : "",
    attrib.has("car")
      ? `Autoroute: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM/FOSSGIS</a>, Daten © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende (<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Karte verbessern</a>).`
      : "",
  ].join(" ");
  const strat = oneWay ? strategyHtml(r, rec, reverse, park, p.mode === "car") : "";
  const dayPlan: DayPlan = {
    routeId: r.id,
    routeName: r.name,
    date: day.date,
    link: /^https?:/.test(location.href)
      ? `${location.origin}${location.pathname}#route=${r.id}`
      : null,
    startName: S?.name ?? "Startpunkt",
    hikeStart: hike.start,
    hikeEnd: hike.end,
    home,
    steps: steps
      .filter((s) => Number.isFinite(s.at))
      .map((s) => ({
        at: s.at,
        until: s.until,
        leg: s.leg ?? "hike",
        lines: plainLines(`<span>${s.title}</span>${s.body ?? ""}`),
      })),
  };
  const ics = `<p class="trip-ics-row"><button type="button" class="btn trip-ics">Als Kalendereintrag (.ics)</button>
    <span class="muted small">Hinfahrt, Wanderung und Rückfahrt mit Abfahrt, Gleis und Umstiegen für Kalender-App oder Handy.</span></p>`;
  const html = `${strat}${sum}${tl}${lightHtml}${notes.length ? `<ul class="trip-notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul>` : ""}
    <p class="trip-src">Gehzeit nach Schweizer Formel ohne Pausen. Pausen sind Vorschläge nach Faustregel (Mittag ${BREAK_MIN.lunch} min an Hütte/Restaurant nahe Halbzeit, kurz ${BREAK_MIN.short} min an Aussichtspunkt oder Brunnen) an Orten aus OpenStreetMap; Öffnungszeiten aus OpenStreetMap${extractDateText(t.properties.osm_extract?.timestamp) ? ` (Stand des Auszugs ${extractDateText(t.properties.osm_extract?.timestamp)})` : ""}, für den gewählten Tag ausgewertet; sie können veraltet sein, beim Betrieb nachfragen. ${src}</p>${ics}`;
  const wx: WxContext = {
    route: r,
    date: day.date,
    sunset: day.sunset,
    sunrise: day.sunrise ?? null,
    chart: walkedProfile(prof, r),
    reverse,
    hike,
  };
  return { html, plan: dayPlan, wx };
}

/** "Am Start um" with a walk from the stop: the stop must be reached `walkMin` earlier. */
function withArrival(p: TripPrefs, anchor: number, walkMin: number): TripPrefs {
  return p.anchor === "arrive" && walkMin > 0
    ? { ...p, time: minToHm(Math.max(0, anchor - walkMin)) }
    : p;
}

function accessStep(w: StopWalk, at: number, from: string, to: string, leg: Step["leg"]): Step {
  return {
    at,
    until: at + w.min,
    leg,
    cls: "is-access",
    title: `Fussweg ${esc(from)} → ${esc(to)}`,
    body: `<span class="tl-meta">${walkMeta(w)} · ${esc(walkBasis(w))}</span>`,
  };
}

/** opening hours of a hut/restaurant for the planned day and break time (nothing for other POIs) */
function hoursLine(p: Poi | null, date: string, from: number, until: number | null): string {
  if (!p || !hoursKind(p)) return "";
  return `<span class="tl-meta tl-hours">${hoursHtml(p, poiHours(p, date, from, until))}</span>`;
}

function kindText(p: Poi): string {
  return (
    { food: "Restaurant", hut: "Hütte", viewpoint: "Aussicht", peak: "Gipfel", water: "Brunnen" }[
      p.kind as string
    ] ?? ""
  );
}

function walkStep(min: number, km: number | null): Step {
  return {
    at: NaN,
    cls: "is-walk",
    title: `${fmtMinutes(Math.max(0, min))} gehen${km != null && km > 0.05 ? ` · ${nf1.format(km)} km` : ""}`,
  };
}
