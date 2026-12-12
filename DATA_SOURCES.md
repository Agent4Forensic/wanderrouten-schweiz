# Datenquellen und Lizenzen

Abrufdatum für alle Einträge: 2026-12-12 (Phase 1). Wird mit jeder Pipeline-Phase ergänzt.

| Quelle | Verwendung | Lizenz / Bedingungen | Quellenangabe in der Karte |
|---|---|---|---|
| swisstopo WMTS `ch.swisstopo.pixelkarte-farbe` | Basiskarte Landeskarte | Kostenlose Geodaten des Bundes (OGD), Nutzung frei mit Quellenangabe — <https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste> | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swissimage` | Basiskarte Luftbild | wie oben | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swisstlm3d-wanderwege` | Overlay Wanderwegnetz | wie oben | „© swisstopo“ |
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
