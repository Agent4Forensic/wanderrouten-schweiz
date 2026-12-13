import { describe, expect, it } from "vitest";
import credits from "../src/data/credits.json";
import { creditRow, licenseSummary, type CreditEntry } from "../src/ui/about";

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
