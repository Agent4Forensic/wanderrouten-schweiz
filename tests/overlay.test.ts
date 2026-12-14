import { describe, expect, it } from "vitest";
import { gunzipIfNeeded, OVERLAY_SOURCE, viaOverlay } from "../src/map/overlay";

describe("viaOverlay", () => {
  it("re-points a piste layer at the overlay source layer", () => {
    const l = viaOverlay({
      id: "a",
      type: "line",
      source: "ski-pistes",
      filter: ["==", ["get", "d"], "easy"],
    });
    expect(l).toMatchObject({ source: OVERLAY_SOURCE, "source-layer": "ski_pistes" });
    expect(l.filter).toEqual(["==", ["get", "d"], "easy"]);
  });
  it("keeps the subset of the named pistes as a filter", () => {
    const l = viaOverlay({ id: "b", source: "ski-pistes-named" } as {
      source: string;
      filter?: unknown;
    });
    expect(l.filter).toEqual(["has", "label"]);
    const m = viaOverlay({ source: "ski-pistes-named", filter: ["==", 1, 1] } as {
      source: string;
      filter?: unknown;
    });
    expect(m.filter).toEqual(["all", ["has", "label"], ["==", 1, 1]]);
  });
  it("leaves other sources alone", () => {
    const l = { id: "c", source: "routes" };
    expect(viaOverlay(l)).toBe(l);
  });
});

describe("gunzipIfNeeded", () => {
  it("passes plain bytes through", async () => {
    const b = new Uint8Array([10, 20, 30]).buffer;
    expect(await gunzipIfNeeded(b)).toBe(b);
  });
  it("unpacks gzip", async () => {
    const gz = await new Response(
      new Blob([new Uint8Array([1, 2, 3, 4])]).stream().pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer();
    expect([...new Uint8Array(await gunzipIfNeeded(gz))]).toEqual([1, 2, 3, 4]);
  });
});
