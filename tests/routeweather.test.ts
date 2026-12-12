import { describe, expect, it } from "vitest";
import {
  adviseStart,
  clockAtWalk,
  hoursIn,
  makeSections,
  parseMeta,
  parseRouteForecast,
  queryPoint,
  rateHour,
  rateSection,
  riskScore,
  routeForecastUrl,
  runFor,
  sectionWindows,
  zurichMs,
  type Hour,
  type RouteForecast,
} from "../src/logic/routeweather";
import { walkProfile, type BreakStop } from "../src/logic/trip";

/** straight 10 km track, climbing to 2'000 m at km 6, samples every 100 m */
function track() {
  const d: number[] = [];
  const z: number[] = [];
  const lon: number[] = [];
  const lat: number[] = [];
  for (let i = 0; i <= 100; i++) {
    d.push(i * 100);
    z.push(i <= 60 ? 1000 + (i / 60) * 1000 : 2000 - ((i - 60) / 40) * 600);
    lon.push(8 + i * 0.001);
    lat.push(46.5);
  }
  return { d, z, lon, lat };
}

const calm = (h: number, over: Partial<Hour> = {}): Hour => ({
  h,
  temp: 12,
  feels: 11,
  mm: 0,
  prob: 5,
  code: 1,
  cape: 0,
  gust: 20,
  uv: 3,
  sunMin: 50,
  ...over,
});

describe("sections", () => {
  const p = track();
  const cum = walkProfile(p, 240);
  it("cuts ~2.5 km sections at the highest sample, with walking minutes", () => {
    const s = makeSections(p, cum);
    expect(s).toHaveLength(4);
    expect(s[0].fromKm).toBe(0);
    expect(s[3].toKm).toBe(10);
    expect(s[2].z).toBe(2000); // km 5–7.5 holds the top at km 6
    expect(s[2].lon).toBeCloseTo(8.06, 5);
    expect(s[0].w0).toBe(0);
    expect(s[3].w1).toBeCloseTo(240, 5);
    expect(s[1].w0).toBeCloseTo(s[0].w1, 9);
    // sections join on the map
    expect(s[1].coords[0]).toEqual(s[0].coords[s[0].coords.length - 1]);
  });
  it("caps the number of points for long routes", () => {
    const long = { ...p, d: p.d.map((x) => x * 6) }; // 60 km
    expect(makeSections(long, walkProfile(long, 900))).toHaveLength(12);
  });
  it("short route: one section", () => {
    const short = { ...p, d: p.d.map((x) => x / 10) }; // 1 km
    expect(makeSections(short, walkProfile(short, 20))).toHaveLength(1);
  });
});

describe("timing", () => {
  const breaks: BreakStop[] = [{ kind: "lunch", poi: null, walkMin: 120, km: 5, minutes: 45 }];
  it("clock time includes breaks before the walking minute", () => {
    const h = { start: 8 * 60, breaks };
    expect(clockAtWalk(h, 60)).toBe(540);
    expect(clockAtWalk(h, 120)).toBe(8 * 60 + 120 + 45);
    expect(clockAtWalk(h, 180)).toBe(8 * 60 + 180 + 45);
  });
  it("section windows follow the schedule, break counts to the earlier section", () => {
    const p = track();
    const s = makeSections(p, walkProfile(p, 240));
    const w = sectionWindows(s, { start: 480, breaks: [{ walkMin: s[1].w1, minutes: 45 }] });
    expect(w[0].from).toBe(480);
    expect(w[1].to).toBeCloseTo(480 + s[1].w1 + 45, 5);
    expect(w[2].from).toBeCloseTo(w[1].to, 9);
    expect(w[3].to).toBeCloseTo(480 + 240 + 45, 5);
  });
  it("hoursIn covers every touched clock hour", () => {
    expect(hoursIn(510, 600)).toEqual([8, 9]);
    expect(hoursIn(510, 601)).toEqual([8, 9, 10]);
    expect(hoursIn(540, 540)).toEqual([9]);
  });
});

describe("request and parsing", () => {
  it("one request for all points, rounded, with heights and both models", () => {
    const u = new URL(
      routeForecastUrl(
        [
          { lat: 46.51234, lon: 8.01234, z: 1994 },
          { lat: 46.6, lon: 8.1, z: 2501 },
        ],
        "2026-12-14",
      ),
    );
    expect(u.host).toBe("api.open-meteo.com");
    expect(u.searchParams.get("latitude")).toBe("46.512,46.600");
    expect(u.searchParams.get("longitude")).toBe("8.012,8.100");
    expect(u.searchParams.get("elevation")).toBe("1990,2500");
    expect(u.searchParams.get("models")).toBe("meteoswiss_icon_seamless,best_match");
    expect(u.searchParams.get("start_date")).toBe("2026-12-14");
    expect(u.searchParams.get("end_date")).toBe("2026-12-14");
    expect(u.searchParams.get("hourly")).toContain("cape");
    expect(queryPoint({ lat: 1, lon: 2, z: 3 })).toEqual({ lat: "1.000", lon: "2.000", z: "0" });
  });

  const hours = Array.from({ length: 24 }, (_, i) => `2026-12-14T${String(i).padStart(2, "0")}:00`);
  const col = (v: number | null) => hours.map(() => v);
  const point = (ch: number | null) => ({
    elevation: 2000,
    hourly: {
      time: hours,
      temperature_2m_meteoswiss_icon_seamless: col(ch),
      apparent_temperature_meteoswiss_icon_seamless: col(ch),
      precipitation_probability_meteoswiss_icon_seamless: col(ch == null ? null : 40),
      uv_index_meteoswiss_icon_seamless: col(null),
      sunshine_duration_meteoswiss_icon_seamless: col(ch == null ? null : 1800),
      temperature_2m_best_match: col(5),
      uv_index_best_match: col(4),
      precipitation_probability_best_match: col(10),
    },
  });
  it("takes ICON-CH and UV from best_match", () => {
    const f = parseRouteForecast([point(-3), point(-4)], "2026-12-14")!;
    expect(f.model).toBe("icon-ch");
    expect(f.points).toHaveLength(2);
    expect(f.points[0].hours).toHaveLength(24);
    expect(f.points[0].hours[10]).toMatchObject({ h: 10, temp: -3, prob: 40, uv: 4, sunMin: 30 });
  });
  it("falls back to best_match beyond the ICON-CH range, single object answer", () => {
    const f = parseRouteForecast(point(null), "2026-12-14")!;
    expect(f.model).toBe("global");
    expect(f.points[0].hours[12]).toMatchObject({ temp: 5, prob: 10, uv: 4 });
  });
  it("no data → null (nothing is shown)", () => {
    expect(parseRouteForecast({ error: true, reason: "x" }, "2026-12-14")).toBeNull();
    const empty = point(null);
    empty.hourly.temperature_2m_best_match = col(null);
    expect(parseRouteForecast([empty], "2026-12-14")).toBeNull();
  });
  it("model runs and which one applies", () => {
    const ch1 = parseMeta("ICON-CH1", {
      last_run_initialisation_time: 1797098400,
      data_end_time: 1797220800,
    })!;
    const ch2 = parseMeta("ICON-CH2", {
      last_run_initialisation_time: 1797098400,
      data_end_time: 1797534000,
    })!;
    expect(ch1.init).toBe(1797098400_000);
    expect(parseMeta("ICON-CH1", {})).toBeNull();
    expect(runFor([ch1, ch2], ch1.end - 1)?.model).toBe("ICON-CH1");
    expect(runFor([ch1, ch2], ch1.end + 1)?.model).toBe("ICON-CH2");
  });
  it("Zurich clock time to UTC (winter, summer)", () => {
    expect(new Date(zurichMs("2026-12-14", 14 * 60)).toISOString()).toBe(
      "2026-12-14T13:00:00.000Z",
    );
    expect(new Date(zurichMs("2026-07-01", 14 * 60)).toISOString()).toBe(
      "2026-07-01T12:00:00.000Z",
    );
  });
});

describe("rating", () => {
  it("thresholds per hazard", () => {
    expect(rateHour(calm(10))).toEqual({});
    expect(rateHour(calm(10, { code: 95 })).thunder).toBe(2);
    expect(rateHour(calm(10, { cape: 1200, prob: 35 })).thunder).toBe(2);
    expect(rateHour(calm(10, { cape: 500, prob: 25 })).thunder).toBe(1);
    expect(rateHour(calm(10, { cape: 500, prob: 10 })).thunder).toBeUndefined();
    expect(rateHour(calm(10, { cape: 1600, prob: 0 })).thunder).toBe(1);
    expect(rateHour(calm(10, { mm: 3 })).rain).toBe(2);
    expect(rateHour(calm(10, { prob: 75, mm: 0.6 })).rain).toBe(2);
    expect(rateHour(calm(10, { prob: 45 })).rain).toBe(1);
    expect(rateHour(calm(10, { code: 73, mm: 0.2 }))).toMatchObject({ snow: 1 });
    expect(rateHour(calm(10, { code: 73, mm: 1.2 })).rain).toBeUndefined();
    expect(rateHour(calm(10, { gust: 55 })).wind).toBe(1);
    expect(rateHour(calm(10, { gust: 75 })).wind).toBe(2);
    expect(rateHour(calm(10, { feels: 31 })).heat).toBe(2);
    expect(rateHour(calm(10, { feels: 27 })).heat).toBe(1);
    expect(rateHour(calm(10, { feels: -12 })).cold).toBe(1);
    expect(rateHour(calm(10, { feels: null, temp: -22 })).cold).toBe(2);
    expect(rateHour(calm(10, { uv: 9 })).uv).toBe(1);
  });
  it("section: worst level, first hour of it, missing hours → no rating", () => {
    const pf = {
      elevation: 2000,
      hours: Array.from({ length: 24 }, (_, h) =>
        calm(h, h >= 14 ? { code: 95 } : h === 13 ? { cape: 500, prob: 25 } : {}),
      ),
    };
    const r = rateSection(pf, 12 * 60 + 30, 14 * 60 + 10);
    expect(r.level).toBe(2);
    expect(r.findings[0]).toEqual({ hazard: "thunder", level: 2, hour: 14 });
    expect(r.hours.map((h) => h.h)).toEqual([12, 13, 14]);
    expect(rateSection(pf, 8 * 60, 9 * 60).level).toBe(0);
    expect(
      rateSection({ elevation: 0, hours: pf.hours.slice(0, 10) }, 9 * 60, 11 * 60).level,
    ).toBeNull();
    expect(rateSection(undefined, 0, 60).level).toBeNull();
  });
});

describe("start-time advice", () => {
  const p = track();
  const secs = makeSections(p, walkProfile(p, 240));
  /** thunderstorms from 14:00 on the two upper sections */
  const fc: RouteForecast = {
    date: "2026-12-14",
    model: "icon-ch",
    points: secs.map((s) => ({
      elevation: s.z,
      hours: Array.from({ length: 24 }, (_, h) =>
        calm(h, h >= 14 && s.z > 1700 ? { code: 95, cape: 1500, prob: 60 } : {}),
      ),
    })),
  };
  const breaks: BreakStop[] = [{ kind: "lunch", poi: null, walkMin: 120, km: 5, minutes: 45 }];

  it("scores the exposure on the clock", () => {
    expect(riskScore(secs, fc, { start: 7 * 60, breaks })!.score).toBe(0);
    const late = riskScore(secs, fc, { start: 10 * 60, breaks })!;
    expect(late.score).toBeGreaterThan(0);
    expect(late.top?.hazard).toBe("thunder");
  });
  it("suggests the closest start that avoids the thunderstorms", () => {
    const a = adviseStart({
      secs,
      fc,
      walkMin: 240,
      breaks,
      current: 10 * 60,
      sunset: 16 * 60 + 40,
    })!;
    expect(a).not.toBeNull();
    expect(a.start).toBeLessThan(10 * 60);
    expect(a.score).toBe(0);
    expect(a.hazard).toBe("thunder");
    expect(a.hour).toBeGreaterThanOrEqual(14);
    // closest risk-free start to 10:00 (ties → nearest)
    const r = riskScore(secs, fc, { start: a.start + 10, breaks })!;
    expect(r.score).toBeGreaterThan(0);
  });
  it("no suggestion when the plan is already fine or nothing is better", () => {
    expect(
      adviseStart({ secs, fc, walkMin: 240, breaks, current: 7 * 60, sunset: null }),
    ).toBeNull();
    const allBad: RouteForecast = {
      ...fc,
      points: fc.points.map((pt) => ({ ...pt, hours: pt.hours.map((h) => ({ ...h, code: 95 })) })),
    };
    expect(
      adviseStart({ secs, fc: allBad, walkMin: 240, breaks, current: 10 * 60, sunset: null }),
    ).toBeNull();
  });
  it("respects sunset: no start that ends in the dark", () => {
    // sunset 09:30 → every start from 05:00 ends too late, nothing to suggest
    expect(
      adviseStart({ secs, fc, walkMin: 240, breaks, current: 10 * 60, sunset: 9 * 60 + 30 }),
    ).toBeNull();
  });
  it("no suggested start before dawn (sunrise − 30 min)", () => {
    const a = adviseStart({
      secs,
      fc,
      walkMin: 240,
      breaks,
      current: 10 * 60,
      sunset: null,
      sunrise: 8 * 60 + 5,
    })!;
    expect(a.start).toBeGreaterThanOrEqual(7 * 60 + 40);
    expect(a.start).toBeLessThan(10 * 60);
  });
  it("no suggestion without forecast for the current plan", () => {
    const short: RouteForecast = {
      ...fc,
      points: fc.points.map((pt) => ({ ...pt, hours: pt.hours.slice(0, 12) })),
    };
    expect(
      adviseStart({ secs, fc: short, walkMin: 240, breaks, current: 10 * 60, sunset: null }),
    ).toBeNull();
  });
});
