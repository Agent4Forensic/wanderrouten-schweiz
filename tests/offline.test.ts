import { describe, expect, it } from "vitest";
import {
  answersRow,
  datedRow,
  fmtDuration,
  linesOf,
  packPercent,
  routeCells,
  sourceLabel,
  tilesRow,
  timetableRow,
} from "../src/logic/offline";
import { lonLatToTile } from "../src/logic/tiles";

// node:fs without @types/node (tests only), as in overview.test.ts
type Fs = {
  readFileSync(p: string, enc: string): string;
  writeFileSync?(p: string, d: string): void;
};
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const root = new URL("../", import.meta.url).pathname;

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-12T12:00:00Z");

describe("offline pack: route cells", () => {
  it("covers the line with a margin, each tile once", () => {
    // ~4 km west–east at Bern
    const cells = routeCells([
      [
        [7.4, 46.95],
        [7.45, 46.95],
      ],
    ]);
    const [x0, y] = lonLatToTile(7.4, 46.95, 14);
    const [x1] = lonLatToTile(7.45, 46.95, 14);
    for (let x = x0; x <= x1; x++) expect(cells).toContainEqual([x, y]);
    expect(new Set(cells.map((c) => c.join("/"))).size).toBe(cells.length);
    // margin 0,5 km < one z14 tile (≈ 1,7 km): at most one more tile on each side
    expect(Math.min(...cells.map((c) => c[0]))).toBeGreaterThanOrEqual(x0 - 1);
    expect(Math.max(...cells.map((c) => c[0]))).toBeLessThanOrEqual(x1 + 1);
    expect(routeCells([])).toEqual([]);
  });

  it("reads LineString and MultiLineString", () => {
    const fc = {
      features: [
        {
          geometry: {
            type: "LineString",
            coordinates: [
              [7, 46],
              [7.1, 46],
            ],
          },
        },
        {
          geometry: {
            type: "MultiLineString",
            coordinates: [
              [
                [8, 46],
                [8.1, 46],
              ],
              [[9, 46]],
            ],
          },
        },
        { geometry: { type: "Point", coordinates: [1, 2] } },
        { geometry: null },
      ],
    };
    expect(linesOf(fc)).toHaveLength(3);
    expect(linesOf(null)).toEqual([]);
  });

  it("real routes: about half of the z14 tiles of the country", () => {
    const fc = JSON.parse(fs.readFileSync(root + "data/tracks-overview.geojson", "utf8"));
    const cells = routeCells(linesOf(fc));
    // whole Switzerland at z14: 15'342 tiles (crates/wr-net pack test)
    expect(cells.length).toBeGreaterThan(3000);
    expect(cells.length).toBeLessThan(15342 * 0.7);
    // for the size estimate in the report (Rust test reads this file when asked to)
    const out = (globalThis as { process?: { env?: Record<string, string> } }).process?.env
      ?.WR_ROUTE_CELLS_OUT;
    if (out && fs.writeFileSync) fs.writeFileSync(out, JSON.stringify(cells));
  });
});

describe("offline pack: formatting", () => {
  it("duration and progress", () => {
    expect(fmtDuration(30)).toBe("< 1 min");
    expect(fmtDuration(45 * 60)).toBe("≈ 45 min");
    expect(fmtDuration(3 * 3600 + 20 * 60)).toBe("≈ 3 h 20 min");
    expect(fmtDuration(4 * 3600)).toBe("≈ 4 h");
    expect(fmtDuration(52 * 3600)).toBe("≈ 2 Tage 4 h");
    expect(fmtDuration(-1)).toBe("–");
    const s = { phase: "running", total: 200, local: 50, downloaded: 49, failed: 1 };
    expect(packPercent(s)).toBe(50);
    expect(packPercent({ ...s, total: 0 })).toBe(0);
    expect(packPercent({ ...s, total: 0, phase: "done" })).toBe(100);
    expect(packPercent({ ...s, local: 500 })).toBe(100);
  });

  it("names tile sources", () => {
    expect(
      sourceLabel("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"),
    ).toMatch(/Höhen/);
    expect(
      sourceLabel(
        "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/{z}/{x}/{y}.pbf",
      ),
    ).toMatch(/Basiskarte/);
    expect(sourceLabel("resources")).toMatch(/Schriften/);
    expect(sourceLabel("https://example.org/t/{z}/{x}/{y}.png")).toBe("example.org");
  });
});

describe("Datenstand", () => {
  it("dated sources: outdated after the rule of thumb, unknown when missing", () => {
    const fresh = datedRow("OSM", "2026-12-11T21:21:20Z", 90, NOW, "x");
    expect(fresh.state).toBe("aktuell");
    expect(fresh.stand).toMatch(/^Stand 1[12]\.12\.2026/);
    const old = datedRow("OSM", "2026-08-01", 90, NOW, "x");
    expect(old.state).toBe("veraltet");
    expect(old.hint).toMatch(/Faustregel/);
    expect(datedRow("OSM", null, 90, NOW, "").state).toBe("ungeprüft");
    expect(datedRow("OSM", "kein Datum", 90, NOW, "").state).toBe("ungeprüft");
  });

  it("timetable: not yet valid, valid, expired", () => {
    const src = { year: 2027, valid_from: "2026-12-13", valid_to: "2027-12-11" };
    expect(timetableRow(src, NOW).state).toBe("noch nicht gültig");
    expect(timetableRow(src, Date.parse("2027-03-01")).state).toBe("aktuell");
    const exp = timetableRow(src, Date.parse("2027-12-20"));
    expect(exp.state).toBe("abgelaufen");
    expect(exp.hint).toMatch(/Pipeline/);
    expect(timetableRow(null, NOW).state).toBe("ungeprüft");
  });

  it("tiles and stored answers: outdated ones are marked, not hidden", () => {
    const t = {
      source: "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/{z}/{x}/{y}.pbf",
      tiles: 1200,
      bytes: 1,
      oldest: NOW - 120 * DAY,
      newest: NOW - 2 * DAY,
      outdated: 30,
    };
    const r = tilesRow(t, 90, NOW);
    expect(r.state).toBe("veraltet");
    expect(r.stand).toMatch(/2–120 Tage alt/);
    expect(r.hint).toMatch(/älter als 90 Tage/);
    expect(tilesRow({ ...t, outdated: 0 }, 90, NOW).state).toBe("aktuell");
    const a = answersRow(
      { host: "api.open-meteo.com", entries: 3, newest: NOW - 90 * 60_000, expired: 2 },
      NOW,
    );
    expect(a.state).toBe("veraltet");
    expect(a.stand).toMatch(/vor 2 h/);
    expect(
      answersRow({ host: "h", entries: 1, newest: NOW - 5 * 60_000, expired: 0 }, NOW).state,
    ).toBe("aktuell");
  });
});

describe("service worker (web version)", async () => {
  const { shouldRegisterSw } = await import("../src/platform/sw");
  it("only in the built web version over a secure origin", () => {
    const base = { prod: true, tauri: false, hasSw: true, secure: true };
    expect(shouldRegisterSw(base)).toBe(true);
    expect(shouldRegisterSw({ ...base, prod: false })).toBe(false);
    expect(shouldRegisterSw({ ...base, tauri: true })).toBe(false);
    expect(shouldRegisterSw({ ...base, hasSw: false })).toBe(false);
    expect(shouldRegisterSw({ ...base, secure: false })).toBe(false);
  });
});
