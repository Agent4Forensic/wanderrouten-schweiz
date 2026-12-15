import * as maplibregl from "maplibre-gl";
import type { MapMouseEvent } from "maplibre-gl";
import { loadPhotos } from "../data/load";
import { peakPhoto, type PhotoPlace } from "../logic/photos";
import { ownMode } from "../ownroute/mode";
import { photoOverlayContent } from "../ui/photos";
import { prefersReducedMotion } from "./createMap";
import { isLookingAround, lookAround, lookEndedRecently, type LookTarget } from "./lookaround";
import { attachSummitCrosses, crossSummitAt, summitHitAt } from "./peakcross";
import { PHOTOS_SHOWN } from "../logic/photos";

type MlMap = maplibregl.Map;

/**
 * Click on a peak of the base map (swisstopo `mountain_peak`, layers `ov-peak` / `ov-peak-label`):
 * light overlay with the best matching free photo (data/photos.json: same name, ≤ 300 m), name,
 * height, author and licence, and „Hinspringen und umschauen“. Also opens the same overlay for a
 * place chosen in the photo gallery of a route.
 */
const PEAK_LAYERS = ["ov-peak", "ov-peak-label"];
/** route layers that own a click at the same point (map/layers.ts) */
const ROUTE_LAYERS = ["sel-pois"];

let mapRef: MlMap | null = null;
/** map of the summit crosses (also without the photo overlay) */
let lookMap: MlMap | null = null;
let popup: maplibregl.Popup | null = null;

export interface PeakHit {
  name: string | null;
  ele: number | null;
  lon: number;
  lat: number;
}

function hitAt(map: MlMap, pt: maplibregl.Point): PeakHit | null {
  const layers = PEAK_LAYERS.filter(
    (l) => map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none",
  );
  if (!layers.length) return null;
  const box: [maplibregl.PointLike, maplibregl.PointLike] = [
    [pt.x - 8, pt.y - 8],
    [pt.x + 8, pt.y + 8],
  ];
  const route = ROUTE_LAYERS.filter((l) => map.getLayer(l));
  if (route.length && map.queryRenderedFeatures(box, { layers: route }).length) return null;
  const f = map.queryRenderedFeatures(box, { layers })[0];
  if (!f || f.geometry.type !== "Point") return null;
  const [lon, lat] = f.geometry.coordinates as [number, number];
  const p = f.properties ?? {};
  const name = (p["name:latin"] as string | undefined) ?? (p.name as string | undefined) ?? null;
  const ele = Number(p.ele);
  return { name, ele: Number.isFinite(ele) && ele > 0 ? ele : null, lon, lat };
}

/** Named peak of the base map under `pt` (also in the planner "Eigene Route", DECISIONS Nr. 114). */
export function peakAt(pt: maplibregl.Point): PeakHit | null {
  const map = mapRef ?? lookMap;
  if (!map) return null;
  const c = crossSummitAt(pt); // 3D cross under the click (DECISIONS Nr. 102)
  return c ? { name: c.name, ele: c.ele, lon: c.lon, lat: c.lat } : hitAt(map, pt);
}

/** True if a click at this point opens a peak overlay (map/layers.ts then keeps the selection). */
export function peakHitAt(pt: maplibregl.Point): boolean {
  if (isLookingAround() || summitHitAt(pt)) return true;
  return !!mapRef && !ownMode.active && !!hitAt(mapRef, pt);
}

/**
 * Summit crosses on every named summit; click → stand there and look around (DECISIONS Nr. 102).
 * Without the photo overlay, a click on a summit name opens a small info window.
 */
export function attachSummits(map: MlMap): void {
  lookMap = map;
  attachSummitCrosses(map, startLookAround, { labels: !PHOTOS_SHOWN });
}

export function attachPeakPhotos(map: MlMap): void {
  mapRef = map;
  const canvas = map.getCanvas();
  map.on("mousemove", (e: MapMouseEvent) => {
    if (ownMode.active) return;
    if (hitAt(map, e.point)) canvas.style.cursor = "pointer";
  });
  map.on("click", (e: MapMouseEvent) => {
    if (ownMode.active || lookEndedRecently()) return;
    const h = hitAt(map, e.point);
    if (h) void openPeak(h);
  });
}

/** The peak window of the catalogue (photo, name, height, look around). */
export async function openPeak(h: PeakHit): Promise<void> {
  const ix = await loadPhotos();
  const place = ix ? peakPhoto(ix, h.name, h.lon, h.lat) : null;
  openOverlay([h.lon, h.lat], {
    kind: "peak",
    name: h.name,
    ele: h.ele,
    place,
    look: { lon: place?.lon ?? h.lon, lat: place?.lat ?? h.lat, ele: h.ele, name: h.name },
  });
}

function openOverlay(
  at: [number, number],
  o: {
    kind: PhotoPlace["kind"];
    name: string | null;
    ele: number | null;
    place: PhotoPlace | null;
    look?: LookTarget;
  },
): void {
  const map = mapRef;
  if (!map) return;
  popup?.remove();
  const look = o.look;
  popup = new maplibregl.Popup({
    maxWidth: "300px",
    offset: 10,
    focusAfterOpen: false,
    className: "photo-popup",
  })
    .setLngLat(at)
    .setDOMContent(
      photoOverlayContent({
        kind: o.kind,
        name: o.name,
        ele: o.ele,
        place: o.place,
        onLookAround: look ? () => startLookAround(look) : undefined,
      }),
    )
    .addTo(map);
  popup
    .getElement()
    .querySelector(".maplibregl-popup-close-button")
    ?.setAttribute("aria-label", "Foto schliessen");
}

/** Close the info windows and start the look-around from a summit. */
export function startLookAround(t: LookTarget): void {
  const map = mapRef ?? lookMap;
  if (!map) return;
  popup?.remove();
  for (const el of map.getContainer().querySelectorAll(".maplibregl-popup")) el.remove();
  void lookAround(map, t);
}

let marker: maplibregl.Marker | null = null;

/** Gallery choice: fly to the place, mark it and open its photo overlay. */
export function showPhotoPlace(place: PhotoPlace): void {
  const map = mapRef;
  if (!map) return;
  marker?.remove();
  const el = document.createElement("div");
  el.className = "photo-marker";
  el.setAttribute("aria-hidden", "true");
  marker = new maplibregl.Marker({ element: el }).setLngLat([place.lon, place.lat]).addTo(map);
  map.easeTo({
    center: [place.lon, place.lat],
    zoom: Math.max(map.getZoom(), 14),
    duration: prefersReducedMotion() ? 0 : 600,
  });
  openOverlay([place.lon, place.lat], {
    kind: place.kind,
    name: place.name,
    ele: place.ele ?? null,
    place,
    look:
      place.kind === "peak"
        ? { lon: place.lon, lat: place.lat, ele: place.ele ?? null, name: place.name }
        : undefined,
  });
  popup?.once("close", () => {
    marker?.remove();
    marker = null;
  });
}
