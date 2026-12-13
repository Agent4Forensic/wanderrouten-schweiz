/**
 * The Gipfelbuch in memory and on this device: localStorage, in the desktop app mirrored into
 * user.db right away (settings mirror of platform/user.ts, key `wr.summits.v1`).
 */
import { syncSettings } from "../platform/user";
import { loadBook, saveBook, sortEntries, type SummitEntry } from "./book";

type Listener = (list: SummitEntry[]) => void;
let book: SummitEntry[] | null = null;
const listeners = new Set<Listener>();

export function getBook(): SummitEntry[] {
  book ??= loadBook();
  return book;
}

/** Replace the book; false if this device refused to store it (the change is still shown). */
export function setBook(list: SummitEntry[]): boolean {
  book = sortEntries(list);
  const ok = saveBook(book);
  syncSettings();
  for (const l of listeners) l(book);
  return ok;
}

export function upsertEntry(e: SummitEntry): boolean {
  return setBook([...getBook().filter((x) => x.id !== e.id), e]);
}

export function deleteEntry(id: string): boolean {
  return setBook(getBook().filter((x) => x.id !== id));
}

export function onBook(l: Listener): void {
  listeners.add(l);
}

/** Read the book again (changed in another tab or window). */
export function reloadBook(): void {
  book = loadBook();
  for (const l of listeners) l(book);
}
