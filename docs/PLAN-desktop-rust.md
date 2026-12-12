# Plan: Rust-Desktop-App mit eigener Datenbank

Stand: 2026-12-12 · Phasen 0–3 umgesetzt (DECISIONS Nr. 69), Phasen 4–6 offen

## Ziel

Die Desktop-App holt alles zuerst aus einer lokalen Datenbank und fragt externe Dienste nur, wenn lokal nichts
Gültiges vorliegt: geringer externer Fussabdruck, schnell, auch offline nutzbar. Nutzerdaten (Listen, Wanderjahr)
liegen sicher in einer echten Datenbank statt im Browser-Speicher.

## Grundentscheidung

**Tauri 2 bleibt; der Rust-Teil wird zum Kern.** Die Oberfläche (TypeScript, MapLibre 3D) bleibt, weil es in Rust
keine gleichwertige 3D-Kartenbibliothek gibt; ein Neubau in egui/iced würde das 3D-Gelände verlieren. Neu
übernimmt Rust alles, was Daten, Speicher und Netz betrifft:

| Aufgabe | heute (Browser) | neu (Rust) |
| --- | --- | --- |
| Kartenkacheln | Cache Storage im WebView | MBTiles-Datei (SQLite), eigenes URL-Schema |
| Wetter, Fahrplan, Autoroute | IndexedDB „wr-api“ | Tabelle `api_cache` in SQLite |
| Merkliste, Wanderjahr | localStorage | Tabellen in SQLite, mit Sicherungen |
| Routen | JSON-Dateien | weiter JSON; später `routes.sqlite` aus der Pipeline |
| Anfragen nach aussen | `fetch` im WebView | ein Rust-Netzmodul mit Drosselung pro Server |

Die Web-Version bleibt lauffähig (gleiche Oberfläche, Browser-Speicher wie heute). Eine kleine Schnittstelle
im Frontend (`src/platform/`) entscheidet: in Tauri → Rust-Befehle, im Browser → heutiger Weg.

## Datenbank

**SQLite** über `rusqlite` (gebündelt, keine Systemabhängigkeit): eine Datei, transaktionssicher, mit WAL schnell
bei gleichzeitigem Lesen und Schreiben, bewährt für Kartendaten (MBTiles ist SQLite). Kein Server-DBMS nötig.

Drei Dateien im App-Datenordner (z. B. `~/.local/share/ch.wanderrouten/`), getrennt nach Wert und Grösse:

1. **`user.db`** – wertvoll, klein, wird gesichert
   - `list_entry(route_id, list, added_at)` – Merkliste, „Will ich noch“
   - `hike(id, route_id, date, note, rating, with_whom, duration_h, created_at, updated_at)` – Wanderjahr
   - `setting(key, value)`; `schema_version` über `rusqlite_migration`
   - Sicherung: täglich `VACUUM INTO backups/user-YYYY-MM-DD.db`, die letzten 14 bleiben
2. **`cache.db`** – ersetzbar
   - `api_cache(key PRIMARY KEY, host, fetched_at, ttl_s, etag, last_modified, status, body BLOB)`
   - `net_log(day, host, requests, bytes)` – zeigt in den Einstellungen, wie viel nach aussen ging
3. **`tiles.mbtiles`** – gross, ersetzbar, MBTiles-Aufbau
   - `tiles(source, z, x, y, data BLOB, fetched_at, etag)`, Primärschlüssel `(source, z, x, y)`
   - Obergrenze einstellbar (Standard 2 GB), älteste Kacheln ausserhalb der Schweiz zuerst entfernen

Schreiben läuft über einen einzigen Schreib-Thread (Kanal), Lesen über einen kleinen Verbindungs-Pool:
keine Sperrkonflikte, die Oberfläche wartet nie auf Schreibvorgänge.

## Netz: höflich und sparsam

Ein Modul `net` ist der einzige Weg nach aussen:

- **Cache-First** mit Gültigkeit je Dienst (Wetter 1 h, Fahrplan 12 h, Autoroute 30 Tage, Kacheln 90 Tage).
  Abgelaufen → bedingte Anfrage (`If-None-Match`/`If-Modified-Since`); „304 Not Modified“ kostet fast nichts.
- **Drosselung pro Server** (`governor`): FOSSGIS 1/s, transport.opendata.ch und geo.admin begrenzt, höchstens
  4 gleichzeitige Kachel-Downloads; identische Anfragen werden zusammengelegt.
- **Echter User-Agent** (`wanderrouten-schweiz/<Version> (+github.com/Agent4Forensic/wanderrouten-schweiz)`): Das
  verlangen die FOSSGIS-Bedingungen, und im Browser lässt er sich nicht setzen.
- Fehler → Rückfall auf die gespeicherte Antwort; wiederholte Fehler → exponentielles Warten, kein Hämmern.
- **Offline-Schalter**: gar keine Anfragen, nur Lokales.

## Kacheln

- Tauri-URL-Schema `wrtile://<quelle>/{z}/{x}/{y}` (`register_asynchronous_uri_scheme_protocol`): MapLibre lädt
  wie bisher, Rust antwortet aus `tiles.mbtiles` oder holt einmal nach.
- Vorladen in Rust als Hintergrundaufgabe mit Fortschritt (Tauri-Events), pausiert, solange die Karte bewegt wird
  (das Frontend meldet „bewegt / ruhig“).
- **Offline-Paket Schweiz**: Die Pipeline baut einmal `ch-basis.mbtiles` (Höhen und Karte bis Zoom 12, Relief bis
  11). Es wird als Release-Datei angeboten und mit einem einzigen Download übernommen, statt dass jede Installation
  Tausende Einzelkacheln bei swisstopo und AWS abruft. Grösse und Lizenzfragen (swisstopo OGD, Mapzen/AWS Terrain
  Tiles: Weitergabe mit Quellenangabe) vor dem Bau prüfen.

## Rust-Befehle (Auswahl)

`weather(lat, lon, elev)` · `connections(from, to, date, time, arrival)` · `nearest_station(lat, lon)` ·
`drive(from, to)` · `lists_get/lists_set` · `hike_add/hike_update/hike_delete/hikes_all` ·
`export_user_data/import_user_data` (gleiches JSON wie heute) · `tiles_stats/tiles_clear` ·
`offline_pack_install` · `net_stats` · `set_offline(bool)`

## Umzug bestehender Daten

Beim ersten Start der neuen Version gibt das Frontend den heutigen localStorage-Inhalt (Listen, Wanderjahr) an
Rust; Rust importiert ihn in einer Transaktion, prüft die Anzahl und setzt erst dann „umgezogen“. Der alte Inhalt
bleibt als Rückfall eine Version lang erhalten. Kacheln und API-Antworten aus dem Browser-Speicher werden nicht
übernommen; sie werden neu geladen bzw. kommen aus dem Offline-Paket.

## Schritte

| Phase | Inhalt | Ergebnis / Prüfung |
| --- | --- | --- |
| 0 | Cargo-Workspace: `crates/wr-store`, `crates/wr-net`, `src-tauri`; Migrationen, Logging, App-Datenordner | `cargo test`, `clippy` grün |
| 1 | Netzmodul und `api_cache`; Wetter, Fahrplan, Autoroute als Befehle; Frontend-Schnittstelle `src/platform/` | zweiter Aufruf ohne Netz (Test mit Mock-Server) |
| 2 | Kachel-Schema und MBTiles, Vorladen in Rust, Speicher-Anzeige und Löschen in den Einstellungen | zweiter Kartenbesuch ohne externe Anfrage |
| 3 | Nutzerdaten in `user.db`, Umzug aus localStorage, Sicherungen, Export/Import | Umzugstest mit echten Altdaten |
| 4 | Offline-Paket bauen (Pipeline), als Release-Datei, Installation in der App | App offline startbar, Karte bis Zoom 12 |
| 5 | Optional: `routes.sqlite` mit R-Tree und Volltextsuche aus der Pipeline | Suche und Filter gleich schnell oder schneller |
| 6 | CI: `cargo test/clippy` für alle drei Systeme, Release-Bau, Grössencheck | Release für macOS, Windows, Linux |

Phasen 1–3 sind der Kern; jede ist einzeln nutzbar und wird einzeln committet.

## Bibliotheken

`rusqlite` (bundled) · `rusqlite_migration` · `reqwest` (rustls) · `tokio` · `governor` · `serde`/`serde_json` ·
`tracing` · `thiserror` · Tests: `tempfile`, `wiremock`. Alles MIT/Apache, keine Telemetrie.

## Offene Entscheidungen für Jan

1. Web-Version weiter pflegen (empfohlen: ja, gleiche Oberfläche) oder nur noch Desktop?
2. Offline-Paket als Release-Datei anbieten (empfohlen) – vorher Grösse und Lizenz prüfen?
3. Speichergrenze für Kacheln: Standard 2 GB, einstellbar?
