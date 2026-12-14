# Offene Punkte

Stand: 2026-12-13. Erledigtes steht in DECISIONS.md und in der Git-Historie.

## Ziele (Jan, 2026-12-13)

1. **Die beste taktische Karte zum Planen von Wanderrouten und zum Skifahren.** Daraus folgt u. a.: Planer mit
   Start, Ziel, Zwischenpunkten und Bahn-Abschnitten (Anreise, Parken, Bahn hinauf/hinunter); Winter: Pisten,
   Skitouren-/Schneeschuhrouten, Lawinenbulletin, Hangneigung, Bahnen und Betriebszeiten nur aus echten Daten.
2. **Fotorealistische Auflösung ohne sichtbares Nachladen beim Rein- und Rauszoomen.** Höhe fest (Nr. 89),
   Vorladen unsichtbar, Vegetation in 3D nach Luftbild und Jahreszeit.

## Weg zum Abschluss (Plan 13.12., Jan: „dass man langsam zum Ende kommt“)

Ziel: Version 1.0 mit allem, was eine Route ausmacht (wo sie ist, Höhen, Gehzeit, Weg, Anreise), sauber geprüft
und dokumentiert. Alles andere ist bewusst „Später“. Umsetzung in Wellen, je höchstens zwei Helfer gleichzeitig.

Zeitplan (Schätzung 13.12., 17:50; fertig ≈ 21–22 Uhr, ohne grössere Probleme):

| Schritt | Dauer | Ende ca. |
| --- | --- | --- |
| Welle 1: Gipfelkreuz fest am Boden | 30–60 min | 18:45 |
| Welle 2: README DE/EN/FR, Hinweis im Seitenfuss | 45 min | 18:45 |
| Welle 3: Augenhöhe flüssiger, kleine Kartenfehler (zwei Helfer) | 1–1,5 h | 20:15 |
| Welle 4: volle Prüfung, Screenshots, Version 1.0, Push | 45 min | 21:00–22:00 |
| Danach Jan: Prüfliste (≈ 30 min), offene Entscheide | – | – |

Regel: Wird das Ruckeln in Augenhöhe nach einem Versuch nicht klar besser, Ergebnis festhalten und Rest nach 1.0.

- **Welle 1 (fertig)**
  - [x] Schlussprüfung Gehzeit, Auf-/Abstieg, Distanz, GPX (Nr. 109)
  - [x] Gipfelkreuz fest am Boden, Umschauen in Augenhöhe sauber (Nr. 110)
    - [x] Rucklerprüfung Umschauen (Nr. 113: Strahlen < 1 %, Ursache Wege-Engine; 360° Niesen 20 % → 2,5–4 %):
      - Seit Nr. 110 gibt es beim 360°-Drehen mehr Frames über 33 ms (vorher 6–29, jetzt 10–46 von ≈ 220).
      - Vermutete Ursachen: Strahlen für die Nahebene in jedem Frame (≈ 9 × 40 Bodenabfragen), feinere Kacheln zu
        Füssen.
      - Erst messen (Performance-Profil), dann die Strahlen z. B. nur bei Blickänderung > 2° neu rechnen.
    - [ ] Vorladen rundum lädt die Basiskarte vor (swissbase beim Drehen 49–68 → 3–31 Ladevorgänge), aber noch
          nicht Relief- und Hillshade-Kacheln (terrain ≈ 60–99, hillshade ≈ 130–210 je Drehung).
          `sphereAlong`-Quellen prüfen.
    - [ ] Überlagerte Linien in Augenhöhe:
      - Eine Skitour- oder Routenlinie direkt unter dem Standort wird zum 5–8 m breiten Band (Niesen, violett).
        Grund: Die Linie wird in die z15-Reliefstruktur gezeichnet, ≈ 1.6 m je Pixel.
      - Lösung prüfen: Linien in Augenhöhe schmaler, oder feinere Struktur zu Füssen.
    - [ ] Namen hinter Bergen im Simulator auch beim Stehen neu rechnen, wenn Kacheln nachkommen. Heute wird nur
          einmal je Standpunkt gerechnet.
- **Welle 2: Alle Informationen zur Route, Dokumentation (fertig)**
  - [x] Routenansicht vollständig (Nr. 111): Gratabschnitte im Höhenprofil; Bänder Weg (Wegart/Belag, Fels/Gletscher
        als Schätzung) und Steigung unter dem Profil (Katalog und Planer); Pausen im Tagesplan der eigenen Route
        (Schätzung, abschaltbar); Mini-Höhenprofil im Simulator; „Unterwegs“ mit den Kategorien der Karte;
        Parkplatz-Gebühr/-Kapazität nur aus OSM; echte Gipfelkreuze im Infofenster und in „Unterwegs“
    - [ ] Im App-Fenster ansehen: Bänder ruhig genug? Grat-Tönung sichtbar genug? – Jan
    - [ ] Gratabschnitte auch auf der Karte (Linie über `ridge.segments_km`, src/map/layers.ts)
    - [ ] Untergrund (Fels/Geröll/Wiese/Wald) auch auf signalisierten Wegen: Wege-Engine stuft heute nur nicht
          signalisierte Kanten über 900 m ein
    - [ ] Simulator: Position auch im grossen Höhenprofil der Seitenleiste mitlaufen lassen (Desktop, wenn offen)
    - [ ] Planer: Grat-Anteil für eigene Routen (pipeline/ridge.py-Regel im Browser, braucht Höhen quer zum Weg)
  - [x] README DE/EN/FR (sachlich, rechtlich vorsichtig) und Hinweis im Seitenfuss; DECISIONS nachführen
        (Kartenbedienung Nr. 58 usw.) (Nr. 112)
    - [ ] Im App-Fenster ansehen: Hinweis unten rechts ruhig genug? Wortlaut README/„Über diese App“ – Jan
    - [ ] README-Zahlen (Tests, Version) bei Version 1.0 nachführen (Welle 4)
- **Welle 3: Flüssig und ohne Kanten (fertig)**
  - [x] Augenhöhe flüssiger (Nr. 113): Bilder > 33 ms im Simulator 27 % → 0 % (Chromium) bzw. 19 % → 0,7 %
        (WebKit), Rundblick 360° 20 % → 2,5–4 %. Ursache: Arbeit bei jedem Bild (Vorladen planen, Wege-Engine), nicht
        die Sichtweite. Fehler im Ruckel-Log (doppelte Bild-Schleife) behoben
    - [ ] In Jans App nachmessen: Simulator und Rundblick
    - [ ] Nach 1.0: 3D-Schwenk bei z15 in WebKitGTK (Median 40 ms in Jans App, 16,7 ms in Chromium) – Profil in der App,
          pixelRatio, Hillshade/Schatten/Bäume einzeln abschalten
    - [ ] Nach 1.0: Rundblick lädt beim Drehen ≈ 1000 Kacheln je 360° (Relief/Hillshade nicht rundum vorgeladen)
    - [ ] Nach 1.0: heller Streifen unten bei Neigung 80° (Zermatt, nicht nachgestellt; Nahebene aus Nr. 110 auch in
          3D ab ≈ 75°)
    - [ ] Nach 1.0: Überblenden zwischen Detailstufen müsste in MapLibre selbst gebaut werden (keine Einstellung)
    - [ ] Nach 1.0: Speicher (JS-Heap 380–800 MB), RSS in Jans App nach einer Stunde
  - [x] Kleine Kartenfehler (Nr. 114): Info-Fenster der Bahnen bleibt in der Karte (auch dunkel lesbar); Gipfelklick
        im Planer; Wege nur OSM sind auf der Karte (seit Nr. 108); Massstab nicht mehr verdeckt
    - [ ] Nahe am Gelände (Neigung 80°, Zermatt) heller, verschmierter Streifen am unteren Kartenrand – Helfer „Flüssig“
    - [ ] Planer: Klick aufs 3D-Gipfelkreuz soll das Gipfelfenster öffnen (`crossAt` exportieren)
- **Welle 4: Version 1.0 (fertig, 13.12.)**
  - [x] Volle Prüfung (749 Vitest, 283 pytest, cargo test/clippy, tsc, ESLint, Prettier, Vite-Build), Screenshots
        (Nr. 112), Version 1.0.0, Push; Tag v1.0.0 nur lokal (keine GitHub Actions auslösen)
  - [ ] Eine Prüfliste für Jan statt vieler einzelner „von Hand prüfen“: [docs/PRUEFLISTE-JAN.md](docs/PRUEFLISTE-JAN.md)
- **Später (bewusst nach 1.0, nicht im Abschluss):** Langlauf/Schneeschuh-Ebenen, Wildruhezonen-Zeiten,
  Pistenbericht, ÖV-Suche für alle Routen (RAPTOR), Filter „x min ab Zuhause“, Sperrungen ASTRA,
  Vegetation ganze Schweiz, Lärchen/Fels-Materialien, Luftbild-Schätzung Stufe 2/3, Geologie, Hütten-
  Bewartungszeiten, swissALTI3D-Felswände, Ufer-Kanten, Wasser mit Spiegelung, Wege mit Tiefeneffekt,
  `routes.sqlite` (Phase 5), Gipfelbuch-Export als Bild, gelaufene Routen ins Gipfelbuch.
  Die Einzelpunkte stehen weiter unten; sie werden erst nach 1.0 wieder aufgenommen.

## Karte „wie ein Spiel“: gebacken, gebündelt, ohne Nachladen (Plan Jan, 2026-12-14)

Ursache des Ruckelns (DECISIONS Nr. 105): Im WebKit-Webview übernimmt der Hauptthread jede Kachel (Dekodieren,
Hochladen, Schattieren). Chromium mit derselben GPU läuft flüssig. Wirkt es nicht, kommt Paket H.

- [x] **A Werkzeug** (rasterio, shapely im venv); [ ] Ruckel-Log je Quelle (Paket G)
- [ ] **B Relief vorbacken** (≈ 220k): `pipeline/shade_tiles.py` → `shade.mbtiles` (swissALTI3D 2 m, Zoom 12–15, danach
      `--coarse 5` für 5–11); Rust `shade.rs`, `src/map/shade.ts`. Vollauf läuft; Prüfung in der App offen
- [~] **C Eigene Daten zu einem Kachelsatz** (Pipeline und Ski erledigt, Rest nach Sichtprüfung; Nr. 117) (≈ 250k): Wege, Hütten, Bahnen, Haltestellen, Ski, Routen in `overlay`
      (tippecanoe), GeoJSON-Quellen ersetzen; Wege, Höhenlinien, Fels und Geröll bleiben deutlich
- [~] **D Rust-Auslieferung** (Rust erledigt; Download, Prüfsumme, Version offen) (≈ 70k): Download, Prüfsumme, Version, Tests
- [x] **E Atomarer Wechsel** (Nr. 116; Sichtprüfung offen) (≈ 80k): alte Ansicht bleibt, bis alle Quellen der neuen fertig sind, dann überblenden
- [ ] **F Horizont-Culling, LOD** (≈ 90k): ferne Kacheln gröber, verdeckte weglassen, Bäume/Labels ausdünnen
- [ ] **G Messung, Doku** (≈ 60k): Vorher/Nachher mit dem Ruckel-Log
- [ ] **H Engine oder Chromium** (≈ 300–500k, nur wenn A–G nicht reichen): zwei Wege, vorher Messung und Entscheid
  - H1 Webview wechseln: Chromium (CEF oder Electron) statt WebKitGTK/WKWebView. Gemessen ≤ 1 % Bilder > 33 ms.
    Aufwand: Rust-Kern (`wr-net`, `wr-store`) bleibt, Tauri-Befehle werden Brücke; Paketgrösse +100–150 MB
  - H2 Eigene Karte in Rust (wgpu): Höhenfeld mit Detailstufen (Clipmaps), vorgebackene Texturen, Vektor-Overlay.
    Der Weg der Spiele. Praktisch eine neue Karte, Wochen statt Stunden
- [x] Regel: Externe Server nie überlasten (Jan, 2026-12-14): Pipeline-Downloads höchstens 2 Anfragen/s über alle
      Fäden, STAC 1/s, bei 429/5xx warten und bremsen, nach 6 Fehlern in Folge abbrechen (`Polite` in
      `shade_tiles.py`)

## Als Nächstes

- [x] **Filter „Gratwanderung“** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 99): Gratanteil je Route aus dem
      swisstopo-Höhenmodell (Gelände quer zum Weg beidseits abfallend), Schalter in der Filterleiste,
      „Gratanteil“ im Detail; 96 von 998 Routen.
  - [x] Gratabschnitte im Höhenprofil hervorheben (Nr. 111); auf der Karte noch offen (siehe Welle 2)
  - [ ] Asymmetrische Grate (eine Flanke flach, z. B. Riederalp–Bettmerhorn) prüfen: eigene Regel oder bewusst nicht
  - [ ] Tunnel (OSM `tunnel=yes`) aus dem Gratanteil ausnehmen, falls eine Route betroffen ist (bisher keine bekannt)
  - [ ] Im App-Fenster ansehen (Schalter-Zeile mit 4 Knöpfen, Detailzeile) – Jan
- [x] **Planer wählt die beste Variante selbst** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 100): Gehzeit, Steilheit,
      Bahn, Bus-/Bahnanbindung.
  - [ ] Auch die Wegwahl zwischen zwei Punkten nach Steilheit gewichten (Router), nicht nur zwischen Varianten.
  - [ ] Takt der Linien an Start/Ziel (Abfahrten pro Tag) statt nur Zahl der Linien.
- [x] **Gipfelkreuz an jedem Gipfel, hinstellen und umschauen** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 102):
      kleines 3D-Gipfelkreuz auf jedem benannten Gipfelpunkt (ab Zoom 12,5, ruhig animiert); Klick → 1,7 m über dem
      Gipfel, frei umsehen (Ziehen, Mausrad, Pfeiltasten), Esc/„Zurück“ exakt zur Ansicht davor; Name und Höhe.
  - [ ] Im App-Fenster ansehen (Grösse/Farbe der Kreuze, Schimmer, Rundblick) – Jan
  - [x] Echte Gipfelkreuze (OSM `summit:cross=yes`) im Infofenster als „Gipfelkreuz (OpenStreetMap)“ (Nr. 111)
  - [x] Klick auf verdeckte Kreuze löst nichts aus (Nr. 110, geprüft in Nr. 114)
  - [x] Kreuz fest am Boden in allen Zooms und beim Nachladen; Umschauen korrekt gerendert (Nr. 110)
- [x] **Alle Wege sichtbar und planbar, besonders zu Gipfeln** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 101):
      nicht signalisierte Wege der Grundkarte nach Art abgestuft (auch über Fels/Geröll, vorher unsichtbar),
      Klick-Info mit SAC-Skala/Sichtbarkeit (OSM), im Planer nutzbar mit Warnung „nicht signalisiert“,
      Marke „Weg zum Gipfel“ für alle benannten Gipfel, Luftbild-Schätzung (gekennzeichnet).
  - [x] Beschriftungen beim Heranzoomen grösser (ab Zoom 13).
  - [ ] Untergrund taktisch lesbar: Fels, Geröll, Wiese, Wald, Gletscher, nass – entlang der Wege für die Planung.
        (Teil erledigt: Pfade über Fels/Geröll jetzt sichtbar und im Klick benannt; Flächen selbst unverändert.)
  - [x] Wege, die nur OSM kennt, auch auf der Karte zeigen (seit Nr. 108, petrol gestrichelt ab Zoom 12)
  - [ ] Wege, die nur swisstopo kennt (Grundkarte), in den Planer: swissTLM3D-Strassen/Wege ganz laden
        (nicht nur „Wanderwege“) oder Vektorkacheln – Nutzungsbedingungen klären.
  - [ ] Luftbild-Schätzung schärfer (AUC heute 0,75); unabhängige Prüfstichprobe statt Kalibriersatz.
  - [ ] Gipfel-Zustieg: Höhenunterschied „Weg endet x Hm unter dem Gipfel“ (braucht feineres DEM als z13).
  - [ ] „Schafsnase“/„GG“ mit Jan klären (Annahme: Schafnase 2011 m; GG = Gross Gemsispil?).
- [x] **Bergbahn-Info als Sprechblase** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 98): an Tal-/Bergstation,
      mitlaufend, verschiebbar und gespeichert; nur Name, Von/Bis, Höhendifferenz, Fahrzeit (geprüft), Betrieb jetzt.
- [x] **Keine Bäume im Wasser und in Gebäuden** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 97): Stämme in Wasser/Gebäuden
      an 6 Orten auf 0, Kronen über Wasser 0–5.
- [x] **Laubbäume statt Pilze, Astgerüst im Winter, Wald bis zum Horizont, Geröllblöcke, Felstöne** (Nr. 97)
  - [ ] Auf echter GPU messen (Desktop-App), insbesondere Fernsicht mit Neigung 75–80°
  - [ ] Ufer mit harter Kante (Mauer, Quai) von natürlichen unterscheiden, falls swissTLM3D-Uferlinien das hergeben
  - [ ] Felswände feiner: swissALTI3D (2 m) für Steilfelsen prüfen
  - [ ] Seite lädt im Testbrowser nach mehreren 50-km-Sprüngen neu (auch alter Code) – in der App beobachten
  - [ ] Winterliche Laubhülle aus der Nähe etwas körnig
- [x] **Routenplaner neu, einfacher** (Wunsch Jan, 2026-12-13, DECISIONS Nr. 93): Start, Ziel, Zwischenpunkte setzen; Abschnitte
      „von Station X bis Station Y mit der Bahn“; Varianten vergleichen (alles zu Fuss / hinauf mit Bahn /
      hinunter mit Bahn / beides); ganzer Tag mit Anreise (Auto: im Tal parken, Bahn hinauf, zurück zum
      Parkplatz; ÖV bis Talstation). „Wege hierher“ bleibt als Vorschlag.
  - [ ] Sesselbahn talwärts: ob Talfahrt erlaubt ist, steht in OSM selten (`aerialway:access`?) – auswerten,
        solange „ungeprüft“ angezeigt.
  - [ ] Bahnen ohne OSM-Fahrzeit (`duration`) und ohne Fahrplan-Haltestelle: Zahl je Region prüfen,
        ggf. Fahrzeit aus Länge/Typ nur als gekennzeichnete Schätzung (heute: „nicht erfasst“).
  - [ ] Parkplatz-Gebühr und -Kapazität: nur zeigen, wenn in OSM (`fee`, `capacity`) – heute „Gebühr ungeprüft“.
  - [ ] Gipfelklick (Zeile 214) jetzt einfacher: Klick auf Gipfel = Punkt in der Liste; Rest offen.
  - [ ] Pausen im Tagesplan (heute „Ohne Pausen gerechnet“).
- [x] **Skifahren** (Ziel 1, DECISIONS Nr. 95): Gruppe „Winter“ unter „Ebenen“, automatisch Dez–Apr nach Saison;
      Pisten und Skigebiete (OSM, 6'333 Pisten), Skitouren und Schneeschuhrouten (swisstopo/SAC, 3'452 Routen),
      Wildruhezonen (WMTS); Lawinenbulletin und Hangneigung unter „Taktik“.
  - [x] Klick auf Piste/Tour wählt eine gewählte Route nicht mehr ab (`skiHitAt` in layers.ts)
  - [ ] Langlauf (`piste:type=nordic`) und ASTRA Winterwander-/Schneeschuhwanderwege (Opendata BY) als weitere Ebenen.
  - [ ] Pistenbericht/offene Pisten: offene Quelle suchen; bis dahin „ungeprüft“.
  - [ ] Wildruhezonen: Schutzzeiten per Klick (`api3.geo.admin.ch` identify, Desktop-Host nötig).
  - [ ] Im echten Desktop-Fenster durchklicken (Jan).

- [ ] **Wanderwege mit leichtem Tiefeneffekt** (Wunsch Jan, 2026-12-13): beim Reinzoomen heben sich die Wege leicht
      von der Karte ab (z. B. weicher Schatten/Kante), damit der Verlauf im Gelände klar erkennbar ist.
- [ ] **Wasser realistischer** (Wunsch Jan, 2026-12-13): Flüsse und Seen mit leichter Spiegelung/Glanz; Nassflächen
      (Moore, Feuchtgebiete, Sumpf) aus echten Daten erkennbar und per Klick erklärt.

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
  - [x] Sichtbares Nachladen beim schnellen Zoomen gemessen und behoben (Zermatt, Grindelwald, Engelberg; DECISIONS
        Nr. 91): 2D keine Kachel mehr aus dem Netz während des Zoomens, 3D −80 %
  - [x] Vorladen bis Zoom 14 um Mauszeiger und Kartenmitte, Umgebung, Stufen hinaus über 12
  - [x] Desktop: `tiles_missing` – nur Fehlendes laden, gespeicherte Kacheln nicht lesen
  - [x] Basispaket: Relief bis Zoom 12 (alles bis Zoom 12 lokal); Text „Relief bis 11“ in Nr. 67/83 ist damit überholt
  - [ ] Im echten Desktop-Fenster prüfen (Jan): in neuem Gebiet kurz warten, dann schnell rein- und rauszoomen
  - [x] 3D-Vordergrund (geneigter Blick) im Vorladen: MapLibres Kachelwahl nachgebildet, Netzkacheln beim Zoomen
        in 3D 33/18 → 1/2 (Nr. 94)
  - [x] **Stufenwechsel beim Zoomen** (Rückmeldung Jan, 2026-12-13, DECISIONS Nr. 96): Karte und Relief zeichnen
        ab Zoom 12 (2D) immer die z14-Kacheln; kein sichtbarer Wechsel mehr von 12 bis 16. Schattierung ab 11,5 aus
        z14. Beschriftungen bleiben zoomgefiltert.
  - [x] Offen „Höhen z13 ganze Schweiz ins Basispaket?“ → ja (Nr. 96), 3977 Kacheln, ca. 450 MB (Schätzung).
  - [ ] Im Desktop-Fenster prüfen (Jan): Zoom 10 → 16 → 10 in 2D und 3D. Wechsel nur noch bei 11/12 (2D) bzw. unter
        13 (3D).
  - [ ] Offen: 3D unter Zoom 13. Beim Rauszoomen 1–3,6 % Wechsel je Schritt (Gelände, Schattierung ohne
        Überblendung unter Gelände, feinere Vektorkacheln im Mittelgrund). Prüfen: Gelände-Stufe und Schattierung in
        3D verschieben, Überblendung nachbauen, Leistung messen.
  - [ ] Offen: Speicher. Der Kachel-Cache von MapLibre wächst mit der kleineren Kachelgrösse mit. Bei Bedarf
        `maxTileCacheSize` für die Detailquellen begrenzen (messen in WebKitGTK).
- [x] Vegetation als 2D-Textur ausprobiert und verworfen (DECISIONS Nr. 67)
- [x] **Eigene Route planen** mit Gipfelklick und allen sinnvollen Wegen hinauf (DECISIONS Nr. 70)
- [x] **Saison neu** (Wunsch Jan, 2026-12-12): Start mit aktuellem Monat plus 2, mehrere Monate wählbar
      („Jetzt“, „Alle Monate“), Monate nach Jahreszeit eingefärbt; Route passt, wenn sie in einem der Monate
      in Saison ist
- [x] **Fortschrittsanzeige** über alle Aufgaben, live (private Seite auf claude.ai, Claude aktualisiert)
- [x] **Desktop-Lücken aus dem Planer** (DECISIONS Nr. 73)
  - [x] eigene Routen in `user.db` (Migration 2, Umzug aus localStorage, Sicherung), im JSON-Export/-Import
  - [x] Wanderjahr: Wanderungen auf eigenen Routen (ohne Region/Kanton/SAC – nicht geraten)
  - [x] Planer im Desktop-Fenster (Worker, `DecompressionStream`) – in WebKitGTK 2.52.6 geprüft
  - [x] „Wege hierher“: Ausschnitt in 3D mit echter Perspektive (`src/ownroute/fit.ts`)
  - [x] Suche: Gipfel vor Talstation/Bergbahn gleichen Namens
  - [ ] Von Hand im echten Fenster durchklicken (Bildschirm war beim Test gesperrt)

## Neue Funktionen (Wunsch Jan, 2026-12-12)

- [x] **Wetter entlang der geplanten Wanderung** (DECISIONS Nr. 80): Wetter je Abschnitt zur geplanten Uhrzeit
      (ICON-CH über Open-Meteo, eine Anfrage je Route und Tag), Band im Höhenprofil, Karten-Hervorhebung,
      Startzeit-Regler (±5/±10 min, ±1 h), Empfehlung mit „Übernehmen“, Unsicherheit und Modelllauf sichtbar.
  - [ ] Offen: Schatten aus echten Daten (Wald/Ausrichtung/Sonnenstand); Grate eigens erkennen; Schwellen nach einem
        Sommer mit echten Gewitterlagen prüfen; Karten-Hervorhebung im Browser/Desktop ansehen.
  - Ursprünglicher Wunsch (Details):
    - Vorhersage für die Orte und Uhrzeiten, an denen man laut Gehzeitplan ist (Zeitplan aus Startzeit +
    Schweizer Gehzeitformel + Pausen; Höhe berücksichtigen). Quelle: offene Vorhersage mit Höhen- und
    Stundenwerten (MeteoSchweiz Open Data/ICON-CH bzw. Open-Meteo), Cache-First, Stand und Quelle sichtbar.
    - Je Routenabschnitt markieren: Regen-/Gewittergefahr (Wahrscheinlichkeit, Menge), starke Sonne/Hitze
    (Temperatur, UV, Schatten nur aus echten Daten, z. B. Wald/Ausrichtung/Sonnenstand), Wind auf Graten.
    Farbig im Profil und auf der Karte, mit kurzer Begründung.
    - Startzeit-Regler: einfacher Drehregler/Schieber für die Startzeit, in 5-/10-min-Schritten und stundenweise;
    Zeitplan, Wetter je Abschnitt und Verbindungen (Tagesplaner) passen sich sofort an.
    - Empfehlung „Früher starten (z. B. 07:10), um Gewitter ab 14 Uhr am Grat zu vermeiden“ – als Vorschlag mit
    Begründung, nie automatisch.
    - Unsicherheit klar zeigen (Vorhersage ist Schätzung, Stand der Modellrechnung, Bergwetter lokal anders).
- [x] **Haltestellen mit Linien auf der Karte** (DECISIONS Nr. 81: 32'293 Haltestellen, 4'157 Linien aus GTFS 2027,
      lokal in `data/stops.json`, Abfahrten nur auf Klick; jährlich `python -m pipeline.stops --force`) (Wunsch Jan, 2026-12-12): sehen, wo Busse und Bahnen halten und
      welche Linien genau dort stoppen.
  - Haltestellen (Bus, Tram, Bahn, Schiff, Bergbahn) als ruhige Symbole ab passendem Zoom; Klick zeigt alle
    Linien mit Nummer, Verkehrsmittel, Richtung/Endhalt und Betreiber, dazu „Abfahrten …“ (Cache-First).
  - Quelle: offizieller Fahrplan GTFS (opentransportdata.swiss) – Haltestellen und Linien je Halt einmal in der
    Pipeline auswerten und lokal ablegen. Linien nur aus dem Fahrplan, nie geraten; Gültigkeit (Fahrplanjahr)
    anzeigen.
- [x] **Alles lokal, online nur bei Bedarf** (Nr. 83: Offline-Karte Schweiz in Rust, Datenstand, Service-Worker) (Wunsch Jan, 2026-12-12): Wegnetz, Routen, Haltestellen, Linien,
      Bergbahnen und Kartendaten liegen lokal, damit Wege und Karte ohne Netz dargestellt werden. Online
      nachgeladen wird nur, was fehlt oder veraltet ist (Kacheln ausserhalb des lokalen Bestands, aktuelle
      Abfahrten, Wetter).
  - Bestand aufnehmen: was heute noch bei jedem Start oder Zoom aus dem Netz kommt (net_log auswerten).
  - Desktop: Offline-Paket Schweiz (Rust-Plan Phase 4–6) mit Vektor- und Höhenkacheln, Fortschritt, Grösse
    vorab anzeigen; Browser: Service-Worker/Cache, soweit sinnvoll.
  - Jede Quelle mit Stand und Lizenz; „veraltet“ sichtbar, statt still alte Daten zu zeigen.

  - [x] Haltestellen und Linien liegen lokal (Nr. 81); Gültigkeit im Info-Fenster sichtbar.
- [x] **Eigene Route planen – einfach und exakt** (DECISIONS Nr. 70)
  - [x] Ziel suchen (Gipfel/Gipfelkreuz, Hütte, Pass, See, Haltestelle, Koordinaten) oder Klick in die Karte
  - [x] „Wege hierher“: bis 6 verschiedene Aufstiege ab Haltestellen, Bergbahnen, Bahnhöfen, Parkplätzen
  - [x] „Gleicher Weg zurück“ / „Anderer Endpunkt“ (mit Abstiegen) / „Fertig“; Start A, Umkehrpunkt B
  - [x] Hin- und Rückweg auf gleicher Strecke nur einmal gezeichnet, Kategorien farbig, Stundenmarken, Profil
  - [x] Nur swissTLM3D-Wegnetz, nie Luftlinien; Gehzeit nach Schweizer Formel; Wegnetz 10 MB in 573 Kacheln
  - [x] Wegsuche lokal im Web Worker (TypeScript statt WebAssembly – A* < 1 ms, Optionen ≈ 60 ms)
  - [x] Speichern („Meine Routen“, `wr.ownroutes.v1`), GPX, Aufs Handy
  - [x] Eigene Routen im Wanderjahr eintragen; Desktop: Speicherung über die lokale Datenbank (Nr. 73)
  - [ ] „Über …“-Zwischenpunkt; Wegnetz-Kacheln aus der App ausliefern
  - [ ] Im echten Browser (Jan) durchspielen, auch Touch (langes Drücken)
- [x] **Mein Zuhause (Hub)** einmal festlegen (Ort, Haltestelle, Adresse oder Standort); jede Route zeigt Luftlinie,
      Fahrzeit mit dem Auto (OSRM-Tabelle, ~10 Anfragen je Zuhause, dauerhaft gespeichert) und für geöffnete Routen
      die typische Reisezeit mit Bus und Bahn (Werktag morgens) – Liste, Detail, Sortierung (DECISIONS Nr. 74).
  - [x] Karten-Popup: Zeile „Ab Zuhause“ in der Liste „n Routen auf diesem Wegstück“ (Nr. 75)
  - [ ] ÖV für alle Routen auf einmal: eigene Verbindungssuche (RAPTOR) auf dem GTFS-Fahrplan von
        opentransportdata.swiss im Rust-Kern (Skizze in DECISIONS Nr. 74); Web-Version vorberechnet oder weiter
        nur die geöffnete Route.
  - [ ] Optional: Filter „höchstens x min mit dem Auto ab Zuhause“ (braucht Umbau von Filters/Chips/Kartenfilter).
- [x] **Höhenprofil: Hin- und Rückweg farblich trennen** – bei Routen mit Umkehrpunkt (B) den Rückweg in einer
      zweiten Farbe, Gipfel/Umkehrpunkt im Profil markiert; so sieht man, was nach der Spitze noch kommt. Gilt
      auch für eigene Routen.

- [x] **Saison-Filter** sichtbar als Monatsleiste wie in der Liste, startet immer mit dem aktuellen Monat
- [x] **Clevere Anreise mit dem Auto** (Tagesplaner, DECISIONS Nr. 71): Bei Streckenwanderungen Varianten vergleichen –
      „Am Start parken, mit ÖV vom Ziel zurück“ vs. „Am Ziel parken, mit ÖV zum Start fahren“; dazu die Laufrichtung
      wählen (oben starten und bergab laufen, wenn das entspannter ist, z. B. mit Bergbahn hinauf). Parkplätze an
      Start und Ziel (OSM), echte Fahrplan- und Fahrzeiten; Empfehlung mit Begründung (weniger Aufstieg, kürzere
      Gesamtzeit, letzte Verbindung zurück).
- [x] **Routen sauber zeichnen** (2026-12-12, DECISIONS Nr. 72): Übersicht in zwei Zoomstufen (grob bis z10, fein
      ab z10), auf swissTLM3D eingerastet. Gemeinsame Wegstücke einmal gezeichnet (8'514 Stücke, davon 1'672 von
      mehreren Routen genutzt). Klick auf ein gemeinsames Stück listet die Routen. Die gewählte Route liegt obenauf
      von A nach B. Die Vereinfachung erzeugt keine geraden Stücke über 300 m mehr. Es bleiben gerade swissTLM3D-Wege
      und 47 OSM-Stücke in ungeprüften Abschnitten.
  - [ ] Im echten Browser bzw. in der Desktop-App durchklicken: Hover, Klickliste, Touch, Filter.

## Eine Karte, realistisch und taktisch (Vision Jan, 2026-12-12)

Ziel: nur noch **eine** Karte. Sie bildet die Schweiz in 3D so realistisch wie möglich nach, **ohne
Satellitenbilder**, und zeigt alles taktisch Wichtige klar und ohne Überladung. Grundlage für weitere Zwecke.

- [x] **Eine taktische Karte statt drei Kartenarten** (2026-12-12, DECISIONS Nr. 78): Umschalter weg; Wanderwegnetz,
      Hütten, Haltestellen, Pässe, Gipfel, Fels, Geröll, Gletscher, Gewässer, Höhenlinien aus swisstopo-Vektorkacheln;
      Luftbild nur noch als Prüfoption unter „Ebenen“; Ebene „Hangneigung über 30°“ (swisstopo).
  - [x] SLF-Lawinenbulletin als Ebene unter „Taktik“, mit Gültigkeit und Volltext-Link (Nr. 86)
  - [ ] Offen: Sperrungen/Umleitungen (ASTRA, nur WMS/identify; Desktop-Host und kurze Gültigkeit nötig).
  - [ ] Offen: Wegweiser-Standorte – keine offene Vektorquelle gefunden.
- [x] **Wanderwege auf der taktischen Karte eindeutig lesbar** (Wunsch Jan, 2026-12-12) – für alle Wege, nicht
      nur Katalogrouten, und als Grundlage für die Routenplanung:
  - Wegkategorie (Wanderweg / Bergwanderweg / Alpinwanderweg) wie Nr. 72, Wegart (Pfad, Fahrweg, Strasse)
    erkennbar.
  - Steigung je Wegstück aus dem Höhenmodell (z. B. flach / mässig / steil / sehr steil), ruhig dargestellt,
    beim Überfahren/Klicken mit Prozent.
  - Untergrund (Asphalt, Kies/Naturbelag, Pfad, Geröll, Fels) nur aus echten Daten (swissTLM3D `belagsart`,
    OSM `surface`/`sac_scale`); fehlt der Wert → „ungeprüft“, nicht geraten.
  - Umgebung entlang des Wegs: Wald, Wiese, Fels, Geröll, Gletscher, Wasser aus der Bodenbedeckung (swissTLM3D),
    damit man sieht, ob ein Weg im Wald oder offen am Hang verläuft.
  - Dieselben Werte nutzt der Planer „Eigene Route“: Wegstück-Infos beim Planen, Zusammenfassung je Route
    (km je Kategorie, Steigung, Untergrund, Anteil Wald), optional Vorlieben (z. B. „wenig Asphalt“).
  - Braucht die Wegart/Untergrund-Felder im Wegnetz-Graph (siehe offener Punkt zu `objektart` bei Nr. 72).
  - Intuitiv: Legende mit wenigen, klaren Zeichen; nicht alles gleichzeitig – Detail erst bei Zoom/Klick.
  - Stand (Nr. 78): Kategorie als Farbe, Wegart als Linienart, Belag/Bauwerk/Umgebung/Steigung per Klick umgesetzt.
  - [x] Steigung je Wegstück als Kartenfarbe (Ebene „Steigung der Wege“ unter „Taktik“) und Wegart/Belag/Steigung
        im Planer „Eigene Route“ mit Vorlieben „Hartbelag meiden“ / „Fahrwege meiden“ (Nr. 82)
  - [x] Routen-Zeichnung: Pfad gestrichelt, Fahrweg durchgezogen, Strasse hohl – aus Graph Format 2 (Nr. 85)
  - [ ] Wegstücke (Wegart/Belag/Steigung) in gespeicherten eigenen Routen ablegen
  - [ ] Wegart/Belag/Steigung als Band unter dem Höhenprofil des Planers
- [x] **Fotorealistische Berge und Landschaft ohne Luftbild** (Nr. 84: Bodenfarbe nach Höhe und Monat, Materialien, Licht, Dunst; Standard an)
  - Gelände: prozedurale Einfärbung aus echten Daten statt Foto. Höhenmodell, Hangneigung, Ausrichtung und
    Bodenbedeckung (Wald, Wiese, Fels, Geröll, Gletscher, Wasser) mit Texturen, Licht und Schatten nach
    Sonnenstand, dazu Dunst und Himmel.
  - Feineres Höhenmodell prüfen (swissALTI3D, 0,5–2 m) statt der globalen Höhendaten bis Zoom 14.
  - Wanderrouten gehören dazu: als Pfad im Gelände dargestellt, nicht als flacher Strich.
- [ ] **Vegetation in echtem 3D, fotorealistisch, mit Jahreszeiten** (Wunsch Jan, 2026-12-12, ergänzt) – Stand Nr. 90:
      Bäume aus echten Daten (LFI-Kronenhöhe/-dach, LFI-Laub/Nadel, SWISSIMAGE-Farbe), vorbereitet in
      `data/veg`, ohne sichtbares Nachladen; Standard weiter aus (Software-GL-Messung, siehe Nr. 90).
  - [ ] Auf echter GPU (Desktop-App) messen, dann Standard entscheiden (Jan).
  - [x] Vegetationsblöcke für alle Routen gebaut (2'218 Blöcke, 191 MB) und als Paket `veg.mbtiles` für die
        Desktop-App (Download aus dem Release, Nr. 94)
  - [ ] Verteilung des Pakets entscheiden (Repo privat → Release-Download geht nur angemeldet; Entscheid Jan).
        Auf Jans Rechner liegt es im App-Ordner.
  - [x] Bäume schon ab Zoom 12 vorbereiten (`PREPARE_ZOOM` 12); Wirkung auf echter GPU messen
  - [ ] Ganze Schweiz statt nur Routen (Schätzung: ≈ 3'600 Blöcke à 11,6 km², ≈ 310 MB): erst nach Messung auf
        echter GPU
  - [ ] Lärchen aus Daten (heute Höhenstufe); Fels/Geröll/Gletscher-Materialien (zusammen mit „Fotorealistische Berge“).
  - Bäume und Büsche als 3D-Objekte, korrekt auf dem Gelände stehend, mit stabiler Grösse beim Zoomen.
  - Fotorealistisch: Standorte, Dichte und Höhen aus echten Daten (Vegetationshöhenmodell LFI/WSL, Einzelbäume
    swisstopo, Bodenbedeckung swissTLM3D); Farben, Arten (Laub/Nadel/Lärche, Legföhren, Alpweiden) und Übergänge
    am Satellitenbild (SWISSIMAGE) abgeglichen bzw. daraus abgeleitet – das Luftbild dient hier als Vorlage für
    das Aussehen, Wege werden daraus weiterhin nicht abgeleitet.
  - Jahreszeiten: Frühling, Sommer, Herbst, Winter (Laubfärbung, Lärchen gelb, kahle Laubbäume, Schnee) –
    gekoppelt an die gewählte Saison bzw. das Datum.
  - Höhenstufen berücksichtigen: Waldgrenze, Lärchen-/Arvengürtel, Legföhren, alpine Matten; Schneegrenze
    jahreszeitabhängig.
  - Fels, Geröll, Gletscher, Gebirge deutlich besser: eigene fotorealistische Materialien je Bodenart
    (zusammen mit „Fotorealistische Berge“).
  - Leistung ist Bedingung: maximal effizient (GPU-Instancing, Detailstufen, vorab gebaute Kacheln, lokal
    gespeichert), kein sichtbares Nachladen – rein und raus zoomen, vor und zurück ohne Ruckeln und ohne
    Aufbauen. Vorher messen; was das nicht schafft, wird nicht eingebaut.
- [x] **Seilbahnen und Bahnen zum Berg** (2026-12-12, DECISIONS Nr. 75): `python -m pipeline.lifts` → 994 Bahnen
      (OSM), Seile in 3D zwischen echten Stützpunkten, Bahnen an Start/Ziel im Routendetail und auf der Karte.
  - [ ] Offen: Masthöhen fehlen in OSM fast überall (2 von 7'185); swissTLM3D „übrige Bahnen“ wäre nur mit dem
        vollen TLM-Paket nutzbar.
- [x] **Infos zu Bahnen per Klick** (2026-12-12, DECISIONS Nr. 75): Info-Fenster mit OSM-Angaben, Höhen (OSM/
      swisstopo), Betriebszeiten nur aus `opening_hours`, sonst „ungeprüft“; Abfahrten auf Klick über
      transport.opendata.ch.
- [x] **Routen exakt auf die Wege der Karte legen** (2026-12-12, DECISIONS Nr. 72): `python -m pipeline.snap`.
      998 Routen eingerastet, 95,9 % der km zugeordnet, Rest grau gepunktet „ungeprüft“. Darstellung nach
      Wegkategorie: Wanderweg durchgezogen, Berg- und Alpinwanderweg gestrichelt.
  - [x] Routen nach Wegart: Pfad gestrichelt, Fahrweg durchgezogen, Strasse hohl, Wegspur gepunktet (Nr. 85)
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
- [x] **Nach dem Rust-Umbau**: Browser-Entwicklungsserver beendet, Desktop-App läuft (2026-12-12)
- [x] **Desktop: beim Reinzoomen kamen keine Details** – Vektorkacheln kamen gzip-komprimiert an die Karte;
      Rust entpackt jetzt beim Ausliefern (2026-12-12)

- [x] **Fotos zu Routen und Gipfeln, Hinspringen und umschauen** (Nr. 88): Wikidata-Bild und Commons-Geosuche,
      nur offene Lizenzen, Urheber sichtbar; 489 von 998 Routen mit Foto
  - [x] Commons-Geosuche für die restlichen 857 Orte nachgeholt (13.12.2026): 564 von 998 Routen mit Foto
  - **Fotoansicht ausgeblendet (Jan, 13.12.2026):** ein getestetes Foto passte nicht zum Ort. Schalter
    `PHOTOS_SHOWN` in `src/logic/photos.ts`; vor dem Wiedereinschalten Zuordnung Foto ↔ Ort prüfen.
  - **Fotosuche zurückgestellt (Jan, 13.12.2026):** keine weiteren Läufe von `pipeline.photos`, kein Ausbau der Fotos;
    der jetzige Stand (564 Routen mit Foto) bleibt in der App. Frage Kontaktangabe im User-Agent damit hinfällig.
  - [ ] Zurückgestellt: Echtes Panorama: Gipfel-Sichtbarkeit aus Höhenmodell und swissNAMES3D statt MapLibre-Beschriftung
  - [x] Gipfelklick auch im Planer „Eigene Route“ (Nr. 114)

## Vor dem nächsten Release (v0.6.0)

- [x] Tests, Lint, Build komplett grün (457 Vitest, 184 pytest, cargo test/clippy); Tauri-App läuft – durchklicken Jan
- [x] Screenshots für das README (`docs/screenshots/uebersicht.png`, `route.png`)
- [x] Version 0.6.0 in package.json, tauri.conf.json, Cargo.toml/Cargo.lock
- [x] DECISIONS: Kartenbedienung (Nr. 58 aktualisieren), Zoom-Relief, Seitenleiste, Kachel-Speicher, Planer,
      ÖV-Radius, Saison, Highlights, Vegetation (Nachträge in Nr. 39, 51, 55, 58, 61, 66, 67, 70; Nr. 112)
- [x] Push auf github.com/Agent4Forensic/wanderrouten-schweiz, Tag v0.6.0, Release-Bau für macOS, Windows,
      Linux beobachten (13.12.2026: CI grün, Release v0.6.0 veröffentlicht)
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
  - [x] Einstellungen: Speicher-Anzeige, „Kacheln löschen“, Offline-Schalter, Anfragen nach aussen (Nr. 76)
  - [x] Einstellungen: Kachel-Obergrenze einstellbar, 1–32 GB (Nr. 83); in der echten App durchklicken offen
  - [x] Vorladen in Rust mit Fortschritt (Nr. 83, `crates/wr-net/src/pack.rs`)
  - [x] Phase 4: Offline-Paket Schweiz (Nr. 83)
  - [x] Phase 6: CI mit cargo fmt/clippy/test auf Linux, macOS, Windows (Nr. 87)
  - [ ] Phase 5: `routes.sqlite` (CI auf allen drei Systemen ist mit Phase 6 erledigt)
- [ ] Taktische Ansicht (Hangneigung über 30° ✓, Lawinenbulletin SLF ✓ Nr. 86, Sperrungen: Quelle ASTRA gefunden, nicht gebaut) – Recherche in
      docs/research/taktische-karte.md
- [x] Fussweg Haltestelle → Startpunkt im Tagesplaner (Nr. 77); Zahlen aus echtem Weg über das Wanderwegnetz, sonst
      „Luftlinie, Schätzung“
  - [ ] Fussweg Parkplatz ↔ Haltestelle (Auto + ÖV) mit echtem Weg statt der Pufferzeit; Fussweg zu/von
        Zwischenhaltestellen bei Seilbahn-Anreisen
- [x] Öffnungszeiten von Hütten und Restaurants aus OSM (Nr. 79): 3'565 von 7'982 POIs, 93 % auswertbar
- [x] Wandersimulator (Jan, 13.12., DECISIONS Nr. 107): „Ablaufen“ für Katalog- und eigene Routen (Augenhöhe,
      1×–200×, Pause, Springen, Richtung umkehren, Höhe/Steigung/Rest/nächster Wegpunkt), Figur oben rechts auf
      die Karte ziehen oder Rechtsklick „Hier hinstellen“ (umsehen, W/A/S/D, Steilheit bremst, Esc zurück)
- [ ] Wandersimulator flüssiger: ≈ 30 % der Bilder > 33 ms auf Augenhöhe (Chromium, mit und ohne Vorladen
      gleich) – Grund: Blick zum Horizont zeichnet sehr viele Kacheln. Zu prüfen: Detailstufen (LOD) während
      des Simulators senken, Sichtweite/Nebel begrenzen, in WebKit (Jans App) nachmessen
- [ ] Wandersimulator: Boden nah am Auge wirkt unscharf und Linien der Karte werden breite Bänder (Karte ist
      als Textur aufs Gelände gelegt). Luftbild als Boden in Augenhöhe prüfen (Absturz/Neuladen beim
      Einschalten im Test beobachtet, siehe Zur Prüfung)
- [ ] Wandersimulator: Position im Höhenprofil mitlaufen lassen; Pausen an Hütten (Tagesplan) übernehmen
- [x] Nichts scheint durch Berge, Ruckeln reduziert, „Welt im Speicher“ (Jan, 13.12., DECISIONS Nr. 105): verdeckte
      Zeichen nicht klickbar, Marker hinter dem Relief unsichtbar; Vorladen einer Sphäre um die Sicht (1,5 GB Deckel);
      langsame Bilder (> 33 ms) 11,7 % → 4,8 %
- [ ] 3D-Schwenk bleibt am schwächsten (Grindelwald 13 % > 33 ms). Grund: Der Weg führt über den geplanten Ring
      hinaus. Mögliche Abhilfen: Sphäre beim Schwenk weiter voraus planen oder Kacheln gestaffelt übernehmen (pro
      Bild höchstens N Kacheln an die GPU).
- [ ] RSS in Jans App nach einer Stunde Nutzung prüfen. Der Webview-Prozess wächst auch ohne Sphäre, in der
      Messung von 1,9 auf 8,5 GB über 18 Fahrten.
- [ ] Hart wirkender Wechsel zwischen Detailstufen: Überblenden (raster-fade-duration / Symbol-Fade) bewusst
      einstellen, sobald genug Kacheln im Speicher sind.
- [x] Seilbahnen vollständig und richtig (Jan, 13.12., DECISIONS Nr. 106): Abgleich OSM ↔ swissTLM3D „Übrige Bahnen“
      ↔ BAV-Haltestellen (`python -m pipeline.lifts`, Bericht `pipeline/cache/lifts/check.json`); 807 Seilbahnen
      mit vermessenen Stützen und Seilhöhen, Seil unter Gelände 307 → 15 Bahnen; Skilifte im Ski-Modus (1'160)
  - [ ] Offen: 4 Bahnen in OSM stillgelegt, in swissTLM3D/BAV in Betrieb (Braunwald Gumenbahn, Seblengrat,
        Niederschlacht–Hüttenberg; Verbier Savoleyres) – Betreiber prüfen
  - [ ] Offen: 3 Verläufe weichen > 45 m von swissTLM3D ab (Wixi–Fallboden 74 m, Les Esserts–Les Planards 62 m,
        Télésiège des Joux) – OSM gezeigt, ungeprüft
  - [ ] Offen: Info-Fenster der Bahnen kann oben aus der Karte ragen (Station nahe am oberen Rand)
  - [x] „Offen: Masthöhen fehlen in OSM“ (Nr. 75) erledigt durch swissTLM3D-Seilhöhen
- [x] Wege-Engine (Jan, 13.12.): alle begangenen Wege und Pfade in den Bergen finden, auch nicht erfasste; Quellen
      zusammenführen (swissTLM3D, OSM, Landeskarte, SWISSIMAGE-Luftbild, Höhenmodell); erkannte Pfade anders gefärbt
      und als „Schätzung“ mit Sicherheit gekennzeichnet; Untergrund (Fels, Geröll, Wiese, Gletscher), Steilheit, Höhe,
      Ausgesetztheit einstufen; nur offene Lizenzen
  - [x] Stufe 1: Vektorquellen verschmolzen – volles swissTLM3D (TLM_STRASSE) per Range-Abruf, Abgleich mit OSM,
        Herkunft je Abschnitt im Graph; Karte: nur OSM petrol, nur swissTLM3D pflaume; Planer wie Kat. 3 mit
        Schalter „Nicht signalisierte Wege im Planer“ (Nr. 108)
  - [x] Stufe 2: Luftbild-Pilot Glaubenbielen/Schafnase gemessen – Prüfhälfte 35 % Treffer bei 16 Fehlalarmen/km²,
        Ziel ≤ 0,5 → nicht übernommen, dokumentiert (Nr. 108)
  - [x] Stufe 3: Einstufung je Abschnitt (Untergrund aus Bodenbedeckung, Neigung, Querneigung, Höhe, T-Schätzung
        mit Gründen und Sicherheit), OSM sac_scale hat Vorrang (Nr. 108)
  - [ ] Stufe 3 verbessern: Regeln gegen OSM sac_scale nachschärfen (heute 34 % genau, 80 % ±1 Stufe; T1 oft zu
        hoch, Alpinwanderwege oft zu tief); swissALTI3D landesweit statt z13 prüfen (Datenmenge!)
  - [ ] Stufe 2 später neu versuchen: mehrere SWISSIMAGE-Jahrgänge, Rinnen aus swissALTI3D, Abgleich mit
        Gegenhang-Schatten; erst wenn Fehlalarme ≤ 0,5/km² in der Prüfhälfte
  - [ ] Geologie (GeoCover) für Felsart/Brüchigkeit prüfen – bisher nicht verwendet
- [x] Schlussprüfung der Berechnungen (Jan, 13.12.): Gehzeit, Auf- und Abstieg, Distanz aller Routen gegen
      Betreiberangaben geprüft, Regel korrigiert (DECISIONS Nr. 109), GPX 1.1 gegen XSD validiert
- [ ] Wegnetz-Kacheln (`python -m pipeline.trailgraph`) neu bauen: Kanten-Gehzeiten (A*-Kosten) und Kanten-Auf/Ab
      noch nach alter Regel; die angezeigten Werte des Planers rechnen schon neu (Profil der Strecke)
- [ ] `pipeline/report.md` zeigt bis zum nächsten vollen Build noch die alten Auf-/Abstiegswerte
- [ ] Gespeicherte eigene Routen (`wr.ownroutes.v1`, user.db) tragen Kennzahlen nach alter Regel, bis sie neu
      berechnet/gespeichert werden – prüfen, ob die Liste „Meine Routen“ gespeicherte oder neu gerechnete Werte zeigt
- [ ] Höhenprofil-Diagramm (`src/ui/profile.ts`) und Detail-Zeile 463 formatieren Zahlen noch mit eigenem
      `Intl.NumberFormat` (in Chromium evtl. „1’234“ statt „1'234“) → auf `fmtInt` umstellen
- [ ] GPX-Import in Garmin Connect, SchweizMobil-App, Komoot, OsmAnd von Hand testen (strukturell geprüft, kein Upload)
- [x] Gipfelbuch (Jan, 13.12.): eigene Seite `gipfelbuch.html`, Gipfel aus swissNAMES3D suchen oder aus dem
      Gipfel-Fenster der Karte eintragen, Berglinie nach Zeit und Höhe, Kennzahlen, Karte, Liste nach Jahr; nur
      lokal, Export/Import, in „Meine Daten“ enthalten (Nr. 104)
  - [ ] Später, noch nicht umsetzen: gelaufene Wanderrouten ins Gipfelbuch eintragen
  - [ ] Von Hand prüfen: in der Desktop-App hin und zurück navigieren (Fenster, user.db-Spiegel nach Neustart),
        Speichern-Dialog beim Export
  - [ ] Gipfel aus der Karte: Name/Höhe der Basiskarte mit swissNAMES3D abgleichen (gleicher Name ≤ 150 m),
        damit beide Wege dieselbe Quelle haben
  - [ ] Berglinie als Bild teilen/drucken (SVG/PNG-Export), auf Wunsch
  - [ ] Gipfelbuch-Seite in die Offline-Vorabladung (Service Worker precache), falls gewünscht
- [x] Hütte, Restaurant oder Haus eindeutig erkennen (Jan, 13.12.): drei Zeichen (Übernachten + Essen, nur Essen,
      unbewartet), Haus ab Zoom 14,5 eingefärbt, Zustand am Plantag, Info-Fenster (Nr. 103)
  - [ ] Hütten: Bewartungszeiten aus hut-reservation.org/SAC prüfen (Nutzungsbedingungen klären), damit „geschlossen“
        auch ohne OSM-Öffnungszeiten stimmt
  - [ ] Routen-POI-Liste („Unterwegs“): dieselben drei Kategorien und Übernachten/Essen-Zeilen zeigen
        (`data/huts.json` per OSM-ID nachschlagen)
  - [ ] Hotels/Restaurants ohne Gebäudezuordnung (Punkt zwischen zwei Häusern) – evtl. OSM-Gebäudeumriss mitliefern
  - [ ] Von Hand prüfen: Zeichen am Handy (Tippfläche), Legende im Dunkelmodus
  - [ ] Hütten: nur 13 % haben `opening_hours` (oft Freitext); Hüttenwebsites/SAC als Quelle prüfen; kantonale
        Feiertage
- [x] Desktop-App: GPX speichern und „Link öffnen“ im Tauri-Fenster – `tauri-plugin-dialog`/`-opener` aus eigenen
      Rust-Befehlen (Nr. 73); Dialog und Systembrowser noch von Hand prüfen
- [x] „Aufs Handy“: Tagesplan als Kalendereintrag (.ics) (Nr. 77); offen: Import in Apple/Google Kalender/Outlook
      und den Speichern-Dialog der Desktop-App von Hand prüfen
- [ ] Echte 3D-Vegetation nur mit 3D-Daten prüfen (z. B. swisstopo 3D-Tiles) – 2D-Textur wurde verworfen
- [ ] Fotorealistische Nahansicht: Luftbild auf dem Gelände bei Nahzoom als Standard? (Entscheid Jan)
