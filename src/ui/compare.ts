import { getState, routeById, setState, subscribe, toggleCompare } from "../state/store";
import type { PoiKind, Route } from "../types";
import { escapeHtml, fmtDuration, fmtKm, fmtM } from "./format";
import { ICON, stars } from "./icons";
import { viewCount } from "../logic/filter";
import {
  METHOD_LABEL,
  NETWORK_LABEL,
  POI_LABEL,
  TIER_LABEL,
  TYPE_LABEL,
  VERIFICATION_HINT,
  VERIFICATION_LABEL,
} from "./labels";
import { fmtDate, sacBadge } from "./list";

type Better = "min" | "max";
interface Row {
  label: string;
  /** cell HTML */
  html: (r: Route) => string;
  /** numeric value for "best" highlighting */
  num?: (r: Route) => number | null;
  better?: Better;
}

const POI_ORDER: PoiKind[] = [
  "hut",
  "food",
  "station",
  "stop",
  "water",
  "peak",
  "viewpoint",
  "parking",
];

function poiCell(r: Route): string {
  const parts = POI_ORDER.filter((k) => r.poi_counts?.[k]).map(
    (k) => `${escapeHtml(POI_LABEL[k])}: ${r.poi_counts[k]}`,
  );
  return parts.length ? parts.join("<br>") : "–";
}

const noTrack = (r: Route) => r.track_method === "none";

function rows(): Row[] {
  const user = getState().user;
  return [
    { label: "Region", html: (r) => escapeHtml([r.region, r.canton.join(", ")].join(" · ")) },
    {
      label: "Quelle",
      html: (r) =>
        escapeHtml(
          r.tier === "schweizmobil"
            ? `SchweizMobil${r.ref ? ` ${r.ref}` : ""}${r.network ? ` (${NETWORK_LABEL[r.network]})` : ""}`
            : TIER_LABEL[r.tier],
        ),
    },
    { label: "SAC", html: (r) => sacBadge(r.sac) },
    {
      label: "Distanz",
      html: (r) => fmtKm(r.distance_km),
      num: (r) => r.distance_km,
      better: "min",
    },
    {
      label: "Gehzeit",
      html: (r) => fmtDuration(r.duration_h),
      num: (r) => r.duration_h,
      better: "min",
    },
    { label: "Aufstieg", html: (r) => fmtM(r.ascent_m), num: (r) => r.ascent_m, better: "min" },
    { label: "Abstieg", html: (r) => fmtM(r.descent_m), num: (r) => r.descent_m, better: "min" },
    {
      label: "Höchster Punkt",
      html: (r) => fmtM(r.high_point_m),
      num: (r) => r.high_point_m,
      better: "max",
    },
    { label: "Routenform", html: (r) => escapeHtml(TYPE_LABEL[r.type]) },
    {
      label: "Verlauf / Methode",
      html: (r) =>
        noTrack(r) ? "Kein Verlauf gefunden" : escapeHtml(METHOD_LABEL[r.track_method]),
    },
    {
      label: "Verifikation",
      html: (r) =>
        `<span class="verif verif-${r.verification}" title="${escapeHtml(VERIFICATION_HINT[r.verification])}">${VERIFICATION_LABEL[r.verification]}</span>`,
    },
    {
      label: "ÖV am Start",
      html: (r) => escapeHtml(r.pt_start ?? "keine Haltestelle in der Nähe"),
    },
    {
      label: "Aussicht",
      html: (r) => {
        const n = viewCount(r);
        return n ? `${n} Aussichtspunkt${n === 1 ? "" : "e"}/Gipfel` : "–";
      },
      num: (r) => viewCount(r),
      better: "max",
    },
    { label: "Punkte am Weg", html: poiCell },
    {
      label: "Eigene Bewertung",
      html: (r) => stars(user[r.id]?.rating) || "–",
      num: (r) => user[r.id]?.rating ?? null,
      better: "max",
    },
    {
      label: "Erledigt",
      html: (r) => (user[r.id]?.doneOn ? escapeHtml(fmtDate(user[r.id]!.doneOn!)) : "nein"),
    },
  ];
}

/** Index set of best cells in a row (only if at least two values exist and they differ). */
function bestOf(routes: Route[], row: Row): Set<number> {
  if (!row.num || !row.better) return new Set();
  const vals = routes.map((r) => row.num!(r));
  const present = vals.filter((v): v is number => v != null);
  if (present.length < 2) return new Set();
  const target = row.better === "min" ? Math.min(...present) : Math.max(...present);
  if (present.every((v) => v === target)) return new Set();
  return new Set(vals.flatMap((v, i) => (v === target ? [i] : [])));
}

export function mountCompare(trayEl: HTMLElement, dialogEl: HTMLDialogElement): void {
  trayEl.setAttribute("role", "region");
  trayEl.setAttribute("aria-label", "Vergleich");
  let trigger: HTMLElement | null = null;

  function renderTray(): void {
    const routes = getState()
      .compareIds.map((id) => routeById(id))
      .filter((r): r is Route => !!r);
    trayEl.hidden = routes.length === 0;
    if (!routes.length) {
      trayEl.innerHTML = "";
      return;
    }
    trayEl.innerHTML = `
      <div class="ct-head">
        <h2 class="ct-title">Vergleich <span class="ct-n">${routes.length}/3</span></h2>
        <button type="button" class="btn btn-primary ct-open" ${routes.length < 2 ? "disabled" : ""}
          aria-haspopup="dialog">${ICON.compare}Vergleichen</button>
      </div>
      ${routes.length < 2 ? `<p class="f-hint ct-hint">Mindestens eine weitere Route wählen.</p>` : ""}
      <ul class="ct-list">
        ${routes
          .map(
            (
              r,
            ) => `<li class="ct-item">${sacBadge(r.sac)}<span class="ct-name">${escapeHtml(r.name)}</span>
            <button type="button" class="btn btn-icon ct-remove" data-id="${escapeHtml(r.id)}"
              aria-label="${escapeHtml(r.name)} aus dem Vergleich entfernen">${ICON.close}</button></li>`,
          )
          .join("")}
      </ul>`;
  }

  function renderDialog(): void {
    const routes = getState()
      .compareIds.map((id) => routeById(id))
      .filter((r): r is Route => !!r);
    const rs = rows();
    dialogEl.innerHTML = `
      <div class="cd-head">
        <h2 id="compare-title">Routen vergleichen</h2>
        <button type="button" class="btn btn-icon cd-close" aria-label="Vergleich schliessen">${ICON.close}</button>
      </div>
      <div class="cd-scroll" tabindex="0" role="group" aria-label="Vergleichstabelle, horizontal scrollbar">
        <table class="cd-table">
          <caption class="f-hint">Hervorgehoben: kürzeste Distanz und Gehzeit, wenigster Auf- und Abstieg, höchster Punkt, meiste Aussichtspunkte, beste eigene Bewertung.</caption>
          <thead><tr><td></td>${routes
            .map(
              (r) => `<th scope="col"><span class="cd-name">${escapeHtml(r.name)}</span>
              <button type="button" class="btn cd-details" data-id="${escapeHtml(r.id)}"
                aria-label="Details zu ${escapeHtml(r.name)}">Details</button></th>`,
            )
            .join("")}</tr></thead>
          <tbody>${rs
            .map((row) => {
              const best = bestOf(routes, row);
              return `<tr><th scope="row">${escapeHtml(row.label)}</th>${routes
                .map(
                  (r, i) =>
                    `<td${best.has(i) ? ' class="best"' : ""}>${row.html(r)}${best.has(i) ? '<span class="visually-hidden"> (bester Wert)</span>' : ""}</td>`,
                )
                .join("")}</tr>`;
            })
            .join("")}</tbody>
        </table>
      </div>`;
  }

  trayEl.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const rm = t.closest<HTMLElement>(".ct-remove");
    if (rm) {
      const items = [...trayEl.querySelectorAll<HTMLElement>(".ct-remove")];
      const idx = items.indexOf(rm);
      toggleCompare(rm.dataset.id!);
      // keep keyboard focus inside the tray
      const next = trayEl.querySelectorAll<HTMLElement>(".ct-remove");
      (next[Math.min(idx, next.length - 1)] ?? null)?.focus();
      return;
    }
    const open = t.closest<HTMLButtonElement>(".ct-open");
    if (open && !open.disabled) {
      trigger = open;
      renderDialog();
      dialogEl.showModal();
      dialogEl.querySelector<HTMLElement>(".cd-close")?.focus();
    }
  });

  dialogEl.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === dialogEl) {
      dialogEl.close(); // backdrop click
      return;
    }
    if (t.closest(".cd-close")) {
      dialogEl.close();
      return;
    }
    const det = t.closest<HTMLElement>(".cd-details");
    if (det) {
      trigger = null; // the detail view takes focus
      dialogEl.close();
      setState({ selectedId: det.dataset.id! });
    }
  });
  dialogEl.addEventListener("close", () => {
    // return focus to the trigger (tray may have been rebuilt meanwhile)
    if (trigger) {
      const target = trigger.isConnected
        ? trigger
        : (trayEl.querySelector<HTMLElement>(".ct-open:not(:disabled)") ??
          trayEl.querySelector<HTMLElement>(".ct-remove"));
      target?.focus();
    }
    trigger = null;
  });

  renderTray();
  subscribe((s, prev) => {
    if (s.compareIds !== prev.compareIds || s.routes !== prev.routes) {
      renderTray();
      if (dialogEl.open) {
        if (s.compareIds.length < 2) dialogEl.close();
        else renderDialog();
      }
    } else if (s.user !== prev.user && dialogEl.open) renderDialog();
  });
}
