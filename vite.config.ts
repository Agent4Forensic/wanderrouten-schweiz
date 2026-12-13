import { cpSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vitest/config";

/**
 * The pipeline writes to data/ (versioned). In dev Vite serves it from the project root;
 * for the static build (and the Tauri app) copy the files the app needs into dist/data.
 */
function copyData(): Plugin {
  return {
    name: "copy-route-data",
    apply: "build",
    closeBundle() {
      const out = resolve(import.meta.dirname, "dist/data");
      mkdirSync(resolve(out, "tracks"), { recursive: true });
      const files = [
        "routes.json",
        "tracks-overview.geojson",
        "overview-coarse.geojson",
        "overview-fine.geojson",
        "places.json",
        "lifts.json", // mountain transport (pipeline/lifts.py)
        "stops.json", // timetable stops and lines (pipeline/stops.py)
        "huts.json", // huts, inns, restaurants, bivouacs, OSM (pipeline/huts.py)
        "photos.json", // photo references, Wikimedia Commons (pipeline/photos.py)
        "ski-pistes.json", // pistes and ski areas, OSM (pipeline/ski.py)
        "ski-tours.json", // ski touring and snowshoe routes, swisstopo/SAC (pipeline/ski.py)
        "summitpaths.json", // path to the summit? swissTLM3D + OSM + SWISSIMAGE (pipeline/summitpaths.py)
      ];
      for (const f of files) {
        const src = resolve(import.meta.dirname, "data", f);
        if (existsSync(src)) cpSync(src, resolve(out, f));
      }
      // routable hiking network + search targets for "Eigene Route" (pipeline/trailgraph.py)
      const graph = resolve(import.meta.dirname, "data/trailgraph");
      if (existsSync(graph)) cpSync(graph, resolve(out, "trailgraph"), { recursive: true });
      // way engine: classification per way section, loaded on click (pipeline/wayclass.py, Nr. 108)
      const wayclass = resolve(import.meta.dirname, "data/wayclass");
      if (existsSync(wayclass)) cpSync(wayclass, resolve(out, "wayclass"), { recursive: true });
      // vegetation tiles for the 3D trees: LFI + SWISSIMAGE per 13-m cell (pipeline/vegetation.py)
      const veg = resolve(import.meta.dirname, "data/veg");
      if (existsSync(veg)) cpSync(veg, resolve(out, "veg"), { recursive: true });
      cpSync(resolve(import.meta.dirname, "data/tracks"), resolve(out, "tracks"), {
        recursive: true,
        filter: (src) => !src.endsWith(".gitkeep"),
      });
    },
  };
}

// base "./" so the static build also works from any sub-path and inside the desktop app.
export default defineConfig({
  base: "./",
  plugins: [copyData()],
  worker: { format: "es" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1400,
    // two pages: the map app and the Gipfelbuch (DECISIONS Nr. 104)
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        gipfelbuch: resolve(import.meta.dirname, "gipfelbuch.html"),
      },
    },
  },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
