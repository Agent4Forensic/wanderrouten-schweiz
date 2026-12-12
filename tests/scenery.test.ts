import { describe, expect, it } from "vitest";
import { filterRoutes } from "../src/logic/filter";
import { filterChips } from "../src/logic/chips";
import { sanitizeFilters } from "../src/logic/filterstate";
import { DEFAULT_FILTERS, type Filters } from "../src/types";
import { mkRoute } from "./fixtures";

const f = (p: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...p });
const rs = [
  mkRoute({ id: "seen", scenery: ["lake", "panorama"] }),
  mkRoute({ id: "gletscher", scenery: ["glacier", "panorama", "summit"] }),
  mkRoute({ id: "flach", scenery: [] }),
  mkRoute({ id: "alt", scenery: undefined }),
];

describe("highlight filter", () => {
  it("keeps routes having all chosen highlights", () => {
    const ids = (p: Partial<Filters>) =>
      filterRoutes(rs, f(p), {})
        .map((r) => r.id)
        .sort();
    expect(ids({ scenery: ["panorama"] })).toEqual(["gletscher", "seen"]);
    expect(ids({ scenery: ["panorama", "glacier"] })).toEqual(["gletscher"]);
    expect(ids({ scenery: [] })).toHaveLength(4);
  });
  it("shows a chip and survives storage", () => {
    expect(filterChips(f({ scenery: ["lake", "summit"] })).map((c) => c.label)).toContain(
      "See + Gipfel",
    );
    expect(sanitizeFilters({ scenery: ["lake", "nonsense"] }).scenery).toEqual(["lake"]);
  });
});
