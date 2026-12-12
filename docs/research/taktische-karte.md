# Taktische Ansicht für die Wandertourenplanung

Stand: 2026-12-12. Recherche ohne Code-Änderungen.

Kennzeichnung der Belege:
- **[V]** = Quelle in dieser Recherche direkt abgerufen und gelesen.
- **[S]** = nur aus Suchtreffer-Zusammenfassung bekannt, Primärseite nicht gelesen.
- **[A]** = Annahme oder Wissen aus dem Training, nicht geprüft.

Nicht geprüft wurden die Bedienoberflächen von ATAK, Gaia, CalTopo, FATMAP, White Risk, SAC-Tourenportal, Komoot, Outdooractive und OS Maps. Die Aussagen dazu sind **[A]**. Vor einer Umsetzung sollten sie anhand der Produkte selbst bestätigt werden.

## 1. Kurzfazit

- Die taktische Ansicht beantwortet vier Fragen: Wo ist es gefährlich oder hart? Wann bin ich wo? Wo komme ich im Notfall raus? Was hat sich seit der Planung geändert?
- Sie ist keine zweite Karte. Sie ist dieselbe Karte mit einer Informationshierarchie. Die Route steht im Vordergrund, der Kontext (Gelände, Wetter, Sperrungen) liegt in abschaltbaren Ebenen dahinter.
- Alles Gezeigte stammt aus amtlichen oder offenen Daten und trägt eine Quelle samt Datum. Berechnete Werte (ETA, Sonnenstand, Steigung) sind als «Schätzung» markiert. Erfundene Wege oder KI-Routen gibt es nicht.
- Das Gefahrenprofil kommt aus Gelände (Hangneigung ≥30°, Exposition, Höhe), Wetter, Lawinenbulletin und Sperrungen. Es entsteht entlang der Route als farbiger Streifen unter dem Höhenprofil.
- Die Zeitachse ist das Herzstück. Sie verbindet Profil, Checkpoints mit ETA, Sonnenuntergang, Wetterfenster und letzte ÖV-Abfahrt.
- Notausstiege und ÖV-Anschluss sind Pflicht, weil sich Planung auf «Plan B» stützt. Sie werden aus Wegnetz, Haltestellen und Hütten berechnet, nicht geraten.
- Im Sommer gilt: Lawinen- und Schneedaten sind meist irrelevant, Gewitter, Hitze, Wegsperrungen und Tageslicht zählen. Im Winter und Frühjahr kommen Hangneigung und SLF-Bulletin dazu. Die Ansicht schaltet saisonal um.
- Datenschutz und lokal-first: Alle Abrufe laufen direkt vom Browser zu den Bundesdiensten. Die Route selbst verlässt das Gerät nicht, sofern nur Kachel- und Wetter-Abfragen mit gerundeten Koordinaten gemacht werden.

## 2. Elemente der Ansicht (priorisiert)

### Muss

**M1. Route mit Höhenprofil und Cursor-Kopplung.** Scrubben im Profil bewegt einen Marker auf der 3D-Karte und umgekehrt. Sicherheitsnutzen: Kritische Stellen werden Metern zugeordnet. Quelle: eigene Routendaten plus swissALTI3D und AWS-Terrain, im Projekt bereits vorhanden [A].

**M2. Kennzahlen.** Distanz, Auf- und Abstieg, höchster Punkt, Zeit nach Norm-Formel, Schwierigkeit (SAC-Skala). Zeit ist als «Schätzung nach Formel X» beschriftet. Die SAC-Skala steht nur dort, wo ein Datensatz sie liefert, sonst «unbekannt». Quelle: eigene Berechnung [A].

**M3. Hangneigung ≥30° als Kartenebene.**
- Warum: Gelände ab 30° ist die Grundlage der Lawinenbeurteilung und zeigt Absturz- und Steinschlagexposition.
- Datensatz: «Hangneigungsklassen ab 30 Grad», Layer `ch.swisstopo.hangneigung-ueber_30`. Vier Klassen nach SLF-Empfehlung, abgeleitet aus swissALTI3D und ausländischen DEMs bei 10 m Auflösung. **[V]** (api3.geo.admin.ch, Legende). Die Klassengrenzen stehen nur in einem Legendenbild, nicht im Text. Vor der Übernahme müssen die Werte aus dem Bild abgelesen werden.
- Zugriff: WMTS über `wmts.geo.admin.ch`, Rasterkacheln PNG. **[A]**: Im abgerufenen Capabilities-Ausschnitt (erste 100 000 von rund 1,78 Mio. Zeichen) kam der Layer nicht vor. Die vollständige Datei wurde nicht gelesen. Der Layername selbst ist belegt, der WMTS-Endpunkt muss noch mit einem Testabruf bestätigt werden.
- Lizenz: swisstopo OGD, kostenlos nutzbar, Quellenangabe Pflicht **[S]**.
- Hinweis: Der erste Layername `ch.swisstopo-karto.hangneigung` ist falsch (404/400 **[V]**).

**M4. Wetter entlang der Route.** Stündliche Prognose für Start, Gipfel, Ende mit Höhenkorrektur. Gewitterrisiko und Wind haben Vorrang vor Temperatur. Quelle: Open-Meteo, bereits im Projekt [A]. Zusätzlich MeteoSchweiz (siehe S3). Beide Quellen werden nebeneinander gezeigt, wenn sie sich widersprechen.

**M5. Sonne und Tageslicht.** Zeit von Sonnenauf- und -untergang, letzte sichere Rückkehrzeit, Schattenwurf im 3D-Gelände per Zeitregler. Berechnung aus Datum und Position (astronomisch), keine externe Quelle nötig. [A]

**M6. Sperrungen und Umleitungen.**
- Warum: Gesperrte Wege sind das häufigste Planungsrisiko im Sommer (Murgänge, Steinschlag, Bauarbeiten).
- Datensatz: «Sperrungen / Umleitungen Wanderwege und Wanderland Schweiz» (ASTRA/SchweizMobil), täglich aktualisiert, über geo.admin.ch als API und Download, Quellenangabe Pflicht, Kontakt wegsperrungen@schweizer-wanderwege.ch **[S]**. Die Datensatzseite selbst lieferte 403 (nicht gelesen).
- Einschränkung: Ein Hinweis von 2020 nennt die flächendeckende Erfassung als im Aufbau. Neuere Metadaten enthalten einen Vollständigkeits-Vorbehalt **[S]**. Die Ansicht muss daher «Keine Sperrung gemeldet» statt «Weg frei» schreiben.
- Zugriff: Layer-ID und Abruf per REST-Identify oder WMTS noch offen. **[A]**

**M7. Notausstiege und nächste ÖV-Haltestelle.** Für jeden Punkt der Route: nächste erreichbare Haltestelle, Gehzeit, nächste Abfahrt. Quelle: transport.opendata.ch (im Projekt), Haltestellenkoordinaten. Die Gehzeit wird aus dem Wegnetz berechnet und als Schätzung markiert. Offen: Die Rate-Limits und CORS von transport.opendata.ch wurden nicht geprüft. [A]

**M8. Quellenleiste.** Dauerhaft sichtbar: Quelle und Abrufdatum jeder aktiven Ebene. Bei Wetter und Lawinen zusätzlich Ausgabezeit.

### Soll

**S1. SLF-Lawinenbulletin (Winter/Frühjahr).**
- Zugriff: `https://aws.slf.ch/api/bulletin/caaml/v{3,4,5}/{de|fr|it|en}/{json|geojson}`. Parameter `activeAt`, Listen-Endpunkte mit `limit`/`offset`. **[V]** (OpenAPI-Seite, nur die ersten 100 000 von rund 293 000 Zeichen gelesen).
- Lizenz: CC BY 4.0 laut OpenAPI-Seite. **[V]** Die SLF-Dienstseite verlangt deutlich sichtbare Quellenangabe «WSL-Institut für Schnee- und Lawinenforschung SLF» und weist darauf hin, dass für manche Daten Kosten entstehen können, und dass es keinen Bereitschaftsdienst gibt. **[S]**
- Offen: CORS-Header nicht geprüft. Falls kein CORS, braucht es einen kleinen lokalen Proxy (passt zur lokal-first-Architektur der Desktop-App, im reinen Web-Build nicht).
- Darstellung: Gefahrenstufe 1–5 je Warnregion, Höhengrenze, Expositionen, Problemtyp. Kein Eigenurteil, kein «sicher». Der Bulletin-Text bleibt verlinkt.

**S2. Wildruhezonen und Wildschutzgebiete.**
- Warum: Rechtlich bindende Zonen im Winter, empfohlene Zonen im Sommer. Verstoss schadet dem Wild und kann gebüsst werden.
- Zugriff: Daten über geodienste.ch (Geobasisdatenmodell «Wildruhezonen» MGDM 195.1/195.2, Version 2.1) mit WMS und WFS. **[S]** Eine eigene Layer-ID auf geo.admin.ch wurde **nicht** bestätigt. Swisstopo verweist für aktuelle Daten auf die BAFU-Plattform wildruhezonen.ch. **[S]** Kantonale WMS/WFS existieren, nicht einheitlich.
- Aufwand: Hoch, weil WMS statt WMTS und Datenstand je Kanton verschieden. Empfehlung: zuerst Ebene aus dem Skitourenlayer von swisstopo (`ch.swisstopo-karto.skitouren`, enthält laut Legende verbindliche und empfohlene Wildzonen) prüfen, danach Direktabruf von geodienste.ch. **[S]**

**S3. MeteoSchweiz Open Data.** Seit Mai 2025 schrittweise als OGD freigegeben, CC BY. Dateizugriff über STAC (`data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-local-forecasting` u. a.). Abfrage pro Standort (API) ist laut MeteoSchweiz erst ab Q2 2026 geplant. **[S]** Prüfen, ob dieser Stand inzwischen erreicht ist. Bis dahin ist Open-Meteo die praktikable Quelle.

**S4. Checkpoints mit ETA.** Frei setzbar auf der Route, mit Pufferzeit. ETA wird aus Gehzeit-Formel und Startzeit berechnet und als «Schätzung» markiert. Umkehrzeit («Umkehrpunkt spätestens um hh:mm») ist ein berechneter Wert, kein Befund.

**S5. Hütten und Wasser.** Hüttenstatus (offen/geschlossen), Telefon, Betten. Quelle SAC-Hüttendaten: **nicht verifiziert**, ob ein offener Datensatz existiert. Im Projekt vorhandene POIs (OSM-Herkunft [A]) bleiben mit Quelle «OSM, ODbL» gekennzeichnet. Hüttenstatus nie als Echtzeitwert darstellen.

**S6. Gefahrenkarten (Naturgefahren).** Gefahrenkarten gibt es kantonal. Eine bundesweite WMTS-Ebene wurde nicht verifiziert. **[A]** Nur als Link «Kantonale Gefahrenkarte öffnen» einplanen, nicht als eigene Ebene.

### Kann

- **K1.** Mobilfunkabdeckung. Das BAKOM führt eine Abdeckungskarte. Ein offener Datensatz mit Browser-Zugriff wurde nicht geprüft. **[A]** Ohne harte Daten weglassen. Nie schätzen.
- **K2.** Gelände-Analyse wie Exposition (Nord/Süd), Wölbung oder Sicht aus swissALTI3D. Nur wenn der Rechenaufwand im Browser tragbar ist.
- **K3.** Gelände-Download für Offline-Nutzung, inklusive aller aktiven Ebenen. Pro Ebene wird das Abrufdatum gespeichert, damit veraltete Offline-Daten als «Stand vom …» angezeigt werden.
- **K4.** Alternative Variante der Route aus vorhandenen Wegen (kein Neu-Routing). Nur Auswahl aus dem Bestand, nie Generierung.
- **K5.** Druck- oder PDF-Tourenblatt mit Quellen und Notfallnummern (144, 1414 Rega, 112).

### Nutzungsbedingungen geo.admin.ch (gilt für M3, M6, S2, S3)

- Freie Daten dürfen genutzt, verbreitet, bearbeitet und kommerziell verwendet werden. Einzige Bedingung ist die Quellenangabe, bei einzelnen Datensätzen mit besonderem Wortlaut. **[S]**
- Die Abfragelimits der Bundesdienste wurden zum 1.1.2025 verdoppelt. Die neuen Zahlen und die Fair-Use-Regeln stehen nicht auf der abgerufenen Seite, nur der Verweis auf die FSDI-Nutzungsbedingungen. **[V]** Für die App: Kacheln cachen, keine Massenabrufe.
- CORS und Kachelabruf für WMTS wurden nicht per Browser-Test geprüft. **[A]** Test mit `fetch` aus dem Frontend ist ein Muss, bevor die Architektur fixiert wird.

## 3. Layout-Vorschlag (Desktop ca. 1440 px)

### Zustand A: Übersicht (keine Route gewählt)

```
+------------------------------------------------------------------------------+
| Wanderrouten Schweiz        [Suche]            [Ebenen v] [Hell|Taktisch] [?] |
+-----------------+------------------------------------------------------------+
| FILTER          |                                                            |
| Region          |                    3D-KARTE                                |
| Länge / Höhe    |        (Routen als dünne Linien, Cluster ab z<10)         |
| Schwierigkeit   |                                                            |
| Saison          |                                                  [N] [3D] |
| Liste (Treffer) |                                                  [+] [-]  |
| - Route A  12km |                                                            |
| - Route B  ...  |                                                            |
+-----------------+------------------------------------------------------------+
| Quellen: swisstopo (Stand ...) · Open-Meteo · SLF (Stand ...)                 |
+------------------------------------------------------------------------------+
```

### Zustand B: Route gewählt

```
+------------------------------------------------------------------------------+
| <- Zurück   Route X                 [Ebenen v] [Hell|Taktisch]               |
+-----------------+------------------------------------------------------------+
| KENNZAHLEN      |                                                            |
| 14,2 km  +980 m |                  3D-KARTE                                  |
| max 2.340 m     |        Route, Cursor ●, Gefahrensegmente (rot/gelb)        |
| ~5 h 10 (Schätz)|        Hütten, Haltestellen, Notausstiege                  |
| SAC T2          |                                                            |
| ----------      |   +----------------------------+   Ebenen:                |
| WARNUNGEN       |   | Hangneigung ≥30° [ ]       |   [x] Route               |
| ! Sperrung km 6 |   | Wildruhezonen    [ ]       |   [ ] Hangneigung         |
| ! Gewitter 15h  |   | Sperrungen       [x]       |   [x] Sperrungen          |
| ----------      |   +----------------------------+   [ ] Wildruhe            |
| WETTER (Start/  |                                                            |
| Gipfel/Ende)    |                                                            |
| ÖV: Halt X 4min |                                                            |
+-----------------+------------------------------------------------------------+
| PROFIL: Höhe über Strecke, Risikostreifen darunter, Cursor ═══●═══            |
| 0 km        4          8          12        14,2   (Hover: Höhe, Neigung)     |
+------------------------------------------------------------------------------+
| Quellen: ... · Abruf: 12.12.2026 08:14 · Alle Zeiten sind Schätzungen         |
+------------------------------------------------------------------------------+
```

### Zustand C: Tag geplant

```
+------------------------------------------------------------------------------+
| Route X · Sa 14.06.2026 · Start 07:30         [Plan teilen/Drucken]          |
+-----------------+------------------------------------------------------------+
| ZEITPLAN        |                  3D-KARTE (Sonne/Schatten für Zeitregler)  |
| 07:30 Start     |        Checkpoints 1..n mit ETA-Beschriftung               |
| 09:40 Hütte A * |        Notausstiege (Rhombus), Umkehrpunkt (Flagge)        |
| 12:10 Gipfel    |                                                            |
| 15:30 Ende      |   Zeitregler: [07]----[o]------------------[20]  Sonne ↓ 20:48|
| Puffer 2 h 10   |                                                            |
| Umkehr spät. 13:30|                                                          |
| Letzte ÖV 18:12 |                                                            |
+-----------------+------------------------------------------------------------+
| PROFIL mit Zeitachse (ETA je km), Wetterband (Gewitter/Wind), Dunkelheit      |
+------------------------------------------------------------------------------+
```

### Farb- und Symbollogik

- Route: eine Farbe (kräftig, nicht rot), gleiche Strichstärke in allen Zuständen. Rot ist für Gefahren reserviert.
- Gefahrensegmente: gelb = Achtung (Hangneigung ≥30° im Querungsbereich, Sperrung nahe), rot = Handlung nötig (Sperrung auf der Route, Gewitterfenster). Nie nur Farbe: zusätzlich Schraffur oder Symbol (für Farbenblinde, Druck).
- Hangneigung folgt der Klassenfarbgebung von swisstopo (nicht eigene Skala). **[A]** Legendenbild noch zu prüfen.
- Symbole: Wenige Formen nach APP-6-Logik (Form = Kategorie, Farbe = Status). Vorschlag: Kreis = Ort (Hütte, Gipfel), Raute = Notausstieg, Quadrat = Verkehr (Haltestelle, Parkplatz), Dreieck = Warnung. Keine Militärsymbolik, kein Freund/Feind-Rahmen. **[A]**
- Beschriftung: Kurz, in Schweizer Hochdeutsch, Einheiten immer dabei (m, km, h).

### Dunkler «taktischer» Modus

- Dunkelgrauer Hintergrund, nicht Schwarz. Kartenfarben abgedunkelt und entsättigt, Route und Warnungen bleiben hell. Kontrast Text/Hintergrund mind. 4,5:1.
- Kein reines Rot auf Dunkel (flimmert). Orange/Amber für Warnung, Rot nur gesättigt-hell.
- Optional Nachtmodus mit Rotlicht-Variante für Stirnlampe. **[A]**
- Hinweis: swisstopo-Raster-Layer lassen sich nur per CSS-Filter abdunkeln, was Farben verfälscht. Hangneigungs-Klassen verlieren dabei ihre Bedeutung, also im Dunkelmodus die Ebene mit eigener Legende darstellen. **[A]**

### Aufräumregeln nach Zoomstufe (Richtwerte, **[A]**)

| Zoom | Sichtbar |
|---|---|
| ≤ 9 | Routen als Cluster/Punkte, keine Beschriftungen ausser Regionen |
| 10–12 | Routenlinien, Hütten, Bahnhöfe, Hauptwege; Ebenen nur auf Wunsch |
| 13–14 | Alle POIs der gewählten Route, Notausstiege, Sperrungen; Beschriftung nach Priorität |
| ≥ 15 | Wegmarken, Parkplätze, Wasser, Profilcursor mit Details |

Allgemein: Pro Bildschirm höchstens drei aktive Zusatzebenen. Beschriftungskollisionen nach Priorität lösen (Warnung > Hütte > Haltestelle > Rest). Alles Nicht-Gewählte bei Routenwahl auf 30 % Deckkraft.

## 4. Interaktionen

- **Profil-Scrubbing:** Cursor auf Profil bewegt Marker auf Karte, Kamera folgt sanft. Umgekehrt: Klick auf Route setzt Cursor. Anzeige am Cursor: km, Höhe, Neigung, ETA, Abstand zum nächsten Notausstieg.
- **Zeitregler:** Verschiebt Sonne und Schatten im 3D-Gelände und zeigt Wetter für die Stunde. Dunkelheit wird im Profil grau hinterlegt.
- **Risikosegmente:** Klick auf ein rot/gelbes Segment öffnet den Grund mit Quelle und Abrufdatum (z. B. «Hangneigung ≥30°, swisstopo» oder «Sperrung gemeldet, ASTRA/SchweizMobil, Stand …»).
- **Checkpoints:** Setzen per Klick, Verschieben per Ziehen. ETA und Puffer bis Sonnenuntergang und letzter ÖV-Abfahrt werden live aktualisiert. Umkehrzeit als eigener Marker.
- **Notausstiege:** Automatisch vorgeschlagen aus bestehendem Wegnetz zur nächsten Haltestelle oder Strasse. Jeder Vorschlag zeigt Länge und Höhenunterschied und gilt als Schätzung. Der Nutzer bestätigt oder verwirft sie.
- **Nächster ÖV von jedem Punkt:** Rechtsklick/Langdruck auf Karte zeigt nächste Haltestelle, Gehzeit, nächste drei Abfahrten (transport.opendata.ch). Offline wird «Fahrplan nicht verfügbar, Stand …» angezeigt.
- **Mobilfunk:** Nur anzeigen, wenn ein offener Datensatz verifiziert ist (siehe K1). Sonst keine Ebene.
- **Warnbanner:** Neue Meldung seit der Planung (Sperrung, Gefahrenstufe, Gewitterwarnung) erzeugt beim Öffnen des Plans eine sichtbare Änderungsliste.

## 5. Was die Ansicht NICHT tun darf

- Keine KI-erzeugten oder interpolierten Wege, keine «Abkürzungsvorschläge» ausserhalb des Wegnetzes. Nur Daten aus Wegnetz, Routenbestand, amtlichen Quellen.
- Kein «sicher», «begehbar», «frei» als Aussage. Nur «Keine Meldung vorhanden, Stand …». Fehlende Daten werden als «keine Daten» gezeigt, nicht als «ok».
- Keine eigene Lawinenbeurteilung oder Gefahrenstufe. Das SLF-Bulletin wird originalgetreu und mit Link zum Volltext gezeigt. Hangneigung ≥30° ist ein Geländehinweis, kein Urteil.
- Berechnete Werte (ETA, Notausstiegszeit, Sonnenstand, Umkehrzeit) tragen das Wort «Schätzung» oder ein Tilde-Zeichen und die Formel in einem Tooltip.
- Quelle und Abrufdatum jeder Ebene bleiben immer sichtbar, auch im Vollbild und im Druck.
- Kein stilles Fallback: Fällt eine Quelle aus, zeigt die Ebene «nicht verfügbar», nicht leere oder alte Daten ohne Datum.
- Keine Werbung, keine Tracker, keine Weitergabe der Route an Dritte. Wetter- und ÖV-Abfragen nur mit gerundeten Koordinaten.
- Kein Ersatz für Karte, Kompass, Bulletin und eigene Beurteilung. Dies steht einmal gut sichtbar in der App, nicht in Fussnoten.

## 6. Offene Prüfpunkte vor der Umsetzung

1. WMTS-Test für `ch.swisstopo.hangneigung-ueber_30` und `ch.swisstopo-karto.skitouren` samt CORS aus dem Browser.
2. Layer-ID der Sperrungen auf geo.admin.ch und das Feldschema.
3. Wildruhezonen: Direktabruf geodienste.ch (WMS/WFS) auf CORS und Lizenz prüfen.
4. SLF-API: CORS prüfen, V5 GeoJSON als Ziel wählen.
5. MeteoSchweiz: Stand der Punktabfrage (ab Q2 2026 angekündigt).
6. SAC-Hüttendaten und BAKOM-Mobilfunkabdeckung: Existenz offener Datensätze klären.
7. Legendenwerte der Hangneigungsklassen aus dem Legendenbild ablesen.
8. Aktuelle Request-Limits der geo.admin.ch (FSDI-Nutzungsbedingungen).

## 7. Quellenliste (abgerufen am 2026-12-12)

| Quelle | URL | Status |
|---|---|---|
| SLF Bulletin API (OpenAPI, CC BY 4.0) | https://aws.slf.ch/api/bulletin/caaml | gelesen (Teil) |
| SLF Datendienst | https://slf.ch/en/services-and-products/slf-data-service | Suchtreffer |
| Layer Hangneigung ≥30° (Legende/Metadaten) | https://api3.geo.admin.ch/rest/services/api/MapServer/ch.swisstopo.hangneigung-ueber_30/legend?lang=de | gelesen |
| Hangneigung auf opendata.swiss | https://ckan.opendata.swiss/dataset/hangneigungsklassen-ab-30-grad | Suchtreffer |
| WMTS Capabilities geo.admin.ch | https://wmts.geo.admin.ch/EPSG/3857/1.0.0/WMTSCapabilities.xml | Teil gelesen |
| Fair-Use-Änderung geo.admin.ch | https://geo.admin.ch/en/change-limits-fair-use | gelesen |
| swisstopo OGD-Nutzungsbedingungen | https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices | Suchtreffer |
| FSDI-Nutzungsbedingungen | https://www.geo.admin.ch/en/general-terms-of-use-fsdi | Suchtreffer |
| Schutzgebiete und Wild (swisstopo) | https://www.swisstopo.admin.ch/en/protected-areas-and-wildlife | Suchtreffer |
| Wildruhezonen geodienste.ch | https://www.geodienste.ch/services/wildruhezonen/info | Suchtreffer |
| BAFU Wildruhezonen-Plattform | https://www.wildruhezonen.ch | Suchtreffer |
| Schneesportkarten-Legende 2025 | https://www.swisstopo.admin.ch/dam/de/sd-web/DJwmYnst75Bt/S-Karten_Legende_120x280_DFIE_2025.pdf | Suchtreffer |
| Sperrungen/Umleitungen Wanderwege | https://ckan.opendata.swiss/dataset/sperrungen-umleitungen-wanderwege-und-wanderland | 403, nur Suchtreffer |
| MeteoSchweiz Open Data | https://www.meteoswiss.admin.ch/services-and-publications/service/open-data.html | Suchtreffer |
| MeteoSchweiz STAC (Lokalprognose) | https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-local-forecasting | Suchtreffer (v0.9 gesehen) |
| MeteoSchweiz Forecast-Doku | https://github.com/MeteoSwiss/opendata-forecast-data | Suchtreffer |
| Open-Meteo, transport.opendata.ch | https://open-meteo.com, https://transport.opendata.ch | nicht neu geprüft |

Nicht recherchiert (nur Hintergrundwissen, **[A]**): ATAK/CivTAK, Gaia GPS, CalTopo, FATMAP, White Risk, SAC-Tourenportal, Komoot, Outdooractive, OS Maps, NATO APP-6, Normen zu Anzeige-Gestaltung (z. B. MIL-STD-2525 / APP-6 als Symbolvorbild).
