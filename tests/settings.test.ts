import { describe, expect, it } from "vitest";
import { fmtBytes, fmtCount, fmtDay, groupNetLog, percentOf } from "../src/logic/settings";

const row = (day: string, host: string, requests: number, bytes = 0, errors = 0) => ({
  day,
  host,
  requests,
  notModified: 0,
  errors,
  bytes,
});

describe("settings logic", () => {
  it("formats sizes and counts", () => {
    expect(fmtBytes(0)).toBe("0 B");
    expect(fmtBytes(2048)).toBe("2 KB");
    expect(fmtBytes(5.5 * 1024 * 1024)).toBe("5,5 MB");
    expect(fmtBytes(300 * 1024 * 1024)).toBe("300 MB");
    expect(fmtBytes(2 * 1024 ** 3)).toBe("2,00 GB");
    expect(fmtBytes(-1)).toBe("–");
    expect(fmtBytes(NaN)).toBe("–");
    expect(fmtCount(1234567)).toBe("1’234’567");
    expect(fmtCount(12)).toBe("12");
  });

  it("percent of cap, unknown cap gives null", () => {
    expect(percentOf(512, 2048)).toBe(25);
    expect(percentOf(5000, 2048)).toBe(100);
    expect(percentOf(1, 0)).toBeNull();
  });

  it("groups the last 7 days, newest first, busiest server first", () => {
    const now = Date.UTC(2026, 11, 12, 10);
    const rows = [
      row("2026-12-05", "old.example", 9), // 8 days back: out
      row("2026-12-06", "a.ch", 1, 10),
      row("2026-12-12", "b.ch", 2, 100),
      row("2026-12-12", "c.ch", 5, 50, 1),
      row("2026-12-11", "a.ch", 3, 7),
    ];
    const g = groupNetLog(rows, now, 7);
    expect(g.map((d) => d.day)).toEqual(["2026-12-12", "2026-12-11", "2026-12-06"]);
    expect(g[0].hosts.map((h) => h.host)).toEqual(["c.ch", "b.ch"]);
    expect(g[0]).toMatchObject({ requests: 7, bytes: 150 });
    expect(groupNetLog([], now)).toEqual([]);
  });

  it("formats days", () => {
    expect(fmtDay("2026-12-11")).toBe("11.12.2026");
    expect(fmtDay("x")).toBe("x");
  });
});
