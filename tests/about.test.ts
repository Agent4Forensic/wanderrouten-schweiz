import { describe, expect, it } from "vitest";
import credits from "../src/data/credits.json";
import {
  aboutHtml,
  creditRow,
  DISCLAIMER_SHORT,
  footerNoteHtml,
  INDEPENDENT,
  licenseSummary,
  type CreditEntry,
} from "../src/ui/about";

/** Licenses that allow shipping inside a closed, privately owned app (with notices). */
const OK = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "Zlib",
  "0BSD",
  "Unlicense",
  "CC0-1.0",
  "Unicode-3.0",
  "BSL-1.0",
  "CDLA-Permissive-2.0",
  "MPL-2.0", // file-level copyleft: used unmodified, source linked
]);

/** true if the SPDX expression can be satisfied with licenses from OK ("OR" = choice). */
function allowed(expr: string): boolean {
  const e = expr.replace(/[()]/g, "").replace(/\s*\/\s*/g, " OR ");
  return e
    .split(/\s+OR\s+/)
    .some((alt) => alt.split(/\s+AND\s+/).every((part) => OK.has(part.trim())));
}

describe("Lizenzen der mitgelieferten Software", () => {
  const all = [...credits.npm, ...credits.cargo] as CreditEntry[];
  it("list is not empty", () => {
    expect(credits.npm.length).toBeGreaterThan(10);
    expect(credits.cargo.length).toBeGreaterThan(100);
  });
  it("every shipped package has a license that permits this use", () => {
    expect(all.filter((c) => !allowed(c.license)).map((c) => `${c.name} ${c.license}`)).toEqual([]);
  });
  it("expression parser", () => {
    expect(allowed("MIT OR Apache-2.0 OR LGPL-2.1-or-later")).toBe(true);
    expect(allowed("GPL-3.0-only")).toBe(false);
    expect(allowed("(MIT OR Apache-2.0) AND Unicode-3.0")).toBe(true);
    expect(allowed("MIT/Apache-2.0")).toBe(true);
    expect(allowed("AGPL-3.0 AND MIT")).toBe(false);
  });
});

describe("Über diese App", () => {
  const c: CreditEntry = {
    name: "a<b",
    version: "1.0",
    license: "MIT",
    url: "javascript:x",
    hasText: true,
  };
  it("escapes names and drops unsafe links", () => {
    const html = creditRow(c);
    expect(html).toContain("a&lt;b");
    expect(html).not.toContain("javascript:");
  });
  it("summarises the most frequent licenses", () => {
    const list = [c, { ...c, license: "ISC" }, { ...c }];
    expect(licenseSummary(list)).toBe("MIT (2), ISC (1)");
  });
});

describe("Hinweis ohne Gewähr (Seitenfuss und Über diese App)", () => {
  it("the notice at the foot of the map is short and links to the details", () => {
    expect(DISCLAIMER_SHORT).toBe(
      "Planungshilfe ohne Gewähr – vor Ort gelten Signalisation und Behördenangaben.",
    );
    const html = footerNoteHtml();
    expect(html).toContain(DISCLAIMER_SHORT);
    expect(html).toMatch(/<button type="button" class="ab-foot-more"[^>]*>Hinweise<\/button>/);
  });
  const about = aboutHtml();
  it("the details section exists under the id the notice jumps to", () => {
    expect(about).toContain('id="ab-risk"');
    expect(about).toContain("Ohne Gewähr – Nutzung auf eigene Gefahr");
    for (const s of [
      "Planungshilfe",
      "geschätzt",
      "Fremddaten",
      "Signalisation",
      "SLF",
      "MeteoSchweiz",
    ])
      expect(about).toContain(s);
  });
  it("states that the project is not connected to the sources it names", () => {
    expect(about).toContain(INDEPENDENT);
    for (const s of ["swisstopo", "SchweizMobil", "SAC", "SBB", "SLF", "MeteoSchweiz"])
      expect(INDEPENDENT).toContain(s);
    expect(INDEPENDENT).toContain("nicht verbunden");
  });
  it("has a privacy section and keeps the attributions", () => {
    expect(about).toContain("Datenschutz");
    expect(about).toContain("kein Tracking");
    for (const s of [
      "© <a",
      "OpenStreetMap-Mitwirkende",
      "ODbL 1.0",
      "Mapzen Terrain Tiles",
      "opentransportdata.swiss",
      "Open-Meteo.com",
      "WSL-Institut für Schnee- und Lawinenforschung",
      "DATA_SOURCES.md",
    ])
      expect(about).toContain(s);
  });
  it("makes no promises of accuracy or official status", () => {
    const text = about.replace(/<[^>]+>/g, " ");
    expect(text).not.toMatch(/\b(garantiert|offiziell|amtlich geprüft)\b/i);
  });
});
