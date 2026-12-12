# Datenquellen und Lizenzen

Abrufdatum für alle Einträge: 2026-12-12 (Phase 1). Wird mit jeder Pipeline-Phase ergänzt.

| Quelle | Verwendung | Lizenz / Bedingungen | Quellenangabe in der Karte |
|---|---|---|---|
| swisstopo WMTS `ch.swisstopo.pixelkarte-farbe` | Basiskarte Landeskarte | Kostenlose Geodaten des Bundes (OGD), Nutzung frei mit Quellenangabe — <https://www.swisstopo.admin.ch/de/nutzungsbedingungen-kostenlose-geodaten-und-geodienste> | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swissimage` | Basiskarte Luftbild | wie oben | „© swisstopo“ |
| swisstopo WMTS `ch.swisstopo.swisstlm3d-wanderwege` | Overlay Wanderwegnetz | wie oben | „© swisstopo“ |
| AWS Open Data „Terrain Tiles“ (Terrarium), <https://registry.opendata.aws/terrain-tiles/> | nur 3D-Darstellung, keine Kennzahlen | Offene Daten mehrerer Quellen (u. a. SRTM, EU-DEM); Attribution laut <https://github.com/tilezen/joerd/blob/master/docs/attribution.md> | „Relief: Mapzen Terrain Tiles“ (sichtbar, sobald 3D aktiv) |

## Geplant (ab Phase 2)

| Quelle | Verwendung | Lizenz |
|---|---|---|
| OpenStreetMap über Overpass API | Routenverläufe (`route=hiking`), Wegnetz | ODbL 1.0 — „© OpenStreetMap-Mitwirkende“, in der Karte sichtbar, sobald Tracks angezeigt werden |
| swisstopo `api3.geo.admin.ch/rest/services/profile.json` | Höhenprofil, Auf-/Abstieg | swisstopo OGD, Quellenangabe |
