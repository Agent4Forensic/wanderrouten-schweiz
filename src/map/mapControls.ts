import type * as maplibregl from "maplibre-gl";
import { currentBaseKind, isTerrainOn, setBaseKind, setTerrainOn } from "./createMap";
import { loadMask } from "./mask";
import { mountDragModes } from "./navigation";
import {
  DEFAULT_OVERLAYS,
  OVERLAY_HINT,
  OVERLAY_LABEL,
  raiseLabels,
  setOverlayVisible,
  type BaseKind,
  type OverlayKey,
} from "./overlays";

type MlMap = maplibregl.Map;

/** Map look, 3D and layers, kept in this browser (localStorage "wr.map.v2"). */
interface MapPrefs {
  base: BaseKind;
  threeD: boolean;
  overlays: Record<OverlayKey, boolean>;
}
// v2: drawn map ("plan") is the new default instead of the aerial image
const KEY = "wr.map.v2";
const BASES: BaseKind[] = ["plan", "wanderkarte", "gelaende"];
const KEYS = Object.keys(DEFAULT_OVERLAYS) as OverlayKey[];

export function loadMapPrefs(): MapPrefs {
  const def: MapPrefs = { base: "plan", threeD: true, overlays: { ...DEFAULT_OVERLAYS } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<MapPrefs> | null;
    if (!raw || typeof raw !== "object") return def;
    const ov = { ...DEFAULT_OVERLAYS };
    for (const k of KEYS) if (typeof raw.overlays?.[k] === "boolean") ov[k] = raw.overlays[k];
    return {
      base: BASES.includes(raw.base as BaseKind) ? (raw.base as BaseKind) : def.base,
      threeD: typeof raw.threeD === "boolean" ? raw.threeD : def.threeD,
      overlays: ov,
    };
  } catch {
    return def;
  }
}

function saveMapPrefs(p: MapPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or blocked: settings just are not kept */
  }
}

/**
 * Wires the map toolbar (look, 3D, layers popover). Call on map "load", before the route layers
 * are attached; `afterRoutes` raises the labels above the route layers.
 */
export function mountMapControls(map: MlMap, root: HTMLElement): { afterRoutes: () => void } {
  const prefs = loadMapPrefs();

  root.querySelectorAll<HTMLButtonElement>("[data-base]").forEach((btn) =>
    btn.addEventListener("click", () => {
      prefs.base = btn.dataset.base as BaseKind;
      saveMapPrefs(prefs);
      void setBaseKind(map, prefs.base);
    }),
  );
  // roving arrow keys inside the radio group
  const radios = [...root.querySelectorAll<HTMLButtonElement>("[data-base]")];
  radios.forEach((btn, i) =>
    btn.addEventListener("keydown", (e) => {
      const d =
        e.key === "ArrowRight" || e.key === "ArrowDown"
          ? 1
          : e.key === "ArrowLeft" || e.key === "ArrowUp"
            ? -1
            : 0;
      if (!d) return;
      e.preventDefault();
      const next = radios[(i + d + radios.length) % radios.length];
      next.focus();
      next.click();
    }),
  );

  mountDragModes(map, root);
  void loadMask(map);

  const terrainBtn = root.querySelector<HTMLButtonElement>('[data-toggle="terrain"]')!;
  terrainBtn.addEventListener("click", () => {
    prefs.threeD = !isTerrainOn(map);
    saveMapPrefs(prefs);
    setTerrainOn(map, prefs.threeD);
  });

  // layers popover
  const layersBtn = root.querySelector<HTMLButtonElement>(".layers-btn")!;
  const panel = root.querySelector<HTMLElement>("#layers-panel")!;
  panel.innerHTML = `<p class="layers-title" id="layers-title">Auf der Karte</p>
    ${KEYS.map(
      (k) => `<label class="layers-item"><input type="checkbox" data-overlay="${k}" />
        <span><span class="layers-name">${OVERLAY_LABEL[k]}</span><span class="layers-hint">${OVERLAY_HINT[k]}</span></span></label>`,
    ).join("")}`;
  panel.setAttribute("aria-labelledby", "layers-title");
  const boxes = [...panel.querySelectorAll<HTMLInputElement>("[data-overlay]")];
  boxes.forEach((b) => {
    const k = b.dataset.overlay as OverlayKey;
    b.checked = prefs.overlays[k];
    b.addEventListener("change", () => {
      prefs.overlays[k] = b.checked;
      saveMapPrefs(prefs);
      setOverlayVisible(map, k, b.checked);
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
  void setBaseKind(map, prefs.base);
  if (prefs.threeD) {
    setTerrainOn(map, true, false);
    map.jumpTo({ pitch: 30, bearing: 0 });
  } else terrainBtn.setAttribute("aria-pressed", "false");

  return { afterRoutes: () => raiseLabels(map) };
}

export { currentBaseKind };
