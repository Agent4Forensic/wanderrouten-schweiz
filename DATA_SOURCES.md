# Datenquellen und Lizenzen

Abrufdatum für alle Einträge: 2026-12-12 (Phase 1). Wird mit jeder Pipeline-Phase ergänzt.

| Quelle | Verwendung | Lizenz / Bedingungen | Quellenangabe in der Karte |
|---|---|---|---|
| swisstopo WMTS `ch.swisstopo.swissimage` | Nur Prüfoption „Luftbild (nur zum Abgleich)“ in „Ebenen“, standardmässig aus, wird nicht gespeichert; keine Daten daraus abgeleitet (DECISIONS Nr. 78) | Kostenlose Geodaten des Bundes (OGD), Nutzung frei mit Quellenangabe — <https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste> | „© swisstopo“ |
| swisstopo Vektorkacheln `ch.swisstopo.base.vt` (vectortiles.geo.admin.ch, Daten aus swissTLM3D/swissNAMES3D) | Die eine taktische Karte (DECISIONS Nr. 78): Wanderwegnetz aus `transportation` (`sac_scale` hiking/mountain_hiking/alpine_hiking = Wanderweg/Bergwanderweg/Alpinwanderweg; Stichprobe gegen die swissTLM3D-Wanderwege (Berner Oberland, Kachel z12/2139/1446, Mittelpunkt ≤ 8 m vom Netz): 1'024 von 1'029 Stücken gleiche Kategorie, die 5 übrigen an Verzweigungen; bei First z14: 65 von 65), Wegart aus `class`, Belag aus `surface` (paved/unpaved), Brücke/Tunnel/Furt aus `brunnel`; Hütten (`poi` alpine_hut, wilderness_hut), Bushaltestellen (`poi` bus_stop), Pässe (`mountain_peak` saddle), Gipfel, Gletscher (`landcover` ice/glacier), Höhenlinien 100 m (`contour_line`), Gewässer, Bahn, Strassen, Orte; Schriften | wie oben | „© swisstopo“ |
| swisstopo Stil `ch.swisstopo.lightbasemap.vt` (Flächen/Linien und Sprite, inkl. `ch.swisstopo.relief.vt`) | Grundlage der Karte: Wald, Felsschraffur (`hachure`), Geröll (`scree`, Punktmuster aus dem Sprite), Höhenlinien ab Zoom 13, Reliefschattierung, Gebäude | wie oben | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.hangneigung-ueber_30` (Hangneigungsklassen ab 30 Grad, Geobasisdatensatz 41.6, aus swissALTI3D und Nachbarmodellen, 10 m, Datenstand 01.01.2026) | Zuschaltbare Ebene „Hangneigung über 30°“ (standardmässig aus), Klassen 30–35°, 35–40°, 40–45°, 45–50°, über 50° laut Legendenbild <https://api3.geo.admin.ch/static/images/legends/ch.swisstopo.hangneigung-ueber_30_de.png>; geladen über den Kachel-Speicher (Desktop: wrtile, Host bereits freigegeben); CORS geprüft (`access-control-allow-origin: *`) | wie oben; swisstopo: „Haftungsansprüche aufgrund der Darstellung der Hangneigungen können nicht geltend gemacht werden“ | „© swisstopo“ |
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
| swisstopo `profile.json` (COMB: swissALTI3D, sonst DHM25), `distinct_points` | Gratanteil (`ridge`, DECISIONS Nr. 99): alle 30 m Höhe am Weg und 30 m / 60 m quer dazu beidseits (≈ 2,2 Mio. Punkte, eine Anfrage je Route bzw. je 4'000 Punkte) | swisstopo OGD, „© swisstopo“ | 2026-12-13, Antworten in `pipeline/cache/http-bulk/` |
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
| swisstopo swissTLM3D Wanderwege, Attribute `objektart` und `belagsart` (gleicher Datensatz) | Wegnetz-Graph Format 2 (DECISIONS Nr. 82): Wegart je Kantenabschnitt aus `objektart` (1m Weg → Pfad, 2m Weg → Fahrweg, 3m/4m/6m/8m/10m Strasse, Ein-/Ausfahrt → Strasse, Markierte Spur → Wegspur, Platz, Verbindung), Belag aus `belagsart` (Hart → Hartbelag, Natur → Naturbelag, `k_W` = keine Wertangabe → „ungeprüft“, 2,5 % der km), Steigungsklasse je ≈ 50 m aus den Höhen der 3D-Linien (eigene Klassen, keine weitere Quelle). Genutzt im Planer „Eigene Route“, in der Ebene „Steigung der Wege“ und in der Klick-Info | swisstopo OGD, „© swisstopo“ | Stand 2026-07-28 |
| swisstopo swissNAMES3D (STAC `ch.swisstopo.swissnames3d`, Item `swissnames3d_2026`, CSV LV95, SHA-256 `e488e19f…`) | Suchziele (Gipfel, Pässe, Aussichtspunkte, Hütten/Berggasthäuser, Bergbahn- und Schiffstationen, Wasserfälle, Orte, Seen) `data/trailgraph/targets.json.gz`; Zugänge (Haltestellen Bahn/Bus/Schiff, Bergbahnen) `data/trailgraph/access.json.gz`; einmal geladen nach `pipeline/cache/names/` (nicht versioniert) | swisstopo OGD, „© swisstopo“ | 2026-12-12, Datenstand 2026-04-29 |
| OpenStreetMap `natural=peak` + `summit:cross=yes` (Geofabrik-Auszug) | Kennzeichnung „Gipfelkreuz“ (189 swissNAMES3D-Gipfeln zugeordnet, 26 ergänzt) | ODbL 1.0 | Datenstand 2026-12-11 |
| OpenStreetMap `amenity=parking` (öffentlich zugänglich) und `data/places.json` (Bahnhöfe) | Zugänge für „Wege hierher“ | ODbL 1.0 | Datenstand 2026-12-11 |

## Nicht signalisierte Wege und Weg zum Gipfel (DECISIONS Nr. 101)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz: `highway=path/footway/track/via_ferrata` abseits des Wanderwegnetzes, mit `sac_scale`, `trail_visibility`, `surface` | Planer-Kategorie „nicht signalisiert“ (`pipeline/wildpaths.py` → `data/trailgraph/`), Klick-Info, Status „Weg zum Gipfel“ | ODbL 1.0, „© OpenStreetMap-Mitwirkende“ | lokaler PBF-Auszug, kein Overpass |
| AWS Open Data „Terrain Tiles“ (Mapzen/Terrarium) z13 | Höhen der nicht signalisierten Wege (grob, als solche gekennzeichnet) | siehe Terrain Tiles oben | `pipeline/cache/dem/` |
| swisstopo swissNAMES3D (Gipfel) und swissTLM3D Wanderwege | Gipfelpunkte und Abstand zum nächsten Weg (`pipeline/summitpaths.py` → `data/summitpaths.json`) | Offene Behördendaten swisstopo (OGD), Quellenangabe „© swisstopo“ | wie oben |
| swisstopo SWISSIMAGE (WMTS `ch.swisstopo.swissimage`, 3857, ≈ 0,4 m/Pixel) | Schätzung „Spur im Luftbild sichtbar“ an Gipfel-Zustiegen, immer als „geschätzt aus Luftbild“ gekennzeichnet (`pipeline/aerial.py`) | swisstopo OGD, „© swisstopo“ | einmalig je Zustieg, User-Agent der Pipeline, Cache `pipeline/cache/aerial/` |

## Wege-Engine (DECISIONS Nr. 108)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| swisstopo swissTLM3D vollständig (STAC `ch.swisstopo.swisstlm3d`, Item `swisstlm3d_2026-02`, Asset `…_2056_5728.shp.zip`, 3,6 GB): nur die Teile `TLM_STRASSE` und `TLM_BODENBEDECKUNG_OST/_WEST`, per HTTP-Range aus dem ZIP gelesen (28 Anfragen, 1,56 GB statt 3,6 GB, CRC32 je Datei geprüft, höchstens ≈ 12 MB/s) | Wege-Engine Stufe 1 (`pipeline/tlmfull.py`, `pipeline/wayengine.py`): alle begehbaren Linien ausserhalb des signalisierten Netzes (`objektart` 1m Weg, 1m/2m Wegfragment, 2m Weg, Markierte Spur, Klettersteig; ohne `wanderwege`-Wert), Abgleich mit OSM, Wege „nur swissTLM3D“ in Karte und Planer. Stufe 3 (`pipeline/wayclass.py`): Untergrund-Anteile je Abschnitt aus der Bodenbedeckung (Fels, Fels locker, Felsblöcke, Lockergestein, Gletscher, Schneefeld/Toteis, Wald, Gebüschwald, Gehölzfläche, Feuchtgebiet, Gewässer; keine Fläche = Wiese/offen) | swisstopo OGD, „© swisstopo“ | 2026-12-13, Datenstand 2026-02-24; Rohdateien `pipeline/cache/tlmfull/raw/` (≈ 6 GB entpackt, nicht versioniert) |
| OpenStreetMap, Geofabrik-Auszug (wie oben) | Abgleich mit swissTLM3D: Herkunft je Abschnitt (nur OSM / OSM + swissTLM3D) | ODbL 1.0 | lokaler PBF |
| swisstopo swissALTI3D 2 m (STAC `ch.swisstopo.swissalti3d`, GeoTIFF je km², neuestes Jahr) | nur Pilotregion Glaubenbielen/Schafnase (7 × 7 km): Steigung der Luftbild-Kandidaten (Stufe 2) und Gelände der Einstufung dort (Stufe 3); sonst Mapzen z13 (gekennzeichnet) | swisstopo OGD, „© swisstopo“ | 2026-12-13, `pipeline/cache/alti/` (nicht versioniert) |
| swisstopo SWISSIMAGE z18 (WMTS, wie oben) | Pilot Stufe 2: flächige Linienerkennung in der Pilotregion, Bewertung gegen bekannte Wege; Ergebnis nicht in der App (siehe Nr. 108) | swisstopo OGD | 2026-12-13, ≈ 4 600 Kacheln einmalig, eine Anfrage nach der anderen, User-Agent der Pipeline, Cache `pipeline/cache/aerial/18/` |

## Laufzeit-Dienste der App (kein Pipeline-Abruf)

Abfragen aus der App, alle Cache-First über die lokale Antwort-Ablage (`src/data/apicache.ts`, Desktop: `cache.db`
über `crates/wr-net`) und pro Server gedrosselt (DECISIONS Nr. 66).

| Dienst | Verwendung | Bedingungen | Quellenangabe |
|---|---|---|---|
| OSRM auf dem öffentlichen Server von FOSSGIS e.V. (<https://routing.openstreetmap.de/about.html>), Daten OpenStreetMap | Tagesplaner: Autoroute hin/zurück (`route`, DECISIONS Nr. 63). „Mein Zuhause“: Fahrzeit und Strassendistanz zu allen Startpunkten über den **Tabellendienst** (`table`, eine Quelle, je Anfrage höchstens 100 Ziele, ~10 Anfragen je Zuhause, Abstand ≥ 1,1 s, ein Jahr gespeichert; neu nur bei neuem Zuhause; DECISIONS Nr. 74) | max. 1 Anfrage/s, kein Massenabruf, Quellenangabe mit „Karte verbessern“; Koordinaten des Zuhauses auf ~100 m gerundet | „OSRM/FOSSGIS, Daten © OpenStreetMap-Mitwirkende (Karte verbessern)“ im Tagesplaner und im Abschnitt „Ab Zuhause“ |
| Open-Meteo Forecast API (<https://open-meteo.com/en/docs/meteoswiss-api>), Modell `meteoswiss_icon_seamless` = MeteoSchweiz ICON-CH1 (1 km, 33 h, alle 3 h neu) und ICON-CH2 (2 km, 120 h, alle 6 h neu); Regenwahrscheinlichkeit = Anteil der ICON-CH-Ensemble-Läufe mit > 0,1 mm/h; UV-Index und Tage jenseits von ICON-CH aus `best_match` (gröber); Modellstand aus `api.open-meteo.com/data/meteoswiss_icon_ch{1,2}/static/meta.json` (`last_run_initialisation_time`) | „Tag planen“: 7-Tage-Wetter am höchsten Punkt (`daily`, inkl. Sonnenauf-/-untergang). **Wetter unterwegs** (DECISIONS Nr. 80): stündliche Werte (Temperatur, gefühlte Temperatur, Niederschlag, Regenwahrscheinlichkeit, Wettercode, CAPE, Böen, UV, Sonnenschein) für bis zu 12 Punkte entlang der Route (Abschnitte à ~2,5 km, je höchster Punkt mit `elevation`), **eine Anfrage je Route, Tag und Gehrichtung** (`start_date = end_date`), Koordinaten auf 0,001° und Höhe auf 10 m gerundet; Gültigkeit 1 h, Modellstand 1 h. Startzeit-Regler und Empfehlung rechnen lokal ohne neue Anfrage | Nicht-kommerziell frei: < 10'000 Aufrufe/Tag, 5'000/h, 600/min; Daten CC BY 4.0, Link „Weather data by Open-Meteo.com“ neben den Daten Pflicht (<https://open-meteo.com/en/terms>, <https://open-meteo.com/en/licence>); MeteoSchweiz-Daten CC BY. Geprüft 2026-12-12: CORS offen, Mehrfach-Koordinaten und Höhenliste funktionieren, ICON-CH liefert kein UV und kein `lightning_potential` | „Weather data by Open-Meteo.com (CC BY 4.0)“, „MeteoSchweiz ICON-CH1/CH2 (Modelllauf …)“ und Abrufzeit unter „Wetter unterwegs“ |
| transport.opendata.ch (<https://transport.opendata.ch/>), Schweizer Fahrplandaten | Tagesplaner (Verbindungen, Haltestelle nach Position). „Mein Zuhause“: Adresssuche (`locations?type=address`, nur auf Klick, sendet den Suchtext), nächste Haltestelle zum Zuhause (Position auf ~100 m gerundet), typische Reisezeit zur geöffneten Route (`connections`, nächster Di–Do ab 07:00, 12 h gültig, Ergebnis je Zuhause gespeichert) | frei, ohne Schlüssel; höflich gedrosselt (0,4 s) | „Fahrplan: transport.opendata.ch“ |
| WSL-Institut für Schnee- und Lawinenforschung SLF, Lawinenbulletin (`https://aws.slf.ch/api/bulletin/caaml/v5/de/geojson`, CAAMLv6-Inhalt als GeoJSON, API-Version 5; Dokumentation <https://aws.slf.ch/api/bulletin/caaml>) | Taktik-Ebene „Lawinenbulletin SLF“ (DECISIONS Nr. 86, `src/map/avalanche.ts`): Gefahrenstufe je Warnregion als Fläche in der Farbe des Bulletins (`fill`), Klick: Stufe mit Unterstufe, Höhen, Expositionen, Lawinenprobleme, Gültigkeit, Ausgabe, nächste Ausgabe, Link zum Bulletin. Nur auf Abruf (Ebene eingeschaltet), Cache-First höchstens 30 min, nach der angekündigten nächsten Ausgabe neu; abgelaufen/noch nicht gültig → keine Farben, Hinweis. Antwort ≈ 2,3 MB, 149 Warnregionen (12.12.2026: 133 mit Stufe, 16 ohne). Leere Liste = kein aktives Bulletin (Hinweis „ausserhalb der Saison“). Der Endpunkt ohne `/v5/` kann laut Doku das Format wechseln, deshalb fest `/v5/` | Lizenz CC BY 4.0 (OpenAPI-Seite und <https://www.slf.ch/en/services-and-products/slf-data-service/>, gelesen 13.12.2026). Pflicht: „deutlich sichtbarer Hinweis auf die Datenquelle (WSL-Institut für Schnee- und Lawinenforschung SLF), bei digitalen Produkten als Link (www.slf.ch)“. Dienste nicht für direkte Abfragen von Informationssystemen dimensioniert, keine Überlastung; kostenlos; kein Bereitschaftsdienst, keine Haftung. Das SLF bittet, Inhalte stets aktuell zu halten und auf das Rückmelde-Werkzeug zu verlinken (<https://pro.slf.ch/reply/public/#/>) – beides umgesetzt. Geprüft: CORS offen (`access-control-allow-origin: *`), ETag. Desktop: Host `aws.slf.ch` nur Pfad `/api/bulletin/` freigegeben (Nr. 83). Der PDF-Endpunkt `…/document/full/de` lieferte nur eine 1-seitige Platzhalter-PDF (1,4 KB) → verlinkt wird die Bulletin-Seite <https://www.slf.ch/de/lawinenbulletin-und-schneesituation/> | „WSL-Institut für Schnee- und Lawinenforschung SLF (CC BY 4.0)“ mit Link auf www.slf.ch in der Kartenzuschreibung, im Statusfeld, in der Legende und im Info-Fenster |

## Bergbahnen (data/lifts.json)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz: `aerialway=cable_car/gondola/chair_lift/mixed_lift/funitel`, Skilifte `aerialway=drag_lift/t-bar/j-bar/platter/rope_tow/magic_carpet` (nur Ski-Ebene, Nr. 106), `railway=funicular`, `railway=rail/narrow_gauge` + `rack=*`, `aerialway=pylon/station`, Bahnhöfe/Halte, Relationen `route=railway/train/funicular/aerialway`; für den Abgleich auch `aerialway=goods/zip_line` und `disused:/abandoned:aerialway` (werden nicht gezeigt) | Bergbahnen auf der Karte (2D/3D), Info-Fenster (Name, Betreiber, Stationen, Fahrzeit, Kapazität, Website, `opening_hours`), Bahnen an Start/Ziel einer Route; `pipeline/lifts.py`, DECISIONS Nr. 75 und 106 | ODbL 1.0, „© OpenStreetMap-Mitwirkende (ODbL)“ in der Karte; `data/lifts.json` ist eine abgeleitete Datenbank (ODbL) | 2026-12-12, Datenstand 2026-12-11 (gleicher Auszug wie die Routen) |
| swisstopo `profile.json` (COMB: swissALTI3D, sonst DHM25), `distinct_points` | Stationshöhen, wo OSM kein `ele` hat (Stand 13.12.: 3'041 Stationen inkl. Skilifte), im Info-Fenster als „Höhenmodell swisstopo“ gekennzeichnet; Boden unter jeder swissTLM3D-Stütze (Seilhöhe über Grund = TLM-Höhe − Höhenmodell, Nr. 106) | swisstopo OGD, „© swisstopo“ | 2026-12-12/13, Antwort in `pipeline/cache/http-bulk/` |
| swisstopo swissTLM3D, Ebene `TLM_OEV/swissTLM3D_TLM_UEBRIGE_BAHN` (STAC `ch.swisstopo.swisstlm3d`, Item `swisstlm3d_2026-02`, Asset `…_2056_5728.shp.zip`; nur diese Shapefile-Teile per HTTP-Range gelesen, ≈ 0,6 MB gepackt, CRC geprüft) | Abgleich der Bergbahnen (DECISIONS Nr. 106): 3-D-Linie je Bahn mit einem Punkt je Station und Stütze, Höhe am Seil; `OBJEKTART` (Luftseilbahn, Gondelbahn, Sesselbahn, Skilift, Transportseil …), `NAME`, `AUSSER_BET`, `BETRIEBSBA`. Daraus: Stützen und Seilhöhen über Grund für 807 Seilbahnen, Art laut swisstopo bei Abweichung, „ausser Betrieb“, „Betriebs-/Materialbahn“, in OSM fehlende Bahnen (6 ergänzt); `pipeline/lifts_ref.py`, Cache `pipeline/cache/lifts/tlm/` (nicht versioniert) | swisstopo OGD (<https://www.swisstopo.admin.ch/ogd-conditions>), „© swisstopo“; in der Karte über die bestehende swisstopo-Zuschreibung | 2026-12-13, Datenstand 2026-02 |
| BAV „Haltestellen des öffentlichen Verkehrs“ (DiDok-3, GeoIV-ID 98.2), `https://data.geo.admin.ch/ch.bav.haltestellen-oev/haltestellen-oev/haltestellen-oev_2056_de.csv.zip`, Datei `Betriebspunkt.csv` (Name, Nummer, Verkehrsmittel, Transportunternehmen, LV95, Höhe) | Abgleich der Bergbahnen (Nr. 106): Stationsname, wo OSM keinen hat (Haltestelle desselben Verkehrsmittels ≤ 80 m, im Datenfeld `ns: "bav"`), Personenbahn ja/nein (Kabinen-/Sesselbahn-Haltestelle ≤ 100 m), Prüfliste „Haltestelle ohne Bahn“; Cache `pipeline/cache/lifts/bav/` | „Nutzung frei unter Angabe der Datenquelle: öV-Haltestellen Bundesamt für Verkehr BAV (O-BY)“ (ReleaseNotes im ZIP) | 2026-12-13, Stand 2026-12-08 |
| transport.opendata.ch `/v1/locations`, `/v1/stationboard` | „Abfahrten …“ im Info-Fenster der Bergbahnen und der Haltestellen (dort direkt über die Haltestellennummer aus dem Fahrplan), nur auf Klick: nächste Haltestelle bis 150 m von der Station und ihre nächsten Abfahrten (Cache wie Nr. 66) | Open Data, Quelle genannt | zur Laufzeit |

## Hütten, Gasthäuser, Restaurants, Biwaks (data/huts.json, DECISIONS Nr. 103)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz (lokal, kein Overpass): `tourism=alpine_hut/hotel/guest_house/hostel/wilderness_hut`, `amenity=restaurant/cafe/biergarten/fast_food`, `amenity=shelter` + `shelter_type=basic_hut`; Tags `name`, `ele`, `capacity`, `beds`, `capacity:winter_room`, `food`, `breakfast`, `dinner`, `opening_hours(:kitchen)`, `seasonal`, `website`, `reservation:website`, `phone`, `access`, `fee`, `operator` | Drei Kartenzeichen (Übernachten + Essen, nur Essen, unbewartet), Zustand am geplanten Tag, Info-Fenster; `pipeline/huts.py` | ODbL 1.0, „© OpenStreetMap-Mitwirkende“ in der Karte; `data/huts.json` ist eine abgeleitete Datenbank (ODbL) | 2026-12-13, Datenstand 2026-12-11 (gleicher Auszug wie die Routen) |
| swissTLM3D Wanderwege (über `data/trailgraph`, bereits vorhanden) | „In Wegnähe“: Hotels, Gasthäuser, Restaurants nur ≤ 150 m vom signalisierten Netz; Höhe des Wegs als „ca.“-Höhe, wenn OSM keine `ele` hat (≤ 60 m) | swisstopo OGD, „© swisstopo“ | wie `data/trailgraph` |
| swisstopo Basiskarte (Vektorkacheln, Ebene `building`, bereits eingebunden) | Gebäude der Hütte/des Restaurants ab Zoom 14,5 eingefärbt (Zuordnung in der App, nur wenn eindeutig) | swisstopo OGD | Laufzeit, wie die Basiskarte |

## Haltestellen und Linien (data/stops.json)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| Fahrplan Schweiz als GTFS, opentransportdata.swiss (Open Data Plattform Mobilität Schweiz, SBB im Auftrag des BAV), Datensatz `timetable-2027-gtfs2020`, Datei `gtfs_fp2027_20261210.zip` (130 MB, entpackt 2 GB) über den Permalink <https://data.opentransportdata.swiss/dataset/timetable-2027-gtfs2020/permalink> | Haltestellen (Elternhaltestelle, Kanten/Gleise nur als Anzahl), Verkehrsmittel aus `route_type` (inkl. erweiterte HVT-Typen) und Kategorie (`route_desc`), alle Linien je Haltestelle mit Nummer, Betreiber (`agency.txt`), Richtungen (`trip_headsign` der dort abfahrenden Fahrten, sonst letzter Halt); Gültigkeit aus `feed_info.txt` (13.12.2026–11.12.2027). `pipeline/stops.py` → `data/stops.json` (32'293 Haltestellen, 4'157 Linien, 427 Betreiber; 3,5 MB, gzip 1,0 MB), Karte und Info-Fenster lokal ohne Netz; ZIP in `pipeline/cache/gtfs/` (nicht versioniert) | Nutzungsbedingungen Open Data <https://opentransportdata.swiss/de/terms-of-use/> (gelesen 2026-12-12): dateibasierte Daten ohne Registrierung und kostenlos; Aufbereiten und Publizieren erlaubt; Pflicht: „opentransportdata.swiss“ als Bezugsort nennen (Karte und Info-Fenster), Daten regelmässig aktualisieren (Fahrplanjahr und Gültigkeit sichtbar, Hinweis bei abgelaufenem Fahrplan), Publikation unter eigenem Namen; keine Gewähr | 2026-12-12, Stand der Datei 2026-12-10 |

## Fotos zu Routen und Gipfeln (data/photos.json, DECISIONS Nr. 88)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz: Tags `wikidata`, `wikipedia`, `name`, `ele` an `natural=peak`, `tourism=alpine_hut/wilderness_hut/viewpoint`, `waterway=waterfall`, `natural=water` | Verknüpfung Ort → Wikidata-Objekt; alle benannten Gipfel-Knoten der Schweiz (für den Gipfelklick); `pipeline/photos.py`, ein Durchgang ohne Weg-Koordinaten, Cache `pipeline/cache/osm/phototags_*.json.gz` | ODbL 1.0 | Datenstand 2026-12-11 |
| Wikipedia-API (`{lang}.wikipedia.org/w/api.php`, `prop=pageprops`, `ppprop=wikibase_item`) | Nur für Orte mit OSM-`wikipedia`, aber ohne `wikidata`: Artikel → Wikidata-Objekt | Metadaten, keine Inhalte übernommen | 2026-12-13 |
| Wikidata-API (`www.wikidata.org/w/api.php`, `wbgetentities`, `props=claims`, je 50) | Bild **P18** des Orts; Koordinate **P625** als Prüfung (≤ 1 km vom OSM-Punkt, sonst verworfen; Seen ohne Prüfung) | Wikidata-Daten CC0 | 2026-12-13 |
| Wikimedia Commons API (`commons.wikimedia.org/w/api.php`, `prop=imageinfo\|coordinates\|categories`, `iiurlwidth=500`, `extmetadata` Artist/LicenseShortName/LicenseUrl; `generator=geosearch`, Radius 300 m, nur Dateien) | Metadaten der Fotos: Datei, Vorschaubild 500 px, Urheber, Lizenz, Lizenz-Link, Dateiseite, Aufnahme-Koordinate. Geosuche nur für Orte an den Routen ohne Wikidata-Bild; ein Treffer zählt nur, wenn der Ortsname im Dateinamen oder einer sichtbaren Kategorie steht | Je Datei die eigene Lizenz; übernommen werden nur **CC0, Public Domain, CC BY, CC BY-SA** (alles andere, auch GFDL-only und NC/ND, wird verworfen); bei CC BY/BY-SA ist ein Urheber Pflicht, sonst verworfen. Quellenangabe am Bild: „Foto: Urheber, Lizenz (Link), Wikimedia Commons (Link zur Dateiseite)“ | 2026-12-13; höflich: User-Agent `wanderrouten-schweiz-pipeline/0.1 (+local, non-commercial)`, eine Anfrage nach der anderen, ≥ 6,5 s Abstand (Wikimedia erlaubt seit 2026 Clients ohne Kontaktangabe im User-Agent 10 Anfragen/min, <https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits>), `maxlag=5`, Rückzug bei „too busy“/429/5xx, Zeitlimit 30 s; alle Antworten gzip in `pipeline/cache/photos/` (nicht versioniert) |
| upload.wikimedia.org (Vorschaubilder `/wikipedia/commons/thumb/…/500px-…` bzw. `250px-…`, Standardbreiten) | Die App lädt ein Bild erst beim Ansehen (Galerie im Detail, Foto-Fenster in der Karte). Browser: normales Bild (Browser-Cache); Desktop: über `wrtile://` und `wr-net` (Cache-First, Host nur mit Pfad `/wikipedia/commons/thumb/` freigegeben, ≥ 0,2 s Abstand). Ohne Tracking-Parameter (`utm_*` aus der API-Antwort entfernt) | wie Commons | zur Laufzeit |

Geprüft, nicht eingebunden: **Mapillary** (Bilder CC BY-SA 4.0, aber die API braucht ein Konto mit Client-Token)
und **Flickr** (API braucht einen Schlüssel/Konto; Lizenz je Bild, viele ohne freie Lizenz) – Vorgabe „ohne
Schlüssel/Konto“, deshalb weggelassen. Keine Bilder von Komoot, Google oder Instagram (Nutzungsbedingungen).

## Öffnungszeiten von Hütten und Restaurants (Tags an den Routen-POIs)

| Quelle | Verwendung | Lizenz | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz (gleicher Auszug wie die Routen): an POIs `tourism=alpine_hut/wilderness_hut`, `amenity=restaurant/cafe/biergarten` die Tags `opening_hours`, `opening_hours:kitchen`, `seasonal`, `check_date:opening_hours`, `phone`/`contact:phone`, `website`/`contact:website` | „Geöffnet / geschlossen / ungeprüft“ am gewählten Tag (Tagesplaner: zur Pausenzeit) und heute (POI-Liste, Karten-Popup), Saison, Küche, Rückfrage per Telefon/Website; `pipeline/hours.py` (ergänzt nur `tags` der POIs in `data/tracks/*.geojson`, Zuordnung über den OSM-Link `node/…`/`way/…`), Auswertung in `src/logic/openinghours.ts` und `src/logic/poihours.ts`; DECISIONS Nr. 79 | ODbL 1.0, „© OpenStreetMap-Mitwirkende“ | 2026-12-12, Datenstand des Auszugs 2026-12-11 (21:21 UTC); wird im Detail als „Stand des Auszugs“ angezeigt |

Nichts wird geschätzt: fehlt `opening_hours`, steht „Öffnungszeiten ungeprüft – beim Betrieb nachfragen“; ist der Wert
nicht sicher auswertbar (Kommentare, `+`, Sonnenstand, Wochen-/Jahresangaben, `[n]`, Freitext), wird der Rohtext mit
„nicht ausgewertet“ gezeigt. Feiertage (`PH`) werden nur für 1. Januar und 25. Dezember angewendet (kantonal
verschieden); bei Regeln mit `PH` steht „Feiertage nicht berücksichtigt“. OSM-Öffnungszeiten sind freiwillig gepflegt
und können veraltet sein.

## Geprüft, noch nicht eingebunden (Stand 2026-12-12, DECISIONS Nr. 78)

| Quelle | Befund | Warum nicht eingebunden |
|---|---|---|
| ASTRA/SchweizMobil `ch.astra.wanderland-sperrungen_umleitungen` (geo.admin.ch, Attribution laut `layersConfig` „ASTRA + Kanton“, Datenlieferant je Objekt meist „Schweizer Wanderwege und kantonale Wanderweg-Fachorganisationen“) | Geprüft 13.12.2026 (DECISIONS Nr. 86): maschinenlesbar über `api3.geo.admin.ch/rest/services/api/MapServer/identify` (ganze Schweiz als Rechteck, `geometryFormat=geojson`, `limit=200` + `offset`, 6 Anfragen → 1'061 Liniensegmente, 137 Titel), CORS offen. Felder: Art (Sperrung / Sperrung mit Umleitung / Umleitung), Grund, Titel, Kurztext, Dauer **nur als Freitext** („bis auf Weiteres“, „Bis Frühjar 2027“, „08.12.2026 – 31.03.2027“), Status „validiert“/„provisorisch“, PDF-Link. Kein WFS, kein Download (STAC 404), kein Änderungsdatum je Objekt. Kantonale Quellen: nicht einheitlich, keine offene Gesamtquelle gefunden | Nicht gebaut (Vorgabe: nur recherchieren). Für einen Bau nötig: Host `api3.geo.admin.ch` (nur `/rest/services/api/MapServer/identify`) in `wr-net` freigeben, Gültigkeit ≤ 1 Tag, Anzeige „Keine Sperrung gemeldet, Stand …“ statt „frei“; Dauer nicht auswerten, sondern wörtlich zeigen; Vollständigkeits-Vorbehalt der Metadaten sichtbar |
| Wegweiser-Standorte | In `ch.swisstopo.base.vt` (`poi`) und im swissTLM3D-Wanderweg-Datensatz nicht enthalten; kein offener Bundes-Vektordatensatz gefunden | Keine offene Vektorquelle – nicht dargestellt |


## Realistisches Gelände und 3D-Bäume (DECISIONS Nr. 84, Stand 2026-12-13)

| Quelle | Verwendung | Lizenz / Bedingungen | Quellenangabe |
|---|---|---|---|
| AWS Terrain Tiles (wie oben, gleiche Kacheln wie Relief und 3D) | Bodenfarbe nach Höhe (`color-relief`), Schneegrenze, Höhenstufe der Bäume (im Shader aus dem gezeichneten Gelände) | wie oben | „Relief: Mapzen Terrain Tiles“ |
| swisstopo Vektorkacheln `ch.swisstopo.base.vt`: `landcover` (`forest`, `loose_forest`, `woody_plant`, `scrub`, Gletscher), `landcover_pt` Klasse `tree` (Einzelbäume aus swissTLM3D), `transportation` (Schneisen entlang Wegen und Strassen), `water` | Wald-/Gehölzflächen als Material, Standorte der 3D-Bäume (Wald: festes Weltraster 9/15/8 m in der Fläche; Einzelbäume: genau am Punkt), Gletscher, Seen | swisstopo OGD | „© swisstopo“ |
| swisstopo Vektorkacheln `ch.swisstopo.relief.vt`: `hillshade` mit `mask` = `rock`/`scree` und `luminosity` | Fels- und Geröllflächen als eigene Materialfarbe; innerhalb des Felsens hell/dunkel nach swisstopo-Schattierung (`luminosity`) | swisstopo OGD | „© swisstopo“ |
| swisstopo SWISSIMAGE (WMTS, nur ausgelesen, nicht angezeigt) | Farbvorlage: Median-Farben je Bodenart (Klassen aus den Vektorkacheln) und 250-m-Höhenstufe aus 16 Kacheln z14 (Mittelland, Jura, Berner Oberland, Wallis, Engadin, Tessin, Napf, Engelberg), abgerufen 2026-12-12; Werte in DECISIONS Nr. 84. Kein Bild gezeigt, nichts weiter abgeleitet (ENTSCHEIDE-ZUR-PRUEFUNG Punkt 1) | swisstopo OGD | – (nicht angezeigt) |

| Waldmischungsgrad LFI (BAFU/WSL), `data.geo.admin.ch` STAC `ch.bafu.landesforstinventar-waldmischungsgrad`, COG LV95, Übersichtsstufe 1 (20 m; volle Auflösung 10 m ist LERC-komprimiert), Datenstand 31.10.2023 | Laubholzanteil je 13-m-Zelle der 3D-Bäume (DECISIONS Nr. 90, `pipeline/vegetation.py` → `data/veg/13/x/y.png`, Kanal R). Modelliert aus Sentinel-1/-2 für alle Bestockungen, nicht nur Waldareal. Stichprobe: Engadiner Lärchen-/Arvenwälder 3–8 % Laubholz → Lärche zählt offenbar zum Nadelholz (nicht amtlich bestätigt, „ungeprüft“) | Offene Behördendaten, opendata.swiss „terms_by“ (freie Nutzung, Quellenangabe Pflicht) | „Bäume: LFI (BAFU/WSL)“ (Kartenquelle, solange Bäume an) |
| Vegetationshöhenmodell LFI (BAFU/WSL), STAC `ch.bafu.landesforstinventar-vegetationshoehenmodell`, Jahres-COGs 2017–2025 (Stereo-Luftbilder, 1 m; je Jahr ≈ ⅙ der Schweiz), Übersichtsstufe 3 (8 m) | Je Zelle neuestes Jahr mit Daten: Kronenhöhe (Maximum aus 2 × 2 Punkten, 0,25-m-Stufen, Kanal G) und Kronendach-Anteil (Punkte ≥ 3 m, Kanal B). Lücken bleiben offen, Baumhöhe = Kronenhöhe, < 4 m Busch; ausserhalb der Waldflächen Bäume nur, wo Höhe ≥ 5 m, Kronendach ≥ 50 % **und** ein Waldmischungsgrad-Wert vorliegt | wie oben (opendata.swiss „terms_by“) | wie oben |
| swisstopo SWISSIMAGE (WMTS z14, `wmts.geo.admin.ch`, bereits freigegeben) | Mittlere Luftbildfarbe je 13-m-Zelle (`data/veg/13/x/y.jpg`) als Farbvorlage der Kronen: Nadelbäume ganzjährig, Laubbäume/Lärchen nur in den grünen Monaten (Luftbild mit Laub). Kein Bild angezeigt | swisstopo OGD | „SWISSIMAGE © swisstopo“ (Kartenquelle, solange Bäume an) |

Geprüft, nicht verwendet (Nr. 90): `ch.bafu.landesforstinventar-vegetationshoehenmodell_lidar` (0,5 m, LiDAR aus
swissSURFACE3D; feiner, aber für diesen Massstab nicht nötig, Befliegungszeit/Laubzustand ungeprüft), `ch.bafu.wald-obere_waldgrenze` (modelliert, nicht nötig: Bäume nur wo Daten),
`ch.bafu.lebensraumkarte-schweiz_gehoelze` (Gehölze ausserhalb Wald; durch Höhenmodell + Mischungsgrad abgedeckt).
Die WMTS-Darstellungen der LFI-Ebenen eignen sich nicht als Datenquelle (Klassen-Farbrampe, beim Verkleinern gemischt).

Abgeleitet (keine Messung, in Legende/Ebenen-Hinweis so bezeichnet): Schneegrenze und Grünlinie je Monat
(typische Werte Alpennordseite), Herbst-/Winterfarben, Baumart nach Höhenstufe (Laubholz tief, Fichte/Tanne montan,
Lärche/Arve subalpin; Anteile angelehnt an NaiS-Höhenstufen und den Nadelholzanteil des LFI), Baumhöhen je Flächenart
– seit Nr. 90 nur noch, wo keine vorbereiteten Vegetationskacheln liegen; der Lärchenanteil unter den Nadelbäumen bleibt
überall abgeleitet.

Stand Nr. 84 (überholt durch Nr. 90): Vegetationshöhenmodell LFI war damals nicht geprüft; seit Nr. 90 eingebunden
(Lizenz geprüft: opendata.swiss „terms_by“). swissSURFACE3D − swissALTI3D bleibt ungenutzt (TB-Rohdaten).

## Winter: Pisten, Skitouren, Schneeschuh, Wildruhezonen (DECISIONS Nr. 95, Stand 2026-12-13)

| Quelle | Verwendung | Lizenz / Bedingungen | Abruf |
|---|---|---|---|
| OpenStreetMap, Geofabrik-Auszug Schweiz: Wege `piste:type=downhill` (ohne `area=yes`) mit `piste:difficulty`, `piste:name`/`name`, `piste:ref`/`ref`, `piste:grooming`; Relationen `route=piste`; Flächen `landuse=winter_sports` | Ebene „Pisten und Skigebiete“ (`data/ski-pistes.json`, 3,3 MB, gzip 0,7 MB): 6'333 Pisten (2'899 leicht, 2'311 mittel, 595 schwer, 197 sehr leicht, 244 Freeride, 17 sehr schwer, 1 extrem, 69 ohne Schwierigkeit → „ungeprüft“), 306 Skigebietsflächen; `pipeline/ski.py` | ODbL 1.0, „© OpenStreetMap-Mitwirkende (ODbL)“ in der Kartenzuschreibung und im Info-Fenster; die Datei ist eine abgeleitete Datenbank (ODbL) | 2026-12-13, Datenstand 2026-12-11T21:21:20Z (gleicher Auszug wie Routen/Bahnen) |
| swisstopo Skirouten `ch.swisstopo-karto.skitouren` (STAC-Asset `skitouren_2056.gpkg.zip`, 19,5 MB; Tabellen `ski_network_2056`, `ski_routes_2056`; Geobasisdatensatz 200.1, mit dem SAC, von den kantonalen Jagdfachstellen auf Wildtierverträglichkeit geprüft) und Schneeschuhrouten `ch.swisstopo-karto.schneeschuhrouten` (`schneeschuhrouten_2056.gpkg.zip`, 5,1 MB) | Ebene „Skitouren und Schneeschuhrouten“ (`data/ski-tours.json`, 7,8 MB, gzip 1,9 MB): Routennetz (20'104 Stücke, `access` 1 = Nur zu Fuss, 2 = Erhöhte Vorsicht, `direction` laut Attributbeschrieb swisstopo 8.11.2024), 3'452 beschriebene Routen (3'060 Ski, 392 Schneeschuh) mit Name, Ziel, SAC-Schwierigkeit, Aufstieg/Abfahrt, Zeiten, Link SAC-Tourenportal. Nur Routen mit `source = swisstopo_sac`; 1'413 Routen anderer Herausgeber im Ausland (Petzl Foundation/Skitourenguru, DAV/ÖAV/AVS, topo.verlag) und nur von ihnen genutzte Netzstücke weggelassen | geocat 33090bf2-…: „Opendata BY: Freie Nutzung. Quellenangabe ist Pflicht“ (STAC-Lizenzlink <https://www.swisstopo.admin.ch/ogd-conditions>); swisstopo/SAC: keine Gewähr, Verlauf je nach Verhältnissen – im Info-Fenster genannt | 2026-12-13, Datenstand 10.11.2026 (Datei 18.11.2026), Cache `pipeline/cache/ski/` (nicht versioniert) |
| swisstopo `profile.json` (COMB: swissALTI3D, sonst DHM25), `distinct_points` | Tiefster/höchster Punkt je Piste und Route aus bis zu 12 Punkten (alle 6'333 Pisten, alle 3'452 Routen); die swisstopo-Routendaten haben keine Höhen (Z = 0) | swisstopo OGD, „© swisstopo“ | 2026-12-13, Antworten in `pipeline/cache/http-bulk/` |
| swisstopo WMTS `ch.bafu.wrz-wildruhezonen_portal` (Wildruhezonen, Kantone/BAFU, Geobasisdatensatz 195, Datenstand 10.11.2026) und `ch.bafu.wrz-jagdbanngebiete_select` (eidg. Wildtierschutzgebiete mit Routennetz, BAFU) | Ebene „Wildruhezonen und Wildschutzgebiete“ (Standard aus): Rasterkacheln wie veröffentlicht, über den Kachel-Speicher (Host `wmts.geo.admin.ch` schon freigegeben), Legende nach dem amtlichen Legendenbild, Link wildruhezonen.ch | WMTS des Bundes kostenlos (<https://www.geo.admin.ch/en/wmts-available-services-and-data>), Quellenangabe laut `layersConfig`: „Kt. [BAFU]“ bzw. „BAFU“. **Vektordaten nicht eingebaut:** Wildruhezonen-Download über geodienste.ch mit kantonalen Nutzungsbedingungen (teils „Freie Nutzung“, teils mit Quellenangabe, nicht einheitlich); Wildtierschutzgebiete wären „Opendata BY“, aber nur zusammen sinnvoll | zur Laufzeit |

Nicht verwendet: OSM `piste:type=skitour`/`hike` (die amtlichen, wildtiergeprüften swisstopo-Routen sind vollständiger und
geprüft); ASTRA `ch.astra.winterwanderwege` und `ch.astra.schneeschuhwanderwege` (Opendata BY, signalisierte Winterwege –
Kandidat für einen nächsten Schritt); swisstopo `ch.swisstopo.unterkuenfte-winter` (OGD, Winterunterkünfte).
