# Wanderrouten Schweiz

Lokale Web-App mit kuratierten Wanderrouten der Schweiz auf einer 2D/3D-Karte (swisstopo).
Alle Kennzahlen stammen aus nachvollziehbaren Quellen oder sind daraus berechnet; siehe `DATA_SOURCES.md`.

Stand: **Phase 3** (Karte, Datenpipeline mit Tracks, Höhenprofil, Gehzeit, POIs). Phasenplan und Entscheidungen: `DECISIONS.md`.

## Voraussetzungen

- Node.js ≥ 20 (getestet mit 24), npm
- Python ≥ 3.11 (für die Datenpipeline ab Phase 2)

## Frontend

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # statischer Build nach dist/
npm run preview    # Build lokal ausliefern
npm test           # Vitest
npm run lint       # ESLint + Prettier
```

Der Build verwendet relative Pfade (`base: "./"`) und kann von jedem statischen Webserver ausgeliefert werden.
Hinweis: Direktes Öffnen von `dist/index.html` per `file://` blockieren Browser wegen der Web-Worker der Karte;
dafür `npm run preview` oder z. B. `python3 -m http.server -d dist` nutzen.

## Datenpipeline

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pipeline.fetch_osm  # einmalig: OSM-Auszug Schweiz (553 MB, MD5-geprüft)
.venv/bin/python -m pipeline.build      # → data/routes.json, data/tracks/*.geojson, pipeline/report.md
.venv/bin/python -m pipeline.build --only eiger-trail lavaux   # einzelne Routen
WANDER_OFFLINE=1 .venv/bin/python -m pipeline.build             # nur aus dem Cache, ohne Netz
.venv/bin/pytest                        # Pipeline-Tests (offline, mit Fixtures)
.venv/bin/ruff check pipeline
```

- Routenliste: `pipeline/seed_routes.yaml` (nur Suchhinweise, Syntax im Dateikopf).
- Ergebnis und offene Fälle: `pipeline/report.md`.
- Der erste Lauf liest den OSM-Auszug zweimal (ca. 1–2 Minuten, bis 2 GB RAM). Danach läuft er aus dem Cache in
  `pipeline/cache/` und braucht etwa 10 Sekunden.

## Desktop-App für Mac und Windows (Phase 7)

Geplant: Tauri-2-App, gebaut per GitHub Actions, Download als `.dmg` (macOS) bzw. `.msi`/`.exe` (Windows)
unter *Releases*. Die Apps sind zunächst unsigniert: Unter macOS beim ersten Start Rechtsklick → *Öffnen*,
unter Windows bei SmartScreen *Weitere Informationen → Trotzdem ausführen*.

## Offline-Modus (Phase 6, optional)

Noch nicht umgesetzt.
