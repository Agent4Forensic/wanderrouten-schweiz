"""Write pipeline/report.md: hit or reason for every seed route."""

from __future__ import annotations

import datetime as dt
from typing import TYPE_CHECKING

from .config import REPORT
from .duration import signpost_minutes
from .geo import dist_m

if TYPE_CHECKING:
    from .build import Outcome

STATUS_LABEL = {
    "relation": "OSM-Relation",
    "clipped": "Teilstück einer OSM-Relation",
    "routed": "Geroutet (Wegnetz)",
    "open": "OFFEN",
}


def _km(m: float) -> str:
    return f"{m / 1000:.1f}"


def write_report(outcomes: list[Outcome], extract_ts: str, checksum: str,
                 cat_stats: dict[str, int] | None = None, routes: list[dict] | None = None,
                 extra: list[str] | None = None) -> None:
    counts: dict[str, int] = {}
    for o in outcomes:
        counts[o.status] = counts.get(o.status, 0) + 1
    lines = [
        "# Pipeline-Report",
        "",
        (
            f"Erzeugt: {dt.date.today().isoformat()} · OSM-Auszug Geofabrik Schweiz, Datenstand "
            f"{extract_ts or 'unbekannt'} (md5 `{checksum[:12]}…`)"
        ),
        "",
        "Zusammenfassung: "
        + ", ".join(f"{STATUS_LABEL[k]}: {counts.get(k, 0)}" for k in STATUS_LABEL),
        "",
        "Bedeutung:",
        "- **OSM-Relation**: benannte Wanderroute (`route=hiking`) in OSM, Endpunkte passen zu Start/Ziel.",
        "- **Teilstück**: längere OSM-Relation, zwischen Start und Ziel ausgeschnitten.",
        (
            "- **Geroutet**: keine passende Relation; kürzester Weg im OSM-Wegnetz über Start,"
            " Zwischenpunkte und Ziel. **Muss manuell geprüft werden**, der Verlauf kann von der"
            " beschilderten Route abweichen."
        ),
        "- **OFFEN**: kein Track, Grund steht dabei. Wird in der App als `unverified` geführt.",
        "",
        "SAC = höchster `sac_scale` der verwendeten OSM-Wege; der Seed-Hinweis dient nur zum Vergleich.",
        "Distanz geodätisch (Hin- und Rückweg bei „hin und zurück“), Auf/Ab aus dem swisstopo-Höhenprofil,",
        "Gehzeit nach der SchweizMobil-Formel, gerundet wie auf Wegweisern (pipeline/duration.py).",
        "",
        "| Route | Ergebnis | Distanz km | Auf/Ab m | Gehzeit | SAC (OSM) | SAC-Hinweis | Quelle / Grund |",
        "|---|---|---:|---:|---:|---|---|---|",
    ]
    for o in outcomes:
        src = ""
        if o.relation:
            r = o.relation
            src = f"[r{r['id']}]({r['url']}) „{r['name']}“ v{r['version']}"
        note = o.note.strip("; ")
        sac_flag = ""
        if o.sac_osm and o.sac_osm != o.seed.sac_hint:
            sac_flag = " ⚠"
        r = o.route or {}
        if r.get("duration_h"):
            m = signpost_minutes(r["duration_h"])
            dur = f"{m // 60} h {m % 60:02d}"
            figs = f"{r['distance_km']} | {r['ascent_m']}/{r['descent_m']} | {dur}"
        else:
            figs = f"{_km(o.length_m) if o.segments else '–'} | – | –"
        lines.append(
            f"| {o.seed.name} (`{o.seed.id}`) | {STATUS_LABEL[o.status]} | "
            f"{figs} | {o.sac_osm or '–'}{sac_flag} | "
            f"{o.seed.sac_hint} | {'; '.join(x for x in (src, note) if x) or '–'} |"
        )

    lines += ["", "## Details je Route", ""]
    for o in outcomes:
        lines.append(f"### {o.seed.name} (`{o.seed.id}`)")
        lines.append("")
        lines.append(f"- Ergebnis: **{STATUS_LABEL[o.status]}**" + (f" – {o.note.strip('; ')}" if o.note else ""))
        for k, p in o.places.items():
            if p is None:
                lines.append(f"- {k}: „{getattr(o.seed, k, k)}“ → nicht gefunden")
            else:
                lines.append(f"- {k}: „{p.query}“ → {p.label} ({p.origin}, {p.lat:.5f}/{p.lon:.5f})")
        if o.segments:
            first, last = o.segments[0][0], o.segments[-1][-1]
            s = o.places.get("start")
            e = o.places.get("end")
            if s and e:
                lines.append(
                    f"- Track-Anfang {dist_m((s.lon, s.lat), first):.0f} m vom Startort, "
                    f"Track-Ende {dist_m((e.lon, e.lat), last):.0f} m vom Zielort"
                )
            if len(o.segments) > 1:
                lines.append(f"- {len(o.segments)} Teilstücke; Lücken in der OSM-Relation nicht überbrückt")
        if o.sac_share:
            lines.append(
                "- SAC-Anteile (Länge): "
                + ", ".join(f"{k} {v * 100:.0f} %" for k, v in o.sac_share.items())
            )
        rejected = [c for c in o.candidates if c.verdict not in ("full", "clip")]
        if rejected:
            lines.append(f"- Verworfene Namenstreffer ({len(rejected)}):")
            for c in rejected[:8]:
                lines.append(f"  - r{c.rel.id} „{c.rel.tags.get('name', '')}“: {c.verdict}")
            if len(rejected) > 8:
                lines.append(f"  - … {len(rejected) - 8} weitere")
        lines.append("")
    if cat_stats is not None and routes is not None:
        tiers: dict[str, int] = {}
        regions: dict[str, int] = {}
        for r in routes:
            tiers[r["tier"]] = tiers.get(r["tier"], 0) + 1
            regions[r["region"]] = regions.get(r["region"], 0) + 1
        lines += [
            "## Katalog (SchweizMobil- und OSM-Wanderrouten)",
            "",
            "Auswahlregeln: pipeline/catalog.py (Kopfkommentar). Zähler der Auswahl:",
            "",
            *[f"- {k}: {v}" for k, v in sorted(cat_stats.items())],
            "",
            "Routen in routes.json nach Stufe: "
            + ", ".join(f"{k}: {v}" for k, v in sorted(tiers.items())),
            "",
            "Nach Region: " + ", ".join(f"{k}: {v}" for k, v in sorted(regions.items())),
            "",
        ]
    lines += extra or []
    REPORT.write_text("\n".join(lines), encoding="utf-8")
