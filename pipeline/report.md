# Pipeline-Report

Erzeugt: 2026-12-12 · OSM-Auszug Geofabrik Schweiz, Datenstand 2026-12-11T21:21:20Z (md5 `867836bec838…`)

Zusammenfassung: OSM-Relation: 10, Teilstück einer OSM-Relation: 1, Geroutet (Wegnetz): 20, OFFEN: 1

Bedeutung:
- **OSM-Relation**: benannte Wanderroute (`route=hiking`) in OSM, Endpunkte passen zu Start/Ziel.
- **Teilstück**: längere OSM-Relation, zwischen Start und Ziel ausgeschnitten.
- **Geroutet**: keine passende Relation; kürzester Weg im OSM-Wegnetz über Start, Zwischenpunkte und Ziel. **Muss manuell geprüft werden**, der Verlauf kann von der beschilderten Route abweichen.
- **OFFEN**: kein Track, Grund steht dabei. Wird in der App als `unverified` geführt.

SAC = höchster `sac_scale` der verwendeten OSM-Wege; der Seed-Hinweis dient nur zum Vergleich.
Distanz geodätisch (Hin- und Rückweg bei „hin und zurück“), Auf/Ab aus dem swisstopo-Höhenprofil,
Gehzeit nach der SchweizMobil-Formel, gerundet wie auf Wegweisern (pipeline/duration.py).

| Route | Ergebnis | Distanz km | Auf/Ab m | Gehzeit | SAC (OSM) | SAC-Hinweis | Quelle / Grund |
|---|---|---:|---:|---:|---|---|---|
| 5-Seenweg Zermatt (`5-seenweg-zermatt`) | Geroutet (Wegnetz) | 7.5 | 154/521 | 2 h 05 | T3 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 5 Punkte |
| Matterhorn Glacier Trail (`matterhorn-glacier-trail`) | OSM-Relation | 6.3 | 153/487 | 1 h 50 | T3 | T3 | [r3165133](https://www.openstreetmap.org/relation/3165133) „Matterhorn glacier trail“ v9 |
| Eiger Trail (`eiger-trail`) | OSM-Relation | 6.3 | 88/779 | 1 h 55 | T2 ⚠ | T3 | [r12824299](https://www.openstreetmap.org/relation/12824299) „Eigertrail“ v3; 2 Relationen beschreiben denselben Weg (83 % deckungsgleich); gewählt: beste Lage |
| Höhenweg Schynige Platte – First (`schynige-platte-first`) | Geroutet (Wegnetz) | 16.4 | 981/792 | 5 h 25 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte |
| Hardergrat (`hardergrat`) | Geroutet (Wegnetz) | 20.6 | 2135/1102 | 9 h 10 | T4 | T4 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Oeschinensee Höhenweg (`oeschinensee-hoehenweg`) | Geroutet (Wegnetz) | 4.3 | 114/224 | 1 h 10 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte |
| First – Bachalpsee (`bachalpsee`) | Geroutet (Wegnetz) | 6.3 | 188/188 | 1 h 45 | T2 ⚠ | T1 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Kandersteg – Hohtürli – Griesalp (`hohtuerli`) | OFFEN | – | – | – | – | T3 | keine passende OSM-Relation; Routing: Umweg-Verdacht: 32.8 km Weg für 12.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch) |
| Gemmipass Leukerbad – Kandersteg (`gemmipass`) | Geroutet (Wegnetz) | 19.9 | 997/1202 | 6 h 40 | T3 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte |
| Lötschentaler Höhenweg (`loetschentaler-hoehenweg`) | Geroutet (Wegnetz) | 9.1 | 219/352 | 2 h 30 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Aletsch Panoramaweg (`aletsch-panoramaweg`) | Geroutet (Wegnetz) | 5.4 | 125/242 | 1 h 30 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Bisse du Ro (`bisse-du-ro`) | Geroutet (Wegnetz) | 7.5 | 546/95 | 2 h 35 | T3 | T3 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Bisse du Torrent-Neuf (`torrent-neuf`) | OSM-Relation | 6.4 | 352/244 | 2 h 10 | T1 ⚠ | T2 | [r1115655](https://www.openstreetmap.org/relation/1115655) „Bisse de Savièse (Torrent-Neuf)“ v9; Relation redaktionell festgelegt (Seed) |
| Terrasses de Lavaux (`lavaux`) | OSM-Relation | 11.3 | 285/311 | 3 h 00 | T1 | T1 | [r11624818](https://www.openstreetmap.org/relation/11624818) „Terasses de Lavaux“ v39 |
| Creux du Van (`creux-du-van`) | Geroutet (Wegnetz) | 11.5 | 693/694 | 3 h 50 | T1 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte |
| Les Brenets – Saut du Doubs (`saut-du-doubs`) | OSM-Relation | 6.0 | 116/116 | 1 h 30 | – | T1 | [r3331804](https://www.openstreetmap.org/relation/3331804) „Hôtel du Saut du Doubs - Gare des Brenets“ v4 |
| Weissenstein – Hasenmatt (`weissenstein-hasenmatt`) | Geroutet (Wegnetz) | 12.9 | 742/742 | 4 h 25 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Planetenweg Uetliberg – Felsenegg (`planetenweg-uetliberg`) | OSM-Relation | 7.3 | 135/184 | 1 h 55 | T1 | T1 | [r2553496](https://www.openstreetmap.org/relation/2553496) „Planetenweg Uetliberg“ v30 |
| Lägerngrat Baden – Regensberg (`laegern-grat`) | Geroutet (Wegnetz) | 11.1 | 543/334 | 3 h 25 | T3 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte |
| Rigi Panoramaweg (`rigi-panoramaweg`) | Geroutet (Wegnetz) | 6.0 | 356/174 | 2 h 05 | T2 ⚠ | T1 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Gratwanderung Klingenstock – Fronalpstock (`stoos-grat`) | Geroutet (Wegnetz) | 4.2 | 290/304 | 1 h 35 | T2 ⚠ | T3 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Grosser Mythen (`grosser-mythen`) | OSM-Relation | 3.7 | 492/492 | 2 h 05 | T3 | T3 | [r170847](https://www.openstreetmap.org/relation/170847) „Holzegg - Grosser Mythen“ v6 |
| 4-Seen-Wanderung Trübsee – Melchsee-Frutt (`vier-seen-wanderung`) | OSM-Relation | 14.8 | 622/514 | 4 h 30 | T2 | T2 | [r2384456](https://www.openstreetmap.org/relation/2384456) „Vier-Seen-Wanderung“ v29 |
| Ebenalp – Seealpsee – Wasserauen (`ebenalp-seealpsee`) | Geroutet (Wegnetz) | 5.7 | 87/791 | 1 h 50 | T3 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte |
| Geologischer Wanderweg Hoher Kasten – Saxerlücke (`hoher-kasten-saxerluecke`) | Teilstück einer OSM-Relation | 7.4 | 421/442 | 2 h 30 | T2 ⚠ | T3 | [r12798510](https://www.openstreetmap.org/relation/12798510) „Geologischer Wanderweg Alpstein“ v15 |
| Lisengrat Säntis – Rotsteinpass (`lisengrat`) | Geroutet (Wegnetz) | 2.3 | 40/387 | 0 h 50 | T4 | T4 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Panoramaweg Muottas Muragl – Alp Languard (`muottas-muragl-languard`) | Geroutet (Wegnetz) | 7.5 | 395/713 | 2 h 40 | T3 ⚠ | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte |
| Morteratsch Gletscherweg (`morteratsch-gletscherweg`) | OSM-Relation | 5.9 | 128/128 | 1 h 30 | – | T1 | [r953497](https://www.openstreetmap.org/relation/953497) „Morteratsch-Vadret da Morteratsch“ v6; Relation redaktionell festgelegt (Seed) |
| Val Trupchun (`val-trupchun`) | Geroutet (Wegnetz) | 13.1 | 367/367 | 3 h 30 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |
| Monte Tamaro – Monte Lema (`tamaro-lema`) | Geroutet (Wegnetz) | 12.4 | 853/851 | 4 h 45 | T4 ⚠ | T3 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte |
| Sentierone Valle Verzasca (`sentierone-verzasca`) | OSM-Relation | 13.4 | 53/423 | 3 h 15 | T1 | T1 | [r9053137](https://www.openstreetmap.org/relation/9053137) „01-Sentiero Verzasca“ v14 |
| Niederhorn – Gemmenalphorn (`niederhorn-gemmenalphorn`) | Geroutet (Wegnetz) | 7.7 | 397/397 | 2 h 30 | T2 | T2 | keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte |

## Details je Route

### 5-Seenweg Zermatt (`5-seenweg-zermatt`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 5 Punkte
- start: „Blauherd“ → Übrige Bahnen Blauherd (Patrullarve) (VS) - Zermatt (gazetteer, 46.01696/7.79038)
- end: „Sunnegga“ → Übrige Bahnen Sunnegga (Eisflue) (VS) - Zermatt (gazetteer, 46.01660/7.76918)
- via1: „See: Stellisee“ → See Stellisee (VS) - Zermatt (gazetteer, 46.01342/7.80030)
- via2: „See: Grüensee“ → See Grüensee (VS) - Zermatt (gazetteer, 46.00558/7.78571)
- via3: „See: Leisee“ → See Leisee (VS) - Zermatt (gazetteer, 46.01505/7.77247)
- Track-Anfang 20 m vom Startort, Track-Ende 7 m vom Zielort
- SAC-Anteile (Länge): T2 45 %, T3 2 %, ohne Angabe 53 %
- Verworfene Namenstreffer (1):
  - r19449262 „5-Seenweg“: Lücke 500 m nicht überbrückbar

### Matterhorn Glacier Trail (`matterhorn-glacier-trail`)

- Ergebnis: **OSM-Relation**
- start: „Trockener Steg“ → Übrige Bahnen Trockener Steg (VS) - Zermatt (gazetteer, 45.97186/7.72171)
- end: „Schwarzsee“ → See Schwarzsee (VS) - Zermatt (gazetteer, 45.99080/7.70683)
- Track-Anfang 172 m vom Startort, Track-Ende 230 m vom Zielort
- SAC-Anteile (Länge): T2 80 %, T3 20 %

### Eiger Trail (`eiger-trail`)

- Ergebnis: **OSM-Relation** – 2 Relationen beschreiben denselben Weg (83 % deckungsgleich); gewählt: beste Lage
- start: „Eigergletscher“ → Ort Eigergletscher (BE) - Lauterbrunnen (gazetteer, 46.57512/7.97291)
- end: „Alpiglen“ → Alpiglen (BE) - Grindelwald (gazetteer, 46.59979/8.00277)
- Track-Anfang 14 m vom Startort, Track-Ende 142 m vom Zielort
- SAC-Anteile (Länge): T1 0 %, T2 79 %, ohne Angabe 21 %

### Höhenweg Schynige Platte – First (`schynige-platte-first`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte
- start: „Schynige Platte“ → Massiv Schynige Platte (BE) - Bönigen,Gsteigwiler,Gündlischwand (gazetteer, 46.65363/7.90841)
- end: „Gipfel: First“ → Gipfel First (BE) - Grindelwald (gazetteer, 46.66035/8.05305)
- via1: „Faulhorn“ → Alpiner Gipfel Faulhorn (BE) - Grindelwald (gazetteer, 46.67484/7.99908)
- Track-Anfang 8 m vom Startort, Track-Ende 2 m vom Zielort
- SAC-Anteile (Länge): T2 84 %, ohne Angabe 16 %

### Hardergrat (`hardergrat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Harder Kulm“ → Aussichtspunkt Harder Kulm (BE) - Unterseen (gazetteer, 46.69715/7.85162)
- end: „Brienzer Rothorn“ → Hauptgipfel Brienzer Rothorn (BE) - Brienz (BE) (gazetteer, 46.78711/8.04691)
- Track-Anfang 11 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 2 %, T2 38 %, T3 26 %, T4 34 %, ohne Angabe 0 %

### Oeschinensee Höhenweg (`oeschinensee-hoehenweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte
- start: „Übrige Bahnen: Oeschinen“ → Übrige Bahnen Oeschinen (Bergstation) (BE) - Kandersteg (gazetteer, 46.50182/7.69781)
- end: „Oeschinensee“ → Rodelbahn Rodelbahn Oeschinensee (BE) - Kandersteg (gazetteer, 46.50239/7.69432)
- via1: „Heuberg“ → Aussichtspunkt Heuberg (BE) - Kandersteg (gazetteer, 46.50375/7.72086)
- Track-Anfang 17 m vom Startort, Track-Ende 161 m vom Zielort
- SAC-Anteile (Länge): T2 37 %, ohne Angabe 63 %

### First – Bachalpsee (`bachalpsee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Gipfel: First“ → Gipfel First (BE) - Grindelwald (gazetteer, 46.66035/8.05305)
- end: „See: Bachsee“ → See Bachsee (BE) - Grindelwald (gazetteer, 46.66953/8.02130)
- Track-Anfang 2 m vom Startort, Track-Ende 112 m vom Zielort
- SAC-Anteile (Länge): T2 24 %, ohne Angabe 76 %

### Kandersteg – Hohtürli – Griesalp (`hohtuerli`)

- Ergebnis: **OFFEN** – keine passende OSM-Relation; Routing: Umweg-Verdacht: 32.8 km Weg für 12.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch)
- start: „Ort: Kandersteg“ → Ort Kandersteg (BE) - Kandersteg (gazetteer, 46.49331/7.67106)
- end: „Griesalp“ → Ort Griesalp (BE) - Reichenbach im Kandertal (gazetteer, 46.54780/7.76258)
- via1: „Hohtürli“ → Pass Hohtürli (BE) - Kandersteg (gazetteer, 46.51112/7.77020)

### Gemmipass Leukerbad – Kandersteg (`gemmipass`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte
- start: „Ort: Leukerbad“ → Ort Leukerbad Loèche-les-Bains (VS) - Leukerbad (gazetteer, 46.37868/7.62840)
- end: „Ort: Kandersteg“ → Ort Kandersteg (BE) - Kandersteg (gazetteer, 46.49331/7.67106)
- via1: „Gemmipass“ → Uebrige Bahnen Gemmipass (VS) - Leukerbad (gazetteer, 46.39806/7.61626)
- via2: „Schwarenbach“ → Gebaeude Berghotel Schwarenbach (VS) - Leukerbad (gazetteer, 46.43206/7.62493)
- Track-Anfang 12 m vom Startort, Track-Ende 33 m vom Zielort
- SAC-Anteile (Länge): T1 11 %, T2 14 %, T3 16 %, ohne Angabe 59 %
- Verworfene Namenstreffer (5):
  - r17769761 „Gemmipass“: Lücke von 3245 m im Verlauf
  - r17792481 „Leukerbad Gemmi“: verfehlt Zwischenpunkt um 3.8 km
  - r18507055 „Gemmipass Schwarenbach“: Endpunkte passen nicht (Start 2.5 km, Ziel 7.7 km entfernt)
  - r18507056 „Gemmipass Schwarenbach“: Endpunkte passen nicht (Start 2.4 km, Ziel 7.7 km entfernt)
  - r19718220 „Leukerbad Gemmi“: verfehlt Zwischenpunkt um 1.1 km

### Lötschentaler Höhenweg (`loetschentaler-hoehenweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Lauchernalp“ → Ort Lauchernalp (VS) - Wiler (Lötschen) (gazetteer, 46.41140/7.77796)
- end: „Fafleralp“ → Ort Fafleralp (VS) - Blatten (gazetteer, 46.43437/7.85628)
- Track-Anfang 10 m vom Startort, Track-Ende 21 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, T2 50 %, ohne Angabe 28 %

### Aletsch Panoramaweg (`aletsch-panoramaweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Moosfluh“ → Übrige Bahnen Moosfluh (VS) - Riederalp (gazetteer, 46.39593/8.04886)
- end: „Fiescheralp“ → Ort Fiescheralp (VS) - Fiesch (gazetteer, 46.41225/8.10382)
- Track-Anfang 46 m vom Startort, Track-Ende 50 m vom Zielort
- SAC-Anteile (Länge): T1 37 %, T2 1 %, ohne Angabe 62 %
- Verworfene Namenstreffer (1):
  - r1773474 „Aletsch Panoramaweg“: Endpunkte passen nicht (Start 6.3 km, Ziel 4.6 km entfernt)

### Bisse du Ro (`bisse-du-ro`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Plans Mayens“ → Staudamm Plans Mayens (VS) - Lens (gazetteer, 46.31242/7.46619)
- end: „Er de Chermignon“ → Gebiet Er de Chermignon (VS) - Icogne (gazetteer, 46.34287/7.46462)
- Track-Anfang 45 m vom Startort, Track-Ende 217 m vom Zielort
- SAC-Anteile (Länge): T1 26 %, T2 19 %, T3 29 %, ohne Angabe 26 %
- Verworfene Namenstreffer (1):
  - r1241494 „Cran - Er de Chermignon (Ancien bisse du Ro)“: Lücke von 3292 m im Verlauf

### Bisse du Torrent-Neuf (`torrent-neuf`)

- Ergebnis: **OSM-Relation** – Relation redaktionell festgelegt (Seed)
- start: „Binii“ → Quartierteil Binii (VS) - Savièse (gazetteer, 46.25816/7.34753)
- end: „Savièse“ → Ort Savièse (VS) - Savièse (gazetteer, 46.25235/7.34859)
- Track-Anfang 890 m vom Startort, Track-Ende 5154 m vom Zielort
- SAC-Anteile (Länge): T1 100 %

### Terrasses de Lavaux (`lavaux`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Lutry“ → Ort Lutry (VD) - Lutry (gazetteer, 46.50488/6.68711)
- end: „Ort: St-Saphorin“ → Ort St-Saphorin (Lavaux) (VD) - Saint-Saphorin (Lavaux) (gazetteer, 46.47293/6.79700)
- Track-Anfang 282 m vom Startort, Track-Ende 40 m vom Zielort
- SAC-Anteile (Länge): T1 7 %, ohne Angabe 93 %
- Verworfene Namenstreffer (7):
  - r5429406 „Tracouet (lac) - Balavaux“: Endpunkte passen nicht (Start 59.7 km, Ziel 51.0 km entfernt)
  - r5430520 „Balavaux - fixme“: Endpunkte passen nicht (Start 59.2 km, Ziel 50.6 km entfernt)
  - r5430521 „Balavaux - Balavaux“: Endpunkte passen nicht (Start 59.8 km, Ziel 51.2 km entfernt)
  - r5430533 „Balavaux - fixme“: Endpunkte passen nicht (Start 60.0 km, Ziel 51.3 km entfernt)
  - r5430584 „Balavaux - fixme“: Endpunkte passen nicht (Start 59.9 km, Ziel 51.3 km entfernt)
  - r5430585 „Balavaux - fixme“: Endpunkte passen nicht (Start 59.9 km, Ziel 51.3 km entfernt)
  - r11624058 „Dézaley - Lavaux Vinorama? - fixme“: Endpunkte passen nicht (Start 7.4 km, Ziel 1.5 km entfernt)

### Creux du Van (`creux-du-van`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte
- start: „Ort: Noiraigue“ → Ort Noiraigue (NE) - Val-de-Travers (gazetteer, 46.95547/6.72469)
- end: „Ort: Noiraigue“ → Ort Noiraigue (NE) - Val-de-Travers (gazetteer, 46.95547/6.72469)
- via1: „Le Soliat“ → Ort Le Soliat (NE) - Val-de-Travers (gazetteer, 46.93683/6.71567)
- via2: „Ferme Robert“ → La Ferme Robert (NE) - La Grande Béroche,Val-de-Travers (gazetteer, 46.94290/6.73641)
- Track-Anfang 13 m vom Startort, Track-Ende 13 m vom Zielort
- SAC-Anteile (Länge): T1 33 %, ohne Angabe 67 %
- Verworfene Namenstreffer (2):
  - r10156917 „Bas du Single - Le Soliat Cirque Creux du Van“: verfehlt Zwischenpunkt um 0.8 km
  - r11586695 „Le Soliat Cirque Creux du Van - Petites -Fauconnières - fixme“: verfehlt Zwischenpunkt um 0.8 km

### Les Brenets – Saut du Doubs (`saut-du-doubs`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Les Brenets“ → Ort Les Brenets (NE) - Le Locle (gazetteer, 47.06725/6.70435)
- end: „Saut du Doubs“ → Wasserfall Saut du Doubs (NE) - Le Locle (gazetteer, 47.08706/6.71394)
- Track-Anfang 206 m vom Startort, Track-Ende 526 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (3):
  - r3064402 „Hôtel du Saut du Doubs - Saut du Doubs“: Endpunkte passen nicht (Start 1.9 km, Ziel 0.0 km entfernt)
  - r3064405 „Tête de Calvin - Hôtel du Saut du Doubs“: Endpunkte passen nicht (Start 1.6 km, Ziel 0.5 km entfernt)
  - r3331803 „Tête de Calvin - Hôtel du Saut du Doubs“: Endpunkte passen nicht (Start 1.9 km, Ziel 0.4 km entfernt)

### Weissenstein – Hasenmatt (`weissenstein-hasenmatt`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Aussichtspunkt: Weissenstein“ → Aussichtspunkt Weissenstein (SO) - Oberdorf (SO) (gazetteer, 47.25156/7.50841)
- end: „Hasenmatt“ → Hasenmatt (SO) - Lommiswil (gazetteer, 47.22176/7.46828)
- Track-Anfang 0 m vom Startort, Track-Ende 40 m vom Zielort
- SAC-Anteile (Länge): T1 3 %, T2 30 %, ohne Angabe 67 %
- Verworfene Namenstreffer (4):
  - r9994393 „Biberegg - Hasenmatt“: Endpunkte passen nicht (Start 89.7 km, Ziel 92.1 km entfernt)
  - r12624403 „Hasenmatt - Rothenturm? - fixme“: Endpunkte passen nicht (Start 89.7 km, Ziel 92.1 km entfernt)
  - r12624404 „Hasenmatt - Lustnau? / Sattel? - fixme“: Endpunkte passen nicht (Start 87.7 km, Ziel 90.1 km entfernt)
  - r12624405 „Hasenmatt - Rapperen“: Endpunkte passen nicht (Start 88.1 km, Ziel 90.6 km entfernt)

### Planetenweg Uetliberg – Felsenegg (`planetenweg-uetliberg`)

- Ergebnis: **OSM-Relation**
- start: „Uetliberg“ → Ort Uetliberg (ZH) - Stallikon (gazetteer, 47.35008/8.48980)
- end: „Felsenegg“ → Ort Felsenegg (ZH) - Stallikon (gazetteer, 47.30889/8.50894)
- Track-Anfang 205 m vom Startort, Track-Ende 1326 m vom Zielort
- SAC-Anteile (Länge): T1 9 %, ohne Angabe 91 %
- Verworfene Namenstreffer (25):
  - r49844 „Planetenweg“: Lücke von 8839 m im Verlauf
  - r1801168 „Chemin des Planètes“: Endpunkte passen nicht (Start 141.7 km, Ziel 138.4 km entfernt)
  - r5362857 „Planetenweg Ringgenberg-Goldswil“: Endpunkte passen nicht (Start 85.1 km, Ziel 82.1 km entfernt)
  - r5807075 „Planetenweg Süd“: Endpunkte passen nicht (Start 58.8 km, Ziel 60.0 km entfernt)
  - r6839693 „Planetenweg Frauenfeld“: Endpunkte passen nicht (Start 37.7 km, Ziel 39.5 km entfernt)
  - r8411480 „Planetenweg Effretikon-Kyburg“: Endpunkte passen nicht (Start 17.9 km, Ziel 19.5 km entfernt)
  - r8830456 „Planetenweg Nord“: Endpunkte passen nicht (Start 60.0 km, Ziel 61.5 km entfernt)
  - r11303309 „Sentiero dei pianeti“: Endpunkte passen nicht (Start 163.2 km, Ziel 158.4 km entfernt)
  - … 17 weitere

### Lägerngrat Baden – Regensberg (`laegern-grat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte
- start: „Ort: Baden“ → Ort Baden (AG) - Baden (gazetteer, 47.47592/8.30322)
- end: „Ort: Regensberg“ → Ort Regensberg (ZH) - Regensberg (gazetteer, 47.48277/8.43693)
- via1: „Burghorn“ → Huegel Burghorn (ZH) - Niederweningen (gazetteer, 47.48087/8.36337)
- Track-Anfang 13 m vom Startort, Track-Ende 12 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, T2 24 %, T3 23 %, ohne Angabe 32 %
- Verworfene Namenstreffer (4):
  - r5186180 „Altlägern - Lägern Hochwacht“: verfehlt Zwischenpunkt um 2.1 km
  - r5189250 „Längern Hochwacht - Lägernweid“: verfehlt Zwischenpunkt um 2.5 km
  - r9510540 „Oberweningen - Lägernweid“: verfehlt Zwischenpunkt um 2.5 km
  - r17436563 „Planetenweg Lägern“: Endpunkte passen nicht (Start 4.6 km, Ziel 1.2 km entfernt)

### Rigi Panoramaweg (`rigi-panoramaweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Rigi Kaltbad“ → Ort Rigi Kaltbad (LU) - Weggis (gazetteer, 47.04527/8.46694)
- end: „Rigi Scheidegg“ → Ort Rigi Scheidegg (SZ) - Arth (gazetteer, 47.02734/8.52339)
- Track-Anfang 25 m vom Startort, Track-Ende 41 m vom Zielort
- SAC-Anteile (Länge): T1 30 %, T2 29 %, ohne Angabe 41 %

### Gratwanderung Klingenstock – Fronalpstock (`stoos-grat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Gipfel: Klingenstock“ → Gipfel Klingenstock (SZ) - Morschach (gazetteer, 46.95744/8.67463)
- end: „Hauptgipfel: Fronalpstock“ → Hauptgipfel Fronalpstock (SZ) - Morschach (gazetteer, 46.96820/8.63728)
- Track-Anfang 1 m vom Startort, Track-Ende 9 m vom Zielort
- SAC-Anteile (Länge): T2 100 %

### Grosser Mythen (`grosser-mythen`)

- Ergebnis: **OSM-Relation**
- start: „Pass: Holzegg“ → Pass Holzegg (SZ) - Alpthal (gazetteer, 47.02874/8.69833)
- end: „Grosser Mythen“ → Gebaeude Restaurant Grosser Mythen (SZ) - Schwyz (gazetteer, 47.02971/8.68883)
- Track-Anfang 17 m vom Startort, Track-Ende 36 m vom Zielort
- SAC-Anteile (Länge): T2 19 %, T3 81 %

### 4-Seen-Wanderung Trübsee – Melchsee-Frutt (`vier-seen-wanderung`)

- Ergebnis: **OSM-Relation**
- start: „Trübsee“ → Sesselbahn Trübsee-Jochpass (NW) - Wolfenschiessen (gazetteer, 46.78492/8.38724)
- end: „Ort: Melchsee-Frutt“ → Ort Melchsee-Frutt (OW) - Kerns (gazetteer, 46.77593/8.26932)
- via1: „Jochpass“ → Uebrige Bahnen Jochpass (BE) - Innertkirchen (gazetteer, 46.77789/8.38700)
- via2: „See: Engstlensee“ → See Engstlensee (BE) - Innertkirchen (gazetteer, 46.77322/8.35696)
- via3: „See: Tannensee“ → See Tannensee (OW) - Kerns (gazetteer, 46.77382/8.30619)
- Track-Anfang 1313 m vom Startort, Track-Ende 232 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, T2 54 %, ohne Angabe 24 %

### Ebenalp – Seealpsee – Wasserauen (`ebenalp-seealpsee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 4 Punkte
- start: „Ebenalp“ → Übrige Bahnen Ebenalp (AI) - Schwende-Rüte (gazetteer, 47.28482/9.41221)
- end: „Wasserauen“ → Ort Wasserauen (AI) - Schwende-Rüte (gazetteer, 47.28612/9.42964)
- via1: „Wildkirchli“ → Kapelle Wildkirchli Altarhöhle (AI) - Schwende-Rüte (gazetteer, 47.28433/9.41508)
- via2: „Seealpsee“ → Seealpsee (AI) - Schwende-Rüte (gazetteer, 47.26970/9.40210)
- Track-Anfang 12 m vom Startort, Track-Ende 47 m vom Zielort
- SAC-Anteile (Länge): T1 1 %, T2 13 %, T3 29 %, ohne Angabe 57 %
- Verworfene Namenstreffer (5):
  - r3882124 „Seealpsee Rondom“: verfehlt Zwischenpunkt um 1.7 km
  - r8504674 „Ebenalp LSB - Wildkirchli“: verfehlt Zwischenpunkt um 1.8 km
  - r8504675 „Seealpsee - Äscher“: Endpunkte passen nicht (Start 0.2 km, Ziel 1.2 km entfernt)
  - r8835939 „Wildkirchli - Äscher“: verfehlt Zwischenpunkt um 1.8 km
  - r20671895 „Mesmer - Seealpsee“: verfehlt Zwischenpunkt um 2.4 km

### Geologischer Wanderweg Hoher Kasten – Saxerlücke (`hoher-kasten-saxerluecke`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Hoher Kasten“ → Übrige Bahnen Hoher Kasten (AI) - Schwende-Rüte (gazetteer, 47.28397/9.48414)
- end: „Saxerlücke“ → Pass Saxerlücke (AI) - Schwende-Rüte (gazetteer, 47.24730/9.42477)
- via1: „Stauberen“ → Flurname swisstopo Stauberen (AI) - Schwende-Rüte (gazetteer, 47.26547/9.46079)
- Track-Anfang 4 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 20 %, T2 54 %, ohne Angabe 26 %
- Verworfene Namenstreffer (1):
  - r14359546 „Geologischer Wanderweg Roggenstock“: verfehlt Zwischenpunkt um 56.6 km

### Lisengrat Säntis – Rotsteinpass (`lisengrat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Säntis“ → Übrige Bahnen Säntis (AR) - Hundwil (gazetteer, 47.24946/9.34216)
- end: „Rotsteinpass“ → Pass Rotsteinpass (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.24279/9.36535)
- Track-Anfang 24 m vom Startort, Track-Ende 0 m vom Zielort
- SAC-Anteile (Länge): T1 6 %, T3 92 %, T4 2 %

### Panoramaweg Muottas Muragl – Alp Languard (`muottas-muragl-languard`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte
- start: „Muottas Muragl“ → Gipfel Muottas Muragl (GR) - Samedan (gazetteer, 46.52396/9.90983)
- end: „Alp Languard“ → Flurname swisstopo Alp Languard (GR) - Pontresina (gazetteer, 46.48800/9.91851)
- via1: „Segantini“ → Gebaeude Chamanna Segantini (GR) - Pontresina (gazetteer, 46.50609/9.91367)
- Track-Anfang 10 m vom Startort, Track-Ende 32 m vom Zielort
- SAC-Anteile (Länge): T1 8 %, T2 68 %, T3 8 %, ohne Angabe 15 %
- Verworfene Namenstreffer (6):
  - r2349436 „Muottas Muragl - Chna. Segantini“: Endpunkte passen nicht (Start 0.6 km, Ziel 2.0 km entfernt)
  - r2349437 „Muottas Muragl - Unterer Schafberg“: verfehlt Zwischenpunkt um 0.7 km
  - r2349438 „Unterer Schafberg - Bergstation Alp Languard“: verfehlt Zwischenpunkt um 0.7 km
  - r7348270 „Muottas Muragl-Fuorcla Muragl“: verfehlt Zwischenpunkt um 1.2 km
  - r15658380 „Senda Muottas da Schlarigna“: verfehlt Zwischenpunkt um 2.3 km
  - r19449672 „Via Ferrata Languard Access“: verfehlt Zwischenpunkt um 2.2 km

### Morteratsch Gletscherweg (`morteratsch-gletscherweg`)

- Ergebnis: **OSM-Relation** – Relation redaktionell festgelegt (Seed)
- start: „Gebaeude: Hotel-Restaurant Morteratsch“ → Gebaeude Hotel-Restaurant Morteratsch (GR) - Pontresina (gazetteer, 46.45102/9.94082)
- end: „Vadret da Morteratsch“ → Gletscher Vadret da Morteratsch (GR) - Pontresina,Samedan (gazetteer, 46.38996/9.92652)
- Track-Anfang 44 m vom Startort, Track-Ende 4045 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %

### Val Trupchun (`val-trupchun`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Ort: S-chanf“ → Ort S-chanf (GR) - S-chanf (gazetteer, 46.61235/9.98471)
- end: „Alp Purcher“ → Flurname swisstopo Alp Purchèr (GR) - S-chanf (gazetteer, 46.60505/10.05262)
- Track-Anfang 7 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 49 %, T2 18 %, ohne Angabe 33 %
- Verworfene Namenstreffer (1):
  - r14651642 „Senda Val Trupchun“: Endpunkte passen nicht (Start 2.0 km, Ziel 0.0 km entfernt)

### Monte Tamaro – Monte Lema (`tamaro-lema`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 3 Punkte
- start: „Alpe Foppa“ → Rodelbahn Pista per slittini Alpe Foppa (TI) - Monteceneri (gazetteer, 46.11399/8.89213)
- end: „Monte Lema“ → Übrige Bahnen Monte Lema (TI) - Lema (gazetteer, 46.04081/8.83547)
- via1: „Monte Tamaro“ → Hauptgipfel Monte Tamaro (TI) - Gambarogno (gazetteer, 46.10388/8.86598)
- Track-Anfang 52 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 7 %, T2 83 %, T4 6 %, ohne Angabe 4 %

### Sentierone Valle Verzasca (`sentierone-verzasca`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Sonogno“ → Ort Sonogno (TI) - Verzasca (gazetteer, 46.35014/8.78592)
- end: „Ort: Lavertezzo“ → Ort Lavertezzo (TI) - Verzasca (gazetteer, 46.25935/8.83882)
- Track-Anfang 86 m vom Startort, Track-Ende 242 m vom Zielort
- SAC-Anteile (Länge): T1 79 %, ohne Angabe 21 %
- Verworfene Namenstreffer (7):
  - r1775892 „Via Alta della Verzasca“: Lücke von 6459 m im Verlauf
  - r9053136 „02-Sentiero Verzasca“: Endpunkte passen nicht (Start 10.7 km, Ziel 0.2 km entfernt)
  - r9053279 „Via Alta della Verzasca Tappa 4“: Endpunkte passen nicht (Start 3.6 km, Ziel 13.2 km entfernt)
  - r9053280 „Via Alta della Verzasca Tappa 3“: Endpunkte passen nicht (Start 3.6 km, Ziel 8.8 km entfernt)
  - r9053281 „Via Alta della Verzasca Tappa 2“: Endpunkte passen nicht (Start 4.7 km, Ziel 5.0 km entfernt)
  - r9053284 „Via Alta della Verzasca Tappa 1“: Endpunkte passen nicht (Start 11.7 km, Ziel 5.0 km entfernt)
  - r18286005 „Via Alta della Verzasca Tappa 2“: Endpunkte passen nicht (Start 4.7 km, Ziel 7.8 km entfernt)

### Niederhorn – Gemmenalphorn (`niederhorn-gemmenalphorn`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; kürzester Weg im OSM-Wegnetz über 2 Punkte
- start: „Niederhorn“ → Niederhorn (BE) - Beatenberg,Sigriswil (gazetteer, 46.71044/7.77458)
- end: „Gemmenalphorn“ → Gipfel Gemmenalphorn (BE) - Beatenberg (gazetteer, 46.73196/7.80664)
- Track-Anfang 3 m vom Startort, Track-Ende 1 m vom Zielort
- SAC-Anteile (Länge): T2 93 %, ohne Angabe 7 %
