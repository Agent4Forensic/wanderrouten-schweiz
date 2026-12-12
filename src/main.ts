import "maplibre-gl/dist/maplibre-gl.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/list.css";
import "./styles/detail.css";
import { createMap, setBaseLayer, setTerrain, setTrailsVisible } from "./map/createMap";
import type { BaseLayer } from "./map/basemap";
import { loadOverview, loadRoutes } from "./data/load";
import { getState, setState } from "./state/store";
import { mountFilters } from "./ui/filters";
import { mountList } from "./ui/list";
import { mountCompare } from "./ui/compare";
import { mountUserbar } from "./ui/userbar";
import { mountDetail } from "./ui/detail";
import { attachRouteLayers } from "./map/layers";
import { showToast } from "./ui/toast";

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} fehlt`);
  return el as T;
};

const map = createMap($("map"));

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

async function start(): Promise<void> {
  try {
    const [routes, overview] = await Promise.all([loadRoutes(), loadOverview()]);
    setState({ routes });
    mountFilters($("filters"), $<HTMLInputElement>("search"));
    mountList($("list-toolbar"), $("route-list"));
    mountCompare($("compare-tray"), $<HTMLDialogElement>("compare-dialog"));
    mountUserbar($("userbar"));
    mountDetail($("detail-view"), $("list-view"), $("profile-dock"));
    const attach = () => attachRouteLayers(map, overview, $("legend"));
    if (map.loaded()) attach();
    else map.once("load", attach);
    // deep link: #route=<id>
    const m = /route=([a-z0-9-]+)/.exec(location.hash);
    if (m && getState().routes.some((r) => r.id === m[1])) setState({ selectedId: m[1] });
  } catch (err) {
    console.error(err);
    showToast("Routendaten konnten nicht geladen werden.");
  }
}

void start();
