/**
 * Optional map addition for "Wetter unterwegs": sections of the planned hike with "Vorsicht" (amber)
 * or "ungünstig" (red) as a soft halo under the route line. Unremarkable sections are not drawn, so
 * the map stays calm. Data from ui/wxband.ts (written by the day planner).
 *
 * Self-contained on purpose (the map modules in src/map/ belong to the tactical map). To switch it
 * on, call once after the map's style has loaded, e.g. in app.ts next to `attachLifts(map, …)`:
 *   attachWeatherLayer(map);
 */
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import { LEVEL_COLOR, onWxBand, type WxBand } from "./wxband";

const SRC = "wx-sections";
const LAYER = "wx-sections-halo";
/** drawn below the route lines when they exist (ids of src/map/layers.ts) */
const BELOW = ["routes-casing", "routes-line"];

function data(b: WxBand | null): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: (b?.segs ?? [])
      .filter((s) => (s.level === 1 || s.level === 2) && s.coords.length > 1)
      .map((s) => ({
        type: "Feature",
        properties: { level: s.level, label: s.label },
        geometry: { type: "LineString", coordinates: s.coords },
      })),
  };
}

export function attachWeatherLayer(map: MlMap): () => void {
  let band: WxBand | null = null;
  const ensure = () => {
    if (!map.getSource(SRC)) map.addSource(SRC, { type: "geojson", data: data(band) });
    if (!map.getLayer(LAYER)) {
      const before = BELOW.find((id) => map.getLayer(id));
      map.addLayer(
        {
          id: LAYER,
          type: "line",
          source: SRC,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "level"], 2, LEVEL_COLOR[2], LEVEL_COLOR[1]],
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, 7, 14, 16],
            "line-opacity": 0.45,
            "line-blur": 2,
          },
        },
        before,
      );
    }
  };
  const push = () => (map.getSource(SRC) as GeoJSONSource | undefined)?.setData(data(band));
  // a new base map style drops our layer: add it again
  const onStyle = () => {
    if (map.isStyleLoaded()) {
      ensure();
      push();
    }
  };
  map.on("styledata", onStyle);
  if (map.isStyleLoaded()) ensure();
  const off = onWxBand((b) => {
    band = b;
    if (map.getSource(SRC)) push();
  });
  return () => {
    off();
    map.off("styledata", onStyle);
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(SRC)) map.removeSource(SRC);
  };
}
