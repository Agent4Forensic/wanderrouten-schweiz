import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** minimal localStorage for the node test environment */
class MemoryStorage {
  private m = new Map<string, string>();
  get length(): number {
    return this.m.size;
  }
  key(i: number): string | null {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, String(v));
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
  clear(): void {
    this.m.clear();
  }
}

type InvokeMock = ReturnType<typeof vi.fn>;

function fakeTauri(invoke: InvokeMock): void {
  const convertFileSrc = (path: string, protocol = "asset") =>
    `${protocol}://localhost/${encodeURIComponent(path)}`;
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke, convertFileSrc } });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("localStorage", new MemoryStorage());
});
afterEach(() => vi.unstubAllGlobals());

describe("platform switch", () => {
  it("browser: no Tauri, cachedJson uses fetch", async () => {
    const { isTauri } = await import("../src/platform/native");
    expect(isTauri()).toBe(false);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ a: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const { cachedJson } = await import("../src/data/apicache");
    const r = await cachedJson<{ a: number }>("https://api.open-meteo.com/v1/x?p=1", {
      ttlMs: 1000,
    });
    expect(r.data.a).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("desktop: cachedJson goes to the Rust core, not to fetch", async () => {
    const invoke = vi.fn(async (_cmd: string, _args?: unknown) => ({
      data: { t: 3 },
      stale: false,
      at: 5,
    }));
    fakeTauri(invoke);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { cachedJson } = await import("../src/data/apicache");
    const url = "https://transport.opendata.ch/v1/locations?x=46.9&y=7.4&type=station";
    const r = await cachedJson<{ t: number }>(url, { ttlMs: 30 * 24 * 3600 * 1000 });
    expect(r).toEqual({ data: { t: 3 }, stale: false, at: 5 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledWith(
      "api_cached_json",
      { url, ttlMs: 2_592_000_000, key: null },
      undefined,
    );
    await cachedJson(url, { ttlMs: 1000 }, "short-key");
    expect(invoke.mock.calls[1][1]).toMatchObject({ key: "short-key" });
  });

  it("desktop: tiles come from the wrtile scheme", async () => {
    fakeTauri(vi.fn());
    const { tileSchemeUrl } = await import("../src/platform/native");
    const url = "https://wmts.geo.admin.ch/1.0.0/x/default/current/3857/8/133/90.jpeg";
    expect(tileSchemeUrl(url)).toBe(`wrtile://localhost/${encodeURIComponent(url)}`);
  });
});

describe("personal data in the desktop app", () => {
  const boot = {
    user: { "eiger-trail": { hikes: [{ date: "2025-08-02" }], wish: false } },
    settings: { "wr.sort.v2": '"near"' },
    migration: { imported: true, counts: { routes: 0, listEntries: 0, hikes: 1 } },
  };

  it("hands localStorage over once, then loads from user.db", async () => {
    localStorage.setItem("wr.user.v2", JSON.stringify({ lavaux: { wish: true } }));
    const invoke = vi.fn(async (cmd: string, _args?: unknown) =>
      cmd === "user_boot" ? boot : null,
    );
    fakeTauri(invoke);
    const user = await import("../src/platform/user");
    await user.bootUserData();
    expect(invoke.mock.calls[0][0]).toBe("user_boot");
    const legacy = JSON.parse(
      (invoke.mock.calls[0][1] as unknown as { legacy: string }).legacy,
    ) as {
      app: string;
      user: Record<string, unknown>;
    };
    expect(legacy.app).toBe("wanderrouten-schweiz");
    expect(legacy.user).toEqual({ lavaux: { wish: true } });
    // user.db wins; doneOn derived again from hikes
    expect(user.initialUser()["eiger-trail"].doneOn).toBe("2025-08-02");
    // settings restored into localStorage
    expect(localStorage.getItem("wr.sort.v2")).toBe('"near"');
    expect(user.nativeUserStore()).toBe(true);
  });

  it("saves write-behind: only the newest state, localStorage copy kept", async () => {
    let release: () => void = () => undefined;
    const invoke = vi.fn(async (cmd: string, _args?: unknown) => {
      if (cmd === "user_boot") return boot;
      if (cmd === "user_set") await new Promise<void>((r) => (release = r));
      return null;
    });
    fakeTauri(invoke);
    const user = await import("../src/platform/user");
    await user.bootUserData();
    user.persistUser({ a: { wish: true } });
    user.persistUser({ b: { wish: true } });
    user.persistUser({ c: { wish: true } });
    release();
    await vi.waitFor(() => expect(invoke.mock.calls.length).toBe(3));
    const sets = invoke.mock.calls.filter((c) => c[0] === "user_set").map((c) => c[1]);
    expect(sets).toEqual([{ user: { a: { wish: true } } }, { user: { c: { wish: true } } }]);
    expect(JSON.parse(localStorage.getItem("wr.user.v2") ?? "null")).toEqual({ c: { wish: true } });
    release();
  });

  it("a save user.db refused: the newer localStorage copy wins at the next start", async () => {
    const invoke = vi.fn(async (cmd: string, _args?: unknown) => {
      if (cmd === "user_boot") return boot;
      throw new Error("ungültig");
    });
    fakeTauri(invoke);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let user = await import("../src/platform/user");
    await user.bootUserData();
    user.persistUser({ neu: { wish: true } });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
    // next start
    vi.resetModules();
    const ok = vi.fn(async (cmd: string, _args?: unknown) => (cmd === "user_boot" ? boot : null));
    fakeTauri(ok);
    user = await import("../src/platform/user");
    await user.bootUserData();
    expect(user.initialUser()).toEqual({ neu: { wish: true } });
    await vi.waitFor(() => expect(ok.mock.calls.some((c) => c[0] === "user_set")).toBe(true));
    await vi.waitFor(() => expect(localStorage.getItem("wrsys.user-unsaved")).toBeNull());
  });

  it("falls back to localStorage when the database is not available", async () => {
    localStorage.setItem("wr.user.v2", JSON.stringify({ lavaux: { wish: true } }));
    const invoke = vi.fn(async () => {
      throw new Error("kaputt");
    });
    fakeTauri(invoke);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const user = await import("../src/platform/user");
    await user.bootUserData();
    expect(user.nativeUserStore()).toBe(false);
    expect(user.initialUser()).toEqual({ lavaux: { wish: true } });
    user.persistUser({ x: { wish: true } });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("mirrors changed settings to user.db", async () => {
    const invoke = vi.fn(async (cmd: string, _args?: unknown) =>
      cmd === "user_boot" ? boot : null,
    );
    fakeTauri(invoke);
    const user = await import("../src/platform/user");
    await user.bootUserData();
    user.syncSettings();
    expect(invoke.mock.calls.filter((c) => c[0] === "settings_set")).toHaveLength(0);
    localStorage.setItem("wr.map.v2", "{}");
    localStorage.setItem("other", "x");
    localStorage.setItem("wr.user.v2", "{}");
    user.syncSettings();
    const sent = invoke.mock.calls.filter((c) => c[0] === "settings_set");
    expect(sent).toHaveLength(1);
    expect(sent[0][1]).toEqual({ settings: { "wr.map.v2": "{}", "wr.sort.v2": '"near"' } });
  });
});

describe("own routes in the desktop app", () => {
  const route = (id: string, name: string) => ({
    id,
    name,
    created: "2026-12-12T10:00:00.000Z",
    a: { name: "First", lon: 8.05, lat: 46.66 },
    b: { name: "Faulhorn", lon: 8.02, lat: 46.68 },
    mode: "back",
    avoidAlpine: true,
    walked: [
      [8.05, 46.66, 2167],
      [8.02, 46.68, 2680],
    ],
    drawn: [],
    bKm: 5.6,
    km: 11.2,
    minutes: 215,
    up: 535,
    down: 535,
    high: 2681,
    catKm: { wanderweg: 0, bergwanderweg: 11.2, alpinwanderweg: 0 },
    network: "swissTLM3D Wanderwege 2026-07-28",
  });

  it("hands the localStorage list over once, then user.db is the source", async () => {
    localStorage.setItem("wr.ownroutes.v1", JSON.stringify([route("own-a", "Alt"), { bad: 1 }]));
    const invoke = vi.fn(async (cmd: string, _args?: unknown) =>
      cmd === "own_routes_boot"
        ? {
            routes: [route("own-db", "Aus der Datenbank")],
            migration: { imported: true, count: 1 },
          }
        : 1,
    );
    fakeTauri(invoke);
    const own = await import("../src/state/ownroutes");
    const plat = await import("../src/platform/ownroutes");
    await plat.bootOwnRoutes(own.validOwnRoute);
    // only valid routes are handed over
    expect(invoke.mock.calls[0]).toEqual([
      "own_routes_boot",
      { legacy: [route("own-a", "Alt")] },
      undefined,
    ]);
    expect(own.loadOwnRoutes().map((r) => r.id)).toEqual(["own-db"]);
    // a change goes to Rust and stays as a copy in localStorage
    expect(own.saveOwnRoute(route("own-new", "Neu") as never)).toBe(true);
    await vi.waitFor(() => expect(invoke.mock.calls.length).toBe(2));
    expect(invoke.mock.calls[1][0]).toBe("own_routes_set");
    const sent = (invoke.mock.calls[1][1] as { routes: { id: string }[] }).routes;
    expect(sent.map((r) => r.id)).toEqual(["own-new", "own-db"]);
    expect(JSON.parse(localStorage.getItem("wr.ownroutes.v1")!).length).toBe(2);
  });

  it("own routes are not mirrored as a setting any more", async () => {
    localStorage.setItem("wr.ownroutes.v1", "[]");
    localStorage.setItem("wr.sort.v2", '"near"');
    const invoke = vi.fn(async (cmd: string, _args?: unknown) =>
      cmd === "user_boot"
        ? {
            user: {},
            // an older version mirrored the list as a setting: not written back
            settings: { "wr.ownroutes.v1": '[{"id":"stale"}]' },
            migration: { imported: false, counts: { routes: 0, listEntries: 0, hikes: 0 } },
          }
        : null,
    );
    fakeTauri(invoke);
    const user = await import("../src/platform/user");
    await user.bootUserData();
    expect(localStorage.getItem("wr.ownroutes.v1")).toBe("[]");
    localStorage.setItem("wr.sort.v2", '"far"');
    user.syncSettings();
    const set = invoke.mock.calls.find((c) => c[0] === "settings_set")!;
    expect(set[1]).toEqual({ settings: { "wr.sort.v2": '"far"' } });
  });
});

describe("settings platform", () => {
  it("desktop: commands are called by name", async () => {
    const invoke = vi.fn(async (_c: string, _a?: unknown) => 3);
    fakeTauri(invoke);
    const p = await import("../src/platform/settings");
    await p.setOffline(true);
    await p.clearTiles();
    expect(await p.clearApiCache()).toBe(3);
    await p.storageInfo();
    await p.netStatus();
    expect(invoke.mock.calls.map((c) => c[0])).toEqual([
      "net_set_offline",
      "tiles_clear",
      "cache_clear",
      "storage_info",
      "net_status",
    ]);
    expect(invoke.mock.calls[0][1]).toEqual({ offline: true });
  });

  it("browser: unknown storage stays null", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const { browserInfo } = await import("../src/platform/settings");
    expect(await browserInfo()).toEqual({ online: false, usage: null, quota: null });
  });
});

describe("vegetation data of the 3D trees (Nr. 94)", () => {
  const index = (blocks: string[]) => ({ zoom: 13, cells: 256, blocks });
  const answer = (body: unknown) =>
    Promise.resolve({ ok: body !== null, json: () => Promise.resolve(body) });

  it("browser: the local sample files", async () => {
    const { vegSource } = await import("../src/map/vegtiles");
    expect(vegSource(false)("13/4278/2896.png")).toBe("./data/veg/13/4278/2896.png");
  });

  it("desktop: the pack through the tile scheme, loaded once when the trees need it", async () => {
    let packReady = false;
    // Rust: the download starts, the next status check finds the pack ready
    const invoke = vi.fn((cmd: string) => {
      if (cmd === "veg_download") return Promise.resolve({ phase: "loading" });
      packReady = true;
      return Promise.resolve({ phase: "ready" });
    });
    fakeTauri(invoke);
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((u: string) => {
        urls.push(u);
        if (u.startsWith("wrtile:")) return answer(packReady ? index(["1/1", "2/2"]) : null);
        return answer(index(["1/1"]));
      }),
    );
    const { createVegStore, vegSource } = await import("../src/map/vegtiles");
    expect(vegSource(true)("index.json")).toBe(
      `wrtile://localhost/${encodeURIComponent("veg/index.json")}`,
    );
    const ready = vi.fn();
    const store = createVegStore(ready);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    // no pack yet: the sample in the app, and nothing asked from Rust before the trees want data
    expect(urls).toEqual([vegSource(true)("index.json"), "./data/veg/index.json"]);
    expect(invoke).not.toHaveBeenCalled();
    expect(store.get(4, 4)).toBeNull(); // block 2/2 not in the sample
    store.want([]);
    store.want([]);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(2));
    expect(invoke.mock.calls.filter((c) => c[0] === "veg_download")).toHaveLength(1);
    // the pack took over: block 2/2 is known now (still loading = undefined)
    expect(store.get(4, 4)).toBeUndefined();
  });
});
