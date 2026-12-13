# Entscheide zur Prüfung durch Jan

Wunsch Jan (2026-12-12): Bei offenen Fragen nicht warten, sondern die bestmögliche Lösung umsetzen und hier
festhalten. Am Projektende gehen wir die Liste durch: Hätte Jan anders entschieden? Wenn ja, was ändern wir?

Spalten: **Wo** (Datei, Funktion oder DECISIONS-Nr.), **Frage**, **Umgesetzt**, **Alternativen**, **Folgen einer
Änderung**.

## 2026-12-12

1. **Satellitenbild bei der Vegetation** – TODO „Vegetation fotorealistisch“, später DECISIONS.
   - Frage: Früher „ohne Satellitenbilder“, jetzt „Vegetation in Kombination mit Satellitenbildern nachbilden“.
   - Umgesetzt: SWISSIMAGE dient nur als Vorlage für Farben, Arten und Übergänge der simulierten Vegetation;
     gezeigt wird kein Foto, Wege werden nie daraus abgeleitet.
   - Alternative: Luftbild direkt als Bodentextur unter der 3D-Vegetation.
   - Folgen: Textur wäre fotorealistischer, braucht aber viel Speicher/Kacheln und lädt nach.
2. **Bergbahnen aus dem lokalen OSM-Auszug statt Overpass** – DECISIONS Nr. 75, `pipeline/lifts.py`.
   - Umgesetzt: Geofabrik-Auszug (Stand 2026-12-11, gleich wie die Routen), keine Netzlast.
   - Alternative: Overpass (aktueller, aber Last auf fremdem Server); swissTLM3D „übrige Bahnen“ (volles
     TLM-Paket, mehrere GB).
3. **Seile an Masten auf Bodenhöhe** – DECISIONS Nr. 75.
   - Umgesetzt: Masthöhen fehlen in OSM (2 von 7'185); Seil wird eher zu tief gezeichnet statt Höhen zu erfinden.
   - Alternative: typische Masthöhe (z. B. 15–25 m) als gekennzeichnete Schätzung.
4. **Fussweg als Luftlinie: Faktor 1,3 bei 4 km/h** – DECISIONS Nr. 77, `src/logic/access.ts`.
   - Nur wenn kein Weg über das Wanderwegnetz gefunden wird; immer als „Luftlinie, Schätzung“ beschriftet.
   - Alternative: Fussweg-Routing über das Strassennetz (neue Quelle oder Backend nötig).
5. **„Mein Zuhause“: Koordinaten auf ~100 m gerundet an den Routing-Dienst** – DECISIONS Nr. 74.
   - Alternative: exakte Koordinaten (genauere Fahrzeit) oder nur Ortsmitte (mehr Privatsphäre).
6. **„Mein Zuhause“: ÖV-Reisezeit nur für die geöffnete Route** – DECISIONS Nr. 74.
   - Alle Routen auf einmal braucht eine eigene Verbindungssuche (RAPTOR) auf GTFS – offen im Rust-Plan.
   - „Typischer Werktag“ = nächster Di–Do ab 07:00, Feiertage nicht berücksichtigt.
7. **Kein Filter „höchstens x min mit dem Auto“** – DECISIONS Nr. 74; nur Sortierung. Offen in TODO.
8. **Routen-Strichelung nach Wegkategorie statt Wegart** – DECISIONS Nr. 72.
   - Wanderweg durchgezogen, Berg-/Alpinwanderweg gestrichelt; Pfad/Fahrweg braucht Graph-Erweiterung (offen).
9. **Nicht zuordenbare Abschnitte (4,1 % der km) grau gepunktet „ungeprüft“** – DECISIONS Nr. 72.
   - Alternative: ganz ausblenden oder in Routenfarbe zeigen.
10. **Eigene Routen im Wanderjahr ohne Region/Kanton/SAC** – DECISIONS Nr. 73 (nicht geraten).
    - Alternative: Region/Kanton aus der Lage ableiten (wäre echt ableitbar; SAC bliebe leer).
11. **Einstellungen: Kachel-Obergrenze nur angezeigt (2 GB), nicht einstellbar** – DECISIONS Nr. 76. Offen in TODO.
12. **Saison nicht gespeichert, jeder Start mit aktuellem Monat + 2** – `src/logic/filterstate.ts`.
    - Alternative: letzte Auswahl merken.
13. **Testversion für morgen früh** – Release-Ablauf (TODO „Vor dem nächsten Release“).
    - Umgesetzt: Desktop-App lokal neu gebaut und gestartet (Linux, Debug). Sind über Nacht alle Checks grün,
      wird v0.6.0 als Testversion getaggt und auf origin gepusht (Meilenstein), damit der Release-Bau für
      macOS/Windows/Linux läuft.
    - Alternative: nur lokal testen, Push erst nach Jans Test.
14. **GPX für die Wanderuhr** – `src/logic/gpx.ts`, Test `tests/gpx-real.test.ts` (alle 998 Routen).
    - Umgesetzt: Spur = begangener Original-Track (nicht die auf das Wegnetz eingerastete Zeichnung; Abweichung
      höchstens 31 m), verdichtet mit den Höhenpunkten des Profils alle ~10 m; Höhen entlang der Strecke statt vom
      nächstgelegenen Punkt; bei Hin-und-zurück der Rückweg angehängt; Wegpunkte Start, Ziel bzw. Umkehrpunkt.
      Ergebnis: Länge aller Routen ±5 %, Aufstieg bei allen ausser einer Route ±15 %, höchstens 1'727 Punkte.
    - Alternativen: eingerastete Linie exportieren (näher am Wegnetz, aber Reihenfolge bei geteilten Stücken
      müsste neu gebaut werden); weniger Punkte für sehr alte Geräte (Ausdünnen).
    - Bekannt: In Tunneln stammen die Profilhöhen vom Gelände darüber (z. B. Märjelensee) – wie in der App.
      7 Lücken über 500 m in Routen aus mehreren Teilstücken bleiben als gerade Verbindung (so im OSM-Track).
15. **Öffnungszeiten: eigener Parser statt Bibliothek, Feiertage nur 1.1./25.12.** – DECISIONS Nr. 79,
    `src/logic/openinghours.ts`.
    - Nicht auswertbare Angaben erscheinen als Rohtext „nicht ausgewertet“; fehlende als „ungeprüft – beim Betrieb
      nachfragen“.
    - Alternativen: `opening_hours.js` (~100 kB, vollständiger); kantonale Feiertage einbauen.
16. **Taktische Karte: Luftbild als versteckte Prüfoption behalten** – DECISIONS Nr. 78, `src/map/overlays.ts`.
    - Unter „Ebenen“ > „Prüfen“, standardmässig aus, nicht gespeichert, nicht vorgeladen.
    - Alternative: Luftbild ganz entfernen.
17. **Hangneigung über 30° als amtliche swisstopo-Rasterebene** (standardmässig aus) – DECISIONS Nr. 78.
    - Alternative: selbst aus Höhendaten rechnen (mehr Aufwand, gleiche Quelle).
18. **SLF-Lawinenbulletin und Sperrungen noch nicht eingebunden** – DECISIONS Nr. 78; Quellen geprüft, für die
    Desktop-App fehlen Host-Freigaben (Rust) bzw. kurze Cache-Gültigkeit. Offen in TODO.
19. **Kartenvorlieben neu (`wr.map.v3`), nur die 3D-Wahl übernommen** – damit das Wegnetz bei allen sichtbar ist.
20. **Wetter (Nr. 80):** **Open-Meteo statt MeteoSchweiz Open Data direkt** – MeteoSchweiz liefert ICON-CH nur als GRIB2 (Backend nötig).
    Alternative: eigener Dienst/Rust-Dekoder in der Desktop-App.
21. **Wetter (Nr. 80):** **Abfragepunkt = höchster Punkt je Abschnitt** – Gewitter/Wind/Kälte vorsichtig bewertet; Hitze in tieferen Teilen
    eines steilen Abschnitts bis ~2 °C unterschätzt. Alternative: Mittelpunkt oder zwei Punkte je Abschnitt (doppelte
    Datenmenge).
22. **Wetter (Nr. 80):** **Abschnitte ~2,5 km, höchstens 12** – Alternative: feiner (mehr Punkte, mehr Daten) oder nach Gelände (Grat,
    Pass) statt nach Länge.
23. **Wetter (Nr. 80):** **Schwellen und Gewichte** (siehe Nr. 80) sind Faustregeln; UV nie „ungünstig“, Kälte als eigene Gefahr ergänzt
    (Dezember-Planung), Schnee wie Regen gewichtet.
24. **Wetter (Nr. 80):** **UV und Tage 6–7 aus `best_match`** (gröber, beschriftet). Alternative: Tage ohne ICON-CH gar nicht bewerten.
25. **Wetter (Nr. 80):** **Empfehlung:** Suche 05:00–12:00, nicht vor Sonnenaufgang − 30 min, Ziel ≥ 30 min vor Sonnenuntergang, Vorschlag
    erst ab 30 % und 1 Punkt weniger Risiko; „Übernehmen“ stellt auf „Am Start um“ um (auch wenn vorher „Losfahren
    um“ gewählt war). Bei ÖV kann der tatsächliche Start durch den Fahrplan früher liegen.
26. **Wetter (Nr. 80):** **Regler-Bereich 04:00–16:00** und Entprellung 0,45 s; Wetter folgt beim Ziehen sofort als Vorschau (verschobener
    Plan), Verbindungen erst nach der Pause.
27. **Wetter (Nr. 80):** **Profil-Band oben im Diagramm** (7 px), Liste im Tagesplaner bei „alles unauffällig“ eingeklappt.
28. **Wetter (Nr. 80):** **Sonnenaufgang** zusätzlich in der bestehenden Tagesabfrage (`daily=…,sunrise,sunset`): verändert die URL, der
    1-h-Cache lädt einmal neu.
29. **Haltestellen (Nr. 81):** **Fahrplanjahr 2027 statt 2026** – `pipeline/stops.py` `timetable_year`: heute (12.12.2026) gilt noch 2026 für einen
    Tag; gewählt wird ab einer Woche vor dem Wechsel das neue Jahr (Wanderungen liegen in der Zukunft).
    Alternative: streng das am Abrufdatum gültige Jahr.
30. **Haltestellen (Nr. 81):** **Eine Datei statt Kacheln** – 1,0 MB gzip (Grenze ~3 MB). Alternative: Kacheln je Region (weniger Laden beim
    ersten Zoom, mehr Code).
31. **Haltestellen (Nr. 81):** **Richtungen = Headsign der abfahrenden Fahrten, höchstens 6** – Rest als „+n weitere“. Keine Angabe, wie oft
    oder an welchen Tagen eine Linie fährt (Jahresfahrplan, Tage nicht ausgewertet). Alternative: Fahrten je
    typischem Werktag/Sommertag zählen (Kalender auswerten).
32. **Haltestellen (Nr. 81):** **Route ↔ Haltestelle:** Namensgleichheit bis 1,5 km, sonst nächste Haltestelle bis 400 m. Alternative: nur
    Namensgleichheit (dann bei abweichender OSM-Schreibweise keine Hervorhebung).
33. **Haltestellen (Nr. 81):** **Kachel-Symbole ersetzt** (`ov-station*`, `tk-stop` werden entfernt, sobald stops.json geladen ist); Seil-/
    Standseilbahn-Haltestellen als Raute zusätzlich zu den OSM-Stationen von Nr. 75 (beide klickbar, Station geht vor).
34. **Haltestellen (Nr. 81):** **Zoomstufen:** Bahn/Metro/Schiff ab 10,5, Bus/Tram/Bergbahn ab 13 (wie die bisherigen Bus-Quadrate).
35. **Haltestellen (Nr. 81):** **Linienmarke:** reine Zahlen bei Zügen mit Kategorie („S 5“, „CC 64“), bei Bus/Tram nur die Nummer; Bergbahnen
    und Schiffe tragen im Fahrplan interne Nummern (z. B. „GB 2444“, „BAT 3310“) – so gezeigt, nicht verschönert.
36. **Wegnetz (Nr. 82):** **Wegart/Belag als Abschnitte statt im Attributbyte** – Nr. 82, `trailgraph.py`.
    - Umgesetzt: Abschnitte entlang der Kante; Kanten und IDs bleiben wie Format 1.
    - Alternative: Kanten an jedem Wegart-/Belagswechsel teilen (wie Entwurf Nr. 78).
    - Folgen: deutlich mehr Kanten (≈ 3×), neue IDs → Snapping (Nr. 72), Zugänge und Ziele neu rechnen.
37. **Wegnetz (Nr. 82):** **Zuordnung `objektart` → Wegart** – „2m Weg“ = Fahrweg, „1m Weg“ = Pfad, alle Strassenbreiten = Strasse.
    - Alternative: Breite mitführen (z. B. „3m Strasse“ als Nebenstrasse getrennt) oder „2m Weg“ neutral als „Weg
      2 m“ benennen.
    - Hinweis: Viele bekannte Bergwege sind in swissTLM3D „2m Weg“ (First → Bachalpsee → Faulhorn 91 % Fahrweg).
38. **Wegnetz (Nr. 82):** **Kostenfaktor 1,5 für „gemieden“, beide Vorlieben zusammen nicht multipliziert** – `ways.ts` `PREF_FACTOR`.
    - Alternativen: 2 (stärker meiden), Produkt 2,25 für Hartbelag-Strassen, einstellbarer Regler.
    - Folgen: Mit 1,5 bleiben Umwege moderat (≤ 50 % mehr Gehzeit).
39. **Wegnetz (Nr. 82):** **Belag „ungeprüft“ wird nicht gemieden** – fehlender Wert ≠ Hartbelag.
40. **Wegnetz (Nr. 82):** **Steigung: Mittel je ≈ 50-m-Fenster, Klassengrenzen wie Nr. 78, Rohhöhen ohne Glättung** – Kanten unter 20 m
    ungeprüft.
    - Alternative: geglättete Höhen (wie Gehzeit) – ruhiger, aber kurze steile Stufen verschwinden.
41. **Wegnetz (Nr. 82):** **Farben der Steigungsebene: Lila-Abstufung, „flach“ fast unsichtbar** – damit Gelb/Rot/Blau eindeutig die
    Kategorie bleiben.
    - Alternative: Ampelfarben grün → rot (intuitiver, aber verwechselbar mit Bergwanderweg rot).
42. **Wegnetz (Nr. 82):** **Wegstücke in gespeicherten Routen nicht abgelegt** – Speicherformat (Browser und Rust) unverändert.
43. **Offline (Nr. 83):** **Offline-Paket als Einzelkacheln von den swisstopo-Servern** – Nr. 83. BGDI verlangt für Offline-Nutzung den
    Downloadservice, für die Vektorkacheln gibt es keinen. Umgesetzt: nur auf Klick, 4 Kacheln/s, ganze Schweiz
    standardmässig nur bis 12 (wie bisher), feiner nur entlang der Routen; ab 13 Hinweis. Alternativen: bei
    swisstopo (info@geo.admin.ch) nachfragen bzw. Erlaubnis holen; Paket einmal bauen und als Release-Datei
    verteilen (Plan Phase 4 – Weitergabe erlaubt laut OGD, aber Abruf wäre derselbe); Zoom 13/14 ganz sperren.
    Folgen: Ohne Klärung bleibt das Risiko einer Sperre bei vielen Nutzern mit „ganze Schweiz bis 14“.
    **Jan 13.12.2026:** bei swisstopo nachfragen – Anfrage am 13.12.2026 gesendet, Antwort wird in `docs/ANFRAGEN.md`
    gespeichert und dann umgesetzt.
44. **Offline (Nr. 83):** **Routenrand 0,5 km auf Zoom 14** – `src/logic/offline.ts` `ROUTE_MARGIN_M`. 1,5 km (wie beim Vorladen der
    gewählten Route) hätte bei Zoom 13 81 % der Schweiz bedeutet. Alternative: 1 km (9'440 statt 7'623 z14-Zellen).
45. **Offline (Nr. 83):** **Tempo 4 Kacheln/s, 2 gleichzeitig** – `PackRun::default`. Standard-Paket ≈ 2 h. Alternativen: 10/s
    (≈ 50 min), 1/s (≈ 8 h). Die Zahlen der BGDI-Limite waren nicht lesbar.
46. **Offline (Nr. 83):** **Übersicht automatisch beim Start auch in Rust** – wie bisher ungefragt (≈ 300 MB beim ersten Start).
    Alternative: erst nach Zustimmung in den Einstellungen. **Jan 13.12.2026: bestätigt – beim Start automatisch laden.**
47. **Offline (Nr. 83):** **„Veraltet“-Faustregeln** – OSM-Auszug 90 Tage, swissTLM3D 400 Tage, Kacheln 90 Tage (wie Gültigkeit).
    Keine amtlichen Fristen; gekennzeichnet als Faustregel.
48. **Offline (Nr. 83):** **Service-Worker: Netz zuerst für data/** – nie alte Routen online; dafür beim langsamen Netz kein
    Geschwindigkeitsgewinn. Alternative: zuerst gespeichert, im Hintergrund erneuern (schneller, eine Sitzung
    Verzug).
49. **Offline (Nr. 83):** **Obergrenze-Auswahl 1–32 GB** – feste Stufen statt freier Eingabe.
50. **Offline (Nr. 83):** **SLF-Freigabe nur Pfad `/api/bulletin/`** – andere SLF-Endpunkte (z. B. Schneehöhen) bräuchten eine neue
    Freigabe.
51. **Routen/SLF/CI (Nr. 85–87):** **Strichelung nach Wegart statt nach Kategorie** (Nr. 85, ersetzt ENTSCHEIDE Punkt 8) – Kategorie nur noch über die
    Farbe. Alternative: Kategorie-Strichelung behalten und Wegart nur in der Klick-Info.
52. **Routen/SLF/CI (Nr. 85–87):** **Unbekannte Wegart wird wie Pfad gezeichnet** (vorsichtigere Lesart; heute 0 km). Alternative: eigenes Muster.
53. **Routen/SLF/CI (Nr. 85–87):** **Platz und Verbindung durchgezogen** (8 km). Alternative: wie Pfad.
54. **Routen/SLF/CI (Nr. 85–87):** **Hohle Linie erst ab Zoom 11 in der Übersicht** (darunter zu dünn), gewählte Route immer hohl.
55. **Routen/SLF/CI (Nr. 85–87):** **Übersicht grösser:** grob gzip 0,61 → 0,77 MB beim Start (+27 %). Alternative: kurze Wegart-Stücke < 10 m in
    der Übersicht dem Nachbarn zuschlagen (weniger Features, aber kleine Abweichung von den Daten).
56. **Routen/SLF/CI (Nr. 85–87):** **SLF: Flächen nur, solange das Bulletin gültig ist** – abgelaufen oder offline ohne gültige Kopie keine Farben,
    nur Hinweis. Alternative: alte Ausgabe blass mit Warnung zeigen.
57. **Routen/SLF/CI (Nr. 85–87):** **SLF: Farbe der Region = höchste Stufe der Region** (wie die SLF-Karte über `fill`); Höhen- und Tageszeit-
    Unterschiede nur im Info-Fenster.
58. **Routen/SLF/CI (Nr. 85–87):** **SLF: Link auf die Bulletin-Webseite** statt auf die PDF-Schnittstelle (lieferte nur einen Platzhalter).
59. **Routen/SLF/CI (Nr. 85–87):** **SLF: Statusfeld oben mittig** in der Karte, solange die Ebene an ist (verdeckt bei schmaler Karte etwas Karte).
60. **Routen/SLF/CI (Nr. 85–87):** **SLF: Gültigkeit = Schnittmenge aller Regionalteile**, 30 min Speicherdauer, alle 5 min Prüfung.
61. **Routen/SLF/CI (Nr. 85–87):** **Sperrungen nicht gebaut** – Quelle vorhanden, aber Dauer nur Freitext und ohne Änderungsdatum. Entscheid: bauen
     mit wörtlicher Dauer und „Stand der Abfrage“, oder warten.
62. **Routen/SLF/CI (Nr. 85–87):** **CI: `cargo fmt` nur unter Linux**, clippy/test auf allen drei Systemen; Ubuntu „latest“ (24.04) statt 22.04 wie
     im Release-Bau.
63. **Gelände/Vegetation (Nr. 84):** **Realistisch als Standard** – Alternative: Papierkarte als Standard, Realismus zuschaltbar. Folge: Wege/Schrift
    auf dunklerem Wald etwas weniger kontrastreich.
64. **Gelände/Vegetation (Nr. 84):** **Schneegrenze/Grünlinie je Monat sind typische Werte, keine aktuelle Schneelage** – Alternative: SLF-Schneehöhen
    (Messnetz) oder Satelliten-Schneebedeckung tagesaktuell (neue Quelle, Desktop-Host).
65. **Gelände/Vegetation (Nr. 84):** **Saison der Karte = Saisonfilter** (heutiger Monat, sonst Mitte der Auswahl) – Alternative: eigener Datumsregler.
66. **Gelände/Vegetation (Nr. 84):** **3D-Bäume Standard aus** – Alternative: an bei Desktop mit GPU; oder ganz entfernen.
67. **Gelände/Vegetation (Nr. 84):** **Baumart aus Höhenstufe abgeleitet** (Laub/Nadel/Lärche ohne Artdaten) – Alternative: nur ein Baumtyp.
68. **Gelände/Vegetation (Nr. 84):** **Licht 2D von Nordwesten, 3D von der Nachmittagssonne** – Alternative: überall Sonnenstand (2D wirkt dann bei
    Licht aus Süden „umgekehrt“).
69. **Gelände/Vegetation (Nr. 84):** **Felsschraffur/Geröllpunkte leiser im realistischen Modus** – taktisch noch sichtbar; Alternative: unverändert.
70. **Fotos (Nr. 88):** **swisstopo-Archivfotos zugelassen** („Attribution-Swisstopo“ auf Commons = swisstopo OGD, frei mit Quellenangabe,
    wie die übrigen swisstopo-Daten der App). Viele sind historische Terrestrische Aufnahmen (schwarz-weiss) – passend
    benannt, aber nicht immer „schön“. Alternative: nur CC0/PD/CC BY/CC BY-SA (dann 14 Orte weniger).
71. **Fotos (Nr. 88):** **Radius 300 m und Namenspflicht** für Commons-Geosuche (Vorgabe „z. B. ≤ 300 m“). Kamera-Koordinaten liegen oft
    am Aufnahmeort, nicht am Gipfel; deshalb zusätzlich Name im Titel oder in der Kategorie. Folge: wenige Treffer
    (54 von 395 geprüften Orten). Die Regel lässt auch Fotos zu, die einen gleichnamigen Ort zeigen (z. B. „Kohlestollen
    Sonnenberg“ beim Gipfel Sonnenberg, ein Gebäude „Martinsberg“) – Alternative: nur Kategorie-Treffer oder Titel mit
    Gipfel-Stichwort. Alternative: grösserer Radius (1 km) bei Name im Titel.
72. **Fotos (Nr. 88):** **P18 ohne Abstandsgrenze zum Aufnahmeort**: ein Wikidata-Bild zeigt den Ort, ist aber oft von weit weg
    aufgenommen (z. B. Pizzo Erra, 1,2 km). Geprüft wird nur die Wikidata-Koordinate des Objekts (≤ 1 km).
73. **Fotos (Nr. 88):** **Wikidata-Verknüpfung über OSM** (`wikidata`, ersatzweise `wikipedia`) – falsche OSM-Tags werden nur über die
    1-km-Prüfung abgefangen.
74. **Fotos (Nr. 88):** **Alle benannten OSM-Gipfel nur mit P18** (keine Geosuche ausserhalb der Routen: ≈ 7'300 Anfragen mehr). Ein
    Gipfel ohne Wikidata-Bild zeigt beim Klick „Kein freies Foto gefunden“, auch wenn Commons Fotos hätte.
75. **Fotos (Nr. 88):** **Rundumblick:** Augenhöhe 60 m über dem gezeichneten (überhöhten) Gelände, Neigung 80°, 36 s je Umdrehung,
    reduzierte Bewegung 8 Schritte – Werte bitte am echten Bildschirm beurteilen (in der Testumgebung nur Software-
    Rendering). Alternative: Augenhöhe 2 m (wirklich „stehend“, dann verdeckt naher Fels oft die Sicht).
76. **Fotos (Nr. 88):** **Galerie höchstens 8 Bilder** je Route, bei mehr zuerst Gipfel und Seen.
77. **Fotos (Nr. 88):** **Geosuche nur teilweise abgearbeitet / User-Agent:** Mit dem vorgegebenen User-Agent ohne Kontaktangabe erlaubt
    Wikimedia 10 Anfragen/min; die Geosuche für alle ≈ 1'250 Orte dauert so ≈ 2½ h. Dieser Lauf hatte ein Budget von
    350 neuen Anfragen (Gipfel und Seen zuerst); der Rest ist „nicht geprüft“ (`stats.geo_unchecked`) und wird mit
    `python -m pipeline.photos` (alles im Cache bleibt, nur Neues wird gefragt) nachgeholt. Vorschlag: im User-Agent
    die öffentliche Projekt-URL (`+https://github.com/Agent4Forensic/wanderrouten-schweiz`, wie die Desktop-App)
    angeben → 200 Anfragen/min erlaubt, Abstand dann 0,5 s. **Jan 13.12.2026: Fotosuche zurückgestellt** – Geosuche ist
    vollständig, User-Agent bleibt ohne Kontaktangabe.
78. **Fotos (Nr. 88):** **Vorschaubild 500 px gespeichert, Galerie 250 px** (Standard-Thumbnail-Stufen von Wikimedia, damit der Server
    keine neuen Grössen rechnen muss).
79. **Zoom (Nr. 89):** **Überhöhung fest 1,0** statt zoomabhängig 2,6 → 1,15. Alternative: fest 1,15 oder 1,5 (Alpen im
    Überblick plastischer, aber nicht massstabsgetreu).
80. **Zoom (Nr. 89):** **3D-Gelände nur bis Höhenstufe z12** (keine springenden Gipfel). Alternative: z13 (≈ 13 m,
    feinere Grate, aber ≈ 11'000 statt ≈ 2'800 Kacheln für die ganze Schweiz vorladen, ≈ 700 MB).
81. **Farben (Nr. 92):** **Wanderwege in Erdtönen** (Ocker / Umbra / Schieferblau) statt Gelb / Rot / Blau. Alternative:
    alle Wege in einer Farbe, Kategorie nur über Strichart (ruhiger, aber Strichart zeigt schon die Wegart, Nr. 85);
    oder Originalfarben der Markierung (vertraut, aber laut und Rot wie Gefahr).
