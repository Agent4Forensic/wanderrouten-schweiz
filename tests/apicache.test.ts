import { afterEach, describe, expect, it, vi } from "vitest";
import { cachedJson } from "../src/data/apicache";

afterEach(() => vi.unstubAllGlobals());

describe("local API cache (cache-first)", () => {
  it("asks the server once and then answers from the device", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ n: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const url = "https://api.open-meteo.com/v1/forecast?a=1";
    const a = await cachedJson<{ n: number }>(url, { ttlMs: 60_000 });
    const b = await cachedJson<{ n: number }>(url, { ttlMs: 60_000 });
    expect(a.data.n).toBe(1);
    expect(b.data.n).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("shares one download between simultaneous requests", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal("fetch", fetchMock);
    const url = "https://transport.opendata.ch/v1/connections?x=2";
    await Promise.all([1, 2, 3].map(() => cachedJson(url, { ttlMs: 60_000 })));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("falls back to the stored answer when the server is down", async () => {
    const url = "https://api.open-meteo.com/v1/forecast?a=3";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ v: "alt" }))),
    );
    await cachedJson(url, { ttlMs: 60_000 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 503 })),
    );
    const r = await cachedJson<{ v: string }>(url, { ttlMs: 0 });
    expect(r.data.v).toBe("alt");
    expect(r.stale).toBe(true);
  });
});
