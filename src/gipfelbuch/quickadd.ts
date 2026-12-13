/**
 * „Im Gipfelbuch eintragen“ from the map (summit window): the entry dialog with the summit of the
 * base map preset, then a short confirmation. Loaded only when used (map/peakcross.ts).
 */
import { showToast } from "../ui/toast";
import { openEntryDialog } from "./form";
import { getBook, upsertEntry } from "./store";

export function openQuickAdd(
  s: { name: string; ele: number | null; lon: number; lat: number },
  opener?: HTMLElement | null,
): void {
  openEntryDialog({
    preset: { name: s.name, ele: s.ele, lon: s.lon, lat: s.lat, src: "basemap" },
    existing: getBook(),
    opener,
    footStart: '<a class="btn gbf-open" href="./gipfelbuch.html">Gipfelbuch öffnen</a>',
    onSave: (e) => {
      const ok = upsertEntry(e);
      showToast(
        ok
          ? `${e.name} im Gipfelbuch eingetragen.`
          : "Gipfelbuch konnte auf diesem Gerät nicht gespeichert werden.",
        ok ? 3500 : 6000,
      );
    },
  });
}
