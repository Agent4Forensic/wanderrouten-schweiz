import { describe, expect, it } from "vitest";
import { bestDay, parseWeather, rateDay, type WeatherDay } from "../src/logic/weather";
import { durationMinutes, fastest, parseConnections, returnTime } from "../src/logic/connections";
import { transitKm, transitPresetFor } from "../src/logic/transit";

const day = (p: Partial<WeatherDay>): WeatherDay => ({
  date: "2026-12-13",
  code: 1,
  tMax: 5,
  tMin: -2,
  precipMm: 0,
  precipProb: 10,
  gustKmh: 20,
  sunH: 6,
  sunset: "16:45",
  ...p,
});

describe("weather rating", () => {
  it("rates dry, calm days good and storms poor", () => {
    expect(rateDay(day({}))).toBe("good");
    expect(rateDay(day({ precipProb: 50, precipMm: 2 }))).toBe("fair");
    expect(rateDay(day({ code: 95 }))).toBe("poor");
    expect(rateDay(day({ code: 73 }))).toBe("poor");
    expect(rateDay(day({ gustKmh: 80 }))).toBe("poor");
  });
  it("picks the first good day", () => {
    expect(bestDay([day({ code: 95 }), day({ precipProb: 50 }), day({})])).toBe(2);
    expect(bestDay([day({ code: 95 }), day({ precipProb: 50 })])).toBe(1);
    // today is over: start looking tomorrow
    expect(bestDay([day({}), day({ code: 95 }), day({})], 1)).toBe(2);
  });
  it("parses Open-Meteo answers", () => {
    const w = parseWeather({
      elevation: 1380,
      current: { temperature_2m: 1.5, weather_code: 3, wind_speed_10m: 12 },
      daily: { time: ["2026-12-12"], weather_code: [61], sunshine_duration: [7200] },
    });
    expect(w.now?.temp).toBe(1.5);
    expect(w.days[0].code).toBe(61);
    expect(w.days[0].sunH).toBe(2);
    expect(w.days[0].tMax).toBeNull();
  });
});

describe("connections", () => {
  it("parses durations and picks the fastest", () => {
    expect(durationMinutes("00d01:14:00")).toBe(74);
    const cs = parseConnections({
      connections: [
        { from: { departure: "a" }, to: { arrival: "b" }, duration: "00d01:27:00", transfers: 1 },
        { from: { departure: "c" }, to: { arrival: "d" }, duration: "00d01:14:00", transfers: 2 },
        { duration: "00d00:10:00" },
      ],
    });
    expect(cs).toHaveLength(2);
    expect(fastest(cs)?.minutes).toBe(74);
  });
  it("starts the return after walking time plus breaks", () => {
    const t = returnTime("2026-12-13T09:00:00+01:00", 4);
    // 4 h walking + 1 h breaks
    expect(t.getTime() - new Date("2026-12-13T09:00:00+01:00").getTime()).toBe(5 * 3600_000);
  });
});

describe("transit radius", () => {
  it("maps travel time to a rough straight-line radius", () => {
    expect(transitKm(60)).toBe(33);
    expect(transitKm(120)).toBe(73);
    expect(transitPresetFor(33)).toBe(60);
    expect(transitPresetFor(34)).toBeNull();
  });
});
