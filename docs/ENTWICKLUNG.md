# Wanderrouten Schweiz – Entwicklung

Lokale Web- und Desktop-App mit kuratierten Wanderrouten der Schweiz auf der swisstopo-Landeskarte (2D/3D):
echte Routenverläufe, Höhenprofil, Gehzeit, Hütten und Restaurants am Weg, Filter, Vergleich, GPX-Export,
eigene Bewertungen und eine Liste „erledigt / will ich noch“. Alle Kennzahlen stammen aus nachvollziehbaren
Quellen oder sind daraus berechnet. Jede Route zeigt ihre Quellen und ihren Prüfstatus.

- Datenquellen und Lizenzen: [`DATA_SOURCES.md`](../DATA_SOURCES.md)
- Entscheidungen und Annahmen: [`DECISIONS.md`](../DECISIONS.md)
- Datenqualität je Route: [`pipeline/report.md`](../pipeline/report.md)

Persönliche Daten (Bewertung, Merkliste, Erledigt, Notizen) bleiben auf dem Gerät: im Browser in `localStorage`,
in der Desktop-App in der SQLite-Datei `user.db`. Sie lassen sich als JSON exportieren und importieren.
Kein Backend, kein Tracking, keine Cookies. Externe Anfragen gehen nur an Kartenkacheln (swisstopo,
Geländemodell), Wetter, Fahrplan und Autoroute, immer zuerst aus dem lokalen Speicher (DECISIONS Nr. 66, 69).

## Stand (v0.5.1, 2026-12-12)

- **1'000 Top-Routen.** 134 kuratierte Empfehlungen, jeweils mit Quelle. 550 Routen des offiziellen
  SchweizMobil-Netzes. 316 weitere benannte OSM-Wanderrouten nach Auswahlwert. Jede Region ist mit
  mindestens 25 Routen vertreten (DECISIONS Nr. 41–46).
- **Sterne:** App-Wertung 3–5 je Route, berechnet aus den Auswahlkriterien. Es sind keine Nutzerbewertungen,
  denn offene Bewertungsdaten gibt es nicht (DECISIONS Nr. 50). Dazu kommt die eigene Bewertung.
- **„Start ab“:** jeder Bahnhof der Schweiz oder der eigene Standort. Umkreis frei 1–150 km (Zahl oder
  Schieberegler), als Kreis auf der Karte. Sortierung „Nähe“ oder nach Höhe.
- **Filter:**
  - Quelle, SAC, Gehzeit, Region, Monat und Saison (geschätzt), familientauglich (geschätzt);
  - Sterne ab, Länge von–bis, Höhe (höchster Punkt) von–bis, Aufstieg, Routenform;
  - Aussicht, ÖV am Start, bekannt (Wikidata), Netz-Ebene;
  - eigene Listen, Volltext.
- **Karte:**
  - **Kartenarten:** „Gelände“ (Luftbild mit 3D-Relief, realistisch), „Plan“ (ruhige Vektorkarte mit
    Höhenlinien) und „Wanderkarte“ (Landeskarte).
  - **Ebenen**, einzeln zuschaltbar: Flüsse und Seen, Bahn und Bergbahnen, Hauptstrassen, Orte und Gipfel,
    Wanderwegnetz. Die Beschriftung bleibt in 3D aufrecht.
  - **Bedienung:** Kompass mit Blickrichtung; Startpunkte als Zahlen-Gruppen; „Route in 3D ansehen“.
- **Anreise und Rückreise:** Haltestellen und öffentliche Parkplätze (OSM) an Start und Ziel, dazu Links für ÖV
  oder Auto ab dem Ort aus „Start ab“ (Google Maps). Mit dem Auto geht es direkt zum Parkplatz.
- Persönlich: Bewertung, Merkliste, „Will ich“ und „Gelaufen“, lokal gespeichert, Export und Import als JSON.
- Tests: Vitest 99, pytest 47. Lighthouse (Startseite): Barrierefreiheit 100, Best Practices 100.
- Offene Punkte und Grenzen: Abschnitt „Offene Punkte“ in `DECISIONS.md`.

## Desktop-App (macOS und Windows)

Installationsdateien liegen unter **Releases** des GitHub-Repositorys:

| System                              | Datei                                           | Hinweis                                               |
| ----------------------------------- | ----------------------------------------------- | ----------------------------------------------------- |
| macOS 11+ (Apple Silicon und Intel) | `Wanderrouten Schweiz_<version>_universal.dmg`  | App in „Programme“ ziehen                             |
| Windows 10/11 (x64)                 | `…_x64-setup.exe` (NSIS) oder `…_x64_en-US.msi` | Die WebView2-Laufzeit wird bei Bedarf nachinstalliert |

Die Apps sind **nicht signiert**:

- **macOS:** Beim ersten Start Rechtsklick auf die App → _Öffnen_ → _Öffnen_. Oder _Systemeinstellungen →
  Datenschutz & Sicherheit → Trotzdem öffnen_.
- **Windows:** Bei der SmartScreen-Meldung _Weitere Informationen_ → _Trotzdem ausführen_.

Eine Internetverbindung ist für die Kartenkacheln nötig. Routendaten, Profile und POIs sind in der App enthalten.

### Desktop-App selbst bauen

Voraussetzungen: Node.js ≥ 20, Rust (stable, ≥ 1.92) und die Tauri-Voraussetzungen des Systems
(<https://v2.tauri.app/start/prerequisites/>).

```bash
npm ci
npm run app:dev     # App-Fenster mit Hot Reload
npm run app:build   # Installer unter src-tauri/target/release/bundle/
```

#### Rust-Kern (Cargo-Workspace)

Der Workspace liegt im Projektordner (`Cargo.toml`), die Build-Ausgabe weiter in `src-tauri/target`
(`.cargo/config.toml`). Plan und Stand: [`docs/PLAN-desktop-rust.md`](PLAN-desktop-rust.md), DECISIONS Nr. 69.

| Teil              | Inhalt                                                                                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/wr-store` | SQLite (rusqlite, WAL, Migrationen): `cache.db` (API-Antworten, `net_log`), `tiles.mbtiles`, `user.db` mit Sicherungen                                                                                                      |
| `crates/wr-net`   | einziger Weg nach aussen: Cache-First, bedingte Anfragen, Drosselung je Server, Freigabeliste, Offline-Schalter                                                                                                             |
| `src-tauri`       | Tauri-Befehle (`api_cached_json`, `user_boot`, `user_set`, `settings_set`, `user_export`, `user_import`, `tiles_stats`, `tiles_clear`, `tiles_set_cap`, `net_status`, `net_set_offline`) und Schema `wrtile://` für Kacheln |
| `src/platform/`   | Frontend-Weiche: in Tauri Rust-Befehle, im Browser IndexedDB / Cache Storage / localStorage wie bisher                                                                                                                      |

```bash
cargo test -p wr-store -p wr-net      # Datenbank- und Netztests (Mock-Server, ohne Internet)
cargo clippy --workspace --all-targets -- -D warnings
cargo build -p wanderrouten-schweiz   # nur der Rust-Teil der App (Debug)
WR_LOG=debug npm run app:dev          # App mit ausführlichem Log (jede Anfrage nach aussen)
```

Daten der App liegen im App-Datenordner, unter Linux in `~/.local/share/ch.wanderrouten.app/`. Unter macOS
ist es `~/Library/Application Support/ch.wanderrouten.app/`, unter Windows `%APPDATA%\ch.wanderrouten.app\`.
Dort liegen `cache.db`, `tiles.mbtiles`, `user.db` und `backups/user-JJJJ-MM-TT.db` (14 Tage). `cache.db` und
`tiles.mbtiles` dürfen gelöscht werden, sie füllen sich neu. `user.db` enthält die persönlichen Daten.

Ein Release für beide Systeme baut GitHub Actions, sobald ein Tag `v*` gepusht wird
(`.github/workflows/release.yml`; macOS als Universal-Build, Windows x64).

## Web-App lokal

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # statischer Build nach dist/ (inkl. data/)
npm run preview    # Build lokal ausliefern
npm test           # Vitest
npm run lint       # ESLint + Prettier
```

`dist/` läuft auf jedem statischen Webserver und ist damit fürs spätere Hosten bereit. Öffnet man
`dist/index.html` direkt per `file://`, blockiert der Browser Web-Worker und `fetch`. Dafür
`npm run preview` oder `python3 -m http.server -d dist` nutzen.

## Datenpipeline

Erzeugt `data/routes.json`, `data/tracks/*.geojson`, `data/tracks-overview.geojson` und `pipeline/report.md`.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pipeline.fetch_osm  # einmalig: OSM-Auszug Schweiz (≈ 550 MB, MD5-geprüft)
.venv/bin/python -m pipeline.build      # alles neu erzeugen
.venv/bin/python -m pipeline.build --only eiger-trail lavaux   # nur Tracks/Report einzelner Routen
WANDER_OFFLINE=1 .venv/bin/python -m pipeline.build             # nur aus dem Cache, ohne Netz
.venv/bin/python -m pipeline.trailgraph # Wegnetz für „Eigene Route“ (data/trailgraph/, ≈ 2 min)
.venv/bin/pytest                        # Pipeline-Tests (offline)
.venv/bin/ruff check pipeline
```

- **Routenliste:** `pipeline/seed_routes.yaml`. Sie enthält nur Suchhinweise, die Syntax steht im Dateikopf.
  Neue Route: Eintrag ergänzen, Pipeline laufen lassen, `pipeline/report.md` prüfen.
- **Ablauf:** swisstopo-Ortssuche → OSM-Wanderrelation (oder Routing im Wegnetz) → swisstopo-Höhenprofil →
  Auf-/Abstieg, Gehzeit (SchweizMobil-Formel), POIs → Schema-Prüfung (`data/routes.schema.json`).
- **Cache:** Antworten der APIs liegen in `pipeline/cache/http/` (versioniert), OSM-Zwischenstände in
  `pipeline/cache/osm/` (nicht versioniert). Der erste Lauf liest den OSM-Auszug mehrfach (ca. 3 Minuten, bis
  2 GB RAM). Der Katalog lädt beim ersten Mal rund 1'800 Höhenprofile (ca. 10 Minuten). Danach dauert ein Lauf
  etwa 2 Minuten. `--no-catalog` beschränkt den Lauf auf die kuratierten Routen.

### Vegetationspaket für die 3D-Bäume (DECISIONS Nr. 90, 94)

Die Blöcke aller Routen (2'218, 191 MB, Stand 13.12.2026) liegen nicht im Repo und nicht im App-Paket. Sie werden ausserhalb
gebaut, in eine MBTiles-Datei gepackt und als Release-Asset veröffentlicht; die Desktop-App lädt die Datei einmal
in ihren Datenordner (`veg.mbtiles`, Einstellungen > Offline-Karte > „Bäume (Vegetationsdaten)“, oder beim ersten
Einschalten der Bäume).

```bash
# 4 Blöcke gleichzeitig, je 0,25 s Pause zwischen Anfragen: ≈ 35 min (einzeln ≈ 2 h);
# Antworten in pipeline/cache/veg (nicht versioniert, ≈ 2,2 GB); ein abgebrochener Lauf setzt fort
timeout 3h .venv/bin/python -m pipeline.vegetation --routes --workers 4 --out /tmp/veg
.venv/bin/python -m pipeline.vegetation --pack /tmp/wr-veg-routes-v2.mbtiles --out /tmp/veg
gh release create veg-v2 /tmp/wr-veg-routes-v2.mbtiles --title "Vegetationsdaten v2" \
  --notes "LFI © BAFU/WSL (opendata.swiss, Quellenangabe Pflicht), SWISSIMAGE © swisstopo"
```

Tag und Dateiname stehen in `src-tauri/src/veg.rs` (`VEG_URL`). Neue Version: `VEG_VERSION` in
`pipeline/vegetation.py` und Tag/Dateiname zusammen erhöhen. Ohne Veröffentlichung kann die Datei in der App über
„Datei wählen …“ übernommen werden. `data/veg` (Grindelwald, 3 MB) bleibt als Beispiel für Browser und Tests.

## Offline-Modus (Phase 6, optional)

Nicht umgesetzt; Begründung und möglicher Weg in `DECISIONS.md`. Ohne Netz zeigt die App Routen, Profile und
Details, aber keine Kartenkacheln.

## Projektstruktur

```
src/                Frontend (TypeScript, MapLibre GL)
  map/              Karte, Basiskarten, Routen-Layer
  ui/               Filter, Liste, Detail, Profil, Vergleich, Nutzerdaten
  logic/            reine Logik (Filter, Sortierung, LV95, GPX, Import/Export) – mit Tests
  state/            zentraler Zustand
  platform/         Weiche Browser / Desktop-App (Rust-Befehle, localStorage)
data/               Pipeline-Ausgabe (versioniert)
pipeline/           Python-Datenpipeline + Tests
src-tauri/          Desktop-App (Tauri 2): Befehle, Kachel-Schema
crates/wr-store/    lokale SQLite-Datenbanken (Cache, Kacheln, Nutzerdaten)
crates/wr-net/      Netzmodul: Cache-First, gedrosselt, Offline-Schalter
tests/              Vitest
```
