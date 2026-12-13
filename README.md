<p align="center">
  <img src="docs/brand/logo-1024.png" alt="Logo Wanderrouten Schweiz" width="120" />
</p>

<h1 align="center">Wanderrouten Schweiz</h1>

<p align="center">
  <strong>Taktische Karte zum Planen von Wanderungen und Skitouren in der Schweiz.</strong><br />
  3D-Relief, 998 Wanderrouten, eigener Routenplaner, Wandersimulator und Gipfelbuch – lokal, ohne Konto und ohne
  Tracking.
</p>

<p align="center">
  <strong>Deutsch</strong> · <a href="README.en.md">English</a> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/latest"><strong>Desktop-App herunterladen</strong></a>
  &nbsp;·&nbsp; macOS · Windows · Linux
</p>

![Übersicht: Berner Oberland in 3D mit Routen, Hütten und Bahnen](docs/screenshots/uebersicht.png)

> **Planungshilfe ohne Gewähr.** Gehzeiten, Schwierigkeit, Saison, Wetter- und Lawineninformationen sind
> Berechnungen, Schätzungen oder Daten Dritter. Vor Ort gelten die Signalisation und die Angaben der Behörden.
> Nutzung auf eigene Gefahr – Einzelheiten unter [Haftungsausschluss](#haftungsausschluss).

## Was die App ist

Wanderrouten Schweiz zeigt die Schweiz auf einer einzigen, ruhigen Karte, die für die Tourenplanung gemacht ist:
Relief und Gelände in 3D, das Wanderwegnetz nach Kategorie, Hütten, Haltestellen, Bergbahnen und im Winter
Pisten, Skitouren- und Schneeschuhrouten. Dazu kommen ein Katalog von Wanderrouten mit Höhenprofil und
Tagesplanung, ein Planer für eigene Routen und ein Simulator, mit dem sich eine Route vorab in Augenhöhe
ablaufen lässt. Die App läuft als Desktop-App (macOS, Windows, Linux) oder lokal im Browser.

## Funktionen

**Karte**

- 3D-Relief im echten Massstab (ohne Überhöhung), Fels, Geröll, Wald, Gletscher und Höhenlinien aus den
  swisstopo-Vektordaten; Jahreszeit der Landschaft passend zum gewählten Monat.
- Wanderwegnetz nach Kategorie (Wanderweg, Bergwanderweg, Alpinwanderweg) sowie nicht signalisierte Wege,
  abgestuft und per Klick mit Angaben aus OpenStreetMap.
- Hütten, Gasthäuser und Restaurants, Haltestellen mit allen Linien, Bergbahnen mit Stationen und Fahrzeit.
- Taktische Ebenen: Hangneigung über 30°, Steigung der Wege, Lawinenbulletin des SLF.
- Winter-Ebenen (automatisch von Dezember bis April): Pisten und Skigebiete, 3'452 Skitouren- und
  Schneeschuhrouten von swisstopo und SAC, Wildruhezonen und Wildschutzgebiete.
- Optional 3D-Bäume aus Daten des Landesforstinventars (ab Zoom 14; in der Desktop-App mit dem
  Vegetationspaket entlang aller Routen).

**Routen finden**

- 998 Wanderrouten mit Verlauf: kuratierte Empfehlungen, Routen des SchweizMobil-Netzes und benannte
  Wanderrouten aus OpenStreetMap.
- Filter nach Schwierigkeit (SAC-Skala), Länge, Gehzeit, Aufstieg, höchstem Punkt, Region, Saison,
  Highlights (Panorama, See, Gletschersicht, Wasserfall, Gipfel), Gratwanderung und ÖV am Start.
- „Start ab“ einem Bahnhof oder dem eigenen Standort mit Umkreis, dazu eine grobe Faustregel „mit Bus und Bahn
  in 30 min … 3 h“ (Luftlinie, kein Fahrplan).

**Route ansehen und den Tag planen**

- Höhenprofil mit Gratabschnitten sowie Bändern für Wegart und Steigung; Gehzeit-Marken auf der Karte.
- Hütten, Aussichtspunkte, Brunnen, Bahnen und Parkplätze entlang der Route.
- Tagesplaner: Wetter der nächsten Tage entlang der Route, ÖV-Verbindungen hin und zurück oder Fahrzeit mit
  dem Auto, Pausen, Abgleich mit dem Sonnenuntergang; Export als GPX und als Kalendereintrag.

**Eigene Route planen**

- Start, Ziel und Zwischenpunkte per Suche oder Klick; Abschnitte zu Fuss im Wanderwegnetz oder mit der Bahn;
  Rundweg oder gleicher Weg zurück; Varianten nach Gehzeit, Steilheit und Anbindung.
- Nicht signalisierte Wege sind nutzbar, werden aber deutlich als solche gekennzeichnet.

**Erleben und festhalten**

- Wandersimulator: eine Route automatisch in Augenhöhe ablaufen oder eine Figur absetzen und umherlaufen.
- Gipfelkreuze: auf einen Gipfel stellen und rundum schauen.
- Merkliste, „Mein Wanderjahr“ und ein eigenes Gipfelbuch mit Berglinie (Höhe und Datum je Gipfel).

**Lokal und offline**

- Routen, Wegnetz, Haltestellen, Bergbahnen und Hütten sind Teil der App. Kartenkacheln und Antworten von
  Diensten werden lokal gespeichert und zuerst von dort gelesen.
- Desktop-App: Offline-Karte der Schweiz vorladen (mit Grössenschätzung) und Offline-Modus ohne Anfragen
  nach aussen.

![Routenansicht: Hardergrat mit Gehzeit-Marken, Hütten und Kennzahlen](docs/screenshots/route.png)

## Installation

### Desktop-App

Die Installationsdateien liegen unter
[Releases](https://github.com/Agent4Forensic/wanderrouten-schweiz/releases). Nicht jede Version enthält Pakete
für alle Systeme; fehlt eines, liegt es bei einer früheren Version, oder die App lässt sich selbst bauen (siehe
unten). Die App ist nicht signiert; das Betriebssystem fragt deshalb beim ersten Start nach.

| System                | Installieren                                                                                                             | Entfernen                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| macOS                 | `.dmg` öffnen, App in „Programme“ ziehen; erster Start: Rechtsklick → „Öffnen“                                           | App aus „Programme“ in den Papierkorb ziehen                   |
| Windows               | `…_x64-setup.exe` (ohne Administratorrechte) oder `.msi`; bei SmartScreen „Weitere Informationen“ → „Trotzdem ausführen“ | Einstellungen → Apps → „Wanderrouten Schweiz“ → Deinstallieren |
| Linux (Debian/Ubuntu) | `sudo apt install ./Wanderrouten.Schweiz_<Version>_amd64.deb`                                                            | `sudo apt remove wanderrouten-schweiz`                         |
| Linux (andere)        | `.AppImage` ausführbar machen und starten                                                                                | Datei löschen                                                  |

Beim Entfernen bleiben die eigenen Daten (Merkliste, Wanderjahr, eigene Routen, gespeicherte Karten) erhalten.
Wer alles löschen will, löscht zusätzlich den Datenordner:

- macOS: `~/Library/Application Support/ch.wanderrouten.app` (dazu `~/Library/Caches/ch.wanderrouten.app` und
  `~/Library/WebKit/ch.wanderrouten.app`)
- Windows: `%APPDATA%\ch.wanderrouten.app` und `%LOCALAPPDATA%\ch.wanderrouten.app` (der Windows-Installer bietet
  das Löschen beim Deinstallieren an)
- Linux: `~/.local/share/ch.wanderrouten.app`

Wer die eigenen Daten behalten will, exportiert sie vorher unter „Meine Daten → Exportieren (JSON)“.

### Desktop-App selbst bauen

Voraussetzungen: Node.js 20.19+ oder 22.12+, Rust 1.92+ und die
[Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/) des Systems.

```bash
npm ci
npm run app:build   # Installer unter src-tauri/target/release/bundle/
```

### Web-Version lokal

```bash
npm ci
npm run dev                        # Entwicklungsserver, http://localhost:5173
npm run build && npm run preview   # statischer Build in dist/ und lokale Vorschau
```

`dist/` läuft auf jedem statischen Webserver. Ein direktes Öffnen von `dist/index.html` per `file://`
funktioniert nicht, weil der Browser dann Web-Worker und `fetch` blockiert.

## Datenschutz

- Kein Server der App, kein Konto, kein Tracking, keine Werbung, keine Analyse-Cookies.
- Merkliste, Wanderjahr, Gipfelbuch, eigene Routen, Bewertungen und das Zuhause bleiben auf dem Gerät: im
  Browser im lokalen Speicher, in der Desktop-App in einer SQLite-Datei im Datenordner. Export und Import als
  JSON unter „Meine Daten“.
- Anfragen nach aussen gehen nur an die Dienste in der Tabelle unten (Kartenkacheln, Wetter, Fahrplan,
  Fahrzeit mit dem Auto, Lawinenbulletin, Fotos) und, in der Desktop-App auf Wunsch, an GitHub für das
  Vegetationspaket. Diese Dienste sehen dabei wie bei jedem Webseitenaufruf die IP-Adresse und den abgefragten
  Ort bzw. Kartenausschnitt; Koordinaten werden, wo möglich, gerundet. Antworten werden lokal zwischengespeichert.
- Die Desktop-App zeigt unter „Einstellungen“ alle Anfragen nach aussen der letzten Tage und hat einen
  Offline-Modus.

## Datenquellen und Namensnennung

Die App verwendet offene Daten. Massgebend sind die Bedingungen der jeweiligen Anbieter; die vollständige Liste
mit Datensätzen, Lizenzen und Abrufdaten steht in [DATA_SOURCES.md](DATA_SOURCES.md).

| Quelle                                            | Verwendung                                                                                                                     | Lizenz / Namensnennung                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Bundesamt für Landestopografie swisstopo          | Basiskarte und Relief (Vektorkacheln), swissTLM3D, swissNAMES3D, swissALTI3D/DHM25, SWISSIMAGE, Hangneigung, swissBOUNDARIES3D | Offene Behördendaten (OGD), „© swisstopo“                                                                                      |
| swisstopo und SAC                                 | Skitouren- und Schneeschuhrouten                                                                                               | Opendata BY, „© swisstopo, SAC“                                                                                                |
| OpenStreetMap (Auszug von Geofabrik)              | Routen, Wege, Hütten und Restaurants, Bergbahnen, Pisten, Parkplätze, Gipfel                                                   | ODbL 1.0, „© OpenStreetMap-Mitwirkende“; abgeleitete Daten unter `data/` ebenfalls ODbL                                        |
| Mapzen Terrain Tiles (AWS Open Data)              | Höhenmodell für das 3D-Relief                                                                                                  | gemäss [Tilezen-Attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), „Relief: Mapzen Terrain Tiles“ |
| Landesforstinventar LFI (BAFU/WSL)                | Waldmischungsgrad und Vegetationshöhe für die 3D-Bäume                                                                         | opendata.swiss, Quellenangabe, „Bäume: LFI (BAFU/WSL)“                                                                         |
| Kantone und BAFU                                  | Wildruhezonen und Wildschutzgebiete (Kartenebene)                                                                              | „Kt. [BAFU]“ bzw. „BAFU“                                                                                                       |
| opentransportdata.swiss                           | Haltestellen und Linien (Fahrplan GTFS)                                                                                        | Nutzungsbedingungen opentransportdata.swiss, Bezugsort genannt                                                                 |
| Bundesamt für Verkehr BAV                         | öV-Haltestellen (Abgleich der Bergbahnen)                                                                                      | „öV-Haltestellen Bundesamt für Verkehr BAV“                                                                                    |
| transport.opendata.ch                             | Verbindungen und Abfahrten                                                                                                     | „Fahrplan: transport.opendata.ch“                                                                                              |
| Open-Meteo (Modelle von MeteoSchweiz)             | Wetter entlang der Route                                                                                                       | CC BY 4.0, „Weather data by Open-Meteo.com“                                                                                    |
| WSL-Institut für Schnee- und Lawinenforschung SLF | Lawinenbulletin als Kartenebene                                                                                                | CC BY 4.0, Quelle mit Link auf slf.ch                                                                                          |
| OSRM auf dem Server von FOSSGIS e.V.              | Fahrzeit mit dem Auto                                                                                                          | „OSRM/FOSSGIS, Daten © OpenStreetMap-Mitwirkende“                                                                              |
| Wikimedia Commons, Wikidata                       | Fotos zu Routen und Gipfeln                                                                                                    | je Foto eigene Lizenz (CC0, Public Domain, CC BY, CC BY-SA) mit Urheber; Wikidata CC0                                          |

Die Gehzeit folgt der Wanderzeit-Formel, die SchweizMobil und die Schweizer Wanderwege veröffentlichen
(Koeffizienten aus dem Code von geoadmin/web-mapviewer, BSD-3-Clause). Die Lizenzen der mitgelieferten
Programmbibliotheken stehen in der App unter „Über diese App“.

**Unabhängigkeit:** Wanderrouten Schweiz ist ein unabhängiges, privates Projekt. Es ist nicht verbunden mit
swisstopo, SchweizMobil, Schweizer Wanderwege, dem SAC, der SBB, dem SLF, MeteoSchweiz, OpenStreetMap oder
anderen hier genannten Stellen; diese haben die App weder geprüft noch empfohlen. Ihre Namen stehen nur als
Quellenangabe.

## Haftungsausschluss

Wanderrouten Schweiz ist eine Planungshilfe ohne Gewähr. Sie ersetzt weder die eigene Beurteilung vor und
während der Tour noch Auskünfte von Behörden und Fachstellen.

- **Berechnet oder geschätzt:** Gehzeit, Auf- und Abstieg, Schwierigkeit, Saison, Familientauglichkeit,
  Grat-Anteil, Untergrund, Pausen, Reisezeiten und die 3D-Darstellung sind Näherungen nach Faustregeln und
  Modellen, keine Messungen.
- **Daten Dritter:** Wege, Hütten, Bahnen, Fahrplan, Öffnungszeiten, Wetter, Lawinenbulletin und Fotos stammen
  von Dritten. Sie können falsch, unvollständig oder veraltet sein, und die App zeigt sie vereinfacht.
- **Vor Ort gilt:** die Signalisation im Gelände, Sperrungen und Weisungen der Behörden, die Regeln in
  Wildruhezonen sowie die aktuellen Angaben der Originalquellen – insbesondere das Lawinenbulletin des
  [SLF](https://www.slf.ch/), die Warnungen von [MeteoSchweiz](https://www.meteoschweiz.admin.ch/) und der
  Fahrplan der Transportunternehmen.

Vor jeder Tour selbst prüfen: Wegzustand, Wetter, Lawinenlage, Fahrplan, Ausrüstung und die eigenen
Fähigkeiten. Die Nutzung erfolgt auf eigene Gefahr und in eigener Verantwortung. Soweit gesetzlich zulässig, ist
jede Haftung ausgeschlossen; massgebend ist [LICENSE.md](LICENSE.md), Abschnitt 4.

## Stand

Version 0.7.0, in Arbeit. Offene Punkte und bekannte Grenzen stehen in [TODO.md](TODO.md), Entscheidungen und
Annahmen in [DECISIONS.md](DECISIONS.md).

## Entwicklung

Vite und TypeScript ohne Framework, MapLibre GL JS für die Karte, Tauri 2 mit einem Rust-Kern (eigene
SQLite-Datenbanken, Netzmodul mit Cache-First) für die Desktop-App und eine Python-Pipeline, die die Daten unter
`data/` erzeugt. Geprüft wird lokal mit `npx tsc --noEmit`, `npm test` (Vitest, 744 Tests), `npm run lint`
(ESLint und Prettier), `.venv/bin/pytest` (283 Tests) sowie `cargo test` und `cargo clippy`.

Aufbau, Befehle und Pipeline: [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md).

## Lizenz

© 2026 Jan (GitHub: Agent4Forensic). Alle Rechte vorbehalten. Ein privates, nicht kommerzielles Projekt: Ansehen
und die private Nutzung der App sind erlaubt, alles Weitere nur mit Zustimmung. Daten und Bibliotheken Dritter
behalten ihre eigenen Lizenzen. Massgebend sind allein die Bedingungen in [LICENSE.md](LICENSE.md).
