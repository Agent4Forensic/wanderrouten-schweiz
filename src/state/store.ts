import { DEFAULT_FILTERS, type Filters, type Route, type SortKey, type UserData } from "../types";
import { loadJson, saveJson } from "../logic/storage";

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

const FILTERS_KEY = "wr.filters.v1";
const SORT_KEY = "wr.sort.v1";
const USER_KEY = "wr.user.v1";

export const MAX_COMPARE = 3;

let state: State = {
  routes: [],
  filters: { ...DEFAULT_FILTERS, ...loadJson<Partial<Filters>>(FILTERS_KEY, {}) },
  sort: loadJson<SortKey>(SORT_KEY, "name"),
  selectedId: null,
  hoverId: null,
  compareIds: [],
  user: loadJson<UserData>(USER_KEY, {}),
  profileHoverKm: null,
};

const listeners = new Set<Listener>();

export const getState = (): State => state;

export function setState(patch: Partial<State>): void {
  const prev = state;
  state = { ...state, ...patch };
  if (patch.filters) saveJson(FILTERS_KEY, state.filters);
  if (patch.sort) saveJson(SORT_KEY, state.sort);
  if (patch.user) saveJson(USER_KEY, state.user);
  listeners.forEach((l) => l(state, prev));
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setFilters(patch: Partial<Filters>): void {
  setState({ filters: { ...state.filters, ...patch } });
}

export function updateUser(id: string, patch: Partial<UserData[string]>): void {
  const cur = { ...(state.user[id] ?? {}), ...patch };
  // drop empty keys so exports stay small
  for (const k of Object.keys(cur) as (keyof typeof cur)[]) {
    if (cur[k] === undefined || cur[k] === false || cur[k] === "") delete cur[k];
  }
  const user = { ...state.user };
  if (Object.keys(cur).length) user[id] = cur;
  else delete user[id];
  setState({ user });
}

export function toggleCompare(id: string): void {
  const ids = state.compareIds.includes(id)
    ? state.compareIds.filter((x) => x !== id)
    : [...state.compareIds, id].slice(-MAX_COMPARE);
  setState({ compareIds: ids });
}

export const routeById = (id: string | null): Route | undefined =>
  id ? state.routes.find((r) => r.id === id) : undefined;
