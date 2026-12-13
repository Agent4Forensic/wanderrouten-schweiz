import { mountPanelToggle } from "./ui/paneltoggle";
import "maplibre-gl/dist/maplibre-gl.css";
import { withStars } from "./logic/stars";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/list.css";
import "./styles/detail.css";
import "./styles/map.css";
import "./styles/hikelog.css";
import "./styles/ownroute.css";
import "./styles/home.css";
import "./styles/photos.css";
import "./styles/summit.css";
import "./styles/simulator.css";
import { createMap } from "./map/createMap";
import { mountMapControls } from "./map/mapControls";
import { loadOverview, loadPlaces, loadRoutes } from "./data/load";
import { routeById, setState } from "./state/store";
import { mountFilters } from "./ui/filters";
import { mountList } from "./ui/list";
import { mountCompare } from "./ui/compare";
import { mountUserbar } from "./ui/userbar";
import { mountDetail } from "./ui/detail";
import { mountHikelog } from "./ui/hikelog";
import { attachRouteLayers } from "./map/layers";
import { attachLifts } from "./map/lifts";
import { attachSummitWays } from "./map/summitways";
import { attachWayEngine } from "./map/wayengine";
import { attachWeatherLayer } from "./ui/weathermap";
import { attachStops } from "./map/stops";
import { attachHuts } from "./map/huts";
import { attachPeakPhotos, attachSummits } from "./map/peakphoto";
import { PHOTOS_SHOWN } from "./logic/photos";
import { showToast } from "./ui/toast";
import { mountOwnRoute } from "./ownroute/ui";
import { mountHome } from "./ui/home";
import { homeRoutes } from "./state/home";
import { watchFrames } from "./map/framewatch";
import { isTauri } from "./platform";
import { mountSimulator } from "./ui/simulator";

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} fehlt`);
  return el as T;
};

const map = createMap($("map"));
// frame times while moving: long frames go to the app log (desktop) – Jan 2026-12-13
if (isTauri()) watchFrames(map);
mountPanelToggle(map);
// dev server only: lets browser checks read the camera
if (import.meta.env.DEV) (window as unknown as { __map: unknown }).__map = map;

let afterRoutes: () => void = () => undefined;
const mapReady = new Promise<void>((resolve) =>
  map.on("load", () => {
    afterRoutes = mountMapControls(map, $("map-controls")).afterRoutes;
    resolve();
  }),
);

document.addEventListener("wr:hint", (e) => showToast((e as CustomEvent<string>).detail));

async function start(): Promise<void> {
  try {
    // places are only needed for the "Start ab" combobox: do not block the first render
    const places = loadPlaces();
    places.catch(() => showToast("Ortsliste konnte nicht geladen werden – nur Städte wählbar."));
    const [routes, overview] = await Promise.all([loadRoutes(), loadOverview()]);
    setState({ routes: withStars(routes) });
    mountHome($("home-box"), places);
    mountFilters($("filters"), $<HTMLInputElement>("search"), places);
    mountList($("list-toolbar"), $("route-list"));
    mountCompare($("compare-tray"), $<HTMLDialogElement>("compare-dialog"));
    mountUserbar($("userbar"));
    mountDetail($("detail-view"), $("list-view"), $("profile-dock"));
    mountHikelog($("log-view"), $("list-view"), $("ub-log"));
    // "Mein Zuhause": car times for all starts in the background (never awaited)
    homeRoutes(routes);
    await mapReady;
    attachRouteLayers(map, overview, $("legend"));
    attachLifts(map, $("legend"));
    attachWeatherLayer(map);
    attachStops(map, $("legend"));
    attachHuts(map);
    if (PHOTOS_SHOWN) attachPeakPhotos(map);
    attachSummits(map);
    mountSimulator(map);
    void attachSummitWays(map, "ov-peak");
    attachWayEngine(map, "tk-trail-road");
    mountOwnRoute(map, $("own-entry"), $("own-view"), $("list-view"));
    afterRoutes();
    // deep link: #route=<id>
    const m = /route=([a-z0-9-]+)/.exec(location.hash);
    if (m && routeById(m[1])) setState({ selectedId: m[1] });
  } catch (err) {
    console.error(err);
    showToast("Routendaten konnten nicht geladen werden.");
  }
}

void start();
