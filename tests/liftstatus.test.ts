import { describe, expect, it } from "vitest";
import {
  liftDepartures,
  plausibleDur,
  statusFromDepartures,
  statusFromHours,
  type Departure,
  type LiftRecord,
} from "../src/logic/lifts";
import { anchorStations } from "../src/map/liftbubble";

// local time, as the bubble uses it
const at = (h: number, m = 0, day = 15) => new Date(2026, 6, day, h, m);
const iso = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
};
const dep = (d: Date, cat = "FUN"): Departure => ({ time: iso(d), line: cat, to: "Berg", cat });

describe("plausible travel time", () => {
  it("keeps believable values, drops misread ones", () => {
    expect(plausibleDur({ dur: 6.5, len: 1678 })).toBe(6.5);
    expect(plausibleDur({ dur: 390, len: 1678 })).toBeNull(); // 6 h 30 for 1.7 km
    expect(plausibleDur({ len: 1000 })).toBeNull();
  });
});

describe("status from the timetable", () => {
  it("running when a ride leaves within the hour", () => {
    const s = statusFromDepartures([dep(at(14, 20))], at(14, 0));
    expect(s.kind).toBe("running");
    expect(s.text).toContain("14:20");
  });
  it("later today", () => {
    expect(statusFromDepartures([dep(at(17, 0))], at(8, 0)).kind).toBe("later");
  });
  it("not today when the next ride is tomorrow", () => {
    const s = statusFromDepartures([dep(at(8, 0, 16))], at(20, 0));
    expect(s.kind).toBe("notToday");
    expect(s.text).toContain("Heute keine Fahrten mehr");
  });
  it("none without rides", () => {
    expect(statusFromDepartures([], at(10)).kind).toBe("none");
  });
  it("only rides of the lift itself count (no bus at the valley station)", () => {
    const deps = [dep(at(10, 5), "B"), dep(at(13, 0), "PB")];
    expect(liftDepartures(deps, "cable_car").map((d) => d.cat)).toEqual(["PB"]);
    expect(liftDepartures(deps, "rack")).toHaveLength(2);
  });
});

describe("status from opening hours", () => {
  it("open, later, closed and out of season", () => {
    const oh = "Jun-Oct 08:00-17:00";
    expect(statusFromHours(oh, at(10))?.kind).toBe("running");
    expect(statusFromHours(oh, at(10))?.text).toContain("17:00");
    expect(statusFromHours(oh, at(6))?.kind).toBe("later");
    expect(statusFromHours(oh, at(18))?.kind).toBe("notToday");
    expect(statusFromHours(oh, new Date(2026, 1, 3, 10))?.text).toBe("Ausserhalb der Saison");
    expect(statusFromHours(undefined, at(10))).toBeNull();
  });
});

describe("bubble anchors", () => {
  const r: LiftRecord = {
    id: "w1",
    k: "gondola",
    len: 2325,
    osm: "way/1",
    st: [
      { n: "Beatenberg", c: [7.79, 46.7], z: 1127 },
      { n: "Vorsass", c: [7.8, 46.705], z: 1540 },
      { n: "Niederhorn", c: [7.81, 46.71], z: 1935 },
    ],
  };
  it("valley and top station, not the middle one", () => {
    expect(anchorStations(r).map((a) => a.s.n)).toEqual(["Beatenberg", "Niederhorn"]);
  });
  it("one station only: one anchor", () => {
    expect(anchorStations({ ...r, st: [r.st[0]] })).toHaveLength(1);
  });
});
