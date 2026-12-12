import type { Route, TrackFeature } from "../types";
import {
  bestDay,
  loadWeather,
  rateDay,
  weatherText,
  LATEST_START,
  type DayRating,
  type Weather,
} from "../logic/weather";
import { escapeHtml } from "./format";
import { setPlannedDay } from "../logic/poihours";
import { fillTrip, tripHtml } from "./trip";

/**
 * "Tag planen": 7-day weather at the route's highest point (Open-Meteo) as day picker, and for the
 * chosen day the trip planner (ui/trip.ts): by train/bus or car there and back, the hike with break
 * suggestions at real POIs, and the whole day on the clock.
 */
export function plannerHtml(): string {
  return `<section class="detail-section detail-plan" aria-labelledby="plan-title">
    <h3 class="section-title" id="plan-title">Tag planen: Wetter, Anreise, Zeitplan</h3>
    <div class="plan-body" aria-live="polite"><p class="muted">Wetter wird geladen …</p></div>
  </section>`;
}

const RATING_LABEL: Record<DayRating, string> = {
  good: "gutes Wanderwetter",
  fair: "durchzogen",
  poor: "ungünstig",
};
const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
const dayFmt = new Intl.DateTimeFormat("de-CH", {
  weekday: "short",
  day: "numeric",
  month: "numeric",
});
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** highest point of the track (weather is fetched there, at its height) */
function highPoint(
  r: Route,
  t: TrackFeature | null,
): { lat: number; lon: number; z: number | null } | null {
  const p = t?.properties.profile;
  if (p && p.z.length) {
    let i = 0;
    for (let k = 1; k < p.z.length; k++) if (p.z[k] > p.z[i]) i = k;
    return { lat: p.lat[i], lon: p.lon[i], z: p.z[i] };
  }
  return r.start ? { lat: r.start.lat, lon: r.start.lon, z: r.high_point_m } : null;
}

export function fillPlanner(
  section: HTMLElement,
  r: Route,
  t: TrackFeature | null,
  alive: () => boolean,
): void {
  const body = section.querySelector<HTMLElement>(".plan-body")!;
  const hp = highPoint(r, t);
  const noWeather = (msg: string) => {
    // without weather the plan still works: today (or tomorrow if it is late), no sunset check
    const d = new Date();
    if (hhmm(d) > LATEST_START) d.setDate(d.getDate() + 1);
    setPlannedDay(iso(d));
    body.innerHTML = `<p class="muted">${msg}</p>${tripHtml()}`;
    if (t)
      fillTrip(
        body.querySelector<HTMLElement>(".trip")!,
        r,
        t,
        { date: iso(d), sunset: null },
        alive,
      );
  };
  if (!hp) {
    noWeather("Kein Standort für das Wetter bekannt.");
    return;
  }
  loadWeather(hp.lat, hp.lon, hp.z)
    .then((w) => {
      const late = hhmm(new Date()) > LATEST_START ? 1 : 0;
      if (alive()) render(body, r, t, w, bestDay(w.days, late), alive);
    })
    .catch(() => {
      if (alive())
        noWeather(
          `Wetter gerade nicht erreichbar (Open-Meteo). Zeitplan für ${hhmm(new Date()) > LATEST_START ? "morgen" : "heute"}, ohne Sonnenuntergang.`,
        );
    });
}

function render(
  body: HTMLElement,
  r: Route,
  t: TrackFeature | null,
  w: Weather,
  sel: number,
  alive: () => boolean,
): void {
  const now = w.now
    ? `<p class="plan-now"><strong>Jetzt</strong> auf ${w.elevation != null ? `${nf0.format(w.elevation)} m` : "dem höchsten Punkt"}: ${w.now.temp != null ? `${nf0.format(w.now.temp)} °C` : "–"}, ${escapeHtml(weatherText(w.now.code))}${w.now.windKmh != null ? `, Wind ${nf0.format(w.now.windKmh)} km/h` : ""}</p>`
    : "";
  const days = w.days
    .map((d, i) => {
      const rating = rateDay(d);
      const date = new Date(`${d.date}T12:00:00`);
      const label = `${dayFmt.format(date)}: ${weatherText(d.code)}, ${d.tMin != null ? nf0.format(d.tMin) : "–"} bis ${d.tMax != null ? nf0.format(d.tMax) : "–"} °C, Regen ${d.precipProb ?? "–"} %, ${RATING_LABEL[rating]}`;
      return `<button type="button" role="radio" class="plan-day is-${rating}" data-i="${i}" aria-checked="${i === sel}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        <span class="pd-day">${i === 0 ? "Heute" : escapeHtml(dayFmt.format(date).split(",")[0])}</span>
        <span class="pd-wx">${escapeHtml(weatherText(d.code))}</span>
        <span class="pd-t">${d.tMax != null ? nf0.format(d.tMax) : "–"}°<span class="muted">/${d.tMin != null ? nf0.format(d.tMin) : "–"}°</span></span>
        <span class="pd-rain">${d.precipProb ?? "–"} %</span>
      </button>`;
    })
    .join("");
  const d = w.days[sel];
  if (d) setPlannedDay(d.date);
  const detail = d
    ? `<p class="plan-verdict is-${rateDay(d)}"><strong>${escapeHtml(dayFmt.format(new Date(`${d.date}T12:00:00`)))}: ${RATING_LABEL[rateDay(d)]}</strong> – ${escapeHtml(weatherText(d.code))}, Regen ${d.precipProb ?? "–"} %${d.precipMm != null ? ` (${nf0.format(d.precipMm)} mm)` : ""}, Böen bis ${d.gustKmh != null ? nf0.format(d.gustKmh) : "–"} km/h${d.sunH != null ? `, ${nf0.format(d.sunH)} h Sonne` : ""}.</p>`
    : "";
  body.innerHTML = `${now}
    <div class="plan-days" role="radiogroup" aria-label="Tag wählen">${days}</div>
    ${detail}
    <p class="section-hint"><span>Wetter: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) für den höchsten Punkt. Bewertung = eigene Faustregel, keine Warnung.</span></p>
    ${t && d ? tripHtml() : ""}`;
  const btns = [...body.querySelectorAll<HTMLButtonElement>(".plan-day")];
  btns.forEach((b, i) => {
    b.addEventListener("click", () => {
      render(body, r, t, w, i, alive);
      body.querySelector<HTMLButtonElement>(`.plan-day[data-i="${i}"]`)?.focus();
    });
    b.addEventListener("keydown", (e) => {
      const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!k) return;
      e.preventDefault();
      btns[(i + k + btns.length) % btns.length].click();
    });
  });
  if (t && d)
    fillTrip(
      body.querySelector<HTMLElement>(".trip")!,
      r,
      t,
      { date: d.date, sunset: d.sunset, sunrise: d.sunrise ?? null },
      alive,
    );
}
