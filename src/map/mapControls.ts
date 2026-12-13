import type * as maplibregl from "maplibre-gl";
import { applyMapLook, isTerrainOn, setTerrainOn } from "./createMap";
import { loadMask } from "./mask";
import {
  DEFAULT_OVERLAYS,
  OVERLAY_HINT,
  OVERLAY_LABEL,
  raiseLabels,
  setOverlayVisible,
  TRANSIENT_OVERLAYS,
  type OverlayKey,
} from "./overlays";
import { setSlopeLegend } from "./tactical";
import { attachTrailSlope } from "./trailslope";
import { attachAvalanche } from "./avalanche";
import { attachSki, type WinterKey } from "./ski";
import { isWinterMonth } from "../logic/ski";
import { attachLandscape, landscapeLegendHtml } from "./landscape";
import { attachTrees, TREES_LAYER } from "./trees";
import { landscapeMonth } from "../logic/landscape";
import { getState, subscribe } from "../state/store";

type MlMap = maplibregl.Map;

/** 3D and layers, kept in this browser (localStorage "wr.map.v3"). */
interface MapPrefs {
  threeD: boolean;
  overlays: Record<OverlayKey, boolean>;
}
// v3: one tactical map (no map look any more); the hiking network is on by default
const KEY = "wr.map.v3";
const KEYS = Object.keys(DEFAULT_OVERLAYS) as OverlayKey[];
/** layer toggles in the panel: map content first, then the tactical and check layers */
const GROUPS: { title: string; keys: OverlayKey[] }[] = [
  { title: "Gelände", keys: ["realistic", "trees"] },
  { title: "Auf der Karte", keys: ["trails", "huts", "water", "rail", "roads", "names"] },
  { title: "Taktik", keys: ["slope", "trailslope", "avalanche"] },
  { title: "Winter", keys: ["winterauto", "pistes", "skitours", "wildlife"] },
  { title: "Prüfen", keys: ["luftbild"] },
];

export function loadMapPrefs(): MapPrefs {
  const def: MapPrefs = { threeD: true, overlays: { ...DEFAULT_OVERLAYS } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<MapPrefs> | null;
    if (!raw || typeof raw !== "object") {
      // earlier version: keep only the 3D choice (its layer set had the network off)
      const old = JSON.parse(
        localStorage.getItem("wr.map.v2") ?? "null",
      ) as Partial<MapPrefs> | null;
      if (typeof old?.threeD === "boolean") def.threeD = old.threeD;
      return def;
    }
    const ov = { ...DEFAULT_OVERLAYS };
    for (const k of KEYS)
      if (typeof raw.overlays?.[k] === "boolean" && !TRANSIENT_OVERLAYS.includes(k))
        ov[k] = raw.overlays[k];
    return { threeD: typeof raw.threeD === "boolean" ? raw.threeD : def.threeD, overlays: ov };
  } catch {
    return def;
  }
}

function saveMapPrefs(p: MapPrefs): void {
  try {
    const overlays = { ...p.overlays };
    for (const k of TRANSIENT_OVERLAYS) delete (overlays as Partial<typeof overlays>)[k];
    localStorage.setItem(KEY, JSON.stringify({ threeD: p.threeD, overlays }));
  } catch {
    /* storage full or blocked: settings just are not kept */
  }
}

/**
 * Wires the map toolbar (3D, layers popover). Call on map "load", before the route layers are
 * attached; `afterRoutes` raises the labels above the route layers.
 */
export function mountMapControls(map: MlMap, root: HTMLElement): { afterRoutes: () => void } {
  const prefs = loadMapPrefs();
  const trailSlope = attachTrailSlope(map, { legend: document.getElementById("legend") });
  // winter layers before the avalanche bulletin: their click windows win over the region window
  const winterKeys: WinterKey[] = ["pistes", "skitours", "wildlife"];
  const ski = attachSki(map, {
    legend: document.getElementById("legend"),
    on: {
      pistes: prefs.overlays.pistes,
      skitours: prefs.overlays.skitours,
      wildlife: prefs.overlays.wildlife,
    },
    auto: prefs.overlays.winterauto,
    month: landscapeMonth(getState().filters.months),
  });
  if (import.meta.env.DEV) (window as unknown as { __ski: unknown }).__ski = ski;
  const avalanche = attachAvalanche(map, { legend: document.getElementById("legend") });

  void loadMask(map);

  // realistic terrain and 3D trees follow the season filter (DECISIONS Nr. 84)
  const month0 = landscapeMonth(getState().filters.months);
  const landscape = attachLandscape(map, {
    month: month0,
    realistic: prefs.overlays.realistic,
    terrain: prefs.threeD,
  });
  const trees = attachTrees(map, {
    month: month0,
    visible: prefs.overlays.trees,
    beforeId: "ov-water-label",
  });
  if (import.meta.env.DEV)
    Object.assign(window as unknown as Record<string, unknown>, {
      __trees: trees,
      __landscape: landscape,
    });
  subscribe((s, prev) => {
    if (s.filters.months === prev.filters.months) return;
    const m = landscapeMonth(s.filters.months);
    landscape.setMonth(m);
    trees.setMonth(m);
    ski.setMonth(m);
    syncWinterNote();
    syncLandscapeLegend();
  });
  document.addEventListener("wr:terrain", (e) =>
    landscape.setTerrain((e as CustomEvent<boolean>).detail),
  );
  const syncLandscapeLegend = () => {
    const body = document.querySelector("#legend .legend-body");
    if (!body) return;
    let el = body.querySelector<HTMLElement>(".legend-real");
    if (!el) {
      el = document.createElement("div");
      el.className = "legend-real";
      body.prepend(el);
    }
    el.hidden = !prefs.overlays.realistic;
    el.innerHTML = landscapeLegendHtml(landscape.month());
  };

  const terrainBtn = root.querySelector<HTMLButtonElement>('[data-toggle="terrain"]')!;
  terrainBtn.addEventListener("click", () => {
    prefs.threeD = !isTerrainOn(map);
    saveMapPrefs(prefs);
    setTerrainOn(map, prefs.threeD);
  });

  // layers popover
  const layersBtn = root.querySelector<HTMLButtonElement>(".layers-btn")!;
  const panel = root.querySelector<HTMLElement>("#layers-panel")!;
  panel.innerHTML = GROUPS.map(
    (g, i) => `<p class="layers-title"${i ? "" : ' id="layers-title"'}>${g.title}</p>
    ${g.keys
      .map(
        (k) => `<label class="layers-item"><input type="checkbox" data-overlay="${k}" />
        <span><span class="layers-name">${OVERLAY_LABEL[k]}</span><span class="layers-hint">${OVERLAY_HINT[k]}</span></span></label>`,
      )
      .join("")}`,
  ).join("");
  panel.setAttribute("aria-labelledby", "layers-title");
  // season note below the "Winter" title
  const winterTitle = [...panel.querySelectorAll(".layers-title")].find(
    (p) => p.textContent === "Winter",
  );
  const winterNote = document.createElement("p");
  winterNote.className = "layers-season";
  winterTitle?.after(winterNote);
  function syncWinterNote(): void {
    const m = landscapeMonth(getState().filters.months);
    const name = new Date(2000, m - 1, 1).toLocaleString("de-CH", { month: "long" });
    winterNote.textContent = !prefs.overlays.winterauto
      ? "Immer gezeigt, was eingeschaltet ist."
      : isWinterMonth(m)
        ? `Saison ${name}: Winter-Ebenen sichtbar.`
        : `Saison ${name}: Winter-Ebenen ausgeblendet (nur Dez–Apr).`;
  }
  syncWinterNote();
  const boxes = [...panel.querySelectorAll<HTMLInputElement>("[data-overlay]")];
  boxes.forEach((b) => {
    const k = b.dataset.overlay as OverlayKey;
    b.checked = prefs.overlays[k];
    b.addEventListener("change", () => {
      prefs.overlays[k] = b.checked;
      saveMapPrefs(prefs);
      setOverlayVisible(map, k, b.checked);
      if (k === "slope") setSlopeLegend(b.checked);
      if (k === "trailslope") trailSlope.setVisible(b.checked);
      if (k === "avalanche") avalanche.setVisible(b.checked);
      if (k === "realistic") {
        landscape.setRealistic(b.checked);
        syncLandscapeLegend();
      }
      if (k === "trees") trees.setVisible(b.checked);
      if (k === "winterauto") {
        ski.setAuto(b.checked);
        syncWinterNote();
      }
      if ((winterKeys as string[]).includes(k)) ski.setLayer(k as WinterKey, b.checked);
    });
  });
  const open = (on: boolean) => {
    panel.hidden = !on;
    layersBtn.setAttribute("aria-expanded", String(on));
  };
  layersBtn.addEventListener("click", () => {
    const on = panel.hidden !== false;
    open(on);
    if (on) boxes[0]?.focus();
  });
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      open(false);
      layersBtn.focus();
    }
  });
  document.addEventListener("click", (e) => {
    if (!panel.hidden && !root.contains(e.target as Node)) open(false);
  });

  // initial state
  for (const k of KEYS) setOverlayVisible(map, k, prefs.overlays[k]);
  setSlopeLegend(prefs.overlays.slope);
  trailSlope.setVisible(prefs.overlays.trailslope);
  // the paper fills of the light base map arrive with it: hide them again in the realistic look
  void applyMapLook(map).then(() => landscape.setRealistic(prefs.overlays.realistic));
  if (prefs.threeD) {
    setTerrainOn(map, true, false);
    map.jumpTo({ pitch: 30, bearing: 0 });
  } else terrainBtn.setAttribute("aria-pressed", "false");

  return {
    afterRoutes: () => {
      raiseLabels(map);
      // the route layers build the legend: add the trail-slope section now that it exists
      trailSlope.setVisible(prefs.overlays.trailslope);
      if (prefs.overlays.avalanche) avalanche.setVisible(true);
      syncLandscapeLegend();
      // trees above the draped map, below labels and 3D route symbols
      if (map.getLayer(TREES_LAYER) && map.getLayer("ov-water-label"))
        map.moveLayer(TREES_LAYER, "ov-water-label");
    },
  };
}
