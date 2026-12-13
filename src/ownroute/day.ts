/**
 * The whole day of an own route (DECISIONS Nr. 93): leave home → by car to a public car park in
 * the valley, or by bus/train to the nearest stop → walk to the Start → the sections on foot and by
 * mountain railway → back to the car (or the stop) → home. Built from the existing pieces of the
 * day planner (Nr. 63, 71, 77): "Mein Zuhause", timetable (transport.opendata.ch), driving time
 * (OSRM), walks between stop/car park and trail over the network or as labelled estimate.
 *
 * Rides: departure and arrival from the timetable when both stations have a timetable stop
 * (≤ 150 m); otherwise the OSM travel time with "Abfahrtszeiten ungeprüft"; without one the ride
 * adds no time and says so. Opening hours: OSM `opening_hours` evaluated for the day and time where
 * the parser understands them, else shown verbatim; missing → "ungeprüft". Nothing is made up.
 *
 * Pure logic: every request goes through the injected `DayServices` (tests use fakes).
 */
import type { Connection } from "../logic/connections";
import type { Drive } from "../logic/car";
import { fmtMinutes, firstRide } from "../logic/connections";
import { walkBasis, walkMeta, type StopWalk } from "../logic/access";
import {
  BREAK_MIN,
  dayMinToQuery,
  hmToMin,
  isoToDayMin,
  minToHm,
  pickOutbound,
  pickReturn,
  type TripPrefs,
} from "../logic/trip";
import { parseOpeningHours, spansOn, spansText, stateDuring } from "../logic/openinghours";
import { distM } from "./stats";
import { parkingFacts } from "../logic/travel";
import type { Ride } from "./rides";

export type Ll = { lon: number; lat: number };
export type Place = Ll & { name: string };

export interface DayOrigin extends Place {
  /** timetable name of the home stop, if known ("Mein Zuhause") */
  station: string | null;
}

export type DayPart =
  | { kind: "walk"; from: string; to: string; minutes: number; km: number }
  | { kind: "ride"; ride: Ride; hours: { name: string; oh: string | null }[] };

export interface DayServices {
  drive(from: Ll, to: Ll): Promise<Drive | null>;
  connections(
    from: string,
    to: string,
    date: string,
    time: string,
    arrival?: boolean,
  ): Promise<Connection[]>;
  /** nearest timetable stop with position (transport.opendata.ch), null if none near */
  stopNear(p: Ll): Promise<Place | null>;
  /** walk between two points (network or labelled estimate); null = under 50 m */
  walk(a: Ll, b: Ll): Promise<StopWalk | null>;
  /** timetable stops of the first and last station of a ride (≤ 150 m), null if not found */
  rideStops(r: Ride): Promise<{ from: string; to: string } | null>;
}

export interface DayInput {
  /** YYYY-MM-DD */
  date: string;
  prefs: TripPrefs;
  origin: DayOrigin | null;
  start: Place;
  end: Place;
  parts: DayPart[];
  /**
   * break suggestions (estimate, rule of thumb of the catalogue day planner, logic/trip.ts
   * `planBreaks`): walking minutes from the start of the walk, length, km and place; empty or
   * missing = without breaks
   */
  breaks?: DayBreak[];
  /** car park chosen for the car (public car park, OSM; fee/capacity as tagged), null = none known */
  park: (Place & { fee?: string; capacity?: string }) | null;
}

export interface DayBreak {
  /** walking minutes from the start of the walk (rides do not count) */
  walkMin: number;
  minutes: number;
  /** km of walking from the start */
  km: number;
  title: string;
  /** where the walk before the break ends ("Berghaus X", "ungefähr Halbzeit") */
  place: string;
  lines: string[];
}

export interface DayStep {
  at: number;
  until?: number;
  leg: "out" | "hike" | "back";
  cls: string;
  title: string;
  lines: string[];
  /** shown muted / as warning */
  warn?: boolean;
}

export interface DayResult {
  steps: DayStep[];
  notes: string[];
  hikeStart: number;
  hikeEnd: number;
  leave: number | null;
  home: number | null;
  walkMin: number;
  rideMin: number;
  waitMin: number;
  /** rides whose time is not in the plan (no timetable, no OSM time) */
  ridesUnknown: number;
  /** minutes of the planned breaks (0 = without breaks) */
  breakMin: number;
  attrib: ("pt" | "car")[];
}

/** a car park this far from the end still counts as "back to the car on foot" */
export const CAR_WALK_BACK_M = 2000;
/** minutes between parking and the first ride (ticket, finding the station) – rule of thumb */
export const PARK_BUFFER_MIN = 5;

const nf1 = new Intl.NumberFormat("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function rideLine(c: Connection, date: string): string[] {
  const r = firstRide(c);
  const plat = r?.platform ?? c.platform ?? null;
  const line = (c.legs ?? []).filter((l) => l.line).map((l) => l.line!);
  return [
    `${r?.line ?? (line[0] || c.products.join(", "))}${r?.direction ? ` Richtung ${r.direction}` : ""}${plat ? `, ${/^[A-Z]$/.test(plat) ? "Kante" : "Gleis"} ${plat}` : ""}`,
    `${fmtMinutes(c.minutes)} Fahrt · ${c.transfers ? `${c.transfers}× umsteigen` : "direkt"} · an ${minToHm(isoToDayMin(c.arrival, date))}`,
  ];
}

const walkStep = (
  w: StopWalk,
  at: number,
  from: string,
  to: string,
  leg: DayStep["leg"],
): DayStep => ({
  at,
  until: at + w.min,
  leg,
  cls: "is-access",
  title: `Fussweg ${from} → ${to}`,
  lines: [walkMeta(w), walkBasis(w)],
});

const driveText = (d: Drive) =>
  `${fmtMinutes(d.minutes)} · ${Math.round(d.km)} km (ohne Verkehr, Schätzung)`;

/** opening hours of the lifts of a ride at `at` (minutes) on `date`: lines and a warning flag */
export function rideHoursLines(
  hours: { name: string; oh: string | null }[],
  date: string,
  at: number,
): { lines: string[]; closed: boolean } {
  const lines: string[] = [];
  let closed = false;
  // one line per lift and hours (a chained lift is several OSM ways with the same name)
  const seen = new Set<string>();
  hours = hours.filter((h) => {
    const k = `${h.name}\u0000${h.oh ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  for (const h of hours) {
    const who = hours.length > 1 ? `${h.name}: ` : "";
    if (!h.oh) {
      lines.push(`${who}Betriebszeiten ungeprüft (nicht in OSM erfasst)`);
      continue;
    }
    const p = parseOpeningHours(h.oh);
    if (!p) {
      lines.push(`${who}Betriebszeiten laut OSM: ${h.oh} (nicht ausgewertet)`);
      continue;
    }
    const st = stateDuring(p, date, at);
    if (st === "closed") closed = true;
    lines.push(
      `${who}laut OSM ${st === "closed" ? "um " + minToHm(at) + " nicht in Betrieb" : "in Betrieb"} (${spansText(spansOn(p, date))})`,
    );
  }
  return { lines, closed };
}

export async function planDay(inp: DayInput, sv: DayServices): Promise<DayResult> {
  const { date, prefs, origin } = inp;
  const anchor = hmToMin(prefs.time);
  const arrive = prefs.anchor === "arrive";
  const steps: DayStep[] = [];
  const notes: string[] = [];
  const attrib = new Set<"pt" | "car">();
  let leave: number | null = null;
  let home: number | null = null;
  let t = anchor;
  const car = prefs.mode === "car";
  let originStop: string | null = null;
  const carAt: Place = inp.park ?? inp.start;

  // ---------------------------------------------------------------- way there
  if (!origin) {
    notes.push(
      "Für Hin- und Rückreise oben „Mein Zuhause“ festlegen (oder „Start ab“ wählen). Bis dahin beginnt der Zeitplan am Start.",
    );
  } else if (car) {
    attrib.add("car");
    if (!inp.park)
      notes.push(
        "Kein öffentlicher Parkplatz (OpenStreetMap) in der Nähe des Starts erfasst – Fahrzeit bis zum Start, Parkplatz vor Ort suchen.",
      );
    try {
      const [d, wIn] = await Promise.all([
        sv.drive(origin, carAt),
        inp.park ? sv.walk(inp.park, inp.start) : Promise.resolve(null),
      ]);
      if (!d) notes.push("Keine Autoroute gefunden.");
      else {
        const wi = wIn?.min ?? 0;
        const need = Math.ceil(d.minutes) + wi;
        if (arrive) {
          leave = Math.floor((anchor - need) / 5) * 5;
          t = anchor;
        } else {
          leave = anchor;
          t = anchor + need;
        }
        steps.push({
          at: leave,
          leg: "out",
          cls: "is-travel",
          title: `Losfahren ab ${origin.name}`,
          lines: [
            `Auto bis ${inp.park ? `Parkplatz ${inp.park.name}` : inp.start.name}${inp.park ? ` (öffentlich laut OpenStreetMap, ${parkingFacts(inp.park.fee, inp.park.capacity)})` : ""}`,
            driveText(d),
          ],
        });
        if (wIn) steps.push(walkStep(wIn, t - wi, `Parkplatz`, inp.start.name, "out"));
      }
    } catch {
      notes.push("Anfahrt gerade nicht berechenbar (Routing nicht erreichbar).");
    }
  } else {
    attrib.add("pt");
    try {
      const stop = await sv.stopNear(inp.start);
      originStop = origin.station ?? (await sv.stopNear(origin))?.name ?? null;
      if (!stop || !originStop)
        notes.push(
          "Keine Haltestelle beim Start oder beim Zuhause gefunden – Anreise selbst suchen.",
        );
      else {
        const wIn = await sv.walk(stop, inp.start);
        const wi = wIn?.min ?? 0;
        const time = arrive ? minToHm(Math.max(0, anchor - wi)) : prefs.time;
        const cs = await sv.connections(originStop, stop.name, date, time, arrive);
        const c = pickOutbound(cs, date, { ...prefs, time });
        if (!c) notes.push("Keine passende ÖV-Verbindung gefunden – Zeit ändern.");
        else {
          leave = isoToDayMin(c.departure, date);
          const atStop = isoToDayMin(c.arrival, date);
          t = atStop + wi;
          steps.push({
            at: leave,
            until: atStop,
            leg: "out",
            cls: "is-travel",
            title: `Abfahrt ab ${originStop}`,
            lines: [...rideLine(c, date), `bis ${stop.name}`],
          });
          if (wIn) steps.push(walkStep(wIn, atStop, stop.name, inp.start.name, "out"));
        }
      }
    } catch {
      notes.push("Fahrplan gerade nicht erreichbar.");
    }
  }

  // ---------------------------------------------------------------- the hike
  const hikeStart = t;
  steps.push({ at: t, leg: "hike", cls: "is-start", title: `Start: ${inp.start.name}`, lines: [] });
  let walkMin = 0;
  let rideMin = 0;
  let waitMin = 0;
  let ridesUnknown = 0;
  let breakMin = 0;
  let walkKm = 0;
  const breaks = [...(inp.breaks ?? [])].sort((a, b) => a.walkMin - b.walkMin);
  for (const p of inp.parts) {
    if (p.kind === "walk") {
      const m = Math.round(p.minutes);
      // breaks inside this walk split it: walk to the break, the break, walk on
      let doneMin = 0;
      let doneKm = 0;
      for (const b of breaks) {
        const off = Math.round(b.walkMin) - walkMin;
        if (off <= doneMin || off >= m) continue;
        const km = Math.max(0, Math.min(p.km, b.km - walkKm));
        steps.push({
          at: t,
          until: t + off - doneMin,
          leg: "hike",
          cls: "is-walk",
          title: `Zu Fuss bis ${b.place}`,
          lines: [`${fmtMinutes(off - doneMin)} · ${nf1.format(Math.max(0, km - doneKm))} km`],
        });
        t += off - doneMin;
        steps.push({
          at: t,
          until: t + b.minutes,
          leg: "hike",
          cls: "is-break",
          title: b.title,
          lines: [`${minToHm(t)}–${minToHm(t + b.minutes)} · ${b.minutes} min`, ...b.lines],
        });
        t += b.minutes;
        breakMin += b.minutes;
        doneMin = off;
        doneKm = km;
      }
      steps.push({
        at: t,
        until: t + m - doneMin,
        leg: "hike",
        cls: "is-walk",
        title: `Zu Fuss bis ${p.to}`,
        lines: [`${fmtMinutes(m - doneMin)} · ${nf1.format(Math.max(0, p.km - doneKm))} km`],
      });
      t += m - doneMin;
      walkMin += m;
      walkKm += p.km;
      continue;
    }
    const r = p.ride;
    const lines: string[] = [];
    let warn = false;
    let dep = t;
    let arr: number | null = null;
    try {
      const stops = await sv.rideStops(r);
      if (stops) {
        attrib.add("pt");
        const q = dayMinToQuery(date, t);
        const c = pickReturn(await sv.connections(stops.from, stops.to, q.date, q.time), date, t);
        if (c) {
          dep = isoToDayMin(c.departure, date);
          arr = isoToDayMin(c.arrival, date);
          lines.push(
            `Abfahrt ${minToHm(dep)}, an ${minToHm(arr)} (Fahrplan ${stops.from} → ${stops.to})`,
          );
        } else
          lines.push(
            `Keine Fahrt ${stops.from} → ${stops.to} ab ${minToHm(t)} im Fahrplan gefunden`,
          );
        if (!c) warn = true;
      }
    } catch {
      lines.push("Fahrplan gerade nicht erreichbar");
    }
    if (arr == null) {
      if (r.minutes != null) {
        arr = t + Math.round(r.minutes);
        lines.push(
          `Fahrzeit laut OSM ${Math.round(r.minutes)} min · Abfahrtszeiten ungeprüft, Wartezeit nicht eingerechnet`,
        );
      } else {
        ridesUnknown++;
        lines.push("Fahrzeit nicht erfasst – im Zeitplan nicht eingerechnet (ungeprüft)");
      }
    }
    const h = rideHoursLines(p.hours, date, dep);
    lines.push(...h.lines);
    if (h.closed) {
      warn = true;
      notes.push(
        `${r.name}: laut OpenStreetMap um ${minToHm(dep)} nicht in Betrieb – Betriebszeiten beim Betreiber prüfen.`,
      );
    }
    waitMin += Math.max(0, dep - t);
    rideMin += arr != null ? arr - dep : 0;
    steps.push({
      at: dep,
      until: arr ?? undefined,
      leg: "hike",
      cls: "is-ride",
      title: `Mit der Bahn: ${r.name} – ${r.from.name} → ${r.to.name}`,
      lines,
      warn,
    });
    t = arr ?? dep;
  }
  const hikeEnd = t;
  steps.push({ at: t, leg: "hike", cls: "is-end", title: `Ziel: ${inp.end.name}`, lines: [] });

  // ---------------------------------------------------------------- way back
  if (origin && car && leave != null) {
    try {
      let at: number | null = t;
      const far = distM(inp.end.lon, inp.end.lat, carAt.lon, carAt.lat) > CAR_WALK_BACK_M;
      if (far) {
        // back to the car by bus/train
        attrib.add("pt");
        const [sEnd, sCar] = await Promise.all([sv.stopNear(inp.end), sv.stopNear(carAt)]);
        if (!sEnd || !sCar || sEnd.name === sCar.name) {
          notes.push(
            "Das Ziel liegt weit vom Parkplatz; eine ÖV-Verbindung zurück zum Auto ist nicht bekannt.",
          );
          at = null;
        } else {
          const wOut = await sv.walk(inp.end, sEnd);
          const ready = t + (wOut?.min ?? 0);
          const q = dayMinToQuery(date, ready);
          const c = pickReturn(
            await sv.connections(sEnd.name, sCar.name, q.date, q.time),
            date,
            ready,
          );
          if (!c) {
            notes.push("Keine ÖV-Verbindung zurück zum Auto gefunden.");
            at = null;
          } else {
            if (wOut) steps.push(walkStep(wOut, t, inp.end.name, sEnd.name, "back"));
            const arr = isoToDayMin(c.arrival, date);
            steps.push({
              at: isoToDayMin(c.departure, date),
              until: arr,
              leg: "back",
              cls: "is-travel",
              title: `Mit ÖV zurück zum Auto ab ${sEnd.name}`,
              lines: [...rideLine(c, date), `bis ${sCar.name}`],
            });
            const wCar = await sv.walk(sCar, carAt);
            if (wCar) steps.push(walkStep(wCar, arr, sCar.name, "Parkplatz", "back"));
            at = arr + (wCar?.min ?? 0);
          }
        }
      } else {
        const wOut = inp.park ? await sv.walk(inp.end, inp.park) : null;
        if (wOut) steps.push(walkStep(wOut, t, inp.end.name, "Parkplatz", "back"));
        at = t + (wOut?.min ?? 0);
      }
      if (at != null) {
        const d = await sv.drive(carAt, origin);
        if (d) {
          steps.push({
            at,
            leg: "back",
            cls: "is-travel",
            title: `Heimfahrt ab ${inp.park ? `Parkplatz ${inp.park.name}` : inp.start.name}`,
            lines: [driveText(d)],
          });
          home = at + Math.ceil(d.minutes);
        } else notes.push("Keine Autoroute für die Heimfahrt gefunden.");
      }
    } catch {
      notes.push("Rückweg gerade nicht berechenbar (Fahrplan oder Routing nicht erreichbar).");
    }
  } else if (origin && !car && originStop) {
    try {
      const sEnd = await sv.stopNear(inp.end);
      if (!sEnd) notes.push("Keine Haltestelle beim Ziel gefunden.");
      else {
        const wOut = await sv.walk(inp.end, sEnd);
        const ready = t + (wOut?.min ?? 0);
        const q = dayMinToQuery(date, ready);
        const c = pickReturn(
          await sv.connections(sEnd.name, originStop, q.date, q.time),
          date,
          ready,
        );
        if (!c) notes.push("Keine Rückverbindung gefunden.");
        else {
          if (wOut) steps.push(walkStep(wOut, t, inp.end.name, sEnd.name, "back"));
          steps.push({
            at: isoToDayMin(c.departure, date),
            until: isoToDayMin(c.arrival, date),
            leg: "back",
            cls: "is-travel",
            title: `Rückfahrt ab ${sEnd.name}`,
            lines: rideLine(c, date),
          });
          home = isoToDayMin(c.arrival, date);
        }
      }
    } catch {
      notes.push("Fahrplan für die Rückfahrt gerade nicht erreichbar.");
    }
  }
  if (home != null && origin)
    steps.push({
      at: home,
      leg: "back",
      cls: "is-home",
      title: `Zurück in ${origin.name}`,
      lines: [],
    });
  if (ridesUnknown)
    notes.push(
      `${ridesUnknown === 1 ? "Eine Bahnfahrt hat" : `${ridesUnknown} Bahnfahrten haben`} keine erfasste Fahrzeit – der Zeitplan ist dort zu knapp.`,
    );
  notes.push(
    breakMin
      ? `Pausen sind eine Schätzung nach der Faustregel des Tagesplaners (ab 2½ h Gehzeit Mittag ${BREAK_MIN.lunch} min an einer Hütte oder einem Restaurant nahe Halbzeit, sonst ${BREAK_MIN.picnic} min Picknick; kurze Pausen ${BREAK_MIN.short} min; Orte aus OpenStreetMap). Gehzeit nach Schweizer Formel ohne Pausen.`
      : "Ohne Pausen gerechnet; Gehzeit nach Schweizer Formel.",
  );
  return {
    steps,
    notes,
    hikeStart,
    hikeEnd,
    leave,
    home,
    walkMin,
    rideMin,
    waitMin,
    ridesUnknown,
    breakMin,
    attrib: [...attrib],
  };
}
