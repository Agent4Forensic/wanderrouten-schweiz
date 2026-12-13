import { describe, expect, it } from "vitest";
import { buildGpx } from "../src/logic/gpx";
import { cumulativeMinutes, minutesPerKm, SEGMENT_M } from "../src/logic/hikingtime";
import { buildOwnGpx, fileName } from "../src/ownroute/export";
import { climb, figuresOf, profileOf, subsample } from "../src/ownroute/stats";
import { fmtDuration, fmtInt, fmtKm, fmtM, signpostMinutes } from "../src/ui/format";
import type { TrackFeature } from "../src/types";
import { mkDetail, mkRoute } from "./fixtures";

/** Checks of the figures and exports against the rules of DECISIONS Nr. 109. */

describe("Gehzeit (Schweizer Wanderzeit-Formel)", () => {
  it("4,2 km/h in der Ebene, Diagramm des Handbuchs: 1000 m mit +100 m → 20 min", () => {
    expect(60 / minutesPerKm(0)).toBeCloseTo(4.2, 2);
    expect(minutesPerKm(1)).toBeCloseTo(20, 0);
  });

  it("Polynom und lineare Äste treffen sich bei ±40 %", () => {
    expect(Math.abs(minutesPerKm(3.999) - 68)).toBeLessThan(1.5);
    expect(Math.abs(minutesPerKm(-3.999) - 36)).toBeLessThan(1);
  });

  it("20-m-Abschnitte wie die Pipeline: Rauschen von ±5 m alle 10 m kostet keine Zeit", () => {
    expect(SEGMENT_M).toBe(20);
    const d = Array.from({ length: 101 }, (_, i) => i * 10);
    const z = d.map((_, i) => 500 + (i % 2) * 5);
    expect(cumulativeMinutes(d, z).at(-1)).toBeCloseTo(14.271, 2);
  });
});

describe("Rundung wie auf Wegweisern (Handbuch Signalisation Wanderwege §2.1.3)", () => {
  it("auf 5 min, ab 3 h x h 05 / x h 55 auf die volle Stunde", () => {
    expect(signpostMinutes(1.02)).toBe(60);
    expect(signpostMinutes(2 + 57 / 60)).toBe(175);
    expect(signpostMinutes(3 + 5 / 60)).toBe(180);
    expect(signpostMinutes(3 + 55 / 60)).toBe(240);
    expect(signpostMinutes(3 + 50 / 60)).toBe(230);
  });

  it("Anzeige", () => {
    expect(fmtDuration(3 + 4 / 60)).toBe("3 h");
    expect(fmtDuration(2 + 57 / 60)).toBe("2 h 55 min");
    expect(fmtDuration(0.02)).toBe("5 min");
    expect(fmtDuration(null)).toBe("–");
  });

  it("Schweizer Schreibweise: 1'234 m, 1'234.5 km", () => {
    expect(fmtM(1234)).toBe("1'234 m");
    expect(fmtInt(12345)).toBe("12'345");
    expect(fmtKm(1234.5)).toBe("1'234.5 km");
  });
});

describe("Auf- und Abstieg (eigene Route, gleiche Regel wie der Katalog)", () => {
  it("Höhen alle 20 m, jede Änderung gezählt", () => {
    const d = [0, 10, 20, 30, 40, 50];
    expect(subsample(d, [1, 2, 3, 4, 5, 6])).toEqual([1, 3, 5, 6]);
    expect(climb([0, 20, 40, 60, 80, 100], [100, 103, 101, 110, 108, 120])).toEqual({
      up: 24,
      down: 4,
    });
  });

  it("Profil ungeglättet: Gipfelhöhe bleibt erhalten, Auf − Ab = Höhendifferenz", () => {
    const coords: [number, number, number][] = [];
    for (let i = 0; i <= 40; i++)
      coords.push([8 + i * 0.0002, 46.5, 1000 + 100 - Math.abs(20 - i) * 5]);
    const p = profileOf(coords);
    const f = figuresOf(p);
    expect(f.high).toBeGreaterThan(1098); // 10-m samples next to the summit vertex
    expect(f.up - f.down).toBeCloseTo(p.z[p.z.length - 1] - p.z[0], 6);
  });
});

const ORDER: Record<string, string[]> = {
  metadata: ["name", "desc", "author", "copyright", "link", "time", "keywords", "bounds"],
  wpt: ["ele", "time", "name", "cmt", "desc", "src", "link", "sym", "type"],
  trk: ["name", "cmt", "desc", "src", "link", "number", "type", "extensions", "trkseg"],
};

/** Child order of metadata, wpt and trk as the GPX 1.1 XSD requires (xs:sequence). */
function checkOrder(gpx: string): void {
  for (const [el, order] of Object.entries(ORDER)) {
    for (const m of gpx.matchAll(new RegExp(`<${el}[ >][\\s\\S]*?</${el}>`, "g"))) {
      const inner = m[0].replace(/^<[^>]*>/, "").replace(/<trkseg>[\s\S]*<\/trkseg>/g, "<trkseg>");
      const kids = [...inner.matchAll(/<([a-z]+)[ >/]/g)]
        .map((k) => k[1])
        .filter((k) => order.includes(k));
      const idx = kids.map((k) => order.indexOf(k));
      expect(idx, `${el}: ${kids.join(",")}`).toEqual([...idx].sort((a, b) => a - b));
    }
  }
  expect(gpx.indexOf("<wpt") === -1 || gpx.indexOf("<wpt") < gpx.indexOf("<trk>")).toBe(true);
}

describe("GPX Katalog", () => {
  const profile = {
    source: "t",
    retrieved: "t",
    sample_step_m: 10,
    d: [0, 20, 40, 60],
    z: [1500, 1510, 1520, 1530],
    lon: [7.5, 7.50026, 7.50052, 7.50078],
    lat: [46.5, 46.5, 46.5, 46.5],
  };
  const feat: TrackFeature = {
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [7.5, 46.5],
        [7.50078, 46.5],
      ],
    },
    properties: {
      id: "t",
      method: "relation",
      profile,
      detail: mkDetail(),
      pois: [
        {
          kind: "hut",
          name: "Grüebli-Hütte",
          lon: 7.5004,
          lat: 46.5002,
          dist_to_track_m: 20,
          km: 0.03,
          osm: "",
          tags: { ele: "1515" },
        },
        {
          kind: "hut",
          name: null,
          lon: 7.5004,
          lat: 46.5002,
          dist_to_track_m: 20,
          km: 0.03,
          osm: "",
          tags: {},
        },
        {
          kind: "station",
          name: "Talstation",
          lon: 7.5,
          lat: 46.5001,
          dist_to_track_m: 10,
          km: 0,
          osm: "",
          tags: {},
        },
      ],
    },
  };
  const g = buildGpx(
    mkRoute({
      id: "t",
      name: "Über «Äbni»",
      type: "one-way",
      distance_km: 0.06,
      duration_h: 3 + 56 / 60,
      ascent_m: 1234,
      descent_m: 0,
    }),
    feat,
  );

  it("Reihenfolge nach XSD, Höhen an allen Punkten, Kennzahlen in desc", () => {
    checkOrder(g);
    expect(g).toContain("<desc>0.1 km · Gehzeit 4 h (Schweizer Wanderzeit-Formel, ohne Pausen)");
    expect(g).toContain("Aufstieg 1'234 m");
    expect(g).toMatch(/<license>https:\/\/opendatacommons.org\/licenses\/odbl\/1-0\/<\/license>/);
    expect(g).toContain("Höhen © swisstopo");
    expect(g).toContain("<name>Über «Äbni»</name>");
  });

  it("Wegpunkte: Start, Ziel, benannte Hütte mit Höhe, Station am Ende", () => {
    expect(g).toMatch(/<wpt [^>]*><ele>1500\.0<\/ele><name>Start: /);
    expect(g).toMatch(/<name>Ziel: /);
    expect(g).toContain("<ele>1515.0</ele><name>Hütte: Grüebli-Hütte</name>");
    expect(g).toContain("<name>Bahn: Talstation</name>");
    expect((g.match(/<name>Hütte: /g) ?? []).length).toBe(1); // unnamed hut skipped
  });
});

describe("GPX eigene Route", () => {
  const walked: [number, number, number][] = [];
  for (let i = 0; i < 60; i++) walked.push([8 + i * 0.0003, 46.6, 1500 + i * 2]);

  it("Bahnfahrt: eigenes trkseg je Fussstück, Stationen als Wegpunkte, Kennzahlen nur zu Fuss", () => {
    const g = buildOwnGpx("Grüebli & Co", walked, [
      [0, 19],
      [40, 59],
    ]);
    checkOrder(g);
    expect((g.match(/<trkseg>/g) ?? []).length).toBe(2);
    expect((g.match(/<trkpt /g) ?? []).length).toBe(40);
    expect(g).toContain("<name>Bahn 1: einsteigen</name>");
    expect(g).toContain("<name>Bahn 1: aussteigen</name>");
    expect(g).toContain("Bahnfahrten nicht eingerechnet");
    expect(g).toContain("<name>Grüebli &amp; Co</name>");
    expect(g).toContain("swisstopo");
    expect(g).toContain("OpenStreetMap");
    expect(g).toContain('xsi:schemaLocation="http://www.topografix.com/GPX/1/1');
  });

  it("ohne Bahn: ein trkseg, Start und Ziel", () => {
    const g = buildOwnGpx("Äbni", walked);
    checkOrder(g);
    expect((g.match(/<trkseg>/g) ?? []).length).toBe(1);
    expect(g).toMatch(/<name>Start<\/name>[\s\S]*<name>Ziel<\/name>/);
  });

  it("Dateiname ohne Umlaute und Sonderzeichen", () => {
    expect(fileName("Grüebli – Strasse/Gruss")).toBe("gruebli-strasse-gruss.gpx");
    expect(fileName("Fussweg über Gruß")).toBe("fussweg-uber-gruss.gpx");
    expect(fileName("«»")).toBe("eigene-route.gpx");
  });
});
