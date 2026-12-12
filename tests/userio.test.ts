import { describe, expect, it } from "vitest";
import { exportUserData, mergeUserData, parseUserImport } from "../src/logic/userio";
import type { UserData } from "../src/types";

const user: UserData = {
  "5-seenweg-zermatt": { rating: 4, doneOn: "2026-08-14", note: "schön" },
  "unknown-route": { wish: true, bookmarked: true },
};
const wrap = (u: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    app: "wanderrouten-schweiz",
    version: 1,
    exported: "2026-12-12T10:00:00Z",
    user: u,
    ...extra,
  });

describe("userio", () => {
  it("roundtrip export → import", () => {
    const text = exportUserData(user, new Date("2026-12-12T10:00:00Z"));
    const doc = JSON.parse(text);
    expect(doc.app).toBe("wanderrouten-schweiz");
    expect(doc.version).toBe(2);
    expect(doc.exported).toBe("2026-12-12T10:00:00.000Z");
    const res = parseUserImport(text);
    // doneOn is migrated to a hike; the file itself holds only `hikes`
    expect(res).toEqual({
      ok: true,
      user: {
        "5-seenweg-zermatt": {
          rating: 4,
          doneOn: "2026-08-14",
          hikes: [{ date: "2026-08-14" }],
          note: "schön",
        },
        "unknown-route": { wish: true, bookmarked: true },
      },
      ownRoutes: [],
    });
  });

  it("merge: imported entries override per route", () => {
    const cur: UserData = { a: { rating: 2, wish: true }, b: { bookmarked: true } };
    const merged = mergeUserData(cur, { a: { rating: 5 } });
    expect(merged).toEqual({ a: { rating: 5 }, b: { bookmarked: true } });
  });

  it("drops empty values", () => {
    const res = parseUserImport(wrap({ a: { wish: false, note: "" }, b: { wish: true } }));
    expect(res).toEqual({ ok: true, user: { b: { wish: true } }, ownRoutes: [] });
  });

  it.each([
    ["not json", "{"],
    ["wrong app", JSON.stringify({ app: "x", version: 1, exported: "2026-01-01", user: {} })],
    ["wrong version", wrap({}, { version: 3 })],
    ["bad exported", wrap({}, { exported: "gestern" })],
    ["user array", wrap([])],
    ["entry not object", wrap({ a: 5 })],
    ["unknown field", wrap({ a: { stars: 3 } })],
    ["rating out of range", wrap({ a: { rating: 6 } })],
    ["rating not integer", wrap({ a: { rating: 2.5 } })],
    ["invalid date", wrap({ a: { doneOn: "2026-02-30" } })],
    ["date format", wrap({ a: { doneOn: "14.08.2026" } })],
    ["wish not boolean", wrap({ a: { wish: "ja" } })],
    ["bad id", wrap({ "Bad Id": {} })],
    [
      "proto id",
      '{"app":"wanderrouten-schweiz","version":1,"exported":"2026-01-01","user":{"__proto__":{}}}',
    ],
  ])("rejects %s", (_name, text) => {
    const res = parseUserImport(text);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.length).toBeGreaterThan(0);
  });
});

describe("userio: own routes", () => {
  const own = {
    id: "own-mf2k3-abc",
    name: "First – Faulhorn und zurück",
    created: "2026-12-12T10:00:00.000Z",
    a: { name: "First", lon: 8.05, lat: 46.66 },
    b: { name: "Faulhorn", lon: 8.02, lat: 46.68 },
    mode: "back" as const,
    avoidAlpine: true,
    walked: [
      [8.05, 46.66, 2167],
      [8.02, 46.68, 2680],
    ] as [number, number, number][],
    drawn: [],
    bKm: 5.6,
    km: 11.2,
    minutes: 215,
    up: 535,
    down: 535,
    high: 2681,
    catKm: { wanderweg: 0, bergwanderweg: 11.2, alpinwanderweg: 0 },
    network: "swissTLM3D Wanderwege 2026-07-28",
  };

  it("export carries own routes and their hikes; import returns them", () => {
    const u: UserData = { [own.id]: { hikes: [{ date: "2026-08-01" }] } };
    const text = exportUserData(u, new Date("2026-12-12T10:00:00Z"), [own]);
    const doc = JSON.parse(text);
    expect(doc.version).toBe(2);
    expect(doc.ownRoutes[0].name).toBe(own.name);
    const res = parseUserImport(text);
    expect(res.ok && res.ownRoutes).toEqual([own]);
    expect(res.ok && res.user[own.id].hikes).toEqual([{ date: "2026-08-01" }]);
    // no own routes: no field
    expect(JSON.parse(exportUserData({})).ownRoutes).toBeUndefined();
    expect(parseUserImport(exportUserData({}))).toMatchObject({ ok: true, ownRoutes: [] });
  });

  it.each([
    ["not a list", { ownRoutes: { a: 1 } }],
    ["invalid route", { ownRoutes: [{ ...own, walked: [[8, 46]] }] }],
    ["bad id", { ownRoutes: [{ ...own, id: "Own A" }] }],
    ["twice", { ownRoutes: [own, own] }],
  ])("rejects own routes: %s", (_n, extra) => {
    expect(parseUserImport(wrap({}, extra)).ok).toBe(false);
  });
});
