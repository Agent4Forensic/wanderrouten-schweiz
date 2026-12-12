/**
 * "Wetter unterwegs" in the day planner: forecast for each section of the planned hike at the time
 * one is there (logic/routeweather.ts), a start-time suggestion with "Übernehmen" (never applied
 * automatically), and the coloured band for the elevation profile and the map (ui/wxband.ts).
 * Shown only for a planned day with a real forecast; otherwise the panel stays empty.
 */
import "../styles/weather.css";
import type { Profile, Route } from "../types";
import {
  adviseStart,
  findingText,
  HAZARD_TEXT,
  loadModelRuns,
  loadRouteForecast,
  makeSections,
  rateSection,
  runFor,
  sectionWindows,
  zurichMs,
  type LoadedForecast,
  type ModelRun,
  type Section,
  type SectionWx,
  type StartAdvice,
} from "../logic/routeweather";
import { hmToMin, minToHm, walkProfile, type BreakStop, type Hike } from "../logic/trip";
import { reverseProfile } from "../logic/strategy";
import { escapeHtml } from "./format";
import { levelColor, setWxBand, type BandSeg } from "./wxband";

type Prof = Pick<Profile, "d" | "z" | "lon" | "lat">;

export interface WxContext {
  route: Route;
  date: string;
  sunset: string | null;
  sunrise: string | null;
  /** profile as drawn in the chart (signposted direction; there-and-back incl. the way back) */
  chart: Prof;
  /** walked the other way round */
  reverse: boolean;
  hike: Hike;
}

export interface WeatherPanel {
  update(ctx: WxContext | null): void;
  /** instant preview while the start time is being moved (no request) */
  preview(shiftMin: number): void;
}

const nf0 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 0 });
/** temperature without "-0" */
const t0 = (v: number) => nf0.format(Math.round(v) || 0);
const nf1 = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const runFmt = new Intl.DateTimeFormat("de-CH", {
  weekday: "short",
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});
const timeFmt = new Intl.DateTimeFormat("de-CH", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});
const esc = escapeHtml;
const LEVEL_TEXT = ["unauffällig", "Vorsicht", "ungünstig"] as const;
/** forecast range offered by the planner (days from today) */
const MAX_DAYS_AHEAD = 6;

function daysFromToday(date: string): number {
  const d = new Date();
  const today = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86_400_000);
}

const kmText = (a: number, b: number) => `km ${nf1.format(a)}–${nf1.format(b)}`;

interface Prepared {
  key: string;
  secs: Section[];
  /** section km in chart direction */
  chartKm: [number, number][];
  fc: Promise<LoadedForecast | null>;
}

export function createWeatherPanel(
  el: HTMLElement,
  onApply: (hm: string) => void,
  alive: () => boolean,
): WeatherPanel {
  let prep: Prepared | null = null;
  let ctx: WxContext | null = null;
  let runs: Promise<ModelRun[]> | null = null;
  let seq = 0;

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".wx-apply");
    if (b?.dataset.hm) onApply(b.dataset.hm);
  });

  const clear = () => {
    el.innerHTML = "";
    el.hidden = true;
    setWxBand(null);
  };

  function prepare(c: WxContext): Prepared {
    const L = c.chart.d[c.chart.d.length - 1] ?? 0;
    const key = `${c.route.id}|${c.date}|${c.reverse ? 1 : 0}|${Math.round(L)}|${Math.round(c.hike.walkMin)}`;
    if (prep?.key === key) return prep;
    const walking = c.reverse ? reverseProfile(c.chart) : c.chart;
    const cum = walkProfile(walking, c.hike.walkMin);
    const secs = makeSections(walking, cum);
    const chartKm = secs.map((s): [number, number] =>
      c.reverse ? [L / 1000 - s.toKm, L / 1000 - s.fromKm] : [s.fromKm, s.toKm],
    );
    const fc = loadRouteForecast(secs, c.date).catch(() => {
      throw new Error("unreachable");
    });
    fc.catch(() => undefined);
    prep = { key, secs, chartKm, fc };
    return prep;
  }

  function show(c: WxContext, shift = 0): void {
    if (!c.hike || daysFromToday(c.date) < 0 || daysFromToday(c.date) > MAX_DAYS_AHEAD) {
      clear();
      return;
    }
    const p = prepare(c);
    const my = ++seq;
    if (!el.innerHTML) {
      el.hidden = false;
      el.innerHTML = `<p class="muted small">Wetter je Abschnitt wird geladen …</p>`;
    }
    runs ??= loadModelRuns();
    void Promise.all([p.fc, runs.catch(() => [])])
      .then(([fc, rs]) => {
        if (my !== seq || !alive()) return;
        if (!fc) return clear();
        render(c, p, fc, rs, shift);
      })
      .catch(() => {
        if (my !== seq || !alive()) return;
        el.hidden = false;
        el.innerHTML = `<p class="muted small">Wetter je Abschnitt gerade nicht erreichbar (Open-Meteo) – ohne Wetter weiterplanen.</p>`;
        setWxBand(null);
      });
  }

  function render(
    c: WxContext,
    p: Prepared,
    fc: LoadedForecast,
    rs: ModelRun[],
    shift: number,
  ): void {
    const start = c.hike.start + shift;
    const timed = { start, breaks: c.hike.breaks };
    const wins = sectionWindows(p.secs, timed);
    const rated: SectionWx[] = wins.map((w, k) => rateSection(fc.points[k], w.from, w.to));
    if (rated.every((r) => r.level == null)) {
      // the walk lies outside the forecast hours (e.g. past midnight): show nothing
      el.innerHTML = "";
      el.hidden = true;
      setWxBand(null);
      return;
    }
    const sunset = c.sunset ? hmToMin(c.sunset) : null;
    const sunrise = c.sunrise ? hmToMin(c.sunrise) : null;
    const advice = adviseStart({
      secs: p.secs,
      fc,
      walkMin: c.hike.walkMin,
      breaks: c.hike.breaks as BreakStop[],
      current: start,
      sunset: sunset != null && Number.isFinite(sunset) ? sunset : null,
      sunrise: sunrise != null && Number.isFinite(sunrise) ? sunrise : null,
    });
    const end = wins[wins.length - 1]?.to ?? start;
    const run = fc.model === "icon-ch" ? runFor(rs, zurichMs(c.date, end)) : null;

    const n1 = rated.filter((r) => r.level === 1).length;
    const n2 = rated.filter((r) => r.level === 2).length;
    const worst = rated.reduce<number>((m, r) => Math.max(m, r.level ?? 0), 0);
    const sum =
      n1 + n2 === 0
        ? "auf allen Abschnitten unauffällig (nach Faustregel)"
        : [n2 ? `${n2} ungünstig` : "", n1 ? `${n1} mit Vorsicht` : ""].filter(Boolean).join(", ") +
          ` von ${rated.length} Abschnitten`;

    const items = rated
      .map((r, k) => {
        const s = p.secs[k];
        const lvl = r.level;
        const why = r.findings.length
          ? r.findings
              .slice(0, 3)
              .map((f) => findingText(f))
              .join(" · ")
          : lvl == null
            ? "keine Vorhersage für diese Zeit"
            : "nichts Auffälliges";
        return `<li class="wx-sec lv-${lvl ?? "x"}">
          <span class="wx-dot" style="background:${levelColor(lvl)}" aria-hidden="true"></span>
          <div class="wx-main">
            <div class="wx-head"><strong>${kmText(s.fromKm, s.toKm)}</strong>
              <span class="wx-time">${minToHm(r.from)}–${minToHm(r.to)}</span>
              <span class="muted">bis ${nf0.format(s.z)} m</span>
              <span class="visually-hidden">${lvl == null ? "" : LEVEL_TEXT[lvl]}</span></div>
            <div class="wx-why">${esc(why)}</div>
            ${r.hours.length ? `<div class="wx-vals">${valuesHtml(r)}</div>` : ""}
          </div>
        </li>`;
      })
      .join("");

    const adviceHtml = advice
      ? adviceBlock(advice, p, rated[advice.sec])
      : worst === 2
        ? `<p class="wx-advice muted small">Keine Startzeit zwischen Dämmerung und 12:00 senkt das Risiko deutlich (bei Tageslicht bis ans Ziel) – anderen Tag oder kürzere Route erwägen.</p>`
        : "";
    const modelTxt =
      fc.model === "icon-ch"
        ? `MeteoSchweiz ${run ? `${run.model} (Modelllauf ${runFmt.format(run.init)})` : "ICON-CH1/CH2"}`
        : "gröberes Globalmodell (Open-Meteo „best_match“) – ICON-CH reicht nicht bis zu diesem Tag";
    el.hidden = false;
    el.innerHTML = `<h5 class="wx-title">Wetter unterwegs <span class="wx-chip lv-${worst}">${esc(sum)}</span></h5>
      ${adviceHtml}
      <details class="wx-list"${worst > 0 ? " open" : ""}>
        <summary>${rated.length} Abschnitte à ca. ${nf1.format(p.secs[0].toKm - p.secs[0].fromKm)} km${worst > 0 ? "" : " – alle unauffällig"}</summary>
        <ol class="wx-secs">${items}</ol>
      </details>
      <p class="wx-src">Vorhersage = Modellschätzung, keine Warnung. Im Gebirge kann das Wetter lokal stark abweichen;
      Gewitter entstehen kleinräumig und rasch. Vor dem Start aktuelle Warnungen bei
      <a href="https://www.meteoschweiz.admin.ch/" target="_blank" rel="noopener">MeteoSchweiz</a> prüfen.
      Je Abschnitt Werte am höchsten Punkt (Temperatur auf diese Höhe umgerechnet), zur Zeit, in der man laut Zeitplan dort ist.
      Bewertung nach eigener Faustregel (Gewitter: Wettercode/CAPE, Regen: Wahrscheinlichkeit/Menge, Böen ab 50/70 km/h,
      gefühlte Temperatur, UV ab 6).
      Daten: ${esc(modelTxt)}${fc.model === "icon-ch" ? ", UV-Index aus Open-Meteo „best_match“" : ""};
      <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>
      (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>), abgerufen ${timeFmt.format(fc.at)}${fc.stale ? " – <strong>ältere gespeicherte Vorhersage</strong>, Server nicht erreichbar" : ""}.</p>`;

    const segs: BandSeg[] = rated.map((r, k) => {
      const [a, b] = p.chartKm[k];
      const s = p.secs[k];
      return {
        fromKm: Math.min(a, b),
        toKm: Math.max(a, b),
        level: r.level,
        label: `${kmText(s.fromKm, s.toKm)} · ${minToHm(r.from)}–${minToHm(r.to)}: ${
          r.findings.length
            ? r.findings
                .slice(0, 2)
                .map((f) => findingText(f))
                .join(", ")
            : r.level == null
              ? "keine Vorhersage"
              : "unauffällig"
        }`,
        coords: s.coords,
      };
    });
    setWxBand({ routeId: c.route.id, segs });
  }

  return {
    update(c) {
      ctx = c;
      if (!c) {
        seq++;
        clear();
        return;
      }
      show(c);
    },
    preview(shift) {
      if (ctx) show(ctx, shift);
    },
  };
}

function valuesHtml(r: SectionWx): string {
  const hs = r.hours;
  const nums = (f: (h: (typeof hs)[number]) => number | null) =>
    hs.map(f).filter((x): x is number => x != null);
  const t = nums((h) => h.temp);
  const fe = nums((h) => h.feels);
  const pr = nums((h) => h.prob);
  const mm = nums((h) => h.mm);
  const gu = nums((h) => h.gust);
  const uv = nums((h) => h.uv);
  const sun = nums((h) => h.sunMin);
  const cape = nums((h) => h.cape);
  const max = (a: number[]) => Math.max(...a);
  const min = (a: number[]) => Math.min(...a);
  const parts: string[] = [];
  if (t.length) {
    const a = t0(min(t));
    const b = t0(max(t));
    parts.push(`${a === b ? a : `${a} bis ${b}`} °C`);
  }
  if (fe.length) {
    const hot = max(fe) >= 20;
    parts.push(`gefühlt ${t0(hot ? max(fe) : min(fe))} °C`);
  }
  if (pr.length) parts.push(`Regen ${nf0.format(max(pr))} %`);
  if (mm.length && max(mm) > 0) parts.push(`${nf1.format(mm.reduce((a, b) => a + b, 0))} mm`);
  if (cape.length && max(cape) >= 100) parts.push(`CAPE ${nf0.format(max(cape))} J/kg`);
  if (gu.length) parts.push(`Böen ${nf0.format(max(gu))} km/h`);
  if (uv.length) parts.push(`UV ${nf0.format(max(uv))}`);
  if (sun.length)
    parts.push(`Sonne ${nf0.format((sun.reduce((a, b) => a + b, 0) / (sun.length * 60)) * 100)} %`);
  return esc(parts.join(" · "));
}

function adviceBlock(a: StartAdvice, p: Prepared, r: SectionWx | undefined): string {
  const s = p.secs[a.sec];
  const earlier = a.start < a.current;
  const hm = minToHm(a.start);
  // first hour of that hazard in the section (the score names the heaviest hour)
  const hour = r?.findings.find((f) => f.hazard === a.hazard)?.hour ?? a.hour;
  const what = `${HAZARD_TEXT[a.hazard][1]} ab ${hour} Uhr bei ${kmText(s.fromKm, s.toKm)} (bis ${nf0.format(s.z)} m)`;
  return `<div class="wx-advice" role="note">
    <p><strong>Vorschlag: ${earlier ? "Früher" : "Später"} starten – um ${hm} am Start</strong> statt ${minToHm(a.current)},
    um ${esc(what)} zu meiden.</p>
    <p class="muted small">Berechnet über Startzeiten ${minToHm(a.earliest)}–${minToHm(a.latest)} (alle 10 min, nicht vor der Dämmerung, Ziel mindestens 30 min vor Sonnenuntergang) mit derselben Faustregel; geschätztes Risiko
    ${nf1.format(a.currentScore)} → ${nf1.format(a.score)} Punkte. Nur ein Vorschlag aus einer Vorhersage – wird nicht automatisch übernommen.</p>
    <button type="button" class="btn wx-apply" data-hm="${hm}" title="Setzt „Am Start um“ auf ${hm}">Übernehmen: am Start um ${hm}</button>
  </div>`;
}
