import * as maplibregl from "maplibre-gl";
import { applySourceLod } from "./sphere";
import { invoke, isTauri, tileSchemeUrl } from "../platform/native";

type MlMap = maplibregl.Map;

/**
 * Pre-built vector tiles of the app's own static data (`data/world/overlay.mbtiles`, built by
 * `pipeline/overlay_tiles.py`, served by the Rust side through the tile scheme; docs/fluessig-C.md).
 * One source `overlay` replaces the GeoJSON sources that the web view used to cut into tiles on the
 * main thread. Without the file, or in the browser, nothing changes: the GeoJSON sources stay.
 */
const PROTOCOL = "wroverlay";
export const OVERLAY_SOURCE = "overlay";

/** GeoJSON source id -> source-layer in the tile set (and an extra filter, if the source was a subset) */
export const OVERLAY_LAYER: Record<string, { layer: string; filter?: unknown[] }> = {
  "ski-areas": { layer: "ski_areas" },
  "ski-pistes": { layer: "ski_pistes" },
  "ski-pistes-named": { layer: "ski_pistes", filter: ["has", "label"] },
  "ski-tours": { layer: "ski_tours" },
};

interface OverlayStatus {
  ready: boolean;
  minZoom: number;
  maxZoom: number;
}

/**
 * Re-point a layer spec written for a GeoJSON source at the overlay source: same paint/layout/filter,
 * plus `source-layer` and, if the old source was a subset, an `all` with its filter.
 * Layers of other sources are returned unchanged.
 */
export function viaOverlay<T extends object>(spec: T): T {
  const src = (spec as { source?: unknown }).source;
  const m = typeof src === "string" ? OVERLAY_LAYER[src] : undefined;
  if (!m) return spec;
  const out: Record<string, unknown> = {
    ...spec,
    source: OVERLAY_SOURCE,
    "source-layer": m.layer,
  };
  if (m.filter) {
    const f = (spec as { filter?: unknown }).filter;
    out.filter = f ? ["all", m.filter, f] : m.filter;
  }
  return out as T;
}

let registered = false;
function register(): void {
  if (registered) return;
  registered = true;
  maplibregl.addProtocol(PROTOCOL, async (params) => {
    // wroverlay://z/x/y
    const [z, x, y] = params.url.slice(PROTOCOL.length + 3).split("/");
    const r = await fetch(tileSchemeUrl(`overlay/${z}/${x}/${y}.pbf`));
    if (r.status === 404) return { data: new ArrayBuffer(0) }; // no features here
    if (!r.ok) throw new Error(`overlay ${z}/${x}/${y}: ${r.status}`);
    return { data: await gunzipIfNeeded(await r.arrayBuffer()) };
  });
}

/** The tile blob in the file is gzip; the Rust side may or may not have unpacked it already. */
export async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b.length < 2 || b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(s).arrayBuffer();
}

let ready: Promise<OverlayStatus | null> | null = null;

/** True (once per map) if the desktop app has the overlay file; adds the vector source then. */
export function useOverlay(map: MlMap): Promise<boolean> {
  if (!isTauri()) return Promise.resolve(false);
  ready ??= invoke<OverlayStatus>("overlay_status").then(
    (s) => (s.ready ? s : null),
    () => null, // command not there yet (older app) or file broken: GeoJSON as before
  );
  return ready.then((st) => {
    if (!st) return false;
    register();
    if (!map.getSource(OVERLAY_SOURCE)) {
      map.addSource(OVERLAY_SOURCE, {
        type: "vector",
        tiles: [`${PROTOCOL}://{z}/{x}/{y}`],
        minzoom: st.minZoom,
        maxzoom: st.maxZoom,
        attribution: "OpenStreetMap (ODbL), swisstopo, SAC",
      });
      applySourceLod(map, OVERLAY_SOURCE);
    }
    return true;
  });
}
