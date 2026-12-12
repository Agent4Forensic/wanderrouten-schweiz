import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { createMap, setBaseLayer, setTerrain, setTrailsVisible } from "./map/createMap";
import type { BaseLayer } from "./map/basemap";

const container = document.getElementById("map");
if (!container) throw new Error("#map fehlt");
const map = createMap(container);

map.on("load", () => {
  document.querySelectorAll<HTMLButtonElement>("[data-base]").forEach((btn, _i, all) => {
    btn.addEventListener("click", () => {
      setBaseLayer(map, btn.dataset.base as BaseLayer);
      all.forEach((b) => b.setAttribute("aria-checked", String(b === btn)));
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const on = btn.getAttribute("aria-pressed") !== "true";
      btn.setAttribute("aria-pressed", String(on));
      if (btn.dataset.toggle === "trails") setTrailsVisible(map, on);
      if (btn.dataset.toggle === "terrain") setTerrain(map, on);
    });
  });
});
