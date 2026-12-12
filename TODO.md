# Offene Punkte

Stand: 2026-12-12. Erledigtes steht in DECISIONS.md und in der Git-Historie.

## In Arbeit

- [x] **Wanderwegnetz-Abgleich** (DECISIONS Nr. 64): Anteil je Route in der App, 73 Routen neu geführt
- [x] **Mein Wanderjahr** (DECISIONS Nr. 65)
- [x] **Aufs Handy**: QR/Link für Apple Karten und Google Maps, GPX teilen (DECISIONS Nr. 68)
- [ ] **Flüssiges Nachladen**, Messung offen:
  - [x] 3D-Gelände wurde bei jedem Zoomschritt neu aufgebaut (`setTerrain`); Überhöhung wird jetzt direkt geändert
  - [x] Höhendaten nur bis Zoom 14 (feiner bringt für die Schweiz keine echten Details, nur Downloads)
  - [x] ganze Schweiz einmal lokal: Höhen und Karte bis Zoom 12, Relief bis 11
  - [x] Schriften, Symbole und Kachel-Index ebenfalls aus dem lokalen Speicher
  - [x] Zweiter Besuch: sichtbare Ansicht komplett lokal (gemessen); offen nur das einmalige Hintergrund-Laden
  - [ ] Ruckelfreies Zoomen im echten Browser bestätigen (Jan)
- [x] Vegetation als 2D-Textur ausprobiert und verworfen (DECISIONS Nr. 67)

## Neue Funktionen (Wunsch Jan, 2026-12-12)

- [ ] **Eigene Route planen – einfach und exakt**
  - Ziel suchen (z. B. Gipfelkreuz, Hütte, See, Haltestelle) oder auf die Karte klicken → Weg vom Startpunkt dorthin
    erscheint sofort.
  - Danach eine Wahl: „Gleicher Weg zurück“ oder „Anderer Endpunkt“ (Klick auf die Karte, bestätigen).
  - Klar definierter Start (A) und Endpunkt (B); Hin- und Rückweg auf gleicher Strecke nur einmal gezeichnet, in
    der Liste links einmal aufgeführt.
  - Weg nur über echte, signalisierte Wanderwege (swissTLM3D-Wegnetz aus dem laufenden Abgleich), nie geraten;
    Gehzeit nach Schweizer Formel. Ziele aus echten Daten (swissNAMES3D, OSM `summit:cross`).
  - Ohne Wartezeit: Wegnetz der Schweiz als kompakte Datei lokal, Wegsuche (A*) lokal – im Browser per WebAssembly
    bzw. in der Desktop-App in Rust. Grösse des Wegnetzes vorher messen.
  - Eigene Routen speichern, aufs Handy schicken, im Wanderjahr eintragen.
- [ ] **Mein Zuhause (Hub)** einmal festlegen (Adresse, Ort oder Haltestelle); danach zeigt jede Route ohne
      Filter: Luftlinie, Fahrzeit mit dem Auto, Reisezeit mit Bus und Bahn.
  - Auto: einmal für alle ~1000 Startpunkte berechnen (OSRM-Tabellenabfrage in wenigen Paketen, gedrosselt) und
    dauerhaft lokal speichern; neu nur bei neuem Zuhause.
  - ÖV: lokal aus dem offiziellen Fahrplan (GTFS von opentransportdata.swiss) mit eigener Verbindungssuche
    (RAPTOR) – alle Routen auf einmal, ohne eine Anfrage pro Route. Desktop in Rust; in der Web-Version Werte
    vorberechnet oder nur für die geöffnete Route über transport.opendata.ch (Cache-First).
  - Anzeige in Liste, Karten-Popup und Detail; Werte als „typische Reisezeit (Werktag morgens)“ beschriftet.
  - Berechnung im Hintergrund (Worker bzw. Rust-Thread), die Oberfläche wartet nie.
- [x] **Höhenprofil: Hin- und Rückweg farblich trennen** – bei Routen mit Umkehrpunkt (B) den Rückweg in einer
      zweiten Farbe, Gipfel/Umkehrpunkt im Profil markiert; so sieht man, was nach der Spitze noch kommt. Gilt
      auch für eigene Routen.

- [x] **Saison-Filter** sichtbar als Monatsleiste wie in der Liste, startet immer mit dem aktuellen Monat
- [x] **Clevere Anreise mit dem Auto** (Tagesplaner, DECISIONS Nr. 71): Bei Streckenwanderungen Varianten vergleichen –
      „Am Start parken, mit ÖV vom Ziel zurück“ vs. „Am Ziel parken, mit ÖV zum Start fahren“; dazu die Laufrichtung
      wählen (oben starten und bergab laufen, wenn das entspannter ist, z. B. mit Bergbahn hinauf). Parkplätze an
      Start und Ziel (OSM), echte Fahrplan- und Fahrzeiten; Empfehlung mit Begründung (weniger Aufstieg, kürzere
      Gesamtzeit, letzte Verbindung zurück).
- [ ] **Routen sauber zeichnen** (Agent startet, sobald ein Rechenplatz frei ist). Gemessen 2026-12-12:
  - Die Übersichtslinien (`data/tracks-overview.geojson`) sind stark vereinfacht: bei 991 von 998 Routen
    Einzelstücke über 300 m, bis 2,6 km – das sind die geraden Kanten beim Reinzoomen.
  - 101 Routen liegen zu über 80 % auf anderen Katalogrouten (Etappe und Gesamtroute, Relation und geroutete
    Variante, z. B. Hardergrat / Brienzergratweg); leicht versetzt gezeichnet wirkt das doppelt.
  - Lösung: Übersicht in Zoomstufen (grob für weit draussen, fein ab Zoom ~10); gemeinsam genutzte Wegstücke nur
    einmal zeichnen, auf das offizielle Wegnetz (swissTLM3D) eingerastet; Klick auf ein Stück zeigt alle Routen
    darauf; die gewählte Route bleibt hervorgehoben von A nach B.

## Vor dem nächsten Release (v0.6.0)

- [ ] Tests, Lint, Build komplett grün; Tauri-App lokal starten und durchklicken
- [ ] Screenshots für das README (`docs/screenshots/uebersicht.png`, `route.png`)
- [ ] Version 0.6.0 in package.json, tauri.conf.json, Cargo.toml/Cargo.lock
- [ ] DECISIONS: Kartenbedienung (Nr. 58 aktualisieren), Zoom-Relief, Seitenleiste, Kachel-Speicher, Planer,
      ÖV-Radius, Saison, Highlights, Vegetation
- [ ] Push auf github.com/Agent4Forensic/wanderrouten-schweiz, Tag v0.6.0, Release-Bau für macOS, Windows,
      Linux beobachten
- [ ] Nutzungsbedingungen FOSSGIS-Routing (Autoroute) vollständig lesen (Jan):
      https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/

## Danach

- [ ] **Rust-Desktop-App mit eigener Datenbank** – Plan in [docs/PLAN-desktop-rust.md](docs/PLAN-desktop-rust.md)
- [ ] Taktische Ansicht (Hangneigung über 30°, Lawinenbulletin SLF, Sperrungen) – Recherche in
      docs/research/taktische-karte.md
- [ ] Fussweg Haltestelle → Startpunkt im Tagesplaner (heute nicht eingerechnet)
- [ ] Öffnungszeiten von Hütten und Restaurants (heute nicht geprüft)
- [ ] Desktop-App: GPX-Download und „Link öffnen“ im Tauri-Fenster prüfen (WebViews ignorieren `download` bzw.
      neue Fenster) – bei Bedarf Tauri-Plugins `dialog`/`opener` (im Rust-Plan, Phase 1)
- [ ] „Aufs Handy“: Tagesplan als Kalendereintrag (.ics) mit Abfahrt, Gleis und Rückfahrt
- [ ] Echte 3D-Vegetation nur mit 3D-Daten prüfen (z. B. swisstopo 3D-Tiles) – 2D-Textur wurde verworfen
- [ ] Fotorealistische Nahansicht: Luftbild auf dem Gelände bei Nahzoom als Standard? (Entscheid Jan)
