import * as maplibregl from "maplibre-gl";
import { invoke, isTauri, tileSchemeUrl } from "../platform/native";
import { applySourceLod } from "./sphere";

type MlMap = maplibregl.Map;

/**
 * Baked relief shading (DECISIONS Nr. 115): ready-made WebP tiles from the 2 m swissALTI3D model
 * (`pipeline/shade_tiles.py`, `shade.mbtiles` in the app data folder, served by Rust through the
 * tile scheme). A plain raster layer replaces MapLibre's `hillshade` layer, which decoded the height
 * PNGs and computed the shading on the main thread of the web view while the map moved.
 * Without the file (browser, or not built yet) nothing changes: the hillshade layer stays.
 */
const PROTOCOL = "wrshade";
const SOURCE = "shade";
const LAYER = "relief-baked";
const OLD_LAYER = "relief";

interface ShadeStatus {
  ready: boolean;
  minZoom: number;
  maxZoom: number;
  tileSize: number;
}

let registered = false;
function register(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(PROTOCOL, async (params) => {
    // wrshade://z/x/y
    const [z, x, y] = params.url.slice(PROTOCOL.length + 3).split("/");
    const r = await fetch(tileSchemeUrl(`shade/${z}/${x}/${y}.webp`));
    if (!r.ok) throw new Error(`shade ${z}/${x}/${y}: ${r.status}`);
    return { data: await r.arrayBuffer() };
  });
}

/** Add the baked layer in place of the hillshade layer, if the desktop app has the file. */
export async function useBakedShade(map: MlMap): Promise<boolean> {
  if (!isTauri()) return false;
  let st: ShadeStatus;
  try {
    st = await invoke<ShadeStatus>("shade_status");
  } catch {
    return false;
  }
  if (!st.ready) return false;
  register();
  const add = () => {
    if (map.getSource(SOURCE) || !map.getLayer(OLD_LAYER)) return;
    map.addSource(SOURCE, {
      type: "raster",
      tiles: [`${PROTOCOL}://{z}/{x}/{y}`],
      tileSize: st.tileSize,
      minzoom: st.minZoom,
      maxzoom: st.maxZoom,
      attribution: "Relief: swisstopo swissALTI3D",
    });
    applySourceLod(map, SOURCE);
    map.addLayer(
      {
        id: LAYER,
        type: "raster",
        source: SOURCE,
        minzoom: st.minZoom,
        paint: { "raster-fade-duration": 0, "raster-resampling": "linear" },
      },
      OLD_LAYER,
    );
    // the runtime hillshade only where the baked file has no levels (below its first zoom)
    map.setLayerZoomRange(OLD_LAYER, 0, st.minZoom);
  };
  if (map.isStyleLoaded()) add();
  else map.once("load", add);
  return true;
}
