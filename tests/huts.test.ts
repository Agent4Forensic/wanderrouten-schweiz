import { describe, expect, it } from "vitest";
import {
  dayOnlyHours,
  dayOnlyText,
  dayState,
  foodAnswer,
  growRing,
  heightText,
  hutGroup,
  isHutsData,
  matchBuilding,
  stayAnswer,
  type HutRec,
} from "../src/logic/huts";

const hut = (o: Partial<HutRec>): HutRec => ({
  id: "n1",
  x: 8.22,
  y: 46.57,
  c: "stay",
  t: "alpine_hut",
  f: "hut",
  ...o,
});

describe("categories and texts", () => {
  it("staffed hut: sleep yes with places, food while staffed", () => {
    const r = hut({ cap: 28, win: 12 });
    expect(stayAnswer(r)).toEqual({ v: "yes", text: "ja – 28 Plätze, Winterraum 12 Plätze" });
    expect(foodAnswer(r).v).toBe("yes");
    expect(hutGroup(r)).toBe(1);
  });
  it("hotel without food tag: food unchecked, never invented", () => {
    const r = hut({ t: "hotel", f: "unknown", ez: 800 });
    expect(foodAnswer(r)).toEqual({ v: "unknown", text: "ungeprüft – beim Betrieb nachfragen" });
    expect(hutGroup(r)).toBe(4);
    expect(hutGroup({ ...r, ez: 1900 })).toBe(3);
  });
  it("restaurant: food only, no stay", () => {
    const r = hut({ c: "food", t: "restaurant", f: "yes" });
    expect(stayAnswer(r).v).toBe("no");
    expect(foodAnswer(r)).toEqual({ v: "yes", text: "ja (Restaurant)" });
  });
  it("bivouac: no food, no staff; private is not a place to sleep", () => {
    const r = hut({ c: "bare", t: "wilderness_hut", f: "no", cap: 6 });
    expect(foodAnswer(r).text).toContain("kein Personal");
    expect(stayAnswer(r).text).toContain("ohne Hüttenwart – 6 Plätze");
    expect(stayAnswer({ ...r, priv: 1 }).v).toBe("no");
    expect(hutGroup(r)).toBe(2);
  });
  it("height: OSM ele, else the trail next to it marked as approximate", () => {
    expect(heightText(hut({ e: 2393 }))).toMatch(/^2.393 m ü\. M\.$/);
    expect(heightText(hut({ ez: 1500 }))).toMatch(
      /^ca\. 1.500 m ü\. M\. \(Höhe des Wegs daneben\)$/,
    );
    expect(heightText(hut({}))).toBeNull();
  });
  it("validates the data file", () => {
    expect(isHutsData({ version: 1, huts: [hut({})] })).toBe(true);
    expect(isHutsData({ version: 2, huts: [] })).toBe(false);
    expect(isHutsData({ version: 1, huts: [{ x: 1, y: 2, c: "house" }] })).toBe(false);
  });
});

describe("state on the planned day", () => {
  it("summer hut is closed in December, open in July", () => {
    const r = hut({ oh: "Jun-Sep Mo-Su 07:00-22:00" });
    expect(dayState(r, "2026-12-20")).toBe("closed");
    expect(dayState(r, "2027-07-01")).toBe("open");
  });
  it("weekday rest day", () => {
    const r = hut({ c: "food", t: "restaurant", f: "yes", oh: "Tu-Su 09:00-17:00" });
    expect(dayState(r, "2026-12-14")).toBe("closed"); // Monday
    expect(dayState(r, "2026-12-15")).toBe("open");
  });
  it("no or unreadable hours: unchecked, never closed", () => {
    expect(dayState(hut({}), "2026-12-20")).toBe("unchecked");
    expect(dayState(hut({ oh: "nach Vereinbarung" }), "2026-12-20")).toBe("unchecked");
  });
});

describe("building of a place", () => {
  // two small houses 30 m apart at 46.57° N (≈ 76.6 km per degree of longitude)
  const dLon = (m: number) => m / 76_600;
  const dLat = (m: number) => m / 110_540;
  const box = (cx: number, cy: number, w: number): [number, number][] => [
    [8 + dLon(cx - w), 46.57 + dLat(cy - w)],
    [8 + dLon(cx + w), 46.57 + dLat(cy - w)],
    [8 + dLon(cx + w), 46.57 + dLat(cy + w)],
    [8 + dLon(cx - w), 46.57 + dLat(cy + w)],
    [8 + dLon(cx - w), 46.57 + dLat(cy - w)],
  ];
  const a = box(0, 0, 6);
  const b = box(30, 0, 6);
  const at = (mx: number, my: number): [number, number] => [8 + dLon(mx), 46.57 + dLat(my)];

  it("point inside a building", () => {
    expect(matchBuilding(at(1, 1), [b, a])).toBe(1);
  });
  it("point beside one building, the other far: nearest", () => {
    expect(matchBuilding(at(-10, 0), [a, b])).toBe(0);
  });
  it("point between two buildings: unsure, nothing", () => {
    expect(matchBuilding(at(15, 0), [a, b])).toBeNull();
  });
  it("point far from every building: nothing", () => {
    expect(matchBuilding(at(0, 40), [a, b])).toBeNull();
    expect(matchBuilding(at(0, 0), [])).toBeNull();
  });
  it("overlapping buildings at the point: unsure", () => {
    expect(matchBuilding(at(0, 0), [a, box(2, 0, 6)])).toBeNull();
  });
  it("grown ring lies just outside", () => {
    const g = growRing(a, 0.5);
    expect(g[0][0]).toBeLessThan(a[0][0]);
    expect(g[2][1]).toBeGreaterThan(a[2][1]);
    expect(matchBuilding(at(0, 0), [g])).toBe(0);
  });
});

describe("hut seasons without times", () => {
  it("month range: closed outside, open inside, times not given", () => {
    const r = hut({ oh: "Jun-Sep" });
    expect(dayOnlyHours("Jun-Sep")).not.toBeNull();
    expect(dayState(r, "2026-12-20")).toBe("closed");
    expect(dayState(r, "2027-07-17")).toBe("open");
    expect(dayOnlyText("Jun-Sep", "2026-12-20")?.text).toContain("ausserhalb der Saison");
    expect(dayOnlyText("Jun-Sep", "2027-07-17")?.text).toContain("Tageszeiten nicht angegeben");
  });
  it("date ranges with weekdays", () => {
    const oh = "May 01-Jul 15 Sa-Su; Jul 16-Sep 30 Mo-Su";
    expect(dayState(hut({ oh }), "2027-06-07")).toBe("closed"); // Monday in June
    expect(dayState(hut({ oh }), "2027-06-05")).toBe("open"); // Saturday
    expect(dayState(hut({ oh }), "2027-08-02")).toBe("open");
    expect(dayState(hut({ oh }), "2026-12-20")).toBe("closed");
  });
  it("anything else stays unchecked", () => {
    expect(dayOnlyHours("nach Vereinbarung")).toBeNull();
    expect(dayOnlyHours("Mo-Su 09:00+")).toBeNull();
    expect(dayState(hut({ oh: "Jun-Sep sunrise-sunset" }), "2026-12-20")).toBe("unchecked");
  });
});
