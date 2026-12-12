import { describe, expect, it } from "vitest";
import type { Poi } from "../src/types";
import {
  airWalk,
  countsAsWalk,
  DETOUR,
  findStop,
  MIN_WALK_M,
  networkWalk,
  walkBasis,
  walkMeta,
} from "../src/logic/access";
import { planEvents, plainLines, type DayPlan } from "../src/logic/dayplan";
import { buildIcs, escapeText, foldLine, localStamp } from "../src/logic/ics";
import type { Coord3 } from "../src/ownroute/stats";

const poi = (kind: Poi["kind"], name: string | null, lon: number, lat: number): Poi => ({
  kind,
  name,
  lon,
  lat,
  dist_to_track_m: 100,
  km: 0,
  osm: "n1",
  tags: {},
});

describe("Fussweg Haltestelle", () => {
  it("Luftlinie: Umwegfaktor 1,3 und 4 km/h, aufgerundet", () => {
    const w = airWalk(600);
    expect(w.basis).toBe("air");
    expect(w.m).toBeCloseTo(600 * DETOUR);
    expect(w.min).toBe(12); // 780 m bei 4 km/h = 11,7 min
    expect(walkBasis(w)).toContain("Luftlinie, Schätzung");
    expect(walkMeta(w)).toBe("ca. 12 min · 780 m");
  });
  it("Netzweg: Schweizer Formel, flach 1 km ≈ 14 min plus Enden", () => {
    const line: Coord3[] = [];
    for (let i = 0; i <= 10; i++) line.push([8, 46 + (i * 100) / 111_132, 1000]);
    const w = networkWalk(line, 0, 900);
    expect(w.basis).toBe("network");
    expect(w.m).toBeGreaterThan(950);
    expect(w.m).toBeLessThan(1050);
    expect(w.min).toBeGreaterThanOrEqual(11);
    expect(w.min).toBeLessThanOrEqual(15);
    const w2 = networkWalk(line, 100, 900);
    expect(w2.min).toBeGreaterThan(w.min);
    expect(walkBasis(w2)).toContain("Wanderwegnetz");
  });
  it("unter 50 m zählt nicht", () => {
    expect(MIN_WALK_M).toBe(50);
    expect(countsAsWalk(airWalk(30))).toBe(false); // 39 m
    expect(countsAsWalk(airWalk(60))).toBe(true); // 78 m
    expect(countsAsWalk(null)).toBe(false);
  });
  it("findStop nimmt die Haltestelle gleichen Namens nahe am Punkt", () => {
    const pois = [
      poi("station", "Bern", 7.4, 46.9),
      poi("stop", "Bern", 7.5, 46.95),
      poi("food", "Bern", 7.5, 46.95),
    ];
    expect(findStop(pois, "Bern", { lon: 7.51, lat: 46.95 })?.lon).toBe(7.5);
    expect(findStop(pois, "Thun", null)).toBeNull();
    expect(findStop(pois, null, null)).toBeNull();
  });
});

describe("ICS (RFC 5545)", () => {
  it("Escape: Backslash, Semikolon, Komma, Zeilenumbruch", () => {
    expect(escapeText("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });
  it("Faltung: höchstens 75 Oktette, Umlaute nicht zerschnitten, entfaltet identisch", () => {
    const line = "DESCRIPTION:" + "Gäste über Brücke, grüne Äcker ".repeat(12);
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(" "))).toBe(true);
    expect(
      parts[0] +
        parts
          .slice(1)
          .map((p) => p.slice(1))
          .join(""),
    ).toBe(line);
    expect(foldLine("kurz")).toBe("kurz");
  });
  it("lokale Zeit, auch nach Mitternacht", () => {
    expect(localStamp("2026-12-14", 7 * 60 + 34)).toBe("20261214T073400");
    expect(localStamp("2026-12-14", 24 * 60 + 15)).toBe("20261215T001500");
  });
  const plan: DayPlan = {
    routeId: "r1",
    routeName: "Faulhorn; First, Bussalp",
    date: "2026-12-14",
    link: "https://example.org/#route=r1",
    startName: "First",
    hikeStart: 9 * 60,
    hikeEnd: 14 * 60,
    home: 16 * 60 + 5,
    steps: [
      {
        at: 7 * 60 + 34,
        until: 8 * 60 + 40,
        leg: "out",
        lines: ["Abfahrt ab Bern", "IR 66 Richtung Interlaken, Gleis 7", "1× umsteigen"],
      },
      { at: 8 * 60 + 40, until: 8 * 60 + 52, leg: "out", lines: ["Fussweg Grindelwald → First"] },
      { at: 9 * 60, leg: "hike", lines: ["Start: First"] },
      { at: 14 * 60, leg: "hike", lines: ["Ziel: Bussalp"] },
      { at: 14 * 60 + 10, until: 15 * 60 + 50, leg: "back", lines: ["Rückfahrt ab Bussalp"] },
      { at: 16 * 60 + 5, leg: "back", lines: ["Zurück in Bern"] },
    ],
  };
  const ics = buildIcs(planEvents(plan), new Date("2026-12-12T10:30:00Z"), plan.routeName);
  it("Aufbau: CRLF, VTIMEZONE, drei Termine, UTC-DTSTAMP", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "").includes("\n")).toBe(false);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(unfolded).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Zurich\r\n");
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(unfolded).toContain("DTSTAMP:20261212T103000Z");
    expect(unfolded).toContain("DTSTART;TZID=Europe/Zurich:20261214T073400");
    expect(unfolded).toContain("DTEND;TZID=Europe/Zurich:20261214T090000");
    expect(unfolded).toContain("UID:r1-2026-12-14-back@wanderrouten-schweiz");
    expect(unfolded).toContain("SUMMARY:Wanderung: Faulhorn\\; First\\, Bussalp");
    expect(unfolded).toContain("URL:https://example.org/#route=r1");
    expect(unfolded).toContain("Gleis 7");
    expect(unfolded.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
    for (const l of ics.split("\r\n"))
      expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
  it("Rückfahrt endet mit Ankunft zuhause; ohne Gleis steht kein Gleis da", () => {
    const evs = planEvents({
      ...plan,
      steps: plan.steps.map((s) => ({
        ...s,
        lines: s.lines.map((l) => l.replace(", Gleis 7", "")),
      })),
    });
    expect(evs.find((e) => e.uid.includes("-back@"))?.endMin).toBe(16 * 60 + 5);
    expect(evs.map((e) => e.description).join("")).not.toContain("Gleis");
  });
  it("ohne Link (Desktop) keine URL-Zeile; ohne Rückfahrt kein Rück-Termin", () => {
    const evs = planEvents({
      ...plan,
      link: null,
      steps: plan.steps.filter((s) => s.leg !== "back"),
    });
    expect(evs.map((e) => e.uid.split("-")[4].split("@")[0])).toEqual(["out", "hike"]);
    expect(buildIcs(evs)).not.toContain("URL:");
  });
  it("plainLines macht aus dem Zeitplan-HTML Text", () => {
    expect(
      plainLines(
        `<span>Abfahrt ab Z&uuml;rich &amp; Bern</span><span class="tl-meta">1 h · direkt</span>`,
      ),
    ).toEqual(["Abfahrt ab Z&uuml;rich & Bern", "1 h · direkt"]);
  });
});
