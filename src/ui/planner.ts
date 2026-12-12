import { getState } from "../state/store";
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
import {
  fastest,
  fmtMinutes,
  loadConnections,
  nearestStation,
  returnTime,
  type Connection,
} from "../logic/connections";
import { escapeHtml } from "./format";

/**
 * "Tag planen": 7-day weather at the route's highest point (Open-Meteo) as day picker, and for the
 * chosen day the real train/bus connections there and back (transport.opendata.ch), with the
 * return trip after walking time plus breaks.
 */
export function plannerHtml(): string {
  return `<section class="detail-section detail-plan" aria-labelledby="plan-title">
    <h3 class="section-title" id="plan-title">Tag planen: Wetter und ÖV</h3>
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
const timeFmt = new Intl.DateTimeFormat("de-CH", { hour: "2-digit", minute: "2-digit" });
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
  if (!hp) {
    body.innerHTML = `<p class="muted">Kein Standort für das Wetter bekannt.</p>`;
    return;
  }
  loadWeather(hp.lat, hp.lon, hp.z)
    .then((w) => {
      const late = hhmm(new Date()) > LATEST_START ? 1 : 0;
      if (alive()) render(body, r, w, bestDay(w.days, late), alive);
    })
    .catch(() => {
      if (alive())
        body.innerHTML = `<p class="muted">Wetter gerade nicht erreichbar (Open-Meteo). Später erneut öffnen.</p>`;
    });
}

function render(body: HTMLElement, r: Route, w: Weather, sel: number, alive: () => boolean): void {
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
  const detail = d
    ? `<p class="plan-verdict is-${rateDay(d)}"><strong>${escapeHtml(dayFmt.format(new Date(`${d.date}T12:00:00`)))}: ${RATING_LABEL[rateDay(d)]}</strong> – ${escapeHtml(weatherText(d.code))}, Regen ${d.precipProb ?? "–"} %${d.precipMm != null ? ` (${nf0.format(d.precipMm)} mm)` : ""}, Böen bis ${d.gustKmh != null ? nf0.format(d.gustKmh) : "–"} km/h${d.sunH != null ? `, ${nf0.format(d.sunH)} h Sonne` : ""}.</p>`
    : "";
  body.innerHTML = `${now}
    <div class="plan-days" role="radiogroup" aria-label="Tag wählen">${days}</div>
    ${detail}
    <div class="plan-pt"><p class="muted">Verbindungen werden geladen …</p></div>
    <p class="section-hint">Wetter: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) für den höchsten Punkt. Bewertung = eigene Faustregel, keine Warnung. Fahrplan: <a href="https://transport.opendata.ch/" target="_blank" rel="noopener">transport.opendata.ch</a>.</p>`;
  const btns = [...body.querySelectorAll<HTMLButtonElement>(".plan-day")];
  btns.forEach((b, i) => {
    b.addEventListener("click", () => {
      render(body, r, w, i, alive);
      body.querySelector<HTMLButtonElement>(`.plan-day[data-i="${i}"]`)?.focus();
    });
    b.addEventListener("keydown", (e) => {
      const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!k) return;
      e.preventDefault();
      btns[(i + k + btns.length) % btns.length].click();
    });
  });
  if (d)
    void renderConnections(
      body.querySelector<HTMLElement>(".plan-pt")!,
      r,
      d.date,
      d.sunset,
      alive,
    );
}

async function renderConnections(
  el: HTMLElement,
  r: Route,
  date: string,
  sunset: string | null,
  alive: () => boolean,
): Promise<void> {
  const from = getState().filters.start;
  if (!from) {
    el.innerHTML = `<p class="muted">Für Hin- und Rückfahrt oben bei „Start ab“ einen Ort wählen.</p>`;
    return;
  }
  const loop = r.type !== "one-way";
  const toStop = r.pt_start;
  const backStop = loop ? r.pt_start : r.pt_end;
  if (!toStop) {
    el.innerHTML = `<p class="muted">Keine Haltestelle am Start bekannt – Verbindung über die Links oben suchen.</p>`;
    return;
  }
  try {
    const origin = from.kind === "geo" ? await nearestStation(from.lat, from.lon) : from.name;
    if (!origin) throw new Error("keine Haltestelle beim Standort");
    // leave at 07:30 (today: now, unless it is too late for a hike)
    const today = iso(new Date());
    const nowHm = hhmm(new Date());
    if (date === today && nowHm > LATEST_START) {
      el.innerHTML = `<p class="muted">Heute ist es für einen Start zu spät – wähle oben einen anderen Tag.</p>`;
      return;
    }
    const time = date === today && nowHm > "07:30" ? nowHm : "07:30";
    const there = fastest(await loadConnections(origin, toStop, date, time));
    if (!alive()) return;
    let back: Connection | null = null;
    let backAt: Date | null = null;
    if (there && backStop && r.duration_h != null) {
      backAt = returnTime(there.arrival, r.duration_h);
      back = fastest(await loadConnections(backStop, origin, iso(backAt), hhmm(backAt)));
      if (!alive()) return;
    }
    const line = (label: string, c: Connection | null, a: string, b: string) =>
      c
        ? `<div><dt>${label}</dt><dd><strong>${fmtMinutes(c.minutes)}</strong> · ab ${timeFmt.format(new Date(c.departure))} ${escapeHtml(a)} → an ${timeFmt.format(new Date(c.arrival))} ${escapeHtml(b)} · ${c.transfers ? `${c.transfers}× umsteigen` : "direkt"}${c.products.length ? `<span class="muted"> (${escapeHtml(c.products.join(", "))})</span>` : ""}</dd></div>`
        : `<div><dt>${label}</dt><dd class="muted">keine Verbindung gefunden</dd></div>`;
    const total = there && back ? there.minutes + back.minutes : null;
    el.innerHTML = `<dl class="travel-ends plan-conn">
        ${line("Hinfahrt", there, origin, toStop)}
        ${backStop ? line("Rückfahrt", back, backStop, origin) : ""}
      </dl>
      ${
        backAt && r.duration_h != null
          ? `<p class="muted plan-note">Rückfahrt nach ${fmtMinutes(r.duration_h * 60)} Gehzeit plus Pausen, frühestens ${timeFmt.format(backAt)}.${total != null ? ` Unterwegs mit ÖV insgesamt ${fmtMinutes(total)}.` : ""}</p>${
              sunset && hhmm(backAt) > sunset
                ? `<p class="plan-verdict is-poor">Achtung: Ankunft am Ziel erst nach Sonnenuntergang (${escapeHtml(sunset)}). Früher starten oder kürzere Route wählen.</p>`
                : ""
            }`
          : ""
      }`;
  } catch {
    if (alive())
      el.innerHTML = `<p class="muted">Fahrplan gerade nicht erreichbar – Verbindung über die Links oben suchen.</p>`;
  }
}
