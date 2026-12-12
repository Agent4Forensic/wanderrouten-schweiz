import type { Filters, Hike, Route, SortKey, UserData } from "../types";
import {
  addHike,
  applyDoneOn,
  migrateUserData,
  normalizeEntry,
  removeHike,
  replaceHike,
} from "../logic/hikelog";
import { loadJson, saveJson } from "../logic/storage";
import { persistableFilters, sanitizeFilters, sanitizeSort } from "../logic/filterstate";

/** Global app state. Single source of truth; UI modules subscribe and re-render. */
export interface State {
  routes: Route[];
  filters: Filters;
  sort: SortKey;
  /** route shown in the detail view (and highlighted on the map) */
  selectedId: string | null;
  /** route hovered in list or map */
  hoverId: string | null;
  /** up to 3 route ids for the compare view */
  compareIds: string[];
  user: UserData;
  /** km position along the selected track hovered in the elevation profile (null = none) */
  profileHoverKm: number | null;
}

type Listener = (s: State, prev: State) => void;

// v2: "Start ab" place + radius, tiers, more filters (v1 is migrated once, see sanitizeFilters)
const FILTERS_KEY = "wr.filters.v2";
const FILTERS_KEY_V1 = "wr.filters.v1";
const SORT_KEY = "wr.sort.v2";
const SORT_KEY_V1 = "wr.sort.v1";
// v2: hikes per route. v1 (only doneOn) is migrated on load; the v1 key stays untouched as a backup.
const USER_KEY = "wr.user.v2";
const USER_KEY_V1 = "wr.user.v1";

export const MAX_COMPARE = 3;

let state: State = {
  routes: [],
  filters: sanitizeFilters(
    loadJson<unknown>(FILTERS_KEY, null) ?? loadJson<unknown>(FILTERS_KEY_V1, null),
  ),
  sort: sanitizeSort(loadJson<unknown>(SORT_KEY, null) ?? loadJson<unknown>(SORT_KEY_V1, null)),
  selectedId: null,
  hoverId: null,
  compareIds: [],
  user: migrateUserData(loadJson<unknown>(USER_KEY, null) ?? loadJson<unknown>(USER_KEY_V1, null)),
  profileHoverKm: null,
};

const listeners = new Set<Listener>();

export const getState = (): State => state;

export function setState(patch: Partial<State>): void {
  const prev = state;
  state = { ...state, ...patch };
  if (patch.filters) saveJson(FILTERS_KEY, persistableFilters(state.filters));
  if (patch.sort) saveJson(SORT_KEY, state.sort);
  if (patch.user) saveJson(USER_KEY, state.user);
  listeners.forEach((l) => l(state, prev));
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Patch filters. Setting a start place switches "Relevanz" to "Nähe"; clearing it switches back. */
export function setFilters(patch: Partial<Filters>): void {
  const filters = { ...state.filters, ...patch };
  const next: Partial<State> = { filters };
  if (!state.filters.start && filters.start && state.sort === "relevance") next.sort = "near";
  if (state.filters.start && !filters.start && state.sort === "near") next.sort = "relevance";
  setState(next);
}

export function updateUser(id: string, patch: Partial<UserData[string]>): void {
  let cur = { ...(state.user[id] ?? {}), ...patch };
  // legacy callers set `doneOn`: add / remove one hike instead of overwriting the log
  if ("doneOn" in patch)
    cur = applyDoneOn({ ...cur, doneOn: state.user[id]?.doneOn }, patch.doneOn);
  else if ("hikes" in patch) cur = normalizeEntry({ ...cur, doneOn: undefined });
  // drop empty keys so exports stay small
  for (const k of Object.keys(cur) as (keyof typeof cur)[]) {
    if (cur[k] === undefined || cur[k] === false || cur[k] === "") delete cur[k];
  }
  const user = { ...state.user };
  if (Object.keys(cur).length) user[id] = cur;
  else delete user[id];
  setState({ user });
}

/** Log a hike (also takes the route off "Will ich noch"). */
export function logHike(id: string, hike: Hike): void {
  const e = addHike(state.user[id], hike);
  updateUser(id, { hikes: e.hikes, wish: false });
}

export function editHike(id: string, index: number, hike: Hike): void {
  updateUser(id, { hikes: replaceHike(state.user[id], index, hike).hikes });
}

export function deleteHike(id: string, index: number): void {
  updateUser(id, { hikes: removeHike(state.user[id], index).hikes });
}

export function toggleCompare(id: string): void {
  const ids = state.compareIds.includes(id)
    ? state.compareIds.filter((x) => x !== id)
    : [...state.compareIds, id].slice(-MAX_COMPARE);
  setState({ compareIds: ids });
}

// id → route index, rebuilt when the route array changes (thousands of lookups per render)
let indexFor: Route[] | null = null;
let index = new Map<string, Route>();

export const routeById = (id: string | null): Route | undefined => {
  if (!id) return undefined;
  if (indexFor !== state.routes) {
    index = new Map(state.routes.map((r) => [r.id, r]));
    indexFor = state.routes;
  }
  return index.get(id);
};
