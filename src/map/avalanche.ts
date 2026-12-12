/**
 * Tactical layer "Lawinenbulletin SLF" (DECISIONS Nr. 86): the danger level per warning region of
 * the official SLF avalanche bulletin as coloured areas (colours of the bulletin), a click shows
 * level, elevations, aspects, validity and the link to the full bulletin.
 *
 * - Loaded only when switched on (nothing at start), cache-first through `cachedJson` (browser:
 *   IndexedDB + fetch; desktop: Rust `wr-net`, host `aws.slf.ch` path `/api/bulletin/` allowed).
 *   A stored answer is refreshed after the announced next issue.
 * - Validity always visible (status box on the map). Expired or not yet valid: no colours, a clear
 *   note instead (the SLF asks for current content). No active bulletin (summer): a note.
 * - Never an own assessment: "Ersetzt keine Lawinenbeurteilung" in the status box, legend, popup.
 *
 * Hook-up (kept out of overlays.ts / mapControls.ts on purpose, see the report):
 *   const ava = attachAvalanche(map, { legend: document.getElementById("legend") });
 *   … toggle: ava.setVisible(on)
 */
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MlMap, MapLayerMouseEvent } from "maplibre-gl";
import { cachedJson } from "../data/apicache";
import {
  LEVEL_COLOR,
  LEVEL_LABEL,
  SLF_ATTRIBUTION,
  SLF_BULLETIN_PAGE,
  SLF_BULLETIN_URL,
  SLF_FEEDBACK_URL,
  aspectRoseSvg,
  fmtTime,
  mapFeatures,
  parseBulletin,
  refreshTtl,
  statusLine,
  validity,
  type Bulletin,
  type RawBulletin,
  type Region,
} from "../logic/avalanche";
import "../styles/avalanche.css";

export const AVA_SRC = "avalanche";
export const AVA_FILL = "avalanche-fill";
export const AVA_LINE = "avalanche-line";
/** stored answers count for at most this long (the SLF issues at 08:00 and 17:00, sometimes more) */
const MAX_AGE_MS = 30 * 60 * 1000;
/** while visible: look again this often (validity end, next issue) */
const CHECK_MS = 5 * 60 * 1000;

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export interface AvalancheHandle {
  setVisible(on: boolean): void;
  isVisible(): boolean;
  /** load (cache-first) and redraw; resolves when done */
  refresh(): Promise<void>;
  /** last parsed bulletin (null before the first load) */
  bulletin(): Bulletin | null;
}

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; b: Bulletin; at: number; stale: boolean };

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Fill colour: the colour of the bulletin; no level → no fill. */
const FILL_COLOR = [
  "case",
  [">", ["get", "lvl"], 0],
  ["coalesce", ["get", "col"], LEVEL_COLOR[3]],
  "rgba(0,0,0,0)",
] as unknown as maplibregl.ExpressionSpecification;

/** Where to put the layer: below the slope layer, the trail network or the routes. */
function beforeLayer(map: MlMap, wanted?: string): string | undefined {
  for (const id of [wanted, "slope30", "trailslope-line", "tk-trail-road", "routes-casing"])
    if (id && map.getLayer(id)) return id;
  return undefined;
}

export function attachAvalanche(
  map: MlMap,
  opts: { legend?: HTMLElement | null; beforeId?: string; now?: () => number } = {},
): AvalancheHandle {
  const now = opts.now ?? Date.now;
  let visible = false;
  let state: State = { kind: "idle" };
  let raw: RawBulletin | null = null;
  let seq = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let popup: maplibregl.Popup | null = null;

  const add = () => {
    if (!map.getSource(AVA_SRC))
      map.addSource(AVA_SRC, { type: "geojson", data: EMPTY, attribution: SLF_ATTRIBUTION });
    const before = beforeLayer(map, opts.beforeId);
    if (!map.getLayer(AVA_FILL))
      map.addLayer(
        {
          id: AVA_FILL,
          type: "fill",
          source: AVA_SRC,
          paint: { "fill-color": FILL_COLOR, "fill-opacity": 0.42 },
        },
        before,
      );
    if (!map.getLayer(AVA_LINE))
      map.addLayer(
        {
          id: AVA_LINE,
          type: "line",
          source: AVA_SRC,
          paint: {
            "line-color": "#3c3f3d",
            "line-opacity": 0.55,
            "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.5, 12, 1.5],
          },
        },
        before,
      );
    for (const id of [AVA_FILL, AVA_LINE])
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  };
  if (map.isStyleLoaded()) add();
  else map.once("load", add);
  map.on("styledata", () => {
    if (map.getLayer(AVA_FILL)) return;
    try {
      add();
      draw();
    } catch {
      /* style not ready yet; the next styledata event retries */
    }
  });

  /* ---------- status box on the map ---------- */
  const box = document.createElement("div");
  box.className = "ava-status";
  box.setAttribute("role", "status");
  box.hidden = true;
  map.getContainer().append(box);

  const renderStatus = () => {
    box.hidden = !visible;
    if (!visible) return;
    const t = now();
    let line: string;
    let cls = "";
    if (state.kind === "loading" || state.kind === "idle") line = "Lawinenbulletin wird geladen …";
    else if (state.kind === "error") {
      line = `Lawinenbulletin nicht verfügbar (${esc(state.message)}). Keine Daten – nicht „sicher“.`;
      cls = "ava-warn";
    } else {
      const v = validity(state.b, t);
      line = esc(statusLine(state.b, t));
      if (v !== "valid" && v !== "none") {
        cls = "ava-warn";
        line += " – Karte zeigt keine Gefahrenstufen.";
      }
      if (state.stale) {
        cls = "ava-warn";
        line += ` · gespeicherte Ausgabe (abgerufen ${esc(fmtTime(state.at))}, Server nicht erreichbar)`;
      }
    }
    box.className = `ava-status ${cls}`.trim();
    box.innerHTML = `<p class="ava-status-head"><strong>Lawinenbulletin SLF</strong> · ${line}</p>
      <p class="ava-status-note">Ersetzt keine Lawinenbeurteilung vor Ort. Quelle: ${SLF_ATTRIBUTION} ·
      <a href="${SLF_BULLETIN_PAGE}" target="_blank" rel="noopener noreferrer">Bulletin beim SLF</a></p>`;
  };

  /* ---------- legend ---------- */
  const syncLegend = () => {
    const body = opts.legend?.querySelector(".legend-body");
    if (body && !body.querySelector(".legend-avalanche"))
      body.insertAdjacentHTML("beforeend", avalancheLegendHtml());
    const el = document.querySelector<HTMLElement>(".legend-avalanche");
    if (el) el.hidden = !visible;
  };

  /* ---------- data ---------- */
  const draw = () => {
    const srcObj = map.getSource(AVA_SRC) as GeoJSONSource | undefined;
    if (!srcObj) return;
    const ok = state.kind === "ready" && validity(state.b, now()) === "valid";
    srcObj.setData(ok && state.kind === "ready" ? mapFeatures(raw, state.b) : EMPTY);
  };

  async function refresh(): Promise<void> {
    const my = ++seq;
    if (state.kind !== "ready") state = { kind: "loading" };
    renderStatus();
    try {
      let res = await cachedJson<RawBulletin>(SLF_BULLETIN_URL, { ttlMs: MAX_AGE_MS });
      let b = parseBulletin(res.data);
      // stored before the next issue / end of validity: ask once more
      const ttl = refreshTtl(b, res.at, now(), MAX_AGE_MS);
      if (ttl < MAX_AGE_MS && !res.stale) {
        res = await cachedJson<RawBulletin>(SLF_BULLETIN_URL, { ttlMs: ttl });
        b = parseBulletin(res.data);
      }
      if (my !== seq) return;
      raw = res.data;
      state = { kind: "ready", b, at: res.at, stale: res.stale };
    } catch (err) {
      if (my !== seq) return;
      const msg = err instanceof Error ? err.message : String(err);
      state = { kind: "error", message: /fetch|network|offline/i.test(msg) ? "offline?" : msg };
      raw = null;
    }
    draw();
    renderStatus();
  }

  /* ---------- click ---------- */
  map.on("click", AVA_FILL, (e: MapLayerMouseEvent) => {
    if (!visible || state.kind !== "ready") return;
    const f = e.features?.[0];
    const reg = f ? state.b.regions.get(String(f.properties?.rid)) : undefined;
    if (!reg) return;
    const b = state.b;
    const at = e.lngLat;
    // other click targets (route, lift, stop, trail) open their own window first: let them win
    setTimeout(() => {
      const others = [...map.getContainer().querySelectorAll(".maplibregl-popup")].filter(
        (p) => !p.classList.contains("ava-popup-wrap"),
      );
      if (others.length) return;
      popup?.remove();
      popup = new maplibregl.Popup({
        maxWidth: "320px",
        offset: 6,
        focusAfterOpen: true,
        className: "ava-popup-wrap",
      })
        .setLngLat(at)
        .setHTML(regionHtml(reg, b, now()))
        .addTo(map);
    }, 0);
  });
  map.on("mouseenter", AVA_FILL, () => {
    if (visible) map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", AVA_FILL, () => {
    map.getCanvas().style.cursor = "";
  });

  const setVisible = (on: boolean) => {
    visible = on;
    for (const id of [AVA_FILL, AVA_LINE])
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    syncLegend();
    renderStatus();
    if (timer) clearInterval(timer);
    timer = null;
    if (!on) {
      popup?.remove();
      return;
    }
    void refresh();
    timer = setInterval(() => void refresh(), CHECK_MS);
  };

  return {
    setVisible,
    isVisible: () => visible,
    refresh,
    bulletin: () => (state.kind === "ready" ? state.b : null),
  };
}

/** Info window of one warning region (bulletin values unchanged). */
export function regionHtml(r: Region, b: Bulletin, now: number): string {
  const v = validity(b, now);
  const ratings = r.ratings.length
    ? r.ratings
        .map((x) => {
          const where = [x.elevation, x.period].filter(Boolean).join(", ");
          return `<li><span class="ava-sw" style="background:${x.level ? LEVEL_COLOR[x.level] : "transparent"}"></span>${esc(x.label)}${where ? ` <span class="ava-muted">${esc(where)}</span>` : ""}</li>`;
        })
        .join("")
    : `<li>Keine Gefahrenstufe für diese Region im Bulletin.</li>`;
  const problems = r.problems
    .map((p) => {
      const where = [
        p.elevation,
        p.aspects.length ? `Expositionen ${p.aspects.join(", ")}` : "",
        p.period,
      ]
        .filter(Boolean)
        .join(" · ");
      return `<li>${aspectRoseSvg(p.aspectCodes)}<span><strong>${esc(p.label)}</strong>${where ? `<br><span class="ava-muted">${esc(where)}</span>` : ""}</span></li>`;
    })
    .join("");
  return `<div class="ava-popup">
    <p class="ava-region">${esc(r.name)} <span class="ava-muted">(${esc(r.id)})</span></p>
    <p class="ava-sub">Gefahrenstufe</p>
    <ul class="ava-ratings">${ratings}</ul>
    ${problems ? `<p class="ava-sub">Lawinenprobleme (Höhe, Exposition)</p><ul class="ava-problems">${problems}</ul>` : ""}
    <p class="ava-valid${v === "valid" ? "" : " ava-warn"}">Gültig ${esc(fmtTime(b.validFrom))} bis ${esc(fmtTime(b.validTo))}${v === "valid" ? "" : ` – ${v === "expired" ? "abgelaufen" : "nicht gültig"}`}<br>
      <span class="ava-muted">Ausgabe ${esc(fmtTime(b.published))}${b.nextUpdate ? ` · nächste ${esc(fmtTime(b.nextUpdate))}` : ""}</span></p>
    <p class="ava-links"><a href="${SLF_BULLETIN_PAGE}" target="_blank" rel="noopener noreferrer">Ganzes Bulletin mit Text beim SLF</a> ·
      <a href="${SLF_FEEDBACK_URL}" target="_blank" rel="noopener noreferrer">Rückmeldung ans SLF</a></p>
    <p class="ava-note">Ersetzt keine Lawinenbeurteilung. Gefahrenstufe gilt für die ganze Region, nicht für einen einzelnen Hang. Quelle: ${SLF_ATTRIBUTION}</p>
  </div>`;
}

export function avalancheLegendHtml(): string {
  return `<div class="legend-avalanche" hidden>
    <p class="legend-head" id="legend-avalanche">Lawinengefahr (SLF-Bulletin)</p>
    <ul class="legend-list" aria-labelledby="legend-avalanche">
      ${[1, 2, 3, 4, 5]
        .map(
          (l) =>
            `<li><span class="legend-swatch" style="background:${LEVEL_COLOR[l]};height:10px"></span>${l} ${LEVEL_LABEL[l]}</li>`,
        )
        .join("")}
      <li><span class="legend-swatch ava-none" style="height:10px"></span>keine Gefahrenstufe im Bulletin</li>
    </ul>
    <p class="legend-note">Je Warnregion, Klick zeigt Höhen, Expositionen und Gültigkeit. Ersetzt keine Lawinenbeurteilung.</p>
  </div>`;
}
