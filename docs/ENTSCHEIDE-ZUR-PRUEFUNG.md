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
82. **Bäume (Nr. 90):** **Rohdaten statt WMTS-Bilder der LFI-Ebenen.** Umgesetzt: COG-Übersichtsstufen (20 m / 8 m) über HTTP-Range.
   Alternative: volle Auflösung (10 m / 1 m; LERC-komprimiert → bräuchte `imagecodecs`/GDAL in der Pipeline).
   Folge: feinere Lücken und Höhen, aber grössere Downloads und neue Abhängigkeit.
83. **Bäume (Nr. 90):** **Resampling der Übersichtsstufen ungeprüft.** Die COGs sagen nicht, wie die Übersichten gerechnet wurden
   (Mittel, kubisch oder nächster Nachbar). Folge: Kronenhöhen eher geglättet. Alternative wie Punkt 1.
84. **Bäume (Nr. 90):** **Lärche bleibt Ableitung.** Stichprobe (5 Orte) deutet darauf, dass der Mischungsgrad Lärchen als Nadelholz
   zählt; amtlich nicht bestätigt. Alternative: Laubanteil über 1700 m als Lärche deuten. Folge: falls die Annahme
   falsch ist, zu viele/zu wenige goldene Lärchen im Herbst.
85. **Bäume (Nr. 90):** **Bäume ausserhalb der Waldflächen** (Feldbäume, Hecken, Ufergehölz) aus Höhenmodell + Mischungsgrad,
   Schwellen 5 m / 50 % Kronendach. Alternative: nur swisstopo-Einzelbäume (wie bisher) oder Lebensraumkarte
   Gehölze (BAFU). Folge: deutlich mehr Bäume im Tal, realistischer, aber mehr Leistung.
86. **Bäume (Nr. 90):** **Luftbildfarbe 50–55 % beigemischt, ×1,35 aufgehellt** (wie Nr. 84). Alternative: reine Luftbildfarbe
   (fotonäher, aber Schatten im Luftbild färben Kronen dunkel) oder nur Helligkeit.
87. **Bäume (Nr. 90):** **Laub-Ein/Aus der Luftbildfarbe** (`leafOn`) nach typischem Laubaustrieb/Laubfall – Ableitung, keine Messung.
88. **Bäume (Nr. 90):** **Detailstufen:** alle Bäume bis 500 m, dann ausgedünnt auf 35 % bei 1,6 km, Kronen breiter; Quadrate 420 m.
   Alternative: weniger ausdünnen (dichter am Horizont, langsamer) oder Kronen als Billboards (schneller, flacher).
89. **Bäume (Nr. 90):** **Vorbereiten ab Zoom 13 für 2,2 km Radius** (unsichtbar, Vorladen erlaubt). Folge: etwas Rechenzeit und
   Speicher schon vor den Bäumen; dafür kein Aufbau beim Reinzoomen. Alternative: erst ab z14 (spart Arbeit, aber
   Bäume wachsen dann sichtbar nach).
90. **Bäume (Nr. 90):** **Datenablage `data/veg` im Projekt (nur Testgebiet, 3,0 MB).** Für alle Routen ≈ 180 MB – nicht ins Repo/Paket.
   Vorschlag: Bau per Pipeline, Ablage im lokalen App-Speicher; das braucht eine Änderung in der Rust-Vorlade-Logik
   (`crates/wr-net/src/pack.rs` / `src/map/tilecache.ts`, daran arbeitet ein anderer Agent – **nicht angefasst**):
   ein zusätzlicher Pakettyp „veg“ mit Blöcken `13/x/y.{png,jpg}`, ausgeliefert über `wrtile://veg/…`, und in
   `src/map/vegtiles.ts` nur die Basis-URL umstellen.
91. **Bäume (Nr. 90):** **Kein neuer Host in `config.rs`:** Die App lädt nichts Neues aus dem Netz (nur lokale Dateien). Die Pipeline
    nutzt `data.geo.admin.ch` (STAC/COG) und `wmts.geo.admin.ch` direkt (Pipeline läuft nicht über wr-net).
92. **Bäume (Nr. 90):** **Kahle Laubbäume** heller grau-braun (0,50/0,46/0,42) und 28 % schmaler statt dunkler Kugeln – Gestaltung.
93. **Bäume (Nr. 90):** **Kronen-Meshes leichter** (nah 6 Seiten × 5 Ringe = 54 statt 77 Dreiecke, fern 4 × 2 = 12 statt 20). In
    SwiftShader brachte das kaum Zeit (Grenze ist dort offenbar Füllrate/Pixel, nicht Dreiecke); auf echter GPU
    hilft es beim Vertex-Durchsatz. Alternative: alte Meshes (runder aus der Nähe).
94. **Bäume (Nr. 90):** **Höhenkarte 512²** (≈ 20 m Pixel bei ≤ 10 km Gebiet; das 3D-Gelände selbst hat seit Nr. 89 nur z12 ≈ 26 m).
    Alternative 1024² wie vorher (kein sichtbarer Gewinn, 4× Rechenaufwand beim Neuzeichnen).
95. **Bäume (Nr. 90):** **Standard „Bäume in 3D“ bleibt aus:** im Software-GL-Test weiterhin ≈ 1,8× längere Frames. Entscheid auf echter
    GPU (Desktop-App) durch Jan.
96. **Planer (Nr. 93):** **Bahnkette**: Abschnitte werden zu einer Fahrt verbunden, wenn sie in gleicher Richtung fahren und die
   Stationen ≤ 100 m auseinander liegen (max. 4). Alternative: nur einzelne OSM-Abschnitte (Firstbahn wäre drei
   Fahrten). Folge: selten könnten zwei getrennte Bahnen an einem Ort zusammengefasst werden; man kann dann den
   Abschnitt auf „zu Fuss“ stellen.
97. **Planer (Nr. 93):** **Fahrzeit einer Kette = Summe der OSM-`duration` je Abschnitt** (Firstbahn 21+21+3 = 45 min), nur wenn jeder
   Abschnitt 2 Stationen hat. Fahrplan (transport.opendata.ch, Firstbahn 25 min) hat Vorrang. Alternative: nur
   Fahrplan. Folge: OSM-Werte können vom Fahrplan abweichen; im Text immer „laut OSM“ und „Abfahrtszeiten
   ungeprüft“.
98. **Planer (Nr. 93):** **Varianten nur mit Bahnen nahe Start/Ziel/Wendepunkt** (≤ 1,5 km Luftlinie, ≥ 150 m Höhe, ≥ 20 min gespart,
   bis 4 Kandidaten je Richtung mit echter Gehzeit). Alternative: grössere Radien. Folge: weit entfernte Bahnen
   erscheinen nur unter „Bahnen in der Nähe“, nicht als Variante.
99. **Planer (Nr. 93):** **„Gleicher Weg zurück“ mit Bahn**: Variante „hinauf mit Bahn“ macht aus „Gleicher Weg zurück“ einen Rundweg
   (hinauf mit Bahn, zu Fuss zurück zum Start); „beides“ bleibt hin und zurück mit Bahn. Alternative: Varianten
   nur bei „Ende am Ziel“. Folge: Variante ändert die Endart; das steht in der Liste sichtbar.
100. **Planer (Nr. 93):** **„mit Bahn“ für einen Abschnitt** sucht Bahnen mit Stationen ≤ 1 km von beiden Punkten; bei mehreren wählt
   man aus einer Liste. Stationen werden bis 300 m ans Wegnetz gehängt (Fussweg bis zur Station „nicht
   eingerechnet“, sichtbar). Alternative: 150 m wie bei Suche. Folge: Station First (OSM) und „First (Oberjoch)“
   (swissNAMES3D) gelten als gleicher Ort.
101. **Planer (Nr. 93):** **Bergbahn-Zugang aus „Wege hierher“ fügt die Fahrt hinauf automatisch ein** (Talstation wird Start, Toast
   sagt es). Alternative: nur Bergstation als Start. Folge: der ganze Tag beginnt sofort im Tal.
102. **Planer (Nr. 93):** **Parkplatz**: öffentliche Parkplätze aus OSM (bestehende access-Daten Typ 4) ≤ 1,5 km vom Start, nächster
   vorgewählt, Liste zur Wahl (z. B. „Auto- & Carparkplatz Talgüetli“ bei Grindelwald Grund). Keine Gebühr,
   keine Kapazität angezeigt („Gebühr ungeprüft“). Alternative: Fahrt zum Start ohne Parkplatz. Folge: ohne
   Parkplatz in OSM Hinweis „Parkplatz vor Ort suchen“.
103. **Planer (Nr. 93):** **Streckenwanderung mit Auto**: liegt das Ende > 2 km vom Parkplatz, ÖV-Rückfahrt zum Parkplatz; sonst Fussweg.
   Alternative: immer Fussweg. Folge: bei fehlender Verbindung steht ein Hinweis.
104. **Planer (Nr. 93):** **Speicherformat 2 mit `a`/`b`/`mode`** für alte Leser (`mode: "back"` nur für zwei Punkte ohne Bahn, sonst
   „oneway“). Alternative: neues Format ohne Altfelder. Folge: ein älterer App-Stand zeigt Routen mit Bahn
   vereinfacht (A → B), verliert aber nichts. Keine Rust-Änderung, nur ein Rust-Test dazu.
105. **Planer (Nr. 93):** **Talfahrt mit Sesselbahn**: Hinweis „ob erlaubt, ungeprüft“, Bahn wird trotzdem angeboten. Alternative:
    Sesselbahnen talwärts ausschliessen. Folge: Nutzer muss vor Ort prüfen.
106. **Planer (Nr. 93):** **Textfarben der Wegarten im Planer** an Nr. 92 angepasst (Ocker/Umbra/Schieferblau, Umbra als Text etwas
    dunkler `#7a4630` für Kontrast); kein Rot mehr. Alternative: genau `#8a5236`. Folge: leicht dunkler als die
    Linie.
107. **Planer (Nr. 93):** **Tagesplan pro Abschnitt eine Zeile** (auch Zwischenpunkte und Wendepunkt sichtbar), ohne Pausen gerechnet,
    Gehzeiten nach Schweizer Formel. Alternative: zusammengefasste Fussstrecken. Folge: längere Zeitleiste.
108. **Planer (Nr. 93):** **Pins**: A, B, C … nach Zeile; Stationspunkte in Petrol. Klick auf Pin setzt keinen neuen Punkt.
109. **Vorladen (Nr. 91):** **Vorladen bis zur feinsten Stufe (14), nicht nur z+1/z+2.** Gewählt, weil ein schneller Zoom von 10 auf 15 in
   einem Zug sonst die Stufen 13/14 aus dem Netz holt (gemessen: genau diese Kacheln fehlten).
   Alternative: nur z+1/z+2. Folge: weniger Downloads je Halt, aber sichtbares Nachschärfen bei tiefem Zoom.
   Folge des Entscheids: erster Halt in neuem Gebiet lädt 90–163 Kacheln im Hintergrund (gemessen), später keine.
110. **Vorladen (Nr. 91):** **Reihenfolge: zuerst hinein, dann Umgebung, dann hinaus.** Alternative: Umgebung zuerst (Verschieben).
   Folge des Entscheids: Reinzoomen ist zuerst gedeckt; wer direkt nach dem Halt verschiebt, sieht am Rand eher
   Nachladen.
111. **Vorladen (Nr. 91):** **Gebiet um den Mauszeiger und um die Mitte.** Alternative: nur Mitte. Folge: Mausrad auf einen Punkt am Rand
   träfe ungeladene Kacheln.
112. **Vorladen (Nr. 91):** **Desktop 8 statt 4 Ladevorgänge gleichzeitig** (Rust drosselt je Server unverändert: 4 gleichzeitig, 20/s).
   Alternative: 4 lassen. Folge: Vorladen etwa halb so schnell (gemessen ≈ 16 Kacheln/s bei 4); bei 10 s Pause war
   der Plan vorher nicht fertig.
113. **Vorladen (Nr. 91):** **Relief bis Zoom 12 im Basispaket** (≈ 950 Kacheln, ≈ 90 MB einmalig von swisstopo, gleiche Stufe wie die
   Basiskarte, also im Rahmen von Nr. 83). Alternative: bei 11 bleiben. Folge: Relief (Fels, Geröll, Schraffen) bei
   Zoom 12 in neuem Gebiet erst nach dem Vorladen.
114. **Vorladen (Nr. 91):** **Höhen z13 nicht ins Basispaket** (≈ 3'800 Kacheln, ≈ 420 MB, AWS ohne genannte Grenzen). Alternative:
   aufnehmen. Folge des Entscheids: Schattierung ab Zoom 12,5 kommt bei einem ersten Besuch aus dem Vorladen.
115. **Vorladen (Nr. 91):** **Kachel-Speicher im Arbeitsspeicher 16 Stufen** (statt 8). Alternative: 8. Gemessen: weniger erneutes
   Aufbereiten beim Rauszoomen in Zermatt (60/43 → 21/20 Kacheln), in Engelberg/Grindelwald kein klarer
   Unterschied; JS-Speicher 202–535 MB vorher, 332–759 MB nachher (SwiftShader, schwankend; Grafikspeicher nicht
   gemessen). Falls die App auf schwachen Rechnern zu viel Speicher braucht: zurück auf 8.
116. **Vorladen (Nr. 91):** **Einblenden unverändert** (Beschriftungen 300 ms, Raster 0 ms). Alternative: Raster weich (z. B. 150 ms).
   Folge: betrifft nur Luftbild und Hangneigung in 2D; kein Gewinn für die Hauptkarte.
117. **Vorladen (Nr. 91):** **Höchstens 800 Kacheln je Halt.** Alternative: kleiner (z. B. 300). Folge: in 3D mit grossem Fenster würden die
   tiefsten Stufen abgeschnitten.
118. **Vorladen (Nr. 91):** **3D-Vordergrund nicht eigens vorgeladen** (Rest 18–32 Kacheln je Zoomfolge in 3D). Alternative: Rand in 3D
    grösser (×3). Folge: etwa doppelt so viele Kacheln je Halt in 3D.
119. **Vorladen (Nr. 91):** **`.prettierignore` um `target` ergänzt**: Ein anderer Lauf hat um 08:26 ein Verzeichnis `target/` im
    Projektwurzel angelegt (`.cargo/config.toml` nennt `src-tauri/target`); Prettier prüfte dessen JSON-Dateien und
    `npm run lint` schlug fehl. Alternative: Verzeichnis löschen (nicht meins, darum nicht gelöscht).
120. **Winter (Nr. 95):** **Winter automatisch nach Saison statt eigenem Winter-Schalter.** Entscheid: Schalter „Automatisch nach Saison
   (Dez–Apr)“, an; Pisten und Touren an, Wildruhezonen aus. Alternative: ein einziger Schalter „Winter“ oder alles
   immer an. Folge: Im Sommer (Saisonfilter Mai–Nov) verschwinden die Winterlinien von selbst; wer im Sommer Pisten
   sehen will, schaltet „automatisch“ aus.
121. **Winter (Nr. 95):** **Wildruhezonen standardmässig aus.** Entscheid: aus, weil die Rasterflächen (rot/gelb) die Karte stark färben;
   jedes Tour-Fenster weist auf Wildruhezonen hin. Alternative: im Winter automatisch an. Folge: Man muss sie bewusst
   einschalten – rechtlich verbindliche Zonen sind nicht von selbst sichtbar.
122. **Winter (Nr. 95):** **Wildruhezonen als WMTS-Raster, nicht als lokale Vektordaten.** Entscheid: Raster, weil die Vektordaten kantonale,
   uneinheitliche Bedingungen haben. Alternative: Vektordaten je Kanton nach Prüfung der Bedingungen. Folge: kein Klick,
   keine Offline-Nutzung ohne vorher geladene Kacheln; Darstellung wie map.geo.admin.ch.
123. **Winter (Nr. 95):** **Nur swisstopo/SAC-Touren, keine fremden Herausgeber im Ausland.** Entscheid: 1'413 Routen (Petzl/Skitourenguru,
   DAV/ÖAV/AVS, topo.verlag) weggelassen, obwohl der Datensatz insgesamt „Opendata BY“ ist. Alternative: alle behalten
   mit deren Quellenangabe. Folge: grenznahe Touren in Frankreich/Österreich/Italien fehlen.
124. **Winter (Nr. 95):** **Pistenfarbe Rot.** Entscheid: Konvention blau/rot/schwarz gedämpft, obwohl Nr. 92 Rot für Wege meidet.
   Alternative: Rot durch Orange ersetzen. Folge: sofort lesbar wie auf dem Pistenplan; Rot bedeutet hier Pistenklasse.
125. **Winter (Nr. 95):** **Freeride = Skiroute.** OSM `freeride` wird als „Freeride/Skiroute, nicht präpariert“ gezeigt; ob markiert und
   kontrolliert, steht nicht in OSM. Folge: Hinweis „ungeprüft“ zum Zustand bleibt.
126. **Winter (Nr. 95):** **Winter-Fenster ersetzt das Wanderweg-Fenster** an Stellen, wo Piste/Tour und Wanderweg übereinander liegen.
   Alternative: Wanderweg gewinnt. Folge: Wegdetails dort nur mit ausgeschalteten Winter-Ebenen.
127. **Winter (Nr. 95):** **Datengrösse:** zusammen 11 MB (gzip 2,6 MB), nur bei sichtbarer Ebene geladen. Alternative: Vektorkacheln.
   Folge: einmal ≈ 1–2 s Laden beim ersten Einschalten im Winter.
128. **Vorladen/Bäume (Nr. 94):** **Release für das Vegetationspaket.**
   - Entscheid: Die Datei (191 MB) wird als Release-Asset `veg-v2` dieses Repos veröffentlicht. Die App lädt sie
     auf Anfrage.
   - Alternative: Die Blöcke in der App selbst aus den COGs bauen (Rust-Port). Das bedeutet ≈ 2,2 GB Rohdaten
     von data.geo.admin.ch je Rechner und viel neuer Code (LV95, TIFF, JPEG).
   - Folge: Jan muss einmal `gh release create veg-v2 …` ausführen (docs/ENTWICKLUNG.md). Die Datei liegt bis
     dahin hier: `/tmp/claude-1000/s/077258460792/scratchpad/ahead2/wr-veg-routes-v2.mbtiles`. Ohne Release
     meldet die App „noch nicht veröffentlicht“.
129. **Vorladen/Bäume (Nr. 94):** **Neue erlaubte Hosts** github.com (nur der Release-Pfad dieses Repos), release-assets.githubusercontent.com
   und objects.githubusercontent.com.
   - Entscheid: Nur für `download_file`. Die Kacheln laufen weiter nur über die bisherigen Hosts.
   - Alternative: Ein eigener Server. Den gibt es nicht.
   - Folge: Die App spricht auf Anfrage zusätzlich GitHub an.
130. **Vorladen/Bäume (Nr. 94):** **Automatischer Download beim ersten Einschalten der Bäume** (191 MB).
   - Entscheid: Ja, weil die Bäume ohne Daten nur bei Grindelwald gehen. Der Fortschritt ist in den
     Einstellungen sichtbar und lässt sich abbrechen.
   - Alternative: Nur über den Knopf in den Einstellungen laden.
   - Folge: Wer die Bäume einschaltet, lädt einmal 191 MB.
131. **Vorladen/Bäume (Nr. 94):** **Lizenzen.** LFI ist frei mit Quellenangabe. SWISSIMAGE ist swisstopo OGD.
   - Punkt zur Prüfung: Die BGDI-Nutzungsbedingungen verlangen für Offline-Nutzung den Download-Dienst statt
     WMTS. Das ist der bekannte Punkt aus Nr. 83. Die Luftbildfarben des Pakets stammen aus WMTS z14, einmalig in
     der Pipeline geholt und als gemittelte Farbe je 13-m-Zelle gespeichert.
   - Entscheid: So belassen.
   - Alternative: Die Farben aus SWISSIMAGE 10 cm über STAC beziehen. Das ist viel mehr Datenmenge.
   - Folge: Falls Jan das anders sieht, die Farben umstellen und das Paket als v3 neu bauen.
132. **Vorladen/Bäume (Nr. 94):** **Grenze 1'600 Kacheln je Halt bei Neigung** (flach 800).
   - Entscheid: 1'600, weil gemessen bis 807 nötig waren (Zermatt/Grindelwald, 840 × 695). In grossen Fenstern
     (1'920 × 1'080, Neigung 85°) wären es mehr; die Grenze schneidet dann ab, die nahen Kacheln kommen zuerst.
   - Alternative: 800 lassen. Dann fehlt ein Teil des Vordergrunds.
   - Folge: Bei einem ersten Besuch bis ≈ 200 Downloads mehr je Halt (gemessen Vorlauf 35–43 während des Zooms).
     Gedrosselt wie bisher.
133. **Vorladen/Bäume (Nr. 94):** **Bäume ab Zoom 12 vorbereiten** (`src/map/trees.ts`, laut Auftrag nur gelesen, daher nicht geändert).
   - Vorschlag: `PREPARE_ZOOM` 13 → 12. Die Vektorkacheln z13 sowie die Blöcke der Ansicht werden dann über
     `vegStore.want` vorgeladen.
   - Folge: Mehr Rechenzeit bei Zoom 12–13, solange die Bäume an sind. Wirkung nicht gemessen.
134. **Vorladen/Bäume (Nr. 94):** **Bau parallel** (Erlaubnis über den Koordinator).
   - Entscheid: `--workers 4`. Jeder Worker hält nach jeder Anfrage 0,25 s Pause, es sind also höchstens 4
     Anfragen gleichzeitig. User-Agent wie bisher. Nach dem Beenden des alten Laufs per PID setzte der Lauf aus
     dem Cache fort.
   - Gemessen: 3,3 s → 1,0 s je Block; der Engpass war das Netz, der Prozess lag bei ≈ 120 % CPU.
   - Folge: Standard bleibt `--workers 1`; 4 nur bewusst setzen.
135. **Vorladen/Bäume (Nr. 94):** **Repository ist privat** – ein Release-Asset ist ohne Anmeldung nicht
    herunterladbar, der App-Download aus `veg-v2` würde also für alle ausser Jan scheitern. Umgesetzt: kein Release
    angelegt; das Paket auf Jans Rechner direkt in den App-Ordner gelegt (`~/.local/share/ch.wanderrouten.app/veg.mbtiles`).
    Alternativen: Repository öffentlich machen; Paket auf einem anderen offenen Speicherort ablegen; nur „Datei
    wählen …“ anbieten. Folge: Bis zur Entscheidung zeigt die App anderen „noch nicht veröffentlicht“.

136. **Bergbahn-Sprechblase (Nr. 98):** Die Sprechblase wechselt nach jeder Kartenbewegung zur Station, die näher an
    der Bildmitte liegt (Tal oder Berg). Alternative: immer an der angeklickten Station bleiben.
137. **Bergbahn-Sprechblase (Nr. 98):** „In Betrieb“ heisst: laut Fahrplan fährt innert 60 Minuten eine Bahn. Der
    Fahrplan kennt keine Revisionen ausserhalb der Fahrplandaten; Quelle steht im Tooltip. Alternative: Schwelle 30 min.
138. **Bergbahn-Fahrzeiten (Nr. 98):** Unplausible OSM-Fahrzeiten werden umgedeutet (min:s bzw. Sekunden) oder
    weggelassen, Grenze 0,5–15 m/s entlang der gezeichneten Linie. Die korrigierten Werte gehen nicht an OSM zurück.
    Alternative: falsche Werte an OSM melden/korrigieren (Jan als OSM-Nutzer).

139. **Bäume/Fels (Nr. 97):** **Kronen an jedem Ufer begrenzt** (`roomField`, `vegetation.ts`). Entscheid: Kronenradius ≤ Abstand zum
   nächsten Wasser/Gebäude, überall. Alternative: nur an harten Ufern (Mauern) – die Vektorkacheln unterscheiden
   das nicht. Folge: Uferbäume etwas schlanker; überhängende Weiden an natürlichen Ufern fehlen.

140. **Bäume/Fels (Nr. 97):** **Randabstand 1,5 m (Wasser) / 1 m (Gebäude) für Stämme.** Alternative 0 m (genau auf der Linie). Folge: an
   schmalen Bächen ein schmaler baumfreier Streifen; vorher standen dort Stämme im Bach.

141. **Bäume/Fels (Nr. 97):** **Laubkronen-Form, Astgerüst, Geröllblöcke sind Gestaltung** (Formen, Lappen, Blockgrössen 0,35–1,85 m, 2,3×
   unter Wänden). Standorte und Flächen sind echt (LFI, swisstopo); Form und Blockgrösse nicht gemessen.
   Alternative: Blöcke weglassen (Geröll nur als Farbe). Folge: Geröllhalden wirken ohne Blöcke flach.

142. **Bäume/Fels (Nr. 97):** **Ferne Bäume als Ersatzbild (Sprite) statt 3D-Krone.** Ab < 14–20 px Höhe; Alternative: überall 3D
   (≈ 4–10× mehr Dreiecke, zu langsam). Folge: in der Ferne keine echte Parallaxe je Baum (nicht sichtbar).

143. **Bäume/Fels (Nr. 97):** **Bäume holen ihre Vektorkacheln selbst** (`getTile` aus `tilecache.ts`, nur gelesen, nicht geändert),
   damit die Fernstufe unabhängig von der Karte vorbereitet ist. Ist die Kachel weder im Speicher noch im
   Netz → an dieser Stelle keine Bäume (nichts erfunden). Folge: einmalig ≈ 15–20 s Aufbau bei leerem Speicher.
   Wunsch an den Kachel-Agenten (nicht angefasst): Relief- und Basis-VT z12–z14 im Vorlade-Umkreis der
   Desktop-App mitnehmen, dann gibt es auch offline Fernwald.

144. **Bäume/Fels (Nr. 97):** **Felsfarbe, Schraffur felsgrau, Schattierung stärker** (Stil, `landscape.ts`). Alternative: Stand Nr. 84.
   Folge: Fels kontrastreicher, Papier-Look unverändert (Schraffurfarbe wird beim Zurückschalten wiederhergestellt).

145. **Bäume/Fels (Nr. 97):** **Ende des Waldes bei 10–14 km Abstand.** Dahinter nur Bodenfarbe (Wald als Fläche aus Nr. 84). Alternative
   weiter (mehr Kacheln, mehr Speicher). Folge: am Horizont kein 3D-Wald, im Dunst kaum sichtbar.

146. **Beste Variante (Nr. 100):** Gewichte des Aufwands: steil 20 min/km (ab 25 %), sehr steil 45 min/km (ab
    40 %), Bahn 10 min Warten, Anbindung 0/15/40/90 min. Alternative: andere Gewichte oder ein Regler „lieber
    weniger steil / lieber kürzer“. Folge: bei knappen Fällen kann die Empfehlung kippen.
147. **Beste Variante (Nr. 100):** Die Empfehlung wird automatisch übernommen (ausser bei selbst gesetzter Bahn
    oder eigener Wahl). Alternative: nur markieren, nicht übernehmen.
148. **Beste Variante (Nr. 100):** Anbindung nach Zahl der Linien bis 600 m, nicht nach Takt (unbekannt).
    Alternative: Fahrplan-Abfrage je Haltestelle (online, langsamer).
149. **Gratwanderung (Nr. 99):** **Definition „auf dem Grat“: Gelände fällt auf beiden Seiten ab** (30 m: ≥ 4 m, 60 m: ≥ 12 m).
   Alternative: eine Seite steil und die andere nur leicht abfallend zulassen (asymmetrische Grate).
   Folge: Strenger Massstab, Hangwege zählen nie dazu. „Gratweg Riederalp–Bettmerhorn“ (0 %), Albisgrat (7 %),
   Belchenflue (3 %) und Moléson (8 %) gelten nicht als Gratwanderung.
150. **Gratwanderung (Nr. 99):** **Schwelle für „Gratwanderung“: ≥ 1 km und ≥ 10 %, oder ≥ 0,5 km und ≥ 25 %** → 96 Routen.
   Alternative: ≥ 1 km oder ≥ 15 % (Vorschlag im Auftrag) → 121 Routen. Dann zählen auch lange Höhenwege mit
   kurzem Grat dazu (Jura-Höhenweg 6 %, Via Alpina 5 %, Schynige Platte–First 7,6 %).
   Folge: Der Filter zeigt Touren mit spürbarem Gratanteil. Schynige Platte–First (1,3 km Grat) fällt heraus.
151. **Gratwanderung (Nr. 99):** **Die Schwelle legt die Pipeline fest** (`ridge.walk`), die App liest nur das Feld.
   Alternative: die Schwelle in der App, eventuell mit einem Schieber „Gratanteil ab … %“.
   Folge: Für eine neue Schwelle braucht es `python -m pipeline.ridge` (offline ca. 9 s). Dafür gibt es nur eine
   Stelle, an der die Regel steht.
152. **Gratwanderung (Nr. 99):** **Kartenhervorhebung weggelassen.** Dafür hätte src/map/layers.ts geändert werden müssen, während andere Agenten
   an der Karte arbeiten.
   Alternative: sofort in layers.ts einbauen.
   Folge: Die Abschnitte stehen vorerst nur als Text („km 3.1–5.4“) im Detail (TODO).
153. **Gratwanderung (Nr. 99):** **Neue Anfragen an swisstopo:** ca. 1'100 POST-Anfragen an profile.json, nacheinander mit 0,5 s Pause,
   User-Agent der Pipeline. Der Cache wuchs um ca. 41 MB (`pipeline/cache/http-bulk`, nicht versioniert). Darin
   liegen ca. 110 verwaiste Dateien aus einem ersten, verworfenen Ansatz (Profilpunkte statt Weglinie), ca. 2–4 MB
   (Schätzung).
   Alternative: ein lokales swissALTI3D (grosser Download).
   Folge: Ein späterer Lauf ohne Geometrieänderung braucht kein Netz.
154. **Zoomen ohne Stufenwechsel (Nr. 96):** Die Karte nimmt intern feinere Kacheln, als MapLibre wählen würde (2 Stufen in 2D, 1 Stufe in 3D).
   - **Alternative:** Vektorkacheln selbst zusammenführen (z14 → z12 ohne Vereinfachung umbauen). Das wäre sauber,
     aber viel Rechenzeit und Speicher je Kachel.
   - **Alternative:** `roundZoom` verschöbe den Wechsel nur um eine halbe Stufe.
   - **Folge:**
     - Nach jedem MapLibre-Update müssen die internen Namen geprüft werden (Test `tests/detail.test.ts`).
     - Bei Zoom 11–12 lädt der erste Besuch einer Gegend mehr z13/z14-Kacheln von swisstopo. Das läuft gedrosselt
       über `wr-net` (Nr. 43), nicht als Massendownload.
155. **Zoomen ohne Stufenwechsel (Nr. 96):** 3D nur eine Stufe feiner.
   - **Alternative:** zwei Stufen wie in 2D.
   - **Folge:**
     - In 3D wechselt unter Zoom 13 weiter etwas: kleinere Sprünge als vorher, aber neu auch beim Rauszoomen.
     - Ab 13 ist es ruhig.
     - Mit zwei Stufen war es gemessen nicht besser, bei 2–2,5× so vielen Kacheln.
156. **Zoomen ohne Stufenwechsel (Nr. 96):** Höhen bis z13 für die ganze Schweiz ins Basispaket.
   - **Alternative:** nur bis z12; z13 beim ersten Zoomen nachladen.
   - **Folge:** Download ca. 450 MB (Schätzung: 3977 Kacheln × ca. 113 kB). Bei Jan fehlen ca. 2989 Kacheln
     ≈ 340 MB, bei 4/s ca. 12,5 min einmalig von AWS (Terrain-Tiles, keine swisstopo-Last).
157. **Zoomen ohne Stufenwechsel (Nr. 96):** Beschriftungen bleiben zoomgefiltert (eigene Quelle mit normaler Stufe).
   - **Alternative:** auch Beschriftungen aus z14. Dann käme in der Übersicht viel zu viel Schrift.
   - **Folge:** Namen erscheinen beim Reinzoomen weiter stufenweise, mit MapLibres Einblendung.
158. **Zoomen ohne Stufenwechsel (Nr. 96):** Mehr Rechenzeit und Speicher werden hingenommen.
   - **Folge (Software-Grafik im Test):**
     - Zeichenzeit 2D bei Zoom 10–12: 4,0–4,6 ms statt 1,5–2,1 ms.
     - RSS 2D: bis 3,8 GB statt bis 2,4 GB.
     - RSS 3D: bis 5,0 GB statt bis 2,9 GB.
     - Der Speichervergleich ist unsicher (Vergleichsstand von früher am Tag, Bäume inzwischen geändert).
   - **Alternative:** den Cache der Detailquellen begrenzen. Dann würde beim Zurückzoomen öfter neu geparst.
159. **Rechte und Haftung (13.12.):** Die MIT-Lizenz in Cargo.toml passte nicht zu „das Projekt gehört mir“. Neu
     gilt eine eigene LICENSE: Alle Rechte bei Jan, Ansehen und private Nutzung der App erlaubt, alles Weitere nur
     mit Zustimmung; fremde Daten (swisstopo, OSM/ODbL) und Bibliotheken behalten ihre Lizenzen. Dazu kommen
     „Ohne Gewähr, eigene Gefahr“ in LICENSE und README. Als Name steht „Jan (GitHub: Agent4Forensic)“; bitte
     vollen Namen ergänzen, falls gewünscht. Kein Rechtsrat: bei Bedarf von einer Fachperson prüfen lassen.
160. **Seilbahnkabel hinter Bergen (13.12.):** Verdeckte Kabelteile werden gar nicht mehr gezeichnet (vorher blass
     durchscheinend), weil Jan den Fels als massiv sehen will.
161. **Über diese App (13.12.):** Neuer Menüpunkt „Meine Daten → Über diese App …“ mit Version, „Made in
     Switzerland“, Eigentum, „privates, nicht kommerzielles Projekt“, Haftungsausschluss, Datenquellen und der Liste
     aller mitgelieferten Programme (26 JavaScript-, 515 Rust-Pakete) samt vollständigen Lizenztexten
     (`public/third-party-licenses.txt`, erzeugt mit `npm run credits`). Ein Test schlägt fehl, sobald ein Paket mit
     unpassender Lizenz (z. B. GPL/AGPL ohne Alternative) dazukommt.
162. **Lizenzprüfung (13.12.):** Keine Verletzung gefunden. Alle mitgelieferten Pakete stehen unter freizügigen
     Lizenzen (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode-3.0, CDLA-Permissive-2.0). Fünf Rust-Pakete unter MPL-2.0
     (cssparser, selectors, dtoa-short, option-ext, cssparser-macros) werden unverändert genutzt; Hinweis und Quelle
     stehen in den Lizenztexten. r-efi (MIT/Apache/LGPL zur Wahl) wird unter MIT genutzt. Fehlende Pflicht bisher: die
     Copyright-Hinweise der Bibliotheken wurden nicht mitgeliefert, das ist jetzt behoben. Daten: Quellenangaben
     bleiben sichtbar; aus OSM abgeleitete Dateien unter `data/` bleiben ODbL (in LICENSE ausgenommen).
163. **„Made in Switzerland“ (13.12.):** Nur als Schriftzug mit Berglinie, bewusst ohne Schweizerkreuz oder Wappen
     (geschützte Zeichen). Die Angabe ist nur zulässig, wenn die App tatsächlich in der Schweiz entwickelt wird
     (Swissness-Regeln). Bitte bestätigen; sonst ändere ich sie z. B. in „Für die Schweiz gemacht“.
164. **Gipfelkreuz (Nr. 102):** Kreuz auf **jedem** benannten Gipfelpunkt der swisstopo-Karte (wie gewünscht „jedes Gipfelkreuz oder jeder Gipfelpunkt“), als Symbol. Alternative: nur echte Kreuze (OSM `summit:cross=yes`, nur 222 in der Schweiz erfasst). Folge: Kreuz heisst nicht „hier steht ein Kreuz“; das Fenster sagt nur „Name und Höhe: swisstopo“. Echte Kreuze kennzeichnen = offener TODO-Punkt.
165. **Gipfelkreuz (Nr. 102):** Sichtbar ab Zoom 12,5, bis 9 km, höchstens 400, 22 px hoch. Alternative: ab Zoom 13 / kleiner / nur unter der Maus. Folge: bei 12,5 im Säntis-Gebiet ~20–60 Kreuze im Bild; dezent, aber gut klickbar.
166. **Gipfelkreuz (Nr. 102):** Klick aufs Kreuz startet sofort den Rundblick; Klick auf den Namen öffnet erst ein Fenster mit Knopf. Alternative: auch beim Kreuz zuerst ein Fenster. Folge: ein Klick weniger; Info (Name, Höhe, Quelle) steht im Rundblick-Fenster.
167. **Gipfelkreuz (Nr. 102):** Animation nur beim Erscheinen, unter der Maus und als Schimmer bei ohnehin laufendem Zeichnen. Alternative: dauernde Animation (z. B. Fahne). Folge: dauernd würde die ganze Karte 60× pro Sekunde neu zeichnen (Bäume, Gelände) – Leistung, Akku.
168. **Gipfelkreuz (Nr. 102):** Gipfelnamen rücken ab Zoom 12,5 um eine Kreuzhöhe nach oben (zur Laufzeit). Alternative: Kreuz neben den Namen / Namen über den Kreuzen gezeichnet. Folge: Namen verdecken den Querbalken nicht; betrifft die Ebene des anderen Agenten nur zur Laufzeit.
169. **Gipfelkreuz (Nr. 102):** Rundblick ohne automatische Drehung (vorher: einmal rundum in 36 s). Alternative: Drehung behalten, Ziehen unterbricht. Folge: Jan wollte „frei umsehen“; Foto-Fenster-Knopf startet nun denselben freien Rundblick.
170. **Gipfelkreuz (Nr. 102):** Augenhöhe 1,7 m über dem höchsten Geländepunkt im Umkreis 120 m (bisher 60 m Sicherheitsabstand). Alternative: 1,7 m über dem Namenspunkt. Folge: Kamera nie im Berg; auf breiten Gipfeln steht man über dem höchsten Punkt nahe dem Namen.
171. **Wege (Nr. 101):** Planer nutzt OSM-Wege abseits des Netzes standardmässig (×1,3 teurer). Alternative: Nur auf Knopfdruck („auch nicht signalisierte Wege“). Folge: Routen können ohne Zutun über unmarkierte Pfade führen; Warnung und Kartenschrift zeigen es. Ein Schalter wäre schnell gebaut.
172. **Wege (Nr. 101):** Auch Fahrwege (`highway=track`, ~74 000 km) im Planer. Alternative: Nur Pfade/Wegspuren. Folge: Graph etwa doppelt so gross (Download je Kachel), dafür Waldstrassen und Alpwege planbar.
173. **Wege (Nr. 101):** Höhen der OSM-Wege aus Mapzen-DEM z13. Alternative: swissALTI3D (2 m) laden. Folge: Gehzeit/Steigung auf unsignalisierten Stücken grob; swissALTI3D wäre genauer, aber viele GB.
174. **Wege (Nr. 101):** Luftbild-Schätzung nur an Gipfeln ≥ 1200 m, nur 250 m vor dem Gipfel. Alternative: Alle Wege ohne OSM-Sichtbarkeit. Folge: Wenig Downloads; Treffer nur mässig (siehe Kalibrierung) – deshalb nur als Zusatz, nie als Ersatz.
175. **Wege (Nr. 101):** Gipfelmarke unter dem Punkt, Klick eigenes Fenster. Alternative: Info im Gipfel-Fenster (peakphoto/Kreuz). Folge: Kein Eingriff in die Gipfelkreuz-Arbeit; zwei Fenster je Gipfel möglich. Später zusammenlegen.
176. **Wege (Nr. 101):** Signalisiertes Netz etwas kräftiger gemacht. Alternative: Unverändert lassen. Folge: Netz bleibt dominant gegenüber den neuen dunklen Pfaden.
177. **Wege (Nr. 101):** „Schafsnase“ = Schafnase, „GG“ unklar. Alternative: –. Folge: Bitte bestätigen.
178. **Hütten (Nr. 103):** **Hotels und Gasthäuser** tragen das Zeichen „Übernachten und Essen“, auch wenn OSM kein Restaurant nennt (2'262 Hotels ohne Angabe). Im Info-Fenster steht dann „Essen: ungeprüft“. Alternative: ein eigenes Zeichen „nur Übernachten“. Ich habe es weggelassen, um bei drei klaren Zeichen zu bleiben.
179. **Hütten (Nr. 103):** **„In Wegnähe“ = 150 m** vom signalisierten Wanderwegnetz. Dörfer am Weg sind damit voller Restaurants (ab Zoom 13). Ist das zu viel, wären 80 m eine Möglichkeit oder Restaurants im Dorf erst ab Zoom 14.
180. **Hütten (Nr. 103):** **Imbiss (`fast_food`)** nur ab 1'000 m Höhe des Wegs. Darunter fehlen Kiosk und Take-away.
181. **Hütten (Nr. 103):** **Bewartete Hütte ohne Essens-Tag** = „ja, während die Hütte bewartet ist“ (OSM-Definition von `alpine_hut`). Einzelne `alpine_hut` sind in Wirklichkeit Selbstversorgerhütten (z. B. Ski- oder Clubhütten). Das sagt OSM nicht zuverlässig.
182. **Hütten (Nr. 103):** **Saison ohne Uhrzeit** („Jun-Sep“) gilt für die Karte als „offen an diesen Tagen“. Ausserhalb der Saison wird das Zeichen durchgestrichen.
183. **Hütten (Nr. 103):** **Ziel-Markierung der Route** (schwarzer Kreis) liegt auf der Zielhütte und verdeckt ihr Zeichen. Ab Zoom 14,5 ist das Haus trotzdem eingefärbt. Soll das Hüttenzeichen über der Ziel-Markierung liegen?
184. **Hütten (Nr. 103):** **Dateigrösse**: `data/huts.json` hat 3,1 MB (gzip 0,84 MB) und wird ab Zoom 9,5 geladen. Für das Offline-Paket prüfen.
185. **Ruckeln/Verdeckung (Nr. 105):** Start und Ziel der gewählten Route bleiben hinter einem Berg zu 30 % sichtbar (nicht klickbar). Alle anderen Marker verschwinden ganz. Passt das?
186. **Ruckeln/Verdeckung (Nr. 105):** Speicherdeckel 1,5 GB Sphäre plus Rest, zusammen ≈ 1,9 GB Kacheln ausserhalb der Sicht. Die Messung zeigt 2–3,5 GB mehr Prozess-RSS als ohne Sphäre. Ist das bei 30 GB RAM in Ordnung, oder lieber 1 GB?
187. **Ruckeln/Verdeckung (Nr. 105):** Die geöffnete Seilbahn-Infoblase bleibt sichtbar, auch wenn ihre Station hinter dem Berg liegt (ohne Führungslinie).
188. **Seilbahnen (Nr. 106):** **Skilifte nur mit „Pisten und Skigebiete“** – nicht schon bei „Bahn und Bergbahnen“ im Sommer. Passt das?
189. **Seilbahnen (Nr. 106):** **Betriebs-/Materialbahnen (53)**, z. B. Mettlenalp–Napf, Militärseilbahn Iffigenalp: gezeigt mit „Mitfahrt ungeprüft“, aber nicht im Planer/nicht an Routen. Viele Kleinseilbahnen nehmen auf Anfrage Leute mit – sollen sie in den Planer (mit Warnung)?
190. **Seilbahnen (Nr. 106):** **Greppon Blanc 3** (Thyon/Veysonnaz): in swissTLM3D und BAV, nicht in OSM; OSM hat dort die neue Sesselbahn „Les Chottes–La Meina–Greppon Blanc“ (6er, 2'600 P/h), swissTLM3D noch nicht. Annahme: alte Bahn ersetzt → nicht gezeigt.
191. **Seilbahnen (Nr. 106):** **Konflikte** OSM stillgelegt ↔ swissTLM3D/BAV in Betrieb (4, siehe TODO): OSM gefolgt (nicht gezeigt).
192. **Seilbahnen (Nr. 106):** **Rindertitlis** (Engelberg): swissTLM3D „ausser Betrieb“, BAV und OSM in Betrieb → gezeigt mit Hinweis.
193. **Seilbahnen (Nr. 106):** **Art-Unterschiede (11)**, z. B. Zermatt–Furi OSM Luftseilbahn ↔ swisstopo Gondelbahn: OSM-Art bleibt, swisstopo-Art im Info-Fenster. Alternativ der swisstopo-Art folgen?
194. **Seilbahnen (Nr. 106):** **BAV-Stationsnamen (28)**: Name der nächsten Haltestelle desselben Verkehrsmittels ≤ 80 m kann die Station einer Nachbarbahn sein (z. B. Attelas → „Tête de Vaux“). Im Datenfeld als `ns: "bav"` markiert, in der Karte nicht gesondert gekennzeichnet.
195. **Seilbahnen (Nr. 106):** **Médran 2 / Médran 4** (Verbier): zwei OSM-Gondelbahnen ≤ 15 m nebeneinander, swissTLM3D hat dort eine Linie. Beide gezeigt (Doppel nicht sicher belegt).
196. **Seilbahnen (Nr. 106):** Funivia Intragna–Pila–Costa: OSM-Stationshöhen (Höhenmodell) Pila 538 m > Costa 459 m – Lage der OSM-Stationen ungeprüft.
197. **Wege-Engine (Nr. 108):** **numpy und scipy** sind neu in `requirements.txt` (nur für den Luftbild-Pilot und die Prüfwerkzeuge; die Wege-Engine-Stufen 1 und 3 brauchen sie nicht). Wenn die Pipeline schlank bleiben soll: Pilot als optionale Abhängigkeit führen.
198. **Wege-Engine (Nr. 108):** **Farben**: nur OSM petrol, nur swissTLM3D pflaume. Wege, die in beiden Quellen liegen, bleiben in der bisherigen grauen Strichelung. Sollen diese auch eine Farbe bekommen?
199. **Wege-Engine (Nr. 108):** **Luftbild nicht übernommen**: 16 Fehlalarme/km² wären in der Karte ein Gewirr aus Felsbändern und Bachufern. Einverstanden, dass erst bei ≤ 0,5/km² etwas gezeigt wird?
200. **Wege-Engine (Nr. 108):** **T-Schätzung ist grob**: Gegen OSM `sac_scale` sind es 34 % exakt und 80 % auf ±1 Stufe. Signalisierte Wanderwege liegen zu 90 % bei T1–T2, Bergwanderwege zu 67 % bei T2–T3, Alpinwanderwege nur zu 35 % bei T4–T6 (meist T3). Darum steht überall „Schätzung“ und meist „Sicherheit niedrig“. Soll die Schätzung überhaupt sichtbar sein, oder nur Untergrund und Gelände?
201. **Wege-Engine (Nr. 108):** **Schwelle 900 m ü. M.**: Darunter wird nichts eingestuft (Datenmenge), dort steht „ungeprüft“.
202. **Wege-Engine (Nr. 108):** **Schalter Standard „ein“**, wie vorgegeben. Mit „aus“ plant der Planer nur auf dem signalisierten Netz und findet in den Bergen dann manchmal keine Route.
203. **Wege-Engine (Nr. 108):** **Datenmenge**: Der Graph wächst von 36,6 MB auf 40,9 MB. `data/wayclass` kommt mit 6,9 MB hinzu (451 Kacheln, nur bei Klick geladen).
204. **Wege-Engine (Nr. 108):** Rohdaten im Cache (nicht versioniert, `.gitignore` ergänzt): `pipeline/cache/tlmfull/` 5,8 GB (entpackte Dateien plus Umwandlungs-Cache), `pipeline/cache/aerial/18` 220 MB, `pipeline/cache/alti` 72 MB. Löschen, wenn Platz knapp wird; alles lässt sich neu laden.
205. **Wege-Engine, Jans Antwort (13.12.):** Die eigene T1–T6-Schätzung ist ausgeblendet; beim Klick stehen nur
     Untergrund, Gelände und Höhe (eine SAC-Angabe aus OSM bleibt sichtbar). Nicht signalisierte Wege, die Landeskarte
     und OpenStreetMap beide kennen, sind jetzt orange (vorher dunkelgrau) – neben petrol (nur OSM) und pflaume (nur
     Landeskarte).
206. **Gipfelbuch (Nr. 104):** **Kennzahl „Summe der Gipfelhöhen“** statt Aufstiegsmeter: ehrlich (aus den Daten), aber keine Leistungsgrösse. Aufstiegsmeter bräuchten den Startpunkt – kommt mit „Wanderrouten eintragen“.
207. **Gipfelbuch (Nr. 104):** **Täler und Hintergrundketten sind gezeichnet**, nur die Gipfelspitzen sind Daten. Steht unter der Grafik. Schneekappen ab 3000 m sind reine Gestaltung.
208. **Gipfelbuch (Nr. 104):** **Eigene Einträge ohne Höhe** sind erlaubt (Gipfel nicht in swissNAMES3D), erscheinen als Ring auf der Zeitachse, nicht als Spitze. Keine Höhen-Eingabe von Hand (Vorgabe „nie erfinden“) – auf Wunsch als „eigene Angabe“ ergänzbar.
209. **Gipfelbuch (Nr. 104):** **Aus der Karte** kommt die Höhe der Basiskarte (swisstopo), aus der Suche swissNAMES3D – meist identisch, Quelle wird je Eintrag angezeigt.
210. **Gipfelbuch (Nr. 104):** **Wechsel Karte ↔ Gipfelbuch lädt die Seite neu** (eigene Seite, wie gewünscht); die Kartenansicht der App beginnt danach wieder in der Übersicht.
211. **Gipfelbuch (Nr. 104):** Datum in der Zukunft wird abgelehnt; Höchstzahl 500 Einträge (Spiegel in user.db).
212. **Gipfelbuch (Nr. 104):** Jahresfilter wirkt auf Berglinie, Kennzahlen, Liste und Karte; der Titelsatz zählt immer alles.
213. **Wandersimulator (Nr. 107):** **Start-Tempo 20×** (1 h Gehzeit in 3 min). Bei 1× dauert eine 5-h-Wanderung 5 h. Anderes Start-Tempo?
214. **Wandersimulator (Nr. 107):** **Die Route startet sofort**, sobald die Kamera auf Augenhöhe ist (ohne Tasten, wie gewünscht). Bei
   „Bewegung reduzieren“ gibt es keinen Anflug, das Ablaufen läuft aber trotzdem. Oder lieber pausiert starten?
215. **Wandersimulator (Nr. 107):** **Augenhöhe auf dem gezeichneten Gelände.** Das Höhenmodell (Mapzen, ≈ 10–30 m) glättet Grate: Auf einem
   schmalen Grat steht man etwas tiefer oder schwebt neben der Kante. Angezeigt wird die Höhe aus den
   Routendaten bzw. dem Gelände.
216. **Wandersimulator (Nr. 107):** **Was ausgeblendet wird**: POI-Kreise, Stunden-Marken, andere Routen, Start/Ziel-Nadeln, Legende,
   Höhenprofil. Die gewählte Route bleibt als Linie am Boden (mit konstanter Bildschirmbreite, wirkt nahe
   breit). Soll auch sie weg?
217. **Wandersimulator (Nr. 107):** **Vorladen entlang des Tracks** reduziert das Nachladen der Karte, macht das Bild aber nicht flüssiger (siehe
   Messung). Behalten (weniger sichtbares Nachladen von Kacheln) oder weglassen? Derzeit drin.
218. **Wandersimulator (Nr. 107):** **Luftbild auf Augenhöhe**: Im Test hat das Einschalten von „Luftbild“ während des Simulators die Seite neu
   geladen (vermutlich Speicher/GPU, sehr viele Luftbildkacheln bis zum Horizont). Darum wird das Luftbild nicht
   automatisch eingeschaltet. Bitte in der App nicht während des Ablaufens einschalten, bis das geklärt ist.
219. **Wandersimulator (Nr. 107):** **Figur nach Lage der Tasten** (W/A/S/D, auf QWERTZ gleich). ←/→ drehen statt seitwärts gehen (A/D gehen
   seitwärts). Passt das?
220. **Wandersimulator (Nr. 107):** Shift = **3× schneller** (≈ 12 km/h flach). Wird es während des Simulators gedrückt, ist dies keine
   Gehzeit-Simulation mehr.
221. **Installation (Jan, 13.12.):** Jan will nichts extra installieren müssen; der Test mit sudo (Installieren/Deinstallieren des Linux-Pakets) entfällt. Die App läuft direkt als gebautes Programm; das Paket bleibt als Angebot im README, wird aber nicht weiter geprüft. Schwerpunkt bleibt: Route, Höhen und alle Informationen zur Route sehen.
222. **Berechnungen (Nr. 109):** **Neue Höhenmeter-Regel (20 m, alles gezählt)** statt Glättung + 5-m-Schwelle: näher an SchweizMobil (Median −3 %
   statt −15 %), dafür bei einzelnen Routen etwas höher als Betreiber (z. B. Eiger Trail 132 statt ≈ 90 m Aufstieg).
   Alternative: Schwelle 1 m (Median −4 %, 73 % innerhalb ±10 %).
223. **Berechnungen (Nr. 109):** **Gehzeiten steigen** im Median um 7 min (Spitze +25 min, P95), näher an den Wegweisern. Familien-Schätzung ändert
   sich bei 21 Routen.
224. **Berechnungen (Nr. 109):** **Brücken/Tunnel aus OSM:** Profilpunkte ≤ 3 m von einer OSM-Brücke/-Tunnel werden überbrückt. Ein Weg, der
   unter einer Brücke durchführt, verliert dort ggf. 10–20 m Senke (selten, wenig Wirkung). Cache 2,1 MB –
   versionieren wie den Relations-Cache?
225. **Berechnungen (Nr. 109):** **Betreiber-Abweichungen nur als Hinweis** (59 Routen), keine Werte übernommen; bei Grenzrouten (Ausland nicht im
   OSM-Auszug) gelten alle Werte nur für den Schweizer Teil. Liste unten (e).
226. **Berechnungen (Nr. 109):** GPX: Stationen nur an Start/Ziel, Hütten alle (benannt). Waypoint-Symbole Garmin-Namen („Lodge“, „Ground
   Transportation“, „Flag, Green/Red“, „Summit“).
227. **Routenansicht (Nr. 111):** **Steigungsband je ≈ 100 m statt 50 m** (wie die Planer-Liste „Steigung je 50 m“): 50 m flimmerte im kleinen
  Diagramm stark. Wenn feiner gewünscht: `GRADE_WIN_M` in `src/ui/profile.ts`.
228. **Routenansicht (Nr. 111):** **Pausen standardmässig an** (Schalter „Pausen einplanen (Schätzung)“). Im Katalog-Tagesplaner sind Pausen
  ohnehin immer drin; so sind beide gleich. Ausschalten wird gespeichert.
229. **Routenansicht (Nr. 111):** **Fels/Geröll/Gletscher im Weg-Band** nur ab 50 % Anteil und nur dort, wo die Wege-Engine rechnet (nicht
  signalisierte Wege über 900 m). Auf signalisierten Bergwegen über Fels steht deshalb „Pfad“.
230. **Routenansicht (Nr. 111):** **Gespeicherte eigene Routen**: Kennzahlen werden beim Anzeigen neu gerechnet, die gespeicherte Datei bleibt
  wie sie ist (Export enthält weiter die alten Zahlen, bis die Route neu gespeichert wird).
231. **Routenansicht (Nr. 111):** **Gipfelkreuz**: Ohne OSM-Eintrag steht nichts (nicht „kein Kreuz“). Nur 222 Kreuze in OSM Schweiz erfasst.
232. **Routenansicht (Nr. 111):** **Mini-Profil im Simulator** unter den Knöpfen (40 px). Alternative wäre das grosse Profil-Dock halb
  durchsichtig einzublenden – verworfen, verdeckt zu viel von der Augenhöhen-Sicht.
233. **README und Hinweis (Nr. 112):** **Hinweis-Zeile auf der Karte:** unten rechts über den Quellenangaben, immer sichtbar (auch im Umschauen und im
   Simulator). Alternative wäre ein Hinweis nur beim ersten Start (Toast) – bewusst nicht gewählt, weil er dann
   später fehlt.
234. **README und Hinweis (Nr. 112):** **Wortlaut Unabhängigkeit** nennt ausdrücklich swisstopo, SchweizMobil, Schweizer Wanderwege, SAC, SBB, SLF,
   MeteoSchweiz, OpenStreetMap. Annahme: lieber zu viele als zu wenige Namen.
235. **README und Hinweis (Nr. 112):** **Haftungsausschluss** ist keine Rechtsberatung; die Formulierungen folgen LICENSE.md Abschnitt 4 und ändern
   die Lizenz nicht. Eine Prüfung durch eine Fachperson wäre vor einer breiten Veröffentlichung sinnvoll.
236. **README und Hinweis (Nr. 112):** **Englisch/Französisch:** Die App bleibt deutsch; EN/FR-README sagen das und erklären die deutschen
   Menünamen in Klammern. Französische Fachbegriffe: „Suisse Rando“ für Schweizer Wanderwege, „CAS“ für SAC,
   „OFEV/IFN“, „OFT“, „MNT25“ – bitte bei Gelegenheit gegenlesen lassen.
237. **README und Hinweis (Nr. 112):** **Releases:** v0.7.0 hat nur macOS-Pakete. Das README verspricht keine Pakete je System, sondern verweist auf
   frühere Versionen oder Selbstbau. Bei 1.0 wieder alle Systeme bauen (ohne GitHub Actions nur lokal möglich,
   Mac-Build nur auf einem Mac).
238. **README und Hinweis (Nr. 112):** **Screenshots** zeigen den Stand vom 13.12. inkl. Hinweiszeile; Route jetzt Hardergrat. Welle 4 erneuert sie
   ohnehin.
239. **README und Hinweis (Nr. 112):** Rega/112 als Notfallnummern bewusst **nicht** ins README aufgenommen (wäre eine zusätzliche Tatsachenaussage);
   könnte man ergänzen.
240. **Kartenfehler (Nr. 114):** Die Bahn-Sprechblase wird in die Karte **geschoben**. Die Karte selbst bewegt sich nicht. Liegt die Station ganz
   am Rand, wird die Verbindungslinie dadurch länger. Oder lieber die Karte sanft verschieben?
241. **Kartenfehler (Nr. 114):** Station oder Hütte direkt nebeneinander: Die **Bahnstation hat Vorrang**, wenn der Klick höchstens 6 px neben ihr
   liegt. Wer die Hütte will, klickt auf die Mitte des Hüttensymbols.
242. **Kartenfehler (Nr. 114):** Gipfelklick im Planer öffnet **zuerst ein Auswahlfenster** und setzt nicht sofort einen Punkt. Sonst wäre unklar,
   ob Ziel oder Zwischenpunkt gemeint ist, und Umschauen und Gipfelbuch wären nicht erreichbar. Ein Klick neben den
   Gipfel setzt wie bisher sofort einen Punkt.
243. **Kartenfehler (Nr. 114):** Planer: Auch ein Klick auf ein **Gipfelkreuz** (das 3D-Symbol) setzt wie bisher einen Punkt an dieser Stelle, statt
   das Gipfelfenster zu öffnen. Grund: `peakcross.ts` gehört dem Gipfelkreuz-Helfer. Das Fenster kommt über den
   Gipfelpunkt oder -namen. Mit `crossAt` als Export wäre das ein Einzeiler.
244. **Kartenfehler (Nr. 114):** Wege nur OSM: Nicht auf „ab Zoom 14, dezenter“ umgestellt. Es bleibt bei Nr. 108 (ab Zoom 12, Deckkraft 0,85).
   Soll es dezenter sein?
245. **Kartenfehler (Nr. 114):** Verdeckte Kreuze: Nur 4 Stichproben aus 2 Blickwinkeln. Bei einem zweiten sichtbaren Kreuz (Wisse Schijen) löste
   mein Testklick nichts aus. Wahrscheinlich traf der Klick knapp daneben (Klickpunkt aus Messdaten), das ist aber
   nicht geprüft.
246. **Gipfelkreuz am Boden (Nr. 110):** **Stehplatz auf der gezeichneten Kuppe statt direkt am Kreuz**:
   - Wo das Mapzen-Relief seinen höchsten Punkt neben dem swisstopo-Gipfel hat, steht man auf der Kuppe.
     Gemessen am Niesen 37.6 m, am Tomlishorn, an der Schafnase und am Säntis je ≈ 39 m entfernt.
   - Der Blick geht zum Kreuz hin. Das Kreuz selbst liegt dann tiefer, bis 42 m am Tomlishorn, und ist oft erst
     beim Blick nach unten zu sehen.
   - Alternative wäre, direkt am Kreuz zu stehen. Dort füllt der Hang aber das Bild.
   - Ursache ist das Relief, nicht die Darstellung. Ein feineres DEM (swissALTI3D) würde beides zusammenbringen.
247. **Gipfelkreuz am Boden (Nr. 110):** **Sockel im Hang**: Auf steilen Gipfeln steckt der Steinsockel bergseitig sichtbar im Hang, bis 4.9 px am
   Tomlishorn in Nahsicht. Bewusst gewählt: Talseitig schwebt nichts mehr.
248. **Gipfelkreuz am Boden (Nr. 110):** **Nahes Relief in Augenhöhe**:
   - Auflösung zu Füssen höchstens z15 (Mapzen, Struktur ≈ 1.6 m je Pixel).
   - An steilen Flanken in wenigen Metern (Schafnase, Blick 90°) wirkt die Oberfläche deshalb verschwommen und
     gestreckt.
   - Löcher, Risse oder Kachelkanten wurden in keinem der 5 × 6 Bilder gefunden.
249. **Gipfelkreuz am Boden (Nr. 110):** Die Nahebene wird über MapLibre-Interna gesetzt (`_camera.applyStateChange`, `nearFarZOverride`). Fehlen sie
   nach einem MapLibre-Update, fällt es still auf die alte Darstellung zurück. Das sollte beim nächsten
   Update geprüft werden.
250. **Gipfelkreuz am Boden (Nr. 110):** Nicht geprüft: Dunkelmodus (die App hat keinen eigenen Kartendunkelmodus) und Überhöhung ≠ 1. Die Logik
   rechnet mit der Überhöhung, ein Bildtest dazu fehlt.
251. **Flüssig (Nr. 113):** Simulator und Rundblick in der App ausprobieren: Wirkt es jetzt flüssig? (Erwartung: deutlich ruhiger, gleiche
  Fernsicht.)
252. **Flüssig (Nr. 113):** Kleine Folge: Die Linien „Wege nur OSM / nur swisstopo“ (Wege-Engine) werden in Augenhöhe nur noch im Umkreis
  von etwa ±10 km um den Standpunkt gezeichnet. Weiter weg sind sie ohnehin unter einem Pixel.
253. **Flüssig (Nr. 113):** Das Vorladen um die Ansicht beginnt jetzt 250 ms nach dem Halt statt sofort. Das ist nicht sichtbar, weil das
  Vorladen ohnehin erst bei `idle` richtig startet.
254. **Flüssig (Nr. 113):** „ResizeObserver loop completed with undelivered notifications“ erscheint auch in WebKit/Playwright. Die Warnung
  des Browsers ist harmlos (nichts geht verloren, die Beobachtung folgt im nächsten Bild). Die Quelle ist nicht
  eindeutig zugeordnet. Kandidat: `calmResize` setzt in ihrem Rückruf die Canvas-Grösse per CSS. Nicht geändert.
255. **Relief gebacken (Nr. 115):** Schattierung aus swissALTI3D 2 m, fest aus Nordwest. In der App bei Eiger, Matterhorn, Säntis ansehen: Grate, Rinnen, Wände gut lesbar? Keine Blockkanten, kein Banding? Der Sonnenstand nach Monat im realistischen 3D-Modus wirkt nicht mehr auf die Schattierung. Akzeptabel?
256. **Relief gebacken (Nr. 115):** Zoom 15 (512 px, 1,6 m/Pixel) macht 80 % der Dateigrösse (gesamt ≈ 4–5 GB). Standard-Paket bis Zoom 14 (≈ 1 GB) und Zoom 15 als Zusatz?
257. **Relief gebacken (Nr. 115):** Unter Zoom 12 und ausserhalb fertiger Blöcke gilt weiter die Schattierung zur Laufzeit. Nach dem Vollauf gibt es Stufen 5–11 überall (`--coarse 5`).
258. **Atomarer Wechsel (Nr. 116):** Gedeckte Sprünge fliegen nicht mehr (Schnitt plus Überblenden). Flug erhalten und nur am Ende decken? Schwellen 1,2 Bildschirme / 2,5 Zoomstufen, Obergrenze 1,5 s passend? HTML-Marker springen sofort.
259. **Eigene Daten als Kachelsatz (Nr. 117):** Pisten, Skigebiete und Skitouren kommen aus dem Kachelsatz (Farben, Linienenden an Kachelrändern, Hervorhebung, Klick, Namen der Pisten gleich wie vorher?). Hütten, Haltestellen, Lifts, Gipfelwege, Routen-Übersicht noch GeoJSON.
260. **Eigene Daten als Kachelsatz (Nr. 117):** Der Satz enthält Daten vom Bauzeitpunkt. Nach Änderungen an `data/*.json` neu bauen (30 s); in `pipeline/build.py` aufnehmen?
261. **Server geschont:** swisstopo-Downloads mit 2 Anfragen/s (STAC 1/s). Eine veröffentlichte Grenze habe ich nicht gefunden (Fair Use). Bei Bedarf auf 1/s senken oder info@geo.admin.ch fragen.
262. **LOD (Nr. 118):** Ferne Kacheln gröber (`tileCountMaxMinRatio` 2 statt 3). Ferne Namen und Wege bei Neigung 70–85° noch genug? Werte in `SOURCE_LOD` (`src/map/sphere.ts`).
263. **Gratlinie (Nr. 118):** Blaugraues Band unter der gewählten Route (Deckkraft 0,28). Sichtbar genug, nicht zu laut?
264. **Paket D Download (Nr. 118):** Nicht umgesetzt. Die Auslieferung von `shade.mbtiles` (3,7 GB) braucht einen Entscheid zum Hosting (GitHub Releases, eigener Server, nur bis Zoom 14). Welcher Weg?
