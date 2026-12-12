import { describe, expect, it } from "vitest";
import {
  addDays,
  outOfSeason,
  parseOpeningHours,
  spansOn,
  spansText,
  stateDuring,
  weekdayOf,
} from "../src/logic/openinghours";
import { extractDateText, phoneOf, poiHours } from "../src/logic/poihours";
import type { Poi } from "../src/types";

const P = (s: string) => {
  const p = parseOpeningHours(s);
  if (!p) throw new Error(`not parsed: ${s}`);
  return p;
};
// 2026-07-20 = Monday, 2026-07-25 = Saturday, 2026-07-26 = Sunday
const h = (m: string) => {
  const [a, b] = m.split(":").map(Number);
  return a * 60 + b;
};

describe("weekdayOf / addDays", () => {
  it("Monday = 0", () => {
    expect(weekdayOf("2026-07-20")).toBe(0);
    expect(weekdayOf("2026-07-26")).toBe(6);
  });
  it("adds days across month and year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("parseOpeningHours: accepted forms", () => {
  it("weekdays and time spans", () => {
    const p = P("Mo-Fr 08:00-12:00,13:30-17:00; Sa 09:00-12:00");
    expect(spansText(spansOn(p, "2026-07-20"))).toBe("08:00–12:00, 13:30–17:00");
    expect(spansText(spansOn(p, "2026-07-25"))).toBe("09:00–12:00");
    expect(spansOn(p, "2026-07-26")).toEqual([]);
  });
  it("24/7 and plain times for every day", () => {
    expect(spansText(spansOn(P("24/7"), "2026-07-26"))).toBe("00:00–24:00");
    expect(spansText(spansOn(P("09:00-18:00"), "2026-07-26"))).toBe("09:00–18:00");
  });
  it("later rule overrides earlier one", () => {
    const p = P("Mo-Su 09:00-18:00; Mo off");
    expect(spansOn(p, "2026-07-20")).toEqual([]);
    expect(spansOn(p, "2026-07-21").length).toBe(1);
  });
  it("month ranges incl. wrap-around and season text", () => {
    const p = P("Jun-Oct 09:00-18:00");
    expect(p.season).toBe("Jun–Okt");
    expect(spansOn(p, "2026-07-20").length).toBe(1);
    expect(spansOn(p, "2026-11-02")).toEqual([]);
    expect(outOfSeason(p, "2026-11-02")).toBe(true);
    expect(outOfSeason(p, "2026-07-20")).toBe(false);
    const w = P("Nov-Apr 10:00-16:00");
    expect(spansOn(w, "2026-01-15").length).toBe(1);
    expect(spansOn(w, "2026-07-15")).toEqual([]);
  });
  it("month rule combined with weekdays", () => {
    const p = P("Jun-Sep Mo-Su 10:00-17:00; Oct-May Sa,Su 10:00-16:00");
    expect(spansText(spansOn(p, "2026-07-20"))).toBe("10:00–17:00");
    expect(spansOn(p, "2026-11-02")).toEqual([]); // Monday in November
    expect(spansText(spansOn(p, "2026-11-07"))).toBe("10:00–16:00");
  });
  it("weekday ranges wrap (Fr-Mo)", () => {
    const p = P("Fr-Mo 10:00-16:00");
    expect(spansOn(p, "2026-07-20").length).toBe(1); // Mo
    expect(spansOn(p, "2026-07-22")).toEqual([]); // We
    expect(spansOn(p, "2026-07-24").length).toBe(1); // Fr
  });
  it("month-day rules and PH", () => {
    const p = P("Mo-Su 09:00-17:00; Dec 24-26 off; PH off");
    expect(spansOn(p, "2026-12-25")).toEqual([]);
    expect(spansOn(p, "2026-12-23").length).toBe(1);
    expect(p.phRule).toBe(true);
    const q = P("Mo-Su 09:00-17:00; PH off");
    expect(spansOn(q, "2027-01-01")).toEqual([]); // 1 Jan is a sure holiday
    expect(spansOn(q, "2027-01-02").length).toBe(1);
    expect(spansOn(q, "2026-05-14").length).toBe(1); // Ascension: not decided, not applied
  });
  it("off alone and trailing semicolon", () => {
    expect(spansOn(P("off"), "2026-07-20")).toEqual([]);
    expect(P("Mo-Fr 08:00-12:00;").rules.length).toBe(1);
  });
  it("past midnight carries into the next day", () => {
    const p = P("Fr,Sa 18:00-02:00");
    expect(stateDuring(p, "2026-07-25", h("01:00"))).toBe("open"); // Sat 01:00 from Fri evening
    expect(stateDuring(p, "2026-07-25", h("03:00"))).toBe("closed");
    expect(stateDuring(p, "2026-07-26", h("01:00"))).toBe("open"); // Sun 01:00 from Sat evening
    expect(stateDuring(p, "2026-07-27", h("01:00"))).toBe("closed");
  });
  it("comma starts an additional rule", () => {
    const p = P("Mo-Fr 08:00-12:00, Sa 09:00-10:00; Su off");
    expect(spansText(spansOn(p, "2026-07-20"))).toBe("08:00–12:00");
    expect(spansText(spansOn(p, "2026-07-25"))).toBe("09:00–10:00");
    expect(spansOn(p, "2026-07-26")).toEqual([]);
    const q = P("Mo off, Tu-Su 11:30-14:00,17:30-22:00");
    expect(spansOn(q, "2026-07-20")).toEqual([]);
    expect(spansText(spansOn(q, "2026-07-21"))).toBe("11:30–14:00, 17:30–22:00");
    // additive rule adds, "Mo-Fr" then "Mo,We" in one group would union the spans
    const u = P("Mo-We 08:00-10:00, Mo 14:00-16:00");
    expect(spansText(spansOn(u, "2026-07-20"))).toBe("08:00–10:00, 14:00–16:00");
    expect(spansText(spansOn(u, "2026-07-21"))).toBe("08:00–10:00");
  });
  it("month-day ranges over several months and colon after the selector", () => {
    const p = P("Dec 15-Mar 31,May 01-Nov 10 We-Sa 11:00-22:00; Apr-Oct: Su 10:00-12:00");
    expect(spansText(spansOn(p, "2026-12-16"))).toBe("11:00–22:00"); // Wednesday
    expect(spansOn(p, "2026-04-22")).toEqual([]); // Wednesday, gap in April
    expect(spansText(spansOn(p, "2026-07-26"))).toBe("10:00–12:00");
    expect(p.season).toBe("15. Dez–31. Mär, 1. Mai–10. Nov, Apr–Okt");
  });
  it("ends after 24:00 count as the next morning", () => {
    const p = P("Fr 18:00-26:00");
    expect(stateDuring(p, "2026-07-25", h("01:30"))).toBe("open");
    expect(stateDuring(p, "2026-07-25", h("02:30"))).toBe("closed");
  });
  it("tolerates spaces around dashes and commas", () => {
    const p = P("Mo - Fr 08:00 - 12:00, 13:00 - 17:00");
    expect(spansText(spansOn(p, "2026-07-20"))).toBe("08:00–12:00, 13:00–17:00");
  });
});

describe("parseOpeningHours: refused forms", () => {
  for (const raw of [
    'Mo-Fr 08:00-12:00 "nach Vereinbarung"',
    "Mo-Su 09:00+",
    "sunrise-sunset",
    "Mo[1] 10:00-12:00, Tu 09:00+",
    "Jun 15-Oct 15",
    "Mo[1] 08:00-12:00",
    "2026 Jun-Oct 09:00-18:00",
    "SH off; Mo-Fr 08:00-12:00",
    "wk 1-10 Mo 10:00-12:00",
    "unknown",
    "nach Vereinbarung",
    "Mo-Fr 25:00-26:00",
    "",
  ])
    it(`null for ${JSON.stringify(raw)}`, () => {
      expect(parseOpeningHours(raw)).toBeNull();
    });
});

describe("stateDuring", () => {
  const p = P("Mo-Su 09:00-17:00");
  it("moment", () => {
    expect(stateDuring(p, "2026-07-20", h("09:00"))).toBe("open");
    expect(stateDuring(p, "2026-07-20", h("17:00"))).toBe("closed");
    expect(stateDuring(p, "2026-07-20", h("08:59"))).toBe("closed");
  });
  it("window: open / partial / closed", () => {
    expect(stateDuring(p, "2026-07-20", h("12:00"), h("12:45"))).toBe("open");
    expect(stateDuring(p, "2026-07-20", h("16:30"), h("17:15"))).toBe("partial");
    expect(stateDuring(p, "2026-07-20", h("17:30"), h("18:00"))).toBe("closed");
  });
  it("lunch gap", () => {
    const q = P("Mo-Fr 08:00-12:00,14:00-18:00");
    expect(stateDuring(q, "2026-07-20", h("12:15"), h("13:00"))).toBe("closed");
    expect(stateDuring(q, "2026-07-20", h("11:45"), h("12:30"))).toBe("partial");
  });
});

const poi = (tags: Record<string, string>, kind: Poi["kind"] = "food"): Poi => ({
  kind,
  name: "Test",
  lon: 8,
  lat: 46,
  dist_to_track_m: 10,
  km: 3,
  osm: "https://www.openstreetmap.org/node/1",
  tags,
});

describe("poiHours", () => {
  it("missing value -> unchecked", () => {
    const r = poiHours(
      poi({ website: "https://example.org" }),
      "2026-07-20",
      h("12:00"),
      h("12:45"),
    );
    expect(r.state).toBe("unchecked");
    expect(r.text).toContain("ungeprüft");
    expect(r.website).toBe("https://example.org");
  });
  it("unparseable -> raw text, nicht ausgewertet", () => {
    const r = poiHours(poi({ opening_hours: "nach Vereinbarung" }), "2026-07-20");
    expect(r.state).toBe("unparsed");
    expect(r.text).toContain("nach Vereinbarung");
    expect(r.text).toContain("nicht ausgewertet");
  });
  it("open during break, with season", () => {
    const r = poiHours(
      poi({ opening_hours: "Jun-Oct 09:00-18:00" }, "hut"),
      "2026-07-20",
      h("12:00"),
      h("12:45"),
    );
    expect(r.state).toBe("open");
    expect(r.season).toBe("Saison Jun–Okt");
    expect(r.text).toContain("Mo 20.7. 12:00");
  });
  it("out of season is closed and says so", () => {
    const r = poiHours(
      poi({ opening_hours: "Jun-Oct 09:00-18:00" }),
      "2026-12-20",
      h("12:00"),
      h("12:45"),
    );
    expect(r.state).toBe("closed");
    expect(r.text).toContain("ausserhalb der Saison (Jun–Okt)");
  });
  it("fractional plan minutes are rounded", () => {
    const r = poiHours(poi({ opening_hours: "Mo-Su 07:00-22:00" }), "2026-07-20", 612.42, 657.42);
    expect(r.text).toBe("Mo 20.7. 10:12 geöffnet (07:00–22:00)");
  });
  it("day without time", () => {
    const r = poiHours(poi({ opening_hours: "Mo-Fr 10:00-14:00" }), "2026-07-25");
    expect(r.state).toBe("closed");
    const o = poiHours(poi({ opening_hours: "Mo-Fr 10:00-14:00" }), "2026-07-20");
    expect(o.state).toBe("open");
    expect(o.text).toContain("10:00–14:00");
  });
  it("PH note and kitchen line", () => {
    const r = poiHours(
      poi({
        opening_hours: "Mo-Su 09:00-22:00; PH off",
        "opening_hours:kitchen": "Mo-Su 11:30-14:00",
      }),
      "2026-07-20",
      h("12:00"),
      h("12:45"),
    );
    expect(r.note).toBe("Feiertage nicht berücksichtigt");
    expect(r.kitchen).toContain("Küche");
    expect(r.kitchen).toContain("geöffnet");
  });
  it("seasonal tag without parsed season", () => {
    expect(poiHours(poi({ seasonal: "summer" }), "2026-07-20").season).toBe("Sommersaison");
  });
});

describe("helpers", () => {
  it("phone only with phone characters", () => {
    expect(phoneOf(poi({ phone: "+41 27 967 12 34" }))?.href).toBe("tel:+41279671234");
    expect(phoneOf(poi({ phone: "javascript:alert(1)" }))).toBeNull();
    expect(phoneOf(poi({ "contact:phone": "+41 81 123 45 67; +41 79 000 00 00" }))?.text).toBe(
      "+41 81 123 45 67",
    );
  });
  it("extract date", () => {
    expect(extractDateText("2026-12-11T21:21:20Z")).toBe("11.12.2026");
    expect(extractDateText(null)).toBeNull();
  });
});
