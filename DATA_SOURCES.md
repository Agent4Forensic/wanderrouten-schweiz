# Datenquellen und Lizenzen

Abrufdatum für alle Einträge: 2026-12-12 (Phase 1). Wird mit jeder Pipeline-Phase ergänzt.

| Quelle | Verwendung | Lizenz / Bedingungen | Quellenangabe in der Karte |
|---|---|---|---|
| swisstopo WMTS `ch.swisstopo.pixelkarte-farbe` | Basiskarte Landeskarte | Kostenlose Geodaten des Bundes (OGD), Nutzung frei mit Quellenangabe — <https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste> | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swissimage` | Basiskarte Luftbild | wie oben | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swisstlm3d-wanderwege` | Overlay Wanderwegnetz | wie oben | „© swisstopo“ |
| swisstopo Vektorkacheln `ch.swisstopo.base.vt` (vectortiles.geo.admin.ch) | Ebenen Gewässer, Bahn/Bergbahnen, Hauptstrassen, Orte und Gipfel; Schriften | wie oben | „© swisstopo“ |
| swisstopo Stil `ch.swisstopo.lightbasemap.vt` (Flächen/Linien, inkl. `ch.swisstopo.relief.vt`) | Kartenart „Plan“ | wie oben | „© swisstopo“ |
| OpenStreetMap `amenity=parking` (Geofabrik-Extrakt, ODbL) | Öffentliche Parkplätze bis 400 m von Start und Ziel (höchstens 2 je Ende); Gebühr, Kapazität, Park+Rail aus den OSM-Tags | ODbL, „© OpenStreetMap-Mitwirkende“ | „© OpenStreetMap-Mitwirkende (ODbL)“ |
| OpenStreetMap via Geofabrik-Auszug Schweiz: `natural=water` (≥ 5 ha), `natural=glacier` (≥ 10 ha), `waterway=waterfall`, `natural=peak`, `tourism=viewpoint`, `aerialway=cable_car/gondola/chair_lift/mixed_lift`, `railway=funicular` | Landschafts-Highlights `scenery` (See, Gletscher, Wasserfall, Gipfel, Panorama), Wasserfall-POIs, Bahn-Abschnitte `aerial_segments` (pipeline/scenery.py, pipeline/display.py; DECISIONS.md 61/62) | ODbL 1.0 — <https://www.openstreetmap.org/copyright> | „© OpenStreetMap-Mitwirkende“ |
| Google Maps (nur Links, kein Abruf) | „Anreise und Rückreise“: Routenplaner ÖV/Auto, geöffnet auf Klick | Link-Format öffentlich dokumentiert: <https://developers.google.com/maps/documentation/urls/get-started> | – |
| AWS Open Data „Terrain Tiles“ (Terrarium), <https://registry.opendata.aws/terrain-tiles/> | nur 3D-Darstellung, keine Kennzahlen | Offene Daten mehrerer Quellen (u. a. SRTM, EU-DEM); Attribution laut <https://github.com/tilezen/joerd/blob/master/docs/attribution.md> | „Relief: Mapzen Terrain Tiles“ (sichtbar, sobald 3D aktiv) |

## Datenpipeline (Phase 2)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| OpenStreetMap, Auszug Schweiz von Geofabrik (<https://download.geofabrik.de/europe/switzerland.html>) | Routenverläufe (`route=hiking`-Relationen), Wegnetz für das Routing, `sac_scale` | ODbL 1.0, © OpenStreetMap-Mitwirkende (<https://www.openstreetmap.org/copyright>). Die Tracks in `data/tracks/` sind abgeleitete Datenbanken und stehen ebenfalls unter ODbL. Quellenangabe in der Karte, sobald Tracks angezeigt werden | 2026-12-12, Datenstand 2026-12-11T21:21:20Z, MD5 `867836bec838…` |
| swisstopo SearchServer `api3.geo.admin.ch/rest/services/api/SearchServer` (swissNAMES3D u. a.) | Koordinaten der Start-, Ziel- und Zwischenorte | swisstopo OGD, Quellenangabe | 2026-12-12, Antworten in `pipeline/cache/http/` |

Je Track sind in `data/tracks/<id>.geojson` gespeichert: OSM-Relation (ID, Version, Zeitstempel),
verwendete Weg-IDs, Datenstand des Auszugs, aufgelöste Orte mit Abrufdatum und die Methode
(Relation, Teilstück oder Routing).

## Kennzahlen (Phase 3)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| swisstopo `api3.geo.admin.ch/rest/services/profile.json` (swissALTI3D/DHM25) | Höhenprofil, Auf- und Abstieg, höchster/tiefster Punkt | swisstopo OGD, Quellenangabe | 2026-12-12, Antworten in `pipeline/cache/http/` |
| Wanderzeit-Formel SchweizMobil, Koeffizienten aus geoadmin/web-mapviewer (`hikingTime`, Code BSD-3-Clause) | Gehzeit | Formel als Rechenvorschrift, Quelle zitiert | 2026-12-12 |
| ASTRA/Schweizer Wanderwege, Handbuch „Signalisation Wanderwege“ (2013) | 4,2 km/h, Rundung auf 5 min | zitiert | 2026-12-12 |
| OpenStreetMap (gleicher Geofabrik-Auszug) | Hütten, Restaurants, ÖV, Trinkwasser, Aussichtspunkte | ODbL 1.0 | Datenstand 2026-12-11 |

## Schätzungen (keine externe Quelle)

| Feld | Herleitung |
|---|---|
| Saison | Faustregel nach höchstem Punkt (swisstopo-Höhenmodell), `pipeline/season.py`, DECISIONS Nr. 39 |
| Familientauglich | Faustregel aus SAC-Grad, Gehzeit, Auf- und Abstieg, `pipeline/season.py`, DECISIONS Nr. 39 |

## Katalog und Startorte (v0.3)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap-Wanderrelationen (Geofabrik-Auszug) | Katalogrouten (SchweizMobil-Netz und weitere), Betreiberangaben, Wikidata-Verweis | ODbL 1.0 | Datenstand 2026-12-11 |
| OpenStreetMap natural=peak, tourism=viewpoint | Filter „Aussicht“ | ODbL 1.0 | wie oben |
| OpenStreetMap railway=station/halt | Startorte (`data/places.json`) | ODbL 1.0 | wie oben |
| swisstopo swissBOUNDARIES3D Kantone (`api3.geo.admin.ch`, Layer `ch.swisstopo.swissboundaries3d-kanton-flaeche.fill`) | Kanton und Region je Route, Filter „in der Schweiz“ | swisstopo OGD, Quellenangabe | 2026-12-12 |
| swisstopo swissTLM3D Wanderwege (STAC `ch.swisstopo.swisstlm3d-wanderwege`, GeoPackage LV95, Stand 2026-07-28, SHA-256 geprüft) | Abgleich jeder Route mit dem signalisierten Netz (`trail_network`), Routing-Vorrang; einmal geladen, nicht versioniert (`pipeline/cache/tlm/`) | swisstopo OGD, Quellenangabe „© swisstopo“ | 2026-12-12 |
| Kuratierte Empfehlungen (`pipeline/seed_routes_more.yaml`) | Stufe „empfohlen“: nur Name, Start/Ziel und Quellen-URL der empfehlenden Stelle | Verweis, keine Inhalte übernommen | 2026-12-12 |

## Eigene Route (v0.6)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| swisstopo swissTLM3D Wanderwege (wie oben, 3D-Linien mit Höhe je Stützpunkt) | Routingfähiges Wegnetz `data/trailgraph/t/*.bin.gz` (Knoten, Kanten, Kategorie, Länge, Gehzeit beidseitig, Auf-/Abstieg, Höhen); `pipeline/trailgraph.py`, DECISIONS Nr. 70 | swisstopo OGD, „© swisstopo“ | Stand 2026-07-28, SHA-256 geprüft |
| swisstopo swissNAMES3D (STAC `ch.swisstopo.swissnames3d`, Item `swissnames3d_2026`, CSV LV95, SHA-256 `e488e19f…`) | Suchziele (Gipfel, Pässe, Aussichtspunkte, Hütten/Berggasthäuser, Bergbahn- und Schiffstationen, Wasserfälle, Orte, Seen) `data/trailgraph/targets.json.gz`; Zugänge (Haltestellen Bahn/Bus/Schiff, Bergbahnen) `data/trailgraph/access.json.gz`; einmal geladen nach `pipeline/cache/names/` (nicht versioniert) | swisstopo OGD, „© swisstopo“ | 2026-12-12, Datenstand 2026-04-29 |
| OpenStreetMap `natural=peak` + `summit:cross=yes` (Geofabrik-Auszug) | Kennzeichnung „Gipfelkreuz“ (189 swissNAMES3D-Gipfeln zugeordnet, 26 ergänzt) | ODbL 1.0 | Datenstand 2026-12-11 |
| OpenStreetMap `amenity=parking` (öffentlich zugänglich) und `data/places.json` (Bahnhöfe) | Zugänge für „Wege hierher“ | ODbL 1.0 | Datenstand 2026-12-11 |

## Laufzeit-Dienste der App (kein Pipeline-Abruf)

Abfragen aus der App, alle Cache-First über die lokale Antwort-Ablage (`src/data/apicache.ts`, Desktop: `cache.db`
über `crates/wr-net`) und pro Server gedrosselt (DECISIONS Nr. 66).

| Dienst | Verwendung | Bedingungen | Quellenangabe |
|---|---|---|---|
| OSRM auf dem öffentlichen Server von FOSSGIS e.V. (<https://routing.openstreetmap.de/about.html>), Daten OpenStreetMap | Tagesplaner: Autoroute hin/zurück (`route`, DECISIONS Nr. 63). „Mein Zuhause“: Fahrzeit und Strassendistanz zu allen Startpunkten über den **Tabellendienst** (`table`, eine Quelle, je Anfrage höchstens 100 Ziele, ~10 Anfragen je Zuhause, Abstand ≥ 1,1 s, ein Jahr gespeichert; neu nur bei neuem Zuhause; DECISIONS Nr. 74) | max. 1 Anfrage/s, kein Massenabruf, Quellenangabe mit „Karte verbessern“; Koordinaten des Zuhauses auf ~100 m gerundet | „OSRM/FOSSGIS, Daten © OpenStreetMap-Mitwirkende (Karte verbessern)“ im Tagesplaner und im Abschnitt „Ab Zuhause“ |
| transport.opendata.ch (<https://transport.opendata.ch/>), Schweizer Fahrplandaten | Tagesplaner (Verbindungen, Haltestelle nach Position). „Mein Zuhause“: Adresssuche (`locations?type=address`, nur auf Klick, sendet den Suchtext), nächste Haltestelle zum Zuhause (Position auf ~100 m gerundet), typische Reisezeit zur geöffneten Route (`connections`, nächster Di–Do ab 07:00, 12 h gültig, Ergebnis je Zuhause gespeichert) | frei, ohne Schlüssel; höflich gedrosselt (0,4 s) | „Fahrplan: transport.opendata.ch“ |

## Bergbahnen (data/lifts.json)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz: `aerialway=cable_car/gondola/chair_lift/mixed_lift/funitel`, `railway=funicular`, `railway=rail/narrow_gauge` + `rack=*`, `aerialway=pylon/station`, Bahnhöfe/Halte, Relationen `route=railway/train/funicular/aerialway` | Bergbahnen auf der Karte (2D/3D), Info-Fenster (Name, Betreiber, Stationen, Fahrzeit, Kapazität, Website, `opening_hours`), Bahnen an Start/Ziel einer Route; `pipeline/lifts.py`, DECISIONS Nr. 75 | ODbL 1.0, „© OpenStreetMap-Mitwirkende (ODbL)“ in der Karte; `data/lifts.json` ist eine abgeleitete Datenbank (ODbL) | 2026-12-12, Datenstand 2026-12-11 (gleicher Auszug wie die Routen) |
| swisstopo `profile.json` (COMB: swissALTI3D, sonst DHM25), `distinct_points` | Stationshöhen, wo OSM kein `ele` hat (937 von 2'073 Stationen), im Info-Fenster als „Höhenmodell swisstopo“ gekennzeichnet | swisstopo OGD, „© swisstopo“ | 2026-12-12, Antwort in `pipeline/cache/http-bulk/` |
| transport.opendata.ch `/v1/locations`, `/v1/stationboard` | „Abfahrten …“ im Info-Fenster, nur auf Klick: nächste Haltestelle bis 150 m von der Station und ihre nächsten Abfahrten (Cache wie Nr. 66) | Open Data, Quelle genannt | zur Laufzeit |

## Öffnungszeiten von Hütten und Restaurants (Tags an den Routen-POIs)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz (gleicher Auszug wie die Routen): an POIs `tourism=alpine_hut/wilderness_hut`, `amenity=restaurant/cafe/biergarten` die Tags `opening_hours`, `opening_hours:kitchen`, `seasonal`, `check_date:opening_hours`, `phone`/`contact:phone`, `website`/`contact:website` | „Geöffnet / geschlossen / ungeprüft“ am gewählten Tag (Tagesplaner: zur Pausenzeit) und heute (POI-Liste, Karten-Popup), Saison, Küche, Rückfrage per Telefon/Website; `pipeline/hours.py` (ergänzt nur `tags` der POIs in `data/tracks/*.geojson`, Zuordnung über den OSM-Link `node/…`/`way/…`), Auswertung in `src/logic/openinghours.ts` und `src/logic/poihours.ts`; DECISIONS Nr. 79 | ODbL 1.0, „© OpenStreetMap-Mitwirkende“ | 2026-12-12, Datenstand des Auszugs 2026-12-11 (21:21 UTC); wird im Detail als „Stand des Auszugs“ angezeigt |

Nichts wird geschätzt: fehlt `opening_hours`, steht „Öffnungszeiten ungeprüft – beim Betrieb nachfragen“; ist der Wert
nicht sicher auswertbar (Kommentare, `+`, Sonnenstand, Wochen-/Jahresangaben, `[n]`, Freitext), wird der Rohtext mit
„nicht ausgewertet“ gezeigt. Feiertage (`PH`) werden nur für 1. Januar und 25. Dezember angewendet (kantonal
verschieden); bei Regeln mit `PH` steht „Feiertage nicht berücksichtigt“. OSM-Öffnungszeiten sind freiwillig gepflegt
und können veraltet sein.
