import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addressSearchUrl,
  chunks,
  crowKm,
  driveTargets,
  fmtTravel,
  homeKey,
  parseAddresses,
  parseTable,
  ptCell,
  sanitizeHome,
  tableUrl,
  TABLE_CHUNK,
  typicalWeekday,
  type Home,
} from "../src/logic/home";
import { homeSortFallsBack, sortRoutes } from "../src/logic/sort";
import { DEFAULT_FILTERS } from "../src/types";
import { exportUserData, parseUserImport } from "../src/logic/userio";
import { mkRoute } from "./fixtures";

const BERN: Home = { name: "Bern", lat: 46.94901, lon: 7.43913, kind: "city", station: "Bern" };

describe("home: stored value", () => {
  it("accepts a valid home and trims", () => {
    expect(sanitizeHome({ ...BERN, name: " Bern " })).toEqual(BERN);
    expect(sanitizeHome({ ...BERN, station: "" })?.station).toBeNull();
  });
  it("refuses invalid or foreign homes", () => {
    expect(sanitizeHome(null)).toBeNull();
    expect(sanitizeHome({ ...BERN, kind: "x" })).toBeNull();
    expect(sanitizeHome({ ...BERN, lat: 52.5, lon: 13.4 })).toBeNull(); // Berlin
    expect(sanitizeHome({ ...BERN, lat: "46.9" })).toBeNull();
    expect(sanitizeHome({ ...BERN, name: "" })).toBeNull();
    expect(sanitizeHome({ ...BERN, station: 5 })).toBeNull();
  });
  it("key changes only with the rounded position", () => {
    expect(homeKey(BERN)).toBe("46.949,7.439");
    expect(homeKey({ lat: 46.94912, lon: 7.43888 })).toBe(homeKey(BERN));
    expect(homeKey({ lat: 46.951, lon: 7.439 })).not.toBe(homeKey(BERN));
  });
});

describe("home: straight line", () => {
  it("distance to the route start, null without start or home", () => {
    const r = mkRoute({ id: "a", start: { name: "S", lat: 47.38395, lon: 8.53015 } });
    expect(crowKm(BERN, r)).toBeGreaterThan(94);
    expect(crowKm(BERN, r)).toBeLessThan(97);
    expect(crowKm(null, r)).toBeNull();
    expect(crowKm(BERN, mkRoute({ id: "b", start: null }))).toBeNull();
  });
});

describe("home: car table", () => {
  it("distinct starts, stable order, chunked", () => {
    const rs = [
      mkRoute({ id: "a", start: { name: "x", lat: 46.5, lon: 7.5 } }),
      mkRoute({ id: "b", start: { name: "y", lat: 46.5, lon: 7.5 } }),
      mkRoute({ id: "c", start: { name: "z", lat: 46.1, lon: 7.1 } }),
      mkRoute({ id: "d", start: null }),
    ];
    expect(driveTargets(rs)).toEqual(["7.10000,46.10000", "7.50000,46.50000"]);
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(TABLE_CHUNK).toBeLessThanOrEqual(100);
  });
  it("URL: home rounded to ~100 m as source 0, then the starts", () => {
    const u = new URL(tableUrl(BERN, ["7.10000,46.10000", "7.50000,46.50000"]));
    expect(u.host).toBe("routing.openstreetmap.de");
    expect(u.pathname).toBe(
      "/routed-car/table/v1/driving/7.439,46.949;7.10000,46.10000;7.50000,46.50000",
    );
    expect(u.searchParams.get("sources")).toBe("0");
    expect(u.searchParams.get("annotations")).toBe("duration,distance");
  });
  it("parses durations, distances and snap distance; null = no route", () => {
    const cells = parseTable(
      {
        code: "Ok",
        durations: [[0, 5407.1, null]],
        distances: [[0, 122519.2, null]],
        destinations: [{ distance: 1 }, { distance: 8.2 }, { distance: 2400 }],
      },
      2,
    );
    expect(cells[0]).toEqual({ min: 5407.1 / 60, km: 122.5192, snapM: 8.2 });
    expect(cells[1]).toBeNull();
  });
  it("refuses an error answer or a wrong size", () => {
    expect(() => parseTable({ code: "TooBig" }, 2)).toThrow(/TooBig/);
    expect(() => parseTable({ code: "Ok", durations: [[0, 1]], distances: [[0, 1]] }, 2)).toThrow();
  });
});

describe("home: typical bus and train", () => {
  it("next Tuesday–Thursday after today", () => {
    expect(typicalWeekday(new Date(2026, 11, 12))).toBe("2026-12-15"); // Sa → Di
    expect(typicalWeekday(new Date(2026, 11, 15))).toBe("2026-12-16"); // Di → Mi
    expect(typicalWeekday(new Date(2026, 11, 17))).toBe("2026-12-22"); // Do → Di
  });
  it("fastest connection, then fewest changes", () => {
    const c = (minutes: number, transfers: number) => ({
      departure: "",
      arrival: "",
      minutes,
      transfers,
      products: [],
    });
    expect(ptCell([c(80, 2), c(75, 3), c(75, 1)], "2026-12-15", "Bern", "Kandersteg")).toEqual({
      min: 75,
      transfers: 1,
      date: "2026-12-15",
      from: "Bern",
      to: "Kandersteg",
    });
    expect(ptCell([], "2026-12-15", "Bern", "X")).toBeNull();
  });
  it("travel times rounded to 5 min", () => {
    expect(fmtTravel(41)).toBe("40 min");
    expect(fmtTravel(2)).toBe("5 min");
    expect(fmtTravel(63)).toBe("1 h 05 min");
    expect(fmtTravel(120)).toBe("2 h");
  });
});

describe("home: address search", () => {
  it("only the search text and type go out", () => {
    const u = new URL(addressSearchUrl("  Bundesplatz 3 Bern "));
    expect(u.host).toBe("transport.opendata.ch");
    expect([...u.searchParams.keys()]).toEqual(["query", "type"]);
    expect(u.searchParams.get("query")).toBe("Bundesplatz 3 Bern");
    expect(u.searchParams.get("type")).toBe("address");
  });
  it("hits with x = lat, y = lon; duplicates and invalid dropped", () => {
    const hs = parseAddresses({
      stations: [
        { name: "Bern, Bundesplatz 3", coordinate: { x: 46.946705, y: 7.444771 } },
        { name: "Bern, Bundesgasse 3", coordinate: { x: 46.946311, y: 7.441531 } },
        { name: "Bern, Bundesgasse 3", coordinate: { x: 46.946383, y: 7.443504 } },
        { name: "Irgendwo", coordinate: { x: null, y: null } },
      ],
    });
    expect(hs.map((h) => h.name)).toEqual(["Bern, Bundesplatz 3", "Bern, Bundesgasse 3"]);
    expect(hs[0]).toMatchObject({ lat: 46.946705, lon: 7.444771, kind: "address", station: null });
  });
});

describe("home: sorting", () => {
  const rs = [
    mkRoute({ id: "far", start: { name: "f", lat: 46.0, lon: 9.0 } }),
    mkRoute({ id: "near", start: { name: "n", lat: 46.95, lon: 7.45 } }),
    mkRoute({ id: "mid", start: { name: "m", lat: 46.6, lon: 7.6 } }),
    mkRoute({ id: "none", start: null }),
  ];
  const car: Record<string, number> = { far: 150, mid: 30 };
  const ctx = {
    car: (r: (typeof rs)[number]) => car[r.id] ?? null,
    crow: (r: (typeof rs)[number]) => crowKm(BERN, r),
  };
  const ids = (key: "homeCar" | "homeCrow", h = ctx as typeof ctx | null) =>
    sortRoutes(rs, key, DEFAULT_FILTERS, h).map((r) => r.id);
  it("by straight line", () => {
    expect(ids("homeCrow")).toEqual(["near", "mid", "far", "none"]);
  });
  it("by driving time; not yet computed follow by straight line", () => {
    expect(ids("homeCar")).toEqual(["mid", "far", "near", "none"]);
  });
  it("without home: falls back to relevance", () => {
    expect(homeSortFallsBack("homeCar", null)).toBe(true);
    expect(homeSortFallsBack("homeCar", ctx)).toBe(false);
    expect(homeSortFallsBack("name", null)).toBe(false);
    expect(ids("homeCar", null)).toEqual(
      sortRoutes(rs, "relevance", DEFAULT_FILTERS).map((r) => r.id),
    );
  });
});

describe("home: export and import (Meine Daten)", () => {
  it("round trip with home; files without home stay valid", () => {
    const text = exportUserData({}, new Date("2026-12-12T10:00:00Z"), [], BERN);
    expect(JSON.parse(text).home).toEqual(BERN);
    const res = parseUserImport(text);
    expect(res).toMatchObject({ ok: true, home: BERN });
    const without = parseUserImport(exportUserData({}));
    expect(without.ok && "home" in without).toBe(false);
  });
  it("refuses an invalid home", () => {
    const doc = JSON.parse(exportUserData({}));
    doc.home = { ...BERN, lat: 0 };
    expect(parseUserImport(JSON.stringify(doc))).toMatchObject({ ok: false });
  });
});

/* ---------- state: background car table, cache-first, kept per home ---------- */

class MemoryStorage {
  private m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
}

const cachedJson = vi.fn();
const loadConnections = vi.fn();
const nearestStation = vi.fn();
vi.mock("../src/data/apicache", () => ({
  cachedJson: (...a: unknown[]) => cachedJson(...a) as unknown,
  DAY: 86_400_000,
  HOUR: 3_600_000,
}));
vi.mock("../src/logic/connections", () => ({
  loadConnections: (...a: unknown[]) => loadConnections(...a) as unknown,
  nearestStation: (...a: unknown[]) => nearestStation(...a) as unknown,
}));

/** table answer: n destinations, minutes = index × 10 */
const answer = (url: string) => {
  const n = new URL(url).pathname.split(";").length - 1;
  const row = [0, ...Array.from({ length: n }, (_, i) => (i + 1) * 600)];
  return {
    data: {
      code: "Ok",
      durations: [row],
      distances: [row.map((d) => d * 20)],
      destinations: row.map(() => ({ distance: 5 })),
    },
    stale: false,
    at: 0,
  };
};

describe("home state", () => {
  const many = Array.from({ length: 230 }, (_, i) =>
    mkRoute({ id: `r${i}`, start: { name: "s", lat: 46 + i / 1000, lon: 7.5 } }),
  );

  beforeEach(async () => {
    vi.stubGlobal("localStorage", new MemoryStorage());
    cachedJson.mockReset().mockImplementation((url: string) => Promise.resolve(answer(url)));
    loadConnections.mockReset();
    nearestStation.mockReset().mockResolvedValue("Bern, Bundesplatz");
    (await import("../src/state/home")).resetHomeForTests();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("computes all starts in chunks of TABLE_CHUNK and keeps them", async () => {
    const h = await import("../src/state/home");
    h.homeRoutes(many);
    expect(cachedJson).not.toHaveBeenCalled(); // no home yet
    h.setHome(BERN);
    await vi.waitFor(() => expect(h.homeProgress().running).toBe(false));
    expect(cachedJson).toHaveBeenCalledTimes(3); // 230 starts → 100 + 100 + 30
    expect(h.homeProgress()).toMatchObject({ done: 230, total: 230, error: null });
    expect(h.driveFor(many[0])?.min).toBe(10);
    // TTL: a long-lived, cache-first request
    expect(cachedJson.mock.calls[0][1].ttlMs).toBeGreaterThan(300 * 86_400_000);
    // stored: after a restart nothing is requested again
    h.resetHomeForTests();
    cachedJson.mockClear();
    h.homeRoutes(many);
    await vi.waitFor(() => expect(h.homeProgress().running).toBe(false));
    expect(cachedJson).not.toHaveBeenCalled();
    expect(h.getHome()?.name).toBe("Bern");
    expect(h.driveFor(many[229])).toBeDefined();
  });

  it("a new home drops the old times; deleting removes everything", async () => {
    const h = await import("../src/state/home");
    h.homeRoutes(many.slice(0, 5));
    h.setHome(BERN);
    await vi.waitFor(() => expect(h.homeProgress().done).toBe(5));
    h.setHome({ ...BERN, name: "Thun", lat: 46.75, lon: 7.63, station: "Thun" });
    expect(h.driveFor(many[0])).toBeUndefined();
    await vi.waitFor(() => expect(h.homeProgress().done).toBe(5));
    expect(cachedJson.mock.calls.at(-1)![0]).toContain("/7.630,46.750;");
    h.setHome(null);
    expect(h.getHome()).toBeNull();
    expect(localStorage.getItem("wr.home.v1")).toBeNull();
    expect(localStorage.getItem("wr.homedrive.v1")).toBeNull();
  });

  it("server error: progress shows it, retry continues where it stopped", async () => {
    const h = await import("../src/state/home");
    cachedJson
      .mockImplementationOnce((url: string) => Promise.resolve(answer(url)))
      .mockRejectedValueOnce(new Error("routing.openstreetmap.de 503"));
    h.homeRoutes(many);
    h.setHome(BERN);
    await vi.waitFor(() => expect(h.homeProgress().error).toMatch(/503/));
    expect(h.homeProgress().done).toBe(100);
    await h.computeDrives();
    expect(h.homeProgress()).toMatchObject({ done: 230, error: null, running: false });
    expect(cachedJson).toHaveBeenCalledTimes(4);
  });

  it("an address home gets its nearest station from rounded coordinates", async () => {
    const h = await import("../src/state/home");
    h.setHome({
      name: "Bern, Bundesplatz 3",
      lat: 46.946705,
      lon: 7.444771,
      kind: "address",
      station: null,
    });
    await vi.waitFor(() => expect(h.getHome()?.station).toBe("Bern, Bundesplatz"));
    expect(nearestStation).toHaveBeenCalledWith(46.947, 7.445);
  });

  it("bus and train: typical connection for the opened route, kept per home", async () => {
    const h = await import("../src/state/home");
    loadConnections.mockResolvedValue([
      { departure: "", arrival: "", minutes: 95, transfers: 2, products: [] },
      { departure: "", arrival: "", minutes: 88, transfers: 1, products: [] },
    ]);
    h.setHome(BERN);
    const r = mkRoute({ id: "k", pt_start: "Kandersteg" });
    expect(h.ptFor(r)).toBeUndefined();
    const c = await h.loadPtFor(r);
    expect(c).toMatchObject({ min: 88, transfers: 1, from: "Bern", to: "Kandersteg" });
    const [from, to, , time] = loadConnections.mock.calls[0];
    expect([from, to, time]).toEqual(["Bern", "Kandersteg", "07:00"]);
    await h.loadPtFor(r);
    expect(loadConnections).toHaveBeenCalledTimes(1);
    // no station at the start: nothing asked
    expect(await h.loadPtFor(mkRoute({ id: "x", pt_start: null }))).toBeUndefined();
    expect(loadConnections).toHaveBeenCalledTimes(1);
  });
});
