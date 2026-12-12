// STUB – implemented by the list/filter workstream. Keep the exported signatures.
import type { Filters, Route, SortKey } from "../types";

/** Sorted copy. "distance" = air-line distance from filters.fromCity (falls back to name). */
export function sortRoutes(routes: Route[], _key: SortKey, _filters: Filters): Route[] {
  return [...routes];
}
