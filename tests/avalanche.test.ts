import { describe, expect, it } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import {
  LEVEL_COLOR,
  SLF_BULLETIN_URL,
  aspectRoseSvg,
  elevationText,
  levelCounts,
  mapFeatures,
  parseBulletin,
  ratingLabel,
  refreshTtl,
  statusLine,
  validity,
  type RawBulletin,
} from "../src/logic/avalanche";
import { avalancheLegendHtml, regionHtml } from "../src/map/avalanche";

const square = (x: number): GeoJSON.Polygon => ({
  type: "Polygon",
  coordinates: [
    [
      [x, 46],
      [x + 0.1, 46],
      [x + 0.1, 46.1],
      [x, 46],
    ],
  ],
});

/** Shape of the real answer (SLF v5 GeoJSON, 12.12.2026), shortened. */
const FC: RawBulletin = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: square(7),
      properties: {
        bulletinID: "a",
        lang: "de",
        validTime: { startTime: "2026-12-12T16:00:00Z", endTime: "2026-12-13T16:00:00Z" },
        nextUpdate: "2026-12-13T07:00:00Z",
        publicationTime: "2026-12-12T16:00:00Z",
        unscheduled: false,
        regions: [{ regionID: "CH-1111", name: "Waadtländer Voralpen" }],
        dangerRatings: [
          {
            mainValue: "moderate",
            validTimePeriod: "all_day",
            customData: { CH: { subdivision: "minus" } },
          },
        ],
        avalancheProblems: [
          {
            problemType: "wind_slab",
            dangerRatingValue: "moderate",
            validTimePeriod: "all_day",
            elevation: { lowerBound: "1600" },
            aspects: ["N", "NE", "E", "SE", "W", "NW"],
          },
        ],
        fill: "#FFFF00",
      },
    },
    {
      type: "Feature",
      geometry: square(8),
      properties: {
        bulletinID: "b",
        validTime: { startTime: "2026-12-12T16:00:00Z", endTime: "2026-12-13T16:00:00Z" },
        nextUpdate: "2026-12-13T07:00:00Z",
        publicationTime: "2026-12-12T16:00:00Z",
        regions: [{ regionID: "CH-4222", name: "Region B" }],
        dangerRatings: [
          {
            mainValue: "considerable",
            elevation: { lowerBound: "2200" },
            customData: { CH: { subdivision: "plus" } },
          },
          { mainValue: "moderate", elevation: { upperBound: "2200" }, validTimePeriod: "later" },
        ],
        avalancheProblems: [
          {
            problemType: "wet_snow",
            validTimePeriod: "later",
            elevation: { upperBound: "treeline" },
            aspects: ["S"],
          },
        ],
        fill: null, // colour from the level
      },
    },
    // region without a rating in this bulletin (like southern Ticino on 12.12.2026)
    {
      type: "Feature",
      geometry: square(9),
      properties: { fill: null, regions: [{ regionID: "CH-6131", name: "Luganese" }] },
    },
  ],
};

const T = (s: string) => Date.parse(s);

describe("SLF bulletin (Nr. 86)", () => {
  it("uses the stable v5 GeoJSON endpoint below /api/bulletin/ (desktop allow-list)", () => {
    expect(SLF_BULLETIN_URL).toBe("https://aws.slf.ch/api/bulletin/caaml/v5/de/geojson");
  });

  it("reads level, subdivision, elevations, aspects and periods unchanged", () => {
    const b = parseBulletin(FC);
    expect(b.empty).toBe(false);
    const a = b.regions.get("CH-1111")!;
    expect(a.level).toBe(2);
    expect(a.color).toBe("#FFFF00");
    expect(a.ratings[0].label).toBe("mässig (2-)");
    expect(a.problems[0]).toMatchObject({
      label: "Triebschnee",
      elevation: "oberhalb von 1600 m",
      aspects: ["N", "NO", "O", "SO", "W", "NW"],
      period: "",
    });
    const r = b.regions.get("CH-4222")!;
    expect(r.level).toBe(3); // highest rating colours the region
    expect(r.color).toBe(LEVEL_COLOR[3]);
    expect(r.ratings.map((x) => [x.label, x.elevation, x.period])).toEqual([
      ["erheblich (3+)", "oberhalb von 2200 m", ""],
      ["mässig (2)", "unterhalb von 2200 m", "später am Tag"],
    ]);
    expect(r.problems[0].elevation).toBe("unterhalb von der Waldgrenze");
  });

  it("keeps a region without rating as 'no level' – nothing guessed", () => {
    const b = parseBulletin(FC);
    const l = b.regions.get("CH-6131")!;
    expect(l.level).toBe(0);
    expect(l.color).toBeNull();
    expect(l.ratings).toEqual([]);
    expect(levelCounts(b)).toEqual([1, 0, 1, 1, 0, 0]);
  });

  it("labels the special values and the elevation forms", () => {
    expect(ratingLabel({ mainValue: "no_snow" })).toBe("kein Schnee");
    expect(ratingLabel({ mainValue: "no_rating" })).toBe("keine Beurteilung");
    expect(ratingLabel({ mainValue: "very_high" })).toBe("sehr gross (5)");
    expect(ratingLabel({ mainValue: "xyz" })).toBe("keine Gefahrenstufe");
    expect(elevationText({ lowerBound: "1800", upperBound: "2400" })).toBe(
      "zwischen 1800 m und 2400 m",
    );
    expect(elevationText(undefined)).toBe("");
  });

  it("validity: valid, expired, not yet, and no bulletin at all", () => {
    const b = parseBulletin(FC);
    expect(validity(b, T("2026-12-13T08:00:00Z"))).toBe("valid");
    expect(validity(b, T("2026-12-13T16:00:00Z"))).toBe("expired");
    expect(validity(b, T("2026-12-12T15:00:00Z"))).toBe("future");
    const none = parseBulletin({ type: "FeatureCollection", features: [] });
    expect(none.empty).toBe(true);
    expect(validity(none, Date.now())).toBe("none");
    expect(statusLine(none, Date.now())).toContain("kein Lawinenbulletin");
    expect(parseBulletin(null).empty).toBe(true);
  });

  it("uses the window in which every regional part is valid", () => {
    const fc = structuredClone(FC);
    fc.features[1].properties.validTime = {
      startTime: "2026-12-12T16:00:00Z",
      endTime: "2026-12-13T07:00:00Z",
    };
    const b = parseBulletin(fc);
    expect(b.validTo).toBe(T("2026-12-13T07:00:00Z"));
    expect(validity(b, T("2026-12-13T08:00:00Z"))).toBe("expired");
  });

  it("status line in Swiss time with next issue", () => {
    const b = parseBulletin(FC);
    const s = statusLine(b, T("2026-12-13T06:00:00Z"));
    expect(s).toMatch(/^gültig: Sa\.?, 12\.12\.?,? 17:00 bis So\.?, 13\.12\.?,? 17:00/);
    expect(s).toContain("nächste Ausgabe So");
    expect(s).toContain("08:00");
  });

  it("refreshes a stored answer fetched before the next issue", () => {
    const b = parseBulletin(FC);
    const max = 30 * 60 * 1000;
    const next = T("2026-12-13T07:00:00Z");
    // fetched before the next issue, now after it: outdated
    expect(refreshTtl(b, next - 3600e3, next + 60e3, max)).toBeLessThan(
      next + 60e3 - (next - 3600e3),
    );
    // fetched after the next issue: normal rule
    expect(refreshTtl(b, next + 10e3, next + 60e3, max)).toBe(max);
    // before the next issue: normal rule
    expect(refreshTtl(b, next - 7200e3, next - 3600e3, max)).toBe(max);
  });

  it("map features: one per region with level and colour", () => {
    const b = parseBulletin(FC);
    const fc = mapFeatures(FC, b);
    expect(fc.features.map((f) => f.properties)).toEqual([
      { rid: "CH-1111", lvl: 2, col: "#FFFF00" },
      { rid: "CH-4222", lvl: 3, col: LEVEL_COLOR[3] },
      { rid: "CH-6131", lvl: 0, col: "" },
    ]);
  });

  it("compass rose fills exactly the aspects of the problem", () => {
    const svg = aspectRoseSvg(["N", "SE"]);
    expect(svg.match(/ava-asp-on/g)).toHaveLength(2);
    expect(svg.match(/ava-asp-off/g)).toHaveLength(6);
    expect(svg).toContain('class="ava-asp-on" data-aspect="SE"');
  });

  it("info window: level, problems, validity, link, source and the safety note", () => {
    const b = parseBulletin(FC);
    const html = regionHtml(b.regions.get("CH-1111")!, b, T("2026-12-13T08:00:00Z"));
    expect(html).toContain("Waadtländer Voralpen");
    expect(html).toContain("mässig (2-)");
    expect(html).toContain("Triebschnee");
    expect(html).toContain("oberhalb von 1600 m");
    expect(html).toContain("Expositionen N, NO, O, SO, W, NW");
    expect(html).toContain("https://www.slf.ch/de/lawinenbulletin-und-schneesituation/");
    expect(html).toContain("WSL-Institut für Schnee- und Lawinenforschung SLF");
    expect(html).toContain("Ersetzt keine Lawinenbeurteilung");
    const expired = regionHtml(b.regions.get("CH-1111")!, b, T("2026-12-14T08:00:00Z"));
    expect(expired).toContain("abgelaufen");
    const none = regionHtml(b.regions.get("CH-6131")!, b, T("2026-12-13T08:00:00Z"));
    expect(none).toContain("Keine Gefahrenstufe für diese Region");
  });

  it("legend lists the five levels and the note", () => {
    const html = avalancheLegendHtml();
    for (const l of ["gering", "mässig", "erheblich", "gross", "sehr gross"])
      expect(html).toContain(l);
    expect(html).toContain("Ersetzt keine Lawinenbeurteilung");
  });

  it("fill colour expression is valid MapLibre style", () => {
    const style = {
      version: 8,
      sources: { a: { type: "geojson", data: mapFeatures(FC, parseBulletin(FC)) } },
      layers: [
        {
          id: "f",
          type: "fill",
          source: "a",
          paint: {
            "fill-color": [
              "case",
              [">", ["get", "lvl"], 0],
              ["coalesce", ["get", "col"], LEVEL_COLOR[3]],
              "rgba(0,0,0,0)",
            ],
          },
        },
      ],
    };
    expect(validateStyleMin(style as never)).toEqual([]);
  });
});
