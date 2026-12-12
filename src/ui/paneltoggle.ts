import type * as maplibregl from "maplibre-gl";
import { subscribe } from "../state/store";

const KEY = "wr.panel.v1";

/** Hide / show the left panel for more map room; remembered in this browser. */
export function mountPanelToggle(map: maplibregl.Map): void {
  const btn = document.querySelector<HTMLButtonElement>(".panel-toggle");
  const ws = document.querySelector<HTMLElement>(".workspace");
  const panel = document.getElementById("route-panel");
  if (!btn || !ws || !panel) return;
  const set = (open: boolean, save = true) => {
    ws.classList.toggle("is-panel-hidden", !open);
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    const label = open ? "Seitenleiste ausblenden" : "Seitenleiste einblenden";
    btn.title = open ? `${label} – mehr Platz für die Karte` : label;
    btn.querySelector(".visually-hidden")!.textContent = label;
    if (save)
      try {
        localStorage.setItem(KEY, open ? "1" : "0");
      } catch {
        /* not kept */
      }
    // the map fills the freed space
    requestAnimationFrame(() => map.resize());
  };
  btn.addEventListener("click", () => set(btn.getAttribute("aria-expanded") !== "true"));
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    /* ignore */
  }
  if (stored === "0") set(false, false);
  // opening a route brings the panel back (its details live there)
  subscribe((st, prev) => {
    if (
      st.selectedId &&
      st.selectedId !== prev.selectedId &&
      btn.getAttribute("aria-expanded") !== "true"
    )
      set(true);
  });
}
