# Offene Punkte

Stand: 2026-12-12. Erledigtes steht in DECISIONS.md und in der Git-Historie.

## In Arbeit

- [ ] **Wanderwegnetz-Abgleich** (Hilfsagent, Pipeline): jede Route mit dem signalisierten Wanderwegnetz von
      swisstopo (swissTLM3D) abgleichen, Anteil „auf signalisiertem Wanderweg“, Zickzack-Routen nur über echte Wege
      neu führen, Ergebnisse lokal zwischenspeichern. Danach: Anzeige in der App, DECISIONS Nr. 64, prüfen, dass
      die Downloads den Server schonen.
- [ ] **Mein Wanderjahr** (Hilfsagent): gelaufene Routen mit Datum (auch mehrfach), Statistik nach Jahr und
      Monat, „Wo war ich schon?“, Meilensteine, Export/Import. Danach: prüfen, DECISIONS Nr. 65, committen.
- [ ] **Flüssiges Nachladen**, Messung offen:
  - [x] 3D-Gelände wurde bei jedem Zoomschritt neu aufgebaut (`setTerrain`); Überhöhung wird jetzt direkt geändert
  - [x] Höhendaten nur bis Zoom 14 (feiner bringt für die Schweiz keine echten Details, nur Downloads)
  - [x] ganze Schweiz einmal lokal: Höhen und Karte bis Zoom 12, Relief bis 11
  - [x] Schriften, Symbole und Kachel-Index ebenfalls aus dem lokalen Speicher
  - [ ] Lokaler Speicher verfehlte beim zweiten Besuch Höhenkacheln (gespeicherter „Vary“-Kopf); Korrektur
        drin, Messung läuft
  - [ ] Nachmessen: zweiter Besuch ohne externe Anfragen, ruckelfreies Zoomen im echten Browser
- [ ] **Vegetation beim Nahzoom** (ab Zoom 14 auf „Karte“: Wald und Gebüsch als Baumkronen-Textur auf echten
      Flächen von swisstopo) – gebaut, noch committen und in DECISIONS eintragen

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
