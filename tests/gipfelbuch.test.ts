import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BOOK_KEY,
  MAX_ENTRIES,
  bookStats,
  exportBook,
  fmtDateLong,
  fmtEle,
  groupByYear,
  loadBook,
  mergeBook,
  newId,
  parseBookImport,
  saveBook,
  validateEntry,
  type SummitEntry,
} from "../src/gipfelbuch/book";
import {
  MIN_GAP,
  assignRows,
  labelBoxes,
  layoutRidge,
  makeScale,
  relax,
  ridgeWidth,
} from "../src/gipfelbuch/ridge";
import { buildPeaks, fold, nearestPlace, searchPeaks } from "../src/gipfelbuch/peaks";
import { exportUserData, parseUserImport } from "../src/logic/userio";

const entry = (
  id: string,
  name: string,
  date: string,
  ele: number | null,
  extra: Partial<SummitEntry> = {},
): SummitEntry => ({
  id,
  name,
  ele,
  lon: ele == null ? null : 8 + id.length / 100,
  lat: ele == null ? null : 46.5,
  date,
  src: ele == null ? "own" : "swissnames3d",
  added: `${date}T18:00:00.000Z`,
  ...extra,
});

const BOOK: SummitEntry[] = [
  entry("a1", "Säntis", "2024-07-14", 2502),
  entry("a2", "Pilatus", "2024-09-01", 2128),
  entry("a3", "Matterhorn", "2025-08-12", 4478, { withWhom: "Reto", note: "Hörnligrat" }),
  entry("a4", "Uetliberg", "2025-03-02", 870),
  entry("a5", "Chli Hüreli", "2026-05-01", null),
];

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

describe("Gipfelbuch: schema and storage", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
  });
  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("stores and loads sorted by date", () => {
    expect(saveBook([...BOOK].reverse())).toBe(true);
    const raw = JSON.parse(localStorage.getItem(BOOK_KEY)!);
    expect(raw.version).toBe(1);
    expect(loadBook().map((e) => e.id)).toEqual(["a1", "a2", "a4", "a3", "a5"]);
  });

  it("skips damaged entries and unknown versions", () => {
    localStorage.setItem(
      BOOK_KEY,
      JSON.stringify({ version: 1, entries: [BOOK[0], { id: "x", name: "" }, BOOK[0]] }),
    );
    expect(loadBook()).toHaveLength(1);
    localStorage.setItem(BOOK_KEY, JSON.stringify({ version: 9, entries: BOOK }));
    expect(loadBook()).toEqual([]);
    localStorage.setItem(BOOK_KEY, "{kaputt");
    expect(loadBook()).toEqual([]);
  });

  it("validates strictly", () => {
    expect(typeof validateEntry({ ...BOOK[0], date: "2025-02-30" })).toBe("string");
    expect(typeof validateEntry({ ...BOOK[0], ele: 9000 })).toBe("string");
    expect(typeof validateEntry({ ...BOOK[0], lon: 8, lat: null })).toBe("string");
    expect(typeof validateEntry({ ...BOOK[0], extra: 1 })).toBe("string");
    expect(typeof validateEntry({ ...BOOK[0], src: "gps" })).toBe("string");
    expect(typeof validateEntry({ ...BOOK[0], note: "x".repeat(501) })).toBe("string");
    expect(validateEntry({ ...BOOK[0], note: "  " })).toEqual(BOOK[0]);
  });

  it("makes ids the schema accepts", () => {
    const id = newId(1_700_000_000_000, () => 0.5);
    expect(validateEntry({ ...BOOK[0], id })).toMatchObject({ id });
  });
});

describe("Gipfelbuch: import and export", () => {
  it("round-trips its own file", () => {
    const text = exportBook(BOOK, new Date("2026-12-13T10:00:00Z"));
    const res = parseBookImport(text);
    expect(res.ok && res.entries.length).toBe(5);
  });

  it("reads the summits of a full user export", () => {
    const text = exportUserData({}, new Date("2026-12-13T10:00:00Z"), [], null, BOOK);
    const res = parseBookImport(text);
    expect(res.ok && res.entries.map((e) => e.name)).toContain("Matterhorn");
    const user = parseUserImport(text);
    expect(user.ok && user.summits?.length).toBe(5);
  });

  it("leaves summits out of the user export when the book is empty", () => {
    const text = exportUserData({}, new Date("2026-12-13T10:00:00Z"));
    expect(JSON.parse(text).summits).toBeUndefined();
    const user = parseUserImport(text);
    expect(user.ok && user.summits).toBeUndefined();
  });

  it("rejects bad files with a German message", () => {
    expect(parseBookImport("nope")).toEqual({ ok: false, error: "Datei ist kein gültiges JSON." });
    expect(parseBookImport('{"app":"x"}').ok).toBe(false);
    const wrong = JSON.stringify({
      app: "wanderrouten-schweiz",
      kind: "gipfelbuch",
      version: 2,
      entries: [],
    });
    expect(parseBookImport(wrong)).toMatchObject({ ok: false });
    const many = JSON.stringify({
      app: "wanderrouten-schweiz",
      kind: "gipfelbuch",
      version: 1,
      entries: Array.from({ length: MAX_ENTRIES + 1 }, (_, i) =>
        entry(`n${i}`, "X", "2025-01-01", 1000),
      ),
    });
    expect(parseBookImport(many)).toMatchObject({ ok: false });
    const bad = JSON.stringify({
      app: "wanderrouten-schweiz",
      version: 2,
      exported: "2026-01-01",
      user: {},
      summits: [{}],
    });
    expect(parseUserImport(bad)).toMatchObject({ ok: false });
  });

  it("merges without doubling the same ascent", () => {
    const again = { ...BOOK[0], id: "zz" };
    const changed = { ...BOOK[1], note: "neu" };
    const fresh = entry("b1", "Rigi Kulm", "2026-06-06", 1797);
    const m = mergeBook(BOOK, [again, changed, fresh]);
    expect(m.added).toBe(1);
    expect(m.updated).toBe(1);
    expect(m.entries).toHaveLength(6);
    expect(m.entries.find((e) => e.id === "a2")?.note).toBe("neu");
  });
});

describe("Gipfelbuch: figures", () => {
  it("counts, highest, sum of checked heights", () => {
    const s = bookStats(BOOK);
    expect(s.count).toBe(5);
    expect(s.highest?.name).toBe("Matterhorn");
    expect(s.sumEle).toBe(2502 + 2128 + 4478 + 870);
    expect(s.unverified).toBe(1);
    expect(s.first).toBe("2024-07-14");
    expect(s.last).toBe("2026-05-01");
  });

  it("groups by year, newest first", () => {
    const g = groupByYear(BOOK);
    expect(g.map((x) => x.year)).toEqual([2026, 2025, 2024]);
    expect(g[1].entries.map((e) => e.name)).toEqual(["Matterhorn", "Uetliberg"]);
  });

  it("formats in Swiss German", () => {
    expect(fmtEle(4478)).toMatch(/^4[’']478 m$/);
    expect(fmtEle(null)).toBe("Höhe ungeprüft");
    expect(fmtDateLong("2025-08-12")).toBe("12. August 2025");
  });
});

describe("Berglinie geometry", () => {
  it("keeps summits apart and inside", () => {
    const x = relax([10, 12, 13, 500, 990, 995], MIN_GAP, 20, 1000);
    for (let i = 1; i < x.length; i++)
      expect(x[i] - x[i - 1]).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
    expect(x[0]).toBeGreaterThanOrEqual(20);
    expect(x.at(-1)).toBeLessThanOrEqual(1000);
    expect(x[3]).toBe(500);
  });

  it("asks for more width than there is when crowded", () => {
    expect(ridgeWidth(3, 900)).toBe(900);
    expect(ridgeWidth(40, 360)).toBeGreaterThan(360 + 39 * MIN_GAP - 400);
  });

  it("maps dates monotonically", () => {
    const s = makeScale([
      [0, 0],
      [10, 100],
      [10, 150],
      [20, 200],
    ]);
    expect(s(5)).toBe(50);
    expect(s(15)).toBe(150);
    expect(s(-1)).toBe(0);
    expect(s(30)).toBe(200);
  });

  it("puts labels in rows without overlap", () => {
    const one = (l: number, r: number) => [{ l, r, anchor: "middle" as const }];
    const rows = assignRows([one(0, 100), one(50, 150), one(120, 220), one(60, 80), one(70, 90)]);
    expect(rows.map((r) => r.row)).toEqual([0, 1, 0, 2, -1]);
  });

  it("moves a label beside its summit before taking a new row", () => {
    const a = labelBoxes(100, 120, 1000);
    const b = labelBoxes(190, 120, 1000);
    const res = assignRows([a, b]);
    expect(res[0]).toMatchObject({ row: 0, box: { anchor: "middle" } });
    expect(res[1]).toMatchObject({ row: 0, box: { anchor: "start" } });
    // at the edge the centred placement stays inside
    expect(labelBoxes(5, 120, 1000)[0]).toMatchObject({ l: 2, anchor: "start" });
  });

  it("draws one peak per summit with a height, x by date, y by height", () => {
    const L = layoutRidge(BOOK, { width: 1000, height: 380 })!;
    expect(L.peaks.map((p) => p.name)).toEqual(["Säntis", "Pilatus", "Uetliberg", "Matterhorn"]);
    expect(L.flats.map((f) => f.name)).toEqual(["Chli Hüreli"]);
    const xs = L.peaks.map((p) => p.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const top = L.peaks.find((p) => p.name === "Matterhorn")!;
    expect(Math.round(top.y)).toBe(Math.round(L.topY));
    for (const p of L.peaks) {
      expect(p.y).toBeGreaterThanOrEqual(L.topY - 1e-6);
      expect(p.y).toBeLessThan(L.baseY);
    }
    // the front range passes through every summit
    for (const p of L.peaks)
      expect(L.front).toContain(`${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`);
    expect(L.snow).toHaveLength(1); // only the Matterhorn is above 3000 m
    expect(L.ticks.filter((t) => t.major).map((t) => t.label)).toEqual(["2024", "2025", "2026"]);
    expect(L.grid.every((g) => g.ele % 500 === 0)).toBe(true);
  });

  it("shows a single year with month ticks", () => {
    const L = layoutRidge(BOOK.slice(0, 2), {
      width: 800,
      height: 320,
      range: ["2024-01-01", "2024-12-31"],
    })!;
    expect(L.ticks.some((t) => t.label === "Jul")).toBe(true);
    expect(L.ticks[0].label).toBe("2024");
  });

  it("handles one summit and many on the same day", () => {
    expect(layoutRidge([], { width: 800, height: 300 })).toBeNull();
    const one = layoutRidge([BOOK[0]], { width: 800, height: 300 })!;
    expect(one.peaks).toHaveLength(1);
    const same = Array.from({ length: 8 }, (_, i) =>
      entry(`s${i}`, `Gipfel ${i}`, "2025-07-01", 2000 + i * 100),
    );
    const L = layoutRidge(same, { width: ridgeWidth(8, 300), height: 300 })!;
    const xs = L.peaks.map((p) => p.x);
    for (let i = 1; i < xs.length; i++)
      expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
  });
});

describe("Gipfel search", () => {
  const doc = {
    fields: ["name", "ele", "lon", "lat", "type"],
    rules: { at_top_m: 40, near_m: 250 },
    rows: [
      ["Säntis", 2502, 9.3432, 47.2494, "Alpiner Gipfel"],
      ["Schwarzhorn", 3201, 7.91, 46.3, "Hauptgipfel"],
      ["Schwarzhorn", 2928, 8.08, 46.73, "Hauptgipfel"],
      ["Chli Schwarzhorn", 2100, 8.1, 46.7, "Gipfel"],
      ["Piz Badile", 3308, 9.58, 46.29, "Hauptgipfel"],
    ],
  };
  const peaks = buildPeaks(doc);

  it("folds accents and case", () => {
    expect(fold("Säntis")).toBe("santis");
    expect(fold("  Piz  BADÏLE ")).toBe("piz badile");
  });

  it("ranks whole name, then prefix, then word, higher first", () => {
    const hits = searchPeaks(peaks, "schwarzhorn");
    expect(hits.map((p) => `${p.name} ${p.ele}`)).toEqual([
      "Schwarzhorn 3201",
      "Schwarzhorn 2928",
      "Chli Schwarzhorn 2100",
    ]);
    expect(searchPeaks(peaks, "santis")[0].ele).toBe(2502);
    expect(searchPeaks(peaks, "s")).toEqual([]);
  });

  it("names the nearest station", () => {
    const places = [
      { name: "Wildhaus", lon: 9.35, lat: 47.2 },
      { name: "Zermatt", lon: 7.75, lat: 46.02 },
    ];
    expect(nearestPlace(9.3432, 47.2494, places)).toBe("Wildhaus");
    expect(nearestPlace(0, 0, places)).toBe("");
  });
});
