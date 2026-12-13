import { describe, expect, it } from "vitest";
import {
  attributionText,
  foldName,
  indexPhotos,
  isPhotosData,
  osmIdOf,
  peakPhoto,
  provenanceText,
  routeGallery,
  thumbAt,
  type PhotoPlace,
  type PhotosData,
} from "../src/logic/photos";
import { lookAroundBearings, ringPoints } from "../src/logic/lookaround";
import { distM } from "../src/logic/photos";

const photo = (file: string, extra: Partial<PhotoPlace["photo"]> = {}): PhotoPlace["photo"] => ({
  file,
  thumb: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/500px-${file}`,
  w: 500,
  h: 375,
  author: "Anna Muster",
  license: "CC BY-SA 4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  page: `https://commons.wikimedia.org/wiki/File:${file}`,
  source: "wikidata-p18",
  ...extra,
});

const place = (id: string, kind: PhotoPlace["kind"], name: string, lon: number, lat: number) =>
  ({ id, kind, name, lon, lat, photo: photo(`${name}.jpg`) }) as PhotoPlace;

const DATA: PhotosData = {
  format: 1,
  retrieved: "2026-12-13",
  thumb_width: 500,
  rules: { radius_m: 300, wikidata_max_m: 1000, licenses: "x", min_width_px: 640 },
  objects: [
    place("node/1", "peak", "Eiger", 8.0053, 46.5776),
    place("node/2", "peak", "Mönch", 7.9974, 46.5586),
    place("node/3", "hut", "Mönchsjochhütte", 7.9997, 46.5584),
    place("way/4", "lake", "Bachsee", 8.025, 46.669),
    place("node/5", "peak", "Schwarzhorn", 8.1, 46.68),
    place("node/6", "peak", "Schwarzhorn", 9.95, 46.73),
  ],
  routes: {
    r1: [
      ["way/4", 2.1],
      ["node/3", 5.5],
      ["node/2", 7],
      ["node/2", 9], // there and back
      ["node/missing", 10],
    ],
  },
};

describe("photos data", () => {
  it("accepts only the known format", () => {
    expect(isPhotosData(DATA)).toBe(true);
    expect(isPhotosData({ ...DATA, format: 2 })).toBe(false);
    expect(isPhotosData(null)).toBe(false);
    expect(isPhotosData({ format: 1 })).toBe(false);
  });

  it("folds names like the pipeline", () => {
    expect(foldName("Mönch")).toBe(foldName("Moench"));
    expect(foldName("Le Moléson")).toBe("le moleson");
    expect(foldName("Piz  Bernina / Bernina")).toBe("piz bernina bernina");
  });

  it("reads the OSM id of a POI link", () => {
    expect(osmIdOf("https://www.openstreetmap.org/node/12")).toBe("node/12");
    expect(osmIdOf("https://www.openstreetmap.org/way/7")).toBe("way/7");
    expect(osmIdOf("https://example.org/node/12")).toBeNull();
    expect(osmIdOf(undefined)).toBeNull();
  });
});

describe("route gallery", () => {
  const ix = indexPhotos(DATA);
  it("walking order, each place once, unknown ids skipped", () => {
    expect(routeGallery(ix, "r1").map((g) => [g.place.id, g.km])).toEqual([
      ["way/4", 2.1],
      ["node/3", 5.5],
      ["node/2", 7],
    ]);
    expect(routeGallery(ix, "none")).toEqual([]);
  });
  it("too many: peaks and lakes kept first, still in walking order", () => {
    expect(routeGallery(ix, "r1", 2).map((g) => g.place.id)).toEqual(["way/4", "node/2"]);
  });
});

describe("peak click → photo", () => {
  const ix = indexPhotos(DATA);
  it("same name within 300 m", () => {
    expect(peakPhoto(ix, "Eiger", 8.0055, 46.5778)?.id).toBe("node/1");
    expect(peakPhoto(ix, "Moench", 7.9974, 46.5588)?.id).toBe("node/2");
  });
  it("no guessing: other name, too far, no name → nothing", () => {
    expect(peakPhoto(ix, "Jungfrau", 8.0053, 46.5776)).toBeNull();
    expect(peakPhoto(ix, "Eiger", 8.0053, 46.582)).toBeNull(); // ≈ 490 m north
    expect(peakPhoto(ix, null, 8.0053, 46.5776)).toBeNull();
  });
  it("same name twice in Switzerland: the one at the click", () => {
    expect(peakPhoto(ix, "Schwarzhorn", 9.9501, 46.7301)?.id).toBe("node/6");
    expect(peakPhoto(ix, "Schwarzhorn", 8.1001, 46.6801)?.id).toBe("node/5");
  });
});

describe("attribution", () => {
  it("author, licence, Commons always named", () => {
    expect(attributionText(photo("x.jpg"))).toBe(
      "Foto: Anna Muster, CC BY-SA 4.0, Wikimedia Commons",
    );
    expect(attributionText(photo("x.jpg", { author: null, license: "CC0" }))).toBe(
      "Foto: Urheber unbekannt, CC0, Wikimedia Commons",
    );
  });
  it("says why the photo belongs to the place", () => {
    expect(provenanceText(photo("x.jpg"), { kind: "peak" })).toBe("Bild des Orts auf Wikidata");
    expect(
      provenanceText(photo("x.jpg", { source: "commons-geo", dist_m: 184, match: "title" }), {
        kind: "peak",
      }),
    ).toBe("180 m vom Ort aufgenommen, Dateiname nennt den Ort");
    expect(
      provenanceText(photo("x.jpg", { source: "commons-geo", dist_m: 5, match: "category" }), {
        kind: "lake",
      }),
    ).toBe("am Ort aufgenommen, Commons-Kategorie nennt den Ort");
  });
  it("gallery thumbnails: another standard width of the same file", () => {
    expect(thumbAt(photo("a.jpg").thumb, 500, 250)).toBe(
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/a.jpg/250px-a.jpg",
    );
    expect(thumbAt("https://u/thumb/8/83/E.tif/lossy-page1-500px-E.tif.jpg", 500, 250)).toBe(
      "https://u/thumb/8/83/E.tif/lossy-page1-250px-E.tif.jpg",
    );
  });
});

describe("look around", () => {
  it("reduced motion: steps of 360/n back to the start direction", () => {
    expect(lookAroundBearings(-15, 8)).toEqual([-15, 30, 75, 120, 165, 210, 255, 300, 345]);
  });
  it("ground ring: n points at the given distance", () => {
    const pts = ringPoints(8, 46.5, 120, 8);
    expect(pts).toHaveLength(8);
    for (const [lon, lat] of pts) expect(Math.abs(distM(8, 46.5, lon, lat) - 120)).toBeLessThan(1);
  });
});
