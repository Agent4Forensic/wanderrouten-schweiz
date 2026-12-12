import type * as maplibregl from "maplibre-gl";

/**
 * Close-up vegetation on the drawn map ("Karte"): from zoom 14 the forest, wood and scrub areas of
 * the swisstopo base map (layer "landcover", real outlines) are filled with a texture of shaded tree
 * crowns and bushes. The texture is an illustration – it shows where vegetation is, not single trees.
 * Drawn as 2D pattern so it lies exactly on the 3D terrain (the relief shading stays on top).
 */

const FOREST = "veg-forest";
const SCRUB = "veg-scrub";
const MINZOOM = 13.5;

/** small deterministic random so the pattern looks the same every time */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function crown(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  light: string,
  dark: string,
): void {
  // shadow towards south-east (light from north-west, like the relief shading)
  g.fillStyle = "rgba(20, 40, 25, 0.28)";
  g.beginPath();
  g.ellipse(x + r * 0.35, y + r * 0.4, r, r * 0.9, 0, 0, Math.PI * 2);
  g.fill();
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  grad.addColorStop(0, light);
  grad.addColorStop(1, dark);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** Seamless tile: crowns near an edge are drawn again on the opposite side. */
function pattern(
  size: number,
  count: number,
  rMin: number,
  rMax: number,
  light: string,
  dark: string,
  seed: number,
): ImageData | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const rand = rng(seed);
  const items = Array.from({ length: count }, () => ({
    x: rand() * size,
    y: rand() * size,
    r: rMin + rand() * (rMax - rMin),
  })).sort((a, b) => a.y - b.y); // back to front
  for (const it of items)
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) crown(g, it.x + dx, it.y + dy, it.r, light, dark);
  return g.getImageData(0, 0, size, size);
}

/** Add the vegetation layers (once) below the relief shading; shown on the drawn map only. */
export function ensureVegetation(map: maplibregl.Map, visible: boolean): void {
  if (!map.getSource("swissbase")) return;
  if (!map.hasImage(FOREST)) {
    const forest = pattern(96, 26, 7, 11, "#7fa66d", "#3f6b3a", 7);
    const scrub = pattern(96, 22, 3.5, 6, "#a9bf86", "#6d8a52", 11);
    if (!forest || !scrub) return;
    map.addImage(FOREST, forest, { pixelRatio: 2 });
    map.addImage(SCRUB, scrub, { pixelRatio: 2 });
  }
  const before = map.getLayer("relief") ? "relief" : undefined;
  const fade = ["interpolate", ["linear"], ["zoom"], MINZOOM, 0, 15, 0.9] as unknown as number;
  if (!map.getLayer(FOREST))
    map.addLayer(
      {
        id: FOREST,
        type: "fill",
        source: "swissbase",
        "source-layer": "landcover",
        minzoom: MINZOOM,
        filter: ["in", ["get", "subclass"], ["literal", ["forest", "wood"]]],
        paint: { "fill-pattern": FOREST, "fill-opacity": fade },
      },
      before,
    );
  if (!map.getLayer(SCRUB))
    map.addLayer(
      {
        id: SCRUB,
        type: "fill",
        source: "swissbase",
        "source-layer": "landcover",
        minzoom: MINZOOM,
        filter: ["==", ["get", "subclass"], "scrub"],
        paint: { "fill-pattern": SCRUB, "fill-opacity": fade },
      },
      before,
    );
  for (const id of [FOREST, SCRUB])
    map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
}
