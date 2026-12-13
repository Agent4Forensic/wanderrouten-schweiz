import { downloadUserData, mergeUserData, parseUserImport } from "../logic/userio";
import { importOwnRoutes, loadOwnRoutes } from "../state/ownroutes";
import { getState, setFilters, setState, subscribe } from "../state/store";
import { getHome, setHome } from "../state/home";
import type { Filters } from "../types";
import { ICON } from "./icons";
import { openAbout } from "./about";
import { openSettings } from "./settings";
import { showToast } from "./toast";
import { loadBook, mergeBook } from "../gipfelbuch/book";
import { getBook, setBook } from "../gipfelbuch/store";

type ListKey = Exclude<Filters["list"], "all" | "open" | "done">;
const BUTTONS: { key: ListKey; label: string; icon: string }[] = [
  { key: "bookmarked", label: "Merkliste", icon: ICON.bookmark },
  { key: "wish", label: "Will ich noch", icon: ICON.wish },
];

export function mountUserbar(el: HTMLElement): void {
  el.setAttribute("role", "group");
  el.innerHTML = `
    ${BUTTONS.map(
      (b) => `<button type="button" class="btn ub-btn" data-list="${b.key}" aria-pressed="false">
        ${b.icon}<span class="ub-label">${b.label}</span><span class="ub-count" aria-hidden="true">0</span></button>`,
    ).join("")}
    <button type="button" class="btn ub-btn ub-log" id="ub-log" aria-pressed="false" aria-controls="log-view">
      ${ICON.done}<span class="ub-label">Mein Wanderjahr</span><span class="ub-count" aria-hidden="true">0</span></button>
    <div class="ub-menu-wrap">
      <button type="button" class="btn ub-menu-btn" id="ub-menu-btn" aria-haspopup="menu"
        aria-expanded="false" aria-controls="ub-menu">${ICON.data}<span class="ub-label">Meine Daten</span>${ICON.chevron}</button>
      <div class="ub-menu" id="ub-menu" role="menu" aria-labelledby="ub-menu-btn" hidden>
        <a role="menuitem" tabindex="-1" href="./gipfelbuch.html">${ICON.ridge}Gipfelbuch</a>
        <button type="button" role="menuitem" tabindex="-1" data-cmd="export">${ICON.download}Exportieren (JSON)</button>
        <button type="button" role="menuitem" tabindex="-1" data-cmd="import">${ICON.upload}Importieren …</button>
        <button type="button" role="menuitem" tabindex="-1" data-cmd="settings">${ICON.settings}Einstellungen …</button>
        <button type="button" role="menuitem" tabindex="-1" data-cmd="about">${ICON.signpost}Über diese App …</button>
        <p class="ub-menu-note">Bewertungen, Listen, Wanderjahr, Gipfelbuch, Notizen und das Zuhause liegen nur in diesem Browser.</p>
        <p class="ub-menu-note ub-made">Made in Switzerland · privates Projekt, ohne Gewähr</p>
      </div>
      <input type="file" accept="application/json,.json" class="visually-hidden" tabindex="-1" aria-hidden="true" id="ub-file" />
    </div>`;

  const listBtns = [...el.querySelectorAll<HTMLButtonElement>(".ub-btn[data-list]")];
  const menuBtn = el.querySelector<HTMLButtonElement>("#ub-menu-btn")!;
  const menu = el.querySelector<HTMLElement>("#ub-menu")!;
  const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const file = el.querySelector<HTMLInputElement>("#ub-file")!;

  listBtns.forEach((b) =>
    b.addEventListener("click", () => {
      const key = b.dataset.list as ListKey;
      setFilters({ list: getState().filters.list === key ? "all" : key });
    }),
  );

  // ----- menu (menu button pattern) -----
  const isOpen = () => !menu.hidden;
  function openMenu(focusIdx = 0): void {
    menu.hidden = false;
    menuBtn.setAttribute("aria-expanded", "true");
    items[focusIdx]?.focus();
  }
  function closeMenu(returnFocus = true): void {
    if (!isOpen()) return;
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
    if (returnFocus) menuBtn.focus();
  }
  menuBtn.addEventListener("click", () => (isOpen() ? closeMenu() : openMenu()));
  menuBtn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openMenu(e.key === "ArrowUp" ? items.length - 1 : 0);
    }
  });
  menu.addEventListener("keydown", (e) => {
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      items[(i + d + items.length) % items.length].focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1].focus();
    } else if (e.key === "Tab") {
      closeMenu(false);
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !el.querySelector(".ub-menu-wrap")!.contains(e.target as Node))
      closeMenu(false);
  });

  menu.addEventListener("click", (e) => {
    const cmd = (e.target as HTMLElement).closest<HTMLElement>("[data-cmd]")?.dataset.cmd;
    if (cmd === "export") {
      const n = Object.keys(getState().user).length;
      const own = loadOwnRoutes();
      const summits = loadBook();
      const what = [
        n ? `${n} Einträge` : "",
        own.length ? `${own.length} eigene ${own.length === 1 ? "Route" : "Routen"}` : "",
        summits.length ? `${summits.length} Gipfel` : "",
      ]
        .filter(Boolean)
        .join(" und ");
      closeMenu();
      downloadUserData(getState().user, own, new Date(), getHome(), summits).then(
        (res) => {
          if (res === "cancelled") return;
          const verb = res === "saved" ? "gespeichert" : "exportiert";
          showToast(what ? `${what} ${verb}.` : `Export ${verb} (noch keine Einträge).`);
        },
        (err: unknown) =>
          showToast(`Export fehlgeschlagen${typeof err === "string" ? `: ${err}` : "."}`, 6000),
      );
    } else if (cmd === "about") {
      closeMenu(false);
      openAbout(menuBtn);
    } else if (cmd === "settings") {
      closeMenu(false);
      openSettings(menuBtn);
    } else if (cmd === "import") {
      closeMenu();
      file.value = "";
      file.click();
    }
  });

  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    if (!f) return;
    let text: string;
    try {
      text = await f.text();
    } catch {
      showToast("Datei konnte nicht gelesen werden.");
      return;
    }
    const res = parseUserImport(text);
    if (!res.ok) {
      showToast(`Import fehlgeschlagen: ${res.error}`, 6000);
      return;
    }
    if (!importOwnRoutes(res.ownRoutes)) {
      showToast("Import fehlgeschlagen: eigene Routen konnten nicht gespeichert werden.", 6000);
      return;
    }
    const known = new Set(getState().routes.map((r) => r.id));
    loadOwnRoutes().forEach((r) => known.add(r.id));
    const ids = Object.keys(res.user);
    const unknown = ids.filter((id) => !known.has(id)).length;
    const nOwn = res.ownRoutes.length;
    setState({ user: mergeUserData(getState().user, res.user) });
    // "Mein Zuhause" from the file replaces the current one (new position → times anew)
    if (res.home) setHome(res.home);
    // Gipfelbuch: imported summits join the book (same ascent kept once)
    const nSum = res.summits?.length ? mergeBook(getBook(), res.summits) : null;
    if (nSum) setBook(nSum.entries);
    showToast(
      `${ids.length} Einträge` +
        (nOwn ? ` und ${nOwn} eigene ${nOwn === 1 ? "Route" : "Routen"}` : "") +
        (res.home ? ` sowie das Zuhause (${res.home.name})` : "") +
        (nSum?.added ? `, ${nSum.added} Gipfel ins Gipfelbuch` : "") +
        " importiert" +
        (unknown ? ` (${unknown} zu unbekannten Routen, nicht angezeigt).` : "."),
      5000,
    );
    menuBtn.focus();
  });

  // ----- counts / state -----
  function sync(): void {
    const { user, routes, filters } = getState();
    const known = new Set(routes.map((r) => r.id));
    const counts: Record<ListKey, number> = { bookmarked: 0, wish: 0 };
    for (const [id, u] of Object.entries(user)) {
      if (!known.has(id)) continue;
      if (u.bookmarked) counts.bookmarked++;
      if (u.wish) counts.wish++;
    }
    listBtns.forEach((b) => {
      const key = b.dataset.list as ListKey;
      const label = BUTTONS.find((x) => x.key === key)!.label;
      b.setAttribute("aria-pressed", String(filters.list === key));
      b.querySelector(".ub-count")!.textContent = String(counts[key]);
      b.setAttribute("aria-label", `${label}: ${counts[key]} Routen anzeigen`);
    });
  }
  sync();
  subscribe((s, prev) => {
    if (s.user !== prev.user || s.filters.list !== prev.filters.list || s.routes !== prev.routes)
      sync();
  });
}
