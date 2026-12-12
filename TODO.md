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
- [ ] **Klick auf einen Gipfel → alle sinnvollen Aufstiege** (an den Planer-Agenten übergeben)
  - Klick auf Gipfelkreuz, Hütte, Pass oder See: lokal alle sinnvollen Wege hinauf berechnen, von echten
    Ausgangspunkten (Haltestellen, Parkplätze, Bergstationen von Seilbahnen). 3–6 verschiedene Varianten, keine
    Beinahe-Doppel.
  - Je Variante: Start und Zugang, Gehzeit, Distanz, Aufstieg, schwierigste Wegkategorie, Anteil signalisiert,
    steilster Abschnitt. Sortierung mit offen genannter Regel; bei Alpinwanderwegen klare Warnung.
  - Variante wählen, dann Abstieg (gleicher Weg oder andere Variante), fertig planen, unter „Meine Routen“
    speichern.
  - Nur offene Daten (swisstopo, OSM, Fahrplan). Keine Komoot- oder Strava-Tracks: deren Nutzungsbedingungen
    erlauben das nicht. Beliebtheit höchstens aus OSM-Routenrelationen, so beschriftet.
- [ ] **Fotos zu Routen und Gipfeln**
  - Zu jeder Route Bilder der besonderen Stellen (Gipfel, Seen, Hütten, Aussichtspunkte, Wasserfälle) entlang des
    Wegs, im Detail als kleine Galerie mit Position auf der Karte.
  - Klick auf ein Gipfelkreuz oder einen anderen Punkt: leichtes Overlay mit dem schönsten passenden Foto, Name,
    Höhe und Fotograf/Lizenz.
  - Nur Bilder mit offener Lizenz und Quellenangabe: Wikimedia Commons (Geo-Suche), Wikidata-Bild (P18) von Gipfel
    und Hütte, Mapillary (CC BY-SA, braucht eine kostenlose Client-ID), Flickr nur mit CC-Lizenz. Keine Bilder von
    Komoot, Google oder Instagram (nicht erlaubt).
  - Cache-First: Bild-Verweise einmal je Ort abfragen und lokal speichern, Vorschaubilder lokal zwischenspeichern,
    Abfragen gedrosselt; ohne Treffer „kein freies Foto gefunden“.
  - Passt das Foto zum Punkt? Nur Bilder mit Koordinaten nahe am Punkt (z. B. ≤ 300 m) oder direkt am
    Wikidata-Objekt verknüpft, so beschriftet.
- [ ] **„Hinspringen und umschauen“**: Knopf im Overlay fliegt mit der 3D-Kamera auf den Punkt (Augenhöhe
      über dem Gelände) und dreht langsam rundum. Dazu die sichtbaren Gipfel mit Namen (Panorama aus dem
      Höhenmodell und swissNAMES3D), um vorab zu sehen, was man oben sieht.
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

## Eine Karte, realistisch und taktisch (Vision Jan, 2026-12-12)

Ziel: nur noch **eine** Karte. Sie bildet die Schweiz in 3D so realistisch wie möglich nach, **ohne
Satellitenbilder**, und zeigt alles taktisch Wichtige klar und ohne Überladung. Grundlage für weitere Zwecke.

- [ ] **Eine taktische Karte statt drei Kartenarten**
  - Die wichtigen Inhalte der Wanderkarte übernehmen, aber ruhig gestaltet: Wegkategorien (Wanderweg,
    Bergwanderweg, Alpinwanderweg), Hütten, Wegweiser-Standorte, Fels, Geröll, Gletscher, Gewässer, Höhenlinien,
    Gipfel, Pässe, Haltestellen.
  - Quellen sind Vektordaten (swissTLM3D, swisstopo-Vektorkacheln, swissNAMES3D). Die Wanderkarte als Rasterbild
    wird nicht nachgezeichnet. Das Luftbild dient höchstens zur Prüfung; daraus Wege abzuleiten wäre geraten.
  - Danach den Umschalter Karte / Wanderkarte / Luftbild entfernen.
  - Die Taktik-Ebenen aus `docs/research/taktische-karte.md` übernehmen: Hangneigung über 30°, SLF-Lawinenbulletin,
    Sperrungen.
- [ ] **Fotorealistische Berge und Landschaft ohne Luftbild**
  - Gelände: prozedurale Einfärbung aus echten Daten statt Foto. Höhenmodell, Hangneigung, Ausrichtung und
    Bodenbedeckung (Wald, Wiese, Fels, Geröll, Gletscher, Wasser) mit Texturen, Licht und Schatten nach
    Sonnenstand, dazu Dunst und Himmel.
  - Feineres Höhenmodell prüfen (swissALTI3D, 0,5–2 m) statt der globalen Höhendaten bis Zoom 14.
  - Wanderrouten gehören dazu: als Pfad im Gelände dargestellt, nicht als flacher Strich.
- [ ] **Vegetation in echtem 3D**
  - Bäume und Büsche als 3D-Objekte, korrekt auf dem Gelände stehend, mit stabiler Grösse beim Zoomen.
  - Standorte und Höhen aus echten Daten, z. B. aus dem Vegetationshöhenmodell (LFI/WSL) oder aus
    Einzelbaum-Daten von swisstopo, falls verfügbar; Verfügbarkeit und Lizenz prüfen.
  - Technik prüfen: eigene WebGL-Ebene mit Instancing oder deck.gl in MapLibre. Nur umsetzen, wenn es beim Zoomen
    ruhig bleibt; sonst lieber gar keine Vegetation.
- [ ] **Seilbahnen und Bahnen zum Berg**
  - Luftseilbahnen, Gondeln, Sessellifte, Standseilbahnen und Zahnradbahnen als 3D-Linien mit Masten und
    Stationen, auf echter Lage (swissTLM3D „übrige Bahnen“, OSM `aerialway`/`railway=funicular|rack`).
  - Zeigen, welche Bahnen zu oder von einer Wanderroute führen.
- [ ] **Infos zu Bahnen per Klick**
  - Klick auf Seilbahn, Bergbahn oder Station öffnet ein Info-Fenster: Name, Art, Betreiber, Tal- und
    Bergstation, Höhen, Fahrzeit falls bekannt, Website und Fahrplan.
  - Quellen: OSM-Tags, Haltestellenliste und Fahrplan (opentransportdata.swiss, transport.opendata.ch).
  - Saison- und Betriebszeiten nur anzeigen, wenn die Quelle sie liefert, sonst „ungeprüft“.
- [ ] **Routen exakt auf die Wege der Karte legen** (Parser für alle hinterlegten Routen)
  - Jede Route wird an die Weg-Geometrie der Karte gebunden: swissTLM3D-Wanderwege und die Wege der swisstopo-
    Vektorkacheln. Die Linie liegt dann genau auf dem gezeichneten Pfad statt daneben.
  - Die Darstellung folgt der Wegart: Pfad gestrichelt, Fahrweg durchgezogen, Wegkategorie farblich.
  - Abschnitte ohne passenden Weg werden markiert, nie geraten.
  - Hängt zusammen mit „Routen sauber zeichnen“; Ergebnis lokal speichern, nur einmal rechnen.
- [ ] **Zoomen ohne Ruckeln, mit Rust wo es hilft**
  - Messen, wo es hakt: Bildaufbau im WebView, Kacheln laden oder dekodieren, Gelände.
  - Rust: Kacheln lokal aus MBTiles/PMTiles in Mikrosekunden liefern, Höhen- und Vektorkacheln vorab bauen
    (Zoomstufen, Vereinfachung, Gelände-Netze), alles vorladen, was beim Zoomen gebraucht wird.
  - Gezeichnet wird weiter mit WebGL im WebView. Rust beschleunigt Daten und Vorbereitung, nicht das Zeichnen
    selbst; das muss realistisch bleiben.
- [ ] **Rust und Datenbank so wirksam wie möglich**
  - Siehe `docs/PLAN-desktop-rust.md`: SQLite (WAL, vorbereitete Abfragen, R-Tree, FTS5) für Nutzerdaten und
    Zwischenspeicher; MBTiles/PMTiles für Kacheln.
  - Routing-Graph und Fahrplan (GTFS/RAPTOR) als kompakte, speichergemappte Dateien.
  - Schwere Rechnungen in Rust-Threads, die Oberfläche wartet nie.
- [ ] **Nach dem Rust-Umbau**: Browser-Entwicklungsserver beenden und die Desktop-App (`tauri dev`) starten, damit
      Jan den Stand dort sieht.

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

- [ ] **Rust-Desktop-App mit eigener Datenbank** – Plan in [docs/PLAN-desktop-rust.md](docs/PLAN-desktop-rust.md),
      Stand in DECISIONS Nr. 69
  - [x] Phase 0: Cargo-Workspace (`crates/wr-store`, `crates/wr-net`, `src-tauri`), SQLite mit WAL, Migrationen
  - [x] Phase 1: Netzmodul und `api_cache` (Cache-First, 304, Drosselung, Offline-Schalter), `src/platform/`
  - [x] Phase 2: Kacheln in `tiles.mbtiles` über `wrtile://`, Obergrenze 2 GB
  - [x] Phase 3: Nutzerdaten in `user.db`, Umzug aus localStorage, tägliche Sicherung, Export/Import
  - [ ] App mit echten Altdaten starten: Umzug, Karte offline beim zweiten Besuch (Jan, Linux/macOS/Windows)
  - [ ] Einstellungen: Speicher-Anzeige, „Kacheln löschen“, Offline-Schalter, Anfragen nach aussen (`net_status`)
  - [ ] Vorladen in Rust mit Fortschritt (heute TypeScript über das Schema)
  - [ ] Phase 4–6: Offline-Paket Schweiz, `routes.sqlite`, CI mit `cargo test/clippy` auf allen drei Systemen
- [ ] Taktische Ansicht (Hangneigung über 30°, Lawinenbulletin SLF, Sperrungen) – Recherche in
      docs/research/taktische-karte.md
- [ ] Fussweg Haltestelle → Startpunkt im Tagesplaner (heute nicht eingerechnet)
- [ ] Öffnungszeiten von Hütten und Restaurants (heute nicht geprüft)
- [ ] Desktop-App: GPX-Download und „Link öffnen“ im Tauri-Fenster prüfen (WebViews ignorieren `download` bzw.
      neue Fenster) – bei Bedarf Tauri-Plugins `dialog`/`opener` (im Rust-Plan, Phase 1)
- [ ] „Aufs Handy“: Tagesplan als Kalendereintrag (.ics) mit Abfahrt, Gleis und Rückfahrt
- [ ] Echte 3D-Vegetation nur mit 3D-Daten prüfen (z. B. swisstopo 3D-Tiles) – 2D-Textur wurde verworfen
- [ ] Fotorealistische Nahansicht: Luftbild auf dem Gelände bei Nahzoom als Standard? (Entscheid Jan)
