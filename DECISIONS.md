# Entscheidungen und Annahmen

Format: Datum · Entscheidung · Begründung. Offene Annahmen sind als **Annahme** markiert.

## Phase 1 (2026-12-12)

1. **Frontend: Vite + TypeScript ohne Framework.** Der Funktionsumfang (Liste, Filter, Karte, Profil) ist mit
   schlanken Modulen gut beherrschbar; kein Framework-Overhead, einfacher statischer Build.
2. **Karte: MapLibre GL JS 6** statt Leaflet. Gründe: gewünschte **3D-Ansicht** (Terrain + Neigung),
   späterer Offline-Modus mit PMTiles/Vektorstil (Phase 6), GPU-Rendering vieler Tracks.
   MapLibre 6 liefert den Web-Worker als eigenes ES-Modul; er wird über `?worker&url` von Vite gebündelt
   (`src/map/createMap.ts`).
3. **Basiskarten:** swisstopo-WMTS in EPSG:3857 — Landeskarte farbig (`ch.swisstopo.pixelkarte-farbe`),
   Luftbild (`ch.swisstopo.swissimage`), Overlay Wanderwege (`ch.swisstopo.swisstlm3d-wanderwege`).
   Die Quellen sind auf die swisstopo-Abdeckung begrenzt (`bounds`), weil Kacheln ausserhalb HTTP 400 liefern
   (fiel bei geneigter 3D-Ansicht auf).
4. **3D-Relief:** Terrain-RGB aus den AWS-Open-Data „Terrain Tiles“ (Terrarium-Kodierung), ohne API-Schlüssel.
   swisstopo bietet kein Terrain-RGB für MapLibre an (nur Quantized Mesh für Cesium). Das Relief dient nur der
   Darstellung; **Höhenwerte für Kennzahlen kommen ausschliesslich aus der swisstopo-Profil-API** (Phase 3).
   Standard: 2D, 3D per Schalter (Überhöhung 1.3, Neigung 60°).
5. **Keine Webfonts, kein CDN.** Systemschriften; alle JS/CSS lokal gebündelt. Einzige externe Anfragen sind
   die Kartenkacheln (Leitplanke „kein Tracking“).
6. **Design-Tokens** in `src/styles/tokens.css` (Primitive → Semantik), Hell/Dunkel über
   `prefers-color-scheme`, Bewegung aus bei `prefers-reduced-motion`, Bedienelemente ≥ 44 px.
   Akzent Signalorange `#C2410C` (Kontrast auf Weiss ≥ 4.5:1), Links/Fokus Petrol `#0E7490`.
   SAC-Farben angelehnt an die Schweizer Wegmarkierung (gelb / weiss-rot-weiss / weiss-blau-weiss).
   Der automatische Vorschlag des Design-Skills (Storytelling-Layout, verspielte Schrift) passte nicht zu einer
   kartenzentrierten Arbeitsoberfläche und wurde nur in der Farbidee (Orange + Kartentürkis) übernommen.
7. **Layout:** Desktop Liste links (340–420 px) und Karte rechts; ≤ 800 px Karte oben (55 dvh), Liste darunter.
8. **Wanderwege-Overlay** standardmässig an, mit zoomabhängiger Deckkraft (0.45 bei z7 → 0.9 bei z11), damit die
   Übersicht lesbar bleibt.
9. **Python-Pipeline** in `.venv` (nicht versioniert); Abhängigkeiten `requirements.txt`, Lint mit ruff.
10. **Git:** lokales Repo; Push auf GitHub erst bei Meilensteinen.

## Nach Phase 1 (2026-12-12, Entscheid Jan)

11. **Release als Desktop-App mit Tauri 2** für macOS (`.dmg`, Universal: Apple Silicon + Intel) und Windows
    (`.msi`/`.exe`). Gebaut über GitHub Actions auf `macos-latest` und `windows-latest`, veröffentlicht als
    GitHub-Release (Push erst zu diesem Meilenstein). Die App bündelt Frontend und Daten; nur die Kartenkacheln
    kommen aus dem Netz (mit Phase 6 auch offline). **Annahme:** zunächst unsigniert. Beim ersten Start
    erscheint dann eine Warnung von Gatekeeper (Mac) bzw. SmartScreen (Windows). Signieren ist später möglich,
    braucht aber einen Apple-Developer-Account bzw. ein Code-Signing-Zertifikat.
    Folge für das Frontend: keine Annahmen über `http://localhost`; Daten relativ laden, `localStorage`
    bleibt in der App-Webview erhalten. MapLibre läuft in WKWebView (Mac) und WebView2 (Windows).
12. **Zusatzfunktionen in Phase 4/5 eingeplant:** eigene Sterne-Bewertung, Status „erledigt“ (mit Datum) und
    „will ich noch“, beides lokal gespeichert mit JSON-Export/-Import. Je Route Links auf offizielle Seiten
    (SchweizMobil, map.geo.admin.ch). Hütten und Restaurants entlang des Tracks aus OSM (Overpass, ODbL), in der
    Pipeline vorberechnet. Keine fremden Fotos oder Bewertungen übernommen (Scraping ausgeschlossen), nur Links.

## Phase 2 (2026-12-12)

13. **Kein Prototyp, Routenliste neu** (Entscheid Jan: „Bau die einfach neu“). `pipeline/seed_routes.yaml`
    enthält 32 bekannte, beschilderte Tageswanderungen aus allen Landesteilen (T1–T4). Die Liste besteht nur aus
    Suchhinweisen (Namen, Ortsnamen, erwarteter SAC-Grad und Form zum Abgleich), sie enthält keine Kennzahlen.
    Der Abgleich gegen Prototyp-Richtwerte (Auftrag Abschnitt 5.5) entfällt. Stattdessen vergleicht der Report
    den OSM-SAC-Grad mit dem Seed-Hinweis (⚠ bei Abweichung).
14. **OSM lokal aus dem Geofabrik-Auszug statt Overpass.** Am 2026-12-12 waren die öffentlichen Overpass-Server
    überlastet (HTTP 502) oder defekt. Der Betreiber verweist für automatisierte Abfragen ausdrücklich auf eine
    eigene Instanz. Die Pipeline lädt deshalb einmalig `switzerland-latest.osm.pbf` (553 MB, MD5-geprüft,
    `python -m pipeline.fetch_osm`) und liest ihn mit pyosmium. Gleiche Quelle und Lizenz (ODbL), aber ohne
    Lastprobleme. Reproduzierbar: Datenstand und MD5 stehen im Report. Zwischenergebnisse liegen in
    `pipeline/cache/osm/`, danach läuft alles offline. Die PBF und der Wege-Cache (14 MB) sind nicht versioniert,
    der Relations-Cache (2,6 MB) und die HTTP-Antworten (1,5 MB) schon.
15. **Ortsauflösung über den swisstopo SearchServer** (swissNAMES3D). Die Suche ist unscharf (aus „Bachalpsee“
    wird „Jaggisbachau“). Ein Treffer zählt deshalb nur, wenn der Objektname den Suchbegriff enthält.
    Infrastruktur wie Kläranlagen oder Strassen wird übersprungen. Seeds können die Objektart vorgeben
    (`"Gipfel: Klingenstock"`). Die Orte einer Route werden gemeinsam aufgelöst: die kompakteste Kombination,
    mit 500 m Abzug je Rangplatz. Amtliche Namen gehen vor, also „Bachsee“ statt „Bachalpsee“.
16. **Zuordnung einer OSM-Relation** (`pipeline/match.py`): Der Name passt (Regex), Start und Ziel liegen an den
    Track-Enden (Toleranz `min(1500 m, 300 m + 0,35 × Luftlinie)`), alle Zwischenpunkte liegen ≤ 600 m am Track,
    Rundwege sind geschlossen. Eine Relation, die länger als die Route ist, wird zwischen Start und Ziel
    ausgeschnitten („Teilstück“). Lücken in der Relation werden über das Wegnetz geschlossen und ausgewiesen.
    Bei mehr als 15 % Ergänzung gilt die Relation als unbrauchbar. Mehrere Treffer: Bei ≥ 80 % deckungsgleicher
    Geometrie ist es derselbe Weg, sonst „mehrdeutig“ und kein Raten.
    Seiten-Rollen (`alternative`, `excursion`, `approach` …) werden ignoriert.
17. **Routing-Fallback** (`pipeline/route_graph.py`): Dijkstra auf OSM-Wegen. Kostenfaktoren: Wege in irgendeiner
    Wanderrelation ×0,7, Pfade/Fusswege/Feldwege ×1,0, Nebenstrassen ×1,6, Durchgangsstrassen (tertiary/secondary)
    ×2,5. Letztere sind nötig, weil Wanderwege in Dörfern oft auf der Strasse laufen und Trottoirs kaum erfasst
    sind. Die publizierte Distanz ist immer die echte geodätische Länge. Ein Punkt wird nur an
    Netzkomponenten ≥ 500 Knoten angehängt (≤ 1000 m Abstand). Ist der Weg länger als 2,5 × Luftlinie, gilt das
    als **Umweg-Verdacht** und die Route bleibt offen. Geroutete Tracks sind Näherungen und im Report als
    „manuell prüfen“ markiert. In der App werden sie höchstens `computed`, nie `verified`.
18. **Redaktionelle Pins** (`osm_relation:` im Seed) nur nach Sichtprüfung und mit Begründung im Seed.
    Bisher zwei: Morteratsch (der Gletscher-Ortspunkt liegt 4 km auf dem Eis) und Torrent-Neuf (das Suonen-Ende
    ist kein eigener Ort im Index). Im Report steht dann „Relation redaktionell festgelegt“.
19. **SAC-Grad** = höchster `sac_scale` der verwendeten OSM-Wege (Mapping laut OSM-Wiki). Die Anteile je Grad
    nach Länge stehen im Track. Wege ohne `sac_scale` zählen als „ohne Angabe“ und nicht als T1.

## Phase 3 (2026-12-12)

20. **Ablauf ohne Zwischenstopps** (Entscheid Jan, 2026-12-12: „automatisch bis zum Ende durchmachen“).
    Die Phasen 3 bis 7 laufen ohne Freigabe zwischen den Phasen. Annahmen stehen weiterhin hier.
21. **Höhenprofil:** swisstopo `profile.json`. Die API akzeptiert nur LV95/LV03 und höchstens 5000 Punkte.
    Der Track wird nach LV95 umgerechnet (pyproj, EPSG:2056) und alle 10 m abgetastet (bei sehr langen Tracks
    gröber); mit `distinct_points=true`. Höhenmodell `COMB` (swissALTI3D 2 m bzw. DHM25).
    Auf- und Abstieg: gleitender Mittelwert über 5 Punkte (±20 m), dann Hysterese mit 5 m Schwelle. Kontrolle:
    Eiger Trail 88 m Auf- und 779 m Abstieg.
22. **Gehzeit:** Wanderzeit-Formel SchweizMobil/Schweizer Wanderwege, Steigungspolynom, 4,2 km/h in der Ebene.
    Die Koeffizienten sind nur im swisstopo-Code öffentlich (web-mapviewer `hikingTime`, Kommentar
    „Schweizmobil“). Das offizielle Handbuch (ASTRA/SAW 2013) bestätigt die 4,2 km/h, das GIS-Verfahren und die
    Rundung auf 5 min. Der im Auftrag genannte **„Leistungskilometer“ wird nicht verwendet**: Dafür gibt es
    keine offizielle Schweizer Quelle, und die Wanderwege nutzen ihn für Wegweiser nicht (Recherche
    2026-12-12). Eigene Wahl: Das Profil wird zu Segmenten von 50 m zusammengefasst, sonst würde Rauschen im
    Höhenmodell die Zeit aufblähen. Hin und zurück = Zeit hin + Zeit zurück. Die Anzeige rundet wie Wegweiser.
    Grenze: Für sehr steile oder ausgesetzte Wege (T4+) bestimmen die Wanderwege die Zeit „nach Erfahrung“. Die
    Formel unterschätzt dort; die App weist bei T4+ darauf hin.
23. **Distanz für „hin und zurück“** = 2 × Track, Auf- und Abstieg jeweils die Summe beider Richtungen.
    Die Routenform (Strecke oder hin und zurück) stammt aus dem Seed, ausser bei geschlossenem Track (Rundweg).
24. **Saison und Familientauglichkeit: `null` („ungeprüft“)** für alle Routen. Es gibt keine offene,
    nachvollziehbare Quelle; offizielle Angaben (z. B. SchweizMobil) dürfen nicht gescrapt werden. Der
    Monatsfilter blendet deshalb nichts aus, sondern zeigt die Saison als ungeprüft (siehe Phase 4).
25. **`verification`:** Alle Routen mit Track sind `computed`, weil die Gehzeit immer berechnet ist
    (Auftrag 4). Wie gut der Verlauf belegt ist, zeigt das Zusatzfeld `track_method`
    (`relation`/`clipped`/`routed`), dazu `checks`. Ohne Track: `unverified`.
26. **POIs** aus dem OSM-Auszug: Hütten (alpine/wilderness_hut), Restaurants/Cafés, Bahn-/Bergbahnstationen,
    Haltestellen (nur ≤ 400 m von Start/Ziel), Trinkwasser, benannte Aussichtspunkte. Sie zählen, wenn sie
    höchstens 250 m vom Track entfernt liegen, Stationen bis 400 m. Gespeichert mit km-Position, OSM-Link und
    ausgewählten Tags. „Highlights“ und „Hinweise“ werden nur aus diesen Daten erzeugt (höchster Punkt, Hütten,
    ÖV, SAC-Hinweis), ohne erfundene Beschreibungen.
27. **Links:** map.geo.admin.ch (Format aus dem web-mapviewer-Code), SchweizMobil-Karte (Parameter aus dem
    App-Code, nicht offiziell dokumentiert), OpenStreetMap. **SBB- und MeteoSchweiz-Deep-Links weggelassen**: Das
    Format für „nur Ziel“ ist nicht bestätigt, und MeteoSchweiz braucht einen undokumentierten Orts-Slug.
28. **Schema:** `data/routes.schema.json` (JSON Schema 2020-12). Die Pipeline prüft vor dem Schreiben, pytest
    prüft die versionierte Datei. Erweiterungen gegenüber dem Auftrag: `track_method`, `osm_relation`,
    `high_point_m`, `low_point_m`, `sac_share`, `poi_counts`, `links`, `checks`. `sac`, `start`, `end` sind bei
    offenen Routen oder fehlender OSM-Angabe `null`.

## Phase 4/5 (2026-12-12)

29. **Frontend in zwei parallelen Arbeitspaketen (Subagenten)** mit festen Dateigrenzen und vorab
    festgelegtem Vertrag (`src/types.ts`, `src/state/store.ts`, Stub-Signaturen):
    A) Filter, Liste, Vergleich, Nutzerdaten, Logik (Filter/Sort/LV95/GPX/Import-Export) mit Tests;
    B) Karten-Layer, Detailansicht, Höhenprofil, POIs, Quellenpanel. Integration und Review macht der
    koordinierende Agent.
30. **Zustand:** ein kleiner eigener Store (`subscribe`/`setState`), Persistenz von Filtern, Sortierung und
    Nutzerdaten im `localStorage` mit try/catch. Nutzerdaten: Bewertung 1–5, „erledigt am“, „will ich noch“,
    Merkliste, Notiz. Export/Import als JSON.
31. **Saison- und Familienfilter** bleiben sichtbar, sind aber ehrlich beschriftet: Ohne Daten blendet der
    Monatsfilter nichts aus, und „familientauglich“ ist deaktiviert mit Hinweis (Nr. 24).
32. **Startorte für die Luftlinie** (9 Städte): Siedlungspunkt laut swisstopo-Suche (`src/logic/cities.ts`).
33. **Daten im Build:** Ein Vite-Plugin kopiert `data/` nach `dist/data/`. Das Frontend lädt relativ (`./data/…`),
    damit funktionieren Dev-Server, statisches Hosting und die Desktop-App gleich.

## Phase 6 (optional) – nicht umgesetzt

34. **Offline-Basiskarte nicht gebaut.** Gründe: Eine Vektor-Basiskarte der Schweiz als PMTiles (Protomaps/
    OpenMapTiles-Schema) bis Zoom 15 umfasst mehrere hundert MB. Sie würde die Desktop-App entsprechend
    vergrössern und braucht zusätzlich eigene Glyphen, Sprites und einen eigenen Stil. Optisch wäre sie nicht
    die gewohnte swisstopo-Landeskarte. swisstopo bietet einen Vektor-Basiskartendienst an, aber kein offizielles
    Offline-Paket in der passenden Form. Möglicher Weg: `pmtiles extract` aus einem Protomaps-Build mit der
    Schweizer BBox, MapLibre-Protokoll `pmtiles://`, lokaler Stil, Wanderwege aus dem vorhandenen OSM-Auszug als
    eigene Vektorschicht, Umschalter „Offline-Karte“. Ohne Netz funktionieren schon heute Liste, Filter, Detail,
    Profil, GPX und Vergleich; es fehlen nur die Kacheln.

## Phase 7 (2026-12-12)

35. **Desktop-App mit Tauri 2.13** (`src-tauri/`), ohne eigene Rust-Befehle und Plugins, IPC nur mit
    `core:default`. Strikte CSP: Skripte nur aus der App, Bilder und Verbindungen nur zu swisstopo-WMTS und dem
    Geländemodell (s3.amazonaws.com), Worker aus `blob:`/`self`.
    Bundles: macOS `.dmg`/`.app` (Universal-Build, macOS ≥ 11), Windows NSIS `.exe` + `.msi`
    (WebView2-Bootstrapper). Kennung `ch.wanderrouten.app`.
36. **Builds über GitHub Actions** (`release.yml`, tauri-action) auf `macos-latest` und `windows-latest`, ausgelöst
    durch einen Tag `v*`. Daneben `ci.yml` für Lint, Tests und Build (Web und Pipeline offline).
    Lokal auf Linux nur `cargo check`; macOS/Windows-Bundles lassen sich unter Linux nicht bauen.
37. **Unsigniert** (Annahme Nr. 11). Die Anleitung für Gatekeeper und SmartScreen steht im README und im
    Release-Text.
38. **GitHub-Repository privat** (`wanderrouten-schweiz` im Konto des angemeldeten `gh`-Nutzers). Annahme: Jan
    hat Name und Sichtbarkeit nicht vorgegeben, privat ist die vorsichtige Wahl und lässt sich jederzeit auf
    öffentlich umstellen. Gepusht wird erst beim Meilenstein (Release), gemäss globaler Regel.

## Nachtrag v0.2.0 (2026-12-12)

39. **Saison und Familientauglichkeit als gekennzeichnete Schätzung** (Wunsch Jan, 2026-12-12: „immer
    automatisch die Saison mitprüfen“). Ersetzt Nr. 24 und 31. Eine offene Quelle gibt es weiterhin nicht. Die
    Pipeline (`pipeline/season.py`) leitet die Saison aus dem höchsten Punkt (swisstopo-Höhenmodell) ab, nach
    einer **eigenen Faustregel**: bis 1000 m ganzjährig, bis 1500 m Apr–Nov, bis 2000 m Jun–Okt, bis 2500 m
    Jul–Okt, darüber Jul–Sep.
    Familientauglich (Schätzung) heisst: SAC T1/T2, Gehzeit ≤ 3 h, Auf- und Abstieg je ≤ 500 m.
    Die App beschriftet beides überall mit „Schätzung“ oder „geschätzt“, auch im Quellenpanel mit Verweis auf
    die Regel. Sie prüft **automatisch gegen das heutige Datum** („jetzt Saison“ bzw. „Dez: ausserhalb“) und
    erinnert an die Schneelage vor Ort. Der Monats- und der Familienfilter wirken jetzt.
    - **Nachtrag (Stand 13.12.2026, Nr. 112):** Der Saisonfilter ist ein Monatsraster (J–D, mehrere wählbar; eine
      Route passt, wenn einer der gewählten Monate in ihrer geschätzten Saison liegt) mit „Jetzt“ (aktueller Monat
      und die zwei folgenden, auch die Vorgabe beim ersten Start, `currentSeason`) und „Alle Monate“. Derselbe
      Monat steuert die Jahreszeit der Landschaft (`landscapeMonth`, Nr. 84) und die Winter-Ebenen (Nr. 95).
40. **„Will ich“ und „Gelaufen“ direkt auf jeder Routenkarte** (Wunsch Jan, 2026-12-12). „Gelaufen“ speichert
    das heutige Datum und entfernt „will ich“; das Datum lässt sich in der Detailansicht ändern. Alles liegt
    lokal (`localStorage`) und lässt sich über „Meine Daten“ als JSON exportieren.

## Ausbau v0.3 – tausende Routen (2026-12-12)

41. **Katalog aus OSM** (Wunsch Jan, 2026-12-12: „Tausende Routen sind kein Problem … erarbeite Stück für Stück
    alle Wanderrouten“). Drei Stufen (`tier`):
    - **empfohlen:** kuratierte Klassiker, jeweils mit öffentlicher Quelle (`why_url`);
    - **schweizmobil:** offizielles signalisiertes Netz „Wanderland Schweiz“ (Betreiber/Website an der
      OSM-Relation);
    - **osm:** weitere benannte Wanderrelationen (nwn/rwn/lwn/iwn).

    Regeln und Zähler stehen in `pipeline/catalog.py` und `pipeline/report.md`. Annahmen: Tagesetappen von
    2–45 km, bei osm erst ab 4 km, weil kürzere Relationen meist nur Wegweiser-Abschnitte sind. Lücken
    höchstens 300 m bzw. 5 %. Mindestens 80 % in der Schweiz (Kantonsgrenzen swisstopo). Duplikate (gleiche
    Enden, Länge ±10 %) werden entfernt, die höhere Stufe bleibt.
42. **„Gut bewertet“ lässt sich mit offenen Daten nicht belegen** (Bewertungsportale sind nicht offen). Als
    belegbare Signale dienen:
    - die redaktionelle Empfehlung mit Quelle;
    - ein Wikidata-Eintrag der Route („bekannt“);
    - Aussichtspunkte und benannte Gipfel am Weg (OSM, ≤ 250 m), Grundlage des Filters „Aussicht“;
    - ÖV-Anschluss an Start und Ziel.

    Die eigene Bewertung bleibt in der App.
43. **Datenformat für tausende Routen:** `routes.json` enthält nur die Übersicht (ca. 1 KB je Route). Quellen,
    Links, Hinweise und SAC-Anteile stehen in `data/tracks/<id>.geojson` (`properties.detail`). Tracks werden mit
    Douglas–Peucker 3 m und 5 Nachkommastellen gespeichert; Kennzahlen werden auf voller Auflösung berechnet.
    Die Höhenprofil-Antworten der Katalogrouten liegen gzip-komprimiert in `pipeline/cache/http-bulk/` und
    sind nicht versioniert (zu gross); ein Neuaufbau holt sie bei swisstopo neu.
44. **„Start ab“:** jeder Bahnhof der Schweiz (`data/places.json`, OSM railway=station/halt) oder der eigene
    Standort (nur auf Klick, bleibt lokal), Radius als Luftlinie zum Routenstart. ÖV-Reisezeiten sind nicht
    eingebaut: Dafür gibt es keine offene Schnittstelle ohne Schlüssel, und die App läuft lokal. Der Filter
    „ÖV am Start“ zeigt nur, ob eine Haltestelle in der Nähe liegt.
45. **Betreiberangaben** (`distance`/`ascent`/`duration` an der OSM-Relation) werden separat als „Angabe
    Betreiber (OSM)“ gezeigt, nur zum Vergleich. Sie beziehen sich teils auf die ganze Route statt auf die
    Etappe.

46. **Höchstens 1'000 Routen** (Wunsch Jan, 2026-12-12: „nur die absoluten Spitzen … bis maximal 1000“).
    Alle kuratierten Empfehlungen (134) sind gesetzt. Die übrigen Plätze vergibt ein **Auswahlwert** 0–100
    (`pipeline/catalog.py`, `score_route`) aus belegbaren Signalen:
    - Stufe und Netz-Ebene;
    - Wikidata-Eintrag;
    - Aussichtspunkte und Gipfel am Weg;
    - Höhe und Relief;
    - ÖV an Start und Ziel;
    - Tageslänge 6–22 km;
    - Einkehr.

    Jede Region erhält zuerst mindestens 25 Routen. Der Wert ist keine Bewertung. Er sortiert „Relevanz“ und
    steht dezent in der Detailansicht.
47. **Karte für 1'000 Routen:**
    - Zoom 5,5–18,5 innerhalb der Schweiz; Landeskarte bis z18, Luftbild bis z20; Taste „Ganze Schweiz zeigen“.
    - Startpunkte bis z8 als Zahlen-Gruppen; Linien ab z8, kräftiger mit weisser Kontur.
    - Das swisstopo-Wanderwegnetz ist standardmässig aus, weil seine roten und gelben Linien die
      Routenfarben überdecken; per Knopf zuschaltbar.
    - Legende standardmässig eingeklappt; optionale 2D-Schattierung.
    - 3D: Überhöhung 1,4, Neigung 60°, Himmel und Dunst.
    - „Route in 3D ansehen“ blickt vom Tal zum Berg (vom tiefsten zum höchsten Punkt des Profils). Lange Grat-
      oder Talrouten zeigt die Kamera von der Seite. Das Zentrum wird auf Geländehöhe angehoben.
    - Ohne Bewegung bei `prefers-reduced-motion`.
49. **Realistischeres 3D** (Wunsch Jan, 2026-12-12: „ich erkenne einen Berg, der sieht realistisch aus“).
    - Beim Einschalten von 3D wechselt die Karte automatisch aufs swisstopo-Luftbild. Die Landeskarten-
      Beschriftung würde auf den Hängen verzerrt. Beim Ausschalten kommt die vorherige Karte zurück.
    - Weiche, mehrseitig beleuchtete Schattierung über dem Luftbild, damit Grate und Rinnen plastisch wirken.
    - Höhenmodell bis Zoom 15 statt 13: beim Hineinzoomen lädt das Relief feiner nach.
    - Überhöhung 1,15 statt 1,4, also nahe an den echten Proportionen; Neigung 65° (bis 85° möglich).
    - Alpiner Himmel mit Dunst zum Horizont; ferne Ketten verblassen.
    - Namen (swissNAMES3D) nur im flachen Luftbild, in 3D nicht (gestreckt).
50. **Sterne pro Route** (Wunsch Jan, 2026-12-12: „Sternesystem anhand der Bewertungen“).
    Für die Schweiz gibt es keine offenen, frei nutzbaren Nutzerbewertungen von Wanderrouten. Die Bewertungen
    von Portalen wie MySwitzerland, Komoot oder Outdooractive sind nicht frei lizenziert. Übernehmen oder
    erfinden widerspräche der Regel „keine erfundenen Daten“.
    - Die App zeigt deshalb **App-Sterne** (3–5 in halben Schritten) aus dem Rang des Auswahlwerts (Nr. 46)
      unter den 1'000 Routen (`src/logic/stars.ts`):
      - oberste 10 % → 5;
      - nächste 20 % → 4,5;
      - nächste 30 % → 4;
      - nächste 25 % → 3,5;
      - Rest → 3.
    - Die Skala beginnt bei 3, weil alle 1'000 Routen schon eine Spitzenauswahl sind.
    - Überall steht „App-Wertung, keine Nutzerbewertung“. Die eigene Bewertung (1–5) bleibt getrennt sichtbar.
    - Filter „Sterne ab“; Sortierung „Beste zuerst (Sterne)“.
51. **Länge von–bis und Umkreis in km.**
    - Länge als Bereich (ab / bis) im Hauptbereich der Filter, nicht mehr unter „Weitere Filter“; Aufstieg
      ebenfalls dort.
    - Umkreis „Start ab“: freie Zahl 1–150 km plus Schieberegler (Marken 5–100 km), Luftlinie zum Routenstart.
    - **Nachtrag „Mit Bus und Bahn in …“ (Stand 13.12.2026, Nr. 112):** Knöpfe 30 min, 1 h, 1½ h, 2 h, 3 h setzen
      nur den Umkreis nach einer Faustregel (10 min Anlauf, danach ≈ 40 km/h Luftlinie inkl. Umsteigen;
      `src/logic/transit.ts`) – kein Fahrplan, so beschriftet („Luftlinie zum Startpunkt der Route“). Die echte
      Verbindung zeigt der Tagesplaner je Route (Nr. 63), die typische Reisezeit ab Zuhause Nr. 74.
52. **Höhe als Filter und Sortierung** (Wunsch Jan, 2026-12-12).
    - „Höhe“ bedeutet hier der **höchste Punkt der Route** (m ü. M., aus dem Höhenprofil von swisstopo).
      Er bestimmt Aussicht, Saison und Anspruch am stärksten.
    - Filter „ab“ und „bis“ in Stufen von 500 bis 3'000 m. Routen ohne bekannte Höhe fallen bei aktivem Filter
      heraus.
    - Sortierung „Höchster Punkt (hoch zuerst)“ und „(tief zuerst)“; unbekannte Werte stehen am Ende.
    - Kombinierbar mit „Start ab“ und Umkreis.
53. **Karte neu: nur das Wichtigste, realistisch in 3D** (Wunsch Jan, 2026-12-12).
    - **Drei Kartenarten:**
      - „Gelände“ (Standard): swisstopo-Luftbild mit weicher Reliefschattierung, 3D an.
      - „Plan“: Flächen und Linien der swisstopo-Basiskarte „leicht“ (Vektor), mit Höhenlinien und Relief.
      - „Wanderkarte“: die Landeskarte.
    - **Ebenen „Auf der Karte“** (einzeln zuschaltbar, gespeichert in `wr.map.v1`): Flüsse und Seen, Bahn und
      Bergbahnen (mit Bahnhöfen), Hauptstrassen, Orte und Gipfel (mit Höhe), Wanderwegnetz (standardmässig aus).
      Quelle sind die Vektorkacheln `ch.swisstopo.base.vt` (OGD), die Farben setzt die App je Kartenart selbst.
      Die Beschriftung ist Text der Karte selbst: Sie steht in 3D aufrecht, wird nicht verzerrt und überlappt
      sich nicht.
    - Die Beschriftung liegt über den Routenlinien, aber unter Startpunkten, Gruppen und der gewählten Route.
    - **Kompass:** grosse Nadel, zeigt die Blickrichtung (auch als Text), ein Klick richtet nach Norden aus.
    - **Begründung:**
      - Ein fertiges Kartenbild zeigt alles gleichzeitig und wird in 3D gestreckt.
      - Mit Vektordaten lässt sich steuern, was sichtbar ist.
      - Das Luftbild ist die realistischste frei verfügbare Oberfläche.
    - **Neue Quelle in der CSP:** `vectortiles.geo.admin.ch` (Kacheln, Schriften, Stil der Basiskarte).
54. **Anreise und Rückreise** in der Routendetail-Ansicht.
    - Inhalt: Start und Ziel mit ÖV-Haltestelle, dazu Links „Mit ÖV / mit dem Auto zum Start“ und „… zurück“.
    - Ausgangspunkt: der Ort aus „Start ab“. Ist keiner gesetzt, fragt der Routenplaner nach dem eigenen
      Standort; die Rückreise-Links fehlen dann.
    - **Ziel der Links: Google Maps.** Es ist der einzige Routenplaner mit öffentlich dokumentiertem Linkformat
      (`/maps/dir/?api=1&origin&destination&travelmode`). In die URL gehen nur Koordinaten. Geöffnet wird erst
      auf Klick.
    - **Kein SBB-Link:** Für den Fahrplan von SBB war kein offiziell dokumentiertes Linkformat auffindbar (die
      Seiten waren für automatische Abrufe gesperrt). Ein geratenes Format wird nicht verwendet.
55. **Design-Durchgang der Seitenleiste:**
    - kompakte Filter in Rastern; Quelle als drei Kacheln;
    - Kennzahlen der Routenkarten in einem Feld; Detailansicht mit klarer Rangordnung;
    - Handy ohne seitliches Scrollen;
    - Barrierefreiheit (Lighthouse) weiter 100.
    - **Nachtrag (Stand 13.12.2026, Nr. 112):** Ein Knopf am linken Kartenrand blendet die Seitenleiste aus und
      ein (mehr Platz für die Karte; gespeichert in `wr.panel.v1`, `src/ui/paneltoggle.ts`). Wird eine Route
      gewählt, kommt die Seitenleiste zurück, weil dort ihre Details stehen. Oben in der Leiste: „Eigene Route
      planen“ (Nr. 93) und „Mein Zuhause“ (Nr. 74), danach „Start ab“ und die Filter.
56. **Parkplätze an Start und Ziel** (Wunsch Jan, 2026-12-12).
    - Aus OSM: `amenity=parking` ohne private oder eingeschränkte Zufahrt (`access` ≠ private, no, customers,
      permit …), höchstens die zwei nächsten je Routenende innerhalb von 400 m.
    - Angezeigt bei „Anreise und Rückreise“ mit Entfernung, Gebühr (OSM-Tag `fee`, sonst „Gebühr
      unbekannt“), Kapazität und Park+Rail, sofern erfasst.
    - Der Auto-Link führt direkt zum Parkplatz.
    - Abdeckung: 807 der 1'000 Routen haben mindestens einen Parkplatz. Fehlt einer, steht „kein öffentlicher
      Parkplatz in OpenStreetMap erfasst“; das heisst nicht, dass es keinen gibt.
57. **Fehler bei Rundwegen behoben** (gefunden beim Parkplatz-Test, 2026-12-12).
    - **Vereinfachung (Douglas–Peucker):** Bei geschlossenen Wegen (Start = Ziel) war die Bezugslinie ein
      Punkt, alle Abstände wurden 0, und der Track fiel auf zwei Punkte zusammen. 60 Rundwege waren dadurch
      auf der Karte unsichtbar. Jetzt zählt in diesem Fall der Abstand zum Start/Ziel-Punkt.
    - **„ÖV am Start“ bei Rundwegen:** Eine Haltestelle beim letzten Kilometer zählt jetzt auch als
      Haltestelle am Start. 795 statt 768 Routen haben nun ÖV am Start.
    - Weil „ÖV am Start“ in den Auswahlwert eingeht, haben 9 Routen die Top 1'000 neu erreicht, 9 andere sind
      herausgefallen.
58. **Karte bewegen** (Wunsch Jan, 2026-12-12): Umschalter „Schieben / Drehen“ für die linke Maustaste,
    Shift + Ziehen macht das jeweils andere, Dreh- und Neige-Knöpfe unter dem Kompass (gedrückt halten =
    weiterdrehen). Der Zoom-Rahmen per Shift + Ziehen fällt dafür weg.
    - **Nachtrag (Stand 13.12.2026, Nr. 112) – ersetzt den Umschalter:** „Schieben / Drehen“ und die Dreh- und
      Neige-Knöpfe gibt es nicht mehr. Heute gilt der MapLibre-Standard: linke Maustaste schiebt, rechte Maustaste
      oder Ctrl + Ziehen dreht und neigt (Hinweis beim ersten Einschalten von 3D); Mausrad (ruhigere Rate 1/300),
      Doppelklick, Tasten +/− und Pfeile zoomen bzw. schieben. Rechts oben Kompass (Nr. 53), „Ganze Schweiz zeigen“
      und die Figur für den Wandersimulator (Nr. 107), unten links der Massstab, unten rechts der Hinweis „ohne
      Gewähr“ über den Quellenangaben (Nr. 112). Zoom 6,3–18,5. Die steilste Neigung folgt dem Zoom (50° unter
      Zoom 7,5, bis 85° ab Zoom 9, `maxPitchFor`), damit weit draussen weder Horizont noch Blattrand erscheinen.
      Relief massstabsgetreu, Überhöhung fest 1 (Nr. 89; ersetzt die zoomabhängigen Werte aus Nr. 47, 49 und 84);
      Detailstufen beim Zoomen Nr. 96. Code: `src/map/createMap.ts`.
59. **Gezeichnete Karte statt Luftbild als Standard** (Wunsch Jan, 2026-12-12).
    - „Karte“ = swisstopo Basiskarte leicht mit Relief, wirkt wie gezeichnet; Luftbild bleibt als dritte Wahl.
    - Ausland grau überdeckt (weniger Detail), Schweizer Grenze aus swissBOUNDARIES3D (vereinfacht 40 m,
      `pipeline/outline.py`). Ausserhalb eines Rechtecks um die Schweiz nur noch Papierfarbe: die Karte wirkt
      wie ein sauberes Blatt statt abgeschnitten.
    - Seen werden über Grenze und Luftbild hinweg in einem Stück gezeichnet (Léman, Lago Maggiore).
    - Strassen und Bahnen dünn und grau statt Signalfarben; die Routen sind die stärkste Farbe.
    - Laden: Verbindungen zu den Kachel-Servern werden früh geöffnet, mehr Zoomstufen bleiben im Cache.
    - Kartenwahl neu gespeichert (`wr.map.v2`), damit alle mit der gezeichneten Karte starten.
60. **Route abwählen**: Knopf × am Höhenprofil, Esc überall, Klick in die leere Karte. Ohne gewählte Route
    gibt es kein Höhenprofil.
61. **Landschafts-Highlights je Route (`scenery`)**

Neues Feld `scenery` in `routes.json`: sortierte Liste aus `"glacier"`, `"lake"`, `"panorama"`,
`"summit"`, `"waterfall"` (leer, wenn nichts zutrifft; `null` nur ohne Track). Grundlage ist
ausschliesslich der OSM-Auszug (Geofabrik), keine Bewertungen oder Fotos. Regeln (pipeline/scenery.py):

- **See** (`lake`): Ufer eines Gewässers `natural=water` (ohne `water=river|canal|stream|basin|…`)
  mit mindestens 5 ha Fläche liegt höchstens 300 m vom Track entfernt. Flächen werden mit pyosmium
  zusammengesetzt (geschlossene Wege und Multipolygone); die Ufer werden alle 40 m abgetastet.
- **Gletscher** (`glacier`): Rand eines `natural=glacier` mit mindestens 10 ha liegt höchstens
  1,5 km vom Track entfernt („in Sicht“, nicht „betreten“). Kleinere Firnflecken zählen nicht.
  Der Rand wird alle 100 m abgetastet.
- **Wasserfall** (`waterfall`): Knoten `waterway=waterfall` höchstens 200 m vom Track. Wasserfälle
  erscheinen auch als POI `waterfall` (höchstens 5 je Route, benannte zuerst).
- **Gipfel** (`summit`): benannter `natural=peak` höchstens 150 m vom Track (die Route berührt
  einen Gipfel).
- **Panorama** (`panorama`): Faustregel, keine Sichtbarkeitsberechnung: mindestens 2 benannte
  Aussichtspunkte/Gipfel höchstens 250 m vom Track, oder mindestens 1 davon und höchster Punkt
  ≥ 2000 m ü. M.

Die Abstände sind Schätzungen aus Randpunkten (Fehler ≤ halbe Abtastweite). Ein Track, der mitten
über einen sehr grossen Gletscher führt (> 1,5 km vom Rand), würde nicht erkannt. Gefundene Seen-
und Gletschernamen stehen zusätzlich im Detailtext „Highlights“. Quelle je Route:
`detail.sources[field=scenery]`. Die Auswahl der Top-1000 (Score) bleibt unverändert; `scenery`
fliesst nicht in den Score ein.

**Nachtrag (Stand 13.12.2026, Nr. 112):** Filter „Highlights“ mit fünf Knöpfen (Panorama, See, Gletschersicht,
Wasserfall, Gipfel); mehrere gewählt heisst, die Route muss **alle** haben (`src/logic/filter.ts`). Die
Bezeichnungen und Erklärungen stehen in `SCENERY_LABEL`/`SCENERY_HINT` (`src/types.ts`).

62. **Anzeige-Geometrie: jedes Wegstück nur einmal gezeichnet**

Distanz, Auf-/Abstieg, Gehzeit, Höhenprofil und POI-km werden weiterhin aus dem vollständigen,
begangenen Track berechnet. Nur die gezeichnete Geometrie in `data/tracks/<id>.geojson` und
`data/tracks-overview.geojson` lässt doppelte Stücke weg (pipeline/display.py):

- Der Track wird alle 5 m verdichtet. Ein Punkt gilt als Wiederholung, wenn ein früher gezeichneter
  Punkt höchstens 20 m entfernt liegt, parallel oder gegenläufig verläuft (Winkel ≤ ~45°) und
  entlang des Wegs mehr als 120 m zurückliegt (zwischen getrennten Teilstücken 40 m). Nur
  zusammenhängende Wiederholungen ab 100 m werden weggelassen (Spitzkehren, Kreuzungen bleiben).
- Hin-und-zurück-Routen (`type: "out-and-back"`) speichern ohnehin nur den Hinweg; neu sind Start
  A und Umkehrpunkt B ausgewiesen. Geschlossene Tracks, die zu ≥ 40 % auf demselben Weg zurückführen
  (geroutete „Rundwege“ wie Murgseen), zeigen nur den Hinweg und B dort, wo die Wiederholung beginnt.
- Seilbahnen, Gondeln, Sessellifte und Standseilbahnen, die Mitglied der OSM-Relation sind, werden
  aus der Linie geschnitten und separat als `aerial_segments` geliefert (gestrichelt, einmal).
  Das Routing nutzt nur `highway=*`-Wege und fährt nie Bahn; im aktuellen Auszug enthalten nur
  3 Wanderrelationen der Schweiz Bahn-Wege, keine davon in den Top-1000 (Feld überall leer).
- Die begangene Linie bleibt als `walked_geometry` (nur wenn sie von der Anzeige abweicht) für
  GPX-Export und Navigation erhalten.

Ergebnis im Auszug vom 2026-12-12: 49 von 998 Tracks bereinigt (Punkte dieser Tracks 12 980 → 10 614),
29 Tracks mit Umkehrpunkt (14 Hin-und-zurück, 15 Rückweg-auf-gleichem-Weg).

64. **Abgleich mit dem offiziellen Wanderwegnetz (swissTLM3D Wanderwege)** (Vorgabe Jan, 2026-12-12: „Die
    Routenführung muss auf Basis von echten Daten erfolgen … es darf niemals geraten werden, das ist
    sicherheitsrelevant.“).
    - **Quelle:** swisstopo swissTLM3D Wanderwege (STAC-Collection `ch.swisstopo.swisstlm3d-wanderwege`,
      GeoPackage LV95, Stand 2026-07-28, SHA-256 geprüft), OGD, © swisstopo. Das ist dasselbe Netz wie die
      Kartenebene „Wanderwegnetz“. 409'276 Linien mit der Kategorie Wanderweg / Bergwanderweg / Alpinwanderweg.
      Wird einmal geladen und einmal in ein kompaktes Format umgewandelt (`pipeline/cache/tlm/`, nicht
      versioniert). Gerechnet wird in LV95 (Meter); die Tracks werden mit pyproj nach LV95 projiziert.
    - **Anteil auf dem Netz (`trail_network` in `routes.json`):** Der begangene Track wird alle 10 m
      abgetastet. Ein Punkt höchstens 15 m vom offiziellen Netz entfernt gilt als „auf dem Wanderweg“.
      Ausgewiesen werden:
      - der Anteil 0–1;
      - Abschnitte abseits des Netzes ab 50 m Länge als km-Bereiche (Lücken unter 30 m werden zusammengefasst);
      - die km je Kategorie.
      Abschnitte ausserhalb der Schweiz ohne Netztreffer zählen nicht mit (`outside_km`), denn swissTLM3D
      endet an der Grenze. Unter 90 % kommt der Hinweis „x km nicht auf signalisiertem Wanderweg (swissTLM3D) –
      Verlauf vor Ort prüfen“ in `checks`, dazu eine Quellenangabe `field: trail_network`.
    - **Routing mit Vorrang für das offizielle Netz:** Eine OSM-Kante gilt als offizielles Netz, wenn ≥ 80 %
      ihrer 10-m-Punkte höchstens 10 m vom Netz liegen. Kostenfaktoren: offizielles Netz ×0,6; abseits davon
      Wanderrelation ×1,3, Pfad ×1,7, Nebenstrasse ×2,6, Hauptstrasse ×4,0. Start, Zwischenpunkte und Ziel
      bleiben gleich. Ist die Variante auf dem offiziellen Netz mehr als 15 % (mindestens 500 m) länger als
      der kürzeste Weg, bleibt der kürzeste Weg mit Hinweis im Report: Sonst würde aus der Route ein anderer Weg,
      z. B. beim Hardergrat (+6,2 km), weil der Grat in swissTLM3D nicht als Wanderweg geführt ist. Gerade
      Verbindungslinien werden nie gezeichnet. Ist ein Punkt nicht über echte Wege erreichbar, bleibt die Route
      offen (`unverified`).
    - **Fehler behoben:** Der Router nutzte bisher auch Mitgliedswege der Kandidaten-Relationen ohne
      Fussweg-Tag, z. B. Fähren (`route=ferry`), Seilbahnen, Klettersteige, Bahnsteige und `foot=no`. Eine
      Seilbahn wäre dann als gerade Linie durch das Gelände gezeichnet worden. Jetzt sind nur begehbare
      `highway=*`-Wege erlaubt (`route_graph.routable`).
      Seed `kaiseregg`: „Kaiseregg“ fand die Sesselbahn statt des Gipfels, die Route führte nicht hinauf. Neu
      steht „Hauptgipfel: Kaiseregg“ im Seed (jetzt 9,8 km, 915 m Aufstieg statt 5,7 km, 214 m).
    - **Formauffälligkeiten** (`detect_artifacts`, nur im Report): gerade Abschnitte ≥ 150 m, Hin-und-her-Spitzen
      (> 162°) und Zickzack (≥ 6 Knicke > 60° auf 200 m), jeweils nur, wenn das offizielle Netz die Stelle nicht
      abdeckt. Echte Spitzkehren und Gipfelstiche auf dem Netz zählen nicht.
    - **Relationen bleiben unverändert.** Ihre Linie besteht immer aus OSM-Wegen. Abweichungen kommen von
      grob erfasster OSM-Geometrie (z. B. Trans Swiss Trail Chézard–Neuchâtel: OSM-Weg mit 400 m und 650 m langen
      geraden Kanten), von Wegen ausserhalb des signalisierten Netzes oder von Schiffsstrecken in der Relation
      (ViaJacobi Interlaken–Spiez: Fähre Spiez–Merligen). Sie werden ausgewiesen, nicht verändert.
    - **Cache:** Netz einmal umgewandelt. OSM-Kanten-Flags je (OSM-Auszug, Wegmenge, Netzversion). Routing- und
      Abgleichsergebnisse je Route mit Schlüssel aus Eingaben + Netzversion + Algorithmusversion
      (`pipeline/cache/tlm/*.json.gz`). Das Build-Log zeigt die Cache-Treffer. Die App rechnet nichts nach.
    - **Ergebnis (Auszug 2026-12-12):**
      - 998 Tracks geprüft; Median 98,6 %;
      - 878 Routen ≥ 90 %, 120 darunter (105 Relationen, 14 geroutet, 1 Teilstück);
      - 73 geroutete Routen neu berechnet; Anteil der gerouteten Routen im Mittel 90 % → 95 %, unter 90 % von
        31 → 14;
      - Top-1000-Auswahl unverändert.
    - **Anzeige in der App:** Kennzahl „Auf signalisiertem Wanderweg“ mit Anteil, km je Kategorie, Abschnitten
      abseits (km-Bereiche) und km ausserhalb der Schweiz; unter 90 % hervorgehoben.

65. **«Mein Wanderjahr»: mehrere Wanderungen je Route, Auswertung nur aus eigenen Einträgen**

- **Datenmodell:** `UserRouteData.hikes: Hike[]` mit `{date, note?, rating?, withWhom?, durationH?}`, nach Datum sortiert. Eine Route kann mehrfach gelaufen werden. `doneOn` bleibt als abgeleiteter Spiegel des letzten Eintrags bestehen. So funktionieren Filter «Erledigt», Routenkarten und Vergleich unverändert. Der Store hält beides synchron (`normalizeEntry`).
- **Migration:** Speicherschlüssel `wr.user.v1` → `wr.user.v2`. Beim Laden wird v1 gelesen und umgewandelt (`doneOn` → eine Wanderung). Der v1-Schlüssel bleibt als Sicherung unangetastet. Export-Version 2 (nur `hikes`, kein doppeltes `doneOn`). Der Import akzeptiert v1 und v2 und prüft streng, auch die einzelnen Wanderungen. Beim Import werden Wanderungen vereinigt statt überschrieben (Duplikate entfallen), damit eine alte Datei das lokale Wanderjahr nicht löscht. Alle übrigen Felder ersetzt der Import wie bisher.
- **Altes Verhalten:** Die Karte «Gelaufen» in der Liste fügt eine Wanderung (heute) hinzu. Erneutes Drücken entfernt nur die neueste.
- **Seite:** Ansicht im linken Panel (auf dem Desktop breiter), damit die Karte sichtbar bleibt. Kein Modal. Der Header-Knopf «Erledigt» ist ersetzt durch «Mein Wanderjahr» mit Anzahl Wanderungen. Deep Link `#log`, Escape und «Routenliste» schliessen. Ein Klick auf eine Route öffnet das Detail und kehrt danach zum Eintrag zurück. Eintragen und Bearbeiten laufen über einen nativen Dialog (Fokusfalle, Escape). Das Löschen braucht eine zweite Bestätigung.
- **Auswertung (nur aus Routendaten und Einträgen):** Anzahl, km, Aufstieg, Gehzeit, höchster Punkt, längste Wanderung, Regionen und Kantone für ein Jahr oder alle Jahre. km, Aufstieg und Höhe sind die Werte der Route, nicht eine gemessene Tour (steht so in der Oberfläche). Gehzeit: eigene Zeit, sonst Routenangabe (mit Hinweis, bei wie vielen). Monatsdiagramm als reines SVG mit aria-Beschriftung und Tabelle. Dazu Serie aufeinanderfolgender Monate, «Noch nie in» (Regionen ohne Wanderung), Meilensteine aus den Einträgen, Umschalter «Gelaufene Routen auf der Karte» (setzt `filters.list = "done"`).
- **«Ähnlich wie …»:** nur eine einfache Regel, ausdrücklich keine Empfehlung. Gleiche Region, gleicher SAC-Grad, Länge ±30 %, noch nicht gelaufen. Ausgangsroute ist die am besten bewertete (ab 4 von 5), sortiert nach App-Score. Kein Saison-Tipp, weil dafür nur eine Schätzung vorliegt.
- **Dateien:** `src/logic/hikelog.ts`, `src/ui/hikelog.ts`, `src/ui/hikelog-form.ts`, `src/styles/hikelog.css`, `tests/hikelog.test.ts`. Geändert: `types.ts`, `store.ts`, `userio.ts`, `userbar.ts`, `detail.ts` (Abschnitt «Meine Wanderung»), `index.html`, `main.ts`, `tests/userio.test.ts`.

69. **Desktop-App: Rust-Kern mit eigener Datenbank, Phasen 0–3** (Plan `docs/PLAN-desktop-rust.md`, Wunsch Jan,
    2026-12-12). In der Desktop-App kommt alles zuerst aus lokalen SQLite-Dateien; nach aussen geht eine Anfrage
    nur, wenn lokal nichts Gültiges liegt. Die Web-Version bleibt unverändert (IndexedDB, Cache Storage,
    localStorage); `src/platform/` erkennt Tauri (`window.__TAURI_INTERNALS__`) und schaltet um.
    - **Aufbau:** Cargo-Workspace im Projektordner (`crates/wr-store`, `crates/wr-net`, `src-tauri`), Build-Ausgabe
      weiter in `src-tauri/target` (`.cargo/config.toml`). `rusqlite` (gebündelt) mit WAL, Schema über
      `rusqlite_migration`; je Datei ein Schreib-Thread (Kanal) und ein kleiner Lese-Pool. Dateien im
      App-Datenordner (Linux `~/.local/share/ch.wanderrouten.app/`): `cache.db`, `tiles.mbtiles`, `user.db`,
      `backups/`.
    - **Netz (`wr-net`), einziger Weg nach aussen:** erlaubt sind nur api.open-meteo.com, transport.opendata.ch,
      routing.openstreetmap.de, vectortiles.geo.admin.ch (JSON) und die Kachel-Server aus `tilecache.ts`
      (nur https). Gültigkeit wie bisher vom Aufrufer (Wetter 1 h, Fahrplan 12 h, Autoroute und Haltestellen
      30 Tage, Kartenstil 7 Tage; begrenzt auf 1 min bis 90 Tage). Abgelaufen → bedingte Anfrage
      (`If-None-Match`/`If-Modified-Since`, 304 erneuert nur den Zeitstempel). Drosselung je Server mit
      `governor`: FOSSGIS 1,1 s, transport.opendata.ch 0,4 s, Open-Meteo 0,25 s, sonst 0,5 s; Kachel-Server
      höchstens 20/s und 4 gleichzeitige Downloads je Server. Gleiche Anfragen teilen sich einen Download.
      Fehler → gespeicherte Antwort (`stale`); 5xx/429/Netzfehler → Pause je Server 1 s, 2 s, 4 s … bis 5 min.
      User-Agent `wanderrouten-schweiz/<Version> (+https://github.com/Agent4Forensic/wanderrouten-schweiz)`.
      Offline-Schalter (`net_set_offline`, bleibt gespeichert). `net_log` zählt je Tag und Server Anfragen,
      304, Fehler und Bytes. TLS: rustls mit ring (baut auf allen drei Systemen ohne CMake/NASM).
    - **Kacheln:** `tiles.mbtiles`, Tabelle `tiles(source, z, x, y, data, fetched_at, etag, last_modified,
      in_ch)`, Schlüssel `(source, z, x, y)`; `source` ist die URL-Vorlage, die Spiegel vectortiles0–9 teilen
      einen Eintrag. Kachel-Index, Schriften und Symbole liegen mit z = x = y = −1 in derselben Tabelle (7 Tage
      gültig), Kacheln 90 Tage, danach bedingte Anfrage. Obergrenze 2 GB (`tiles_set_cap`), entfernt werden
      zuerst die ältesten Kacheln ausserhalb der Schweiz. 404 wird eine Stunde lang nicht neu angefragt.
      Ausgeliefert über das Schema `wrtile` (`wrtile://localhost/<URL>`, unter Windows
      `http://wrtile.localhost/<URL>`; gebaut mit `convertFileSrc`). MapLibre bleibt beim Protokoll `wrc://`.
      Dessen Handler läuft im Hauptthread und holt die Bytes in der App vom Schema statt aus Cache Storage. So
      müssen die Karten-Worker kein eigenes Schema laden, was nicht auf allen WebViews sicher ist. Das Vorladen
      bleibt in TypeScript und läuft durch dasselbe Schema. CSP `connect-src` um `wrtile:` und
      `http://wrtile.localhost` ergänzt.
    - **Nutzerdaten (`user.db`):** `route_data(route_id, rating, note, updated_at)`, `list_entry(route_id, list
      ∈ {wish, bookmarked}, added_at)`, `hike(id, route_id, date, note, rating, with_whom, duration_h,
      created_at, updated_at)`, `setting(key, value, updated_at)`, `meta(key, value)`. `doneOn` wird nicht
      gespeichert (aus `hikes` abgeleitet). Prüfregeln wie im Import (`userio.ts`).
      **Umzug:** Beim ersten Start schickt das Frontend den localStorage-Inhalt im Exportformat. Rust
      importiert in einer Transaktion, vergleicht die Anzahl (Routen, Listeneinträge, Wanderungen) und setzt
      erst dann `meta.migrated_localstorage`; bei Abweichung bleibt alles beim Alten. Danach ist `user.db` die
      Quelle. Der Store bleibt synchron im Speicher, jede Änderung geht ohne Warten an Rust, wobei nur der
      neueste Stand gesendet wird. localStorage behält eine Kopie als Rückfall. Ist die Datenbank nicht
      erreichbar, arbeitet die App wie die Web-Version. Einstellungen (`wr.*`-Schlüssel ausser Nutzerdaten)
      werden nach `setting` gespiegelt und beim Start von dort zurückgeschrieben.
      **Sicherung:** täglich `VACUUM INTO backups/user-YYYY-MM-DD.db`, die letzten 14 bleiben. Export und Import
      bleiben im bisherigen JSON-Format (Version 2); `user_export`/`user_import` liefern dasselbe Format.
    - **Geprüft:** `cargo test` mit Mock-Server (wiremock). Getestet sind der zweite Aufruf ohne Netz, ein
      Download für gleichzeitige Anfragen, Drosselung, Rückfall bei 503 mit Pause, 304, Offline, Freigabeliste,
      User-Agent, Kacheln mit 404-Sperre und Auffrischung sowie Obergrenze, Umzug, Sicherung und Export-Rundlauf.
      Dazu `cargo clippy -D warnings` und Vitest für `src/platform`. **Nicht geprüft:** echter App-Start mit
      Altdaten, das Schema unter Windows und macOS, Speicheranzeige und Offline-Schalter in den
      Einstellungen (Befehle vorhanden, Oberfläche fehlt), Vorladen in Rust und Offline-Paket (Phase 4).

68. **„Aufs Handy“** (Wunsch Jan, 2026-12-12): am Rechner planen, auf dem Handy weiter – ohne Server und Konto.
    - **Zum Start navigieren**: QR-Code (Handy-Kamera) bzw. Link für Apple Karten oder Google Maps, mit ÖV, Auto oder
      zu Fuss; Ziel sind die echten Startkoordinaten. Das können Karten-Apps zuverlässig.
    - **Die Wanderroute**: als GPX für Wander-Apps (SchweizMobil, Komoot, Outdooractive, OsmAnd, Organic Maps) – der
      genaue Weg. Wo das System Teilen mit Dateien kann (Safari/macOS: AirDrop, Windows: Teilen), direkt ans Handy;
      sonst Download.
    - **Google Maps entlang der Route**: nur als aufklappbare „Näherung“ mit Warnhinweis – Links erlauben auf dem
      Handy höchstens 3 Zwischenpunkte, Google wählt eigene Wege dazwischen. Apple Karten bekommt keine Route, weil
      Zwischenpunkte per Link nicht gesichert sind (sicherheitsrelevant: lieber kein Weg als ein falscher).
    - QR-Codes lokal erzeugt (`qrcode-generator`, MIT); Wahl von App und Anreise in `wr.phone.v1`.

70. **Eigene Route planen – nur auf dem signalisierten Wegnetz** (Wunsch Jan, 2026-12-12: „Ziel suchen, z. B. ein
    Gipfelkreuz … gleicher Weg zurück oder anderer Endpunkt … ohne Verzögerung … die Routenführung muss absolut
    perfekt sein“, ergänzt: „zeig mir ALLE sinnvollen Wege hinauf, damit ich entscheiden kann, wo ich starte“).
    - **Grundsatz (sicherheitsrelevant):** Eine eigene Route besteht ausschliesslich aus Linien des offiziellen
      Wanderwegnetzes swissTLM3D (bzw. Teilen davon zwischen zwei gesetzten Punkten). Keine Luftlinien, keine
      geschätzten Verbindungen, keine KI. Sind zwei Punkte im Netz nicht verbunden (andere Netzkomponente), meldet
      die App das und zeichnet nichts. Ein Klick oder Suchziel weiter als 150 m vom Netz wird abgelehnt, mit Grund
      („… liegt 1'572 m vom nächsten signalisierten Wanderweg entfernt“, z. B. Matterhorn).
    - **Wegnetz als Graph (`pipeline/trailgraph.py`, `python -m pipeline.trailgraph`, ≈ 2 min):**
      - Quelle: swissTLM3D Wanderwege (Stand 2026-07-28, wie Nr. 64), **mit Höhe je Stützpunkt** (die Linien sind
        3D, Höhen aus dem swisstopo-Höhenmodell) – keine weitere Höhenquelle nötig. 409'276 Linien, 8,98 Mio.
        Punkte; 10 Fähren (`objektart = Faehre`) entfernt; 145 Abschnitte „Gesicherte Kletterpartie“ markiert.
      - Knoten: Linienenden ≤ 1 m und ≤ 3 m Höhenunterschied werden ein Knoten (8 Enden wegen Höhe getrennt:
        Brücke/Unterführung). Ein loses Ende auf dem Inneren einer anderen Linie teilt diese (1 Fall). Kreuzungen
        ohne gemeinsames Ende werden **nicht** verbunden (Brücken). Ketten über Knoten mit 2 Kanten und gleicher
        Kategorie werden zusammengefasst.
      - Ergebnis: 44'500 Knoten, 64'886 Kanten; 41'055 km Wanderweg, 24'822 km Bergwanderweg, 1'142 km
        Alpinwanderweg; 10 Netzkomponenten, die grösste umfasst 99,96 % der Knoten.
      - Je Kante: Länge (horizontal, LV95), Gehzeit in beide Richtungen nach der Schweizer Formel (Höhen alle 10 m,
        geglättet, 50-m-Abschnitte wie der Katalog), Auf-/Abstieg (5-m-Hysterese wie der Katalog), Kategorie,
        Kletterpartie, Komponente.
      - Geometrie: 3D-Douglas–Peucker 3 m horizontal / 2 m Höhe (8,64 → 1,69 Mio. Punkte); Knoten exakt.
      - Kacheln 0,1° × 0,1°, WGS84 in 1e-6°, Höhen in dm, Varint + Zickzack-Delta, gzip
        (`data/trailgraph/t/<x>_<y>.bin.gz`, Format in `encode_tile`). Eine Kante liegt in jeder Kachel, die ihre
        Geometrie berührt; so kennt die Kachel eines Knotens alle seine Kanten. **573 Kacheln, 10,0 MB gesamt,
        Median 16 KB, 90 % ≤ 32 KB, grösste 50 KB.**
    - **Suchziele (`pipeline/targets.py`, `data/trailgraph/targets.json.gz`, 1,4 MB):** 56'360 Namen aus
      swissNAMES3D (Gipfel, Pässe, Aussichtspunkte, Schutzhütten und abgelegene Gasthöfe, Bergbahn- und
      Schiffstationen, Wasserfälle, Orte, Seen) plus Bahnhöfe aus `places.json`; „Gipfelkreuz“ aus OSM
      `summit:cross=yes` (189 Gipfeln ≤ 150 m zugeordnet, 26 ergänzt). Je Ziel die Distanz zum Netz; 29'366 liegen
      ≤ 150 m (Seen: ≤ 600 m vom Namenspunkt, angezeigt als „nächster Punkt am Wanderweg“). Suchwörter
      „Gipfelkreuz“, „Hütte“, „See“, „Pass“ filtern nach Art; Koordinaten WGS84 oder LV95 werden erkannt.
    - **Wegsuche im Browser (Web Worker, `src/ownroute/`):** Kacheln per normaler URL (Browser-Cache; die
      Desktop-App kann sie später selbst ausliefern), nur die nötigen. A* mit Gehzeit als Kosten (bevorzugt
      sinnvolle statt nur kurze Wege), zulässige Schätzung aus der schnellsten Pace der Formel. Vorab Prüfung der
      Netzkomponente → „nicht verbunden“ sofort, ohne das ganze Netz zu durchsuchen. Option „Alpinwanderwege
      meiden“ (Standard an): Alpinwanderwege und Kletterpartien kosten ×3, bleiben aber erlaubt, wenn es keinen
      anderen Weg gibt – sie werden dann deutlich ausgewiesen. TypeScript statt WebAssembly: Das ganze Netz hat nur
      44'500 Knoten, A* braucht nach dem Laden < 1 ms (gemessen: First → Faulhorn 0,2 ms in Node, 1 ms im Browser).
    - **„Wege hierher“ (Erweiterung):** Klick oder Suche auf ein Ziel → Dijkstra vom Ziel rückwärts (Gehzeit in
      Gehrichtung, bergauf ≠ bergab) bis 6 h bzw. 20 km. Zugänge (`access.json.gz`, 50'990, 0,9 MB):
      Haltestellen Bahn/Bus/Schiff und Bergbahnstationen aus swissNAMES3D (Bergstationen zählen als Start),
      Bahnhöfe aus `places.json`, öffentliche Parkplätze aus OSM; nur ≤ 200 m vom Netz (Zugangsweg angezeigt,
      nicht eingerechnet).
      - Reihenfolge (in der App angeschrieben): Gehzeit, Bergwanderweg-Abschnitte +15 %, Alpinwanderweg/
        Kletterpartie +60 %.
      - Vielfalt: Ein Weg, der zu mehr als 70 % mit einem bereits gewählten übereinstimmt, entfällt; liegt sein
        Zugang ≤ 300 m daneben, steht er als „auch: Parkplatz …“ beim gewählten. Höchstens 6 Wege. Wege mit mehr als
        2,5-facher Wertung **und** über 4 h mehr als der beste entfallen (eine Bergstation direkt am Gipfel verdrängt
        so nicht die Wege zu Fuss, z. B. Pilatus).
      - Je Weg: Zugang (Bahn/Bus/Bergbahn/Schiff/Parkplatz), Gehzeit hinauf und zurück, km, Aufstieg, höchster
        Punkt, schwierigste Kategorie (swissTLM3D), steilste 100 m. Anteil auf dem Netz ist immer 100 %.
      - Hinweis: „Aus Daten berechnet – keine Empfehlung und keine Sicherheitsbeurteilung“; bei Alpinwanderweg
        Warnung zu Erfahrung und Ausrüstung.
      - Gleiches für „Anderer Endpunkt“: Abstiege vom Ziel zu Zugängen (Dijkstra vorwärts).
      - Grenzen: Je Zugang gibt es den zeitlich besten Weg (Kürzeste-Wege-Baum); verschiedene Wege entstehen über
        verschiedene Zugänge, nicht als Varianten ab demselben Zugang. Keine Beliebtheit, keine OSM-`sac_scale`
        (nicht mit den TLM-Kanten abgeglichen), keine Nutzerdaten von Komoot/Strava o. ä. (Lizenz).
      - Gemessen (Faulhorn, Kacheln geladen): 58 ms in Node; erster Aufruf im Browser mit Laden ≈ 1–2 s
        (SwiftShader, Dev-Server).
    - **Anzeige:** Start A, Ziel/Umkehrpunkt B, Endpunkt C; Linie farbig nach Kategorie (gelb/rot/blau), jedes
      Wegstück nur einmal gezeichnet (Intervalle je Kante zusammengeführt – exakt, weil graphbasiert);
      Stundenmarken (bei „gleicher Weg zurück“ nur auf dem Hinweg); Höhenprofil mit Hin-/Rückweg-Farbe und Marke
      bei B; Distanz, Gehzeit, Auf-/Abstieg, höchster Punkt, steilste 100 m, km je Kategorie, „100 % auf
      signalisiertem Wanderweg (swissTLM3D)“. Werte aus dem Profil alle 10 m mit den Regeln des Katalogs.
    - **Bedienung:** Knopf „Eigene Route planen“ oben in der Liste; Rechtsklick bzw. langes Drücken in der Karte:
      „Wege hierher“ / „Route von hier“. Alternativ „Start selbst wählen (A → B)“. Danach „Gleicher Weg zurück“,
      „Anderer Endpunkt“ oder „Fertig“. Während der Planung ist die Katalog-Übersicht ausgeblendet.
    - **Speichern:** „Meine Routen“ in der Liste, `localStorage` `wr.ownroutes.v1` (`src/state/ownroutes.ts`),
      mit Punkten, ganzer Strecke mit Höhen, Zeichnung und Kennzahlen; GPX (Höhen swissTLM3D) und „Aufs Handy“
      (`openPhoneDialogFor`). Seit Nr. 73 im Export und im Wanderjahr; in der Desktop-App in `user.db`.
    - **Beispiele (2026-12-12):** First → Faulhorn 5,6 km, 2 h 05 min, 535 m Aufstieg; hin und zurück 11,2 km,
      3 h 35 min. First → Faulhorn → Bussalp 9,8 km, 3 h 30 min, 899 m Abstieg (gemeinsames Stück einmal
      gezeichnet). Kleine Scheidegg → Männlichen 5,4 km, 1 h 35 min.
    - **Tests:** pytest `test_trailgraph.py` (Knoten, Brücken, T-Teilung, Ketten, Gehzeit, Vereinfachung, Kacheln,
      Grösse); Vitest `ownroute.test.ts` (Kachelformat, Snapping, A*, nicht verbunden → keine Linie, hin und
      zurück einmal gezeichnet, Wege-Auswahl mit Vielfalt und Wertung, Suche, echte Daten First–Faulhorn).
    - **Nachtrag Planer (Stand 13.12.2026, Nr. 112):** weiterentwickelt in Nr. 73 (Desktop), Nr. 82 (Vorlieben
      Wegart/Belag/Steigung), Nr. 93 (eine Punkteliste, Abschnitte zu Fuss oder mit Bahn, ganzer Tag), Nr. 100
      (beste Variante nach Gehzeit, Steilheit, Bahn und Anbindung), Nr. 101 und 108 (nicht signalisierte Wege mit
      Warnung „nicht signalisiert“) und Nr. 111 (Weg- und Steigungsband, Pausen). Die Einschränkung „nur auf dem
      signalisierten Wegnetz“ im Titel gilt seit Nr. 101 nicht mehr streng.

71. **Clevere Anreise bei Streckenwanderungen** (Wunsch Jan, 2026-12-12). Der Tagesplaner bietet bei
    Streckenwanderungen „Richtung“ und – mit dem Auto – „Auto parken: am Start / am Ziel, mit ÖV zum Start“, mit
    einer begründeten Empfehlung (`src/logic/strategy.ts`), die sich jederzeit umstellen lässt:
    - **Richtung:** andersherum, wenn das mindestens 200 m Aufstieg spart (Aufstieg aus dem Höhenprofil): oben
      starten, bergab laufen; Hinweis auf mehr Abstieg (Knie). Gehzeit der Gegenrichtung mit der Schweizer Formel,
      im gleichen Verhältnis auf die Gehzeit der Route skaliert; Pausenorte von der anderen Seite gemessen.
    - **Parken:** am Ziel der Wanderung parken und morgens mit Bus/Bahn zum Start, wenn dort ein öffentlicher
      Parkplatz (OSM) und an beiden Enden eine Haltestelle liegt – am Abend wartet das Auto, keine letzte
      Verbindung. Sonst am Start parken und mit ÖV vom Ziel zurück. 10 min Puffer zwischen Parken und Abfahrt.
    - Alle Zeiten aus echtem Fahrplan (transport.opendata.ch) und Autorouting (OSRM), Cache-First.
    - **Fehler behoben:** „Am Start um“ wählte vor der ersten Verbindung des Tages eine Verbindung vom Vortag
      (z. B. Seilbahn Kronberg). Jetzt nur noch Verbindungen des gewählten Tages; kommt keine rechtzeitig an, die
      erste des Tages mit Hinweis.

72. **Routen auf das Wanderwegnetz eingerastet, gemeinsame Wegstücke einmal gezeichnet** (Wunsch Jan,
    2026-12-12: „Routen einfach von A nach B, keine doppelten Linien, keine geraden Verbindungslinien“; „Parser,
    der alle Routen auf die Wege der Karte legt – gestrichelte Wege werden gestrichelte Routen“).
    - **Grundsatz (sicherheitsrelevant):** Gezeichnet wird nur, was im offiziellen Netz liegt oder im Track
      steht. Keine Luftlinien über Lücken, keine erfundenen Umwege. Was sich nicht zuordnen lässt, bleibt in
      der Originalgeometrie und ist markiert (grau gepunktet, „nicht dem Wanderwegnetz zugeordnet – ungeprüft“).
      Distanz, Gehzeit, Profil und POIs kommen weiter aus dem begangenen Track (Nr. 62). Nur die Zeichnung ändert
      sich.
    - **Graph wiederverwendet:** `pipeline/snap.py` (`python -m pipeline.snap`, ≈ 30 s) liest die Kacheln von
      Nr. 70 (`data/trailgraph/t/*.bin.gz`, swissTLM3D Stand 2026-07-28). Kein zweiter Graph.
    - **Map-Matching entlang des Graphen (HMM/Viterbi), nicht Punkt-zum-nächsten-Weg:**
      - Der begangene Track (`walked_geometry`, sonst `geometry`) wird abgetastet: jeder Stützpunkt und alle
        ≤ 15 m dazwischen.
      - Kandidaten: der nächste Punkt jeder Kante im Umkreis von 20 m.
      - Kosten: Abstand zum Track (σ 8 m) und Unterschied zwischen Netzdistanz (begrenzter Dijkstra) und
        Trackdistanz (β 10 m).
      - Ein Übergang, der im Netz länger ist als 1,5 × Trackdistanz + 30 m, ist verboten. Die Kette bricht dann
        ab, statt einen Umweg zu erfinden.
      - Zugeordnete Stücke unter 45 m zählen nicht (Querungen eines Wegs).
      - Lücken bis 60 m werden nur überbrückt, wenn der Netzweg höchstens 1,3 × + 20 m so lang ist wie der Track.
      - Positionen ≤ 0,5 m an einem Knoten gelten als Knoten (keine Splitter zwischen Routen).
    - **Je Route** (`data/tracks/<id>.geojson`, Eigenschaft `snapped`):
      - Anteil zugeordnet, km je Kategorie, km Kletterpartie, km ungeprüft;
      - die Linien zum Zeichnen, in Gehrichtung. Jedes Netzstück kommt nur einmal vor (Intervalle je Kante
        zusammengeführt wie in Nr. 70). Hin und zurück auf demselben Weg ist also eine Linie.
    - **Übersicht** (`data/overview-coarse.geojson` bis Zoom 10, `data/overview-fine.geojson` ab Zoom 10, einmal
      nachgeladen):
      - Jedes von Routen genutzte Netzstück ist ein Feature, geteilt dort, wo sich die Menge der Routen ändert.
        Gleiche Stücke werden über Knoten verkettet, an denen nur sie enden.
      - `g` verweist auf die Routengruppe (`groups` → `routes`).
      - Grob: Douglas–Peucker 20 m, nie ein neues Teilstück über 280 m. Fein: Graphgeometrie (3 m).
      - Filter blenden ein Stück erst aus, wenn keine seiner Routen sichtbar ist.
      - Klick auf ein gemeinsames Stück öffnet die Liste „n Routen auf diesem Wegstück“; ein Klick dort wählt die
        Route. Ein Stück mit nur einer Route wählt diese direkt.
    - **Darstellung wie die Karte:**
      - Wanderweg gelb, durchgezogen;
      - Bergwanderweg rot, gestrichelt (auf weissem Rand: rot-weiss);
      - Alpinwanderweg blau, gestrichelt;
      - ungeprüft grau, gepunktet.
      - Die gewählte Route liegt obenauf von A nach B, mit denselben Farben und Strichen.
      - Die Linienfarbe nach SAC und die Strichelung für „geroutet“ entfallen. SAC bleibt bei den Startpunkten und
        in der Legende („SAC-Wanderskala (Startpunkte)“).
      - Die Ebenen-IDs bleiben gleich (`routes-line`, `routes-line-routed`, `routes-hit`): Der Planer „Eigene
        Route“ blendet sie über diese IDs aus.
    - **Ergebnis (2026-12-12, 998 Routen):**
      - 998 Routen mit zugeordneten Abschnitten, 238 vollständig;
      - 12'265 von 12'789 km zugeordnet (95,9 %), Median je Route 98,7 %, 873 Routen ≥ 90 %;
      - 524 km bleiben ungeprüft, z. B. Hardergrat 7,4 km (der Grat ist in swissTLM3D kein Wanderweg, wie Nr. 64);
      - Kontrolle: Die eingerastete Linie weicht höchstens 31 m vom Track ab (Median der Routen-Maxima ≈ 17 m).
    - **Übersicht:**
      - 8'514 Wegstücke statt 998 Routenlinien, davon 1'672 von mehreren Routen genutzt (831 Gruppen);
      - grob 2,6 MB (gzip 0,6 MB), fein 6,3 MB (gzip 1,6 MB); bisher 1,3 MB;
      - Tracks 32 → 38 MB.
    - **Gerade Stücke über 300 m:**
      - Bisher hatten 991 von 998 Routen solche Stücke, alle aus der Vereinfachung.
      - Neu erzeugt die Vereinfachung keine mehr.
      - Es bleiben gerade Linien, die schon in swissTLM3D gerade sind (452 Teilstücke in der Übersicht, 215
        Routen, z. B. Strassen im Talboden; auf 3 m genau).
      - Dazu kommen 47 Teilstücke aus dem OSM-Track in ungeprüften Abschnitten (30 Routen). Sie sind grau gepunktet
        und nicht verändert.
    - **Cache:** `pipeline/cache/tlm/snap_results.json.gz`, Schlüssel = Track + Graphversion + `SNAP_ALGO`. Der
      Build (`pipeline/build.py`) ruft den Schritt nach `write_outputs` auf.
    - **Grenzen:**
      - Ein nicht signalisierter Pfad, der höchstens 20 m neben einem swissTLM3D-Weg parallel läuft, wird auf diesen
        gelegt. Der Track wird dann mit der Kategorie dieses Wegs gezeichnet.
      - Die Wegart (Pfad/Fahrweg) ist nicht im Graph. Gestrichelt wird nach Wegkategorie, nicht nach Wegbreite.
      - Kletterpartien sind markiert (`k`), aber nicht eigens gezeichnet.
    - **Tests:**
      - pytest `test_snap.py`: Versatz → auf dem Weg, Kategorien, Lücke behält Originalpunkte, kein Umweg,
        Querung zählt nicht, hin und zurück einmal, gemeinsame Stücke einmal mit Routenliste, Verkettung,
        Vereinfachung ohne lange Stücke, ausserhalb des Netzes unverändert, Cache, echte Übersicht.
      - Vitest `overview.test.ts`: Index, Ausblenden erst ohne sichtbare Route, Routen je Stück, altes Format,
        gewählte Route aus `snapped`, Rückfall, Strichmuster, echte Daten.

73. **Desktop-Lücken aus dem Planer geschlossen** (Wunsch Jan, 2026-12-12; ergänzt Nr. 69 und 70).
    - **Eigene Routen in `user.db`:** Migration 2 legt `own_route(id, pos, name, created, data, updated_at)`
      an; `data` ist das JSON-Objekt aus `src/state/ownroutes.ts` (der Planer bestimmt die Form, Rust prüft
      nur, worauf sich alle Leser verlassen: ID wie Routen-IDs, Name 1–200 Zeichen, `walked` aus
      [lon, lat, z], `drawn` als Liste, `km` als Zahl; höchstens 4 MB je Route, 2000 Routen, keine ID
      doppelt). Gleiche Prüfregeln in TypeScript (`validOwnRoute`). **Umzug** wie bei den übrigen
      Nutzerdaten: beim Start schickt das Frontend die localStorage-Liste (`own_routes_boot`), Rust
      übernimmt sie in einer Transaktion, vergleicht die Anzahl und setzt erst dann
      `meta.migrated_ownroutes`; eine ungültige Route bricht den Umzug ab, die App bleibt dann beim
      Browser-Speicher. Danach schreibt das Frontend jede Änderung ohne Warten (`own_routes_set`, nur der
      neueste Stand), localStorage behält eine Kopie; scheitert das Speichern, gewinnt beim nächsten Start
      die Kopie (`wrsys.own-unsaved`). Bisher wurde `wr.ownroutes.v1` als Einstellung gespiegelt
      (`setting`, Grenze 200 kB): das entfällt, die Zeile wird beim Umzug gelöscht und beim Start nicht
      mehr zurückgeschrieben. Die tägliche Sicherung (`VACUUM INTO`) enthält die Tabelle automatisch.
    - **Export/Import („Meine Daten“):** optionales Feld `ownRoutes` (Liste der Routen) im bisherigen
      Format, **Version bleibt 2** – ältere App-Versionen ignorieren das Feld, Dateien ohne das Feld
      bleiben gültig. Import: geprüft wie oben; Routen mit gleicher ID werden ersetzt und stehen vorne,
      die übrigen bleiben. Rust (`user_export`/`user_import`, `parse_export_full`) kennt dasselbe Feld.
    - **„Mein Wanderjahr“:** Wanderungen auf eigenen Routen liegen wie alle Wanderungen in den
      Nutzerdaten (`hikes` unter der Routen-ID `own-…`) – gleiche Speicherung, gleicher Export, gleiche
      Prüfung in Rust. Für das Wanderjahr zählt eine eigene Route mit Länge, Aufstieg, Gehzeit und
      höchstem Punkt aus der Planung; **Region, Kanton und SAC-Grad bleiben leer** (gibt es für eigene
      Routen nicht, werden nicht geraten): keine Region/Kantone, kein Meilenstein „ab T3/T4“ oder „alle
      Regionen“ aus eigenen Routen, keine Ausgangsroute für „Ähnlich wie …“. Eintragen über „Gelaufen –
      eintragen“ bei der gespeicherten Route oder im Dialog „Wanderung eintragen“ (eigene Routen stehen
      zuoberst, „(eigene Route)“). Im Verlauf öffnet ein Klick die Route im Planer. Löschen einer eigenen
      Route löscht nach Rückfrage („… mit N Wanderungen im Wanderjahr?“) auch ihre Wanderungen. Öffnet
      das Wanderjahr, schliesst der Planer (vorher lagen beide Ansichten übereinander).
    - **Planer im Desktop-Fenster:** Web Worker (Modul), `fetch` der Wegnetz-Kacheln über das App-Schema
      und `DecompressionStream("gzip")` laufen in WebKitGTK 2.52.6 ohne Änderung (geprüft, s. u.).
    - **„Wege hierher“ in 3D:** `fitBounds` von MapLibre rechnet den Zoom wie bei flacher Karte und neigt
      erst danach; der nahe Teil wird vergrössert und läuft unten aus dem Bild. Neu `src/ownroute/fit.ts`:
      Projektion mit der echten Perspektive (Lochkamera wie MapLibre, Abstand H/2/tan(fov/2), Massstab 1
      in der Mitte), Halbierungssuche nach dem grössten Zoom, bei dem alle Punkte im Rand liegen, Mitte so,
      dass die Ränder gleich sind. Neigung für die Übersicht höchstens 60°, unten 90 px Rand (flach 60).
      Geländehöhen sind nicht eingerechnet (Rand fängt das bei Übersichtszooms auf).
    - **Suche:** Ein Gipfel mit genau dem gesuchten Namen steht vor Bergbahnen, Haltestellen, Orten und
      Hütten gleichen Namens: Rangfolge bei gleichem Treffer Gipfel < Pass/Aussicht/Hütte/See < Ort <
      Station/Bergbahn/Schiff; ein Treffer nur in Klammern („Zermatt (Matterhorn Talstat.)“) zählt
      schwächer; mehrsprachige Namen („Mont Cervin / Monte Cervino / Matterhorn“) und Namen mit Artikel
      („Le Moléson“) gelten als genauer Treffer. Ein exakter Gipfel abseits des Netzes (> 150 m) sinkt nur
      wenig ab und wird weiterhin mit Distanz und Begründung gezeigt (keine Route dorthin).
    - **GPX und Links im Desktop-Fenster:** WebViews ignorieren `<a download>` und `target="_blank"`. Neu
      zwei Rust-Befehle mit den offiziellen Plugins `tauri-plugin-dialog` (GTK-Dialog) und
      `tauri-plugin-opener`, nur aus eigenen Befehlen benutzt (keine Plugin-Rechte für das Frontend):
      `save_text_file` – Speichern-Dialog (Start im Download-Ordner), nur `.gpx`/`.json`, höchstens 50 MB;
      `open_external` – nur `http`/`https` mit Host, ohne Benutzer/Passwort, im Systembrowser. Im Frontend
      fängt ein Klick-Handler alle externen Links ab (`src/platform/files.ts`); GPX (Route, eigene Route,
      „Aufs Handy“) und der Daten-Export gehen über `saveTextFile`. Warnungen und Fehler des Frontends
      landen im App-Log (`frontend_log`, höchstens 200 je Sitzung).
    - **Geprüft:** `cargo test` (Umzug einmalig mit Zählprüfung, Abbruch bei ungültiger Route, Ersetzen mit
      Reihenfolge und unveränderten Zeitstempeln, Export/Import mit `ownRoutes`, Link- und Dateityp-
      Freigabe), `cargo clippy -D warnings`, Vitest (Umzug und Schreiben im Hintergrund, keine Spiegelung
      als Einstellung, Export/Import, Wanderjahr mit eigener Route, Suchreihenfolge, 3D-Ausschnitt gegen
      eine unabhängige 3D-Kamera bei Neigung 0–60° und Drehung). Echte App (`tauri build --debug`): Start
      mit Migration 2 und Umzug im Log. Planer in derselben Engine (WebKitGTK 2.52.6, Schema `tauri://`
      wie wry, gebautes `dist/`): Worker + Kacheln + `DecompressionStream` → „Wege hierher (6)“ für das
      Faulhorn in 0,2 s; Ausschnitt in 2D und 3D; Suche „Matterhorn“ → Gipfel zuerst; Wanderjahr mit
      eigener Route. **Nicht geprüft:** Klicks im echten Tauri-Fenster (Bildschirm war gesperrt),
      Speichern-Dialog und Systembrowser von Hand, Windows/macOS.

74. **Mein Zuhause (Hub)** (Wunsch Jan, 2026-12-12). Einmal ein Zuhause festlegen; danach zeigt jede Route ohne
    weiteren Filter Luftlinie, Fahrzeit mit dem Auto und – für geöffnete Routen – die typische Reisezeit mit Bus
    und Bahn: auf der Routenkarte (Zeile mit Haus-Symbol), im Detail (Abschnitt „Ab Zuhause“) und als Sortierung.
    - **Festlegen:** Kasten „Mein Zuhause“ über den Filtern. Orte und Haltestellen werden lokal gesucht (gleiche
      Liste und Suche wie „Start ab“: `data/places.json` + 9 Städte, `searchPlaces`). Adressen nur auf Klick
      „Adresse online suchen“ über transport.opendata.ch (`locations?type=address`, schickt nur den Suchtext, der
      Hinweis steht daneben). Dazu „Mein Standort“ (Browser-Standort, nur auf Klick). Ändern, Löschen (mit
      Rückfrage), „Als ‚Start ab‘“ (setzt den bestehenden Umkreis-Filter; eine Adresse wird dabei durch ihre
      Haltestelle ersetzt, damit der Tagesplaner keine Adresse an den Fahrplan schickt).
    - **Speicher:** `wr.home.v1` (Name, Position, Art, Haltestelle für ÖV), `wr.homedrive.v1` (Fahrzeiten je
      Startpunkt, nur für das aktuelle Zuhause), `wr.homept.v1` (typische ÖV-Zeiten der geöffneten Routen,
      höchstens 400). Im Browser localStorage; in der Desktop-App spiegelt die bestehende Einstellungs-Ablage alle
      `wr.*`-Schlüssel in `user.db` (Nr. 69) – keine Rust-Änderung nötig. Die Server-Antworten liegen zusätzlich
      in der Antwort-Ablage (IndexedDB bzw. `cache.db`), ein verlorener Wert kommt ohne neue Anfrage zurück.
      **Export/Import „Meine Daten“:** optionales Feld `home`, **Version bleibt 2** (ältere Versionen und der
      Rust-Parser `UserExport` ignorieren das Feld; die Fahrzeiten werden nicht exportiert, sie entstehen neu).
      Ein ungültiges `home` lässt den Import scheitern; ein gültiges ersetzt das aktuelle Zuhause.
    - **Luftlinie:** lokal, sofort (Haversine zum Startpunkt).
    - **Auto:** OSRM-Tabellendienst auf dem FOSSGIS-Server (`/routed-car/table/v1/driving`, derselbe Dienst wie
      der Tagesplaner), Quelle = Zuhause, Ziele = alle verschiedenen Startpunkte (903 bei 1000 Routen) in Paketen
      zu 100 → 10 Anfragen, nacheinander, über `cachedJson` (Abstand ≥ 1,1 s, Cache-First, ein Jahr gültig).
      Getestet: der Server beantwortet auch 200 Ziele; 100 hält jede Anfrage mässig. Läuft im Hintergrund nach
      dem Laden der Routen bzw. nach dem Festlegen, die Oberfläche wartet nie; Fortschritt im Kasten („x von y
      Startpunkten berechnet“ mit Balken), bei Fehler Hinweis und „Erneut versuchen“ (macht dort weiter, wo es
      aufhörte). Neu nur bei neuem Zuhause (Schlüssel = Position auf 3 Nachkommastellen). Angezeigt als Schätzung
      „ohne Verkehr und Parkplatzsuche“, auf 5 min gerundet; liegt die nächste Strasse mehr als 1 km vom Start
      entfernt (OSRM-Einrastdistanz), steht das dabei. Ziel ist der Startpunkt der Route (Parkplätze stehen nur in
      den Track-Dateien, nicht in `routes.json`).
    - **Bus und Bahn:** für die geöffnete Route über transport.opendata.ch (bestehende Fahrplanlogik
      `loadConnections`, Cache-First 12 h): Haltestelle des Zuhauses → Haltestelle beim Start (`pt_start`), am
      nächsten Dienstag, Mittwoch oder Donnerstag ab 07:00, die schnellste der gelieferten Verbindungen;
      beschriftet „typische Reisezeit (Werktag morgens)“, mit Datum, Umstiegen und dem Zusatz „ohne Fusswege zur
      Haltestelle“. Feiertage werden nicht geprüft. Ohne Haltestelle beim Start: „keine Haltestelle beim Start
      erfasst“, keine Anfrage. Haltestelle eines Adress- oder Standort-Zuhauses: nächste Haltestelle
      (`nearestStation`, Position auf ~100 m gerundet). Das Ergebnis bleibt je Zuhause gespeichert und erscheint
      danach auch auf der Routenkarte und im Sortieren nicht (nur Auto/Luftlinie sind für alle Routen bekannt).
    - **Sortieren:** „Fahrzeit Auto ab Zuhause“ (noch nicht berechnete Startpunkte folgen nach Luftlinie) und
      „Luftlinie ab Zuhause“; ohne Zuhause Rückfall auf Relevanz mit Hinweis. Ein eigener Filter „höchstens x min
      mit dem Auto“ wurde nicht gebaut (bräuchte Umbau von `Filters`, Chips und Kartenfilter); der Umkreis bleibt
      über „Als ‚Start ab‘“ nutzbar.
    - **Datenschutz:** Anfragen tragen nur die auf ~100 m gerundeten Koordinaten bzw. Haltestellennamen; das
      Zuhause bleibt auf dem Gerät; kein Backend.
    - **Offen – ÖV für alle Routen ohne Anfrage je Route (RAPTOR auf GTFS):** Skizze: GTFS-Fahrplan von
      opentransportdata.swiss (Lizenz/Nutzungsbedingungen prüfen) im Rust-Kern einlesen, auf einen typischen
      Werktag (Di) und ein Zeitfenster 06–10 Uhr reduzieren; Haltestellen der Routenstarts (`pt_start`) und des
      Zuhauses über Namen/Position zuordnen; Fusswege zwischen nahen Haltestellen (≤ 400 m) als Transfers; ein
      einziger Range-RAPTOR-Lauf ab der Zuhause-Haltestelle (Abfahrten 06:30–08:30) liefert die früheste
      Ankunft an allen Haltestellen → Reisezeit für alle Routen auf einmal, gespeichert wie die Autozeiten
      (`wr.homept.v1` bzw. eigene Tabelle in `user.db`). Web-Version: vorberechnet für die 9 Städte oder weiter
      nur die geöffnete Route. Rechenlast: einmal je Zuhause, im Hintergrund-Thread mit Fortschritt.
    - **Karten-Popup:** nicht umgesetzt, weil `src/map/layers.ts` in diesem Durchgang gesperrt war (paralleler
      Agent). Vorbereitet: `homeLine(route)` in `src/ui/home.ts` liefert die Zeile („Ab Zuhause: 42 km Luftlinie ·
      Auto 50 min · ÖV 1 h 05 min“), einzubauen in `openPiecePopup` als zusätzliche `meta`-Zeile.
    - Code: `src/logic/home.ts` (rein), `src/state/home.ts` (Zustand, Hintergrundlauf), `src/ui/home.ts`,
      `src/styles/home.css`; Sortierung in `src/logic/sort.ts`; Tests `tests/home.test.ts`.
    - **Geprüft:** Vitest (Eingabeprüfung, Rundung, Pakete, Tabellen-Antwort inkl. Fehler, Werktag, schnellste
      Verbindung, Adresstreffer, Sortierung, Export/Import, Hintergrundlauf mit 3 Paketen, Neustart ohne neue
      Anfrage, neues Zuhause verwirft alte Werte, Fehler und Weitermachen, Haltestelle aus gerundeter Position,
      ÖV einmal je Route). Browser (Vite, Chromium): siehe Bericht. **Nicht geprüft:** Desktop-App (läuft
      parallel, nicht neu gebaut), Spiegelung in `user.db` nur über den bestehenden, getesteten Mechanismus.

75. **Bergbahnen auf der Karte und per Klick** (Wunsch Jan, 2026-12-12: „Seilbahnen und Bahnen zum Berg“,
    „Infos zu Bahnen per Klick“).
    - **Quelle: OSM aus dem vorhandenen Geofabrik-Auszug**, nicht Overpass: Der Auszug liegt schon lokal, hat einen
      festen Datenstand (2026-12-11) und hält alle OSM-Ableitungen auf demselben Stand; kein Netzabruf nötig.
      `python -m pipeline.lifts` (ein pyosmium-Durchgang ≈ 10 s, Cache `pipeline/cache/osm/lifts_<md5>_v1.json.gz`)
      schreibt `data/lifts.json` (1,1 MB, gzip ≈ 0,3 MB); der Build kopiert die Datei (`vite.config.ts`).
      swissTLM3D „übrige Bahnen“ nicht verwendet: nur im vollen swissTLM3D-Paket (mehrere GB), lokal liegen nur die
      Wanderwege; OSM hat zudem Namen, Betreiber, Masten und Fahrzeiten.
    - **Umfang (994 Bahnen):** 291 Luftseilbahnen, 153 Gondelbahnen, 382 Sesselbahnen, 8 Kombibahnen
      (`aerialway=cable_car|gondola|chair_lift|mixed_lift|funitel`, je Weg eine Bahn = eine Sektion), 130
      Standseilbahnen (`railway=funicular`, verbundene Wege inkl. Ausweiche = eine Bahn), 30 Zahnradbahnen
      (`rack=*` ≠ no; zusammenhängende Zahnstangenabschnitte, nach Linienrelation `route=railway`, sonst Linien-Ref
      von `route=train`, und Betreiber zusammengefasst; Abstell-/Depotgleise und Stücke < 200 m ohne Linie
      weggelassen). Nicht dabei: Skilifte, Materialseilbahnen, Zip-Lines, stillgelegte Bahnen.
      Hauptbahnen mit Zahnstangenabschnitten (z. B. Brünig, MGB) erscheinen als „Zahnradbahn“ nur auf diesen
      Abschnitten.
    - **Nur getaggte Werte:** Name, Betreiber, Website, `duration`, `aerialway:capacity`/`occupancy`,
      `opening_hours` verbatim, `access=private`. Fehlt etwas: „nicht erfasst“; Betriebszeiten ohne
      `opening_hours` „ungeprüft“. Stationsnamen von der Station selbst oder einer benannten Station (Knoten/Fläche)
      ≤ 80 m vom Seilende, sonst „ohne Namen in OSM“. Stationshöhen: OSM `ele`, sonst swisstopo-Höhenmodell genau
      am Stationspunkt (`profile.json`, `distinct_points`, ein Sammelabruf; Zuordnung nur bei ≤ 1 m Übereinstimmung,
      sonst leer), Quelle im Info-Fenster sichtbar. Stichprobe 20 Stationen OSM-`ele` gegen Höhenmodell: meist
      ≤ 15 m Unterschied, einzelne bis 32 m (Gebäude, Terrasse, Lage des Punkts). Tal-/Bergstation = tiefste/höchste Station mit Höhe.
    - **3D:** Schienenbahnen liegen auf dem Gelände (Linie auf dem Relief, Tunnel gestrichelt blass).
      Seilbahnen als eigene WebGL-Ebene (MapLibre Custom Layer, Tiefentest gegen das Relief): **gerade Spannfelder
      zwischen den echten Stützpunkten** (Endstationen, `aerialway=pylon`, Zwischenstationen), dort auf der Höhe des
      gezeichneten Reliefs (`queryTerrainElevation`), **plus Masthöhe nur, wenn `height` getaggt ist** (in OSM bei
      2 von 7'185 Masten). Eine Seilbahn ist zwischen zwei Stützen physisch annähernd eine Gerade; der Durchhang wird
      nicht gezeichnet. Weil Masthöhen fast nie bekannt sind, liegt das Seil an den Masten auf Bodenhöhe – es wird
      also eher zu tief als zu hoch gezeichnet; nichts ist erfunden. Teile hinter dem Relief erscheinen blass.
      Ohne Reliefdaten an einem Stützpunkt fällt das Seil weg (nicht auf Meereshöhe). Die gezogene Linie am Boden
      bleibt als blasser Schatten. In 2D flache Linien. Kontrolle: Projektion der Seilpunkte gegen `map.project`
      ≤ 0,2 px Abweichung.
    - **Zoom/Darstellung:** Linien ab Zoom 10, Seil in 3D ab 10,5, Stationen ab 11,5, Masten ab 14; Farbe
      Anthrazit mit weissem Rand, Schienen mit feinem Strichmuster. Namen nur für die Bahnen der gewählten Route
      (die Basiskarte beschriftet Stationen schon). Die flache Seilbahnlinie der swisstopo-Kacheln (`ov-aerialway`)
      wird ersetzt; alles hängt an der Ebene „Bahn und Bergbahnen“. Legende ergänzt.
    - **Bahnen zur Route:** Station ≤ 300 m Luftlinie von Start oder Ziel (bei Rund- und Hin-und-zurück-Wegen nur
      Start) → Abschnitt „Bergbahnen an Start und Ziel“ im Routendetail (Name, Art, Abstand, Tal→Berg-Höhe, Fahrzeit;
      Klick zeigt die Bahn auf der Karte) und Hervorhebung (petrol) auf der Karte. Ergebnis: 308 von 1'000 Routen.
      Ob die Bahn zur Wanderzeit fährt, steht als „ungeprüft“ dabei.
    - **Info-Fenster** (Klick auf Linie, Seil in 3D oder Station; ein Klick dort wählt die Route nicht ab): Art,
      Betreiber, Tal-/Bergstation mit Höhe und Quelle, Höhendifferenz, Länge, Fahrzeit, Kapazität,
      Betriebszeiten, Website, OSM-Link. **Fahrplan:** kein SBB-Deep-Link (wie Nr. 54, Format nicht dokumentiert);
      stattdessen „Abfahrten <Station>“ auf Klick: transport.opendata.ch sucht die nächste Haltestelle; nur ≤ 150 m
      von der Station zählt, sonst „keine Fahrplan-Haltestelle gefunden“. Abfragen über den lokalen Cache (Nr. 66;
      Haltestelle 30 Tage, Abfahrten 15 min).
    - **Tests:** pytest `test_lifts.py` (Stützen und Masthöhen, Stationsnamen nur in der Nähe, nur getaggte Werte,
      Ausweiche = eine Standseilbahn, Zahnrad nach Linie, Depotgleise weg, Dauerformate, Höhenquelle, Zuordnung der
      Höhen ohne Verschieben, echte Datei); Vitest `lifts.test.ts` (Seilhöhen gerade zwischen Stützen, keine Höhe bei
      unbekanntem Gelände, Stationen im Umkreis, Start/Ziel, Fakten mit „ungeprüft“, Haltestelle ≤ 150 m,
      Abfahrten, echte Datei). Browser (Chromium, Port 5175): 3D Zermatt/Pilatus/First, Routendetail
      „First – Bachalpsee“ mit 2 Bahnen, Info-Fenster, Klick auf Station lässt die Route gewählt.
      **Nicht geprüft:** Desktop-App (Tauri) und echte Abfahrtsabfrage im Browser (Klick nicht ausgeführt),
      Darstellung auf Luftbild/Wanderkarte, Dunkelmodus.

76. **Einstellungen** (Wunsch Jan, 2026-12-12; Rust-Plan Phase 1–3).
    - **Entscheid:** Ein Einstellungen-Dialog („Meine Daten“ > „Einstellungen …“, Rahmen wie der Wanderung-
      Dialog). Desktop-App: Speicher-Anzeige (Kacheln: Anzahl, Grösse, Obergrenze mit Balken; Zwischenspeicher
      cache.db: Antworten und Grösse; user.db; Sicherungen; Datenordner), „Kacheln löschen“ und „Zwischenspeicher
      leeren“ mit Rückfrage im Dialog, Offline-Schalter (persistent in user.db, wirkt sofort), Anfragen nach
      aussen aus `net_log` je Tag und Server der letzten 7 Tage (Anzahl, Datenmenge, Fehler) mit Hinweis auf die
      einzigen angefragten Dienste. Browser: nur Verbindungsstatus und Browser-Speicher
      (`navigator.storage.estimate`, sonst „ungeprüft“); alles andere mit Hinweis „nur in der Desktop-App“.
    - **Begründung:** Nutzerdaten (user.db, Sicherungen) werden von keinem Lösch-Befehl berührt; gelöscht wird
      nur, was neu geladen werden kann (tiles.mbtiles, `api_cache`). Der Anfragen-Log bleibt beim Leeren erhalten,
      damit die Übersicht nach aussen vollständig bleibt. Neue Befehle `storage_info` (Dateigrössen inkl. WAL,
      Zähler) und `cache_clear`; `net_status`, `net_set_offline`, `tiles_stats`, `tiles_clear` aus Phase 1 nur
      verdrahtet. Reine Logik (Formatierung, Gruppierung nach Tag) in `src/logic/settings.ts` mit Vitest; Rust-
      Tests für `api_stats`/`clear_api` und Dateigrössen.
    - **Offen:** Die Kachel-Obergrenze (`tiles_set_cap`) ist noch nicht einstellbar, nur angezeigt. Desktop-Dialog
      nur gegen Mock-Befehle im Browser geprüft, nicht in der echten App; `npx tauri build` scheiterte am fremden
      `tests/lifts.test.ts` (`node:fs`-Typen), Rust-Teil kompiliert (`cargo build`, clippy).
    - **Geprüft:** cargo test/clippy/fmt, Vitest; Dialog im Browser und gegen nachgebildete Desktop-Schnittstelle
      (Playwright). **Nicht geprüft:** in der echten Desktop-App; Kachel-Obergrenze nur angezeigt, nicht
      einstellbar.

77. **Fussweg Haltestelle ↔ Weg im Tagesplaner, Tagesplan als Kalendereintrag (.ics)** (Wunsch Jan, 2026-12-12).
    - **Fussweg einrechnen** (`src/logic/access.ts`, `src/ui/tripwalk.ts`): Zwischen Haltestelle und Startpunkt
      (nach der Anreise mit Bus/Bahn) sowie Ziel und Haltestelle (vor der Rückfahrt) steht eine eigene Zeile
      „Fussweg A → B: ca. 12 min · 0,8 km“ mit Herkunft der Zahl. Die Zeiten verschieben sich: „Am Start um“ sucht
      die Verbindung, die um die Gehzeit früher an der Haltestelle ankommt; die Rückverbindung wird ab
      Ziel + Gehzeit gesucht. Bei Auto + Bus/Bahn (am Ziel parken, ÖV zurück zum Auto) gilt dasselbe für die
      ÖV-Teile; die Gehzeit Parkplatz ↔ Haltestelle bleibt in der bisherigen Pufferzeit.
    - **Datenbasis:** Position der Haltestelle = OSM-Haltestelle aus den Routen-POIs mit dem Namen von `pt_start`/`pt_end`
      (bei gleichem Namen die nächste zum Wegende). Distanz und Zeit:
      1. **Weg über das lokale Wanderwegnetz** (derselbe Worker/Graph wie „Eigene Route“, `snap` + A*, Haltestelle und
         Startpunkt höchstens 150 m vom Netz); Gehzeit nach der Schweizer Formel auf dem Höhenprofil des Weges; die
         Reststücke bis zum Netz (Strassen, nicht im Netz) als Luftlinie × 1,3 bei 4 km/h.
      2. Sonst (nicht verbunden, Worker/Kacheln nicht erreichbar, über 6 s): **Luftlinie × 1,3 bei 4 km/h, immer
         gekennzeichnet „Luftlinie, Schätzung“.** Begründung: Strassen und Wege sind länger als die Luftlinie
         (1,3 ist eine vorsichtige Faustregel für bebautes Gelände und Hänge), 4 km/h liegt unter der Schweizer
         Formel (≈ 4,2 km/h flach), weil Strassen, Querungen und Gepäck dazukommen; zu früh geplant ist besser als
         ein verpasster Zug. Kein Fussweg-Routing im Strassennetz (kein Backend, keine neue Fremdquelle).
      Unter **50 m** wird der Fussweg weggelassen (keine Zeile, keine Zeit). Fehlt die Position der Haltestelle,
      steht ein Hinweis „Fussweg nicht eingerechnet“ – nie ein erfundener Wert. Antworten werden je Sitzung gemerkt.
    - **Kalendereintrag** (`src/logic/ics.ts`, `src/logic/dayplan.ts`): Knopf „Als Kalendereintrag (.ics)“ unter dem
      Zeitplan und – für die gerade geplante Route – im Dialog „Aufs Handy“ („Tagesplan im Kalender“). Eine Datei,
      bis zu drei Termine: **Anreise** (Abfahrt, Linie, Gleis/Kante, Umstiege, Ankunft, Fussweg), **Wanderung**
      (Start, Pausen mit Zeiten, Ziel; Ort = Startpunkt) und **Rückfahrt** (Fussweg, Abfahrt, Gleis, Ankunft zuhause).
      Beschreibung = der Zeitplan als Text; Link zur Route (`#route=…`) als `URL` und in der Beschreibung (nur im
      Browser, in der Desktop-App gibt es keine http-Adresse). Gleis/Kante nur, wenn der Fahrplan eines liefert;
      fehlt die Rückverbindung, gibt es keinen Rück-Termin.
    - **Format (RFC 5545):** CRLF, Zeilenfaltung bei 75 Oktetten (UTF-8, nie in einem Zeichen), Escape von `\ ; ,` und
      Zeilenumbrüchen, `DTSTART;TZID=Europe/Zurich` mit eigenem `VTIMEZONE` (CET/CEST mit Regeln letzter Sonntag
      März/Oktober), `DTSTAMP` in UTC, stabile `UID` (`<Route>-<Tag>-out|hike|back@wanderrouten-schweiz`, ein
      erneuter Import aktualisiert statt zu verdoppeln). Zeiten nach Mitternacht rollen ins Datum.
    - **Speichern:** Browser: Download; Desktop-App: bestehender `saveTextFile` (Speichern-Dialog); Rust
      `save_text_file` erlaubt jetzt `.ics` („Kalendereintrag“) neben `.gpx` und `.json`, sonst nichts.
    - **Tests:** Vitest `tests/dayplan.test.ts` (Fussweg: Luftlinie, Netzweg, 50-m-Grenze, Haltestellensuche; ICS:
      Escape, Faltung mit Umlauten, Zeit nach Mitternacht, CRLF/VTIMEZONE/drei Termine, kein Gleis ohne Gleis, ohne
      Link/Rückfahrt); Rust `only_gpx_json_and_ics_are_saved`. Von Hand geprüft (Playwright, Vite): Leuk Stadt ↔
      Erschmatt mit ÖV ab Lausanne – ein Fussweg über das Netz (70 m), einer als Luftlinie (350 m); die .ics wird
      geladen (CRLF, ≤ 75 Oktette je Zeile). Import in eine echte Kalender-App steht noch aus.

78. **Eine taktische Karte statt drei Kartenarten** (Wunsch Jan, 2026-12-12: „nur noch eine Karte, ruhig, klar,
    taktisch“; Zusatz „Wanderwege auf der taktischen Karte eindeutig lesbar“).
    - **Entscheid:** Der Umschalter Karte / Wanderkarte / Luftbild ist weg. Es gibt eine Karte: Papier,
      Reliefschattierung, die Flächen und Linien der swisstopo-Basiskarte „leicht“ (Wald, Felsschraffur, Geröll,
      Höhenlinien, Gebäude) und darüber eigene Vektor-Ebenen. Die Landeskarte als Rasterbild und das
      Raster-Wanderwegnetz (`ch.swisstopo.swisstlm3d-wanderwege`, WMTS) werden nicht mehr geladen. Ersetzt die
      Kartenwahl aus Nr. 53 und Nr. 59.
    - **Quellen nur Vektordaten:** alles aus `ch.swisstopo.base.vt` und `ch.swisstopo.relief.vt` (Daten aus
      swissTLM3D/swissNAMES3D). Nichts aus dem Luftbild oder der Wanderkarte abgeleitet.
      - **Wanderwegnetz** aus `transportation`, Attribut `sac_scale`: `hiking` = Wanderweg, `mountain_hiking` =
        Bergwanderweg, `alpine_hiking` = Alpinwanderweg. Geprüft gegen die swissTLM3D-Wanderwege von Nr. 70
        (Kachel z12 Berner Oberland: 1'024 von 1'029 Stücken gleiche Kategorie, die übrigen an Verzweigungen).
      - **Wegart** aus `class`: Strasse (minor, tertiary … ) hohle Linie, Fahrweg (`track`) durchgezogen, Fussweg/
        Pfad (`path`, `footway`, `steps`, `mask_terrain`) gestrichelt, Wegspur (`trail`, `via_ferrata`) gepunktet.
        Farbe = Kategorie (gedämpftes Gelb/Rot/Blau), dünn (0,8–3 px), ab Zoom 11. Die Routen (Nr. 72) bleiben
        dick mit weissem Rand obenauf, die Bergbahnen (Nr. 75) auch.
      - **Belag** aus `surface` (`paved` → Hartbelag, `unpaved` → Naturbelag, fehlt → „ungeprüft“), Brücke/Tunnel/
        Furt aus `brunnel`, Treppe aus `subclass`, „über Fels/Geröll“ aus `mask_rock_*`/`mask_scree_*`.
      - **Hütten** (`poi` alpine_hut, wilderness_hut) als Hüttensymbol ab Zoom 10, Name ab 12,5;
        **Bushaltestellen** (`poi` bus_stop/tram_stop) als kleines Quadrat ab 13, Name ab 15; Bahnhöfe wie bisher;
        **Pässe** (`mountain_peak` saddle, nur mit Namen) als „)(“ ab 12, Name und Höhe ab 13.
      - **Gipfel:** Der bisherige Filter kannte nur `peak`; die Kacheln nennen grosse Gipfel `main_peak`/
        `alpine_peak` (Eiger, Mönch fehlten). Jetzt alle Gipfelklassen ausser `saddle`.
      - **Fels** = Schraffur `hachure` (etwas kräftiger als im Stil), **Geröll** = Punktmuster `scree` (dafür wird
        das Sprite der Basiskarte geladen), **Gletscher** = eigene helle Fläche mit blauem Rand auf allen
        Zoomstufen (der Stil blendet sie ab Zoom 14 aus), **Höhenlinien** 100 m schon ab Zoom 11 (Stil ab 13).
      - Bäche heller als Flüsse, damit sie nicht mit den Wegen konkurrieren.
    - **Klick auf einen Weg** (ab Zoom 12, wenn keine Route/Bahn getroffen): Kategorie, Wegart, Belag, Bauwerk,
      Umgebung, Steigung, Abschnitt.
      - Umgebung nur aus den Kartenflächen an der Stelle (Wald, Fels, Geröll, Gletscher, Gewässer,
        Feuchtgebiet). Sonst „kein Wald, Fels, Geröll oder Gletscher in den Kartendaten“ – nie „Wiese“ geraten.
      - Steigung aus den 3D-Linien des swissTLM3D-Wanderwegnetzes (`data/trailgraph`, Höhen aus swissALTI3D, Nr.
        70): nächste Kante ≤ 12 m, Höhendifferenz über 50 m um den Klickpunkt, in Prozent mit eigenen Klassen
        (unter 5 % flach, 5–15 % mässig steil, 15–25 % steil, 25–40 % sehr steil, ab 40 % extrem steil),
        als Schätzung gekennzeichnet. Dazu Länge, Auf- und Abstieg bis zur nächsten Verzweigung. Kein Graph-Weg in
        der Nähe → „ungeprüft“.
      - Ein Klick auf einen Weg wählt eine gewählte Route nicht ab (wie bei Bahnen); Esc und × bleiben.
    - **Ebenen** neu gruppiert: „Auf der Karte“ (Wanderwegnetz, Hütten und Haltestellen, Flüsse und Seen, Bahn und
      Bergbahnen, Hauptstrassen, Orte/Gipfel/Pässe – alle an), „Taktik“ (Hangneigung über 30°, aus), „Prüfen“
      (Luftbild, aus). Gespeichert in `wr.map.v3` (aus `wr.map.v2` wird nur 3D übernommen, damit das Wegnetz bei
      allen an ist).
    - **Hangneigung über 30°:** swisstopo `ch.swisstopo.hangneigung-ueber_30` (aus swissALTI3D, 10 m, Stand
      01.01.2026) über den Kachel-Speicher (WMTS-Host ist im Desktop schon freigegeben), Deckkraft 0,5–0,6 unter
      Wegen und Routen. Fünf Klassen laut Legendenbild (30–35°, 35–40°, 40–45°, 45–50°, über 50°) in der Legende,
      sobald die Ebene an ist, mit „Geländehinweis, keine Lawinenbeurteilung“. Die amtliche Ableitung statt eigener
      Rechnung aus den AWS-Terrain-Kacheln: diese sind gröber (Mapzen, ≈ 30 m Quelle) und die Neigung daraus wäre
      ungenauer.
    - **Luftbild nur als Prüfoption:** behalten, weil sich damit Wege und Flächen der Vektordaten vor Ort
      abgleichen lassen (Fehler in swissTLM3D finden). Standardmässig aus, nicht gespeichert, unter „Prüfen“,
      liegt unter Wegen und Routen. Daraus wird nichts abgeleitet. Nicht mehr vorgeladen (wie die Landeskarte).
    - **Legende:** neuer Abschnitt „Wanderwegnetz“ (drei Farben, vier Linienarten, Klick-Hinweis) und „Gelände und
      Orte“ (Hütte, Haltestelle, Pass, Fels, Geröll, Gletscher), Hangneigungsklassen nur bei aktiver Ebene. Die
      Legende scrollt, wenn sie höher als die Karte wird.
    - **Nicht umgesetzt (Recherchestand, siehe DATA_SOURCES „Geprüft, noch nicht eingebunden“):**
      - SLF-Lawinenbulletin: offen nutzbar (CC BY 4.0, CORS offen, GeoJSON mit 149 Warnregionen, ≈ 2,3 MB). In der
        Desktop-App fehlt `aws.slf.ch` in den freigegebenen Hosts (`crates/wr-net`, Rust-Build nötig).
      - Sperrungen/Umleitungen Wanderwege (ASTRA): nur WMS, Attribute per `identify` als JSON (CORS offen). Host
        im Desktop nicht freigegeben; der Kachel-Speicher hat keine kurze Gültigkeit, täglich geänderte
        Sperrungen würden veraltet gezeigt. Braucht Abruf über `apicache` mit kurzer Gültigkeit (≤ 1 Tag) und
        „Keine Sperrung gemeldet, Stand …“ statt „frei“.
      - Wegweiser-Standorte: in keiner offenen Bundes-Vektorquelle gefunden (nicht in `base.vt`, nicht im
        swissTLM3D-Wanderweg-Datensatz) → nicht gezeigt.
      - Steigung je Wegstück als Kartenfarbe und Wegart/Belag im Planer „Eigene Route“: braucht die Graph-
        Erweiterung (siehe Entwurf unten).
    - **Tests:** Vitest `tactical.test.ts` (Kategorie aus `sac_scale`, Wegart/Belag/Bauwerk nur aus Attributen,
      „ungeprüft“ ohne Attribut, Steigung über 50 m auf einer 3D-Linie, Ränder, zu kurze Linien, Klassen, Umgebung
      ohne „Wiese“, Stil gültig nach MapLibre-Style-Spec, keine Raster-Kartenarten mehr, jede Ebene des Umschalters
      existiert, Legende).
    - **Geprüft im Browser** (Chromium, Port 5175, Screenshots 2D/3D, Zoom 8/11/14/16, Alpen/Mittelland/Hochalpin,
      gewählte Route, Klick-Info, Hangneigung mit Legende): siehe Bericht. **Nicht geprüft:** Desktop-App (Tauri),
      Dunkelmodus, Handy-Ansicht.

    - **Entwurf (offen): Steigung und Wegart im Graph**
      - `pipeline/trailgraph.py`: je Kante zusätzlich Wegart (swissTLM3D `objektart`: Strasse/Fahrweg/Weg/Wegspur), Belag
        (`belagsart`, falls im Datensatz; sonst aus `base.vt` nicht übertragbar → „ungeprüft“) und maximale Steigung je
        50-m-Fenster (aus den Z-Werten, schon vorhanden). Attributbyte hat noch 5 freie Bits: 2 Bit Wegart, 1 Bit Belag
        bekannt/hart, Steigungsklasse in einem neuen Varint (Formatversion 2, Decoder liest Version 1 weiter).
      - Karte: optional „Steigung der Wege“ als Färbung der Netzlinien in 5 Klassen (eigene GeoJSON-Ebene aus den
        Graph-Kacheln der Ansicht, nur ab Zoom 13).
      - Planer „Eigene Route“: Optionen „Fahrwege meiden“ / „Hartbelag meiden“, Steigungsprofil je Abschnitt. Danach kann
        auch Nr. 72 „Pfad gestrichelt, Fahrweg durchgezogen“ für die Routen umsetzen.

79. **Öffnungszeiten von Hütten und Restaurants** (Wunsch Jan, 2026-12-12; TODO „Öffnungszeiten von Hütten und Restaurants“).
    - **Datenbasis (nur echte Daten):** OSM-Tags aus dem lokalen Geofabrik-Auszug (Stand 2026-12-11), an den
      bestehenden POIs der Routen (Hütten, Restaurants/Cafés/Biergärten), Zuordnung über den OSM-Link des POI
      (`node/…`/`way/…`). `pipeline/hours.py` ergänzt in `data/tracks/*.geojson` nur `tags`: `opening_hours`,
      `opening_hours:kitchen`, `seasonal`, `check_date:opening_hours`, `phone`/`contact:phone` (neu; `opening_hours`
      und `website` waren schon da). Geprüft gegen die Sicherung: Geometrie, `snapped`, Profil und alle anderen Felder
      byte-gleich in den Werten, 833 Dateien/5'810 POI-Einträge ergänzt. `KEEP_TAGS`/`POI_TAGS` und `POI_VERSION` 5
      angepasst, damit ein vollständiger Neubau dieselben Tags erzeugt (dann Auszug neu einlesen).
    - **Eigener Parser** (`src/logic/openinghours.ts`, keine Abhängigkeit; `opening_hours.js` wäre mit ~100 kB und
      eigener Syntax-Tiefe für den Zweck zu gross): Wochentage (auch über das Wochenende), Zeitspannen,
      Spannen über Mitternacht und „24:30“, Monats- und Monatstag-Bereiche (auch über den Jahreswechsel), `off`/`closed`/
      `open`, `24/7`, `PH`, spätere Regeln überschreiben frühere, „,“ startet eine zusätzliche Regel. Alles andere
      (Kommentare, `+`, `sunrise/sunset`, Wochen, Jahre, `[n]`, `SH`, `unknown`, Freitext, reine Datumsangaben ohne Zeit)
      → `null`, die App zeigt den Rohtext mit „nicht ausgewertet“. Ein Tag, den keine Regel abdeckt, gilt als
      geschlossen (OSM-Semantik). Feiertage: nur 1. Januar und 25. Dezember werden als `PH` angewendet, sonst Hinweis
      „Feiertage nicht berücksichtigt“.
    - **Anzeige** (`src/logic/poihours.ts`, `src/ui/pois.ts`, `src/ui/trip.ts`): Pausenorte im Tagesplaner (Hütte/Restaurant)
      und „Einkehr am Ziel“: Zustand für den gewählten Tag zur Pausenzeit (geöffnet / nur teilweise geöffnet / geschlossen,
      mit Tagesstunden und „ausserhalb der Saison (Jun–Okt)“). POI-Liste und Karten-Popup: gewählter Tag aus „Tag planen“
      (sonst heute, mit Uhrzeit); die Liste folgt dem Tag, den man im Planer wählt. Saison (aus den Monatsregeln oder
      `seasonal`), Küche separat. Fehlt der Wert: „Öffnungszeiten ungeprüft – beim Betrieb nachfragen“ mit Website und
      Telefon (`tel:` nur bei reinen Telefonzeichen). Hinweis „OSM-Öffnungszeiten können veraltet sein“ mit
      Stand des Auszugs im Abschnitt „Unterwegs“ und unter dem Zeitplan (ersetzt „Öffnungszeiten nicht geprüft“).
    - **Zahlen (2026-12-12):** 7'982 verschiedene Hütten/Gastro-POIs an den Routen (291 Hütten, 7'691 Restaurants/Cafés);
      mit `opening_hours`: 3'565 (38 Hütten = 13 %, 3'527 Restaurants = 46 %); davon auswertbar 3'310 (14 von 38 Hütten
      – Hütten tragen meist Freitext –, 3'296 von 3'527 Restaurants), insgesamt 93 %. 118 mit Küchenzeiten, 25 mit
      `seasonal`, 3'091 mit Telefon.
    - **Geprüft:** pytest (`pipeline/tests/test_hours.py`), Vitest (`tests/openinghours.test.ts`, 41 Tests: Parser,
      Ablehnungsfälle, Mitternacht, Saison, Pausenfenster, Rundung), alle 3'178 echten `opening_hours`-Werte durch den
      Parser (234 abgelehnt, 0 Fehler), UI im Browser (Playwright, Vite :5176): Hütte „geöffnet 07:00–22:00“,
      „ausserhalb der Saison“, ungeprüft mit Website/Telefon, Rohtext „nicht ausgewertet“, Pausenzeile im Zeitplan.
      **Nicht geprüft:** Wahrheitsgehalt der OSM-Angaben; kantonale Feiertage; Kalender-Export (.ics) trägt die Zeile
      als Text mit.

80. **Wetter unterwegs je Routenabschnitt, Startzeit-Regler** (Wunsch Jan, 2026-12-12; TODO „Wetter entlang der
    geplanten Wanderung“).
    - **Startzeit-Regler** (`src/logic/startdial.ts`, `src/ui/trip.ts`): Unter „Am Start um / Losfahren um“ ein
      Schieber (04:00–16:00, eine gespeicherte Zeit ausserhalb erweitert den Bereich) mit grosser Zeitanzeige und
      Knöpfen −1 h, −10, −5, +5, +10, +1 h (Touch-Grösse 44 px). Tastatur am Schieber: Pfeile ±5 min, mit Umschalt
      ±10 min, Bild auf/ab ±1 h, Pos1/Ende an die Enden. Das Zeitfeld bleibt für die genaue Eingabe; beide sind
      verbunden. Anzeige und Wetter je Abschnitt folgen sofort (ohne Anfrage, Vorschau um die Verschiebung);
      Zeitplan und Verbindungen werden 0,45 s nach der letzten Änderung neu berechnet (Fahrplan Cache-First wie
      Nr. 66), damit beim Ziehen keine Anfrageserie entsteht.
    - **Quelle: Open-Meteo, Modell `meteoswiss_icon_seamless`** = MeteoSchweiz ICON-CH1 (1 km, 33 h) und danach
      ICON-CH2 (2 km, 120 h). Begründung: stündliche Werte mit Höhenbezug (`elevation`, Temperatur auf die Höhe
      umgerechnet), mehrere Koordinaten in einer Anfrage, JSON mit offenem CORS, schon in der App und in der
      Desktop-Freigabe (`wr-net`) – kein neuer Host, kein Rust-Build. MeteoSchweiz Open Data liefert ICON-CH nur als
      GRIB2-Dateien (STAC); das braucht einen Dekoder und grosse Downloads bzw. ein Backend – für eine reine
      Browser-App ohne Server ungeeignet. Bedingungen Open-Meteo: nicht-kommerziell frei (< 10'000 Aufrufe/Tag),
      Daten CC BY 4.0 mit Link „Weather data by Open-Meteo.com“ neben den Daten; MeteoSchweiz-Daten CC BY.
      ICON-CH liefert keinen UV-Index und kein `lightning_potential`: UV kommt aus Open-Meteo `best_match` in
      derselben Anfrage; Gewitter werden aus Wettercode und CAPE bewertet. Reicht ICON-CH nicht bis zum Tag (Tag 6/7
      im Tagwähler), wird der ganze Tag aus `best_match` genommen und als „gröberes Globalmodell“ beschriftet.
    - **Wenige Anfragen:** Route in gleich lange Abschnitte von ~2,5 km (höchstens 12; längere Routen bekommen
      längere Abschnitte). Je Abschnitt ein Punkt: der **höchste Profilpunkt** mit seiner Höhe (Gewitter, Wind und
      Kälte sind dort am stärksten). Koordinaten auf 0,001° (~100 m), Höhe auf 10 m gerundet. **Eine Anfrage je
      Route, Tag und Gehrichtung** (`start_date = end_date`, 24 Stunden), gültig 1 h (Cache-First). Modellstand aus
      `api.open-meteo.com/data/meteoswiss_icon_ch{1,2}/static/meta.json` (`last_run_initialisation_time`, 1 h):
      angezeigt wird der Lauf von ICON-CH1, wenn er das Ende der Wanderung noch abdeckt, sonst ICON-CH2; dazu die
      Abrufzeit und „ältere gespeicherte Vorhersage“, wenn der Server nicht erreichbar war. Startzeit-Änderungen und
      die Empfehlung rechnen nur lokal.
    - **Zeitplan je Abschnitt:** Gehzeit nach Schweizer Formel auf dem Profil in Gehrichtung (bei Hin und zurück mit
      Rückweg, bei „andersherum“ umgedreht), auf die Gehzeit des Tagesplans skaliert; Pausen verschieben die Uhr
      (Pause genau auf einer Grenze zählt zum früheren Abschnitt). Bewertet werden alle Stunden, die man laut Plan im
      Abschnitt ist; fehlt eine Stunde (z. B. nach Mitternacht), steht „keine Vorhersage für diese Zeit“ (grau).
    - **Schwellen (eigene Faustregel, keine Warnung), Stufe 1 = Vorsicht (gelb), 2 = ungünstig (rot):**
      - Gewitter: Wettercode 95–99 → 2; CAPE ≥ 1'000 J/kg und Regen ≥ 30 % → 2; CAPE ≥ 400 J/kg und Regen ≥ 20 %
        oder CAPE ≥ 1'500 J/kg → 1. (CAPE < 300 schwach, 1'000–2'500 kräftig; ohne Auslöser/Schauer entsteht selten
        ein Gewitter, darum mit Regenwahrscheinlichkeit kombiniert.)
      - Regen: ≥ 2,5 mm/h (WMO „mässig“) oder ≥ 70 % mit ≥ 0,5 mm/h → 2; ≥ 40 % oder ≥ 0,3 mm/h → 1.
        Schnee (Codes 71–77, 85, 86): ≥ 1 mm/h Wasser → 2, sonst 1.
      - Böen: ≥ 70 km/h → 2 (Bft 8–9, auf Graten gefährlich), ≥ 50 km/h → 1 (Bft 7) – gleich wie die Tagesbewertung
        (`rateDay`).
      - Gefühlte Temperatur: ≥ 30 °C → 2, ≥ 26 °C → 1; ≤ −20 °C → 2, ≤ −10 °C → 1.
      - UV-Index ≥ 6 (WHO „hoch“) → 1, nie 2 (Sonnenschutz hilft).
    - **Darstellung:** Im Tagesplaner „Wetter unterwegs“ zwischen Regler und Zeitplan: Zusammenfassung („2 ungünstig,
      1 mit Vorsicht von 7 Abschnitten“), je Abschnitt km, Uhrzeit dort, Höhe, kurze Begründung („Gewitterrisiko ab
      14 Uhr · Böig ab 10 Uhr“) und Werte (Temperatur, gefühlt, Regen %, mm, CAPE ab 100, Böen, UV, Sonnenanteil).
      Sind alle unauffällig, ist die Liste eingeklappt. Im **Höhenprofil** ein farbiges Band oben (grün/gelb/rot/grau,
      Tooltip je Abschnitt, in Profilrichtung; bei „andersherum“ gespiegelt). **Karte:** eigener Zusatz
      `src/ui/weathermap.ts` (gelb/rot als weicher Saum unter der Route, unauffällige Abschnitte nicht gezeichnet);
      noch nicht eingehängt, weil die Kartendateien gerade bearbeitet werden – eine Zeile `attachWeatherLayer(map)`
      in `app.ts` neben `attachLifts`.
    - **Empfehlung** (`adviseStart`): Risiko = Summe über die Stunden im Abschnitt (minutengenau) × Gewicht je Gefahr
      und Stufe (Gewitter 3/10, Böen 2/6, Regen/Schnee 1/4, Hitze 1/3, Kälte 0,5/2, UV 0,5). Gesucht wird jede
      Startzeit 05:00–12:00 in 10-min-Schritten, aber nicht vor der Dämmerung (Sonnenaufgang − 30 min, aus
      Open-Meteo `daily`) und nur mit Ziel ≥ 30 min vor Sonnenuntergang; die ganze Wanderung muss in der Vorhersage
      liegen. Vorschlag nur, wenn das Risiko um mindestens 1 Punkt und 30 % sinkt; bei Gleichstand die Zeit am
      nächsten zur gewählten. Text: „Früher starten – um 07:40 am Start statt 08:30, um Gewitterrisiko ab 13 Uhr bei
      km 9,6–11,9 (bis 2'678 m) zu meiden“, mit Suchbereich und Punkten, Knopf „Übernehmen“ (setzt „Am Start um“ auf
      die Zeit) – nie automatisch. Ist etwas rot und keine Zeit deutlich besser: „anderen Tag oder kürzere Route
      erwägen“.
    - **Unsicherheit sichtbar:** „Vorhersage = Modellschätzung, keine Warnung. Im Gebirge kann das Wetter lokal stark
      abweichen; Gewitter entstehen kleinräumig und rasch. Vor dem Start aktuelle Warnungen bei MeteoSchweiz prüfen.“,
      dazu Modell, Modelllauf, Abrufzeit und Quellenlink. Angezeigt wird nur für einen Tag von heute bis +6 mit echten
      Daten; sonst bleibt der Bereich leer (bei Netzfehler ein Satz „gerade nicht erreichbar“).
    - Code: `src/logic/routeweather.ts` (Logik, Anfrage), `src/logic/startdial.ts`, `src/ui/routeweather.ts`,
      `src/ui/wxband.ts` (geteilter Zustand Planer → Profil/Karte), `src/ui/weathermap.ts`, `src/styles/weather.css`;
      geändert `src/ui/trip.ts`, `src/ui/profile.ts` (Band, neuer optionaler Parameter), `src/ui/detail.ts` (Route-ID
      ans Profil), `src/ui/planner.ts` und `src/logic/weather.ts` (Sonnenaufgang).
    - **Tests:** Vitest `tests/routeweather.test.ts` (Abschnitte, Uhrzeiten mit Pausen, Anfrage-URL/Bündelung,
      Parser ICON-CH/Fallback/leer, Modelllauf, Zeitzone, alle Schwellen, Abschnittsbewertung, Risiko, Empfehlung inkl.
      Sonnenuntergang, Dämmerung, fehlende Daten), `tests/startdial.test.ts` (Schritte, Bereich, Tasten, Entprellung).
      Von Hand (Playwright, Vite :5176): echte Vorhersage Hardergrat/Eiger Trail (Dezember: alles unauffällig, Band
      grün); mit einer im Test eingespielten Gewitterlage (nur Testantwort, nicht in der App) Band rot/gelb an der
      richtigen Stelle auch bei umgedrehter Richtung, Vorschlag 07:40 statt 08:30, „Übernehmen“ setzt die Zeit,
      danach kein Vorschlag mehr; Knöpfe ±1 h und Tasten ±5/±10/−60 ändern Zeit und Zeitplan.
      **Nicht geprüft:** Karten-Zusatz im Browser (nicht eingehängt), Desktop-App, Sommerlage mit echten Gewittern,
      Treffsicherheit der Schwellen.

81. **Haltestellen mit allen Linien auf der Karte – lokal aus dem Fahrplan** (Wunsch Jan, 2026-12-12: „sehen, wo Busse
    und Bahnen halten und welche Linien genau dort stoppen“; Teil von „Alles lokal, online nur bei Bedarf“).
    - **Quelle: offizieller Fahrplan GTFS von opentransportdata.swiss**, Fahrplanjahr 2027 (`timetable-2027-gtfs2020`,
      Datei `gtfs_fp2027_20261210.zip`, 130 MB, entpackt 2 GB; gültig 13.12.2026–11.12.2027 laut `feed_info.txt`).
      Nutzungsbedingungen gelesen: dateibasierte Daten frei und ohne Registrierung, Aufbereiten/Publizieren erlaubt,
      Pflicht „opentransportdata.swiss“ als Bezugsort nennen und regelmässig aktualisieren (DATA_SOURCES).
      Fahrplanjahr automatisch: ab einer Woche vor dem Fahrplanwechsel (Sonntag nach dem 2. Samstag im Dezember) das
      kommende Jahr (`--year` überschreibt).
    - **Pipeline** `python -m pipeline.stops`: GTFS einmal laden (Permalink, Fortschritt alle 25 MB, Zeitlimit 30 min,
      Cache `pipeline/cache/gtfs/`, nicht im Git), dann ein Durchgang über die ZIP ohne Entpacken, `stop_times.txt`
      zeilenweise mit dem csv-Modul (18,3 Mio. Zeilen, 1,14 Mio. Fahrten, ≈ 60 s). Je Haltestelle: Elternhaltestelle
      (`location_type=1`) mit Kanten/Gleisen nur als Anzahl, Haltestellen ohne Eltern einzeln; Name, Lage,
      Haltestellennummer (Spalte `didok`); Verkehrsmittel aus `route_type` (Grund- und erweiterte HVT-Typen: 1xx
      Bahn, 7xx Bus, 900 Tram, 1000 Schiff, 1300 Seilbahn, 1400 Standseilbahn, 1303 Aufzug = übrige) und Kategorie
      (`route_desc`: S, IR, B, GB, PB, SL, BAT, CC …); je Linie Nummer, Betreiber, **Richtungen = `trip_headsign` der
      Fahrten, die dort abfahren** (Einsteigen erlaubt, nicht letzter Halt; ohne Headsign der letzte Halt der Fahrt),
      häufigste zuerst, höchstens 6 (Rest als „+n weitere“); Linien, die dort nur enden: „endet hier“. Nur
      Haltestellen in einem Rahmen um die Schweiz (Grenzorte bleiben, Paris/Hamburg nicht).
    - **Umfang:** 32'293 Haltestellen (alle mit mindestens einer Linie; Bus 29'214, Bahn 1'996, Tram 618, Seilbahn 570,
      Schiff 288, Standseilbahn 135, Metro 28, übrige 40), 4'157 Linien, 427 Betreiber, 6'578 Richtungsnamen,
      70'527 Linien-Halt-Einträge. **Eine Datei** `data/stops.json` 3,5 MB, gzip 1,0 MB – unter der 3-MB-Grenze,
      daher nicht in Kacheln geteilt; kompakt als Tabellen (Linien, Betreiber, Richtungen über Index). Der Build
      kopiert sie (`vite.config.ts`). Geladen erst ab Zoom 9,5 oder bei gewählter Route.
    - **Karte** (`src/map/stops.ts`): ruhige Symbole je Verkehrsmittel – Bahnhof/Metro weisser Kreis mit dunklem
      Rand (Metro mit Punkt), Schiff mit blauem Rand ab Zoom 10,5 (Ebene „Bahn und Bergbahnen“), Bus kleines
      Quadrat wie bisher, Tram Quadrat mit Punkt, Seil-/Standseilbahn Raute ab Zoom 13 (Ebene „Hütten und
      Haltestellen“); Namen ab 12 bzw. 15. **Zusammengeführt:** Sobald die Datei geladen ist, werden die Bahnhofskreise
      und -namen (`ov-station*`) und die Bushaltestellen-Quadrate (`tk-stop`) der Vektorkacheln entfernt – jede
      Haltestelle erscheint einmal. Fehlt die Datei, bleiben die Kachel-Symbole.
    - **Info-Fenster** (Klick; wählt die Route nicht ab): Bahnhof/Haltestelle, Verkehrsmittel, Anzahl Kanten/Gleise,
      alle Linien nach Verkehrsmittel gruppiert (Nummer als Marke, Richtung/Endhalt, Kategorie, Betreiber),
      Fahrplanjahr und Gültigkeit, Hinweis „nicht jede Linie fährt täglich oder in jeder Saison“, Quelle
      opentransportdata.swiss. Vor Beginn oder nach Ende der Gültigkeit ein sichtbarer Hinweis („noch nicht in Kraft“
      bzw. „abgelaufen – Pipeline neu ausführen“). Knopf „Abfahrten …“: nur auf Klick, Cache-First (Nr. 66, 15 min),
      direkt über die Haltestellennummer `stationboard?id=…` (ohne Nummer: Suche nach Position ≤ 150 m wie Nr. 75).
      Liegt eine Haltestelle auf einer Bergbahn-Linie, öffnet der Klick die Haltestelle; eine Bergbahn-Station
      geht vor.
    - **Bezug zur Route:** Haltestelle an Start und Ziel (bei Rund-/Hin-und-zurück-Wegen nur Start) petrol umringt,
      auch weit herausgezoomt: gleicher Name wie `pt_start`/`pt_end` (Schreibweise vereinheitlicht, „Grindelwald,
      Terminal“ = „Grindelwald Terminal“) bis 1,5 km vom Wegende, sonst die nächste Fahrplan-Haltestelle bis 400 m.
    - **Legende:** Abschnitt „Haltestellen (Fahrplan 2027, gültig …)“ mit Symbolen, Zoomstufen, Hervorhebung.
    - **Tests:** pytest `test_stops.py` (kleines GTFS-Fixture als ZIP und Ordner: Eltern/Kanten, Eingänge zählen nicht,
      Richtungen nur aus Fahrten, Headsign fehlt → letzter Halt, Ein-/Aussteigeverbote, unsortierte Fahrtzeilen,
      Linie endet hier, ferne Halte weg, Betreiber/Typen, Gültigkeit aus feed_info bzw. calendar, `didok`,
      Fahrplanjahr, route_type-Gruppen); Vitest `stops.test.ts` (Format, Verkehrsmittel/Priorität, Linien und
      Richtungen, Linienmarke, Gruppen, Gültigkeit/Zustand, Abfahrten-URL, Umkreis, Start/Ziel nach Name und
      Nähe, echte Datei). Browser (Chromium, Vite :5175): Route „Höhenweg Schynige Platte – First“ (Start umringt),
      Interlaken z11, Grindelwald z15, Info-Fenster Bahnhof Grindelwald (CC 64, R61) und Bus „Grindelwald,
      Rothenegg“ (121), Abfahrten (eine einzige Anfrage, erst auf Klick), Route bleibt gewählt, keine Fehler.
      **Nicht geprüft:** Desktop-App (Tauri), 3D-Ansicht, Handy, Dunkelmodus, `vite build` (nur Kopierliste ergänzt).

82. **Wegart, Belag und Steigung im Wegnetz-Graph; Planer-Vorlieben; Ebene „Steigung der Wege“** (Wunsch Jan,
    2026-12-12, TODO „Wanderwege auf der taktischen Karte eindeutig lesbar“, offener Unterpunkt; setzt den Entwurf
    aus Nr. 78 um).
    - **Graph Format 2** (`pipeline/trailgraph.py`, `GRAPH_FORMAT = 2`; die Decoder in Python und TypeScript lesen
      Format 1 weiter – die neuen Werte sind dann „ungeprüft“). Je Kante, nach der Geometrie angehängt:
      - **Wegart** aus swissTLM3D `objektart` (Werte im lokalen Datensatz Stand 2026-07-28 geprüft): „1m Weg“ →
        Pfad, „2m Weg“ → Fahrweg, „3m/4m/6m/8m/10m Strasse“ und Ein-/Ausfahrt → Strasse, „Markierte Spur“ →
        Wegspur, „Platz“, „Verbindung“; anderes/leer → ungeprüft (kommt nicht vor).
      - **Belag** aus swissTLM3D `belagsart`: „Hart“ → Hartbelag, „Natur“ → Naturbelag, „k_W“ (keine Wertangabe)
        → ungeprüft.
      - Wegart und Belag als **Abschnitte entlang der Kante** (Länge in dm + Byte), nicht im Attributbyte wie im
        Entwurf: Kanten sind nach Kategorie zusammengefasst und wechseln oft die Wegart (35'536 von 64'886 Kanten
        haben mehr als einen Abschnitt, 186'621 Abschnitte). So bleiben Knoten, Kanten und Kanten-IDs genau wie in
        Format 1 (geprüft: alle 72'476 Kanteneinträge der 573 Kacheln in Geometrie, Zeiten, Höhen gleich;
        `access.json.gz`, `targets.json.gz` byte-gleich; Snapping-Cache Nr. 72 bleibt gültig).
      - **Steigung** aus den Z-Werten in voller Auflösung (swissTLM3D-3D-Linien, Höhen aus swissALTI3D, nicht
        geglättet): steilste 50 m der Kante (gleitend alle 10 m, in 0,1 %) und eine Klasse je ≈ 50-m-Fenster (Kante
        in n = round(L/50) gleiche Fenster, mittlere Steigung je Fenster), lauflängenkodiert. Klassen wie die
        Klick-Info Nr. 78: unter 5 % flach, 5–15 % mässig steil, 15–25 % steil, 25–40 % sehr steil, ab 40 % extrem
        steil. Kanten unter 20 m: ungeprüft (2'319 Kanten, 24 km).
    - **Ergebnis (swissTLM3D Stand 2026-07-28, 67'019 km):**
      - Wegart: Pfad 25'880 km (38,6 %), Fahrweg 25'016 km (37,3 %), Strasse 14'411 km (21,5 %), Wegspur 1'682 km
        (2,5 %), Platz 27 km, Verbindung 3 km; ungeprüft 0 km.
      - Belag: Hartbelag 17'883 km (26,7 %), Naturbelag 47'449 km (70,8 %), ungeprüft 1'687 km (2,5 %) → Belag für
        97,5 % der km bekannt.
      - Steigung: flach 25'080 km (37,4 %), mässig steil 25'374 km (37,9 %), steil 10'931 km (16,3 %), sehr steil
        5'009 km (7,5 %), extrem steil 601 km (0,9 %), ungeprüft 24 km. Median der steilsten 50 m je Kante 16,7 %.
      - Kacheln 10,02 → 11,33 MB (+13 %), Median 16 → 19 KB, grösste 50 → 56 KB; Ordner `data/trailgraph`
        12,3 → 13,6 MB. Neubau 2 min 23 s (davon Graph 85 s, Ziele/Zugänge 57 s), 2,1 GB RAM.
      - `index.json` neu: `km_way`, `km_surface`, `km_grade`, `grade_rules`.
    - **Planer „Eigene Route“** (`src/ownroute/ways.ts`, `graph.ts`, `ui.ts`):
      - Jede Teilstrecke (`Leg.ways`) trägt die Wegstücke in Gehrichtung (Kategorie, Wegart, Belag,
        Steigungsklasse), geschnitten an Wegart-Abschnitten und Steigungsfenstern.
      - Zusammenfassung je Route: km und % je Wegart, Belag (Hartbelag-Anteil an der Strecke mit bekanntem Belag),
        Steigungsverteilung als Balken und Liste, „ungeprüft“ eigens ausgewiesen; aufklappbare Liste
        „Wegstücke“ (km von–bis, Kategorie, Wegart, Belag, steilste Klasse). Bei „Wege hierher“ je Weg eine kurze
        Zeile (Hauptwegarten, Hartbelag-Anteil).
      - **Vorlieben** „Hartbelag meiden“ und „Fahrwege und Strassen meiden“ (Standard aus): ein gemiedenes Stück
        zählt im A* (und in „Wege hierher“) **1,5-fach**, längengewichtet je Kante; beide an → trotzdem 1,5 (nicht
        2,25). **Nie verboten:** Viele Ziele (Dörfer, Talböden, Pässe, Bergstationen) sind nur über Strassen oder
        Fahrwege erreichbar; ein Verbot gäbe dort keine Route oder unsinnige Umwege. Mit 1,5 wird ein Pfad
        genommen, solange er höchstens 50 % mehr Gehzeit kostet. „Ungeprüft“ wird nie gemieden (nichts
        angenommen). Die A*-Schätzung bleibt zulässig (Faktoren ≥ 1).
      - Beispiel First → Faulhorn hin und zurück: Standard 11,2 km, 3 h 35 min, Fahrweg 91 %, Pfad 9 %; mit
        „Fahrwege und Strassen meiden“ 12,4 km, 3 h 55 min, Pfad 49 %, Fahrweg 51 %.
      - Gespeicherte Routen legen die Wegstücke nicht ab (Format `wr.ownroutes.v1` und Rust-`user.db`
        unverändert); dort steht „beim Planen angezeigt“.
    - **Ebene „Steigung der Wege“** (`src/map/trailslope.ts`, eigene Datei; Einhängen in `app.ts`/`layers.ts`
      offen, siehe Bericht): GeoJSON aus den Graph-Kacheln der Ansicht (höchstens 36 Kacheln, je Kante einmal
      berechnet, Kacheln mit der Klick-Info geteilt), ab Zoom 13, Band 4–9 px unter den dünnen Weglinien
      (Kategorie und Linienart bleiben obenauf lesbar), ruhige Lila-Abstufung hell → dunkel (kein Gelb/Rot/Blau,
      das sind die Kategorien). Fenster „ungeprüft“ ohne Farbe. Legendenabschnitt nur bei eingeschalteter Ebene.
    - **Klick auf einen Weg** (`trailinfo.ts` `graphFactsAt`, `tactical.ts`): Wegart und Belag aus swissTLM3D
      (mit Originalwert, z. B. „Fahrweg (swissTLM3D «2m Weg»)“) statt aus den Vektorkacheln, wenn der Graph sie
      hat; neue Zeile „Steilste 50 m … bis zur nächsten Verzweigung“.
    - **Tests:** pytest `test_trailgraph.py` (Codes nur aus echten Werten, Abschnitte über zusammengefasste
      Ketten ohne neue Kanten, Abschnittslängen exakt, Steigungsfenster und steilste 50 m, kurze Kanten
      ungeprüft, Format 2 hin und zurück, Format 1 lesbar, unbekanntes Format abgelehnt, echtes Netz); Vitest
      `ways.test.ts` (Decoder v1/v2, Wegstücke in Gehrichtung, Zusammenfassung mit „ungeprüft“, Kostenfaktoren,
      A* nimmt Pfad statt Strasse bei Vorliebe und behält die Strasse ohne vernünftigen Umweg, Karten-Ebene,
      Legende, echte Daten First → Faulhorn).
    - **Nicht umgesetzt (Vorschlag):** Routen-Zeichnung Nr. 72 „Pfad gestrichelt, Fahrweg durchgezogen“ – siehe
      Bericht. Untergrund Geröll/Fels und Umgebung (Wald) sind nicht im Graph (Klick-Info nutzt weiter die
      Kartenflächen).
    - **Eingehängt (Integration):** Schalter „Steigung der Wege“ unter „Ebenen“ > „Taktik“ (`src/map/mapControls.ts`,
      `overlays.ts`), gespeichert in `wr.map.v3`; Legendenabschnitt wird erst eingefügt, wenn die Legende steht.

83. **Alles lokal, online nur bei Bedarf: Offline-Karte Schweiz, Vorladen in Rust, Datenstand** (Wunsch Jan,
    2026-12-12; TODO „Alles lokal, online nur bei Bedarf“, Rust-Plan Phase 4, „Vorladen in Rust mit Fortschritt“,
    „Kachel-Obergrenze einstellbar“).
    - **Bestand (Kopie der Desktop-Datenbank vom 12.12.2026, nur gelesen):** `net_log` hat einen Tag: 8'574
      Anfragen, 776 MB – fast alles Kacheln (AWS Terrarium 4'229 / 503 MB, swisstopo-Vektorkacheln 4'186 /
      269 MB, WMTS 156 / 3,7 MB), Open-Meteo 3 Anfragen. Grund: Das TypeScript-Vorladen der ganzen Schweiz
      (Höhen und Karte bis Zoom 12, Relief bis 11, CH-Rechteck) läuft beim ersten Start still im Hintergrund
      (≈ 6'500 Kacheln, ≈ 555 MB); danach kommt beim Start nichts mehr aus dem Netz, beim Zoomen nur Kacheln
      ausserhalb des Bestands (ab Zoom 13). Routen, Wegnetz, Haltestellen, Linien, Bergbahnen, Orte liegen als
      Dateien in der App (`data/`), kein Netz. Im Netz nur auf Bedarf: Wetter (1 h), Abfahrten (15 min, auf Klick),
      Verbindungen (12 h), Fahrzeit (30 Tage), Adresssuche (auf Klick), Kartenstil (7 Tage). Die 156 WMTS-Kacheln
      sind Landeskarte/Luftbild aus der Zeit vor Nr. 78 (Landeskarte wird nicht mehr geladen).
    - **Vorladen in Rust** (`crates/wr-net/src/pack.rs`): ein Hintergrund-Lader (tokio-Aufgabe), immer nur einer.
      Plan je Ebene (AWS-Höhen, swisstopo Basiskarte, swisstopo Relief; alle Server höchstens Zoom 14 laut
      `tiles.json`) und Zoomstufe: **Kacheln, die die Landesgrenze berühren** (swissBOUNDARIES3D aus
      `ch-outline.json`, auf ≈ 300–450 m vereinfacht, 821 Punkte, `ch_outline.json`) statt des Rechtecks – bei
      Zoom 12 1'053 statt 1'890 Kacheln. Oberhalb von „ganze Schweiz bis“ nur Kacheln entlang der Routen (Zellen
      Zoom 14 mit 0,5 km Rand aus `tracks-overview.geojson`, 7'623 von 15'342). Gespeicherte und gültige Kacheln
      (< 90 Tage) werden ohne Anfrage übersprungen (eine Abfrage je Ebene und Zoom); deshalb ist „Fortsetzen“
      einfach derselbe Plan. Grobe Stufen zuerst.
      - **Höflich:** 4 Kacheln/s über alle Server, 2 gleichzeitig, zusätzlich zur Drosselung je Server (Nr. 69);
        wartet, solange die Karte bewegt wird oder lädt (`pack_map_busy` aus `movestart`/`idle`); hält nach 20
        Fehlern in Folge an („später fortsetzen“), sofort bei Offline-Modus; 404 zählt als fehlend, nicht als
        Fehler.
      - **Übersicht automatisch:** In der Desktop-App ersetzt der Rust-Lader das TypeScript-Vorladen der Schweiz
        (gleiche Stufen: Höhen und Karte bis 12, Relief bis 11, `pack_base` nach dem Laden der Karte). Ist alles da,
        geht keine Anfrage hinaus. Das Vorladen um die Ansicht und die gewählte Route bleibt in TypeScript (läuft
        durch `wrtile`). Browser unverändert.
    - **Einstellungen „Offline-Karte Schweiz“** (nur Desktop): „Ganze Schweiz bis“ (Zoom 10–14, Standard 12),
      „Entlang der Routen bis“ (bis 14, Standard 14). **Schätzung vorab**: je Ebene Kacheln, schon da, noch zu
      laden; Grösse = Kacheln je Zoomstufe × mittlere gespeicherte Grösse – gemessen im eigenen Speicher (ab 20
      Kacheln je Stufe, sonst Nachbarstufe ± 2, sonst Referenzmessung vom 12.12.2026), immer als „≈“/Schätzung
      gekennzeichnet; Dauer bei 4 Kacheln/s. Fortschrittsbalken (Abfrage `pack_status` jede Sekunde), Abbrechen,
      Fortsetzen (auch nach Neustart: Plan in `user.db` `meta.pack_user_options`, fertig = `pack_user_done_at`).
      Passt die Schätzung nicht unter 90 % der Obergrenze, startet nichts; Knopf „Obergrenze auf … erhöhen“.
      Ab „ganze Schweiz bis 13“ Hinweis auf die swisstopo-Bedingungen (siehe unten).
    - **Kachel-Obergrenze einstellbar:** Auswahl 1/2/4/8/16/32 GB (`tiles_set_cap`, gespeichert, sofort
      durchgesetzt). Schliesst den offenen Punkt aus Nr. 76.
    - **Schätzung (Referenzgrössen, Kopie des Desktop-Speichers, `real_store_estimate`):**

      | Paket | Kacheln | gesamt ≈ | noch zu laden (Jan) ≈ | Dauer bei 4/s |
      | --- | --- | --- | --- | --- |
      | Übersicht (Höhen/Karte bis 12, Relief bis 11) | 3'366 | 301 MB | 0 (alles da) | – |
      | Ganze Schweiz bis 12 | 4'419 | 396 MB | 91 MB | ≈ 4 min |
      | bis 12, Routen bis 14 (Standard) | 35'094 | 2,2 GB | 1,8 GB | ≈ 2,1 h |
      | bis 13, Routen bis 14 | 39'219 | 2,5 GB | 2,0 GB | ≈ 2,4 h |
      | ganze Schweiz bis 14 | 62'376 | 3,8 GB | 3,3 GB | ≈ 3,9 h |

      Schätzung, nicht gemessen: Die Referenzgrössen ab Zoom 13 stammen aus Berner Oberland/Wallis; ein echter
      Testblock bei First (30 Kacheln, je eine pro Stufe und Ebene) war 52 % grösser als geschätzt (4,0 statt
      2,6 MB) – Alpenkacheln sind grösser als der Durchschnitt, das Mittelland kleiner.
    - **Nutzungsbedingungen (gelesen 12.12.2026):** swisstopo OGD: Nutzung frei, Quellenangabe Pflicht; „bei
      übermässiger Nutzung … kann der Zugang eingeschränkt“ werden. BGDI-Nutzungsbedingungen
      (<https://www.geo.admin.ch/terms-of-use>, 2.3): Desktopanwendungen sind Fair Use; aber „Für den Bezug der
      Datensätze ausserhalb des Kontextes der Webdienste (Nutzung in offline Systemen, Datenbanken usw.) ist der
      Downloadservice zu nutzen“ und kein automatisches Parsing mit hoher Abfrageintensität. Die Zahlen-Tabelle
      der Request-Limite steht nicht im Seitentext (nicht geprüft). Für die Vektorkacheln `ch.swisstopo.base.vt`
      und `relief.vt` gibt es im STAC-Katalog (data.geo.admin.ch, alle Sammlungen durchsucht) **keinen**
      Download; nur Rasterkarten (`pixelkarte-*`) und swissALTI3D. Deshalb: Standard nur bis Zoom 12 ganz CH (wie
      bisher), feiner nur entlang der Routen, langsam, nur auf Klick; ganze Schweiz ab 13 mit Hinweis „nur nach
      Rücksprache (info@geo.admin.ch)“. AWS Terrain Tiles: öffentlicher Bucket ohne Anmeldung, keine Grenzen
      genannt, Quellenangabe je Quelle (Joerd attribution.md).
    - **Datenstand** (Einstellungen, Desktop und Browser): Tabelle Quelle / Stand / Zustand (aktuell, veraltet,
      abgelaufen, noch nicht gültig, ungeprüft). OSM-Auszug (Datum aus `lifts.json`, veraltet nach 90 Tagen –
      eigene Faustregel), Wanderwegnetz (swissTLM3D-Stand aus `trailgraph/index.json`, veraltet nach 400 Tagen –
      Faustregel, swisstopo aktualisiert jährlich), Fahrplan (Gültigkeit aus GTFS; zurzeit „noch nicht gültig“
      bis 13.12.2026). Desktop zusätzlich je Kachelquelle Anzahl, Alter, Anzahl älter als 90 Tage („online beim
      Anzeigen neu geprüft, offline mit altem Stand“), Kachel-Index/Schriften (7 Tage) und gespeicherte Antworten
      je Server mit abgelaufenen. Neue Befehle `data_status`, Speicher-Abfragen `zoom_stats`, `source_ages`,
      `fetched_at_map`, `host_ages` (lesen nur Kopfdaten, nicht die Kacheln).
    - **Browser: Service-Worker** `public/sw.js` (ohne Abhängigkeit, ≈ 50 Zeilen): gebaute Dateien (`assets/…`,
      mit Hash) Cache-First, alles andere der eigenen Seite (index.html, `data/…`) Netz zuerst, gespeicherte Kopie
      nur bei Netzfehler – so verdeckt nie eine alte Kopie neue Routendaten. Kacheln nicht (eigener Speicher
      `tilecache.ts`), fremde Seiten nie. Registriert nur im gebauten Web-Build über HTTPS/localhost, nicht in der
      Entwicklung und nicht in der Desktop-App (`src/platform/sw.ts`).
    - **SLF-Freigabe:** `aws.slf.ch` nur mit Pfad `/api/bulletin/` in den API-Hosts von `wr-net` (Standard-Abstand
      0,5 s). Anzeige des Bulletins bleibt ein eigener TODO-Punkt.
    - **Tests:** Rust: Grenze Schweiz (Bern/Zermatt/Chiasso drin, Mailand/Strassburg nicht), Plan mit
      Routenzellen und Relief-Obergrenze, mittlere Grösse (gemessen/Nachbarstufe/Referenz), Übersicht = bisherige
      Stufen; mit Mock-Server: einmal laden, zweiter Lauf ohne Anfrage, Drosselung (10/s), Abbrechen und
      Fortsetzen ohne doppelte Kachel, Warten bei bewegter Karte, Anhalten bei 503, Offline; Speicher-Statistiken;
      SLF-Pfad. Echter Testblock (30 Kacheln bei First, 4/s, temporärer Speicher): 30 geladen, zweiter Lauf 0
      Anfragen. Vitest `offline.test.ts` (Routenzellen, echte Routen, Dauer, Fortschritt, Datenstand-Regeln,
      Service-Worker-Bedingung). Playwright: Einstellungen im Browser und gegen nachgebildete Desktop-Befehle.
    - **Nicht geprüft:** in der echten Desktop-App (Binary nicht gestartet), ganze Schweiz nicht geladen (nur
      Testblock), Windows/macOS, Dunkelmodus.

84. **Realistisches Gelände ohne Luftbild, Jahreszeiten, 3D-Bäume als Option** (Wunsch Jan, 2026-12-12: „Fotorealistisch
    … maximal effizient … kein Nachladen … Vegetation passt sich Frühjahr, Sommer, Herbst, Winter an. Höhenstufen
    berücksichtigen. Geröll, Gebirge und die unterschiedlichen Arten deutlich besser darstellen.“; TODO „Fotorealistische
    Berge und Landschaft ohne Luftbild“, „Vegetation in echtem 3D …“).
    - **Entscheid:** Eine Karte bleibt (Nr. 78). Darunter liegt neu ein realistisches Gelände: Bodenfarbe aus dem
      Höhenmodell nach Höhe und Monat, Wald, Gehölz, Fels, Geröll, Gletscher und Seen als Materialfarben aus den
      swisstopo-Vektordaten, Licht nach Sonnenstand in 3D, Himmel/Dunst nach Jahreszeit. Wegnetz, Hütten,
      Haltestellen, Namen, Höhenlinien, Felsschraffur und Geröllpunkte bleiben obenauf (taktisch), Schraffur und
      Punkte etwas leiser (0,12–0,16 statt 0,2–0,3). Schalter unter „Ebenen“ > „Gelände“: **„Gelände realistisch
      (Jahreszeit)“ (Standard an)** – aus = helle Papierkarte von Nr. 78; **„Bäume in 3D (ab Zoom 14)“ (Standard aus,
      siehe Leistung)**. Gespeichert in `wr.map.v3`.
    - **Kein Foto, keine erfundenen Flächen:** alles Gezeichnete kommt aus Höhenmodell (AWS Terrain Tiles, wie 3D),
      `ch.swisstopo.base.vt` (`landcover` forest/loose_forest/woody_plant/scrub/Gletscher, `landcover_pt` tree,
      `water`, `transportation`) und `ch.swisstopo.relief.vt` (`hillshade` mit `mask` rock/scree und `luminosity`).
      Innerhalb des Felsens gibt die swisstopo-Schattierung (`luminosity`) die Struktur – keine künstlichen Muster
      (Muster springen beim Zoomen, vgl. Nr. 67).
    - **Farben aus SWISSIMAGE abgeglichen (nur Farbwerte, ENTSCHEIDE Punkt 1):** 16 Kacheln z14 (Bern, Emmental,
      Jura, Grindelwald, Mürren, Jungfrau, Zermatt, Gornergrat, Pontresina, Tessin, Aletsch, Davos, Gemmi, Saas,
      Napf, Engelberg), jedes Pixel nach den Vektordaten klassiert, Höhe aus dem Terrain, Median je Klasse und
      250-m-Stufe. Ergebnis (Sommer-Luftbild): offenes Land 500 m #576d4a, 1000 m #6a7858, 1500 m #60704f,
      2000 m #717658, 2250 m #7e8168, ab 2500 m grau #999a8e; Wald 1000 m #42473b, 1750 m #353d31; Fels
      2000–2500 m #727c5e–#797d77 (Schattenhänge bis #2b2f39); Geröll 2250 m #7d827c, 2500 m #a5a69b;
      Gletscher 2500 m #b4b4ae, 3250 m #d4d1cc. Für die Karte ×≈1,35 aufgehellt (Lesbarkeit von Wegen und
      Schrift), Farbton und Abstufung beibehalten (`OPEN_SUMMER`, `areaLook` in `src/logic/landscape.ts`).
    - **Jahreszeit:** gekoppelt an den Saisonfilter (`Filters.months`): heutiger Monat, wenn gewählt oder nichts
      gewählt; sonst Mitte der gewählten Monatsfolge (Dez–Feb → Jan). Je Monat (Ableitung, typische Werte
      Alpennordseite, **keine Messung der aktuellen Schneelage** – so in der Legende): Schneegrenze (Jan ≈ 750 m,
      Apr ≈ 1600 m, Jul ≈ 3000 m, Okt ≈ 2300 m, Nov ≈ 1400 m), Grünlinie (darüber Strohfarbe nach der Schneeschmelze
      bzw. Herbstgelb der Alpweiden), Herbstlaub, kahle Laubbäume, goldene Lärchen (Okt). Monatswechsel ändert nur
      Farbwerte (`setPaintProperty`), keine Kachel wird neu geladen.
    - **Licht:** 2D klassisch von Nordwesten (335°, keine Relief-Umkehr), 3D vom Sonnenstand am 21. des Monats um
      14 Uhr (46,8° N; Juli ≈ 230°/55°, Dezember ≈ 210°/12° → auf 18° begrenzt), Schatten kräftiger.
    - **3D-Bäume** (`src/map/trees.ts`, `src/logic/vegetation.ts`): eigener WebGL-Layer, Instancing (ein Draw-Call je
      z14-Kachel, zwei Detailstufen), Höhe aus der Terrain-Höhenkarte von MapLibre 6 (`renderTerrainHeightMap`) im
      Shader – Bäume stehen genau auf dem gezeichneten Gelände, auch wenn die Überhöhung mit dem Zoom wechselt.
      Standorte: Wald 9 m, lockerer Wald 15 m, Gehölz/Gebüsch 8 m auf festem Weltraster (gleicher Baum bei jedem
      Zoom, kein Springen), Einzelbäume genau am swissTLM3D-Punkt; Schneisen entlang Strassen/Wegen, signalisierte
      Wanderwege 5 m + Kronenradius, damit Wege sichtbar bleiben. Baumart im Shader aus Höhenstufe und Zufallswert
      (Ableitung nach NaiS-Höhenstufen und LFI-Nadelholzanteil: Laubholz unten, Fichte/Tanne montan, bis 30 %
      Lärche 1800–2200 m), Farben je Monat (Lärchen gelb im Oktober, Laubbäume kahl im Winter, Schnee auf Kronen
      über der Schneegrenze). Nur in 3D, ab Zoom 14 (Einwachsen 14,0–14,4), Radius 2,2/1,5/1,0 km um die
      Kartenmitte mit weichem Ausblenden am Rand.
    - **Leistung (gemessen, Headless-Chromium mit Software-GL SwiftShader, 960×600, Berner Oberland, je Abschnitt
      5 s Animation, zweiter Durchgang; nur relativ vergleichbar):** siehe Tabelle im Bericht.
      2D: realistisch gleich schnell wie Papier, kein Nachladen. 3D realistisch: siehe Bericht. 3D-Bäume: deutlich
      längere Frames beim Schwenken/Drehen → **Bedingung „keine spürbar längeren Frames“ im Test nicht erfüllt**;
      deshalb Standard aus, als Option für Rechner mit echter GPU (Desktop-App nicht gemessen).
    - **Nicht umgesetzt:** Vegetationshöhenmodell LFI/WSL (Lizenz in dieser Sitzung nicht prüfbar) und
      swissSURFACE3D − swissALTI3D (OGD, aber TB-Rohdaten; braucht Pipeline mit vorgebauten Kacheln); feineres
      Höhenmodell swissALTI3D (TODO, eigener Punkt); Routen als Pfad im Gelände; Baumarten aus echten Daten.
    - **Tests:** Vitest `tests/landscape.test.ts` (Saison aus dem Filter, Farbverlauf Höhe/Monat, Schneegrenze,
      Herbst/Frühling, Rampe gültig, Wald dunkler, Sonnenstand, Stil gültig mit Realismus-Ebenen, Legende,
      Rasterung mit Löchern, Schneisen, Weltraster ohne Lücken/Doppel an Kachelgrenzen, Einzelbäume exakt,
      Baumhöhen, Baumarten nach Höhe, Saisonfarben, Radius, Mesh, Kachelabdeckung aus z13/z14/z15).

85. **Routen-Zeichnung nach Wegart** (Wunsch Jan, 2026-12-12, TODO „Routen-Zeichnung (Nr. 72): Pfad gestrichelt,
    Fahrweg durchgezogen, Strasse hohl – aus Graph Format 2“; setzt den Vorschlag aus Nr. 82 um, ersetzt die
    Strichelung nach Kategorie aus Nr. 72).
    - **Entscheid:** Farbe = Wegkategorie wie bisher (Wanderweg gelb, Bergwanderweg rot, Alpinwanderweg blau).
      Die Linie zeigt jetzt die **Wegart aus swissTLM3D** statt der Kategorie: Fahrweg durchgezogen, Pfad
      gestrichelt, Strasse hohl (zwei Linien in Kategoriefarbe, weisser Kern), Wegspur gepunktet. Nicht
      eingerastet („ungeprüft“) bleibt grau gepunktet. Gleiche Zeichen wie das Wanderwegnetz der taktischen Karte
      (Nr. 78) – eine Sprache für Netz und Routen.
    - **Warum statt Strichelung nach Kategorie (ENTSCHEIDE Punkt 8):** Die Kategorie steckt schon in der Farbe; die
      Strichelung wiederholte sie nur. Die Wegart ist die zusätzliche, praktisch wichtige Information (Asphalt-
      strasse oder schmaler Pfad) und liegt seit Nr. 82 je Kantenabschnitt aus echten Daten vor. Zudem waren bisher
      Berg- und Alpinwanderwege immer gestrichelt, auch wo sie Fahrwege sind (z. B. First → Bachalpsee).
    - **Pipeline** (`pipeline/snap.py`): `NetEdge` liest die Format-2-Abschnitte (Länge in dm + Wegart-Byte, Bits
      0–2) und skaliert sie auf die Länge der Kantengeometrie. Beim Zeichnen werden die zusammengeführten
      Intervalle je Kante an den Wegart-Grenzen geschnitten (`way_parts`, in Gehrichtung); Teilstücke unter 0,5 m
      gehen an den Nachbarn (keine Splitter). Jedes Stück trägt `w` = Wegart-Code (1 Pfad, 2 Fahrweg, 3 Strasse,
      4 Wegspur, 5 Platz, 6 Verbindung); fehlt die Wegart (Format 1), wird `w` weggelassen – nichts geraten. Die
      Übersicht wird an denselben Grenzen geteilt, verkettet wird nur bei gleicher Gruppe, Kategorie **und**
      Wegart. Je Route neu `km_way` (begangene km je Wegart). Das Einrasten selbst ist unverändert
      (`SNAP_ALGO` bleibt 1, Cache gültig).
    - **Neu gerechnet** (`python -m pipeline.snap`, 14 s, alle 998 Routen aus dem Cache): Kennzahlen gleich wie
      Nr. 72 (12'265 von 12'789 km zugeordnet, 95,9 %).
      - Begangene km je Wegart (Summe der Routen): Pfad 5'625 km (45,8 %), Fahrweg 3'942 km (32,1 %), Strasse
        2'433 km (19,8 %), Wegspur 262 km (2,1 %), Platz 7 km, Verbindung 1 km; ohne Wegart 0 km.
      - Übersicht: 8'514 → 22'850 Stücke (davon 3'810 von mehreren Routen genutzt), Gruppen unverändert 1'829.
        Fein 6,33 → 8,45 MB (gzip 1,58 → 1,77 MB, +12 %), grob 2,64 → 4,65 MB (gzip 0,61 → 0,77 MB, +27 %,
        wird beim Start geladen). Grund: mehr, kürzere Features (1'445 Stücke unter 5 m, 3 km – echte Wegart-
        wechsel, z. B. Strassenquerungen).
      - Tracks: Eigenschaft `snapped` 6,58 → 7,77 MB (7'205 → 24'842 Linien). Der Ordner `data/tracks` wurde
        dabei 40,8 → 38,5 MB kleiner, weil der Schritt die Dateien kompakt (ohne Leerzeichen) schreibt; die
        übrigen Eigenschaften sind unverändert (geprüft, 0 Abweichungen).
    - **Karte** (`src/map/overview.ts`, `layers.ts`): `lineKindOf(c, w)` und dieselbe Regel als MapLibre-Ausdruck
      (`LINE_KIND_EXPR`). Ebene `routes-line`/`sel-line`: durchgezogen und hohl; „hohl“ über `line-gap-width`
      (je Seite 30 % der Linienbreite, Lücke zeigt den weissen Rand), in der Übersicht ab Zoom 11, darunter zu
      dünn und deshalb voll. Ebene `routes-line-routed`/`sel-line-dashed`: Pfad gestrichelt, Wegspur gepunktet
      (dichter als „ungeprüft“), ungeprüft grau gepunktet. Ebenen-IDs unverändert (Planer, Wetterkarte).
      Platz/Verbindung (8 km) durchgezogen. Unbekannte Wegart (alte Daten) wird wie Pfad gezeichnet, nie wie
      eine Strasse (vorsichtigere Lesart). Klickliste „n Routen auf diesem Wegstück“ nennt jetzt „Bergwanderweg ·
      Pfad“.
    - **Legende** „Verlauf“: drei Kategoriefarben, vier Linienarten (neutral grau, Strasse hohl), „ungeprüft“
      grau gepunktet, Hinweis „Farbe = Wegkategorie, Linie = Wegart (swissTLM3D)“.
    - **Tests:** pytest `test_snap.py` (Schnitt an Wegart-Grenzen mit Längen, Reihenfolge in Gehrichtung gegen
      die Kante, Belag-Bits stören nicht, ohne Abschnitte kein `w`, Übersicht teilt und verkettet nicht über
      verschiedene Wegarten, keine Splitter, echte Übersicht > 99 % mit Wegart); Vitest `overview.test.ts`
      (Zuordnung Wegart → Linie, Muster, Beschriftung, Ausdrücke = `lineKindOf` über die Style-Spec ausgewertet,
      Ebene mit `line-gap-width` gültig, `w` in der gewählten Route, echte Daten).
    - **Geprüft im Browser** (Chromium, Port 5175): Übersicht z13 Berner Oberland, Schynige Platte – First
      (Pfad gestrichelt, Fahrweg durchgezogen, Stundenmarken), Chemin du Jura bernois Etappe 4 bei z15,5
      (Strasse hohl), Legende. **Nicht geprüft:** Desktop-App, Dunkelmodus, 3D-Ansicht im echten Browser.

86. **SLF-Lawinenbulletin als Taktik-Ebene; Sperrungen nur recherchiert** (Wunsch Jan, 2026-12-12, TODO „Offen:
    SLF-Lawinenbulletin“, Recherche Nr. 78 S1).
    - **Quelle:** `https://aws.slf.ch/api/bulletin/caaml/v5/de/geojson` (fest `/v5/`: der Endpunkt ohne Version
      kann laut Doku das Format wechseln). 149 Warnregionen als Polygone; je Region `dangerRatings`
      (Stufe, CH-Unterstufe plus/minus/neutral, Höhe, Tageszeit), `avalancheProblems` (Typ, Höhe, Expositionen),
      `validTime`, `nextUpdate`, `publicationTime`, `fill` (Farbe). Regionen ohne Bulletin haben nur `regions`
      (12.12.2026: 16, Südtessin). Leere Liste = kein aktives Bulletin. CC BY 4.0, Quellenangabe Pflicht
      (DATA_SOURCES).
    - **Anzeige** (`src/logic/avalanche.ts`, `src/map/avalanche.ts`, `src/styles/avalanche.css`):
      - Fläche je Region in der Farbe des Bulletins (Deckkraft 0,42, unter Hangneigung, Wegnetz und Routen),
        dünner Rand; ohne Stufe nur Rand. Farbe nur aus `fill`; fehlt sie, Stufen 1–3 wie SLF, 4–5 nach EAWS.
      - Klick: Region, alle Stufen mit Höhe/Tageszeit („erheblich (3+)“, „mässig (2) unterhalb von 2200 m, später
        am Tag“), Lawinenprobleme mit Höhe und Expositionen (Text + Expositionsrose), Gültigkeit, Ausgabe, nächste
        Ausgabe, Links „Ganzes Bulletin mit Text beim SLF“ und „Rückmeldung ans SLF“, Hinweis „Ersetzt keine
        Lawinenbeurteilung. Gefahrenstufe gilt für die ganze Region, nicht für einen einzelnen Hang“. Andere
        Klickziele (Route, Bahn, Weg) haben Vorrang.
      - Statusfeld oben in der Karte, solange die Ebene an ist: Gültigkeit in Schweizer Zeit, nächste Ausgabe,
        ausserplanmässig, Quelle mit Link, Hinweis. Gültig = Fenster, in dem alle Regionalteile gelten.
        Abgelaufen/noch nicht gültig → keine Farben, roter Hinweis; ohne Bulletin „Zurzeit kein Lawinenbulletin
        (ausserhalb der Saison …)“; Netzfehler → „nicht verfügbar … Keine Daten – nicht „sicher““; gespeicherte
        Ausgabe bei Netzfehler gekennzeichnet.
      - Legendenabschnitt „Lawinengefahr (SLF-Bulletin)“ nur bei eingeschalteter Ebene.
    - **Laden:** nur beim Einschalten, `cachedJson` (Browser IndexedDB/fetch, Desktop `wr-net`, Host schon
      freigegeben, keine Rust-Änderung), höchstens 30 min gespeichert; eine vor `nextUpdate` bzw. Gültigkeitsende
      geholte Antwort gilt danach als veraltet (`refreshTtl`). Solange an: alle 5 min prüfen (meist aus dem
      Speicher, kein Netz).
    - **Einhängen offen** (mapControls/overlays gehören zurzeit dem Gelände-Durchgang): siehe Bericht.
    - **Sperrungen:** offene, maschinenlesbare Bundesquelle gefunden (ASTRA/Schweizer Wanderwege,
      `identify` mit Paging, GeoJSON, CORS offen, ≈ 1'061 Segmente), aber Dauer nur Freitext, kein Änderungsdatum,
      kein WFS/Download, Vollständigkeits-Vorbehalt. Nicht gebaut (Vorgabe). Kantone: keine einheitliche offene
      Quelle gefunden.
    - **Tests:** Vitest `avalanche.test.ts` (Endpunkt unter `/api/bulletin/`, Stufe/Unterstufe/Höhen/
      Expositionen/Tageszeit unverändert, Region ohne Stufe, Sonderwerte, Gültigkeit inkl. Teilgültigkeit, leeres
      Bulletin, Statuszeile in Schweizer Zeit, Neuladen nach nächster Ausgabe, Kartenfeatures, Expositionsrose,
      Info-Fenster inkl. abgelaufen, Legende, Stil gültig). Echte Antwort vom 13.12.2026 geparst: 149 Regionen,
      Stufen 1×8, 2×10, 3×115, ohne 16, gültig.
    - **Geprüft im Browser** (Chromium, Port 5175, Ebene per `import()` eingeschaltet): Übersicht z7, Klick
      Lauterbrunnen (erheblich 3, Neuschnee über 1800 m, N–NW), Legende, Ausschalten, simuliert abgelaufen (Uhr
      +3 Tage → 0 Flächen, Hinweis), leeres Bulletin (Hinweis). **Nicht geprüft:** Desktop-App, Handy-Ansicht,
      Dunkelmodus, Bulletin mit Stufe 4/5 oder Tageszeit-Wechsel in echt.
    - **Integration:** Schalter „Lawinenbulletin SLF (Winter)“ unter „Ebenen“ > „Taktik“ (standardmässig aus).

87. **CI Phase 6: Rust auf allen drei Systemen** (Rust-Plan Phase 6, TODO „Phase 5–6“).
    - `.github/workflows/ci.yml` neu Job `rust` (Matrix ubuntu-latest, macos-latest, windows-latest, `fail-fast:
      false`): `cargo fmt --all --check` (nur Linux – Formatierung ist systemunabhängig, unter Windows würde
      die CRLF-Umwandlung beim Auschecken nur Lärm erzeugen), `cargo clippy --workspace --all-targets --locked --
      -D warnings`, `cargo test --workspace --locked`. Linux: WebKitGTK-Pakete (`libwebkit2gtk-4.1-dev`,
      `libayatana-appindicator3-dev`, `librsvg2-dev`, `libxdo-dev`, `build-essential`; Ayatana statt
      `libappindicator3-dev`, das es unter Ubuntu 24.04 nicht mehr gibt). `dist/` wird als Platzhalter angelegt,
      weil `tauri::generate_context!` den Ordner beim Kompilieren verlangt (der Web-Build wird im Job `web`
      geprüft). Rust-Cache wie release.yml (`src-tauri/target`). `concurrency` bricht ältere Läufe desselben
      Zweigs ab.
    - Web (eslint+prettier, Vitest, tsc+Build) und Pipeline (ruff, pytest offline) waren schon in CI –
      unverändert, nur Kommentare. `release.yml` unverändert.
    - **Geprüft:** YAML beider Dateien mit PyYAML gelesen; `cargo fmt --all --check` lokal grün. **Nicht
      geprüft:** clippy/test lokal (kein Tauri-Kompilieren gewünscht), Lauf auf GitHub (kein Push), Windows/macOS.

88. **Fotos zu Routen und Gipfeln, „Hinspringen und umschauen“** (Wunsch Jan, 2026-12-12, TODO „Fotos zu Routen und
    Gipfeln“ und „Hinspringen und umschauen“; ändert Nr. 12 „keine fremden Fotos“: jetzt offen lizenzierte Fotos
    von Wikimedia Commons, nur Metadaten gespeichert, Bild beim Ansehen geladen).
    - **Quellen (nur offene Lizenzen, kein Schlüssel, kein Konto):** Wikidata-Bild **P18** des Orts (Verknüpfung über
      die OSM-Tags `wikidata`, sonst `wikipedia` → Wikidata über die Wikipedia-API) und **Commons-Geosuche**. Mapillary
      (Client-Token/Konto nötig) und Flickr (API-Schlüssel nötig, Lizenz je Bild) weggelassen; Komoot/Google/Instagram
      ausgeschlossen.
    - **Passend oder nichts** (`pipeline/photos.py`): (1) P18 des Objekts selbst; Schutz gegen falsche OSM-Verknüpfungen:
      Wikidata-Koordinate P625 ≤ 1 km vom OSM-Punkt (30 Objekte verworfen; Seen ohne Prüfung, P625 = Seemitte).
      (2) nur wenn kein P18: Commons-Datei, deren Hauptkoordinate ≤ **300 m** vom Ort liegt **und** deren Dateiname oder
      sichtbare Kategorie den Ortsnamen enthält (Akzente/Umlaut-Schreibweisen vereinheitlicht, ganze Wörter, ≥ 4
      Buchstaben, Teilnamen an „/“, „(…)“, „ - “, Artikel und elidierte „d’/l’“ entfernt; Gattungsnamen wie
      „Aussichtspunkt“, „Wasserfall“, „Hütte“ zählen nie). Reihenfolge: Qualitätsbild, Name im Titel vor Kategorie,
      näher, grösser. Sonst **„Kein freies Foto gefunden“**.
    - **Filter je Datei:** Lizenz nur CC0, Public Domain, CC BY, CC BY-SA, dazu swisstopo-Archivfotos
      („Attribution-Swisstopo“ = swisstopo OGD, frei mit Quellenangabe; siehe Prüfpunkt); GFDL-only, „Attribution“,
      FAL, NC/ND, „Copyrighted free use“ verworfen. Urheber Pflicht ausser CC0/PD. Nur JPEG/PNG/TIFF/WebP ≥ 640 px,
      Titel ohne Karte/Wappen/Logo/Wegweiser.
    - **Orte:** an den Routen benannte Gipfel, Hütten, Aussichtspunkte, Wasserfälle (POIs der Tracks) und Seen
      (Ufer ≤ 300 m vom Track, Punkt = nächster Uferpunkt; aus dem Scenery-Cache Nr. 61); zusätzlich **alle benannten
      OSM-Gipfel der Schweiz** nur mit P18 (für den Gipfelklick ausserhalb der Routen).
    - **Ergebnis (Abruf 2026-12-13):** 1'643 Orte an den 998 Routen (741 Gipfel, 274 Hütten, 396
      Aussichtspunkte, 93 Wasserfälle, 139 Seen); davon **434 mit Foto**: Wikidata-Bild 380 (Gipfel 151, Seen 103,
      Hütten 86, Aussichtspunkte 29, Wasserfälle 11), Commons-Geosuche 54 (Gipfel 52, Seen 2; davon 14 swisstopo-
      Archivfotos). **489 von 998 Routen** haben mindestens ein Foto. Weitere 7'297 OSM-Gipfel nur per P18 geprüft:
      1'350 mit Foto. Verworfen: 30 Wikidata-Verknüpfungen (> 1 km), 95 Bilder < 640 px, 16 nicht offene Lizenzen,
      13 ohne Urheber, 2 Karten. Geosuche: 395 von 1'252 Orten geprüft, **857 „nicht geprüft“** (Rate-Limit, siehe
      Prüfpunkt 8). `data/photos.json` 1,08 MB (gzip 0,19 MB), 1'784 Orte; Cache 7,6 MB.
    - **Gespeichert:** `data/photos.json` (Format 1): je Ort mit Foto Datei, Vorschaubild 500 px auf
      upload.wikimedia.org (ohne `utm_*`), Breite/Höhe, Urheber, Lizenz, Lizenz-Link, Dateiseite, Aufnahme-Koordinate,
      Abstand, Quelle, Treffer (Titel/Kategorie); je Route [Ort, km] in Gehrichtung. Abfrage höflich (User-Agent
      `wanderrouten-schweiz-pipeline/0.1 (+local, non-commercial)`, eine Anfrage nach der anderen, ≥ 6,5 s – Wikimedia
      begrenzt Clients ohne Kontaktangabe im User-Agent seit 2026 auf 10 Anfragen/min (bei 0,5 s kam HTTP 429), `maxlag`,
      Rückzug bei „too busy“/429/5xx, Zeitlimit 30 s, Fortschrittsausgabe); alle Antworten gzip in
      `pipeline/cache/photos/` (nicht versioniert, Neubau ohne Netz). Orte, deren Geosuche auch nach 5 Versuchen
      „too busy“ blieb, gelten als „nicht geprüft“ (`stats.geo_unchecked`) – beim nächsten Lauf neu.
    - **App:** Detail-Abschnitt **„Fotos am Weg“** (höchstens 8, in Gehrichtung; bei mehr Gipfel und Seen zuerst),
      Vorschaubild 250 px (Panoramen 500 px), unter jedem Bild sichtbar „Foto: Urheber, Lizenz, Wikimedia Commons“ mit
      Links und der Herkunft („Bild des Orts auf Wikidata“ / „180 m vom Ort aufgenommen, Dateiname nennt den Ort“).
      Klick: Karte fliegt hin, Markierung, Foto-Fenster. **Gipfelklick** in der Karte (Gipfel der Basiskarte
      `ov-peak`/`ov-peak-label`, swisstopo): leichtes Fenster mit Foto (OSM-Gipfel gleichen Namens ≤ 300 m, sonst
      „Kein freies Foto gefunden“), Name, Höhe, Urheber, Lizenz. POI-Fenster der gewählten Route (Gipfel, Hütte,
      Aussichtspunkt, Wasserfall) zeigen das Foto ebenfalls. `data/photos.json` wird erst beim ersten Bedarf geladen.
      Bilder: Browser direkt (Browser-Cache), Desktop über `wrtile://` → `wr-net` (Cache-First); Host
      `upload.wikimedia.org` nur Pfad `/wikipedia/commons/thumb/` freigegeben, 0,2 s Abstand (Test
      `commons_thumbnails_only`). Kein Tracking: keine `utm_*`-Parameter, keine weiteren Anfragen.
    - **„Hinspringen und umschauen“** (`src/map/lookaround.ts`): Knopf im Gipfel-Fenster. 3D an (falls aus), Flug zum
      Gipfel (2,5 s), dann Kamera **am Gipfel 60 m über dem gezeichneten Gelände** (höchster Wert aus Gipfelpunkt und
      8 Punkten im Umkreis von 120 m, mindestens Gipfelhöhe × Überhöhung), Blick 80° geneigt zum Horizont, **eine
      Umdrehung in 36 s**. Gipfelnamen: die bestehende Beschriftung `ov-peak-label` wird für die Dauer eingeschaltet,
      auf alle benannten Gipfel erweitert und etwas grösser (16 px), danach genau wie vorher. Abbruch mit jeder Taste
      (Esc schliesst dabei nicht die Route), Klick, Rad, Berührung oder „Beenden“. **Reduzierte Bewegung:** kein
      Flug, Drehung in 8 Schritten à 45° alle 2,5 s ohne Animation. MapLibre hält den Bildmittelpunkt sonst am
      Boden und flacht den Blick ab; deshalb während des Rundumblicks `centerClampedToGround = false`, danach zurück.
    - **Tests:** pytest `test_photos.py` (Namensvergleich, Radius inkl. 299/320 m, Lizenzfilter, Urheber-Text,
      Vorschaubild-URL inkl. TIFF, P18 mit Rang und Koordinatenprüfung, Ausgabe, Offline-Cache ohne Netz);
      Vitest `photos.test.ts` (Format, Galerie-Reihenfolge und Kürzung, Gipfel nur gleicher Name ≤ 300 m, gleiche
      Namen an zwei Orten, Quellenangabe, Herkunftstext, Vorschaubild-Breite, Drehschritte, Bodenring);
      cargo test `commons_thumbnails_only`. UI mit Playwright (Galerie, Klick → Karte, Gipfelklick, Rundumblick,
      Esc, reduzierte Bewegung).
    - **Nicht umgesetzt:** Klick auf Gipfel im Planer „Eigene Route“ (der Planer besitzt dort die Karte; Foto nur
      ausserhalb des Planers). Ferne Gipfel nahe am Horizont bleiben beim Rundumblick unbeschriftet (MapLibre blendet
      Beschriftungen bei starker Neigung in der Ferne aus); eine eigene Panorama-Berechnung aus Höhenmodell und
      swissNAMES3D (Sichtbarkeit) wäre der nächste Schritt.

89. **Fenster ziehen ohne Flackern, Berghöhe beim Zoomen fest** (Rückmeldung Jan, 2026-12-13).
    - Fensterrand ziehen: MapLibre setzte bei jeder Grössenänderung die Zeichenfläche zurück; mit 3D-Gelände blieb
      das Bild kurz leer (WebKitGTK, NVIDIA, X11). Jetzt `trackResize: false` und `src/map/resize.ts`: während des
      Ziehens wird das letzte Bild per CSS gestreckt, nach 150 ms Stillstand einmal `resize()` und `redraw()`.
    - Die zoomabhängige Überhöhung (2,6 bei z7 bis 1,15 ab z13, Nr. 58/84) liess die Berge beim Zoomen wachsen und
      schrumpfen. Jetzt fest **1,0 (massstabsgetreu)** auf allen Zoomstufen; `exaggerationFor` entfällt.
    - Das 3D-Gelände nutzt das Höhenmodell nur noch bis **z12** (≈ 26 m Raster, beim ersten Start für die ganze
      Schweiz geladen). Vorher wechselte es bis z14 auf feinere Kacheln, und Gipfel sprangen beim Reinzoomen. Die
      Schattierung bleibt bei z14. Rauszoomen unter z12 nimmt MapLibre weiterhin gröbere Höhenkacheln (fest im
      Code: nie feiner als die Geländekachel); die Änderung liegt dort aber unter etwa einem Bildpunkt.
    - Folge: Nah dran sind Grate etwas weicher als mit z14-Höhen; die Überblickskarte wirkt flacher als vorher.

90. **3D-Bäume aus echten Daten: Landesforstinventar und Luftbild, ohne sichtbares Nachladen** (Wunsch Jan,
    2026-12-13: „möglichst fotorealistisch … echte 3D-Bäume und Büsche entsprechend den Satellitenbildern, der
    Jahreszeit angepasst … beim Reinzoomen darf sich nichts sichtbar nachladen“; TODO „Vegetation in echtem 3D“).
    - **Daten (alle offen, geprüft 13.12.2026, DATA_SOURCES.md):** Waldmischungsgrad LFI (BAFU/WSL, Sentinel-1/-2,
      Laubholzanteil je 10-m-Zelle, Datenstand 31.10.2023) und Vegetationshöhenmodell LFI (BAFU/WSL, Stereo-
      Luftbilder 1 m, Jahres-COGs 2017–2025, je Jahr ≈ ⅙ der Schweiz), beide als Cloud-optimized GeoTIFF auf
      `data.geo.admin.ch`, Lizenz opendata.swiss „terms_by“ (freie Nutzung mit Quellenangabe); SWISSIMAGE (swisstopo
      OGD, WMTS z14) als Farbvorlage. Die WMTS-Darstellungen der LFI-Ebenen taugen nicht als Daten (Klassen-
      Farbrampe, beim Verkleinern gemischt) – gelesen werden die Rohdaten.
    - **Vorbereitung vorab, lokal gespeichert:** `python -m pipeline.vegetation --bbox W,S,E,N` (oder `--routes`)
      schreibt je z13-Block (2 × 2 z14-Kacheln, 256 × 256 Zellen à ≈ 13 m) `data/veg/13/x/y.png` (R Laubholz-%,
      G Kronenhöhe in 0,25 m, B Kronendach-Anteil) und `…/y.jpg` (mittlere Luftbildfarbe) plus `data/veg/index.json`
      (Quellen, Lizenzen, Blockliste). Eigener COG-Leser ohne neue Abhängigkeit (HTTP-Range, Deflate-
      Übersichtsstufen: Mischungsgrad 20 m, Höhenmodell 8 m, je Punkt neuestes Jahr mit Daten); alle Antworten in
      `pipeline/cache/veg`, User-Agent der Pipeline, 0,25 s Abstand. Gebaut: Grindelwald–Lauterbrunnen
      (7,85–8,10° E, 46,55–46,68° N): 38 Blöcke mit Daten, 4 leer (Hochgebirge), 3,0 MB, 30 s aus dem Cache.
      Vite kopiert `data/veg` in den Build (Desktop-App).
    - **Bäume daraus (`buildTileTrees`):** Standorte weiter auf dem festen Weltraster in den swisstopo-
      Waldflächen. Je Baum aus seiner Zelle: Lücke im Höhenmodell (< 1,5 m) → kein Baum; Kronendach-Anteil dünnt
      das Raster aus; Baumhöhe = Kronenhöhe (± 18 %); < 4 m → Busch. Gebüschflächen (Legföhren, Grünerlen): Höhe
      aus dem Modell, < 0,5 m kein Busch. Ausserhalb der Waldflächen (Feldbäume, Hecken, Ufergehölz) Bäume auf
      10-m-Raster nur, wo Höhe ≥ 5 m, Kronendach ≥ 50 % **und** der Mischungsgrad eine Bestockung ausweist (gegen
      Fehlhöhen an Felswänden), nie in Weg-/Strassenschneisen und nicht neben einem swisstopo-Einzelbaum.
      Laub/Nadel je Baum aus dem Laubholzanteil der Zelle. Lärchen: Der Mischungsgrad zählt sie offenbar zum
      Nadelholz (Stichprobe Engadiner Lärchen-/Arvenwälder 3–8 % Laubholz) – der Lärchenanteil unter den Nadelbäumen
      bleibt die Höhenstufen-Ableitung von Nr. 84. Ohne vorbereitete Daten gilt Nr. 84 unverändert.
    - **Farbe und Jahreszeit:** Kronenfarbe zu 50–55 % aus der Luftbildfarbe der Zelle (×1,35 wie die
      Kartenfarben): Nadelbäume ganzjährig, Laubbäume/Lärchen/Büsche nur, solange sie grün sind (`leafOn`: Jun–Aug
      voll, Mai 0,7, Sep 0,8, Apr/Okt 0,2, sonst 0). Darüber wie bisher `treeColors`/`monthLook`: Herbstlaub,
      goldene Lärchen im Oktober, kahle Laubbäume im Winter (jetzt heller grau-braun und schmaler), Schnee auf
      Kronen über der Schneegrenze.
    - **Nichts sichtbar nachladen:** Kacheln werden ab Zoom 13 (unsichtbar) für den grössten Radius (2,2 km)
      vorbereitet, Vegetationsblöcke dazu lokal geladen; Reinzoomen braucht keine neue Kachel. Radius gleitet
      stufenlos von 2,2 km (bis z14,5) auf 1 km (z16) statt Sprüngen bei z15/z16. Eine neu gebaute Kachel wächst in
      0,7 s ein. Kein Neuaufbau beim Zoomen (Kacheln bleiben im Speicher, höchstens 160).
    - **Leistung:** Bäume je Kachel in 4 × 4 Quadrate (≈ 420 m) gruppiert, je Quadrat zufällig geordnet. Je
      Quadrat: ausserhalb Sicht (Clip-Test mit 0/4800 m) oder Radius → nicht gezeichnet; bis 500 m alle Bäume mit
      feiner Krone (54 Dreiecke), danach einfache Krone (12 Dreiecke) und gleichmässig ausgedünnt bis 35 % bei
      1,6 km (verbleibende Kronen breiter, Dach bleibt geschlossen; im Shader weich, kein Aufploppen). Quadrate von
      nah nach fern gezeichnet. Höhenkarte unter den Bäumen 512² statt 1024² und nur neu gerechnet, wenn Gebiet,
      Überhöhung oder Geländedaten wechseln (vorher jedes Bild); mit filterbaren Float-Texturen ein bilinearer
      Zugriff statt vier. Gemessen (SwiftShader, 960×600, Zoomfahrt z13,2 → 16,2 → 13,4 → 15,2, 14 s): Bäume an
      ≈ 1,8× so lange Frames wie Bäume aus (vorher ≈ 2,1×), gezeichnete Bäume im Mittel ≈ 11'800 statt bis
      52'000, keine einzige Kachel während der Zoomfahrt gebaut. **Standard bleibt aus** (Entscheid auf echter
      GPU durch Jan).
    - **Quellenangabe:** solange die Bäume an sind, steht in der Kartenquelle „Bäume: LFI (BAFU/WSL), SWISSIMAGE ©
      swisstopo“; Ebenen-Hinweis nennt die Daten.
    - **Nicht umgesetzt:** ganze Schweiz bzw. alle Routen (≈ 2'200 Blöcke ≈ 180 MB – gehört in den lokalen
      Speicher der App statt ins Repo/Paket, siehe Prüfpunkte); Baumarten über Laub/Nadel hinaus (keine offene
      flächige Artenkarte gefunden); Lärche aus Daten.
    - **Tests:** Vitest `tests/vegdata.test.ts` (Block-Zerlegung, keine Angabe bleibt keine Angabe, Kronenhöhe,
      Lücken, Ausdünnung nach Kronendach, Busch, Bäume ausserhalb nur mit beiden LFI-Daten und nie in Schneisen,
      Rückfall ohne Daten, Quadrate in Zufallsreihenfolge, Arten aus dem Mischungsgrad, Radius ohne Sprünge,
      Ausdünnung, Einwachsen, Laubzeit); pytest `pipeline/tests/test_vegetation.py` (COG-Leser mit selbst
      geschriebenem GeoTIFF, Georeferenz, NoData, Ränder, Kodierung, Blockgeometrie, leerer Block).

91. **Beim Zoomen nichts aus dem Netz nachladen: Vorladen dort, wo man hinzoomt** (Rückmeldung Jan, 2026-12-13:
    „Wenn ich reinzoome, darf sich absolut nichts sichtbar nachladen. Vorladen gerne, es darf nur nicht
    ersichtlich sein.“; ergänzt Nr. 67, 83, 89).
    - **Messung vorher:** Desktop-Pfad nachgebildet – App in Chromium/SwiftShader mit nachgebildeter Tauri-Brücke,
      Kacheln über `wrtile` aus Jans echtem `tiles.mbtiles` (Schnappschuss der vorhandenen Kacheln, nur gelesen,
      entpackt wie `src-tauri/src/tiles.rs`); fehlende Kacheln einmal echt geladen (4/s), in den Vergleichsläufen
      mit der gemessenen Antwortzeit (Median swisstopo 96 ms, AWS 151 ms) und der Drosselung von `wr-net`
      (4 gleichzeitig, 20/s je Server) nachgespielt. Zermatt 2D/3D, Grindelwald 3D, Engelberg 2D: Ansicht Zoom 10,
      10 s schauen, dann Zoom 11→15 und zurück, je 400 ms Fahrt + 250 ms Pause.
      Ergebnis: **nie eine leere Fläche** (MapLibre lässt die gröbere Kachel stehen, bis die feinere da ist), aber
      **sichtbares Nachschärfen**: je Zoomfolge kamen 74–146 Kacheln erst während des Zoomens aus dem Netz (Zoom
      13/14 von Basiskarte, Relief und Höhen; Relief schon ab Zoom 12, das Basispaket hatte es nur bis 11).
      Aus dem lokalen Speicher kommt eine Kachel in 0,2–0,4 ms (SQLite ≈ 0,3 ms, Entpacken ≈ 0,35 ms je
      Vektorkachel, gemessen auf Jans Speicher) – Rust und `wrtile` bremsen nicht.
    - **Vorladen um die Ansicht** (`src/logic/ahead.ts`, `src/map/tilecache.ts`): bei jedem Halt der Karte
      (`moveend`) ein neuer Plan, der den vorigen ersetzt (vorher wuchs die Warteschlange mit jeder Bewegung):
      zuerst die Stufen hinein bis zur feinsten Stufe der Server (14), Stufe für Stufe; dann die Umgebung der
      aktuellen Stufe; dann ein und zwei Stufen hinaus, aber nur über Zoom 12 (darunter liegt die ganze Schweiz).
      Gebiet je Stufe: die Ansicht, die man nach dem Hineinzoomen sähe, mit Rand (×1,5, geneigt ×2) – **um den
      Mauszeiger** (das Mausrad zoomt dorthin) und um die Kartenmitte (Tasten, Knöpfe). Ebenen: Basiskarte und
      Relief (Vektor, 512 px: Kachelstufe = abgerundeter Zoom) und Höhen (256 px: gerundeter Zoom + 1; Schattierung
      bis 14, 3D-Gelände bis 12 aus denselben Kacheln). Nur im CH-Rechteck, höchstens 800 Kacheln je Halt; gemessen
      88–362 je Halt, davon bei einem ersten Besuch 90–163 neu zu laden, beim zweiten Besuch 0–1.
    - **Desktop:** neuer Befehl `tiles_missing` (fragt je Kachel nur `fetched_at` ab, keine Bytes zur Webansicht):
      nur fehlende oder über 90 Tage alte Kacheln werden geladen, über `wrtile` wie bisher, also mit der
      unveränderten Drosselung von `wr-net`. 8 Ladevorgänge gleichzeitig (vorher 4) – je Server begrenzt Rust
      weiterhin auf 4 gleichzeitig und 20/s; im Browser bleibt es bei 4 und einer Prüfung im Cache Storage ohne
      den Inhalt zu lesen.
    - **Höflich:** Start erst, wenn die Karte still steht und ihre eigenen Kacheln hat (`idle`), jede Kachel nur
      einmal (danach 90 Tage aus dem Speicher), kein Abruf über die Spiegel `vectortiles0…4` (ein Server, eine
      Drosselung).
    - **Basispaket (Desktop `pack_base`, Browser-Übersicht):** Relief neu ebenfalls bis Zoom 12 (vorher 11) – damit
      liegt alles, was die Karte bis Zoom 12 zeichnet (Höhen, Basiskarte, Relief), für die ganze Schweiz auf dem
      Rechner. Einmalig ≈ 950 Kacheln, Schätzung ≈ 90 MB (Referenzgrösse Relief z12 ≈ 93 KB). Höhen z13
      (Schattierung ab Zoom 12,5) nicht für die ganze Schweiz (≈ 3'800 Kacheln, ≈ 420 MB) – das übernimmt das
      Vorladen um die Ansicht.
    - **Kachel-Speicher im Arbeitsspeicher:** `maxTileCacheZoomLevels` 8 → 16. MapLibre bemisst ihn nach der
      flachen Ansicht (Kacheln quer × Stufen); in 3D sind je Stufe viel mehr Kacheln sichtbar.
    - **Unverändert (geprüft):** Alte Kacheln bleiben stehen, bis die neuen gezeichnet sind (MapLibre-Standard,
      gemessen: in keinem Lauf eine leere Fläche). `fadeDuration` 300 ms (Beschriftungen blenden weich ein),
      `raster-fade-duration` 0 bei Luftbild und Hangneigung (beide optional; mit 3D blendet MapLibre ohnehin
      nicht), `cancelPendingTileRequestsWhileZooming` an. Überhöhung 1,0 und Gelände-maxzoom 12 (Nr. 89) unverändert.
    - **Messung nachher** (je zwei Läufe, gleiche Abläufe): Kacheln aus dem Netz während des Zoomens in 2D
      **78/82 → 0/0** (Zermatt) und **78/74 → 0/0** (Engelberg), in 3D 146/129 → 29/32 (Zermatt) und
      111/112 → 18/19 (Grindelwald); beim Rauszoomen aus dem Netz 0–58 → 0–2. Was bleibt, ist das Aufbereiten
      der lokalen Kacheln (Zerlegen, Schattierung): in SwiftShader (Grafik auf dem Prozessor, Rechner von anderen
      Läufen belastet) 0,2–1,8 s nach dem letzten Schritt, vorher wie nachher gleich – mit echter Grafikkarte
      kürzer, nicht gemessen.
    - **Grenzen:** In 3D zeigt der geneigte Blick vorne feinere Kacheln ausserhalb des Plans (18–32 je Zoomfolge).
      Wer in noch nie besuchtem Gebiet zoomt, bevor das Vorladen fertig ist (≈ 5–10 s nach dem Halt), sieht dort
      noch Nachschärfen. In der echten Desktop-App (WebKitGTK) nicht gemessen.

92. **Ruhigere Farben für Wanderwege und SAC-Stufen** (Rückmeldung Jan, 2026-12-13: Rot und Gelb stechen heraus,
    Rot wirkt wie Gefahr). Reihenfolge der Schweizer Markierung bleibt, aber als Erdtöne statt Signalfarben:
    - Routen und Planer (`src/map/overview.ts` `CAT_COLOR`, `src/ownroute/maplayer.ts` übernimmt sie): Wanderweg
      Ocker `#b8862b`, Bergwanderweg Umbra `#8a5236`, Alpinwanderweg Schieferblau `#3f5f8c`, ungeprüft grau.
    - Wegnetz der Karte (`src/map/tactical.ts` `TRAIL_COLOR`): hellere Töne derselben Familie
      (`#b99545`, `#9c6a52`, `#5f7aa0`), damit die Routen darüber führen.
    - SAC T1–T6 (`src/ui/labels.ts`, `src/styles/tokens.css`): Ocker, Bernstein, Umbra, Schieferblau, dunkles
      Schieferblau, Aubergine.
    - Kein reines Rot mehr auf der Karte für Wege; Rot bleibt Warnungen vorbehalten.

93. **Planer „Eigene Route“: eine Punkteliste, Abschnitte zu Fuss oder mit Bahn, Varianten, ganzer Tag**
    (Wunsch Jan, 2026-12-13). Der Planer plant jetzt den ganzen Weg statt nur A → B (→ C):
    - **Eine Liste** Start, Zwischenpunkte, Ziel (`src/ownroute/plan.ts`). Jeder Punkt über die Suche (eigenes
      Feld pro Zeile) oder per Klick in die Karte; Punkte auf der Karte ziehen, mit ↑/↓ umstellen, mit × löschen.
      Ende wählbar: „Ende am Ziel“, „Rundweg zum Start“, „Gleicher Weg zurück“. Neue Kartenklicks setzen erst
      Start, dann Ziel, danach Zwischenpunkte an der Stelle mit dem kleinsten Umweg.
    - **Abschnitte** zwischen zwei Punkten sind „zu Fuss“ (A* im swissTLM3D-Wegnetz wie bisher) oder „mit Bahn“.
      Eine Bahnfahrt ist eine Kette von OSM-Bahnabschnitten gleicher Richtung, deren Stationen höchstens 100 m
      auseinander liegen (max. 4 Abschnitte; Firstbahn = Grindelwald → Bort → Schreckfeld → First,
      `src/ownroute/rides.ts`). Private Bahnen und Bahnen ohne Stationshöhen bleiben aussen vor. Bahnfahrten zählen
      nicht zu Gehzeit, Distanz, Auf-/Abstieg, sondern nur zur Tageszeit; auf der Karte gestrichelt in Petrol
      (`#0e7490`) mit Namen, GPX nur mit den Fusswegen (ein Segment je Fussstück).
    - **Varianten nebeneinander**: alles zu Fuss / hinauf mit Bahn / hinunter mit Bahn / beides. Angeboten nur
      mit echten Bahnen, deren Station ≤ 1,5 km vom Start bzw. Ziel bzw. Wendepunkt liegt, die ≥ 150 m Höhe
      überwinden und ≥ 20 min Gehzeit sparen; Gehzeiten echt aus dem Wegnetz gerechnet.
    - **Ganzer Tag mit Anreise** (`src/ownroute/day.ts`, `dayui.ts`): ab „Mein Zuhause“ (sonst Startort der
      Filter). Auto: öffentlicher Parkplatz (OSM, ≤ 1,5 km vom Start, wählbar) → Fussweg zum Start (Wegnetz,
      sonst „Luftlinie, Schätzung“) → Route → zurück zum Parkplatz (bei Streckenwanderung > 2 km mit ÖV zurück).
      ÖV: nächste Haltestelle, Verbindungen hin und zurück. Bahnfahrten mit Fahrplan, wenn beide Stationen eine
      Haltestelle mit Fahrplan haben (transport.opendata.ch, ≤ 150 m), sonst OSM-Fahrzeit „Abfahrtszeiten
      ungeprüft“, sonst „Fahrzeit nicht erfasst (ungeprüft)“. Betriebszeiten nur aus OSM `opening_hours`
      (ausgewertet oder wörtlich), sonst „Betriebszeiten ungeprüft“. Keine Preise, Kapazitäten oder Pausen
      erfunden; Kalendereintrag (.ics) wie im Tagesplaner.
    - „Wege hierher“ bleibt: Ist nur ein Ziel gesetzt, erscheinen die Vorschläge; wählt man einen Bergbahn-
      Zugang, wird die Fahrt hinauf gleich als Bahnabschnitt eingefügt. Speichern, GPX, Handy, Profil,
      Wegart-Infos bleiben.
    - **Speicherformat 2** (`v: 2`, `points`, `end`, `sectionRides`, `legs`) als Zusatzfelder; `a`/`b`/`mode`
      werden weiter geschrieben, damit ältere Stände lesen können. Alte Routen (Format 1) öffnen und lassen sich
      bearbeiten (Umrechnung in `planFromStored`). Rust `check_own_route` prüft nur Pflichtfelder und nimmt
      Zusatzfelder unverändert an – keine Änderung an `user.db` nötig (Test `format_2_with_rides_is_kept_as_is`).

94. **3D-Vordergrund vorladen; Vegetationsdaten aller Routen als Paket ausserhalb von Repo und App**
    (Fortsetzung von Nr. 90 und 91; Wunsch Jan: „fotorealistische Auflösung, beim Rein- oder Rauszoomen nichts
    sichtbar nachladen“)
    - **Messung vorher.** Nachbau wie in Nr. 91: Chromium/SwiftShader, Fenster 840 × 695, Jans Kachelspeicher und
      das Netz mit gemessener Antwortzeit nachgespielt. Ablauf: Zoom 10 → 15 → 10.
      Netzkacheln während der Zoomfolge:

      | Ansicht | Netzkacheln | Davon Zoom 14 |
      | --- | --- | --- |
      | Zermatt 3D | 33 | 19 |
      | Grindelwald 3D | 18 | 15 |
      | Zermatt 2D | 0 | – |
      | Engelberg 2D | 0 | – |

      Ursache: MapLibre wählt bei Neigung und Relief die Kachelstufe je Kachel nach der Entfernung zur Kamera.
      Vorne ist sie bis eine Stufe feiner als in der Mitte, und um Gipfel neben der Kamera zählen hohe Kacheln
      als sichtbar. Der Plan aus Nr. 91 kannte nur das flache Rechteck.
    - **Geneigter Blick im Plan** (`src/logic/ahead.ts`):
      - Ab 20° Neigung bildet der Plan MapLibres Kachelwahl nach. Die Stufenformel ist dieselbe wie bei MapLibre
        (`tileZoomAt`, aus `createCalculateTileZoomFunction(9.314, 3)`).
      - Der Sichtkegel wird aus Mitte, Zoom, Neigung, Drehung (neu `bearing`) und Fenstergrösse berechnet.
      - Kachelboxen werden geprüft mit Höhe −1'500 bis +3'000 m und Rand × 1,2.
      - Ab 45° Neigung gilt zusätzlich ein Quadrat von Kamerahöhe um den Punkt unter der Kamera als gesehen.
      - Aufgenommen werden je halbe Stufe die geneigten Ansichten auf dem Weg hinein, bis Kartenzoom 16.
      - Ohne 3D-Relief und unter 60° (MapLibres `allowVariableZoom`) gilt eine Stufe für die ganze Ansicht, und der
        geneigte Teil kommt erst nach dem flachen Plan.
      - Grenze geneigt: höchstens 1'600 Kacheln je Halt (flach weiter 800). Gemessen wurden 341–807 je Halt.
      - Rechenzeit: 2–9 ms.
      - Drosselung, `tiles_missing` und die Reihenfolge (zuerst die nächste Stufe hinein) bleiben unverändert.
    - **Messung nachher** (zwei Läufe hintereinander, Netz nachgespielt). „Karte“ zählt Kacheln, die die Karte
      selbst aus dem Netz holte. „Vorlauf“ zählt Kacheln, die das Vorladen in derselben Zeit für spätere Stufen
      holte; diese sind nicht sichtbar.

      | Ansicht | Karte vorher | Karte nachher | Vorlauf nachher |
      | --- | --- | --- | --- |
      | Zermatt 3D | 33 | 1 / 1 | 35 / 34 |
      | Grindelwald 3D | 18 | 2 / 2 | 43 / 43 |
      | Zermatt 2D | 0 | 0 / 0 | 0 |
      | Engelberg 2D | 0 | 0 / 0 | 0 |

      - Die übrigen 1–2 Kacheln je Zoomfolge sind Höhen auf Zoom 14. Der Plan enthielt sie. Das Vorladen war beim
        Zoombeginn noch nicht fertig: die letzte Netzantwort kam 0,3–0,4 s vor dem Zoom, nach 10 s Warten.
      - Mit etwas längerem Warten oder bei einem zweiten Besuch bleibt es bei 0.
      - Aus dem Speicher kommt eine Kachel weiterhin in 0,2–0,4 ms.
    - **Vegetationspaket** (Bäume aus Nr. 90 für alle Routen):
      - `python -m pipeline.vegetation --routes --workers 4` baut die Blöcke. `--pack` schreibt sie in eine Datei
        im MBTiles-Format: Daten-PNG in `tiles`, Luftbildfarbe-JPEG in `photos`, Index und Quellen in
        `metadata.json` mit `format: "wr-veg"`.
      - Stand 13.12.2026: 2'218 Blöcke (3 Blöcke ohne Inhalt), Datei 190'554'112 B (191 MB; PNG 137 MB, JPEG
        50 MB).
      - Der Bau dauerte mit 4 gleichzeitigen Blöcken 31,5 min. Einzeln waren es 3,3 s je Block, also ≈ 2 h
        (Schätzung aus den ersten 391 Blöcken).
      - Der Antwort-Cache `pipeline/cache/veg` (nicht versioniert) belegt 2,2 GB.
      - Die Datei wird als Release-Asset `veg-v2/wr-veg-routes-v2.mbtiles` dieses Repos veröffentlicht. Die
        Desktop-App lädt sie einmal in ihren Datenordner (`veg.mbtiles`), nur auf Anfrage: beim ersten
        Einschalten der Bäume oder über Einstellungen > Offline-Karte > „Bäume (Vegetationsdaten)“.
      - Der Download setzt nach einem Abbruch fort (Range), läuft mit Fortschritt und kann abgebrochen werden.
        Weiterleitungen werden nur zu erlaubten Hosts verfolgt.
      - Vor dem Ersetzen wird die Datei geprüft (Format, Zoom, beide Tabellen). „Datei wählen …“ übernimmt eine
        lokal vorhandene Datei.
      - Ausgeliefert wird über `wrtile://…/veg/index.json` und `veg/13/x/y.png|jpg` (`crates/wr-store/src/veg.rs`,
        `src-tauri/src/veg.rs`).
      - Das Paket liegt nicht im Kachelspeicher, damit dessen Grössengrenze es nicht verdrängt.
      - Im Browser und solange das Paket fehlt, bleibt `data/veg` die Quelle (Grindelwald, 38 Blöcke).
    - **Neue Netzziele** (`crates/wr-net/src/config.rs`, `file_hosts`): nur Release-Downloads dieses Repos.
      - Pfad `github.com/Agent4Forensic/wanderrouten-schweiz/releases/download/`.
      - GitHubs Weiterleitungsziele `release-assets.githubusercontent.com` und `objects.githubusercontent.com`.
      - Begründung: Die Datei soll nicht im Repo und nicht im App-Paket liegen, und GitHub Releases ist der
        vorhandene Verteilweg der App.
    - **Lizenzen** (geprüft 13.12.2026):
      - Waldmischungsgrad und Vegetationshöhenmodell LFI: BAFU/WSL, Lizenz laut STAC opendata.swiss `terms_by`,
        „Freie Nutzung. Quellenangabe ist Pflicht.“ Die Nutzung ist auch kommerziell erlaubt.
      - SWISSIMAGE: swisstopo OGD. Die Daten dürfen genutzt, verbreitet, bearbeitet und auch kommerziell genutzt
        werden, mit Quellenangabe „© swisstopo“.
      - Die Quellenangabe steht in den Paket-Metadaten (`attribution`, `json.sources`), im Release-Text und in der
        Karte („Bäume: LFI (BAFU/WSL)“, unverändert aus Nr. 90).
    - **Bäume beim Zoomen, gemessen mit dem vollen Paket über `wrtile`** (Grindelwald, je zwei Läufe):
      - Nah: 10 s bei Zoom 13,2 warten, dann auf 14, 15 und 16 und zurück. Ergebnis: 0 Netzkacheln, 0
        Vegetationsblöcke während des Zooms, 0 sichtbar entstehende Baumkacheln. Alles war vorher bereit.
      - Von weit: Zoom 10 → 15 ohne Halt dazwischen. Es gibt keine leere Fläche, aber 12 Baumkacheln entstehen
        sichtbar auf Zoom 14/15, und 6 Blöcke werden während des Zooms gelesen.
      - Ursache: `src/map/trees.ts` bereitet erst ab Zoom 13 vor (`PREPARE_ZOOM`) und braucht dafür die
        Vektorkacheln ab Zoom 13 in der Karte (siehe TODO).
    - **Grenzen:**
      - Gemessen nur im Nachbau (SwiftShader), nicht in WebKitGTK oder auf echter GPU.
      - Das Release muss Jan anlegen. Bis dahin meldet die App „noch nicht veröffentlicht“, und „Datei wählen …“
        funktioniert.
    - Nachtrag Koordinator: `PREPARE_ZOOM` in `src/map/trees.ts` auf 12 gesenkt (Vorschlag c6, Wirkung ungemessen).

95. **Winter auf der einen taktischen Karte: Pisten, Skigebiete, Skitouren, Schneeschuh, Wildruhezonen** (Leitziel Jan,
    2026-12-13: „die beste taktische Karte zum Planen von Wanderrouten und zum Skifahren“; TODO „Skifahren“).
    - **Entscheid:** Neue Gruppe „Winter“ unter „Ebenen“ mit vier Schaltern: „Automatisch nach Saison (Dez–Apr)“ (an),
      „Pisten und Skigebiete“ (an), „Skitouren und Schneeschuhrouten“ (an), „Wildruhezonen und Wildschutzgebiete“ (aus).
      Mit „automatisch“ erscheinen die Winter-Ebenen nur, wenn die Saison der Karte (dieselbe wie das Gelände, Nr. 84:
      `landscapeMonth` aus dem Saisonfilter) Dezember bis April ist; im Sommer bleibt die Karte ruhig. Aus = immer
      zeigen, was eingeschaltet ist. Unter dem Gruppentitel steht, was gerade gilt („Saison Januar: Winter-Ebenen
      sichtbar“). Kein eigener „Winter“-Modus: eine Karte bleibt (Nr. 78), der Saisonfilter steuert schon Schnee und
      Farben. Lawinenbulletin (Nr. 86) und Hangneigung (Nr. 78) bleiben unter „Taktik“; Bahnen (Nr. 75) bleiben
      obenauf.
    - **Pisten und Skigebiete** (`python -m pipeline.ski` → `data/ski-pistes.json`, 3,3 MB, gzip 0,7 MB): OSM aus dem
      vorhandenen Geofabrik-Auszug (wie Nr. 75, kein Overpass, ein pyosmium-Durchgang ≈ 23 s, Cache
      `pipeline/cache/osm/ski_<md5>_v1.json.gz`). `piste:type=downhill`-Wege (ohne `area=yes`), Schwierigkeit/Name/Ref
      vom Weg, sonst von der `route=piste`-Relation. Eine Piste = Relation, sonst zusammenhängende Wege mit gleichem
      Namen/Ref und gleicher Schwierigkeit, sonst ein Weg. 6'333 Pisten: 2'899 leicht, 2'311 mittel, 595 schwer,
      197 sehr leicht, 244 Freeride, 17 sehr schwer, 1 extrem, 69 ohne Schwierigkeit („ungeprüft“, grau). 306
      Skigebietsflächen (`landuse=winter_sports`, vereinfacht 12 m). Höhen: tiefster/höchster Punkt aus dem
      swisstopo-Höhenmodell an bis zu 12 Punkten je Piste (`profile.json`, `distinct_points`, Sammelabruf; alle 6'333
      mit Höhe).
    - **Farben:** Schweizer Pistenkonvention blau/rot/schwarz, gedämpft (`#2f6db0`, `#b3433b`, `#25282b`) mit weissem
      Rand; Freeride/Skiroute gestrichelt Ocker-Braun, ungeprüft grau. Rot ist hier die Pistenklasse, nicht Gefahr;
      Nr. 92 („kein Rot als Wegfarbe“) gilt weiter für Wanderwege. Skigebiet als sehr helle Fläche mit gestricheltem
      Rand. Pisten ab Zoom 9, Namen („22 Grindel“) ab 13,5 entlang der Linie. In 3D auf dem Relief.
    - **Skitouren und Schneeschuhrouten** (`data/ski-tours.json`, 7,8 MB, gzip 1,9 MB): swisstopo „Skirouten“
      (`ch.swisstopo-karto.skitouren`) und „Schneeschuhrouten“ (`…schneeschuhrouten`), mit dem SAC, von den kantonalen
      Jagdfachstellen auf Wildtierverträglichkeit geprüft, **Opendata BY** (geocat, STAC-Lizenzlink OGD swisstopo).
      GeoPackage von data.geo.admin.ch einmal geladen (`pipeline/cache/ski/`, 25 MB, mit User-Agent, Pause 2 s).
      Gezeichnet wird das **Routennetz** (20'104 Stücke, jedes einmal, vereinfacht 5 m): Skitour violett `#5b4597`,
      Schneeschuh grün `#23735f`, „Erhöhte Vorsicht“ gestrichelt, „Nur zu Fuss“ gepunktet (Attributbeschrieb swisstopo
      8.11.2024). 3'452 beschriebene Routen (3'060 Ski, 392 Schneeschuh) mit Name, Ziel, SAC-Grad, Aufstieg/Abfahrt
      in Hm und Zeit, Link SAC-Tourenportal; jedes Netzstück kennt die Routen darauf (gemeinsame Stützpunkte, ≥ 2;
      Kontrolle: Summe der Stücklängen je Route Median 1,00 der Routenlänge, 95 % ≤ 1,24). Höhen wie bei den Pisten
      (die swisstopo-Daten haben Z = 0). Nur `source = swisstopo_sac`; 1'413 Routen anderer Herausgeber im Ausland
      (Petzl/Skitourenguru, DAV/ÖAV/AVS, topo.verlag) und nur von ihnen genutzte Netzstücke bleiben draussen.
    - **Klick:** Piste → Name/Ref (sonst „ohne Namen in OSM“), Skigebiet, Schwierigkeit (Label + OSM-Wert, sonst
      „ungeprüft“), Länge (OSM-Linie, Abschnitte), Höhe und Höhendifferenz (Höhenmodell), Präparierung (OSM, sonst
      „ungeprüft“), „Offen heute: ungeprüft – Pistenbericht“, OSM-Link. Netzstück → bis 6 Routen mit Art, Ziel,
      SAC-Grad, Aufstieg, Abfahrt, Länge, Höhe, „Auf der Karte zeigen“ (gelbe Hervorhebung aller Stücke der Route,
      Ausschnitt; Esc löscht), SAC-Link; Hinweis „Verlauf je nach Verhältnissen; Lawinenbulletin, Hangneigung,
      Wildruhezonen prüfen“. Skigebietsfläche → Name, Betreiber, Website (nur wenn Lawinenbulletin aus). Bahnen,
      Routen, Haltestellen haben Vorrang; ein Wanderweg-Fenster unter einer Piste/Tour wird durch das Winter-Fenster
      ersetzt (die Winterlinie liegt obenauf).
    - **Wildruhezonen und Wildschutzgebiete:** swisstopo-WMTS `ch.bafu.wrz-wildruhezonen_portal` (Kantone/BAFU) und
      `ch.bafu.wrz-jagdbanngebiete_select` (BAFU) als Raster wie veröffentlicht (Deckkraft 0,5–0,6), über den
      Kachel-Speicher (Host schon freigegeben, keine Rust-Änderung). Legende nach dem amtlichen Legendenbild, Link
      wildruhezonen.ch. **Vektordaten nicht eingebaut:** Wildruhezonen nur über geodienste.ch mit kantonal
      unterschiedlichen Nutzungsbedingungen. Kein Klick (Schutzzeiten: Link).
    - **Laden:** jede Datei erst, wenn ihre Ebene zum ersten Mal sichtbar wird; Fehler → Hinweis, kein Endlos-Neuladen.
      Build kopiert beide Dateien (`vite.config.ts`).
    - **Nicht umgesetzt:** OSM `piste:type=skitour/hike` (amtliche Routen vollständiger und geprüft), Langlauf (`nordic`),
      ASTRA Winterwander-/Schneeschuhwanderwege (Opendata BY, Kandidat), Winterunterkünfte swisstopo, Pistenbericht/
      offene Pisten (keine offene Quelle geprüft), Klick-Info Wildruhezonen (bräuchte `api3.geo.admin.ch`-identify).
    - **Tests:** pytest `test_ski.py` (Schwierigkeit nur bekannte Werte, Gruppierung Relation/Name, Weg vor Relation,
      Flächen, Vereinfachung, GeoPackage-Geometrie, Zuordnung Route ↔ Netz, nur beschriebene Routen, fremde Quellen
      weg, gemeinsame Stücke einmal, Höhen min/max oder nichts, echte Dateien); Vitest `ski.test.ts` (Saison, Farben,
      Fakten mit „ungeprüft“, Popups, Legenden, Stil gültig nach MapLibre-Style-Spec, echte Dateien: First/Engelberg
      haben Pisten, jede Route liegt auf dem Netz).
    - **Geprüft im Browser** (Chromium/SwiftShader, Port 5175): First 3D mit Piste „22 Grindel“ (mittel, 4,3 km,
      1'174–2'009 m), Engelberg 3D Skitour „Von der Fürenalp“ (WS, 820 Hm) hervorgehoben, Zermatt mit Wildruhezonen,
      Übersicht mit Legende, Ebenen-Panel, Saison Juli → ausgeblendet. **Nicht geprüft:** Desktop-App (Tauri),
      Handy-Ansicht, Dunkelmodus, Leistung auf echter GPU.

98. **Bergbahn-Info als Sprechblase an der Station; Fahrzeiten geprüft; Betrieb jetzt** (Rückmeldung Jan,
    2026-12-13: nur Name, von wo bis wo, Höhendifferenz, Fahrzeit; Fahrzeit war falsch; OSM-Quelle und
    Abfahrts-Knöpfe raus; Betrieb „intelligent“; Overlay an Tal-/Bergstation, mitlaufend, verschiebbar, gespeichert).
    - **Fahrzeit:** 50 von 499 OSM-Fahrzeiten waren unplausibel (z. B. Beatenbucht–Beatenberg „06:30“ als 6 h 30
      statt 6 min 30 s gelesen). `pipeline/lifts.py` prüft jetzt die Geschwindigkeit entlang der Linie (0,5–15 m/s);
      passt sie nicht, wird „a:b“ als Minuten:Sekunden bzw. eine Zahl als Sekunden gelesen; passt es dann noch nicht,
      steht „nicht erfasst“ (49 korrigiert, 1 entfernt). Dieselbe Prüfung im Frontend (`plausibleDur`).
    - **Namen:** Fahrplan-Namen wie „FUN: 2355: Beatenberg => Beatenbucht“ → „Beatenberg – Beatenbucht“ (40 Bahnen).
    - **Sprechblase** (`src/map/liftbubble.ts`): Karten-Marker neben der Station mit dünner Linie zur Station; folgt
      Verschieben, Drehen, Neigen; bleibt aufrecht lesbar; hängt nach jeder Bewegung an der Station (Tal oder Berg),
      die näher an der Bildmitte liegt; ziehbar, Ort je Bahn und Station in `localStorage` (`wr.liftBubble.v1`).
      Schliessen mit × oder Esc. Inhalt: Art, Name, Von, Bis (mit Höhe), Höhendifferenz, Fahrzeit, Betrieb.
    - **Betrieb:** Fahrplan der Tal- (sonst Berg-)Station über transport.opendata.ch, nur Seilbahn-/Standseilbahn-
      Kategorien (Zahnradbahn: Zug) – „In Betrieb – nächste Fahrt hh:mm“ (≤ 60 min), „Heute ab hh:mm“, „Heute keine
      Fahrten mehr – nächste …“, „Keine Fahrten im Fahrplan – vermutlich ausser Betrieb“. Ohne Haltestelle oder offline:
      OSM-Betriebszeiten („In Betrieb bis …“, „Ausserhalb der Saison“); sonst „Betrieb ungeprüft“. Quelle als Tooltip.
    - Entfernt aus dem Fenster: Betreiber, Länge, Kapazität, Plätze, Links „Website“/„auf OpenStreetMap“, Quellenblock,
      Abfahrts-Knöpfe. Die OSM-Nennung bleibt in der Karten-Attribution (Lizenz ODbL).

100. **Planer wählt die beste Variante selbst** (Wunsch Jan, 2026-12-13: „automatisch die beste Route heraussuchen –
     Kombination mit Seilbahn, nicht zu krasse Steigung, Wegzeit, Bus- und Bahnanbindung“).
     - **Entscheid:** Die Varianten (alles zu Fuss / hinauf / hinunter / beides mit Bahn, Nr. 93) bekommen einen
       Aufwand in Minuten: Gehzeit + Zuschlag für steile Abschnitte (20 min je km ab 25 % Gefälle/Steigung über
       50 m, 45 min je km ab 40 %) + Bahnfahrten (Fahrzeit, sonst 10 min, plus 10 min Warten) + Anbindung von Start
       und Ziel (0 gut = Bahn/Schiff oder ≥ 3 Linien bis 600 m; 15 mittel = 2 Linien; 40 schwach = 1 Linie; 90 keine
       Haltestelle). Seilbahnen zählen nicht als Anbindung. Die Variante mit dem kleinsten Aufwand heisst
       „Empfohlen“, mit kurzer Begründung, und wird **automatisch übernommen**.
     - Nicht automatisch: wenn Jan selbst eine Bahnstrecke gesetzt hat oder eine andere Variante übernimmt (dann
       bleibt seine Wahl).
     - Je Karte neu: steile Wegstrecken und Anbindung von Start und Ziel (Haltestelle, Linien).
     - Grenzen: Takt ungeprüft (die lokalen Fahrplandaten kennen Linien, nicht deren Häufigkeit); Varianten gibt es
       nur, wo eine Bahn nahe Start/Ziel liegt – die Wegwahl zwischen zwei Punkten macht weiter der Router.
     - Code: `src/ownroute/best.ts` (rein, Tests `tests/best.test.ts`), Einbau in `src/ownroute/ui.ts`.

97. **Laubbäume statt Pilze, Wald bis zum Horizont, Fels und Geröll, keine Bäume im Wasser** (Rückmeldung Jan,
    2026-12-13: „Die Laubbäume sehen aus wie Pilze … im Winter gerüstartig … beim Reinzoomen wird nur teilweise
    gebaut … Gebirge, grobe Felsen besser modellieren“; Zusatz: „Keine Bäume im Wasser und keine in/auf Gebäuden“;
    Leitziel: fotorealistisch, nichts sichtbar nachladen).
    - **Laubkrone (Gestaltungsentscheid, `src/map/trees.ts`):** breit-ovale Krone, tief angesetzt (16–30 % der
      Höhe), unten breit statt spitz (Querschnitt sin^0,62), drei überlagerte Lappen-Wellen um die Achse (2-, 3-,
      5-zählig, je Baum andere Phase) und eine Höhenwelle → mehrere Teilkronen; je Baum eigene Breite (30–44 %
      der Höhe), Streckung (±16 %), Drehung und leichte Neigung; Mulden zwischen den Lappen dunkler. Sichtbarer
      kurzer Stamm (Laub 3 %, Nadel 2,2 % der Höhe dick). Büsche gleich, aber am Boden und breiter. Nadelbäume
      unverändert in der Form (gestufter Kegel, jetzt 8 statt 6 Seiten und mit Stamm).
    - **Winter:** kahle Laubbäume zeigen ein Astgerüst (Stamm, vier Hauptäste, zweimal gegabelt, als feine
      Linien) und eine lichte Zweighülle (78 % der Fläche ausgespart, fest im Raum, kein Flimmern beim Drehen);
      Lärchen im Winter ebenso (Mittelstamm mit 8 Astquirlen). Über der Schneegrenze Schnee auf den Ästen.
      Frühling/Herbst: die Hülle wird mit `bare` (Monatswert aus Nr. 84) stufenlos lichter bzw. dichter.
      Gerüst nur, wo der Baum ≥ 46 px hoch ist (nah); weiter weg genügt die Hülle bzw. das Ersatzbild.
    - **Detail nach Abstand zur Kamera statt nach Zoom:** alle Bäume bis zur Entfernung, in der sie ≈ 7 px
      auseinander stehen (`fullDensityM`, bei 1100 × 700 ≈ 1,2 km), dahinter so ausgedünnt, dass gleich viele
      Bäume je Bildfläche bleiben (Anteil ∝ 1/Abstand², Kronen bis 1,8× breiter, Dach bleibt geschlossen),
      weiches Ende 10–14 km. Gross im Bild 3D-Krone (ab 40 px fein, sonst einfach), klein im Bild ein
      schattiertes Ersatzbild (ein Punkt-Sprite je Baum, Form nach Art, Licht nach Sonnenstand); Übergang je
      Baum zwischen 14 und 20 px Höhe, gestreut, ohne Umschaltkante. Nebel wie MapLibres Bodennebel (gleiche
      Tiefe, Farben, Stärke), damit ferne Bäume im Dunst stehen.
    - **Fernstufe aus denselben Daten:** Baumkacheln auf drei Zoomstufen. z14 enthält alle Bäume, z13 und z12
      nur die Bäume, deren Ausdünnungsschlüssel unter 20 % bzw. 5 % liegt – dieselben Bäume (gleiches
      Weltraster, gleiche Schlüssel, Höhen, Arten, Farben aus LFI/SWISSIMAGE), nur weniger. Eine gröbere Stufe
      wird nur dort gezeichnet, wo ohnehin nicht mehr Bäume gezeigt würden; der Wechsel ändert im Bild nichts.
      Eine neu fertige feinere Kachel blendet nur ihre zusätzlichen Bäume in 0,7 s ein. Test: 99 % der
      z13-Bäume sind exakt z14-Bäume (Rest Rundung), `tests/vegfar.test.ts`.
    - **Vorbereiten unsichtbar, ab Zoom 11:** die Bäume holen ihre Vektorkacheln selbst aus dem lokalen
      Kachelspeicher (`getTile`, eigener kleiner MVT-Leser `src/logic/mvt.ts`, keine neue Abhängigkeit) statt nur
      aus den gerade gezeichneten Kacheln. Vorbereitet wird für die Ansicht und für dieselbe Ansicht 0,6 Stufen
      hinaus und 0,5–3 Stufen hinein (Kamera wandert zur Mitte); je Bild höchstens 6 ms Bauzeit, grosse Kacheln
      in Schritten über mehrere Bilder.
    - **Keine Bäume im Wasser, nicht auf Gebäuden (Zusatz Jan):** Wasserflächen (`water`: See, Fluss, Bach als
      Fläche, Becken) und Gebäude (`building`, ohne `underground`) der swisstopo-Vektorkacheln sperren die Maske
      auf allen drei Stufen, auch für Bäume ausserhalb der Waldflächen (LFI) und Einzelbäume; Rand 1,5 m am
      Wasser, 1 m am Gebäude. Je Baum wird der freie Raum bis zum nächsten Wasser/Gebäude gespeichert
      (Distanzfeld); die Krone wird darauf begrenzt (Ermessen: an **jedem** Ufer, nicht nur an harten Kanten,
      weil die Daten Ufermauern nicht von natürlichen Ufern unterscheiden; Folge: am Ufer schlankere Kronen,
      nirgends Kronen über dem Wasser).
    - **Fels und Geröll:** Gesteinsblöcke in den Geröllflächen der swisstopo-Reliefkacheln (`hillshade` mit
      `mask: scree`) auf 6-m-Raster (60 % der Zellen), Grösse 0,35–1,85 m (meist klein), bis 2,3× grösser am Fuss
      von Felswänden (Abstand zur Felsmaske < 60 m: Sturzblöcke liegen unter den Wänden) – Gestaltungsentscheid
      innerhalb echter Geröllflächen, keine gemessenen Blöcke. Blöcke kantig (Licht je Fläche), Farbe grau nach
      Höhe (unten Flechtenton), im Winter halb eingeschneit. Felsfarbe: die zwei Helligkeitsstufen der
      swisstopo-Felsmaske (`luminosity` 4/2) jetzt deutlich getrennt (vorher fast gleich hell → flacher Fels),
      Schattenton dunkler; Felsschraffur im realistischen Look felsgrau statt Tinte (Struktur statt Zeichnung);
      Schattierung im 3D-Look kräftiger (Überhöhung der Schattierung 0,50 bei z12, 0,45 bei z15 statt 0,42/0,35).
      Geländenetz (DEM z12) und Überhöhung 1,0 unverändert.
    - **Leistung:** siehe Messung unten.
    - **Tests:** `tests/vegfar.test.ts` (MVT-Leser, Wasser/Gebäude-Sperre und Kronenraum, Distanzfeld,
      Blöcke nur im Geröll und grösser unter Fels, z13 = Teilmenge von z14, Schlüssel-Präfix, Dichte je
      Bildfläche, Reichweite der Stufen, Kamera, Mesh geschlossen mit Stamm, Astgerüst).

99. **Filter „Gratwanderung“ und Gratanteil aus dem Höhenmodell** (Wunsch Jan, 2026-12-13: „Ich möchte, dass auch
    ein Filter für Gratwanderungen eingebaut wird.“)
    - **Messung, keine Schätzung** (`pipeline/ridge.py`): Die Pipeline tastet den begangenen Weg alle 30 m ab
      (`walked_geometry`, sonst `geometry` der Trackdatei; das ist dieselbe Linie wie beim Höhenprofil). Die Höhe
      kommt aus dem swisstopo-Höhenmodell (profile.json, COMB = swissALTI3D 2 m, sonst DHM25, `distinct_points`).
      Gelesen wird sie am Weg und 30 m und 60 m quer zur Laufrichtung beidseits. Die Laufrichtung ist die Sehne
      zwischen den Nachbarpunkten (±30 m). Ein Punkt liegt **auf dem Grat**, wenn das Gelände auf **beiden** Seiten
      abfällt: bei 30 m mindestens 4 m tiefer und bei 60 m mindestens 12 m tiefer. Bei einer Hangquerung (eine
      Seite steigt), auf einem Talboden, an einem Seeufer oder auf einem breiten Alprücken (weniger als 12 m Gefälle
      auf 60 m) trifft das nicht zu.
    - **Glätten:** Lücken bis 90 m werden geschlossen (Sattel, kurzer Schritt neben der Kante). Gratstücke unter
      150 m fallen weg (Kuppe, einzelner Gipfel). Die km-Angaben werden auf die Profillänge skaliert und passen so
      zum Höhenprofil der App.
    - **Gratwanderung** heisst: mindestens 1 km **und** mindestens 10 % der Strecke auf einem Grat. Für kurze
      Routen gilt auch: mindestens 0,5 km und 25 %. Ein Höhenweg mit 1–2 km Grat auf 20–40 km (Jura-Höhenweg 6 %,
      Via Alpina 5 %) ist damit keine Gratwanderung. Ergebnis: **96 von 998 Routen**.
    - **Kalibriert** an bekannten Gratwegen und an See- und Talwegen der Daten (Werte in der Abgabe). Hardergrat
      84 %, Brienzergrat 83 %, Lägerngrat 59 %, Lisengrat 59 %, Stoos-Grat 55 %, Niederhorn–Gemmenalphorn 42 %,
      Kronberg 41 %. Alle 11 See- und Talwege haben 0 %.
    - **Daten:** In `data/routes.json` steht je Route `ridge: {km, share, segments_km, walk}` (Schema ergänzt),
      `null` ohne Track. Die Höhen sind in `pipeline/cache/http-bulk` zwischengespeichert, eine Anfrage je Route
      bzw. je 4'000 Punkte, insgesamt ca. 1'100 Anfragen. `python -m pipeline.ridge` aktualisiert nur
      routes.json (offline mit Cache in ca. 9 s). `build.py` ruft dasselbe nach dem Einrasten auf.
    - **App:** In der Schnellzeile neben Aussicht, ÖV am Start und Bekannt gibt es den Schalter „Gratwanderung“. Er
      wird in `wr.filters.v2` gespeichert (Feld `ridge`) und erscheint als Chip „Gratwanderung“. Die Detailansicht
      zeigt „Gratanteil: 2.3 km (18 %)“ mit „Gratwanderung“, den Abschnitten (km von–bis, höchstens 4) und dem
      Hinweis zur Methode.
    - **Grenzen:** Ein Tunnel wird nicht erkannt, weil das Höhenmodell den Berg darüber zeigt. Liegt ein Weg knapp
      neben der Gratkante oder ist der Grat asymmetrisch (eine Flanke flach), zählt er nicht als Grat (Beispiel:
      „Gratweg Riederalp–Bettmerhorn“ 0 %, Albisgrat 7 %). Nur der Name reicht also nicht.

96. **Volle Detailstufe beim Zoomen: ab Zoom 12 immer die feinsten Kacheln, kein Stufenwechsel mehr bis 18,5**
    (Rückmeldung Jan, 2026-12-13: „Die Daten sollen möglichst akkurat sein … wie wenn unter der Legende 50 m steht –
    genauso abgebildet, wenn man rauszoomt; nicht nachladen, sondern sofort da.“ Um 12:45 ergänzt: „Wenn ich
    reinzoome, egal wo, wird praktisch pro Zoom-Stufe nachgeladen.“; ergänzt Nr. 91 und 94).
    - **Befund:** Jan sieht beim Zoomen keine Netzkacheln (das löste Nr. 91), sondern den **Wechsel der
      Generalisierungsstufe**. swisstopo vereinfacht seine Vektorkacheln je Stufe sehr stark. Gemessen an der
      Fläche einer z12-Kachel bei Thun, Stützpunkte z12 → z13 → z14:
      - Höhenlinien 21 804 → 28 291 → 119 155
      - Schraffur 10 944 → 34 583 → 154 095
      - Relief-Schattierung 34 608 → 59 342 → 202 292
      - Gewässer 397 → 4 164 → 19 245

      MapLibre nimmt bei Vektorkacheln die ganze Zoomzahl als Stufe. Bei jedem ganzen Zoom (11, 12, 13, 14) wurde die
      Karte deshalb gegen eine anders vereinfachte ausgetauscht; gemessen wechselten dabei 11–16 % der Bildpunkte.
    - **Vorschlag „Vektorquellen tileSize 128“ geht nicht:** MapLibre 6.22 wirft bei Vektorquellen
      „vector tile sources must have a tileSize of 512“. Ausserdem rechnet MapLibre Linienbreiten und Symbole mit
      der Kachelgrösse; mit 128 wären sie um das 4-fache falsch.
    - **Lösung:** `src/map/detail.ts` greift nur dort ein, wo MapLibre die Stufe wählt.
      - Während `update` (bis `_updateRetainedTiles`) meldet die Quelle eine kleinere Kachelgrösse: 128 in 2D
        (2 Stufen feiner), 256 in 3D (1 Stufe feiner). Gebaut, gezeichnet und geparst wird weiter mit 512.
      - `reparseOverscaled = false`: dieselbe z14-Kachel dient von Zoom 12 bis 18,5. Das Überzoomen ab 14,5 ist für
        diese Quellen in diesem Moment ausgesetzt.
      - Gilt nur für die Flächen und Linien von `swissbase` und `swissrelief`.
      - Beschriftungen und Punktsymbole laufen auf der neuen Quelle `swissbase-names` (dieselben Kacheln) mit
        normaler Stufe. Ihre Dichte folgt dem Zoom wie bisher, die Übersicht bleibt lesbar (Bildschirmfotos).
      - Schichten mit `maxzoom ≤ 14` auf diesen Quellen würde der Worker bei feineren Kacheln verwerfen. Sie bekommen
        stattdessen eine Deckkraft 0 ab diesem Zoom (`detailSafe`).
      - Die Höhenlinien des Plan-Stils (ab 13) blenden über 12,5–13 ein. Die eigenen taktischen Höhenlinien blenden
        gleichzeitig aus (Überblendung statt Sprung).
      - Schattierung (`hillshade`, raster-dem): `tileSize: 128`. Die feinsten Höhen (z14) gelten ab Zoom 11,5.
      - Vorladen (`ahead.ts`, `tilecache.ts`) plant dieselben Stufen, auch in 3D.
      - Basispaket: Höhen ganz Schweiz bis z13 (vorher 12), Karte und Relief bleiben bei 12 (Nutzungsbedingungen
        swisstopo, Nr. 43). z14 nur wie bisher um Routen und Blick.
    - **3D bleibt bei einer Stufe:** Mit zwei Stufen gemessen (Grindelwald, Neigung 60°, erster Besuch):
      - 2,0–2,5× so viele Vektorkacheln (49 statt 20 bei Zoom 10)
      - Kachel-Ereignisse je Zoomfahrt 1372 statt 1009
      - sichtbar wechselnde Schritte 17 statt 15, Summe 45,0 % statt 43,1 %

      Das bringt keinen sichtbaren Gewinn. Bäume (`trees.ts`) wählen ihre Stufe nach dem Abstand zur Kamera,
      nicht nach Zoom, und bleiben unverändert.
    - **Messung** (Zoomfahrt 10 → 16 → 10, siehe Abschnitt (e)):
      - 2D: Sichtbare Sprünge 2 statt 4. Von Zoom 12,25 bis 16 und zurück wechselt nichts mehr sichtbar. Übrig sind
        die Sprünge beim Reinzoomen über 11 und 12 (z12 → z13 → z14) im Überblick.
      - 3D (zweiter Besuch): Ab Zoom 13 wechselt nichts mehr; vorher gab es 10,6 % bei 13,25 und 4 % bei 14,25. Unter
        13 sind die Sprünge kleiner (höchstens 4,5 % statt 10,6 %), dafür häufiger. Beim Rauszoomen treten neu
        kleine Wechsel von 1–3,6 % auf. **3D ist damit nur teilweise gelöst.**
    - **Grenzen:**
      - Unter Zoom 12 (2D) bzw. 13 (3D) wechselt die Stufe weiter. z14 schon ab Zoom 10 hiesse 16× so viele Kacheln
        mit je bis zu 200 000 Stützpunkten; das wurde verworfen.
      - In 3D wechselt zusätzlich das Gelände (`terrain`) bis Zoom ca. 12,75 die Stufe; diese Quelle ist hier
        unverändert.
      - Interne MapLibre-Namen (`tileManagers`, `_updateRetainedTiles`, `_zoomLevelsToOverscale`) werden geprüft.
        Fehlen sie nach einem MapLibre-Update, bleibt die Karte beim alten Verhalten (Test vorhanden).

102. **Gipfelkreuz an jedem Gipfel, hinstellen und umschauen** (Wunsch Jan, 2026-12-13: „Jedes Gipfelkreuz oder
     jeder Gipfelpunkt soll mit einem kleinen animierten Gipfelkreuz ausgestattet sein, an dem ich mich hinstellen
     kann und gucken kann, wie die Landschaft aussieht.“).
     - **Gipfel:** die benannten Gipfelpunkte der swisstopo-Basiskarte (Vektorkacheln, Ebene `mountain_peak`,
       Klassen wie die Gipfelnamen in `overlays.ts`, ohne Pässe) – genau die Punkte, die auf der Karte ihren
       Namen tragen. Gelesen aus den geladenen Kacheln (`querySourceFeatures`, 0,1 ms), kein zusätzlicher
       Download. Name und Höhe: swisstopo. Das Kreuz ist ein Symbol für den Gipfelpunkt, kein Nachweis eines
       echten Kreuzes.
     - **Darstellung** (`src/map/peakcross.ts`): eine WebGL-Ebene, alle Kreuze in einem einzigen instanzierten
       Zeichenaufruf (Pfosten, Querbalken, Sockel; 15 Vierecke). Steht auf dem Gelände, wie es gezeichnet ist
       (`queryTerrainElevation`, neu abgefragt, wenn Höhenkacheln nachkommen), hinter Bergen verdeckt. Ab Zoom
       12,5 und bis 9 km von der Kamera (höher oben weiter), höchstens 400, die nächsten zuerst. Nah gleich
       gross auf dem Bildschirm (22 px), nie kleiner als ein echtes Kreuz (4 m), zum Rand der Reichweite hin
       kleiner werdend. In der flachen 2D-Karte liegt das Kreuz zum oberen Bildrand hin (sonst wäre es nur ein
       Punkt). Gipfelnamen rücken ab Zoom 12,5 um eine Kreuzhöhe nach oben (Laufzeit-Einstellung der Ebene
       `ov-peak-label`, darunter bleibt ihr eigener Abstand). Mit „Ebenen → Gipfel aus“ auch keine Kreuze.
     - **Animation, ruhig:** ein neues Kreuz wächst in ½ s hoch; unter der Maus wird es golden, pulsiert kurz
       und zeigt „Name, Höhe – Klick: hinstellen und umschauen“; ein schwacher Lichtschimmer läuft den Pfosten
       hinauf, nur wenn die Karte ohnehin neu zeichnet. In Ruhe kein eigenes Neuzeichnen. Bei „Bewegung
       reduzieren“ keine Animation.
     - **Hinstellen und umschauen** (`src/map/lookaround.ts`, ersetzt die automatische Drehung): Klick aufs
       Kreuz → Flug zum Gipfel, dann hinunter auf **1,7 m über dem höchsten gezeichneten Geländepunkt** am
       Gipfel (Punkt und Ring 120 m; mindestens die swisstopo-Höhe). Frei umsehen: Ziehen = drehen/neigen (die
       Landschaft folgt der Maus), Mausrad = Bildwinkel 15–75°, Pfeiltasten, +/−. Namen aller Gipfel ringsum,
       Kreuze auf den Gipfeln bis 15 km. Oben: Name, Höhe, Quellen; **Esc oder „Zurück“ stellt exakt die
       Ansicht von vorher her** (Mitte, Zoom, Drehung, Neigung, Bildwinkel, 3D an/aus). Kartenbedienung und
       Klicks auf anderes sind während des Rundblicks gesperrt (Lizenz-Links bleiben klickbar).
     - **2D:** Ohne 3D-Relief wird es für den Rundblick eingeschaltet (Hinweis im Fenster) und danach wieder
       ausgeschaltet.
     - Klick auf einen Gipfelnamen/-punkt (auch unter Zoom 12,5): kleines Fenster mit Name, Höhe, Quelle und
       „Hinstellen und umschauen“ (nur solange die Fotos ausgeblendet sind; sonst das Foto-Fenster wie bisher).
     - Technik: MapLibre setzt die Bildmitte auf eine Ebene in Höhe der Mitte; 1,7 m über dem Gipfel läge sie
       wenige Meter vor dem Auge (Zoom über der Grenze). Die Ebene liegt deshalb so tief, dass die Mitte ≈ 8 km
       voraus liegt – so blendet MapLibre Namen erst ab ≈ 40 km aus (Perspektiv-Grenze 0,6), das Gelände nah
       am Auge bekommt trotzdem die feinsten Kacheln.
     - Gemessen (Chromium, GPU, 1400 × 860, 3D bei Eiger/Mönch, 4 s Drehen und 4 s Schieben): Bildzeit
       Median 16,7 ms und p90 16,7 ms mit und ohne Kreuze; Rechenzeit der Kreuze 0,09–0,15 ms je Bild
       (25–65 Kreuze).
     - Code: `src/logic/summit.ts` (rein, Tests `tests/summit.test.ts`), `src/map/peakcross.ts`,
       `src/map/lookaround.ts`, `src/logic/lookaround.ts`, `src/styles/summit.css`; eingebunden über
       `attachSummits` in `src/map/peakphoto.ts` und `src/app.ts`.

101. **Alle Wege sichtbar und planbar, besonders zu Gipfeln** (Wunsch Jan, 2026-12-13: „Ich sehe auf der
     taktischen Karte auch Wanderwege eingezeichnet, die sind grau schraffiert. … da gibt es deutliche Wege, wie
     man zum Beispiel zu einem bestimmten Gipfelpunkt kommt. Kannst du die besser hervorheben, dass ich auch
     erkenne, wo ich zum Gipfel laufen könnte. … nutze aber auch Satellitenbilder zum Klassifizieren der Wege.
     … Und wenn ich an einen Namen heranzoome, dann möchte ich, dass er ein bisschen größer dargestellt wird. …
     ich möchte jede Information über Wege wissen und auch für die Routenplanung heranziehen können.“)
     - **Befund:** Die grau gestrichelten Wege stammen aus der hellen swisstopo-Basiskarte (`plan-road_path_footway_ferry`,
       Klassen `path`/`footway`, Grau 115/115/115, 0,5–1,1 px, Deckkraft 0,5 bei Zoom 12–13). Es sind alle Wege
       der Vektorkacheln **ohne** `sac_scale`, also ausserhalb des signalisierten Netzes. Pfade über Fels und Geröll
       (`class = mask_terrain`, `subclass = mask_rock_footway / mask_scree_footway / mask_scree_track`) zeichnet die
       Basiskarte **gar nicht**, Wegspuren und Klettersteige (`trail`, `via_ferrata`) erst ab Zoom 14,5. Genau
       diese Stücke führen oft auf Gipfel (Beispiel Schafnase: letzter Aufstieg = `mask_rock_footway`, vorher
       unsichtbar).
     - **„Schafsnase“, „GG“ (Annahme, Diktat):** swissNAMES3D hat den Gipfel **Schafnase** (2011 m, LV95
       2651004/1184783, über Glaubenbielen/Sörenberg). Ein „GG“ gibt es nicht; nahe Namen mit G-G: **Gross
       Gemsispil** (2519 m, Gelmer), Glaubenbielen (Pass neben der Schafnase). „Gross Gerstenhorn“ steht nicht in
       swissNAMES3D (es gibt nur Gärsten-Flurnamen). Das ist geraten, nicht geprüft.
     - **Karte (`src/map/tactical.ts`):** eigene Ebenen für nicht signalisierte Wege ab Zoom 12 (Einblenden
       12–13,6), dunkles Warmgrau `#4a4339` mit hellem Saum, nach Art gestuft: Fussweg/Pfad gestrichelt, Pfad über
       Fels/Geröll kurz gestrichelt, Wegspur/Klettersteig gepunktet, Fahrweg dünn durchgezogen und leiser. Sie liegen
       **unter** dem signalisierten Netz; dieses ist dafür etwas kräftiger (Breite ×1,7 statt ×1,2 für Pfad/Fahrweg,
       Deckkraft 0,95). Klick auf einen nicht signalisierten Weg: „nicht signalisiert“, Wegart aus der Grundkarte,
       SAC-Skala und Sichtbarkeit aus OSM (sonst „ungeprüft“), Belag, Steigung, „Im Planer: nutzbar“.
     - **Planer (`pipeline/wildpaths.py`, `pipeline/trailgraph.py`):** Der Wegnetz-Graph enthält jetzt auch alle
       begehbaren OSM-Wege **abseits** des signalisierten Netzes (`highway = path, footway, track, steps, bridleway,
       via_ferrata`; ohne Trottoirs, `foot/access = no/private`, Flächen, Tunnels) als Kategorie 3 „nicht
       signalisiert“. Quelle ist der lokale Geofabrik-Auszug (kein Overpass). Ein OSM-Punkt ≤ 12 m von einer
       swissTLM3D-Linie gilt als „auf dem Netz“; nur die Stücke daneben kommen dazu. Ein Abstecher, der das Netz
       verlässt und wieder trifft, fällt weg, wenn er kürzer als 15 m ist oder überall ≤ 25 m neben dem Netz läuft
       (Doppel derselben Linie); Verbindungsstücke zwischen OSM-Wegen bleiben immer (sonst zerfällt das Netz).
       OSM-Inseln ohne jede Verbindung zum signalisierten Netz (26 900 km, meist Wald- und Feldwege im Mittelland)
       kommen nicht in den Planer – man könnte sie nie erreichen. Ihre Enden werden auf die signalisierte Linie
       gezogen (≤ 15 m, exakter Punkt und swissTLM3D-Höhe), die Linie dort geteilt. Höhen aus Mapzen Terrain Tiles
       Zoom 13 (≈ 13 m Raster), der Höhenunterschied zur swissTLM3D-Höhe am Anschluss wird über 150 m ausgeblendet.
       Attribut-Byte: Bits 0–1 = 3, Bits 3–5 OSM `sac_scale` (T1–T6), Bits 6–7 `trail_visibility` (gut/mittel/schlecht).
     - **Routing-Regel:** nicht signalisierte Stücke kosten ×1,3 (signalisiert gewinnt bei fast gleichem Weg),
       mit OSM-Sichtbarkeit „schlecht“ ×1,5 zusätzlich; „Alpinwege meiden“ gilt auch für T4+ und Klettersteige.
       Varianten-Bewertung (`CAT_FACTOR`): +30 %, T4+ wie Alpinwanderweg. Schwierigkeit: T1 wie Wanderweg,
       T2–T3 und „ungeprüft“ wie Bergwanderweg, T4+ wie Alpinwanderweg. Weiter gilt: keine Luftlinien.
     - **Warnung:** In der Routenkarte „x km nicht signalisiert – Weg aus OpenStreetMap, keine Wegweiser und
       Markierungen, Zustand ungeprüft“ (Rolle „alert“), Anteil „Fusswege y % auf signalisiertem Wanderweg“, je
       Abschnitt „nicht signalisiert“. Auf der Karte: die Linie dunkelgrau mit weissen Lücken und der Schrift
       „nicht signalisiert“ entlang der Linie (ab Zoom 12). Steigungsebene („Steigung der Wege“) bleibt beim
       signalisierten Netz (DEM zu grob).
     - **Weg zum Gipfel (`pipeline/summitpaths.py`, `data/summitpaths.json`, `src/map/summitways.ts`):** je
       benannter Gipfel aus swissNAMES3D (Hauptgipfel, Alpiner Gipfel, Gipfel, Hügel; offiziell) die nächste Linie
       des signalisierten Netzes und aller OSM-Wege, waagrecht gemessen. „weg“ ≤ 40 m, „nah“ 40–250 m (letztes Stück
       ohne erfassten Weg), sonst „Kein Weg erfasst – ungeprüft“ (nicht „kein Weg vorhanden“). Auf der Karte ab
       Zoom 12 eine kleine Zickzack-Marke unter dem Gipfelpunkt (braun = signalisiert, grau = nicht signalisiert,
       gestrichelt = endet unterhalb). Klick: Weg, SAC-Skala, Sichtbarkeit, dazu live, was die swisstopo-Grundkarte
       im Umkreis von 250 m zeigt.
     - **Luftbild (`pipeline/aerial.py`):** nur wo OSM keine `trail_visibility` hat, nur Gipfel ab 1200 m (kein
       Hügel), nur der OSM-Weg im Umkreis 250 m. SWISSIMAGE Zoom 18 (≈ 0,4 m), Querprofile alle 4 m: schmale Linie
       heller/dunkler als der Boden 2 m daneben, durchgehend; Vergleich mit zwei Kontrolllinien 14 m daneben.
       Kalibriert an 117 OSM-Wegen mit bekannter Sichtbarkeit (Gipfel > 1500 m): „Spur sichtbar“ traf 17 von 42
       gut sichtbaren, 9 von 30 mittleren und 1 von 45 schlechten; „keine Spur erkennbar“ 2 / 4 / 11. Schwelle am
       selben Satz gewählt – Werte daher eher zu gut. Immer angezeigt als „… – geschätzt aus Luftbild“.
     - **Namen grösser ab Zoom 13:** Gipfel 13 → 13,5 px, 15 → 16, 17 → 18 (Übersicht bis 12 unverändert);
       Dörfer/Städtchen bis 17/20 px bei Zoom 16, Seen 17, Bahnhöfe 12–15, Pässe 11–14,5, Hütten bis 15,
       Haltestellen 11–13. Gipfelpunkt 2,5 → 3,2 px.
     - **Grenzen:** Auf der Karte stehen die swisstopo-Wege, im Planer die OSM-Wege: wo nur OSM einen Weg kennt,
       sieht man ihn erst in der geplanten Route; wo nur swisstopo einen kennt, plant der Planer dort nicht.
       DEM-Höhen glätten Grate und Gipfel (Schafnase: DEM 1929 m am Gipfelpunkt statt 2011 m); Gehzeit und Steigung
       der nicht signalisierten Stücke sind Schätzungen. OSM-Stand siehe `index.json` → `unsigned.osm_timestamp`.

103. **Hütte, Restaurant oder Haus eindeutig erkennen** (Wunsch Jan, 2026-12-13: „Wichtig ist mir auch auf dem
     Wanderweg eindeutig zu erkennen, was eine Hütte ist, wo ich unterkommen kann und Essen bekomme und was ein
     normales Haus ist, wo ich nichts bekomme.“)
    - **Drei Zeichen, Form und Farbe verschieden** (farbenblind-tauglich): *Übernachten und Essen* = gefülltes Haus
      (rostbraun) mit Bett; *Nur Essen* = runde Tafel (violett) mit Gabel und Messer; *Unbewartet* = leeres Haus
      (nur Umriss, schiefergrau), d. h. kein Personal, kein Essen. Normale Häuser haben kein Zeichen und bleiben grau.
      Die Zeichen stehen aufrecht auf dem Ort (Anker unten), damit das Haus darunter sichtbar bleibt. Sie ersetzen
      das bisherige Hüttenzeichen der Basiskacheln (`tk-hut`) und folgen der Ebene „Hütten und Haltestellen“.
    - **Daten**: Die Basiskacheln von swisstopo führen nur `lodging/alpine_hut`, `naturefriend_house` usw., aber
      keine Restaurants und keine Hotels. Die Routen-POIs gibt es nur entlang der Routen, und sie unterscheiden
      bewartete und unbewartete Hütten nicht (`tourism` wird nicht übernommen). Darum gibt es die neue Datei
      `data/huts.json` (`pipeline/huts.py`, gleicher Geofabrik-Auszug, kein Overpass): 19'243 Orte, 3,1 MB
      (0,84 MB gzip). Sie wird erst ab Zoom 9,5 geladen.
      - Übernachten und Essen: `tourism=alpine_hut` (überall, 665), `hotel`/`guest_house`/`hostel` (nur ≤ 150 m vom
        signalisierten Wanderwegnetz swissTLM3D, 4'306).
      - Nur Essen: `amenity=restaurant/cafe/biergarten` ≤ 150 m vom Netz (13'857); `fast_food` nur am Netz und ab
        1'000 m Höhe des Wegs (Kiosk, Buvette; 100), nicht der Imbiss im Dorf.
      - Unbewartet: `tourism=wilderness_hut`, `amenity=shelter` + `shelter_type=basic_hut` (überall, 315).
        Picknick-, Wetter- und Busunterstände sind nicht dabei.
      - Ein Restaurant mit gleichem Namen ≤ 80 m neben einer Hütte wird in die Hütte übernommen (Essen = ja).
    - **Nichts erfinden**: Übernachten ja/nein/„nicht öffentlich“ (bei `access=private/no`), Plätze aus
      `capacity`/`beds` und Winterraum nur, wenn als Zahl erfasst. Essen: „ja“ nur bei `food/dinner=yes`, einem
      Restaurant am Objekt oder einem Restaurant im Haus. Eine bewartete Hütte ohne Essens-Tag bekommt „ja, während die
      Hütte bewartet ist“ (so definiert OSM `alpine_hut`). Hotels und Gasthäuser ohne Angabe: „ungeprüft – beim Betrieb
      nachfragen“. Höhe: OSM-`ele`, sonst „ca. … m (Höhe des Wegs daneben)“, wenn das Wegnetz ≤ 60 m entfernt ist.
    - **Zustand am Plantag** („Tag planen“, sonst heute): Ist der Ort laut Öffnungszeiten den ganzen Tag zu, wird das
      Zeichen blass und durchgestrichen. Ohne Angabe oder bei nicht lesbaren Angaben bleibt das normale Zeichen, und
      das Info-Fenster sagt „ungeprüft“. Hüttensaisons ohne Uhrzeit (`Jun-Sep`, `Jun 15-Oct 15`, `May 01-Jul 15 Sa-Su;
      …`) lehnt der gemeinsame Parser bewusst ab. Für die Karte zählen deshalb nur die Tage (`dayOnlyHours` in
      `logic/huts.ts`): „geschlossen – ausserhalb der Saison“ bzw. „offen, Tageszeiten nicht angegeben“. Der gemeinsame
      Parser `openinghours.ts` bleibt unverändert.
    - **Das Haus selbst** ist ab Zoom 14,5 eingefärbt: In 2D ist es eine farbige Fläche, in 3D das ganze Gebäude,
      0,35 m ausserhalb der Grundgebäude-Wände, damit nichts flimmert. Die Zuordnung zum Gebäude der Basiskarte
      (`matchBuilding`): Liegt der Punkt in genau einem Gebäude, gilt dieses. Sonst gilt das nächste Gebäude, wenn
      es höchstens 15 m entfernt ist und jedes andere mindestens 8 m weiter weg liegt. In allen anderen Fällen wird
      nichts eingefärbt (unsicher).
    - **Klick/Tipp**: Ein kurzes Info-Fenster zeigt Art, Name, Typ, Höhe und Betreiber, dazu Übernachten (✓/✕/? und
      Text, Plätze) und Essen. Darunter stehen die Öffnungszeit am Plantag, Website, „Reservieren“
      (`reservation:website`, meist hut-reservation.org = SAC) und OpenStreetMap sowie der Quellenhinweis. Für
      Namen der Hütten und Restaurants an der gewählten Route sorgt weiterhin die Route; das Zeichen lässt dort den
      zweiten Namen weg.
    - **Berge sind massiv**: Hinter dem Relief zeichnet MapLibre die Zeichen nicht (Tiefentest), und Klicks treffen sie
      nicht (`solidReliefQueries`, Nr. 105). Bei einem Schrägblick über Lauterbrunnen in 3D wurde das geprüft: 0 von
      über 100 verdeckten Orten reagierten.
    - Code: `pipeline/huts.py` (+ `pipeline/tests/test_huts.py`), `src/logic/huts.ts`, `src/map/huts.ts`,
      `src/ui/huts.ts`, `src/styles/huts.css`, `tests/huts.test.ts`; kleine Eingriffe in `app.ts`, `layers.ts` (Klick
      gehört der Hütte), `overlays.ts` (Ebenen-IDs, Hilfetext), `tactical.ts` (Legende), `vite.config.ts` (Datei
      kopieren).

**105. Berge sind massiv, Sphäre im Speicher gegen Ruckeln (2026-12-13)**

- **Teil A: Nichts scheint durch Berge.**
  - Zeichen (Symbole, Kreise) blendet MapLibre hinter dem Relief schon aus (Tiefentest im Shader). Bisher trafen
    Klicks und `queryRenderedFeatures` sie aber noch. `solidReliefQueries` (map/occlusion.ts) filtert jetzt
    Punkt- und Kastenabfragen: Ab 12° Neigung mit Gelände fallen Punkt-Features weg, die hinter dem Relief liegen.
    Die Prüfung schickt einen Strahl ins Gelände (`map.unproject`) und vergleicht die waagrechte Distanz von der
    Kamera aus mit 3 % Toleranz. Abfragen über ganze Flächen und solche mit mehr als 300 Treffern bleiben
    ungefiltert.
  - HTML-Marker hinter einem Berg: unsichtbar und nicht klickbar (bisher 20 % sichtbar und klickbar).
    **Ausnahme:** Start und Ziel der gewählten Route bleiben mit 30 % schwach sichtbar, aber nicht klickbar. Man
    soll wissen, wo die Route beginnt. Die Seilbahn-Infoblase bleibt sichtbar, weil man sie selbst geöffnet hat.
    Ihre Führungslinie zur Station fehlt aber, wenn die Station verdeckt ist. Ausserdem wählt die Blase bevorzugt
    eine sichtbare Station.
  - Gipfelkreuze (peakcross.ts) und 3D-Seile (lifts.ts `CableLayer.pick`) lassen sich hinter dem Relief nicht
    mehr anklicken. Gezeichnet wurden sie dort schon vorher nicht (Tiefentest).
- **Teil B: Ursache des Ruckelns.**
  - Gemessen mit WebKit (WPE 2388, NVIDIA, Renderer „Apple GPU“ wie in Jans App) und denselben Kacheln wie in
    der App (tiles.mbtiles nur gelesen, Netz aus einem Zwischenspeicher).
  - Chromium mit derselben GPU läuft flüssig (≤ 1 % der Bilder > 33 ms, obwohl je Schwenk 2'500 Kacheln
    geladen werden). Das Ruckeln entsteht also im WebKit-Webview: Jede neu eintreffende Kachel wird auf dem
    Hauptthread übernommen und hochgeladen.
  - Gegenprobe: Dieselbe Fahrt ein zweites Mal, mit den Kacheln im Speicher, senkt den Anteil der Bilder
    > 33 ms beim Schwenken von 12,1 auf 5,9 %, beim Drehen von 13 auf 1,7 % und beim Kippen von 8,7 auf 1,8 %.
- **Sphäre im Speicher** (`logic/sphere.ts`, rein, getestet; `map/sphere.ts`, MapLibre-Seite).
  - Im Ruhezustand lädt die Karte die Kacheln aller aktiven Quellen vor (Karte, Relief, Höhen, Namen …) und legt
    sie in MapLibres Speicher für Kacheln ausserhalb der Sicht. Kommen sie ins Bild, übernimmt MapLibre sie ohne
    Ladevorgang.
  - Reihenfolge: erst der Ring um die Sicht (¼ und ½ Bild in 8 Richtungen, in 3D auch ±45°), dann in 3D Drehen um
    ±90°, ±135° und 180°, flach bis 80° und steil bis 30°, dann Zoom ±1 und zuletzt Zoom ±2.
  - Während einer Bewegung lädt sie nur in Bewegungsrichtung (0,5 s, 1 s und 2 s voraus), nur schwere Quellen und
    höchstens 2 Kacheln gleichzeitig. So wird der Hauptthread während der Interaktion nicht zugeschüttet.
  - Die Höhenkacheln erhalten ihre Ränder von den Nachbarn (wie bei MapLibre). Ändern sich Daten oder Stil, werden
    angefangene Kacheln verworfen.
  - Leere GeoJSON-Quellen (gewählte Route, Hover, eigene Route … oft 13 Stück) erzeugen keine Kacheln mehr. Das
    waren rund 1'000 leere Kacheln je 3D-Schwenk.
  - Höhen: Detailstufen fürs Gelände `[5, 4]` statt MapLibres Standard. Weiter weg wird gröber gerechnet, dadurch
    sind es weniger Höhenkacheln.
- **Speicherdeckel:** `SPHERE_BYTES = 1,5 GB` für die Sphäre. Der Speicher ausserhalb der Sicht ist auf das
  1,25-Fache davon begrenzt (≈ 1,9 GB) und ersetzt MapLibres Grösse nach Sicht (bisher bis zu 5 GB RSS). Dafür
  werden die Bytes je Kachel geschätzt (`TILE_BYTES`, an der RSS gemessen). Im Browser ohne Tauri gilt 40 % davon.
- **Debug gegenüber Release:** Kachelauslieferung in Rust (Pack lesen, entpacken). Im Dev-Profil laufen die
  Abhängigkeiten (SQLite, flate2) schon mit opt-level 3, die heisse Strecke liegt dort. Gemessen wurden bisher
  0,2–0,4 ms je Kachel (Nr. 91), also kein Engpass gegenüber den Kosten im Webview. Messtest
  `tiles::tests::tile_speed` (`#[ignore]`, 2'000 Kacheln aus Jans Speicher, nur lesend), gemessen 13.12.: Debug
  0,041 ms lesen + 0,133 ms entpacken, Release 0,041 + 0,122 ms je Kachel – praktisch gleich. Der Debug-Build ist
  nicht die Ursache des Ruckelns; Jan nutzt trotzdem den Release-Build.

106. **Seilbahnen geprüft gegen swisstopo und BAV, Skilifte im Ski-Modus** (Jan, 13.12.: „Und dann scheint auch noch
    nicht jede Seilbahn korrekt eingezeichnet zu sein. Das bitte auch nochmal korrigieren.“)
    - **Quellen:** OSM bleibt Grundlage (Nr. 75). Neu zum Abgleich: swissTLM3D „Übrige Bahnen“
      (`TLM_OEV/swissTLM3D_TLM_UEBRIGE_BAHN`, Stand 2026-02, nur diese Shapefile-Teile per HTTP-Range aus dem
      vollen TLM-ZIP, ≈ 0,6 MB, Helfer aus `pipeline/tlmfull.py`) und BAV „Haltestellen des öV“ (DiDok-3, Stand
      08.12.2026, `Betriebspunkt.csv` mit Verkehrsmittel). Wichtigster Befund: swissTLM3D hat je Seilbahn einen
      Punkt pro Station und Stütze, **mit der Höhe am Seil** (Median über Grund: Luftseilbahn 13 m, Gondelbahn
      15 m, Sesselbahn 12 m an Stützen; 5–8 m an Stationen; geprüft gegen swissALTI3D).
    - **Regeln** (`pipeline/lifts.py` `merge_reference`, Geometrie und Abgleich in `pipeline/lifts_ref.py`):
      1. OSM-Seilbahn ↔ TLM-Linie gleich, wenn ≥ 60 % einer Linie ≤ 25 m von der anderen liegen. Liegt die
         OSM-Linie zu ≥ 90 % am TLM-Verlauf und treffen beide Enden ≤ 45 m einen TLM-Punkt, gelten die
         **vermessenen TLM-Stützen** (Lage) und **Seilhöhe über Grund = TLM-Höhe − swisstopo-Höhenmodell**
         (nur 0–200 m; sonst leer). OSM-Enden (Stationen) und Zwischenstationen bleiben. Ein TLM-Punkt, der
         näher an einer anderen OSM-Bahn liegt, gehört zu jener (parallele Bahnen).
      2. Sonst bleibt OSM, die Abweichung steht im Prüfbericht.
      3. Art: OSM bleibt; widerspricht swissTLM3D, zeigt das Info-Fenster „Art laut swisstopo: …“.
      4. Nur Betriebs-/Materialbahn in swissTLM3D und keine Kabinen-/Sesselbahn-Haltestelle (BAV) ≤ 100 m:
         `pub: 0`, Hinweis „Mitfahrt ungeprüft“; nicht in „Bahnen an Start und Ziel“, nicht im Planer.
      5. „Hors service/ausser Betrieb“ im OSM-Namen oder ausser Betrieb laut swissTLM3D ohne BAV-Haltestelle:
         nicht gezeigt. Ausser Betrieb laut swissTLM3D, aber BAV-Haltestelle: gezeigt mit Hinweis (`oos`).
      6. In OSM fehlend: TLM-Bahn in Betrieb, öffentlich, in der Schweiz (FL ausgenommen, OSM-Auszug endet an
         der Grenze), keine OSM-Linie (auch keine stillgelegte) daneben → aus swissTLM3D ergänzt
         (`src: "swisstopo"`). Nicht ergänzt, wenn ein Ende ≤ 100 m an einer neuen OSM-Bahn liegt, die
         swissTLM3D noch nicht kennt (vermutlich ersetzt).
      7. OSM `aerialway=goods`, swissTLM3D Luft-/Gondelbahn **und** BAV-Kabinenbahn-Haltestellen an beiden
         Enden → als Personenbahn gezeigt (Hinweis im Info-Fenster).
      8. Station ohne Namen in OSM: Name der BAV-Haltestelle desselben Verkehrsmittels ≤ 80 m (`ns: "bav"`).
    - **3D:** Seil an den TLM-Stützen auf Relief + Seilhöhe; zusätzlich in der App (`clampToRelief`): zwischen
      den Stützen alle 25 m Relief abfragen; läge das gerade Seil darunter, wird es 1 m über dem Relief
      gezeichnet – der tiefste Ort, an dem ein echtes Seil sein kann (nichts Höheres erfunden). Wirkt v. a.
      bei Bahnen ohne TLM (neu oder ausserhalb CH).
    - **Skilifte (Entscheid):** `drag_lift/t-bar/j-bar/platter/rope_tow/magic_carpet` aus OSM (1'155) plus
      5 aus swissTLM3D, **nur mit der Ebene „Pisten und Skigebiete“** (Ski-Modus) sichtbar, ab Zoom 12, als feine
      punktierte Linie am Boden (auch in 3D: man fährt am Boden), Stationen und Klick nur dann. Begründung: die
      Daten sind gut (775 von 1'155 auch in swissTLM3D), im Sommer stören sie und führen nicht weiter. Skilifte
      nie als Bahn an einer Route oder im Planer; Info-Fenster ohne Fahrplanabfrage („Betrieb ungeprüft“).
    - **Ergebnis:** 2'153 Bahnen (vorher 994): 834 Seilbahnen, davon 807 mit vermessenen Stützen/Seilhöhen
      (216 mit mehr Stützen als OSM), 130 Standseil-, 30 Zahnradbahnen, 1'160 Skilifte. Seil unter dem
      Gelände (gegen swissALTI3D, > 3 m): **vorher 307 von 834 Seilbahnen (23,7 km), nachher 15 (1,1 km)** in den
      Daten, die restlichen fängt die App ab.
    - **Tests:** pytest (Abgleich, Stützen aus TLM, unplausible Höhe verworfen, Art/öffentlich/stillgelegt,
      Ergänzen nur ohne OSM-Gegenstück, ersetzt, Materialbahn+BAV, BAV-Name, Landesgrenze, Prüfwerte der echten
      Datei); Vitest (`clampToRelief`, Skilifte nicht an Routen, Hinweise, echte Datei: Höhen 0–200 m).
      Browser (Chromium, Port 5182): 6 Vorher/Nachher-Paare, Info-Fenster Skilift und Seilbahn.
      **Nicht geprüft:** Desktop-App (Tauri), Dunkelmodus, Darstellung auf Luftbild.

**108. Wege-Engine: swissTLM3D und OSM verschmolzen, Luftbild-Pilot verworfen, Einstufung je Abschnitt als Schätzung (2026-12-13)**

Jan wollte alle Wege in den Bergen, die Menschen schon gegangen sind, anders gefärbt als signalisierte Wege,
dazu Untergrund, Steilheit, Höhe und eine T-Schätzung. Umgesetzt in drei Stufen. Jede Stufe wurde gemessen.

*Stufe 1 – Vektorquellen verschmolzen (umgesetzt, in der App).*
- Quelle: das vollständige swissTLM3D (STAC `ch.swisstopo.swisstlm3d`, Item `swisstlm3d_2026-02`, Stand
  24.02.2026). Gebraucht werden nur `TLM_STRASSE` und `TLM_BODENBEDECKUNG_OST/WEST`. Sie werden per HTTP-Range
  direkt aus dem 3,6-GB-ZIP gelesen: 28 Anfragen, 1,56 GB, CRC je Datei geprüft (`pipeline/tlmfull.py`, eigener
  Shapefile/dBASE-Leser, kein GDAL).
- Begehbar und nicht signalisiert sind: 1m Weg, 2m Weg, 1m/2m Wegfragment, Markierte Spur, Klettersteig. Linien
  mit einem `wanderwege`-Wert sind signalisiert und werden übersprungen. „Route ohne Weg“ gibt es im Stand
  2026-02 in `TLM_STRASSE` nicht.
- Abgleich mit OSM über Puffermasken auf einem 5-m-Raster je 10-km-Block (`pipeline/wayengine.py`):
  - Ein OSM-Punkt gilt als „auch in swissTLM3D“, wenn ≤ 15 m daneben eine TLM-Linie liegt.
  - Eine TLM-Linie ist „nur swissTLM3D“, wenn > 15 m daneben keine OSM-Linie und > 12 m daneben kein
    signalisierter Weg liegt. Fast parallele Linien (≤ 25 m) werden verworfen.
  - Läufe unter 30 m werden geglättet, Stücke unter 15 m entfallen.
- Herkunft je Abschnitt steht im Wegnetz-Graph: Kind-Byte, Bits 5–6, 0 = signalisiert, 1 = nur OSM,
  2 = nur swissTLM3D, 3 = beide. Ältere Clients maskieren diese Bits weg. TLM-only-Stücke werden wie
  OSM-Stücke an das Netz geknüpft. Was danach ohne Anschluss bleibt, entfällt wie bisher.
- Karte: eigene Ebene `wayengine` ab z12. Farben: nur OSM petrol `#1d7a70`, nur swissTLM3D pflaume `#8e3f7f`.
  „OSM und swissTLM3D“ bleibt bei der bisherigen grau gestrichelten Darstellung. Ein Klick zeigt Herkunft,
  Wegart, Belag, SAC, Sichtbarkeit, Einstufung und Planer-Status. Die Legende hat zwei neue Einträge.
- Planer: alle drei Herkünfte wie Kategorie 3 „nicht signalisiert“, mit der bestehenden Warnung. Neuer
  Schalter unter Vorlieben: „Nicht signalisierte Wege im Planer“, Standard ein. Ist er aus, rasten Punkte nur
  noch am signalisierten Netz ein, und unsignierte Kanten sind gesperrt (Kosten unendlich).

*Stufe 2 – Luftbild-Pilot (gemessen, NICHT übernommen).*
- Region: Glaubenbielen/Schafnase, LV95 2647500–2654500 / 1181300–1188300, 49 km².
- Daten: SWISSIMAGE z18 (4 624 Kacheln) und swissALTI3D 2 m (64 Kacheln).
- Verfahren (`pipeline/aerialpaths.py`): klassische Bildverarbeitung, keine Modelle, keine GPU.
  - helle schmale Linien (DoG), gerichtet gemittelt über 13 m in 12 Richtungen
  - Schatten- und Waldweide-Maske, Ausdünnung, Hysterese
  - Plausibilität: Bodenbedeckung, Steilheit aus swissALTI3D, Form
- Prüfung: Die Schwellen wurden nur auf der Westhälfte gewählt. Gemessen wurde auf der unabhängigen Osthälfte:
  bekannte Wege verborgen und wiedergefunden.
- Ergebnis: Die beste Schwelle (12/7) findet im Osten 34,8 % der bekannten Pfade im offenen Gelände wieder,
  hat aber 15,9 Fehlalarme je km². Zulässig waren ≤ 0,5 je km² bei ≥ 50 % Trefferquote. Die lockerste Schwelle
  findet 48 %, mit 69 Fehlalarmen je km².
- Durchsicht von Stichproben: Die Fehlalarme sind Felsbänder, Bachufer, Waldränder, Feldgrenzen und
  Geröllrinnen. Nur vereinzelt ist eine echte, nicht erfasste Spur dabei.
- Entscheid: nicht in die App. Code, Messung und Prüfbilder bleiben für einen späteren Versuch (z. B. mit
  mehreren Luftbild-Jahrgängen oder Höhenmodell-Rinnen).

*Stufe 3 – Einstufung je Abschnitt (umgesetzt, in der App, immer „Schätzung“).*
- `pipeline/wayclass.py`, Ausgabe `data/wayclass/`. Jede unsignierte Kante über 900 m ü. M. wird in
  Abschnitte von höchstens 250 m geteilt. Je Abschnitt:
  - Untergrund-Anteile Fels / Geröll / Wiese / Wald / Gletscher / nass aus der swissTLM3D-Bodenbedeckung
    („locker“ zählt halb)
  - Hangneigung, Querneigung (Ausgesetztheit), Weg-Steigung, Höhe
  - Gelände aus swissALTI3D 2 m im Pilotgebiet, sonst Mapzen z13. Die App nennt die Quelle („grob“).
- T1–T6 nach offen gelegten Regeln: Neigung, Querneigung, Steigung, Fels-, Geröll- und Eisanteil, Höhe.
  Fahrwege höchstens T2, ausser bei Eis oder Fels. Gründe als Bits, Sicherheit „niedrig“ oder „mittel“.
- OSM `sac_scale` hat Vorrang und wird als „laut OpenStreetMap (gilt)“ angezeigt.
- Ohne Daten steht „ungeprüft“.

Lizenzen: swisstopo OGD, OSM ODbL. Keine Heatmaps (Strava, Komoot). Quellen in DATA_SOURCES.md, Abschnitt
„Wege-Engine (DECISIONS Nr. 108)“.

104. **Gipfelbuch: eigene Seite mit Berglinie** (Wunsch Jan, 2026-12-13: „eine separate Webseite …, wo die
     erklommenen Gipfel eingetragen werden … mit so einer Art Berglinie, wie hoch man war … und wann man da war“).
     - **Eigene Seite** `gipfelbuch.html` als zweiter Vite-Einstieg (`build.rollupOptions.input`: main + gipfelbuch),
       Code in `src/gipfelbuch/`. Erreichbar über „Meine Daten → Gipfelbuch“ (normaler Link im Menü) und den Knopf
       „Gipfelbuch öffnen“ im Eintragsfenster; zurück mit „Zur Karte“ (`./index.html`). Gleiches Fenster, gleicher
       Ursprung: läuft im Browser, mit `base: "./"` von jedem Unterpfad und in der Tauri-App (kein neues Fenster,
       keine neue Berechtigung, CSP unverändert, da nur bekannte swisstopo-Hosts). Der Service Worker
       (`public/sw.js`) braucht keine Änderung: `gipfelbuch.html` und `data/…` laufen über „Netz zuerst, sonst
       Kopie“, die Assets über den Cache.
     - **Gipfeldaten**: `data/summitpaths.json` (9'845 Gipfel aus swissNAMES3D, alle mit Höhe und Lage, schon in
       der App und im Build). Gewählt statt `trailgraph/targets.json.gz` (gzip, mehrsprachige Doppelnamen wie
       „Mont Cervin / Monte Cervino / Matterhorn“). Gleichnamige Gipfel werden durch Typ und die nächste Station
       aus `data/places.json` (≤ 15 km) unterschieden. Suche ohne Akzente und Gross-/Kleinschreibung: ganzer Name,
       dann Anfang, dann Wortanfang, dann irgendwo; innerhalb höher zuerst.
     - **Aus der Karte**: Knopf „Im Gipfelbuch eintragen“ im Gipfelnamen-Fenster (`map/peakcross.ts`) und im
       Rundblick-Fenster nach Klick aufs Kreuz (`map/lookaround.ts`, nur bei Gipfeln mit Namen). Name und Höhe
       kommen dann aus der swisstopo-Basiskarte (Quelle „swisstopo (Basiskarte)“). Das Eintragsfenster wird erst
       beim Klick geladen. Im Rundblick bekommt ein offenes Dialogfenster seine Tasten selbst (Esc schliesst nur
       den Dialog).
     - **Eintrag**: Gipfel, Datum (Standard heute, nicht in der Zukunft), optional Begleitung (120 Zeichen) und
       Notiz (500). Nicht gefunden → eigener Eintrag **ohne Höhe** („Höhe ungeprüft“); Höhen werden nie geschätzt
       oder von Hand eingegeben. Derselbe Gipfel am selben Tag wird nicht doppelt angenommen.
     - **Speicher**: nur lokal, `localStorage` `wr.summits.v1` = `{version: 1, entries: [...]}`. In der
       Desktop-App spiegelt der bestehende Einstellungs-Spiegel (`platform/user.ts`, alle `wr.*`-Schlüssel) das
       Buch in `user.db`; nach jeder Änderung wird sofort gespiegelt (`syncSettings`), die Gipfelbuch-Seite
       bootet dafür `bootUserData`. Höchstens 500 Einträge (bleibt unter der Spiegelgrenze von 200'000 Zeichen).
       Kein Backend, kein Tracking.
     - **Export/Import**: eigene Datei `gipfelbuch-JJJJ-MM-TT.json` (`{app, kind: "gipfelbuch", version: 1,
       exported, entries}`); Import nimmt auch die volle „Meine Daten“-Datei. „Meine Daten → Exportieren (JSON)“
       enthält das Buch neu als optionales Feld `summits` (Version bleibt 2, ältere App-Versionen ignorieren es);
       „Importieren“ fügt die Gipfel hinzu. Zusammenführen: gleiche ID → Datei gewinnt; gleicher Gipfel am selben
       Tag unter anderer ID → einmal behalten. Strenge Prüfung, deutsche Fehlermeldungen.
     - **Berglinie** (SVG, `gipfelbuch/ridge.ts` reine Geometrie, `chart.ts` Zeichnung): jede Spitze ein
       bestiegener Gipfel, x = Datum, y = Höhe (massstäblich, Höhenlinien alle 500 bzw. 1000 m). Zu nahe Gipfel
       werden auf mindestens 46 px auseinandergeschoben; die Zeitachse folgt derselben monotonen Abbildung.
       Beschriftung wie auf einer Panoramatafel: Name, Höhe, Datum in bis zu drei Zeilen über der Kette, mit
       gepunkteter Linie zur Spitze; passt ein Name nirgends hin, erscheint er bei Hover/Fokus. Sättel, Vorberge
       und zwei Ketten dahinter sind aus den Höhen und Abständen gezeichnet, **nicht gemessen** (steht unter der
       Grafik); Schneekappe ab 3000 m. Gipfel ohne geprüfte Höhe: Ring auf der Zeitachse. Viele Gipfel auf
       schmalem Bildschirm: Grafik wird breiter und scrollt seitlich (neueste rechts sichtbar).
     - **Seite**: Titel mit Satz („13 Gipfel seit Juli 2024. Zuletzt: …“), drei Kennzahlen (Anzahl, höchster
       Gipfel, Summe der Gipfelhöhen – ausdrücklich „keine Aufstiegsmeter“; Gipfel ohne Höhe nicht mitgezählt),
       Jahresfilter, Liste nach Jahr, Detail (Datum, Begleitung, Notiz, Lage, Quelle; „Auf Karte zeigen“,
       „Bearbeiten“, „Löschen“), kleine MapLibre-Karte mit derselben Grundkarte wie die App (`createStyle` +
       `applyMapLook`, flach, Strg+Mausrad), Fuss mit Quellen (swissNAMES3D © swisstopo, Karte, Relief, OSM für
       Stationen), „Ohne Gewähr“ und „Über diese App, Quellen und Lizenzen“ (derselbe Dialog wie in der App).
       Tastatur: Pfeile zwischen den Gipfeln der Berglinie, Enter wählt; sichtbarer Fokus; eine einzige
       Einblend-Animation (Kette rollt von links auf), aus bei `prefers-reduced-motion`. Deep Links `#e=<id>`,
       `#neu`. Gestaltung: App-Tokens; die Berglinie bekommt eine eigene ruhige Palette (schieferblaue Ketten aus
       den SAC-Tönen, heller Morgenhimmel, Orange nur für die Gipfelmarken), hell und dunkel.
     - Nicht umgesetzt (TODO): gelaufene Wanderrouten ins Gipfelbuch.

**107. Wandersimulator: Route ablaufen und Figur absetzen (2026-12-13)**

Wunsch Jan, 2026-12-13: „Wenn ich eine Route geplant habe, dann möchte ich in der Lage sein, zum Beispiel von
unten nach oben, dass das einmal abgelaufen wird, automatisch … Und ich möchte, wie bei Google Maps, so ein
Männchen an die Position droppen, dass ich da hingehen kann, mich umschauen kann und mit Tastenbewegung … herumlaufe.
Ich möchte einfach sehen, wie ist das Gefühl.“

- **Route ablaufen** (Knopf „Ablaufen“ in der Routenkarte des Katalogs und bei der eigenen Route neben „GPX“ und
  „Aufs Handy“).
  - Die Kamera fliegt zum Start und geht dann auf **Augenhöhe (1,7 m über dem gezeichneten Gelände,
    `queryTerrainElevation`, die Überhöhung ist damit enthalten)**. Danach läuft die Route von selbst ab.
  - Der Track wird alle 5 m neu abgetastet (Knicke bleiben erhalten). Jeder Schritt bekommt seine Gehzeit nach
    der Schweizer Gehzeitformel (dieselbe Formel wie in `hikingtime.ts`, 50-m-Stücke). **1× ist damit
    Gehtempo**, bergauf wird es von selbst langsamer. Wählbare Tempi: 1×, 2×, 5×, 10×, 20× (Start), 50×, 100×
    und 200×.
  - **Blickrichtung:** Die Kamera schaut auf den Mittelwert von 8 Punkten auf den nächsten 35 bis 400 m (je
    schneller, desto weiter). Eine Kurve dreht den Blick dadurch über diese Strecke, nie auf einmal. Danach wird
    die Richtung zeitlich geglättet (τ 0,45 s, ab 50× 0,25 s) und höchstens 90° je Sekunde gedreht. Im Test
    dreht ein rechter Winkel den Blick um höchstens 6° je Meter.
  - **Neigung:** 83° (MapLibre, 90° = waagrecht), dazu ± die Hälfte des Wegwinkels: bergauf etwas höher,
    bergab etwas tiefer. Die Werte liegen zwischen 70° und 84° und werden geglättet (τ 0,8 s).
  - **Bedienung:** Start/Pause, Tempo-Liste, Fortschrittsleiste (Springen), „Richtung umkehren“ (Start → Ziel
    bzw. Ziel → Start; die Gehzeit wird für die Gegenrichtung neu gerechnet). Esc oder ✕ beendet. Tasten:
    Leertaste = Start/Pause, ←/→ = ±2 % springen, ↑/↓ = Tempo, R = Richtung. Mit der Maus ziehen = umsehen,
    nach 2,5 s ohne Ziehen dreht der Blick zum Weg zurück. Mausrad = Bildwinkel.
  - **Unterwegs eingeblendet** (Leiste unten): Höhe (Höhe des Tracks), Steigung (± 25 m), verbleibende
    Distanz und Gehzeit sowie der nächste Wegpunkt mit Abstand. Wegpunkte sind Hütte, Einkehr, Gipfel,
    Aussicht, Bahnhof und Haltestelle aus den POIs der Route, dazu das Ziel. Bei eigenen Routen sind es B und
    C. Nur der Name des Wegpunkts steht in einer Live-Region, die Meter nicht (Screenreader).
  - Seilbahnen in eigenen Routen (zwischen zwei Gehstücken, `walkRanges`) werden übersprungen. Getrennte Stücke
    eines MultiLineString-Tracks ebenso.
- **Figur absetzen** (wie Street View): Die Figur steht oben rechts unter Kompass und „Schweiz“.
  - Man zieht sie auf die Karte. Ein Klick oder Enter stellt sie in die Kartenmitte. Im Rechtsklick-Menü gibt
    es zusätzlich „Hier hinstellen“.
  - Danach steht man in Ich-Perspektive auf Augenhöhe. Maus ziehen = umsehen, W/A/S/D bzw. ↑/↓ = laufen,
    ←/→ (oder Q/E) = drehen, Shift = 3× schneller, Mausrad = Bildwinkel. Die Tasten gelten nach Lage (`code`),
    also gleich auf QWERTZ und QWERTY.
  - Das Tempo folgt der Gehzeitformel am Hang in Laufrichtung (Probe 3 m voraus): flach 4,2 km/h, bergauf und
    steil bergab langsamer, rückwärts ×0,6, seitwärts ×0,8. Ab einer Steigung von 120 % (≈ 50°) heisst es
    „Zu steil – hier geht es nicht weiter.“ Die Figur kollidiert nur mit dem Gelände.
  - Esc oder „Zurück zur Karte“ beendet.
- **Wiederverwendet** (nicht doppelt gebaut):
  - Aus dem Rundblick (Nr. 102, `map/lookaround.ts`): `standAt` (Bildmitte ≈ 8 km voraus), `saveView` /
    `restoreView` (exakte Rückkehr zur Ansicht davor, auch 3D aus/an), `cameraNow`, `waitIdle`, neu
    `showPeakNames` (Gipfelnamen ringsum, aus dem Rundblick herausgelöst).
  - Neu `enterEyeLevel`: Der Simulator gilt als „stehend“, also Kreuze und Namen bis 15 km, Kartenklicks
    gesperrt, der beendende Klick wirkt nicht auf die Karte.
  - Ziehen und Bildwinkel wie im Rundblick (`wheelFov`).
- **Was auf Augenhöhe stört, ist während des Simulators aus**:
  - Kreise, die flach auf dem Boden liegen und mehrere Meter breit wirken, sind ausgeblendet (POIs der Route,
    Stunden-Marken, Startpunkte).
  - Ebenfalls aus: andere Routen, der breite Saum der gewählten Route, HTML-Marker (Start/Ziel-Nadeln), Legende,
    Höhenprofil-Dock und Kartenknöpfe.
  - Alle übrigen Kreis-Ebenen behalten ihre Bildschirmgrösse (`circle-pitch-scale: viewport`).
  - Die gewählte Route bleibt als Linie am Boden. Nach dem Ende ist alles wie vorher.
- **Vorladen entlang des Tracks** (`map/sphere.ts` `sphereAlong`, `logic/sphere.ts` `alongTiles`):
  - Alle 0,5 s plant der Simulator 5 Ansichten voraus: dort, wo die Kamera in 1, 2,5, 5, 9 und 15 s sein wird
    (mindestens 40 bis 600 m entlang des Tracks), mit derselben Blickrichtung und Neigung, wie sie dann gelten.
  - Die Kacheln dieser Ansichten (alle Quellen ausser den kleinen GeoJSON) kommen zuerst in MapLibres Speicher.
    Die Planung nach der Bewegung der Kamera pausiert dabei.
  - Das Kameramodell der Sphäre (`logic/ahead.ts`) kennt dafür jetzt einen eigenen Bildwinkel (`fov`,
    Simulator 50° statt 36,87°).
- **Verdeckung (Nr. 105):** Es gilt alles unverändert. Klicks sind während des Simulators ohnehin gesperrt, und
  Marker sind aus.
- **Messung** (Chromium, GPU RTX 5060 Ti, 1600 × 1000, Schwarzsee – Kaiseregg, je 20 s Ablaufen, Kacheln aus
  dem HTTP-Speicher nach einem Aufwärmlauf): siehe (e). Kurz: Mit dem Vorladen entlang des Tracks lädt die Karte
  30–40 % weniger Kacheln selbst als mit der Sphäre allein, die langsamen Bilder werden dadurch aber nicht
  seltener (2 Ladevorgänge gleichzeitig, 6 brachten nichts). Etwa 30 %
  der Bilder brauchen > 33 ms, ob mit oder ohne Vorladen und auch ganz ohne Sphäre. Der Blick zum Horizont
  (Kacheln bis weit hinaus) begrenzt hier das Zeichnen, nicht das Laden.
- Code: `src/logic/simulator.ts` (rein, Tests `tests/simulator.test.ts`), `src/map/simulator.ts`,
  `src/ui/simulator.ts`, `src/styles/simulator.css`. Kleine Eingriffe: `map/lookaround.ts` (Exporte,
  `showPeakNames`, `enterEyeLevel`), `map/sphere.ts` (`sphereAlong`), `logic/sphere.ts` (`alongTiles`),
  `logic/ahead.ts` (`fov`), `ui/detail.ts` (Knopf), `ownroute/ui.ts` (Knopf, Rechtsklick „Hier hinstellen“),
  `app.ts` (Einbindung).

109. **Schlussprüfung der Berechnungen: Auf-/Abstieg und Gehzeit neu geregelt, Brücken/Tunnel, GPX** (Jan, 13.12.:
     „Berechnungen prüfen … Wegzeit … Höhenmeter … GPX downloadbar“). Ersetzt die Glättungs-/Schwellenregel von
     Nr. 21 und die 50-m-Abschnitte von Nr. 22.
    - **Gehzeit-Formel geprüft:** Koeffizienten wie swisstopo/SchweizMobil (web-mapviewer `hikingTime`); das Vorzeichen
      des s¹⁵-Glieds (−1,4026e-6) ist richtig – nur so treffen Polynom und lineare Äste bei ±40 % zusammen (66,8 vs
      68 min/km bzw. 36,4 vs 36). Gegen das Zeitberechnungsdiagramm im Handbuch Signalisation Wanderwege (ASTRA/SAW
      2013, Anhang S. 66, © 1986 Schweizer Wanderwege) geprüft: 1000 m mit +100 m → 20 min, 1400 m eben → 20 min.
      Katalog (pipeline/duration.py) und Planer/Frontend (src/logic/hikingtime.ts) haben dieselben Koeffizienten.
      Die „SN 640 829a“ regelt Signale, nicht die Zeitformel; massgeblich ist §3.1.2 des Handbuchs (4,2 km/h,
      einheitliche Formel der Schweizer Wanderwege, ohne Pausen, > 40 % Neigung nach Erfahrung).
    - **Befund:** Gegen die Betreiberangaben an den OSM-Relationen (meist SchweizMobil; 406 Routen mit Aufstieg,
      400 mit Abstieg, 186 mit Gehzeit) lagen wir systematisch zu tief: Aufstieg Median −97 m (−15 %), nur 29 %
      innerhalb ±10 %; Gehzeit Median −7 %. Ursache: gleitender Mittelwert ±20 m **und** 5-m-Hysterese schlucken echte
      Auf und Ab; die geglätteten Höhen machen auch die Steigungen für die Gehzeit flacher. Varianten an allen 400
      Routen gemessen (Schwelle 0–20 m, Glättung 3/5/11 Punkte, Median-Filter, Abstand 10–100 m).
    - **Neue Regel (Katalog und eigener Planer gleich):**
      - Höhen: swisstopo-Profil (COMB = swissALTI3D/DHM25) alle 10 m wie bisher, **ungeglättet**.
      - **Brücken und Tunnel** (OSM `highway` mit `bridge`/`tunnel` ≠ no, 78'383 Wege, `pipeline/structures.py`,
        Cache `structures_<md5>_….json.gz`): Profilpunkte ≤ 3 m von so einem Weg werden durch die Gerade zwischen
        den Nachbarpunkten ersetzt (das Geländemodell kennt weder Brücken noch Tunnel). Betrifft 838 Routen, meist
        wenige Meter; gross bei Galerien/Tunneln: Märjelensee (Tälli-Tunnel) 752 → 308 m, Weg der Schweiz
        Bauen–Flüelen 378 → 76 m (Betreiber 80 m), Seelisberg–Erstfeld 539 → 283 m, Ponte tibetano Monte Carasso
        761 → 664 m (Betreiber 700 m).
      - **Auf-/Abstieg:** Höhen alle **20 m** (jeder zweite Punkt), **jede** Höhenänderung gezählt (keine Schwelle).
        Folge: Aufstieg − Abstieg = Höhe Ziel − Höhe Start exakt, Rundwege Auf = Ab.
      - **Gehzeit:** Formel auf Abschnitten von **20 m** derselben Höhen (vorher 50 m auf geglätteten Höhen).
      - Höchster/tiefster Punkt aus denselben 20-m-Punkten; das gespeicherte Profil (Diagramm, Stundenmarken, GPX-Höhen)
        sind genau diese Punkte (vorher höchstens 400 geglättete Punkte) → Diagramm, GPX und Kennzahlen stimmen
        überein. Tracks dadurch 39 → 43 MB.
      - Swisstopo-Höhen des Planers (swissTLM3D-3D-Linien) ebenso: ungeglättet, 20 m, alles gezählt
        (`src/ownroute/stats.ts`, `pipeline/trailgraph.py`). Beispiel First → Faulhorn: 5,7 km, 2 h 10 min, 569 m
        (vorher 2 h 05 min, 535 m; Wegweiser ≈ 2 h 30 min, ≈ 600 m).
    - **Ergebnis gegen Betreiber:** Aufstieg Median −16 m (−2,7 %), 71 % innerhalb ±10 % (vorher 29 %); Abstieg
      −19 m (−3,2 %), 68 % (vorher 22 %); Gehzeit Median −2,7 %, 74 % innerhalb ±10 % (vorher 60 %). Über alle
      998 Routen: Aufstieg +68 m (Median), Gehzeit +7 min (Median). Folge: „familientauglich (Schätzung)“ bei 21
      Routen geändert, Saison bei 1. Der Auswahl-Score (`catalog.score_route`) wurde nicht neu gerechnet (Auswahl
      unverändert). Bekannt: Eiger Trail jetzt 132/824 m statt 88/779 m (Jungfraubahnen nennen ≈ 90/780 m) – die
      neue Regel zählt dort kleine Wellen mit; über alle Vergleichsrouten ist sie klar näher.
    - **Neu rechnen ohne ganzen Build:** `python -m pipeline.figures` (offline, aus dem HTTP-Cache; Profil je Route über
      Anfangs-/Endpunkt gefunden, 998/998 eindeutig; idempotent). Der normale Build nutzt dieselbe Funktion
      (`routes.route_figures`).
    - **Abweichung zur Betreiberangabe als Hinweis, nicht als Korrektur:** Distanz > ±15 % oder (bei passender
      Distanz) Auf+Ab > ±30 % → Hinweis in `checks` („Abweichung zur Betreiberangabe … ungeprüft, welcher Wert
      stimmt“), 59 Routen. Hauptursache Distanz: Track nur Teil der Route (Schweizer OSM-Auszug endet an der Grenze,
      z. B. Ostweg 21 von 245 km; Relation unvollständig; anderer Verlauf).
    - **Distanz:** geodätisch aus dem vollen Track (unverändert, geprüft): Profil-Länge = Distanz (Median 0,0 %),
      gespeicherte vereinfachte Linie im Mittel 0,6 % kürzer (Douglas–Peucker 3 m, erwartbar). Lücken in
      MultiLineStrings (63 Routen > 50 m) zählen nicht zur Distanz.
    - **Anzeige:** `fmtDuration` rundet jetzt wie Wegweiser inkl. Regel ab 3 h (x h 05 / x h 55 → volle Stunde),
      wie `pipeline/duration.signpost_minutes`. Zahlen über `fmtM`/`fmtKm`/`fmtInt` mit Schweizer Apostroph
      (`1'234 m`; ICU-Varianten mit ’ werden vereinheitlicht). Detail: Hinweis „swisstopo-Höhenmodell, alle 20 m“
      beim Aufstieg. Liste, Detail, Vergleich, Quellen, eigener Planer nutzen dieselben Formatierer.
    - **GPX (Katalog und eigene Route):** GPX 1.1, gegen das XSD von topografix.com validiert (1000/1000 gültig).
      Metadaten mit Kennzahlen, Lizenz (OSM ODbL bzw. swisstopo OGD + OSM) und „ohne Gewähr“; Wegpunkte Start, Ziel
      bzw. Umkehrpunkt mit Höhe, benannte Hütten am Weg, Bahn-/Bergbahnstationen nur ≤ 0,5 km von Start/Ziel
      (vorher keine); `trk/desc` mit Kennzahlen; alle Trackpunkte mit `<ele>`. Mehrteilige Tracks: Höhen entlang des
      ganzen Profils (vorher nächster Profilpunkt), Punkte in Lücken entfallen → GPX-Aufstieg = Routen-Aufstieg
      (±5 % bei allen bis auf höchstens 3 Routen). Eigene Route: je Fussstück ein `trkseg`, Bahnstationen als
      Wegpunkte „Bahn n: einsteigen/aussteigen“, Kennzahlen nur zu Fuss. `'` wird nicht mehr als `&apos;`
      geschrieben. Punktdichte: Median 849, max. 3'229 Trackpunkte (Garmin-Grenze 10'000) – keine vereinfachte
      Variante nötig. Dateinamen ASCII (`ß` → `ss`, Umlaute ohne Punkte).
    - **Tests:** pytest `test_figures.py` (Polynom-Stetigkeit, Diagramm-Werte, 20-m-Regel, Brücken/Tunnel, Payload,
      Hin und zurück, alle Routen: Kennzahlen aus dem gespeicherten Profil reproduzierbar, Auf − Ab = Höhendifferenz,
      höchster Punkt auf dem Profil, Betreiber-Hinweise); Vitest `berechnung.test.ts` (Formel, Rundung, Schreibweise,
      GPX-Reihenfolge nach XSD, Wegpunkte, Bahn-trkseg, Dateinamen), `gpx-real.test.ts` auf ±5 % verschärft.

111. **Routenansicht vollständig: Grat, Weg- und Steigungsband, Pausen, Simulator-Profil, Unterwegs wie die Karte,
     Parkplatz und Gipfelkreuz nur aus OSM** (Jan, 13.12.: „Ich möchte nur sehen, wo die Route ist, wie die Höhen und
     so weiter. Alle Informationen zur Route.“)
    - **Gratabschnitte im Höhenprofil** (`ridge.segments_km`, Nr. 99): leichte graublaue Tönung hinter dem Profil,
      „Grat“ klein über dem längsten Stück, in der Legende und im Tooltip („auf dem Grat“), im Screenreader-Text
      die Abschnitte. Hin und zurück: auf dem Rückweg gespiegelt. Nur Katalog (eigene Routen haben keinen Gratanteil).
    - **Zwei Bänder unter dem Höhenprofil** (Katalog und Planer, auch gespeicherte eigene Routen), je 6 px, mit
      Beschriftung links und einer Legende nur der vorkommenden Klassen:
      - **Weg:** Punkte der Route etwa alle 25 m (höchstens 2'500) werden im Planer-Worker dem Wegnetz zugeordnet
        (nächste Kante ≤ 20 m, die vorige Kante bleibt, solange sie ≤ 5 m entfernt ist – kein Springen zwischen
        parallelen Wegen). Daraus Wegart/Belag des Graphen (Format 2: swissTLM3D `objektart`/`belagsart`, auf nicht
        signalisierten Wegen OSM). Klassen: Pfad, Wegspur, Fahrweg/Naturstrasse, Hartbelag, Strasse (Belag
        ungeprüft), Platz/Verbindung, dazu aus der Wege-Engine (Nr. 108, nur nicht signalisierte Kanten über 900 m)
        **Fels/Geröll** bzw. **Gletscher/Firn**, wenn ≥ 50 % der Bodenbedeckung des Abschnitts – als „Schätzung“
        beschriftet. Keine eigene T-Schätzung. Ohne Zuordnung: „ungeprüft“ (blass). Stücke unter 40 m (Kreuzung,
        Brücke) nehmen den Wert des längeren Nachbarn.
      - **Steigung:** Klasse je ≈ 100-m-Fenster aus dem Höhenprofil der Route selbst (dieselben Höhen wie die
        Kennzahlen), Klassen wie im Planer (flach < 5 %, mässig 5–15 %, steil 15–25 %, sehr steil 25–40 %,
        extrem ≥ 40 %), lila Rampe wie Karte/Planer. 50-m-Fenster flimmerten im kleinen Diagramm (geprüft).
      - Tooltip und `aria-valuetext` nennen an der Position Höhe, km, Grat, Wegklasse, Steigung.
      - Quellenzeile unter der Legende: „Grat: swisstopo-Höhenmodell · Weg: swissTLM3D (© swisstopo) und
        OpenStreetMap[, Fels/Geröll/Gletscher: Schätzung aus der Bodenbedeckung] · Steigung je ≈ 100 m aus dem
        Höhenprofil“.
    - **Pausen im Tagesplan der eigenen Route** („Ganzer Tag mit Anreise“, vorher „Ohne Pausen gerechnet“):
      Schalter „Pausen einplanen (Schätzung)“, Standard an, gespeichert (`wr.ownday.breaks.v1`). Regel = die des
      Katalog-Tagesplaners (`planBreaks`, Nr. 63): ab 2½ h Mittag 45 min an Hütte/Restaurant nahe Halbzeit
      (20–85 %), sonst 30 min Picknick; kurze Pausen 15 min. Orte: `data/huts.json` (dieselben wie auf der Karte)
      ≤ 250 m vom Weg, ohne unbewartete Hütten und private. Die Pausen teilen die Gehstrecke („Zu Fuss bis …“),
      jede Pause heisst „… (Schätzung): Ort“ mit km, Art und Abstand zum Weg; Kennzahl „Pausen … (Schätzung)“,
      Hinweis mit der Regel. Gehzeit bleibt ohne Pausen.
    - **Simulator:** kleines Höhenprofil (40 px) in der Simulator-Leiste unter den Knöpfen – das grosse Profil ist
      beim Ablaufen ausgeblendet (Dock) bzw. auf dem Handy nicht sichtbar. Gegangenes Stück dunkler, Strich an der
      Position, höchste/tiefste Höhe rechts, Klick springt dorthin. Nach „Richtung umkehren“ gespiegelt. Kein
      zweites Bedienelement für Tastatur: Pfeiltasten und Schieber bleiben (das Profil ist `aria-hidden`).
    - **„Unterwegs“ mit den Kategorien der Karte** (Nr. 103): Hütten und Restaurants der Route werden über die
      OSM-ID dem Eintrag in `data/huts.json` zugeordnet und in „Übernachten und Essen“, „Nur Essen“,
      „Unbewartet (Biwak, Schutzhütte)“ mit denselben Zeichen gruppiert, je mit den Zeilen „Übernachten“ und „Essen“
      (✓/✕/? wie im Karten-Infofenster). Ohne Eintrag: Restaurant/Café → „Nur Essen“, Übernachten „ungeprüft“;
      Hütte → „Hütte, Art ungeprüft“. Zuordnung über alle 998 Routen: Restaurants 10'466 Nur Essen, 786
      Übernachten und Essen, 1'893 ohne Eintrag (> 150 m vom Wanderwegnetz, daher nicht in huts.json); Hütten
      387 Übernachten und Essen, 85 unbewartet, 6 ohne Eintrag.
    - **Parkplatz:** Gebühr und Kapazität nur aus OSM (`fee`, `capacity`), sonst „Gebühr ungeprüft“ (vorher im
      Katalog „Gebühr unbekannt“, im Planer immer „Gebühr ungeprüft“). `fee=no/yes` als Wort, `blue_zone`,
      `donation`, `interval/conditional` in Worten, andere Werte wörtlich („Gebühr laut OSM: Mo-Sa 07:00-19:00“);
      Kapazität nur als ganze Zahl. Planer: `pipeline/targets.py` übernimmt `fee`/`capacity` (Cache
      `parkings_…_v2`) in `access.json.gz` (Felder 9–10, nur wenn erfasst; ältere Clients lesen 8 Felder);
      Parkplatz-Auswahl und Zeitplan zeigen sie.
    - **Echte Gipfelkreuze:** OSM `natural=peak` + `summit:cross=yes` (222 im Auszug, 215 in `targets.json.gz`).
      Im Gipfel-Infofenster (Klick auf einen Gipfelnamen) steht „Gipfelkreuz (OpenStreetMap)“, wenn ein Eintrag ≤ 150 m
      (wie `CROSS_MATCH_M` der Pipeline) oder mit gleichem Namen ≤ 400 m liegt; ebenso bei den Gipfeln der
      „Unterwegs“-Liste (24 von 991 Gipfel-POIs in 22 Routen). Kein Eintrag heisst „nicht erfasst“, nicht „kein
      Kreuz“ – es steht dann nichts. Daten aus dem Planer-Worker (Datei wird für die Suche ohnehin geladen).
    - **Reste aus Nr. 109:** Höhenprofil-Diagramm und Profil-Beschreibung mit `fmtInt` (Schweizer Apostroph).
      Wegnetz-Kacheln mit der 20-m-Regel neu gebaut (`python -m pipeline.trailgraph`, siehe (e)). „Meine Routen“
      zeigte die beim Speichern abgelegten Kennzahlen (vor Nr. 109 noch nach alter Regel): Liste, Detail und „Mein
      Wanderjahr“ rechnen sie jetzt beim Anzeigen aus dem gespeicherten Weg neu (`storedFigures`, Höhen auf 0,1 m
      gespeichert, also verlustfrei); die gespeicherten Werte selbst bleiben unverändert (kein stilles
      Überschreiben von Nutzerdaten).
    - Code: `src/logic/routeband.ts`, `src/ui/routeband.ts`, `src/logic/summitcross.ts`,
      `src/data/summitcross.ts`, `src/ui/simprofile.ts` (+ `styles/simprofile.css`), Tests
      `tests/routeansicht.test.ts`; Eingriffe in `ui/profile.ts`, `ui/detail.ts`, `ui/pois.ts`, `logic/huts.ts`,
      `logic/travel.ts`, `ui/trip.ts`, `ownroute/{graph,worker,protocol,day,dayui,plan,ui}.ts`, `ui/hikelog.ts`,
      `ui/simulator.ts` (10 Zeilen), `map/peakcross.ts` (Infofenster, 10 Zeilen), `pipeline/targets.py`.

112. **README in drei Sprachen, Hinweis „ohne Gewähr“ im Seitenfuss, DECISIONS nachgeführt** (TODO „Weg zum
     Abschluss“, Welle 2: „README DE/EN/FR (sachlich, rechtlich vorsichtig) und Hinweis im Seitenfuss; DECISIONS
     nachführen“).
    - **README neu gefasst:** `README.md` (Deutsch, Schweizer „ss“), `README.en.md`, `README.fr.md`, oben
      gegenseitig verlinkt. Gleicher Aufbau: was die App ist, Funktionen (Karte, Routen finden, Route und Tag
      planen, eigene Route, Simulator/Gipfelkreuz/Gipfelbuch, lokal und offline), Installation (Releases mit Tabelle
      Installieren/Entfernen, selbst bauen, Web-Version lokal), Datenschutz, Datenquellen mit Namensnennung als
      Tabelle, Unabhängigkeit, Haftungsausschluss, Stand, Entwicklung, Lizenz. EN und FR sagen, dass die App deutsch
      ist und bei Abweichungen die deutsche Fassung und LICENSE.md gelten.
    - **Rechtlich vorsichtig:** keine Zusicherungen (Wörter „sicher“, „genau“, „offiziell“, „garantiert“ nicht
      verwendet; das alte README sprach von „offiziellen und offenen Daten“ und „echten“ Verbindungen). Kasten
      „Planungshilfe ohne Gewähr“ gleich unter dem ersten Bild, ausführlicher Abschnitt „Haftungsausschluss“:
      berechnet/geschätzt (Gehzeit, Auf-/Abstieg, Schwierigkeit, Saison, Familie, Grat, Untergrund, Pausen,
      Reisezeiten, 3D), Fremddaten (Wege, Hütten, Bahnen, Fahrplan, Öffnungszeiten, Wetter, Lawinenbulletin,
      Fotos), vor Ort gelten Signalisation, Behörden, Wildruhezonen-Regeln und die Originalquellen (SLF,
      MeteoSchweiz, Transportunternehmen); eigene Gefahr, Haftung soweit zulässig ausgeschlossen mit Verweis auf
      LICENSE.md Abschnitt 4. **Unabhängigkeit:** „nicht verbunden mit swisstopo, SchweizMobil, Schweizer
      Wanderwege, dem SAC, der SBB, dem SLF, MeteoSchweiz, OpenStreetMap …; weder geprüft noch empfohlen; Namen nur
      als Quellenangabe“. Keine fremden Logos (nur das eigene Logo), keine E-Mail-Adressen, LICENSE.md unverändert;
      der Lizenzabschnitt fasst nur zusammen und verweist auf LICENSE.md als allein massgebend.
    - **Namensnennung:** Tabelle mit swisstopo (OGD), swisstopo/SAC (Skitouren, Opendata BY), OpenStreetMap
      (ODbL, abgeleitete Daten in `data/`), Mapzen Terrain Tiles, LFI (BAFU/WSL), Kantone/BAFU (Wildruhezonen),
      opentransportdata.swiss, BAV, transport.opendata.ch, Open-Meteo (MeteoSchweiz-Modelle, CC BY 4.0), SLF
      (CC BY 4.0), OSRM/FOSSGIS, Wikimedia Commons/Wikidata; Wanderzeit-Formel mit Herkunft der Koeffizienten.
      Vollständige Liste weiter in DATA_SOURCES.md.
    - **Zahlen aus dem Stand vom 13.12.2026:** 998 Routen mit Verlauf (`routes.json` 1'000 Einträge, 2 ohne Track),
      3'452 Ski-/Schneeschuhrouten (`ski-tours.json`), Vitest 744 Tests (62 Dateien, inkl. der Tests des
      parallelen Helfers), pytest 283 Tests (gesammelt). Version 0.7.0.
    - **Releases:** v0.7.0 enthält nur macOS-Pakete, v0.6.0 alle Systeme. Das README sagt deshalb ohne
      Versionsnummer: „Nicht jede Version enthält Pakete für alle Systeme; fehlt eines, liegt es bei einer früheren
      Version, oder die App lässt sich selbst bauen.“
    - **Hinweis im Seitenfuss der Karte (Web und Desktop, gleicher Code):** kleine Zeile unten rechts direkt über
      den Quellenangaben, gleicher ruhiger Stil: „Planungshilfe ohne Gewähr – vor Ort gelten Signalisation und
      Behördenangaben. Hinweise“. „Hinweise“ öffnet „Über diese App“ und springt zum Abschnitt „Ohne Gewähr –
      Nutzung auf eigene Gefahr“ (`openAbout(from, "ab-risk")`). Unter 640 px Breite nur „Ohne Gewähr · Hinweise“.
      Die Quellenangaben der Karte bleiben unverändert sichtbar (eigenes MapLibre-Control, unten rechts über der
      Attribution). Bleibt auch im Umschauen/Simulator sichtbar (wie die Attribution).
    - **„Über diese App“ erweitert** (keine neue Seite): Absatz Unabhängigkeit unter „Privates Projekt“;
      „Ohne Gewähr“ ausführlicher (gleiche drei Punkte wie im README); neuer Abschnitt „Datenschutz“; „Daten“ um
      Mapzen Terrain Tiles, LFI, opentransportdata.swiss, BAV, SLF, OSRM/FOSSGIS, Wildruhezonen, Wikimedia Commons
      ergänzt (Open-Meteo mit dem verlangten Wortlaut „Weather data by Open-Meteo.com“).
    - **Code:** `src/ui/about.ts` (`DISCLAIMER_SHORT`, `INDEPENDENT`, `aboutHtml()`, `footerNoteHtml()`,
      `footerNote()`, `openAbout(from, section?)`), `src/map/createMap.ts` (Control unten rechts),
      `src/styles/about.css` (`.ab-foot`). Tests `tests/about.test.ts` (+5: Wortlaut und Link des Hinweises,
      Sprungziel `ab-risk`, Unabhängigkeit, Datenschutz und Namensnennungen, keine Zusicherungswörter).
    - **DECISIONS nachgeführt** (Nachträge in den bestehenden Nummern, nichts umnummeriert): Nr. 39 (Saisonfilter
      als Monatsraster, „Jetzt“/„Alle Monate“, Kopplung an Landschaft und Winter), Nr. 51 („Mit Bus und Bahn in …“
      als Faustregel-Umkreis), Nr. 55 (Seitenleiste ausblenden), Nr. 58 (Kartenbedienung heute, Neigung nach Zoom,
      Zoom-Relief fest 1), Nr. 61 (Highlights-Filter, alle gewählten müssen zutreffen), Nr. 66 (Kachel-Speicher
      Browser/Desktop mit Verweisen), Nr. 67 (Vegetation: Stand mit Verweisen auf 84/90/94/97), Nr. 70 (Planer:
      Verweise auf 73/82/93/100/101/108/111).
    - **Screenshots erneuert:** `docs/screenshots/uebersicht.png` (Berner Oberland 3D, gleiche Kamera wie bisher)
      und `docs/screenshots/route.png` (jetzt Hardergrat statt Schynige Platte–First), Chromium mit GPU, 1440 × 900;
      beide zeigen den neuen Hinweis.
    - **Nebenbei:** `docs/ENTWICKLUNG.md` – kaputte relative Links (`DATA_SOURCES.md`, `DECISIONS.md`,
      `pipeline/report.md` aus `docs/` heraus) auf `../…` korrigiert und mit Prettier formatiert (nur Tabelle).

114. **Kleine Kartenfehler vor 1.0: Bahn-Sprechblase bleibt in der Karte, Gipfelklick im Planer, ein Fenster statt zwei,
     Massstab frei** (TODO „Weg zum Abschluss“, Welle 3 „Kleine Kartenfehler“)
    - **Bahn-Sprechblase** (`src/map/liftbubble.ts`, Nr. 98): Sie hing mit dem unteren Rand 110 px über der Station und
      wuchs nach oben. Lag die Station nahe am oberen Kartenrand, ragte sie bis zu ~200 px aus der Karte. Neu legt
      `fitBubble()` den Ankerpunkt so, dass die ganze Blase mit 8 px Abstand in der Karte liegt (links, rechts, oben,
      unten). Dafür wird die echte Grösse gemessen. Ein `ResizeObserver` zieht sie zurück, wenn der Betriebsstatus
      nachlädt und sie dadurch wächst. Ein gespeicherter Ort (gezogen) wird beim Öffnen ebenso in die Karte geholt.
      Beim Ziehen und Verschieben der Karte wird nichts korrigiert. Die Karte selbst wird nicht verschoben, weil das
      beim Lesen stört.
    - **Dunkelmodus der Sprechblase:** Der Hintergrund blieb hell, die Werte waren aber hell eingefärbt und damit
      unlesbar. Jetzt hat die Blase einen dunklen Grund wie die anderen Info-Fenster (`styles/lifts.css`).
    - **Ein Fenster statt zwei:** Ein Klick auf eine Bergstation neben einer Hütte öffnete Sprechblase und
      Hüttenfenster zugleich (z. B. First / Berggasthaus First). Jetzt gilt dieselbe Regel wie bei Haltestellen: Die
      Bahnstation direkt unter dem Klick (6 px) hat Vorrang (`map/huts.ts`).
    - **Gipfelklick im Planer „Eigene Route“:** Ein Klick auf einen benannten Gipfel (Punkt oder Name der Grundkarte)
      öffnet ein kleines Fenster mit Name und Höhe, „Gipfelkreuz (OpenStreetMap)“ falls erfasst, und diesen Knöpfen:
      „Start hier“ (nur ohne Start), „Ziel hier“, „Zwischenpunkt hier“ (sobald ein Start steht), „Hinstellen und
      umschauen“, „Im Gipfelbuch eintragen“. Das ist derselbe Inhalt wie das Gipfelfenster im Katalog
      (`peakcross.ts`). Der Punkt heisst „Gipfelname (Höhe)“ mit dem Vermerk „Gipfel“ und kommt wie jeder Kartenklick
      auf den nächsten erfassten Weg (höchstens 150 m, Abstand wird angezeigt). Bei einer gespeicherten Route stehen
      nur Umschauen und Gipfelbuch zur Wahl. Start, Ziel und Zwischenpunkt laufen über dieselbe Funktion wie das
      Kontextmenü (`placeAs`).
    - **Wege, die nur OSM kennt:** Sie sind seit Nr. 108 auf der Karte, als eigene Ebene `wayengine`: petrol,
      gestrichelt, ab Zoom 12, mit Legendeneintrag „nur OpenStreetMap (nicht auf der Landeskarte)“. Die TODO-Zeile
      „heute nur in geplanten Routen sichtbar“ stammte von vor Nr. 108. Gemessen bei Grindelwald-First: 174 / 47 / 14
      Stücke „nur OSM“ bei Zoom 12,5 / 13,5 / 14,5. Nichts geändert: Farbe und Zoom hat Jan mit Nr. 108 abgenommen.
    - **Massstab:** Die zweizeilige Quellenzeile unten rechts verdeckte den Massstab unten links ganz. Neu lässt sie
      links 130 px frei (`styles/map.css`).
    - Tests: Vitest `tests/liftbubble.test.ts` (4 Fälle für `fitBubble`). Browser (Chromium, Port 5191, hell und
      dunkel): Sprechblase an der Station 22 px unter dem Kartenrand liegt ganz in der Karte, vorher reichte sie
      rechnerisch 205 px darüber hinaus. Planer: zwei Gipfelklicke ergeben Start „Furggenhorn (2'006 m)“ und Ziel
      „Hireleni (2'357 m)“, die Route wird berechnet, „Hinstellen und umschauen“ startet. Nicht geprüft:
      Desktop-App (Tauri), Handy-Breite.

110. **Gipfelkreuz fest am Boden, Umschauen in Augenhöhe sauber** (Wunsch Jan, 2026-12-13: „Stelle sicher, dass
     auch die Kreuze, also die Gipfelkreuze wirklich mit dem Boden verbunden sind … dass auch dann alles korrekt,
     perfekt gerendert wird.“)
     - **Boden so, wie MapLibre ihn zeichnet** (`logic/ground.ts`, `map/ground.ts`):
       - `queryTerrainElevation` liefert die bilineare DEM-Höhe. Gezeichnet wird aber ein Dreiecksnetz mit
         128×128 Zellen je Kachel (Diagonale oben links nach unten rechts). Auf Gipfeln liegt das Netz bis zu
         einigen Metern tiefer.
       - `drawnHeightAt` rechnet deshalb die Höhe im gezeichneten Dreieck der feinsten gezeichneten Kachel
         (`terrain.getCoverageIndex()`).
       - Ist die Kachel noch ohne Daten, gilt `queryTerrainElevation`, sonst die swisstopo-Höhe mal Überhöhung.
       - Der Coverage-Index ist bei jedem Kachel- oder DEM-Wechsel ein neues Objekt. Er dient als Revision:
         Das Kreuz liest den Boden im selben Frame neu, in dem eine feinere Kachel erscheint. Es gibt keinen
         Zeit-Takt mehr und kein Springen.
     - **Sockel bis zum tiefsten Boden** (`map/peakcross.ts`, `logic/summit.ts`):
       - Steinsockel 0.24 × 0.24 × 0.07 der Kreuzgrösse.
       - Der Boden wird im Fussradius (2er-Potenz ≥ 0.17 × Grösse) an 16 Punkten auf zwei Kreisen abgetastet.
       - Die Sockel-Unterkante reicht bis zum tiefsten Punkt plus 0.3 m plus 2 % der Grösse.
       - Umsetzung: eine eigene Tiefe je Instanz (`a_extra.z`) im Shader.
       - Das Kreuz, auf dem man steht, wird jetzt auch gezeichnet.
     - **Stehplatz und Augenhöhe** (`map/lookaround.ts`):
       - Gestanden wird 4 m neben dem Kreuz, auf der höchsten von 8 Seiten. Der Blick geht so, dass das Kreuz
         30° rechts der Mitte steht.
       - Ausnahme: Liegt die gezeichnete Kuppe im Umkreis von 40 m mehr als 1 m höher, steht man auf ihr und
         schaut in Richtung Kreuz. Grund: Die Mapzen-Kuppe liegt oft 30–40 m neben dem swisstopo-Punkt (Niesen,
         Tomlishorn, Schafnase). Am Hang daneben füllte der Boden sonst das Bild.
       - Augenhöhe: 1.7 m über dem höchsten gezeichneten Boden im Umkreis von 1 m. Vorher war es max(Gipfelhöhe,
         Ring 120 m) + 1.7, das lag 51–99 m über dem gezeichneten Boden.
       - Bei einer feineren Kachel folgt das Auge weich (τ 0.25 s). Kommt es dem Boden näher als 0.8 m, springt
         es sofort nach oben.
       - Simulator-Figur: dieselbe Untergrenze (`eyeGround` + 0.8 m).
     - **Nahebene** (MapLibre-Interna, `nearFarZOverride`):
       - MapLibre legt die Nahebene auf Canvas-Höhe/50 px in der Bildmitte. Bei 8 km Blickmitte sind das ≈ 150 m.
         Alles näher wurde weggeschnitten: Boden zu Füssen, Kreuz daneben, naher Hang.
       - Neu liegt sie knapp vor dem nächsten sichtbaren Boden: 9 Strahlen an den Bildrändern werden über den
         gezeichneten Boden verfolgt, dazu das Kreuz als Kugel. Wert: 0.6 × Abstand, mindestens 0.5 m, höchstens
         MapLibres eigener Wert. Die Fernebene bleibt.
       - Fehlen die Interna, bleibt alles wie bisher.
       - Grund für „so weit wie möglich“: MapLibre blendet Namen hinter Bergen mit einer festen Tiefenmarge aus
         (0.0001 in der Tiefe). Je näher die Nahebene, desto tiefer reicht diese Marge in die Ferne.
     - **Namen hinter Bergen**:
       - Mit naher Nahebene schienen ferne Gipfelnamen durch die Berge.
       - Neu: Die Sichtlinie vom Auge zu jedem Gipfelnamen wird über den gezeichneten Boden verfolgt
         (`sightBlocked`, Toleranz 3 m). Die Rechnung läuft mit 6 ms je Frame, die Ergebnisse werden je Auge
         und Boden-Revision zwischengespeichert.
       - Verdeckte Namen fallen per Filter aus `ov-peak` und `ov-peak-label`. Nach jedem „idle“ werden die
         Gipfel neu geladener Kacheln nachgerechnet.
       - Im Simulator gilt das beim Stehen (≥ 0.8 s).
     - **Kreise in Bildschirmgrösse**: Masten, Stationen und Haltestellen (`circle-pitch-scale: viewport`) gelten
       jetzt auch im Umschauen, nicht nur im Simulator. Mit der nahen Nahebene füllte ein Mast in wenigen Metern
       sonst das halbe Bild (Napf).
     - **Feines Relief zu Füssen**: `centerDrop` ist auf 1'400 m begrenzt (`LOOK_DROP_MAX_M`). Beim Blick nach
       unten (Neigung 40) lag die Ebene der Bildmitte sonst 6 km unter dem Auge, und MapLibre lud unter den
       Füssen z12/z13 statt z15.
     - **Vorladen rundum**:
       - Im Stand lädt `sphereAlong` die Blicke in 8 Richtungen (±45°, ±90°, ±135°, 180°) mit der aktuellen
         Neigung und dem Bildwinkel. Das geschieht bei der Ankunft und nach jedem „idle“.
       - Solange diese Liste läuft, überschreibt der eigene Idle-Plan der Kugel sie nicht.
       - Simulator: ebenso nach 0.8 s Stillstand.
     - Masse in Metern wie MapLibre (40'075'016.686 m / 360 je Grad). Vorher waren es 111'195 m/°, das gab
       ≈ 9 m Fehler auf 8 km.

113. **Augenhöhe flüssig: keine Arbeit mehr bei jedem Bild, die nur beim Halt nötig ist** (TODO „Wandersimulator
     flüssiger“, „Weg zum Abschluss“ Welle 3; Jan: „fotorealistisch, kein sichtbares Nachladen“).
     - **Ursache (Profil, Chromium, Simulator Kaiseregg 20×):** Nicht das Zeichnen bis zum Horizont, sondern zwei
       Arbeiten, die für den Halt der Karte gedacht sind. In Augenhöhe setzen Simulator und Rundblick die Kamera
       in jedem Bild mit `jumpTo` (bis zu fünfmal je Bild). MapLibre meldet danach jedes Mal `moveend`.
       - Das Vorladen um die Ansicht (`planAhead`, `src/logic/ahead.ts`) plante bei jedem `moveend` neu. Das
         kostete 28 % der Rechenzeit des Hauptthreads. In der Desktop-App kam bei jedem Bild noch eine Anfrage
         `tiles_missing` an Rust dazu.
       - Die Wege-Engine (Nr. 108) übergab ihrer GeoJSON-Quelle rund 8-mal pro Sekunde alle Wege im Blick. Das
         waren je ≈ 2,3 MB, die MapLibre serialisiert und im Worker neu zerlegt. Anteil: 23 % der Rechenzeit.
       - Der Hauptthread war so zu 97 % belegt. Die Strahlen für die Nahebene (Nr. 110, `ground.ts`) brauchen
         unter 1 %.
     - **Änderungen:**
       - `src/map/tilecache.ts`: Das Vorladen plant erst, wenn die Karte 250 ms still steht.
       - `src/map/wayengine.ts`: Die Wege-Engine schickt nur neue Daten, wenn andere Zellen im Blick sind oder
         neue angekommen sind. In Augenhöhe (`look-active`) nimmt sie die 3 × 3 Zellen um das Auge (≈ ±10 km).
         Beim Drehen auf der Stelle bleiben die Daten deshalb gleich.
       - `src/map/framewatch.ts` (Ruckel-Messung in Jans App): Es läuft nur noch eine Bild-Schleife zur Zeit.
         Bisher startete jeder neue `movestart` vor dem nächsten Bild eine zweite Schleife. Paare im Abstand von
         0 ms drückten dann den Median, daher im Log z. B. „284 Bilder, Median 0 ms“.
     - **Messung** (1600 × 1000; Bilder > 33 ms / > 50 ms):

       | Szene | Chromium vorher | Chromium nachher | WebKit (NVIDIA) vorher | WebKit nachher |
       |---|---|---|---|---|
       | Simulator Kaiseregg 20×, 20 s | 27,3 / 6,5 % (auch 27,7 und 25,0) | 0 / 0 % (2 Läufe) | 19,2 / 11,8 %, Median 21 ms | 0,7 / 0,1 %, Median 16 ms |
       | Rundblick Niesen 360° (24 × 15°) | 19,9 / 4,2 % | 2,5–4,1 / 0,5 % | 22,4 / 5,7 % | 7,4 / 1,4 % |
       | 3D-Schwenk Grindelwald (z13, 65°) | 0 / 0 % | 0–0,3 / 0 % | – | 1,1 / 0 % |

       Bilder je 20 s im Simulator: 812 → 1194 (Chromium) und 736 → 1230 (WebKit). Gezeichnete Kacheln bleiben
       gleich (≈ 575), also auch die Fernsicht.
     - **Unverändert:** Sichtweite, Nebel, Detailstufen (LOD), Pixeldichte und Ebenen in Augenhöhe. Nach dem
       Befund war hier kein Eingriff nötig. Das Ziel „mindestens ein Drittel weniger“ ist ohne Abstriche an der
       Fernsicht erreicht.
     - **Nicht gelöst:** Der Schwenk in 3D bei Zoom 15 in Jans App (Median 40 ms) ist eine normale Kartenbewegung.
       Dort feuert `moveend` nur am Ende, die beiden Funde wirken also kaum. In Chromium und WebKit (Playwright,
       NVIDIA) zeigt der Grindelwald-Schwenk kein Ruckeln. Die Ursache liegt vermutlich in WebKitGTK selbst oder
       beim Zeichnen; siehe TODO.

67. **Flüssiges Nachladen und Vegetation** (Wunsch Jan, 2026-12-12).
    - Die zoomabhängige Relief-Überhöhung rief bei jedem Zoomschritt `setTerrain` auf; MapLibre baut dabei Gelände
      und alle gerenderten Kacheltexturen neu – das sichtbare Nachladen. Jetzt wird nur der Wert am laufenden
      Gelände geändert (Fallback: `setTerrain`).
    - Höhendaten (AWS Terrain Tiles) nur bis Zoom 14: Für die Schweiz bringt z15 keine echten Details, nur viermal
      mehr Downloads.
    - Lokaler Speicher: die ganze Schweiz einmal im Hintergrund (Höhen und Karte bis z12, Relief bis z11), dazu
      Schriften, Symbole und Kachel-Index; gespeichert wird nur der Inhaltstyp (kein `Vary`). Gemessen: Beim zweiten
      Besuch kommt die sichtbare Ansicht vollständig lokal, externe Anfragen nur noch fürs restliche Hintergrund-Laden.
    - Vegetation als 2D-Textur (Baumkronen auf Waldflächen) ausprobiert und wieder entfernt (Jan: wirkt beim Zoomen
      unruhig, nicht fotorealistisch). Keine gezeichnete Vegetation; echte 3D-Bäume nur mit 3D-Daten (offen, TODO).
    - **Nachtrag Vegetation (Stand 13.12.2026, Nr. 112):** inzwischen gebaut als Option „Bäume in 3D (ab Zoom
      14)“, Standard aus (Nr. 84): Bäume aus Landesforstinventar und Luftbild (Nr. 90), Vegetationspaket aller
      Routen als Release-Datei ausserhalb von Repo und App (Nr. 94; im Browser nur das Beispiel Grindelwald in
      `data/veg`), Laubbäume, Winterbild und keine Bäume in Wasser und Gebäuden (Nr. 97).

66. **Externe Dienste nur über die lokale Datenbank, Cache-First** (Wunsch Jan, 2026-12-12). Alle Abfragen an
    Wetter (Open-Meteo), Fahrplan und Haltestellensuche (transport.opendata.ch), Autoroute (OSRM/FOSSGIS) und die
    Kartenstil-Beschreibung laufen über `src/data/apicache.ts`: zuerst die lokale IndexedDB „wr-api“, nur wenn dort
    keine gültige Antwort liegt, eine Anfrage nach draussen. Gültigkeit: Wetter 1 h, Fahrplan 12 h, Autoroute und
    Haltestellen 30 Tage, Kartenstil 7 Tage; Einträge älter als 60 Tage werden gelöscht. Pro Server eine Warteschlange
    mit Mindestabstand (FOSSGIS 1,1 s, transport.opendata.ch 0,4 s, Open-Meteo 0,25 s); gleichzeitige gleiche Anfragen
    teilen sich einen Download. Ist ein Server nicht erreichbar, gilt die ältere gespeicherte Antwort. Haltestellen-
    suche nach Position auf ~100 m gerundet, damit Nachbarpositionen eine Antwort teilen. Kartenkacheln folgen dem
    gleichen Prinzip im Kachel-Speicher (Cache Storage „wr-tiles-v1“). Geprüft: zweiter Besuch derselben Route ohne
    eine einzige externe Anfrage.
    - **Nachtrag Kachel-Speicher (Stand 13.12.2026, Nr. 112):** Browser: Cache Storage `wr-tiles-v1`
      (`src/map/tilecache.ts`). Desktop: `tiles.mbtiles` über das Schema `wrtile://` und `crates/wr-net`, mit
      einstellbarer Obergrenze 1–32 GB, Offline-Karte Schweiz und Offline-Modus (Nr. 69, 83). Vorladen Nr. 67, 83,
      91 und 94; die Detailstufen beim Zoomen Nr. 96.

63. **Tagesplaner statt nur Wetter und ÖV** (Wunsch Jan, 2026-12-12). „Tag planen: Wetter, Anreise, Zeitplan“
    zeigt für den gewählten Wettertag den ganzen Tag: losfahren → am Start → wandern mit Pausen → Ziel → zurück.
    - **Umschalter ÖV / Auto** und **„Am Start um“ / „Losfahren um“** (Standard: am Start um 08:30), gespeichert in
      `wr.trip.v1`. Alles wird für den gewählten Tag neu berechnet.
    - **ÖV** (transport.opendata.ch): Bei „Am Start um“ wird mit `isArrivalTime=1` gesucht und die Verbindung
      gewählt, die am spätesten, aber rechtzeitig ankommt. Angezeigt: Abfahrt, erste Linie mit Richtung und Gleis
      bzw. Kante (sofern die API sie liefert), Fahrzeit, Umstiege, alle Linien, Ankunft. Die Rückfahrt ist die
      erste Verbindung ab Haltestelle am Ziel nach dem berechneten Ende (Rundweg: Haltestelle am Start).
    - **Auto**: Fahrzeit und Distanz mit OSRM auf OpenStreetMap-Daten über den öffentlichen Routing-Server von
      FOSSGIS (`routing.openstreetmap.de`). Dessen Regeln: Quellenangabe mit Link „Karte verbessern“, höchstens
      1 Anfrage pro Sekunde, kein Massenabruf. Die App schickt pro geöffnetem Plan höchstens zwei Anfragen (hin,
      zurück), im Abstand von mindestens 1,1 s, und hält sie pro Sitzung im Speicher. Einen eigenen User-Agent kann
      ein Browser nicht setzen; der Referer geht mit. Der alte OSRM-Demo-Server (`router.project-osrm.org`) wird
      nicht verwendet, seine Regeln verweisen auf FOSSGIS. Ziel ist der Parkplatz beim Start (Nr. 56), sonst der
      Startpunkt. Fahrzeit = Schätzung ohne Verkehr und Parkplatzsuche; Fussweg vom Parkplatz mit 4 km/h
      (Faustregel). Bei Streckenwanderungen steht das Auto am Start: zuerst ÖV vom Ziel zurück zum Start, dann
      heim. Die Google-Maps-Links bleiben.
    - **Pausen nur an echten Orten am Weg** (OSM-POIs der Route, Position per km in Gehzeit umgerechnet,
      `cumulativeMinutes`, auf die Gehzeit der Route skaliert). Faustregeln: Mittag 45 min an der Hütte bzw. dem
      Restaurant nahe der halben Gehzeit (20–85 %), nur ab 2½ h Gehzeit; ohne Einkehr Picknick 30 min an einem
      Aussichtspunkt oder Gipfel nahe Halbzeit, sonst ohne Ort bei Halbzeit, und der Hinweis „Keine Einkehr am Weg
      erfasst – Proviant mitnehmen“. Kurze Pausen 15 min an Aussichtspunkten, Gipfeln, dann Brunnen, mindestens
      45 min auseinander, etwa eine pro 2 h. Öffnungszeiten werden nicht geprüft.
    - **Übersicht**: unterwegs von–bis, Reisezeit hin + zurück (inkl. Umsteigen und Warten auf die Rückfahrt),
      Gehzeit, Pausen. Prüfung gegen den Sonnenuntergang (Open-Meteo): „knapp“ unter 45 min Reserve, sonst
      Warnung mit der spätesten Startzeit.
    - Ist eine Quelle nicht erreichbar, steht ein kurzer Hinweis, der Zeitplan beginnt dann zur gewählten Zeit am
      Start. Ohne „Start ab“ gibt es nur den Zeitplan der Wanderung.
    - Code: `src/logic/trip.ts` (reine Logik, Tests `tests/trip.test.ts` mit aufgezeichneten API-Antworten),
      `src/logic/car.ts`, `src/ui/trip.ts`; CSP der Desktop-App um `https://routing.openstreetmap.de` ergänzt.

48. **Filter-Speicher v2** (`wr.filters.v2`, `wr.sort.v2`); alte Einstellungen werden übernommen.

## Phasenplan (ergänzt)

| Phase | Inhalt |
|---|---|
| 1 | Gerüst, Tooling, Karte ✅ |
| 2 | Pipeline: Seed, OSM (Geofabrik), Tracks, Report ✅ |
| 3 | Pipeline: Höhenprofil, Distanz, Gehzeit, Abgleich, POIs (Hütten/Restaurants) ✅ |
| 4 | Frontend: Funktionsparität Prototyp + Bewertung, Erledigt-/Wunschliste |
| 5 | Frontend: Tracks, Höhenprofil, GPX, Quellenpanel, Vergleich, offizielle Links |
| 6 (optional) | Offline-Modus (PMTiles) |
| 7 | Release: Tauri-App Mac/Windows, CI-Build, GitHub-Release, README/.gitignore final |

## Offene Punkte

- **Hohtürli** (Kandersteg – Griesalp) offen: Das Routing ergibt einen Umweg von 33 km, das Wegnetz ist im Auszug
  offenbar unterbrochen. Lösungsweg: Ursache im OSM-Netz suchen oder eine passende Relation pinnen.
- **Geroutete Routen (20)** brauchen eine Sichtprüfung auf der Karte. In der App sind sie gestrichelt und als
  „Verlauf geroutet“ markiert; 3 Beispiele (Schynige Platte–First, Hardergrat, 5-Seenweg) wurden geprüft.
- **Saison und Familientauglichkeit** sind nur Schätzungen nach Faustregel (Nr. 39), keine offiziellen Angaben.
- **SAC-Abweichungen OSM ↔ redaktionelle Erwartung** (z. B. Eiger Trail T2 statt T3) werden in der App als
  Hinweis gezeigt, nicht korrigiert.
- **Code-Signierung** der Desktop-Apps (Apple Developer ID, Windows-Zertifikat) fehlt (Nr. 37).
- **Integration (2026-12-12):** Die Profildistanz wird jetzt entlang des Originaltracks gemessen. Die API-Distanz
  und die Sehnen der 10-m-Stützpunkte waren 2–3 % kürzer als `distance_km`. Gehzeiten steigen dadurch um
  ca. 1–2 %.

115. **Relief vorgebacken statt im Webview gerechnet** (Frage Jan, 2026-12-14: „Warum ruckelt es, Layer laden nach und
    nach? … orientiere dich an der Gaming-Industrie“; Plan und Stand: `docs/PLAN-fluessig.md`)
    - **Befund:** Nichts war verknüpft oder vorgebacken. `tiles.mbtiles` ist ein Zwischenspeicher fremder Kacheln.
      Die Hangschattierung rechnete MapLibre bei jedem Start aus 30-m-Terrarium-Höhen auf dem Hauptthread des
      Webviews (Ruckeln, Nr. 105).
    - **Umsetzung (Paket B):** `pipeline/shade_tiles.py` rechnet die Schattierung aus swissALTI3D (2 m), mehrere Lichter
      aus Nordwest, dazu Krümmung (Grate hell, Rinnen dunkel) und Steilheit (Wände), als RGBA-Kacheln mit 512 px
      (Zoom 15 = 1,6 m/Pixel), verlustfreies WebP mit 24 Alphastufen (kein Banding, ⅓ der Grösse von verlustbehaftet).
      Stufen 12–15 je Block (Zoom-12-Kachel) aus den Höhen mit Rand, Stufen 5–11 aus den gespeicherten Höhen je Block.
      Rust (`src-tauri/src/shade.rs`) liefert aus `shade.mbtiles` über `wrtile://…/shade/z/x/y.webp`; `src/map/shade.ts`
      ersetzt dann den `hillshade`-Layer durch einen Rasterlayer. Ohne Datei bleibt alles wie vorher.
    - **Höhenlinien, Fels, Geröll, Wege** bleiben die swisstopo-Vektorebenen (nicht nachgebaut, Wunsch Jan: deutlich).
    - **Preis:** Das Licht ist fest (Nordwest). Der Sonnenstand nach Monat im realistischen 3D-Modus wirkt nicht mehr auf die
      Schattierung. Grösse etwa 4–5 GB, davon 80 % Zoom 15.
    - **Server geschont (Wunsch Jan):** höchstens 2 Anfragen/s über alle Fäden, STAC 1/s, Rückzug bei 429/5xx,
      Abbruch nach 6 Fehlern; Blöcke ausserhalb der Schweiz werden vorher lokal aussortiert (1097 statt 1890).
    - **Nicht gemessen:** der Einfluss auf das Ruckeln (erst mit fertiger Datei in der App).

116. **Atomarer Ansichtswechsel** (Paket E, `docs/PLAN-fluessig.md`; Ursache: Ebenen erschienen nacheinander, weil jede Quelle
    einzeln lädt)
    - Programmatische Sprünge (`flyTo`, `easeTo`, `jumpTo`, `fitBounds`; Ziel mehr als 1,2 Bildschirmbreiten entfernt oder
      Zoomsprung über 2,5 Stufen; Suche, Routenwahl, Home) laufen als Schnitt: Ein Standbild der alten Ansicht liegt über der
      Karte, die Kamera springt ohne Flug, das Bild geht erst weg, wenn `areTilesLoaded()` und alle Quellen (auch GeoJSON)
      fertig sind (frühestens 120 ms und 2 Bilder, spätestens 1,5 s), dann 250 ms Überblenden.
    - Schwenken, Zoomen, Drehen von Hand und kleine Bewegungen bleiben unberührt. Bei jedem Fehler läuft der Aufruf wie vorher.
      Aus: `localStorage wr.atomic = "0"`. Log: `Messung: Ansichtswechsel nach N ms (loaded|timeout)`.
    - Code: `src/logic/atomic.ts`, `src/map/atomic.ts`, `tests/atomic.test.ts` (10 Tests). Einzelheiten `docs/fluessig-E.md`.
    - **Preis:** gedeckte Sprünge fliegen nicht mehr. Nicht in der App gesehen.

117. **Eigene Daten als vorgebauter Vektorsatz, Rust-Auslieferung für mehrere Dateien** (Paket C und D)
    - `pipeline/overlay_tiles.py` baut `data/world/overlay.mbtiles` (MVT, Zoom 0–14, 26 MB, 23'138 Kacheln, reines Python mit
      shapely und mapbox-vector-tile, ≈ 30 s): Routen, Lifts, Hütten, Haltestellen, Pisten, Skigebiete, Skitouren, Gipfelwege.
      Linien werden je Zoom nur vereinfacht, nie entfernt. Höhenlinien, Fels, Geröll bleiben swisstopo.
    - Dynamisches (gewählte Route, Hover, eigene Route, Wetter, Rundblick, Hüttentageszustand) bleibt GeoJSON.
    - Rust: `src-tauri/src/tilefile.rs` (eine Datei lesen, gemeinsam für `shade.mbtiles` und `overlay.mbtiles`), `overlay.rs`
      (`overlay/z/x/y.pbf`, gzip wird in Rust entpackt, leere Kachel = 404), Befehle `shade_status`, `overlay_status`.
    - Client: `src/map/overlay.ts` nutzt den Satz nur, wenn die Datei da ist. **Umgestellt sind bisher nur Pisten, Skigebiete und
      Skitouren** (`ski.ts`, mit GeoJSON-Rückfall). Hütten, Haltestellen, Lifts, Gipfelwege und Routen-Übersicht folgen nach
      Sichtprüfung (Weg je Quelle in `docs/fluessig-C.md`).
    - **Nicht gemessen:** Wirkung auf das Ruckeln; nicht in der App gesehen.

118. **Günstige Pakete für flüssigere Karte** (Jan, 2026-12-15: „setze günstige Pakete um“)
    - Paket F (günstige Form): Distanz-LOD von MapLibre (`setSourceTileLodParams`) für alle grossen Kachelquellen, Tabelle
      `SOURCE_LOD` in `src/map/sphere.ts`: terrain `[5, 4]` (unverändert), swissbase/Namen/swissrelief/overlay `[5, 2]`,
      hillshade/shade `[4, 2]`. Ferne Kacheln gröber, weniger Kacheln bei steiler Neigung. Eigenes Horizont-Culling
      bewusst nicht gebaut.
    - Rundum-Vorladen rechnet jetzt mit denselben LOD-Werten je Quelle (vorher Default für alles ausser terrain), damit
      vorgeladene Kacheln die benutzten sind. Relief und Hillshade waren schon in der Quellenauswahl.
    - Kachelsätze: `tilefile.rs` loggt beim Öffnen `Kachelsatz geöffnet` (Pfad, Zoom); Prüfung `SELECT 1 … LIMIT 1` statt
      `count(*)` (kein Vollscan der 3,7 GB beim Start).
    - Planer: Klick aufs 3D-Gipfelkreuz öffnet das Gipfelfenster (`crossSummitAt` in `peakcross.ts`).
    - Gratabschnitte der gewählten Route auf der Karte (Layer `sel-ridge`, `ridgeLines` in `src/logic/ridge.ts`).
    - Paket G als Punkt 10 in `docs/PRUEFLISTE-JAN.md` (Messung in WebKitGTK nur in Jans App möglich).
    - **Grenze:** WebKitGTK dekodiert und lädt Kacheln weiter im Hauptthread hoch. Weniger Kacheln mildern, beheben nicht.
      Bleibt der Median über 30 ms, ist H1 (Chromium) der Weg. Nicht in der App gemessen.
