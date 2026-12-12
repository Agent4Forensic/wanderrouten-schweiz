/**
 * Texts for timetable stops: info window on the map and legend block.
 * Data: data/stops.json (GTFS, opentransportdata.swiss) – local. Next departures only on a click,
 * cache-first via transport.opendata.ch (same as the lifts, DECISIONS Nr. 66/75).
 */
import { cachedJson, DAY, HOUR } from "../data/apicache";
import { parseDepartures, pickStop, stationboardUrl, STOP_MATCH_M } from "../logic/lifts";
import {
  boardUrl,
  groupLines,
  MODE_LABEL,
  primaryMode,
  stopLines,
  stopLocationsUrl,
  stopModes,
  validityState,
  validityText,
  type StopLine,
  type StopRow,
  type StopsData,
} from "../logic/stops";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** "→ Interlaken Ost, Basel SBB (+2 weitere)" / "endet hier" */
export function directionText(l: StopLine): string {
  if (l.endsHere) return "endet hier";
  if (!l.dirs.length) return "Richtung nicht angegeben";
  return `→ ${l.dirs.join(" / ")}${l.more ? ` (+${l.more} weitere)` : ""}`;
}

/** Info window: kind, name, all lines grouped by kind, validity, "Abfahrten …". */
export function stopPopupContent(d: StopsData, s: StopRow, today: Date): HTMLElement {
  const root = el("div", "stop-popup");
  const modes = stopModes(d, s[3]);
  const main = primaryMode(modes);
  const kind = main === "rail" ? "Bahnhof" : "Haltestelle";
  root.append(
    el("p", "stop-popup-kind", `${kind} · ${modes.map((m) => MODE_LABEL[m]).join(", ")}`),
    el("p", "stop-popup-name", s[0]),
  );
  if (s[4] > 1)
    root.append(
      el(
        "p",
        "stop-popup-at",
        `${s[4]} ${main === "rail" || main === "metro" ? "Gleise/Kanten" : "Haltekanten"} im Fahrplan`,
      ),
    );

  const lines = stopLines(d, s);
  const box = el("div", "stop-lines");
  for (const g of groupLines(lines)) {
    box.append(el("p", "stop-lines-head", `${MODE_LABEL[g.mode]} (${g.lines.length})`));
    const ul = el("ul", "stop-lines-list");
    for (const l of g.lines) {
      const li = el("li", "stop-line");
      const chip = el("span", `stop-chip stop-chip-${l.mode}`, l.label);
      chip.title = l.kind;
      const txt = el("span", "stop-line-txt");
      txt.append(el("span", "stop-line-dir", directionText(l)));
      const meta = [l.kind, l.longName, l.agency].filter(Boolean).join(" · ");
      txt.append(el("span", "stop-line-meta", meta));
      li.append(chip, txt);
      ul.append(li);
    }
    box.append(ul);
  }
  root.append(box);

  const tt = el("div", "lift-timetable");
  const btn = el("button", "btn btn-small", "Abfahrten …");
  btn.type = "button";
  const out = el("div", "lift-tt-out");
  out.setAttribute("aria-live", "polite");
  btn.addEventListener("click", () => void showDepartures(s, out, btn));
  tt.append(btn, out);
  root.append(tt);

  const state = validityState(d.source, today);
  const valid = validityText(d.source);
  if (state !== "ok")
    root.append(
      el(
        "p",
        "stop-popup-warn",
        state === "expired"
          ? `${valid} – abgelaufen. Linien können sich geändert haben (Pipeline neu ausführen).`
          : `${valid} – noch nicht in Kraft; bis dahin gilt der bisherige Fahrplan.`,
      ),
    );
  root.append(
    el(
      "p",
      "lift-popup-src",
      `${valid}. Linien und Richtungen aus dem Jahresfahrplan – nicht jede Linie fährt täglich oder in jeder Saison. Quelle: opentransportdata.swiss.`,
    ),
  );
  return root;
}

async function showDepartures(s: StopRow, out: HTMLElement, btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  out.textContent = "Abfahrten werden geladen …";
  try {
    let url = boardUrl(s);
    let head = s[0];
    if (!url) {
      // no stop number in the timetable: nearest stop of the timetable service by position
      const loc = await cachedJson<{ stations?: Parameters<typeof pickStop>[1] }>(
        stopLocationsUrl(s),
        { ttlMs: 30 * DAY },
      );
      const stop = pickStop({ c: [s[1], s[2]] }, loc.data.stations);
      if (!stop) {
        out.textContent = `Keine Fahrplan-Haltestelle bis ${STOP_MATCH_M} m gefunden (transport.opendata.ch).`;
        return;
      }
      url = stationboardUrl(stop.id, 8);
      head = stop.name;
    }
    const board = await cachedJson<Parameters<typeof parseDepartures>[0]>(url, {
      ttlMs: HOUR / 4,
    });
    const deps = parseDepartures(board.data);
    out.replaceChildren(el("p", "lift-tt-head", `Nächste Abfahrten ${head}`));
    if (!deps.length) {
      out.append(el("p", "muted", "Keine Abfahrten gefunden (z. B. ausser Betrieb)."));
    } else {
      const ul = el("ul", "lift-tt-list");
      for (const dp of deps) {
        const t = new Date(dp.time.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
        const time = Number.isNaN(t.getTime())
          ? dp.time
          : t.toLocaleString("de-CH", { weekday: "short", hour: "2-digit", minute: "2-digit" });
        ul.append(el("li", undefined, `${time} · ${dp.line || "Fahrt"} → ${dp.to}`));
      }
      out.append(ul);
    }
    out.append(
      el(
        "p",
        "lift-popup-src",
        `Abfahrten: transport.opendata.ch${board.stale ? " (gespeicherte Antwort, evtl. veraltet)" : ""}.`,
      ),
    );
  } catch {
    out.textContent =
      "Abfahrten nicht erreichbar (offline?). Die Linien oben sind lokal gespeichert.";
  } finally {
    btn.disabled = false;
  }
}

/** Legend block (appended to the map legend once the stops are loaded). */
export function stopLegendHtml(d: StopsData, z: { major: number; minor: number }): string {
  const fmt = (n: number) => String(n).replace(".", ",");
  return `<div class="legend-stops">
    <p class="legend-head" id="legend-stops">Haltestellen (${validityText(d.source)})</p>
    <ul class="legend-list legend-styles" aria-labelledby="legend-stops">
      <li><span class="legend-sym legend-pt legend-pt-rail" aria-hidden="true"></span>Bahnhof, Metro (ab Zoom ${fmt(z.major)})</li>
      <li><span class="legend-sym legend-pt legend-pt-ship" aria-hidden="true"></span>Schiffstation (ab Zoom ${fmt(z.major)})</li>
      <li><span class="legend-sym legend-stop" aria-hidden="true"></span>Bus; Tram mit Punkt (ab Zoom ${fmt(z.minor)})</li>
      <li><span class="legend-sym legend-pt legend-pt-lift" aria-hidden="true"></span>Seil- und Standseilbahn (ab Zoom ${fmt(z.minor)})</li>
      <li><span class="legend-sym legend-pt legend-pt-hl" aria-hidden="true"></span>Haltestelle an Start oder Ziel der gewählten Route</li>
      <li class="legend-note">Klick: alle Linien mit Richtung und Betreiber (lokal), „Abfahrten …“ online. Fahrplan: opentransportdata.swiss</li>
    </ul>
  </div>`;
}
