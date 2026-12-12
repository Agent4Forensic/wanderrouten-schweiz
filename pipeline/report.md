# Pipeline-Report

Erzeugt: 2026-12-12 · OSM-Auszug Geofabrik Schweiz, Datenstand 2026-12-11T21:21:20Z (md5 `867836bec838…`)

Zusammenfassung: OSM-Relation: 33, Teilstück einer OSM-Relation: 6, Geroutet (Wegnetz): 93, OFFEN: 2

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
| 5-Seenweg Zermatt (`5-seenweg-zermatt`) | Geroutet (Wegnetz) | 7.7 | 156/521 | 2 h 10 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Matterhorn Glacier Trail (`matterhorn-glacier-trail`) | OSM-Relation | 6.3 | 153/487 | 1 h 55 | T3 | T3 | [r3165133](https://www.openstreetmap.org/relation/3165133) „Matterhorn glacier trail“ v9 |
| Eiger Trail (`eiger-trail`) | OSM-Relation | 6.3 | 88/779 | 2 h 00 | T2 ⚠ | T3 | [r12824299](https://www.openstreetmap.org/relation/12824299) „Eigertrail“ v3; 2 Relationen beschreiben denselben Weg (83 % deckungsgleich); gewählt: beste Lage |
| Höhenweg Schynige Platte – First (`schynige-platte-first`) | Geroutet (Wegnetz) | 16.7 | 948/761 | 5 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Hardergrat (`hardergrat`) | Geroutet (Wegnetz) | 20.6 | 2135/1102 | 9 h 15 | T4 | T4 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 6.2 km länger – nicht übernommen, kürzester Weg |
| Oeschinensee Höhenweg (`oeschinensee-hoehenweg`) | Geroutet (Wegnetz) | 4.3 | 114/221 | 1 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| First – Bachalpsee (`bachalpsee`) | Geroutet (Wegnetz) | 6.4 | 184/184 | 1 h 45 | T2 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Kandersteg – Hohtürli – Griesalp (`hohtuerli`) | OFFEN | – | – | – | – | T3 | keine passende OSM-Relation; Routing: Umweg-Verdacht: 32.8 km Weg für 12.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch) |
| Gemmipass Leukerbad – Kandersteg (`gemmipass`) | Geroutet (Wegnetz) | 20.4 | 1029/1237 | 6 h 50 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Lötschentaler Höhenweg (`loetschentaler-hoehenweg`) | Geroutet (Wegnetz) | 8.5 | 262/397 | 2 h 25 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Aletsch Panoramaweg (`aletsch-panoramaweg`) | Geroutet (Wegnetz) | 5.4 | 127/247 | 1 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Bisse du Ro (`bisse-du-ro`) | Geroutet (Wegnetz) | 7.6 | 786/338 | 3 h 00 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Bisse du Torrent-Neuf (`torrent-neuf`) | OSM-Relation | 6.4 | 352/244 | 2 h 15 | T1 ⚠ | T2 | [r1115655](https://www.openstreetmap.org/relation/1115655) „Bisse de Savièse (Torrent-Neuf)“ v9; Relation redaktionell festgelegt (Seed) |
| Terrasses de Lavaux (`lavaux`) | OSM-Relation | 11.3 | 285/311 | 3 h 00 | T1 | T1 | [r11624818](https://www.openstreetmap.org/relation/11624818) „Terasses de Lavaux“ v39 |
| Creux du Van (`creux-du-van`) | Geroutet (Wegnetz) | 11.5 | 693/694 | 3 h 50 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Les Brenets – Saut du Doubs (`saut-du-doubs`) | OSM-Relation | 6.0 | 116/116 | 1 h 30 | – | T1 | [r3331804](https://www.openstreetmap.org/relation/3331804) „Hôtel du Saut du Doubs - Gare des Brenets“ v4 |
| Weissenstein – Hasenmatt (`weissenstein-hasenmatt`) | Geroutet (Wegnetz) | 13.0 | 740/740 | 4 h 25 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Planetenweg Uetliberg – Felsenegg (`planetenweg-uetliberg`) | OSM-Relation | 7.3 | 135/184 | 1 h 55 | T1 | T1 | [r2553496](https://www.openstreetmap.org/relation/2553496) „Planetenweg Uetliberg“ v30 |
| Lägerngrat Baden – Regensberg (`laegern-grat`) | Geroutet (Wegnetz) | 11.5 | 549/339 | 3 h 30 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Rigi Panoramaweg (`rigi-panoramaweg`) | Geroutet (Wegnetz) | 6.0 | 380/201 | 2 h 05 | T2 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Gratwanderung Klingenstock – Fronalpstock (`stoos-grat`) | Geroutet (Wegnetz) | 4.2 | 290/304 | 1 h 35 | T2 ⚠ | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Grosser Mythen (`grosser-mythen`) | OSM-Relation | 3.7 | 492/492 | 2 h 10 | T3 | T3 | [r170847](https://www.openstreetmap.org/relation/170847) „Holzegg - Grosser Mythen“ v6 |
| 4-Seen-Wanderung Trübsee – Melchsee-Frutt (`vier-seen-wanderung`) | OSM-Relation | 14.8 | 622/514 | 4 h 30 | T2 | T2 | [r2384456](https://www.openstreetmap.org/relation/2384456) „Vier-Seen-Wanderung“ v29 |
| Ebenalp – Seealpsee – Wasserauen (`ebenalp-seealpsee`) | Geroutet (Wegnetz) | 5.7 | 87/788 | 1 h 55 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Geologischer Wanderweg Hoher Kasten – Saxerlücke (`hoher-kasten-saxerluecke`) | Teilstück einer OSM-Relation | 7.4 | 421/442 | 2 h 35 | T2 ⚠ | T3 | [r12798510](https://www.openstreetmap.org/relation/12798510) „Geologischer Wanderweg Alpstein“ v15 |
| Lisengrat Säntis – Rotsteinpass (`lisengrat`) | Geroutet (Wegnetz) | 2.3 | 40/387 | 0 h 50 | T4 | T4 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Panoramaweg Muottas Muragl – Alp Languard (`muottas-muragl-languard`) | Geroutet (Wegnetz) | 7.6 | 392/710 | 2 h 40 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Morteratsch Gletscherweg (`morteratsch-gletscherweg`) | OSM-Relation | 5.9 | 128/128 | 1 h 30 | – | T1 | [r953497](https://www.openstreetmap.org/relation/953497) „Morteratsch-Vadret da Morteratsch“ v6; Relation redaktionell festgelegt (Seed) |
| Val Trupchun (`val-trupchun`) | Geroutet (Wegnetz) | 12.6 | 245/245 | 3 h 10 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Monte Tamaro – Monte Lema (`tamaro-lema`) | Geroutet (Wegnetz) | 13.3 | 868/867 | 4 h 50 | T2 ⚠ | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sentierone Valle Verzasca (`sentierone-verzasca`) | OSM-Relation | 13.4 | 53/423 | 3 h 15 | T1 | T1 | [r9053137](https://www.openstreetmap.org/relation/9053137) „01-Sentiero Verzasca“ v14 |
| Niederhorn – Gemmenalphorn (`niederhorn-gemmenalphorn`) | Geroutet (Wegnetz) | 7.7 | 397/397 | 2 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Höhenweg Grächen – Saas-Fee (Balfrin-Höhenweg) (`hoehenweg-graechen-saas-fee`) | Geroutet (Wegnetz) | 16.6 | 818/1131 | 5 h 35 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Gornergrat – Riffelsee – Riffelalp (`gornergrat-riffelsee`) | Geroutet (Wegnetz) | 6.2 | 55/955 | 1 h 55 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Edelweissweg Zermatt – Trift – Höhbalmen (`edelweissweg-hoehbalmen`) | OSM-Relation | 19.4 | 1196/1192 | 6 h 45 | T3 ⚠ | T2 | [r19447387](https://www.openstreetmap.org/relation/19447387) „Edelweissweg“ v18 |
| Lötschberger Südrampe Hohtenn – Ausserberg (`loetschberg-suedrampe`) | Geroutet (Wegnetz) | 20.0 | 1104/920 | 6 h 45 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Belalp – Hängebrücke – Riederalp (`belalp-haengebruecke-riederalp`) | Geroutet (Wegnetz) | 12.7 | 654/876 | 4 h 25 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Fiescheralp – Tälligrattunnel – Märjelensee (`maerjelensee`) | Geroutet (Wegnetz) | 9.4 | 752/748 | 4 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Albinenleitern Leukerbad – Albinen (`albinen-leitern`) | OSM-Relation | 6.7 | 334/457 | 2 h 30 | T1 ⚠ | T3 | [r19694473](https://www.openstreetmap.org/relation/19694473) „Leukerbad Albinen“ v3 |
| Arolla – Lac Bleu – La Gouille (`lac-bleu-arolla`) | Geroutet (Wegnetz) | 9.3 | 529/533 | 3 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Stockalperweg Simplon Dorf – Gondo (`stockalperweg-gondo`) | Teilstück einer OSM-Relation | 8.8 | 108/718 | 2 h 25 | T2 | T2 | [r1729277](https://www.openstreetmap.org/relation/1729277) „ViaStockalper“ v36 |
| Ferret – Lacs de Fenêtre – Grand-St-Bernard (`lacs-de-fenetre`) | Geroutet (Wegnetz) | 10.2 | 1244/502 | 4 h 45 | T4 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sentier de Salanfe (`sentier-de-salanfe`) | Geroutet (Wegnetz) | 10.9 | 582/580 | 3 h 50 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Höhenweg Kreuzboden – Almagelleralp – Saas-Almagell (`hoehenweg-almagelleralp`) | OSM-Relation | 10.7 | 184/809 | 3 h 00 | T4 ⚠ | T2 | [r12980322](https://www.openstreetmap.org/relation/12980322) „Höhenweg Almagelleralp“ v2 |
| Lac de Moiry – Cabane de Moiry (`cabane-de-moiry`) | Geroutet (Wegnetz) | 14.7 | 646/646 | 4 h 40 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Bisse du Levron (Verbier) (`bisse-du-levron`) | Geroutet (Wegnetz) | 6.4 | 484/485 | 2 h 25 | T2 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Suonenweg Niwärch – Gorperi – Undra (`niwaerch-ausserberg`) | Geroutet (Wegnetz) | 1.6 | 166/166 | 0 h 45 | – | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Le Flon – Lac de Taney (`lac-de-taney`) | Geroutet (Wegnetz) | 8.7 | 576/575 | 3 h 00 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Panoramaweg Männlichen – Kleine Scheidegg (`maennlichen-kleine-scheidegg`) | Geroutet (Wegnetz) | 4.7 | 6/167 | 1 h 05 | T3 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Grütschalp – Mürren (`gruetschalp-muerren`) | Geroutet (Wegnetz) | 5.4 | 188/34 | 1 h 25 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sulwald – Lobhornhütte (`lobhornhuette`) | Geroutet (Wegnetz) | 5.7 | 441/441 | 2 h 10 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Engstligenfälle – Engstligenalp (`engstligenfaelle`) | OSM-Relation | 2.3 | 538/0 | 1 h 35 | T2 | T2 | [r19643201](https://www.openstreetmap.org/relation/19643201) „Unter dem Birg - Engstligenalp“ v2 |
| Lauenensee – Geltenhütte – Lauenensee (`lauenensee-geltenhuette`) | Geroutet (Wegnetz) | 8.0 | 618/622 | 3 h 15 | – | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Kandersteg – Gasterntal – Selden (`gasterntal`) | OSM-Relation | 10.3 | 399/23 | 3 h 00 | T1 | T1 | [r19723065](https://www.openstreetmap.org/relation/19723065) „02-Lötschberg Panoramaweg“ v4 |
| Uferweg Iseltwald – Giessbach (`iseltwald-giessbach`) | OSM-Relation | 5.4 | 45/40 | 1 h 20 | T1 | T1 | [r16025909](https://www.openstreetmap.org/relation/16025909) „Iseltwald - Giessbach (Uferweg)“ v3 |
| First – Grosse Scheidegg (`first-grosse-scheidegg`) | OSM-Relation | 6.0 | 224/340 | 1 h 45 | T2 | T2 | [r2407581](https://www.openstreetmap.org/relation/2407581) „First - Grosse Scheidegg (Höhenweg 2400)“ v17 |
| Planplatten – Käserstatt (Hasliberg) (`planplatten-kaeserstatt`) | Geroutet (Wegnetz) | 5.9 | 68/478 | 1 h 35 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Tal der 72 Wasserfälle Lauterbrunnen – Stechelberg (`lauterbrunnen-stechelberg`) | Geroutet (Wegnetz) | 7.2 | 172/74 | 2 h 00 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Panorama-Rundweg Thunersee Sigriswil – Interlaken (`panorama-rundweg-thunersee-2`) | Geroutet (Wegnetz) | 17.6 | 344/569 | 4 h 40 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Grimsel Hospiz – Lauteraarhütte (`lauteraarhuette`) | Geroutet (Wegnetz) | 10.5 | 684/254 | 3 h 40 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Jaman – Rochers de Naye (`rochers-de-naye`) | Geroutet (Wegnetz) | 3.5 | 365/69 | 1 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Dent de Vaulion (`dent-de-vaulion`) | Geroutet (Wegnetz) | 7.6 | 469/468 | 2 h 35 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Mont Tendre – Mollendruz – Marchairuz (`mont-tendre`) | Geroutet (Wegnetz) | 18.4 | 796/524 | 5 h 25 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Col des Mosses – Lac Lioson (`lac-lioson`) | Geroutet (Wegnetz) | 6.3 | 405/405 | 2 h 10 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Pont de Nant – Pas de Cheville – Derborence (`pont-de-nant-derborence`) | Geroutet (Wegnetz) | 13.7 | 987/763 | 5 h 00 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Le Chasseron ab Sainte-Croix (`chasseron`) | Geroutet (Wegnetz) | 10.7 | 625/625 | 3 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Schwarzsee – Kaiseregg (`kaiseregg`) | Geroutet (Wegnetz) | 9.8 | 915/1215 | 5 h 00 | T4 ⚠ | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 2.4 km länger – nicht übernommen, kürzester Weg |
| Mont Vully (`mont-vully`) | Geroutet (Wegnetz) | 6.9 | 247/243 | 2 h 00 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Plan-Francey – Crête du Moléson (`moleson-crete`) | Geroutet (Wegnetz) | 6.5 | 143/927 | 2 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Gorges de l'Areuse Noiraigue – Boudry (`gorges-de-l-areuse`) | OSM-Relation | 11.8 | 74/356 | 2 h 55 | T2 | T2 | [r21111998](https://www.openstreetmap.org/relation/21111998) „Sentier des Gorges de l'Areuse“ v4 |
| Combe Grède – Chasseral (`combe-grede-chasseral`) | Geroutet (Wegnetz) | 17.9 | 987/986 | 6 h 00 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Rundweg ab Saint-Ursanne (`saint-ursanne-boucle`) | Geroutet (Wegnetz) | 14.4 | 747/748 | 4 h 45 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Étang de la Gruère – Saignelégier (`etang-de-la-gruere`) | Geroutet (Wegnetz) | 6.4 | 96/107 | 1 h 35 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Bahnerlebnisweg Albula Preda – Bergün (`bahnerlebnisweg-albula`) | Teilstück einer OSM-Relation | 6.6 | 12/436 | 1 h 40 | T2 ⚠ | T1 | [r912420](https://www.openstreetmap.org/relation/912420) „Bahnerlebnisweg Albula“ v20 |
| Caumasee – Conn – Il Spir (Ruinaulta) (`caumasee-ruinaulta`) | Geroutet (Wegnetz) | 7.5 | 219/218 | 2 h 05 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Oberalppass – Lai da Tuma (Rheinquelle) (`lai-da-tuma`) | OSM-Relation | 10.9 | 904/909 | 4 h 25 | T4 ⚠ | T2 | [r19465315](https://www.openstreetmap.org/relation/19465315) „Pazolastock-Rheinquelle-Weg“ v5 |
| Murtèl – Fuorcla Surlej – Val Roseg – Pontresina (`fuorcla-surlej-roseg`) | Geroutet (Wegnetz) | 13.5 | 130/1027 | 3 h 40 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Maloja – Pass Lunghin – Bivio (`lunghin-wasserscheide`) | OFFEN | – | – | – | – | T2 | keine passende OSM-Relation; Routing: Umweg-Verdacht: 27.7 km Weg für 11.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch) |
| Seeuferweg Sils – Isola – Maloja (`silsersee-uferweg`) | Geroutet (Wegnetz) | 7.4 | 75/75 | 1 h 50 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Alp Grüm – Lagh da Palü – Cavaglia (`alp-gruem-cavaglia`) | OSM-Relation | 3.0 | 0/393 | 0 h 50 | T2 | T2 | [r168421](https://www.openstreetmap.org/relation/168421) „Alp Grüm-Cavaglia“ v9 |
| Nationalpark-Rundweg Margunet (`margunet`) | Geroutet (Wegnetz) | 6.9 | 405/546 | 2 h 25 | – | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Weissfluhjoch – Felsenweg – Strelapass (`weissfluhjoch-strelapass`) | Geroutet (Wegnetz) | 2.9 | 7/315 | 0 h 50 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Arosa Hörnli – Urdental – Parpaner Rothorn (`hoernli-urdental-rothorn`) | Geroutet (Wegnetz) | 9.8 | 1272/247 | 4 h 25 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| ViaSpluga Thusis – Viamala – Andeer (`viaspluga-viamala`) | Geroutet (Wegnetz) | 18.9 | 922/626 | 5 h 45 | T2 ⚠ | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Heidiweg Maienfeld (`heidiweg-maienfeld`) | Geroutet (Wegnetz) | 4.8 | 169/165 | 1 h 20 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Uinaschlucht Sur En – Uina Dadaint (`val-d-uina`) | Geroutet (Wegnetz) | 6.7 | 670/16 | 2 h 20 | – | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sentiero Panoramico Casaccia – Soglio (`sentiero-panoramico-bregaglia`) | Teilstück einer OSM-Relation | 14.2 | 364/726 | 4 h 00 | T3 ⚠ | T2 | [r14449306](https://www.openstreetmap.org/relation/14449306) „Sentiero Panoramico“ v14 |
| Vrin – Pass Diesrut – Greina – Terrihütte (`greina-diesrut`) | Geroutet (Wegnetz) | 13.8 | 1076/615 | 5 h 00 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Strada Alta Leventina Airolo – Osco (`strada-alta-airolo-osco`) | Teilstück einer OSM-Relation | 17.4 | 646/654 | 5 h 00 | T2 | T2 | [r1152292](https://www.openstreetmap.org/relation/1152292) „Strada Alta“ v66 |
| Sentiero del Monte San Giorgio (`monte-san-giorgio`) | Geroutet (Wegnetz) | 10.7 | 312/316 | 2 h 55 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sentiero dell'olivo Castagnola – Gandria (`sentiero-dell-olivo`) | Geroutet (Wegnetz) | 2.4 | 32/79 | 0 h 35 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Cardada – Cimetta – Alpe Vegnasca (`cardada-cimetta`) | Geroutet (Wegnetz) | 5.9 | 314/316 | 2 h 05 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Seenrunde Val Piora (`val-piora-laghi`) | Geroutet (Wegnetz) | 12.3 | 355/354 | 3 h 30 | T4 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Val Bavona Foroglio – San Carlo (`val-bavona`) | Geroutet (Wegnetz) | 6.9 | 369/39 | 2 h 05 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Via del Mercato Camedo – Intragna (`via-del-mercato`) | OSM-Relation | 12.2 | 558/769 | 4 h 00 | T2 | T2 | [r19762876](https://www.openstreetmap.org/relation/19762876) „La Via del Mercato“ v4 |
| Sentiero del Monte Generoso (`monte-generoso`) | Geroutet (Wegnetz) | 9.3 | 606/607 | 3 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Lago Tremorgio – Passo Campolungo – Capanna Leìt (`tremorgio-campolungo`) | Geroutet (Wegnetz) | 9.4 | 641/643 | 3 h 30 | T3 | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Giro della Valle di Muggio (`giro-valle-di-muggio`) | Geroutet (Wegnetz) | 8.8 | 511/516 | 2 h 55 | T1 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Sentiero del Monte Gambarogno (`monte-gambarogno`) | Geroutet (Wegnetz) | 7.3 | 360/812 | 2 h 40 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz nicht möglich – kürzester Weg |
| Walenpfad Bannalp – Brunni (`walenpfad`) | OSM-Relation | 11.6 | 554/672 | 3 h 45 | T2 | T2 | [r8413365](https://www.openstreetmap.org/relation/8413365) „Walenpfad“ v12 |
| Weg der Schweiz Rütli – Bauen (`weg-der-schweiz-1`) | OSM-Relation | 9.4 | 477/480 | 3 h 00 | T2 | T2 | [r8206451](https://www.openstreetmap.org/relation/8206451) „Weg der Schweiz“ v94 |
| Golzern – Golzernsee – Windgällenhütte (`golzernsee-windgaellenhuette`) | OSM-Relation | 5.7 | 599/599 | 2 h 45 | T2 | T2 | [r1765798](https://www.openstreetmap.org/relation/1765798) „Seewen - Windgällenhütte“ v5 |
| Rundwanderung Göscheneralpsee (`goescheneralpsee`) | OSM-Relation | 8.8 | 426/425 | 2 h 45 | T2 | T2 | [r317468](https://www.openstreetmap.org/relation/317468) „Göscheneralp Seerundweg“ v10 |
| Bürgenstock Felsenweg (`buergenstock-felsenweg`) | Geroutet (Wegnetz) | 3.0 | 144/139 | 1 h 00 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Pilatus Kulm – Blumenpfad – Tomlishorn (`pilatus-tomlishorn`) | Geroutet (Wegnetz) | 3.3 | 140/140 | 1 h 00 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Weg der Visionen Flüeli-Ranft – Sachseln (`weg-der-visionen`) | Geroutet (Wegnetz) | 4.4 | 92/331 | 1 h 15 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Little Patagonia Engelberg (Fürenalp – Stäuber) (`little-patagonia`) | Geroutet (Wegnetz) | 24.2 | 1058/1058 | 7 h 40 | T4 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Urwaldweg Bödmeren (`urwaldweg-boedmeren`) | Geroutet (Wegnetz) | 7.6 | 306/303 | 2 h 10 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Zugerberg – Gnipen – Wildspitz – Sattel (`zugerberg-wildspitz`) | Geroutet (Wegnetz) | 15.9 | 849/1004 | 5 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Clariden-Höhenweg Klausenpass – Fisetenpass (`clariden-hoehenweg`) | OSM-Relation | 9.2 | 455/391 | 2 h 50 | T2 | T2 | [r5342412](https://www.openstreetmap.org/relation/5342412) „Clariden Höhenweg“ v21 |
| Brienzer Rothorn – Eisee – Sörenberg (`brienzer-rothorn-soerenberg`) | OSM-Relation | 9.9 | 49/1185 | 2 h 55 | T2 | T2 | [r6477122](https://www.openstreetmap.org/relation/6477122) „Emmenuferweg - Etappe 1“ v61 |
| Hochstollen-Rundtour Melchsee-Frutt (`hochstollen-rundtour`) | Geroutet (Wegnetz) | 12.9 | 1010/1013 | 5 h 35 | T4 ⚠ | T3 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| 5-Seen-Wanderung Pizol (`pizol-5-seen`) | Geroutet (Wegnetz) | 10.7 | 554/916 | 3 h 45 | T3 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Drei-Seen-Wanderung Alpstein (`alpstein-drei-seen`) | Geroutet (Wegnetz) | 19.5 | 1440/1383 | 7 h 45 | T5 ⚠ | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Klangweg Toggenburg (`klangweg-toggenburg`) | OSM-Relation | 6.3 | 76/241 | 1 h 35 | T1 | T1 | [r29003](https://www.openstreetmap.org/relation/29003) „Klangweg Toggenburg“ v23 |
| Iltios – Chäserrugg (`chaeserrugg-iltios`) | Geroutet (Wegnetz) | 3.2 | 605/0 | 1 h 40 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Braunwald – Oberblegisee – Luchsingen (`oberblegisee`) | Geroutet (Wegnetz) | 9.0 | 147/602 | 2 h 25 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Murgseen-Rundtour (`murgseen`) | Geroutet (Wegnetz) | 10.6 | 620/615 | 3 h 30 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Witzweg Heiden – Walzenhausen (`witzweg`) | OSM-Relation | 8.1 | 181/295 | 2 h 10 | – | T1 | [r14460829](https://www.openstreetmap.org/relation/14460829) „Witzweg“ v20 |
| Klöntalersee (`kloentalersee`) | Teilstück einer OSM-Relation | 5.4 | 164/161 | 1 h 30 | T1 | T1 | [r16417579](https://www.openstreetmap.org/relation/16417579) „Seerundweg Klöntal“ v2 |
| Taminaschlucht – Altes Bad Pfäfers (`taminaschlucht`) | OSM-Relation | 12.7 | 419/421 | 3 h 40 | T1 | T1 | [r15754078](https://www.openstreetmap.org/relation/15754078) „Taminaschlucht Rundweg“ v12; Lücken der Relation über das Wegnetz geschlossen (1233 m) |
| Gratwanderung Weissbad – Kronberg (`kronberg-gratwanderung`) | Geroutet (Wegnetz) | 10.1 | 976/136 | 3 h 50 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Weesen – Seerenbachfälle – Quinten (`weesen-quinten`) | Geroutet (Wegnetz) | 10.1 | 417/406 | 3 h 15 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| ViaRhenana Schaffhausen – Rheinfall – Rheinau (`viarhenana-rheinfall`) | OSM-Relation | 14.4 | 113/151 | 3 h 35 | T1 | T1 | [r12907711](https://www.openstreetmap.org/relation/12907711) „ViaRhenana“ v19 |
| Steg – Hörnli (`hoernli-steg`) | Geroutet (Wegnetz) | 6.9 | 429/429 | 2 h 35 | T2 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Albispass – Albishorn – Sihlwald (`albisgrat`) | Geroutet (Wegnetz) | 8.2 | 224/532 | 2 h 25 | T2 ⚠ | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Hinwil – Bachtel (`bachtel`) | Geroutet (Wegnetz) | 10.1 | 547/547 | 3 h 15 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Lüderenalp – Napf (`luederenalp-napf`) | OSM-Relation | 12.1 | 572/306 | 3 h 45 | T3 ⚠ | T2 | [r10961637](https://www.openstreetmap.org/relation/10961637) „Alpenpanorama-Weg“ v8 |
| Jura-Höhenweg Balsthal – Weissenstein (`jura-hoehenweg-balsthal-weissenstein`) | OSM-Relation | 20.4 | 1108/342 | 6 h 10 | T2 | T2 | [r16818456](https://www.openstreetmap.org/relation/16818456) „Jura-Höhenweg“ v7 |
| Seeuferweg Hallwilersee (`hallwilersee`) | Geroutet (Wegnetz) | 25.4 | 254/254 | 6 h 20 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Rebenweg Biel – La Neuveville (`rebenweg-bielersee`) | Geroutet (Wegnetz) | 11.9 | 153/199 | 3 h 00 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |
| Twannbachschlucht (`twannbachschlucht`) | Geroutet (Wegnetz) | 4.6 | 388/10 | 1 h 35 | – | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 1.0 km länger – nicht übernommen, kürzester Weg |
| ViaSurprise Dornach – Gempen – Seewen (`gempen-viasurprise`) | Geroutet (Wegnetz) | 12.9 | 539/320 | 3 h 45 | T1 | T1 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 2.1 km länger – nicht übernommen, kürzester Weg |
| Gratwanderung zur Belchenflue (`belchenflue`) | Geroutet (Wegnetz) | 10.1 | 460/434 | 3 h 00 | T2 | T2 | keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D) |

## Details je Route

### 5-Seenweg Zermatt (`5-seenweg-zermatt`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Blauherd“ → Übrige Bahnen Blauherd (Patrullarve) (VS) - Zermatt (gazetteer, 46.01696/7.79038)
- end: „Sunnegga“ → Übrige Bahnen Sunnegga (Eisflue) (VS) - Zermatt (gazetteer, 46.01660/7.76918)
- via1: „See: Stellisee“ → See Stellisee (VS) - Zermatt (gazetteer, 46.01342/7.80030)
- via2: „See: Grüensee“ → See Grüensee (VS) - Zermatt (gazetteer, 46.00558/7.78571)
- via3: „See: Leisee“ → See Leisee (VS) - Zermatt (gazetteer, 46.01505/7.77247)
- Track-Anfang 20 m vom Startort, Track-Ende 7 m vom Zielort
- SAC-Anteile (Länge): T2 40 %, T3 2 %, ohne Angabe 58 %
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Schynige Platte“ → Massiv Schynige Platte (BE) - Bönigen,Gsteigwiler,Gündlischwand (gazetteer, 46.65363/7.90841)
- end: „Gipfel: First“ → Gipfel First (BE) - Grindelwald (gazetteer, 46.66035/8.05305)
- via1: „Faulhorn“ → Alpiner Gipfel Faulhorn (BE) - Grindelwald (gazetteer, 46.67484/7.99908)
- Track-Anfang 8 m vom Startort, Track-Ende 2 m vom Zielort
- SAC-Anteile (Länge): T2 86 %, ohne Angabe 14 %

### Hardergrat (`hardergrat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 6.2 km länger – nicht übernommen, kürzester Weg
- start: „Harder Kulm“ → Aussichtspunkt Harder Kulm (BE) - Unterseen (gazetteer, 46.69715/7.85162)
- end: „Brienzer Rothorn“ → Hauptgipfel Brienzer Rothorn (BE) - Brienz (BE) (gazetteer, 46.78711/8.04691)
- Track-Anfang 11 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 2 %, T2 38 %, T3 26 %, T4 34 %, ohne Angabe 0 %

### Oeschinensee Höhenweg (`oeschinensee-hoehenweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Übrige Bahnen: Oeschinen“ → Übrige Bahnen Oeschinen (Bergstation) (BE) - Kandersteg (gazetteer, 46.50182/7.69781)
- end: „Oeschinensee“ → Rodelbahn Rodelbahn Oeschinensee (BE) - Kandersteg (gazetteer, 46.50239/7.69432)
- via1: „Heuberg“ → Aussichtspunkt Heuberg (BE) - Kandersteg (gazetteer, 46.50375/7.72086)
- Track-Anfang 17 m vom Startort, Track-Ende 161 m vom Zielort
- SAC-Anteile (Länge): T2 37 %, ohne Angabe 63 %

### First – Bachalpsee (`bachalpsee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Gipfel: First“ → Gipfel First (BE) - Grindelwald (gazetteer, 46.66035/8.05305)
- end: „See: Bachsee“ → See Bachsee (BE) - Grindelwald (gazetteer, 46.66953/8.02130)
- Track-Anfang 2 m vom Startort, Track-Ende 112 m vom Zielort
- SAC-Anteile (Länge): T2 31 %, ohne Angabe 69 %

### Kandersteg – Hohtürli – Griesalp (`hohtuerli`)

- Ergebnis: **OFFEN** – keine passende OSM-Relation; Routing: Umweg-Verdacht: 32.8 km Weg für 12.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch)
- start: „Ort: Kandersteg“ → Ort Kandersteg (BE) - Kandersteg (gazetteer, 46.49331/7.67106)
- end: „Griesalp“ → Ort Griesalp (BE) - Reichenbach im Kandertal (gazetteer, 46.54780/7.76258)
- via1: „Hohtürli“ → Pass Hohtürli (BE) - Kandersteg (gazetteer, 46.51112/7.77020)

### Gemmipass Leukerbad – Kandersteg (`gemmipass`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Leukerbad“ → Ort Leukerbad Loèche-les-Bains (VS) - Leukerbad (gazetteer, 46.37868/7.62840)
- end: „Ort: Kandersteg“ → Ort Kandersteg (BE) - Kandersteg (gazetteer, 46.49331/7.67106)
- via1: „Gemmipass“ → Uebrige Bahnen Gemmipass (VS) - Leukerbad (gazetteer, 46.39806/7.61626)
- via2: „Schwarenbach“ → Gebaeude Berghotel Schwarenbach (VS) - Leukerbad (gazetteer, 46.43206/7.62493)
- Track-Anfang 12 m vom Startort, Track-Ende 33 m vom Zielort
- SAC-Anteile (Länge): T1 27 %, T2 4 %, T3 13 %, ohne Angabe 55 %
- Verworfene Namenstreffer (5):
  - r17769761 „Gemmipass“: Lücke von 3245 m im Verlauf
  - r17792481 „Leukerbad Gemmi“: verfehlt Zwischenpunkt um 3.8 km
  - r18507055 „Gemmipass Schwarenbach“: Endpunkte passen nicht (Start 2.5 km, Ziel 7.7 km entfernt)
  - r18507056 „Gemmipass Schwarenbach“: Endpunkte passen nicht (Start 2.4 km, Ziel 7.7 km entfernt)
  - r19718220 „Leukerbad Gemmi“: verfehlt Zwischenpunkt um 1.1 km

### Lötschentaler Höhenweg (`loetschentaler-hoehenweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Lauchernalp“ → Ort Lauchernalp (VS) - Wiler (Lötschen) (gazetteer, 46.41140/7.77796)
- end: „Fafleralp“ → Ort Fafleralp (VS) - Blatten (gazetteer, 46.43437/7.85628)
- Track-Anfang 10 m vom Startort, Track-Ende 21 m vom Zielort
- SAC-Anteile (Länge): T1 25 %, T2 14 %, ohne Angabe 61 %

### Aletsch Panoramaweg (`aletsch-panoramaweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Moosfluh“ → Übrige Bahnen Moosfluh (VS) - Riederalp (gazetteer, 46.39593/8.04886)
- end: „Fiescheralp“ → Ort Fiescheralp (VS) - Fiesch (gazetteer, 46.41225/8.10382)
- Track-Anfang 46 m vom Startort, Track-Ende 50 m vom Zielort
- SAC-Anteile (Länge): T1 37 %, T2 1 %, ohne Angabe 62 %
- Verworfene Namenstreffer (1):
  - r1773474 „Aletsch Panoramaweg“: Endpunkte passen nicht (Start 6.3 km, Ziel 4.6 km entfernt)

### Bisse du Ro (`bisse-du-ro`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Plans Mayens“ → Staudamm Plans Mayens (VS) - Lens (gazetteer, 46.31242/7.46619)
- end: „Er de Chermignon“ → Gebiet Er de Chermignon (VS) - Icogne (gazetteer, 46.34287/7.46462)
- Track-Anfang 45 m vom Startort, Track-Ende 217 m vom Zielort
- SAC-Anteile (Länge): T2 7 %, T3 14 %, ohne Angabe 80 %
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Aussichtspunkt: Weissenstein“ → Aussichtspunkt Weissenstein (SO) - Oberdorf (SO) (gazetteer, 47.25156/7.50841)
- end: „Hasenmatt“ → Hasenmatt (SO) - Lommiswil (gazetteer, 47.22176/7.46828)
- Track-Anfang 0 m vom Startort, Track-Ende 40 m vom Zielort
- SAC-Anteile (Länge): T1 3 %, T2 28 %, ohne Angabe 70 %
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Baden“ → Ort Baden (AG) - Baden (gazetteer, 47.47592/8.30322)
- end: „Ort: Regensberg“ → Ort Regensberg (ZH) - Regensberg (gazetteer, 47.48277/8.43693)
- via1: „Burghorn“ → Huegel Burghorn (ZH) - Niederweningen (gazetteer, 47.48087/8.36337)
- Track-Anfang 13 m vom Startort, Track-Ende 12 m vom Zielort
- SAC-Anteile (Länge): T1 28 %, T2 22 %, T3 22 %, ohne Angabe 28 %
- Verworfene Namenstreffer (4):
  - r5186180 „Altlägern - Lägern Hochwacht“: verfehlt Zwischenpunkt um 2.1 km
  - r5189250 „Längern Hochwacht - Lägernweid“: verfehlt Zwischenpunkt um 2.5 km
  - r9510540 „Oberweningen - Lägernweid“: verfehlt Zwischenpunkt um 2.5 km
  - r17436563 „Planetenweg Lägern“: Endpunkte passen nicht (Start 4.6 km, Ziel 1.2 km entfernt)

### Rigi Panoramaweg (`rigi-panoramaweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Rigi Kaltbad“ → Ort Rigi Kaltbad (LU) - Weggis (gazetteer, 47.04527/8.46694)
- end: „Rigi Scheidegg“ → Ort Rigi Scheidegg (SZ) - Arth (gazetteer, 47.02734/8.52339)
- Track-Anfang 25 m vom Startort, Track-Ende 41 m vom Zielort
- SAC-Anteile (Länge): T1 31 %, T2 32 %, ohne Angabe 37 %

### Gratwanderung Klingenstock – Fronalpstock (`stoos-grat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ebenalp“ → Übrige Bahnen Ebenalp (AI) - Schwende-Rüte (gazetteer, 47.28482/9.41221)
- end: „Wasserauen“ → Ort Wasserauen (AI) - Schwende-Rüte (gazetteer, 47.28612/9.42964)
- via1: „Wildkirchli“ → Kapelle Wildkirchli Altarhöhle (AI) - Schwende-Rüte (gazetteer, 47.28433/9.41508)
- via2: „Seealpsee“ → Seealpsee (AI) - Schwende-Rüte (gazetteer, 47.26970/9.40210)
- Track-Anfang 12 m vom Startort, Track-Ende 47 m vom Zielort
- SAC-Anteile (Länge): T1 1 %, T2 18 %, T3 29 %, ohne Angabe 52 %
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Säntis“ → Übrige Bahnen Säntis (AR) - Hundwil (gazetteer, 47.24946/9.34216)
- end: „Rotsteinpass“ → Pass Rotsteinpass (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.24279/9.36535)
- Track-Anfang 24 m vom Startort, Track-Ende 0 m vom Zielort
- SAC-Anteile (Länge): T1 6 %, T3 92 %, T4 2 %

### Panoramaweg Muottas Muragl – Alp Languard (`muottas-muragl-languard`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Muottas Muragl“ → Gipfel Muottas Muragl (GR) - Samedan (gazetteer, 46.52396/9.90983)
- end: „Alp Languard“ → Flurname swisstopo Alp Languard (GR) - Pontresina (gazetteer, 46.48800/9.91851)
- via1: „Segantini“ → Gebaeude Chamanna Segantini (GR) - Pontresina (gazetteer, 46.50609/9.91367)
- Track-Anfang 10 m vom Startort, Track-Ende 32 m vom Zielort
- SAC-Anteile (Länge): T1 8 %, T2 68 %, T3 9 %, ohne Angabe 15 %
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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: S-chanf“ → Ort S-chanf (GR) - S-chanf (gazetteer, 46.61235/9.98471)
- end: „Alp Purcher“ → Flurname swisstopo Alp Purchèr (GR) - S-chanf (gazetteer, 46.60505/10.05262)
- Track-Anfang 7 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 56 %, ohne Angabe 44 %
- Verworfene Namenstreffer (1):
  - r14651642 „Senda Val Trupchun“: Endpunkte passen nicht (Start 2.0 km, Ziel 0.0 km entfernt)

### Monte Tamaro – Monte Lema (`tamaro-lema`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Alpe Foppa“ → Rodelbahn Pista per slittini Alpe Foppa (TI) - Monteceneri (gazetteer, 46.11399/8.89213)
- end: „Monte Lema“ → Übrige Bahnen Monte Lema (TI) - Lema (gazetteer, 46.04081/8.83547)
- via1: „Monte Tamaro“ → Hauptgipfel Monte Tamaro (TI) - Gambarogno (gazetteer, 46.10388/8.86598)
- Track-Anfang 52 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 16 %, T2 81 %, ohne Angabe 4 %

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

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Niederhorn“ → Niederhorn (BE) - Beatenberg,Sigriswil (gazetteer, 46.71044/7.77458)
- end: „Gemmenalphorn“ → Gipfel Gemmenalphorn (BE) - Beatenberg (gazetteer, 46.73196/7.80664)
- Track-Anfang 3 m vom Startort, Track-Ende 1 m vom Zielort
- SAC-Anteile (Länge): T2 93 %, ohne Angabe 7 %

### Höhenweg Grächen – Saas-Fee (Balfrin-Höhenweg) (`hoehenweg-graechen-saas-fee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Übrige Bahnen: Hannigalp“ → Übrige Bahnen Hannigalp (Bergst. Grächen) (VS) - Grächen (gazetteer, 46.20684/7.86652)
- end: „Ort: Saas-Fee“ → Ort Saas-Fee (VS) - Saas-Fee (gazetteer, 46.10979/7.92853)
- Track-Anfang 37 m vom Startort, Track-Ende 6 m vom Zielort
- SAC-Anteile (Länge): T2 12 %, T3 65 %, ohne Angabe 23 %

### Gornergrat – Riffelsee – Riffelalp (`gornergrat-riffelsee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Aussichtspunkt: Gornergrat“ → Aussichtspunkt Gornergrat (VS) - Zermatt (gazetteer, 45.98332/7.78463)
- end: „Ort: Riffelalp“ → Ort Riffelalp (VS) - Zermatt (gazetteer, 46.00000/7.75106)
- via1: „See: Riffelsee“ → See Riffelsee (VS) - Zermatt (gazetteer, 45.98338/7.76209)
- via2: „Riffelberg“ → Gebiet Riffelberg (VS) - Zermatt (gazetteer, 45.98928/7.75895)
- Track-Anfang 11 m vom Startort, Track-Ende 28 m vom Zielort
- SAC-Anteile (Länge): T1 7 %, T2 60 %, ohne Angabe 33 %
- Verworfene Namenstreffer (2):
  - r19449419 „360° Loop Gornergrat“: verfehlt Zwischenpunkt um 1.7 km
  - r19449453 „Riffelseeweg“: Endpunkte passen nicht (Start 1.5 km, Ziel 0.9 km entfernt)

### Edelweissweg Zermatt – Trift – Höhbalmen (`edelweissweg-hoehbalmen`)

- Ergebnis: **OSM-Relation**
- start: „Zermatt“ → Zermatt (VS) - Zermatt (gazetteer, 46.01754/7.74657)
- end: „Zermatt“ → Zermatt (VS) - Zermatt (gazetteer, 46.01754/7.74657)
- via1: „Lokalname swisstopo: Trift“ → Lokalname swisstopo Trift (VS) - Zermatt (gazetteer, 46.02974/7.72082)
- via2: „Höhbalmen“ → Gebiet Höhbalmen (VS) - Zermatt (gazetteer, 46.01852/7.71815)
- via3: „Ort: Zmutt“ → Ort Zmutt (VS) - Zermatt (gazetteer, 46.00671/7.71794)
- Track-Anfang 356 m vom Startort, Track-Ende 356 m vom Zielort
- SAC-Anteile (Länge): T2 19 %, T3 38 %, ohne Angabe 44 %

### Lötschberger Südrampe Hohtenn – Ausserberg (`loetschberg-suedrampe`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Hohtenn“ → Ort Hohtenn (VS) - Steg-Hohtenn (gazetteer, 46.31911/7.75566)
- end: „Ort: Ausserberg“ → Ort Ausserberg (VS) - Ausserberg (gazetteer, 46.31488/7.85196)
- via1: „Bietschtal“ → Tal Bietschtal (VS) - Raron,Niedergesteln,Wiler (Lötschen),Ausserberg,Baltschieder,Blatten (gazetteer, 46.35608/7.82998)
- Track-Anfang 13 m vom Startort, Track-Ende 21 m vom Zielort
- SAC-Anteile (Länge): T1 24 %, T2 18 %, T3 4 %, ohne Angabe 54 %
- Verworfene Namenstreffer (1):
  - r2839216 „Lötschberger Südrampe“: verfehlt Zwischenpunkt um 3.5 km

### Belalp – Hängebrücke – Riederalp (`belalp-haengebruecke-riederalp`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Belalp“ → Ort Belalp (VS) - Naters (gazetteer, 46.37195/7.97312)
- end: „Ort: Riederalp“ → Ort Riederalp (VS) - Riederalp (gazetteer, 46.38018/8.03533)
- via1: „Gebiet: Üsser Aletschji“ → Gebiet Üsser Aletschji (VS) - Riederalp,Naters (gazetteer, 46.39386/8.00065)
- via2: „Riederfurka“ → Sesselbahn Riederfurka (VS) - Riederalp (gazetteer, 46.37499/8.01977)
- Track-Anfang 14 m vom Startort, Track-Ende 25 m vom Zielort
- SAC-Anteile (Länge): T1 6 %, T2 56 %, ohne Angabe 38 %
- Verworfene Namenstreffer (2):
  - r12798575 „Randa Hängebrückenweg“: verfehlt Zwischenpunkt um 35.7 km
  - r14450102 „Leiternweide Hängebrückenweg“: Lücke 91 m nicht überbrückbar

### Fiescheralp – Tälligrattunnel – Märjelensee (`maerjelensee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Fiescheralp“ → Ort Fiescheralp (VS) - Fiesch (gazetteer, 46.41225/8.10382)
- end: „Ort: Fiescheralp“ → Ort Fiescheralp (VS) - Fiesch (gazetteer, 46.41225/8.10382)
- via1: „Gletscherstube“ → Gebaeude Gletscherstube Märjelen (VS) - Fieschertal (gazetteer, 46.44044/8.10203)
- via2: „Gebiet: Märjela“ → Gebiet Märjela (VS) - Fieschertal (gazetteer, 46.44256/8.10265)
- Track-Anfang 50 m vom Startort, Track-Ende 50 m vom Zielort
- SAC-Anteile (Länge): T1 18 %, T2 8 %, ohne Angabe 73 %
- Verworfene Namenstreffer (1):
  - r19651264 „Fieschertal - Burghütte - Märjele“: Relation lückenhaft (24 % müssten ergänzt werden)

### Albinenleitern Leukerbad – Albinen (`albinen-leitern`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Leukerbad“ → Ort Leukerbad Loèche-les-Bains (VS) - Leukerbad (gazetteer, 46.37868/7.62840)
- end: „Ort: Albinen“ → Ort Albinen (VS) - Albinen (gazetteer, 46.34060/7.63419)
- Track-Anfang 131 m vom Startort, Track-Ende 65 m vom Zielort
- SAC-Anteile (Länge): T1 47 %, ohne Angabe 53 %
- Verworfene Namenstreffer (2):
  - r10147958 „Leuk Stadt Albinen“: Endpunkte passen nicht (Start 4.3 km, Ziel 0.1 km entfernt)
  - r19694472 „Albinenleitern“: Endpunkte passen nicht (Start 2.0 km, Ziel 2.4 km entfernt)

### Arolla – Lac Bleu – La Gouille (`lac-bleu-arolla`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Arolla“ → Ort Arolla (VS) - Evolène (gazetteer, 46.02606/7.48129)
- end: „Ort: Arolla“ → Ort Arolla (VS) - Evolène (gazetteer, 46.02606/7.48129)
- via1: „See: Le Lac Bleu“ → See Le Lac Bleu (VS) - Evolène (gazetteer, 46.05061/7.48015)
- via2: „Ort: La Gouille“ → Ort La Gouille (VS) - Evolène (gazetteer, 46.05414/7.49008)
- via3: „Ort: Pramousse“ → Ort Pramousse (VS) - Evolène (gazetteer, 46.04047/7.48999)
- Track-Anfang 23 m vom Startort, Track-Ende 23 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, T2 45 %, ohne Angabe 33 %

### Stockalperweg Simplon Dorf – Gondo (`stockalperweg-gondo`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Ort: Simplon Dorf“ → Ort Simplon Dorf (VS) - Simplon (gazetteer, 46.19697/8.05515)
- end: „Ort: Gondo“ → Ort Gondo (VS) - Zwischbergen (gazetteer, 46.19593/8.13923)
- via1: „Gabi“ → Ort Gabi (Simplon) (VS) - Simplon (gazetteer, 46.18511/8.07383)
- Track-Anfang 60 m vom Startort, Track-Ende 19 m vom Zielort
- SAC-Anteile (Länge): T1 25 %, T2 21 %, ohne Angabe 54 %

### Ferret – Lacs de Fenêtre – Grand-St-Bernard (`lacs-de-fenetre`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Ferret“ → Ort Ferret (VS) - Orsières (gazetteer, 45.91555/7.10576)
- end: „Gebaeude: Hospice du Grand-Saint-Bernard“ → Gebaeude Hospice du Grand-Saint-Bernard (VS) - Bourg-Saint-Pierre (gazetteer, 45.86913/7.17067)
- via1: „See: Lacs de Fenêtre“ → See Lacs de Fenêtre (VS) - Orsières (gazetteer, 45.88845/7.14124)
- Track-Anfang 55 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T2 52 %, T4 16 %, ohne Angabe 32 %
- Verworfene Namenstreffer (5):
  - r906786 „Col Fenêtre - Mont Avril“: verfehlt Zwischenpunkt um 16.0 km
  - r2408854 „Col du Grand-St-Bernard > Lacs de Fenêtre“: Endpunkte passen nicht (Start 3.9 km, Ziel 0.0 km entfernt)
  - r9678380 „Tour Du Mont Blanc - Variante de la Fenêtre d'Arpette“: verfehlt Zwischenpunkt um 15.8 km
  - r19607125 „Lacs de Fenêtre > Col du Bastillon“: Endpunkte passen nicht (Start 3.9 km, Ziel 3.3 km entfernt)
  - r19607126 „Lacs de Fenêtre > Fenêtre de Ferret“: Endpunkte passen nicht (Start 3.9 km, Ziel 2.1 km entfernt)

### Sentier de Salanfe (`sentier-de-salanfe`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Van d'en Haut“ → Flurname swisstopo Van d'en Haut (VS) - Salvan (gazetteer, 46.14025/6.99876)
- end: „Van d'en Haut“ → Flurname swisstopo Van d'en Haut (VS) - Salvan (gazetteer, 46.14025/6.99876)
- via1: „Auberge de Salanfe“ → Gebaeude Auberge de Salanfe (VS) - Evionnaz (gazetteer, 46.14466/6.97062)
- via2: „See: Lac de Salanfe“ → See Lac de Salanfe (VS) - Evionnaz (gazetteer, 46.14075/6.95856)
- Track-Anfang 14 m vom Startort, Track-Ende 14 m vom Zielort
- SAC-Anteile (Länge): T1 31 %, T2 46 %, ohne Angabe 22 %

### Höhenweg Kreuzboden – Almagelleralp – Saas-Almagell (`hoehenweg-almagelleralp`)

- Ergebnis: **OSM-Relation**
- start: „Kreuzboden“ → Uebrige Bahnen Kreuzboden (VS) - Saas-Grund (gazetteer, 46.13843/7.96431)
- end: „Ort: Saas-Almagell“ → Ort Saas-Almagell (VS) - Saas-Almagell (gazetteer, 46.09480/7.95760)
- via1: „Almagelleralp“ → Lokalname swisstopo Almagelleralp (VS) - Saas-Almagell (gazetteer, 46.10073/7.98484)
- Track-Anfang 27 m vom Startort, Track-Ende 327 m vom Zielort
- SAC-Anteile (Länge): T1 25 %, T2 58 %, T4 8 %, ohne Angabe 8 %
- Verworfene Namenstreffer (7):
  - r9198260 „Vie Storiche Monte Moro Saas Almagell“: verfehlt Zwischenpunkt um 2.2 km
  - r19640564 „Almagellerhütte - Sonnigpass“: verfehlt Zwischenpunkt um 2.0 km
  - r19795836 „Saas-Almagell - Berghaus Plattjen“: verfehlt Zwischenpunkt um 2.3 km
  - r19796782 „Saas-Fee - Saas-Almagell“: Lücke von 2154 m im Verlauf
  - r19802068 „Zenlauinen - Saas-Almagell“: verfehlt Zwischenpunkt um 1.8 km
  - r19802326 „Saas-Almagell - Almagelleralp“: Endpunkte passen nicht (Start 4.4 km, Ziel 0.3 km entfernt)
  - r19802330 „Saas-Almagell - Furggstalden“: verfehlt Zwischenpunkt um 2.0 km

### Lac de Moiry – Cabane de Moiry (`cabane-de-moiry`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Staumauer: Moiry“ → Staumauer Moiry (VS) - Anniviers (gazetteer, 46.13714/7.57081)
- end: „Cabane de Moiry“ → Gebaeude Cabane de Moiry CAS (VS) - Anniviers (gazetteer, 46.09070/7.59552)
- via1: „See: Lac de Moiry“ → See Lac de Moiry (VS) - Anniviers (gazetteer, 46.12851/7.57075)
- Track-Anfang 26 m vom Startort, Track-Ende 16 m vom Zielort
- SAC-Anteile (Länge): T2 34 %, T3 14 %, ohne Angabe 52 %
- Verworfene Namenstreffer (1):
  - r1231779 „Alpage de Torrent-Barrage de Moiry“: verfehlt Zwischenpunkt um 0.6 km

### Bisse du Levron (Verbier) (`bisse-du-levron`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Les Ruinettes“ → Flurname swisstopo Les Ruinettes (VS) - Val de Bagnes (gazetteer, 46.09056/7.25193)
- end: „Les Ruinettes“ → Flurname swisstopo Les Ruinettes (VS) - Val de Bagnes (gazetteer, 46.09056/7.25193)
- via1: „La Marlénaz“ → Bus Verbier, La Marlénaz (haltestellen, 46.10705/7.23664)
- Track-Anfang 5 m vom Startort, Track-Ende 5 m vom Zielort
- SAC-Anteile (Länge): T1 27 %, T2 41 %, ohne Angabe 32 %
- Verworfene Namenstreffer (1):
  - r906812 „Ancien Bisse du Levron“: kein Rundweg am Startort

### Suonenweg Niwärch – Gorperi – Undra (`niwaerch-ausserberg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Ausserberg“ → Ort Ausserberg (VS) - Ausserberg (gazetteer, 46.31488/7.85196)
- end: „Ort: Ausserberg“ → Ort Ausserberg (VS) - Ausserberg (gazetteer, 46.31488/7.85196)
- via1: „Niwärch“ → Niwärch (VS) - Ausserberg (gazetteer, 46.31895/7.85118)
- Track-Anfang 21 m vom Startort, Track-Ende 21 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %

### Le Flon – Lac de Taney (`lac-de-taney`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Le Flon“ → Ort Le Flon (VS) - Vouvry (gazetteer, 46.33738/6.85279)
- end: „Ort: Le Flon“ → Ort Le Flon (VS) - Vouvry (gazetteer, 46.33738/6.85279)
- via1: „Prélagine“ → Flurname swisstopo Prélagine (VS) - Vouvry (gazetteer, 46.34666/6.85706)
- via2: „See: Lac de Taney“ → See Lac de Taney (VS) - Vouvry (gazetteer, 46.34549/6.84019)
- Track-Anfang 3 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 26 %, ohne Angabe 74 %
- Verworfene Namenstreffer (1):
  - r10170004 „Miex-Lac de Taney (via Prélagine)“: kein Rundweg am Startort

### Panoramaweg Männlichen – Kleine Scheidegg (`maennlichen-kleine-scheidegg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Männlichen“ → Männlichen (BE) - Lauterbrunnen,Grindelwald (gazetteer, 46.61206/7.94194)
- end: „Kleine Scheidegg“ → Ort Kleine Scheidegg (BE) - Lauterbrunnen (gazetteer, 46.58469/7.96068)
- Track-Anfang 27 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 55 %, T3 12 %, ohne Angabe 33 %

### Grütschalp – Mürren (`gruetschalp-muerren`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Grütschalp“ → Uebrige Bahnen Grütschalp (BE) - Lauterbrunnen (gazetteer, 46.59658/7.89100)
- end: „Ort: Mürren“ → Ort Mürren (BE) - Lauterbrunnen (gazetteer, 46.55962/7.89175)
- via1: „Winteregg“ → Ort Winteregg (BE) - Lauterbrunnen (gazetteer, 46.58129/7.89684)
- Track-Anfang 46 m vom Startort, Track-Ende 6 m vom Zielort
- SAC-Anteile (Länge): T1 1 %, ohne Angabe 99 %

### Sulwald – Lobhornhütte (`lobhornhuette`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Sulwald“ → Übrige Bahnen Sulwald (BE) - Lauterbrunnen (gazetteer, 46.62353/7.88865)
- end: „Lobhornhütte“ → Gebaeude Lobhornhütte (BE) - Lauterbrunnen (gazetteer, 46.61850/7.86898)
- Track-Anfang 13 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): T2 88 %, ohne Angabe 12 %

### Engstligenfälle – Engstligenalp (`engstligenfaelle`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Unter dem Birg“ → Ort Unter dem Birg (BE) - Adelboden (gazetteer, 46.45831/7.56795)
- end: „Ort: Engstligenalp“ → Ort Engstligenalp (BE) - Adelboden (gazetteer, 46.44832/7.56577)
- Track-Anfang 248 m vom Startort, Track-Ende 45 m vom Zielort
- SAC-Anteile (Länge): T2 34 %, ohne Angabe 66 %
- Verworfene Namenstreffer (5):
  - r19643191 „Engstligenalp Rundwanderweg“: Endpunkte passen nicht (Start 1.0 km, Ziel 0.1 km entfernt)
  - r19643249 „Unter dem Birg - Engstligenfall“: Endpunkte passen nicht (Start 0.1 km, Ziel 1.2 km entfernt)
  - r19643261 „Engstligenalp - Ammertepass“: Endpunkte passen nicht (Start 1.9 km, Ziel 0.9 km entfernt)
  - r19643912 „Engstligenalp - Engstligengrat“: Endpunkte passen nicht (Start 0.9 km, Ziel 0.4 km entfernt)
  - r19643938 „Üeschinenhütte - Engstligengrat“: Endpunkte passen nicht (Start 2.5 km, Ziel 2.2 km entfernt)

### Lauenensee – Geltenhütte – Lauenensee (`lauenensee-geltenhuette`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Lauenensee“ → Gebaeude Restaurant Lauenensee (BE) - Lauenen (gazetteer, 46.39346/7.33724)
- end: „Lauenensee“ → Gebaeude Restaurant Lauenensee (BE) - Lauenen (gazetteer, 46.39346/7.33724)
- via1: „Geltenhütte“ → Gebaeude Geltenhütte SAC (BE) - Lauenen (gazetteer, 46.36960/7.33906)
- Track-Anfang 21 m vom Startort, Track-Ende 21 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (1):
  - r20125022 „Höhi-Wispile-Lauenensee-Weg“: verfehlt Zwischenpunkt um 2.4 km

### Kandersteg – Gasterntal – Selden (`gasterntal`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Kandersteg“ → Ort Kandersteg (BE) - Kandersteg (gazetteer, 46.49331/7.67106)
- end: „Selden, Hotel Gasterntal“ → Bus Selden, Hotel Gasterntal (haltestellen, 46.44470/7.72645)
- via1: „Chluse“ → Flurname swisstopo Chluse (BE) - Kandersteg (gazetteer, 46.47216/7.66183)
- Track-Anfang 215 m vom Startort, Track-Ende 127 m vom Zielort
- SAC-Anteile (Länge): T1 16 %, ohne Angabe 84 %
- Verworfene Namenstreffer (6):
  - r3953826 „Eggenschwand - Gastern/Waldhaus“: Endpunkte passen nicht (Start 1.8 km, Ziel 5.4 km entfernt)
  - r3953831 „Gastern/Waldhaus - Waldhaus“: verfehlt Zwischenpunkt um 0.9 km
  - r3955026 „04-Lötschberg Panoramaweg“: verfehlt Zwischenpunkt um 10.5 km
  - r19723064 „03-Lötschberg Panoramaweg“: verfehlt Zwischenpunkt um 5.7 km
  - r19723066 „01-Lötschberg Panoramaweg“: verfehlt Zwischenpunkt um 2.7 km
  - r19723067 „Lötschberg-Panoramaweg“: Lücke von 15808 m im Verlauf

### Uferweg Iseltwald – Giessbach (`iseltwald-giessbach`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Iseltwald“ → Ort Iseltwald (BE) - Iseltwald (gazetteer, 46.70919/7.96272)
- end: „Giessbach“ → Ort Giessbach (BE) - Brienz (BE) (gazetteer, 46.73499/8.02414)
- Track-Anfang 255 m vom Startort, Track-Ende 345 m vom Zielort
- SAC-Anteile (Länge): T1 81 %, ohne Angabe 19 %

### First – Grosse Scheidegg (`first-grosse-scheidegg`)

- Ergebnis: **OSM-Relation**
- start: „Gipfel: First“ → Gipfel First (BE) - Grindelwald (gazetteer, 46.66035/8.05305)
- end: „Grosse Scheidegg“ → Pass Grosse Scheidegg (BE) - Grindelwald (gazetteer, 46.65597/8.10186)
- Track-Anfang 724 m vom Startort, Track-Ende 30 m vom Zielort
- SAC-Anteile (Länge): T1 2 %, T2 75 %, ohne Angabe 22 %
- Verworfene Namenstreffer (1):
  - r21070295 „Sentier des Marmottes“: Endpunkte passen nicht (Start 61.7 km, Ziel 63.8 km entfernt)

### Planplatten – Käserstatt (Hasliberg) (`planplatten-kaeserstatt`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Planplatten“ → Übrige Bahnen Planplatten (BE) - Hasliberg (gazetteer, 46.73795/8.25630)
- end: „Käserstatt“ → Uebrige Bahnen Käserstatt (Talst. Hohsträss) (BE) - Hasliberg (gazetteer, 46.75691/8.21934)
- Track-Anfang 61 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): T1 34 %, T2 56 %, ohne Angabe 9 %
- Verworfene Namenstreffer (4):
  - r2400675 „Häggen-Planplatten Sattel“: Endpunkte passen nicht (Start 0.2 km, Ziel 2.6 km entfernt)
  - r2400676 „Käserstatt - Häggen“: Endpunkte passen nicht (Start 1.9 km, Ziel 0.1 km entfernt)
  - r8125097 „Zwergenweg Käserstatt-Lischen“: Endpunkte passen nicht (Start 3.6 km, Ziel 0.1 km entfernt)
  - r8811441 „Käserstatt - Balisalp Vordere Stafel“: Endpunkte passen nicht (Start 3.6 km, Ziel 0.1 km entfernt)

### Tal der 72 Wasserfälle Lauterbrunnen – Stechelberg (`lauterbrunnen-stechelberg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Lauterbrunnen“ → Ort Lauterbrunnen (BE) - Lauterbrunnen (gazetteer, 46.59250/7.90959)
- end: „Ort: Stechelberg“ → Ort Stechelberg (BE) - Lauterbrunnen (gazetteer, 46.55000/7.90138)
- via1: „Staubbachfall“ → Wasserfall Staubbachfall (BE) - Lauterbrunnen (gazetteer, 46.58961/7.90511)
- via2: „Trümmelbachfälle“ → Bus Trümmelbachfälle (haltestellen, 46.57252/7.91200)
- Track-Anfang 26 m vom Startort, Track-Ende 19 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (1):
  - r3719266 „Lindenberg 872“: verfehlt Zwischenpunkt um 79.5 km

### Panorama-Rundweg Thunersee Sigriswil – Interlaken (`panorama-rundweg-thunersee-2`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Sigriswil“ → Ort Sigriswil (BE) - Sigriswil (gazetteer, 46.71618/7.71755)
- end: „Ort: Interlaken“ → Ort Interlaken (BE) - Interlaken (gazetteer, 46.68687/7.86445)
- via1: „Ort: Merligen“ → Ort Merligen (BE) - Sigriswil (gazetteer, 46.70174/7.73512)
- via2: „Beatushöhlen“ → Ort Beatushöhlen (BE) - Beatenberg (gazetteer, 46.68401/7.78290)
- Track-Anfang 40 m vom Startort, Track-Ende 66 m vom Zielort
- SAC-Anteile (Länge): T1 18 %, ohne Angabe 82 %
- Verworfene Namenstreffer (1):
  - r9513378 „Panorama Rundweg Thunersee“: Endpunkte passen nicht (Start 6.0 km, Ziel 17.5 km entfernt)

### Grimsel Hospiz – Lauteraarhütte (`lauteraarhuette`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Grimsel Hospiz“ → Gebaeude Hotel Grimsel Hospiz (BE) - Guttannen (gazetteer, 46.57164/8.33241)
- end: „Lauteraarhütte“ → Gebaeude Lauteraarhütte SAC (BE) - Guttannen (gazetteer, 46.57007/8.22218)
- via1: „See: Grimselsee“ → See Grimselsee (BE) - Guttannen (gazetteer, 46.57240/8.33007)
- Track-Anfang 1 m vom Startort, Track-Ende 8 m vom Zielort
- SAC-Anteile (Länge): T2 98 %, ohne Angabe 2 %
- Verworfene Namenstreffer (2):
  - r19678406 „Grimsel/Hospiz - Lauteraarhütte“: verfehlt Zwischenpunkt um 6.4 km
  - r19678467 „Grimsel/Hospiz - Lauteraarhütte“: Endpunkte passen nicht (Start 0.0 km, Ziel 1.9 km entfernt)

### Jaman – Rochers de Naye (`rochers-de-naye`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Gebaeude: Buvette de Jaman“ → Gebaeude Buvette de Jaman (VD) - Montreux (gazetteer, 46.44148/6.97679)
- end: „Rochers de Naye“ → Aussichtspunkt Rochers-de-Naye (VD) - Veytaux (gazetteer, 46.43180/6.97606)
- via1: „Grottes de Naye“ → Grotte, Höhle Grottes de Naye (FR) - Haut-Intyamon (gazetteer, 46.43821/6.98769)
- Track-Anfang 13 m vom Startort, Track-Ende 1 m vom Zielort
- SAC-Anteile (Länge): T1 13 %, T2 58 %, ohne Angabe 28 %

### Dent de Vaulion (`dent-de-vaulion`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Le Pont“ → Ort Le Pont (VD) - L'Abbaye (gazetteer, 46.66693/6.33063)
- end: „Ort: Le Pont“ → Ort Le Pont (VD) - L'Abbaye (gazetteer, 46.66693/6.33063)
- via1: „Dent de Vaulion“ → Gipfel Dent de Vaulion (VD) - Vaulion (gazetteer, 46.68404/6.35107)
- Track-Anfang 28 m vom Startort, Track-Ende 28 m vom Zielort
- SAC-Anteile (Länge): T1 18 %, T2 25 %, ohne Angabe 57 %
- Verworfene Namenstreffer (2):
  - r1806635 „Dent de Vaulion-Sur le Voué“: kein Rundweg am Startort
  - r1806640 „Pétra Félix-Dent du Vaulion“: kein Rundweg am Startort

### Mont Tendre – Mollendruz – Marchairuz (`mont-tendre`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Col du Mollendruz“ → Pass Col du Mollendruz (VD) - Mont-la-Ville (gazetteer, 46.65209/6.36791)
- end: „Col du Marchairuz“ → Pass Col du Marchairuz (VD) - Le Chenit (gazetteer, 46.55279/6.25029)
- via1: „Mont Tendre“ → Gebaeude Chalet Neuf du Mont Tendre (VD) - Montricher (gazetteer, 46.59507/6.32355)
- Track-Anfang 69 m vom Startort, Track-Ende 0 m vom Zielort
- SAC-Anteile (Länge): T1 23 %, T2 8 %, ohne Angabe 69 %

### Col des Mosses – Lac Lioson (`lac-lioson`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Col des Mosses“ → Pass Col des Mosses (VD) - Ormont-Dessous (gazetteer, 46.39679/7.10092)
- end: „See: Lac Lioson“ → See Lac Lioson (VD) - Ormont-Dessous (gazetteer, 46.38621/7.12887)
- Track-Anfang 93 m vom Startort, Track-Ende 101 m vom Zielort
- SAC-Anteile (Länge): T1 12 %, ohne Angabe 88 %

### Pont de Nant – Pas de Cheville – Derborence (`pont-de-nant-derborence`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Pont de Nant“ → Lokalname swisstopo Pont de Nant (VD) - Bex (gazetteer, 46.25266/7.11015)
- end: „See: Lac de Derborence“ → See Lac de Derborence (VS) - Conthey (gazetteer, 46.27911/7.21704)
- via1: „Lokalname swisstopo: Anzeinde“ → Lokalname swisstopo Anzeinde (VD) - Bex (gazetteer, 46.28931/7.16260)
- via2: „Pas de Cheville“ → Pass Pas de Cheville (VD) - Bex (gazetteer, 46.28738/7.19123)
- Track-Anfang 7 m vom Startort, Track-Ende 138 m vom Zielort
- SAC-Anteile (Länge): T1 8 %, T2 79 %, ohne Angabe 13 %
- Verworfene Namenstreffer (2):
  - r14311953 „Tour de la vallée de Derborence“: verfehlt Zwischenpunkt um 4.3 km
  - r14311955 „Tour du lac de Derborence“: verfehlt Zwischenpunkt um 4.1 km

### Le Chasseron ab Sainte-Croix (`chasseron`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Ste-Croix“ → Ort Ste-Croix (VD) - Sainte-Croix (gazetteer, 46.82159/6.50263)
- end: „Ort: Ste-Croix“ → Ort Ste-Croix (VD) - Sainte-Croix (gazetteer, 46.82159/6.50263)
- via1: „Gipfel: Le Chasseron“ → Gipfel Le Chasseron (VD) - Bullet (gazetteer, 46.85179/6.53822)
- Track-Anfang 12 m vom Startort, Track-Ende 12 m vom Zielort
- SAC-Anteile (Länge): T1 26 %, T2 35 %, ohne Angabe 40 %
- Verworfene Namenstreffer (8):
  - r120122 „Les Avattes - Hôtel du Chasseron“: kein Rundweg am Startort
  - r120123 „Chasseron-Les Illars“: kein Rundweg am Startort
  - r3785239 „Petite Robella - Hôtel du Chasseron“: kein Rundweg am Startort
  - r3785240 „Petite Robella - Hôtel du Chasseron“: kein Rundweg am Startort
  - r3785255 „Hôtel du Chasseron - fixme“: kein Rundweg am Startort
  - r3785382 „Hôtel du Chasseron - fixme“: kein Rundweg am Startort
  - r3785383 „Hôtel du Chasseron - La Merlaz“: kein Rundweg am Startort
  - r3785743 „Hôtel du Chasseron - La Merlaz“: kein Rundweg am Startort

### Schwarzsee – Kaiseregg (`kaiseregg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 2.4 km länger – nicht übernommen, kürzester Weg
- start: „Riggisalp“ → Übrige Bahnen Riggisalp (Talstat. Kaiseregg) (FR) - Jaun (gazetteer, 46.66019/7.30071)
- end: „Ort: Schwarzsee“ → Ort Schwarzsee (FR) - Plaffeien (gazetteer, 46.67587/7.28930)
- via1: „Hauptgipfel: Kaiseregg“ → Hauptgipfel Kaiseregg (FR) - Plaffeien (gazetteer, 46.65250/7.31914)
- Track-Anfang 32 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 34 %, T4 4 %, ohne Angabe 62 %
- Verworfene Namenstreffer (5):
  - r2135331 „Wanderweg Schwarzsee - Kaiseregg“: Endpunkte passen nicht (Start 1.4 km, Ziel 0.7 km entfernt)
  - r3901103 „Salzmatt - Kaisereggpass“: Endpunkte passen nicht (Start 1.5 km, Ziel 2.6 km entfernt)
  - r3901106 „Kaisereggpass - Kaiseregg“: Endpunkte passen nicht (Start 1.6 km, Ziel 3.5 km entfernt)
  - r3901116 „Kaisereggpass - Kaisereggalp“: Endpunkte passen nicht (Start 1.6 km, Ziel 3.5 km entfernt)
  - r3901120 „Kaisereggalp - Vordere Walop“: verfehlt Zwischenpunkt um 0.7 km

### Mont Vully (`mont-vully`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Sugiez“ → Ort Sugiez (FR) - Mont-Vully (gazetteer, 46.96506/7.11703)
- end: „Ort: Sugiez“ → Ort Sugiez (FR) - Mont-Vully (gazetteer, 46.96506/7.11703)
- via1: „Mont Vully“ → Huegel Mont Vully Wistenlacher Berg (FR) - Mont-Vully (gazetteer, 46.96402/7.09390)
- Track-Anfang 23 m vom Startort, Track-Ende 23 m vom Zielort
- SAC-Anteile (Länge): T1 15 %, ohne Angabe 85 %
- Verworfene Namenstreffer (2):
  - r6032173 „Sentier Historique du Vully“: Relation lückenhaft (29 % müssten ergänzt werden)
  - r14481909 „Sentier historique du Vully“: kein Rundweg am Startort

### Plan-Francey – Crête du Moléson (`moleson-crete`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Plan-Francey“ → Luftseilbahn Plan Francey-Le Moléson (FR) - Gruyères (gazetteer, 46.55148/7.02092)
- end: „Ort: Moléson-sur-Gruyères“ → Ort Moléson-sur-Gruyères (FR) - Gruyères (gazetteer, 46.56651/7.03716)
- via1: „Hauptgipfel: Le Moléson“ → Hauptgipfel Le Moléson (FR) - Gruyères (gazetteer, 46.54882/7.01710)
- Track-Anfang 177 m vom Startort, Track-Ende 12 m vom Zielort
- SAC-Anteile (Länge): T1 3 %, T2 30 %, ohne Angabe 68 %
- Verworfene Namenstreffer (1):
  - r14585236 „Sentier de la créte du Moléson“: Endpunkte passen nicht (Start 0.4 km, Ziel 1.6 km entfernt)

### Gorges de l'Areuse Noiraigue – Boudry (`gorges-de-l-areuse`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Noiraigue“ → Ort Noiraigue (NE) - Val-de-Travers (gazetteer, 46.95547/6.72469)
- end: „Ort: Boudry“ → Ort Boudry (NE) - Boudry (gazetteer, 46.95003/6.83060)
- via1: „Ort: Champ-du-Moulin“ → Ort Champ-du-Moulin (NE) - Rochefort (gazetteer, 46.96146/6.77561)
- Track-Anfang 175 m vom Startort, Track-Ende 566 m vom Zielort
- SAC-Anteile (Länge): T1 41 %, T2 0 %, ohne Angabe 59 %

### Combe Grède – Chasseral (`combe-grede-chasseral`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Saint-Imier“ → Ort St-Imier (BE) - Saint-Imier (gazetteer, 47.15127/6.99730)
- end: „Ort: Saint-Imier“ → Ort St-Imier (BE) - Saint-Imier (gazetteer, 47.15127/6.99730)
- via1: „Combe Grède“ → Graben La Combe Grède (BE) - Villeret (gazetteer, 47.14132/7.03403)
- via2: „Hauptgipfel: Chasseral“ → Hauptgipfel Chasseral (BE) - Nods (gazetteer, 47.13307/7.05938)
- Track-Anfang 14 m vom Startort, Track-Ende 14 m vom Zielort
- SAC-Anteile (Länge): T1 48 %, T2 7 %, T3 15 %, ohne Angabe 30 %
- Verworfene Namenstreffer (2):
  - r14407299 „Chemin de la Combe Grède“: verfehlt Zwischenpunkt um 1.5 km
  - r14407306 „Chemin de Chasseral“: kein Rundweg am Startort

### Rundweg ab Saint-Ursanne (`saint-ursanne-boucle`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: St-Ursanne“ → Ort St-Ursanne (JU) - Clos du Doubs (gazetteer, 47.36426/7.15546)
- end: „Ort: St-Ursanne“ → Ort St-Ursanne (JU) - Clos du Doubs (gazetteer, 47.36426/7.15546)
- via1: „Ort: La Caquerelle“ → Ort La Caquerelle (JU) - La Baroche (gazetteer, 47.37928/7.21150)
- via2: „Ort: Outremont“ → Ort Outremont (JU) - Clos du Doubs (gazetteer, 47.37714/7.16205)
- Track-Anfang 22 m vom Startort, Track-Ende 22 m vom Zielort
- SAC-Anteile (Länge): T1 20 %, ohne Angabe 80 %
- Verworfene Namenstreffer (3):
  - r1866482 „St-Ursanne Ville - Outremont“: verfehlt Zwischenpunkt um 3.7 km
  - r1866483 „St-Ursanne Ville - Outremont“: verfehlt Zwischenpunkt um 3.7 km
  - r3318055 „St-Ursanne (gare) - Trans Swiss Trail“: verfehlt Zwischenpunkt um 3.5 km

### Étang de la Gruère – Saignelégier (`etang-de-la-gruere`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Moulin de la Gruère“ → Moulin de la Gruère (JU) - Saignelégier (gazetteer, 47.23575/7.05122)
- end: „Ort: Saignelégier“ → Ort Saignelégier (JU) - Saignelégier (gazetteer, 47.25556/6.99647)
- via1: „Étang de la Gruère“ → See Etang de la Gruère (JU) - Saignelégier (gazetteer, 47.23874/7.04810)
- Track-Anfang 21 m vom Startort, Track-Ende 6 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, ohne Angabe 78 %
- Verworfene Namenstreffer (1):
  - r3692395 „Étang de la Gruère“: Endpunkte passen nicht (Start 0.7 km, Ziel 3.8 km entfernt)

### Bahnerlebnisweg Albula Preda – Bergün (`bahnerlebnisweg-albula`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Ort: Preda“ → Ort Preda (GR) - Bergün Filisur (gazetteer, 46.58908/9.77699)
- end: „Ort: Bergün“ → Ort Bergün/Bravuogn (GR) - Bergün Filisur (gazetteer, 46.62859/9.74761)
- Track-Anfang 63 m vom Startort, Track-Ende 95 m vom Zielort
- SAC-Anteile (Länge): T1 6 %, T2 35 %, ohne Angabe 59 %
- Verworfene Namenstreffer (3):
  - r912415 „Via Albula/Bernina“: Lücke von 37769 m im Verlauf
  - r1702268 „Muldain-Siedlung Albula“: Endpunkte passen nicht (Start 22.5 km, Ziel 18.5 km entfernt)
  - r1702269 „Albula-Sils“: Endpunkte passen nicht (Start 27.7 km, Ziel 23.8 km entfernt)

### Caumasee – Conn – Il Spir (Ruinaulta) (`caumasee-ruinaulta`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Flims Waldhaus“ → Ort Flims Waldhaus (GR) - Flims (gazetteer, 46.82818/9.28845)
- end: „Ort: Flims Waldhaus“ → Ort Flims Waldhaus (GR) - Flims (gazetteer, 46.82818/9.28845)
- via1: „Caumasee“ → Gebaeude Restaurant Caumasee (GR) - Flims (gazetteer, 46.82154/9.29588)
- via2: „Ort: Conn“ → Ort Conn (GR) - Flims (gazetteer, 46.81340/9.31746)
- via3: „Il Spir“ → Turm Il Spir (GR) - Flims (gazetteer, 46.81264/9.31980)
- Track-Anfang 17 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T1 60 %, ohne Angabe 40 %
- Verworfene Namenstreffer (1):
  - r149890 „Ruinaulta Sut“: verfehlt Zwischenpunkt um 1.9 km

### Oberalppass – Lai da Tuma (Rheinquelle) (`lai-da-tuma`)

- Ergebnis: **OSM-Relation**
- start: „Oberalppass“ → Oberalppass (GR,UR) - Andermatt,Tujetsch (gazetteer, 46.65993/8.67156)
- end: „Oberalppass“ → Oberalppass (GR,UR) - Andermatt,Tujetsch (gazetteer, 46.65993/8.67156)
- via1: „See: Lai da Tuma“ → See Lai da Tuma (GR) - Tujetsch (gazetteer, 46.63249/8.67235)
- Track-Anfang 153 m vom Startort, Track-Ende 153 m vom Zielort
- SAC-Anteile (Länge): T1 7 %, T2 68 %, T4 12 %, ohne Angabe 12 %
- Verworfene Namenstreffer (2):
  - r3094408 „Lai da Tuma - Cabana da Maighels CAS“: kein Rundweg am Startort
  - r3146852 „Lai da Tuma - Badhushütte“: kein Rundweg am Startort

### Murtèl – Fuorcla Surlej – Val Roseg – Pontresina (`fuorcla-surlej-roseg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Murtèl“ → Uebrige Bahnen Murtèl (GR) - Silvaplana (gazetteer, 46.43183/9.82413)
- end: „Ort: Pontresina“ → Ort Pontresina Puntraschigna (GR) - Pontresina (gazetteer, 46.49478/9.90155)
- via1: „Fuorcla Surlej“ → Pass Fuorcla Surlej (GR) - Silvaplana (gazetteer, 46.42963/9.83986)
- via2: „Roseg Gletscher“ → Gebaeude Restaurant Roseg Gletscher (GR) - Samedan (gazetteer, 46.43759/9.86626)
- Track-Anfang 20 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T1 65 %, T2 26 %, ohne Angabe 8 %
- Verworfene Namenstreffer (4):
  - r1115784 „Puntraschigna - Roseg“: verfehlt Zwischenpunkt um 2.3 km
  - r1115799 „Roseg - Chamanna Coaz“: Lücke von 2931 m im Verlauf
  - r1115826 „Roseg - Chamanna da Tschierva“: verfehlt Zwischenpunkt um 1.8 km
  - r7348234 „Murtél-Fuorcla Surlej“: verfehlt Zwischenpunkt um 2.2 km

### Maloja – Pass Lunghin – Bivio (`lunghin-wasserscheide`)

- Ergebnis: **OFFEN** – keine passende OSM-Relation; Routing: Umweg-Verdacht: 27.7 km Weg für 11.0 km Luftlinie (Wegnetz vermutlich unterbrochen oder Punkt falsch)
- start: „Maloja“ → Maloja (GR) - Bregaglia (gazetteer, 46.40395/9.69804)
- end: „Ort: Bivio“ → Ort Bivio Beiva (GR) - Surses (gazetteer, 46.46871/9.65034)
- via1: „See: Lägh dal Lunghin“ → See Lägh dal Lunghin (GR) - Bregaglia (gazetteer, 46.41741/9.67464)
- via2: „Pass: Pass dal Lunghin“ → Pass Pass dal Lunghin (GR) - Bregaglia (gazetteer, 46.41352/9.66350)
- via3: „Septimerpass“ → Pass Septimerpass (GR) - Surses (gazetteer, 46.41898/9.63710)

### Seeuferweg Sils – Isola – Maloja (`silsersee-uferweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Sils/Segl Maria“ → Ort Sils/Segl Maria (GR) - Sils im Engadin/Segl (gazetteer, 46.43298/9.76595)
- end: „Maloja“ → Maloja (GR) - Bregaglia (gazetteer, 46.40395/9.69804)
- via1: „Ort: Isola“ → Ort Isola (GR) - Bregaglia (gazetteer, 46.41217/9.74060)
- Track-Anfang 38 m vom Startort, Track-Ende 15 m vom Zielort
- SAC-Anteile (Länge): T1 54 %, ohne Angabe 46 %

### Alp Grüm – Lagh da Palü – Cavaglia (`alp-gruem-cavaglia`)

- Ergebnis: **OSM-Relation**
- start: „Alp Grüm“ → Flurname swisstopo Alp Grüm (GR) - Poschiavo (gazetteer, 46.37413/10.03139)
- end: „Ort: Cavaglia“ → Ort Cavaglia (GR) - Poschiavo (gazetteer, 46.36768/10.04234)
- via1: „See: Lagh da Palü“ → See Lagh da Palü (GR) - Poschiavo (gazetteer, 46.37302/10.02557)
- Track-Anfang 22 m vom Startort, Track-Ende 398 m vom Zielort
- SAC-Anteile (Länge): T2 88 %, ohne Angabe 12 %
- Verworfene Namenstreffer (2):
  - r169114 „Cavaglia-Puntalta“: verfehlt Zwischenpunkt um 1.7 km
  - r1074664 „Palüd Marscha-Crap Alv“: verfehlt Zwischenpunkt um 26.7 km

### Nationalpark-Rundweg Margunet (`margunet`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Stabelchod“ → Flurname swisstopo Stabelchod (GR) - Zernez (gazetteer, 46.66162/10.24021)
- end: „Ort: Il Fuorn“ → Ort Il Fuorn (GR) - Zernez (gazetteer, 46.66377/10.21124)
- via1: „Margunet“ → Flurname swisstopo Margunet (GR) - Zernez (gazetteer, 46.67436/10.23957)
- Track-Anfang 36 m vom Startort, Track-Ende 7 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (1):
  - r18052425 „Margunet“: Lücke von 1044 m im Verlauf

### Weissfluhjoch – Felsenweg – Strelapass (`weissfluhjoch-strelapass`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Weissfluhjoch“ → Uebrige Bahnen Weissfluhjoch (GR) - Klosters (gazetteer, 46.83358/9.80544)
- end: „Strelapass“ → Strelapass (GR) - Davos (gazetteer, 46.81319/9.79669)
- Track-Anfang 10 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T2 88 %, ohne Angabe 12 %
- Verworfene Namenstreffer (5):
  - r1205166 „Felsenweg“: Endpunkte passen nicht (Start 102.9 km, Ziel 102.8 km entfernt)
  - r7667277 „Strelapass - Parsennhütte“: Endpunkte passen nicht (Start 2.4 km, Ziel 0.0 km entfernt)
  - r7667278 „Strelaalp - Strelapass“: Endpunkte passen nicht (Start 2.4 km, Ziel 0.0 km entfernt)
  - r7667279 „Strelaalp - Strelapass“: Endpunkte passen nicht (Start 2.4 km, Ziel 0.0 km entfernt)
  - r7667280 „Schatzalp - Strelaalp“: Endpunkte passen nicht (Start 3.4 km, Ziel 1.9 km entfernt)

### Arosa Hörnli – Urdental – Parpaner Rothorn (`hoernli-urdental-rothorn`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Hörnli“ → Quartierteil Hörnli (GR) - Arosa (gazetteer, 46.77366/9.66206)
- end: „Parpaner Rothorn“ → Hauptgipfel Parpaner Rothorn (GR) - Arosa (gazetteer, 46.74293/9.59706)
- via1: „Urdenfürggli“ → Uebrige Bahnen Urdenfürggli (Bergstation) (GR) - Vaz/Obervaz (gazetteer, 46.76666/9.59767)
- Track-Anfang 14 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): T1 8 %, T2 7 %, T3 28 %, ohne Angabe 58 %

### ViaSpluga Thusis – Viamala – Andeer (`viaspluga-viamala`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Thusis“ → Ort Thusis (GR) - Thusis (gazetteer, 46.70023/9.44186)
- end: „Ort: Andeer“ → Ort Andeer (GR) - Andeer (gazetteer, 46.60329/9.42656)
- via1: „Graben: Viamala“ → Graben Viamala (GR) - Sils im Domleschg,Thusis,Rongellen,Zillis-Reischen,Muntogna da Schons (gazetteer, 46.66793/9.44800)
- via2: „Ort: Zillis“ → Ort Zillis Ziran (GR) - Zillis-Reischen (gazetteer, 46.63397/9.44281)
- Track-Anfang 49 m vom Startort, Track-Ende 8 m vom Zielort
- SAC-Anteile (Länge): T1 2 %, T2 20 %, ohne Angabe 77 %
- Verworfene Namenstreffer (2):
  - r1504262 „Rongellen-Viamala-Schlucht“: verfehlt Zwischenpunkt um 3.3 km
  - r1504265 „Viamala-Schlucht-Zillis“: Endpunkte passen nicht (Start 4.1 km, Ziel 3.8 km entfernt)

### Heidiweg Maienfeld (`heidiweg-maienfeld`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Maienfeld“ → Ort Maienfeld (GR) - Maienfeld (gazetteer, 47.00573/9.53188)
- end: „Ort: Maienfeld“ → Ort Maienfeld (GR) - Maienfeld (gazetteer, 47.00573/9.53188)
- via1: „Heididorf“ → Bus Maienfeld, Heididorf (haltestellen, 47.01735/9.54350)
- via2: „Ort: Rofels“ → Ort Unter Rofels (GR) - Maienfeld (gazetteer, 47.01019/9.54465)
- Track-Anfang 44 m vom Startort, Track-Ende 44 m vom Zielort
- SAC-Anteile (Länge): T1 25 %, ohne Angabe 75 %
- Verworfene Namenstreffer (6):
  - r8362544 „Tössscheidi - Buri“: verfehlt Zwischenpunkt um 55.0 km
  - r8362545 „Dägelsberger Wiesli - Bachscheidi“: verfehlt Zwischenpunkt um 53.6 km
  - r8362546 „Tössscheidi - Bachscheidi“: verfehlt Zwischenpunkt um 54.9 km
  - r11272947 „Heidipfad“: verfehlt Zwischenpunkt um 6.8 km
  - r12737773 „Heidis Bergweg“: verfehlt Zwischenpunkt um 40.8 km
  - r14888801 „Heidi's Blumenweg“: verfehlt Zwischenpunkt um 61.5 km

### Uinaschlucht Sur En – Uina Dadaint (`val-d-uina`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Sur En“ → Ort Sur En (GR) - Scuol (gazetteer, 46.81688/10.36241)
- end: „Uina Dadaint“ → Uina Dadaint (GR) - Scuol (gazetteer, 46.77904/10.40893)
- Track-Anfang 8 m vom Startort, Track-Ende 34 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (3):
  - r149890 „Ruinaulta Sut“: Endpunkte passen nicht (Start 76.9 km, Ziel 80.6 km entfernt)
  - r3150658 „Alla Baita-Alpe di Cruina“: Endpunkte passen nicht (Start 149.2 km, Ziel 151.7 km entfernt)
  - r3150659 „Alpe di Cruina-Capanna Corno Gris“: Endpunkte passen nicht (Start 153.2 km, Ziel 155.7 km entfernt)

### Sentiero Panoramico Casaccia – Soglio (`sentiero-panoramico-bregaglia`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Ort: Casaccia“ → Ort Casaccia (GR) - Bregaglia (gazetteer, 46.39113/9.66594)
- end: „Ort: Soglio“ → Ort Soglio (GR) - Bregaglia (gazetteer, 46.34180/9.53934)
- via1: „Ort: Roticcio“ → Ort Roticcio (GR) - Bregaglia (gazetteer, 46.36187/9.63898)
- via2: „Durbegia“ → Flurname swisstopo Durbegia (GR) - Bregaglia (gazetteer, 46.35368/9.59793)
- Track-Anfang 241 m vom Startort, Track-Ende 22 m vom Zielort
- SAC-Anteile (Länge): T1 12 %, T2 19 %, T3 4 %, ohne Angabe 66 %

### Vrin – Pass Diesrut – Greina – Terrihütte (`greina-diesrut`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Puzzatsch“ → Flurname swisstopo Puzzatsch (GR) - Lumnezia (gazetteer, 46.64006/9.06998)
- end: „Camona da Terri“ → Gebaeude Camona da Terri CAS (GR) - Sumvitg (gazetteer, 46.63452/9.00508)
- via1: „Pass Diesrut“ → Pass Pass Diesrut (GR) - Lumnezia (gazetteer, 46.63657/9.02441)
- via2: „Plaun la Greina“ → Gebiet Plaun la Greina (GR,TI) - Sumvitg,Lumnezia,Blenio (gazetteer, 46.61724/8.98808)
- Track-Anfang 44 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): T1 0 %, T2 44 %, T3 40 %, ohne Angabe 16 %
- Verworfene Namenstreffer (2):
  - r172224 „Parvalsauns-Alp Diesrut“: verfehlt Zwischenpunkt um 2.3 km
  - r14783735 „Orte der Magie - Greina“: verfehlt Zwischenpunkt um 2.3 km

### Strada Alta Leventina Airolo – Osco (`strada-alta-airolo-osco`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Ort: Airolo“ → Ort Airolo (TI) - Airolo (gazetteer, 46.52842/8.61239)
- end: „Ort: Osco“ → Ort Osco (TI) - Faido (gazetteer, 46.49364/8.78204)
- via1: „Ort: Altanca“ → Ort Altanca (TI) - Quinto (gazetteer, 46.52347/8.68359)
- via2: „Ort: Deggio“ → Ort Deggio (TI) - Quinto (gazetteer, 46.51430/8.71024)
- Track-Anfang 9 m vom Startort, Track-Ende 31 m vom Zielort
- SAC-Anteile (Länge): T1 22 %, T2 22 %, ohne Angabe 56 %

### Sentiero del Monte San Giorgio (`monte-san-giorgio`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Meride“ → Ort Meride (TI) - Mendrisio (gazetteer, 45.89049/8.95254)
- end: „Ort: Meride“ → Ort Meride (TI) - Mendrisio (gazetteer, 45.89049/8.95254)
- via1: „Monte San Giorgio“ → Standplatzareal Monte San Giorgio (TI) - Mendrisio (gazetteer, 45.88895/8.94888)
- via2: „Serpiano“ → Übrige Bahnen Serpiano (funivia) (TI) - Brusino Arsizio (gazetteer, 45.91650/8.93680)
- Track-Anfang 11 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): T1 34 %, ohne Angabe 66 %
- Verworfene Namenstreffer (1):
  - r11663619 „M.te San Giorgio - Pozzo? - fixme“: verfehlt Zwischenpunkt um 2.3 km

### Sentiero dell'olivo Castagnola – Gandria (`sentiero-dell-olivo`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Castagnola“ → Ort Castagnola (TI) - Lugano (gazetteer, 46.00161/8.97938)
- end: „Ort: Gandria“ → Ort Gandria (TI) - Lugano (gazetteer, 46.00581/9.00316)
- Track-Anfang 10 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (6):
  - r1076386 „Sentiero dell' Olivo“: Lücke von 1262 m im Verlauf
  - r2304689 „Camperio/Ospizio - Olivone“: Endpunkte passen nicht (Start 58.2 km, Ziel 57.9 km entfernt)
  - r19568107 „Olivone - Diga del Luzzone“: Endpunkte passen nicht (Start 61.4 km, Ziel 61.0 km entfernt)
  - r19568108 „Olivone - Campo Blenio“: Endpunkte passen nicht (Start 58.8 km, Ziel 58.4 km entfernt)
  - r19573693 „Acquarossa - Olivone“: Endpunkte passen nicht (Start 50.5 km, Ziel 50.2 km entfernt)
  - r19652673 „Olivone - Compietto“: Endpunkte passen nicht (Start 58.7 km, Ziel 58.4 km entfernt)

### Cardada – Cimetta – Alpe Vegnasca (`cardada-cimetta`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Cardada“ → Ort Cardada (TI) - Locarno (gazetteer, 46.19427/8.78801)
- end: „Cardada“ → Ort Cardada (TI) - Locarno (gazetteer, 46.19427/8.78801)
- via1: „Gipfel: Cimetta“ → Gipfel Cimetta (TI) - Minusio (gazetteer, 46.20090/8.79098)
- via2: „Vegnasca“ → Vegnasca (TI) - Avegno Gordevio (gazetteer, 46.20456/8.78474)
- Track-Anfang 19 m vom Startort, Track-Ende 19 m vom Zielort
- SAC-Anteile (Länge): T1 11 %, T2 26 %, ohne Angabe 63 %
- Verworfene Namenstreffer (12):
  - r9513307 „Monti di Lego-Alpe Cardada“: verfehlt Zwischenpunkt um 0.9 km
  - r10106469 „Cimetta - Pian della Cimetta“: kein Rundweg am Startort
  - r10106470 „Pian della Cimetta - Alpe Cardada“: kein Rundweg am Startort
  - r10106471 „Alpe Cardada - Cardada Colmanicchio“: verfehlt Zwischenpunkt um 0.9 km
  - r10106472 „Cardada Colmanicchio - Chiodo“: verfehlt Zwischenpunkt um 0.7 km
  - r10106473 „Cardada Colmanicchio - Cardada“: verfehlt Zwischenpunkt um 1.0 km
  - r16116056 „01 - Cimetta - Capanna Nimi“: kein Rundweg am Startort
  - r19775151 „Cordonico-Alpe Cardada“: verfehlt Zwischenpunkt um 1.2 km
  - … 4 weitere

### Seenrunde Val Piora (`val-piora-laghi`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Piora“ → Lokalname swisstopo Piora (TI) - Quinto (gazetteer, 46.53416/8.67994)
- end: „Piora“ → Lokalname swisstopo Piora (TI) - Quinto (gazetteer, 46.53416/8.67994)
- via1: „See: Lago Ritóm“ → See Lago Ritóm (TI) - Quinto (gazetteer, 46.54037/8.69032)
- via2: „See: Lago di Tom“ → See Lago di Tom (TI) - Quinto (gazetteer, 46.55029/8.68947)
- via3: „See: Lago Cadagno“ → See Lago Cadagno (TI) - Quinto (gazetteer, 46.55008/8.71166)
- Track-Anfang 40 m vom Startort, Track-Ende 40 m vom Zielort
- SAC-Anteile (Länge): T1 26 %, T2 25 %, T4 2 %, ohne Angabe 47 %

### Val Bavona Foroglio – San Carlo (`val-bavona`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Foroglio“ → Flurname swisstopo Foroglio (TI) - Cevio (gazetteer, 46.37495/8.54738)
- end: „San Carlo“ → Luftseilbahn San Carlo-Sevinera (TI) - Cevio (gazetteer, 46.41442/8.53496)
- via1: „Ort: Sonlerto“ → Ort Sonlerto (TI) - Cevio (gazetteer, 46.39339/8.53893)
- Track-Anfang 11 m vom Startort, Track-Ende 543 m vom Zielort
- SAC-Anteile (Länge): T1 37 %, ohne Angabe 63 %

### Via del Mercato Camedo – Intragna (`via-del-mercato`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Camedo“ → Ort Camedo (TI) - Centovalli (gazetteer, 46.15538/8.60914)
- end: „Ort: Intragna“ → Ort Intragna (TI) - Centovalli (gazetteer, 46.17796/8.70089)
- via1: „Ort: Borgnone“ → Ort Borgnone (TI) - Centovalli (gazetteer, 46.15950/8.61563)
- via2: „Ort: Verdasio“ → Ort Verdasio (TI) - Centovalli (gazetteer, 46.16538/8.63709)
- Track-Anfang 149 m vom Startort, Track-Ende 91 m vom Zielort
- SAC-Anteile (Länge): T1 28 %, T2 14 %, ohne Angabe 58 %
- Verworfene Namenstreffer (1):
  - r10995050 „M00 - Via del Mercato da Re a Camedo (seconda sezione)“: verfehlt Zwischenpunkt um 2.3 km

### Sentiero del Monte Generoso (`monte-generoso`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Bellavista“ → Bellavista (TI) - Val Mara (gazetteer, 45.91061/8.99996)
- end: „Bellavista“ → Bellavista (TI) - Val Mara (gazetteer, 45.91061/8.99996)
- via1: „Alpe Génor“ → Lokalname swisstopo Alpe Génor (TI) - Breggia (gazetteer, 45.92136/9.02461)
- via2: „Aussichtspunkt: Monte Generoso“ → Aussichtspunkt Monte Generoso (TI) - Val Mara (gazetteer, 45.93126/9.01986)
- Track-Anfang 6 m vom Startort, Track-Ende 6 m vom Zielort
- SAC-Anteile (Länge): T1 66 %, T2 28 %, ohne Angabe 5 %
- Verworfene Namenstreffer (2):
  - r5637360 „Monte Bisbino-Monte Generoso“: verfehlt Zwischenpunkt um 0.8 km
  - r15809045 „Sentiero del Monte Generoso“: kein Rundweg am Startort

### Lago Tremorgio – Passo Campolungo – Capanna Leìt (`tremorgio-campolungo`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „See: Lago Tremorgio“ → See Lago Tremorgio (TI) - Quinto (gazetteer, 46.47929/8.72036)
- end: „See: Lago Tremorgio“ → See Lago Tremorgio (TI) - Quinto (gazetteer, 46.47929/8.72036)
- via1: „Passo Campolungo“ → Pass Passo Campolungo (TI) - Quinto (gazetteer, 46.46640/8.70678)
- via2: „Capanna Leit“ → Gebaeude Capanna Leìt (TI) - Quinto (gazetteer, 46.46690/8.71879)
- Track-Anfang 282 m vom Startort, Track-Ende 282 m vom Zielort
- SAC-Anteile (Länge): T2 64 %, T3 8 %, ohne Angabe 28 %

### Giro della Valle di Muggio (`giro-valle-di-muggio`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Bruzella“ → Ort Bruzella (TI) - Breggia (gazetteer, 45.88208/9.03727)
- end: „Ort: Bruzella“ → Ort Bruzella (TI) - Breggia (gazetteer, 45.88208/9.03727)
- via1: „Ort: Casima“ → Ort Casima (TI) - Castel San Pietro (gazetteer, 45.89091/9.03718)
- via2: „Ort: Muggio“ → Ort Muggio (TI) - Breggia (gazetteer, 45.90294/9.04238)
- via3: „Ort: Cabbio“ → Ort Cabbio (TI) - Breggia (gazetteer, 45.89495/9.04511)
- Track-Anfang 1 m vom Startort, Track-Ende 1 m vom Zielort
- SAC-Anteile (Länge): T1 15 %, ohne Angabe 85 %

### Sentiero del Monte Gambarogno (`monte-gambarogno`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz nicht möglich – kürzester Weg
- start: „Alpe di Neggia“ → Pass Alpe di Neggia (TI) - Gambarogno (gazetteer, 46.11060/8.84535)
- end: „Ort: Indemini“ → Ort Indemini (TI) - Gambarogno (gazetteer, 46.09549/8.82761)
- via1: „Gipfel: Monte Gambarogno“ → Gipfel Monte Gambarogno (TI) - Gambarogno (gazetteer, 46.11216/8.83059)
- Track-Anfang 9 m vom Startort, Track-Ende 29 m vom Zielort
- SAC-Anteile (Länge): T2 47 %, T3 12 %, ohne Angabe 41 %
- Verworfene Namenstreffer (2):
  - r18764306 „Grand Tour del Lago Maggiore ® - Tappa 8 - Maccagno - Pino - Zenna - Vira Gambarogno (CH)“: verfehlt Zwischenpunkt um 2.5 km
  - r18788217 „Grand Tour del Lago Maggiore ® - Tappa 9 - Vira Gambarogno (CH) - Ascona (CH)“: verfehlt Zwischenpunkt um 3.6 km

### Walenpfad Bannalp – Brunni (`walenpfad`)

- Ergebnis: **OSM-Relation**
- start: „Bannalp“ → Staudamm Bannalp (NW) - Wolfenschiessen (gazetteer, 46.86948/8.42571)
- end: „Ristis“ → Sesselbahn Ristis - Brunnihütte (OW) - Engelberg (gazetteer, 46.83759/8.40949)
- via1: „Walenalp“ → Lokalname swisstopo Walenalp (OW) - Engelberg (gazetteer, 46.86322/8.40057)
- via2: „Brunnihütte“ → Brunnihütte (OW) - Engelberg (gazetteer, 46.84089/8.41068)
- Track-Anfang 791 m vom Startort, Track-Ende 614 m vom Zielort
- SAC-Anteile (Länge): T1 2 %, T2 87 %, ohne Angabe 11 %

### Weg der Schweiz Rütli – Bauen (`weg-der-schweiz-1`)

- Ergebnis: **OSM-Relation**
- start: „Rütli“ → Flurname swisstopo Rütli (UR) - Seedorf (UR) (gazetteer, 46.93917/8.57827)
- end: „Ort: Bauen“ → Ort Bauen (UR) - Seedorf (UR) (gazetteer, 46.93498/8.57903)
- via1: „Ort: Seelisberg“ → Ort Seelisberg (UR) - Seelisberg (gazetteer, 46.96957/8.58258)
- Track-Anfang 463 m vom Startort, Track-Ende 4095 m vom Zielort
- SAC-Anteile (Länge): T1 13 %, T2 8 %, ohne Angabe 78 %
- Verworfene Namenstreffer (5):
  - r8206450 „Weg der Schweiz - alternativer Zutrit ab Brunnen Bahnhof“: verfehlt Zwischenpunkt um 3.3 km
  - r20990991 „Weg der Schweiz“: verfehlt Zwischenpunkt um 2.6 km
  - r20990992 „Weg der Schweiz“: verfehlt Zwischenpunkt um 3.7 km
  - r20990993 „Weg der Schweiz“: verfehlt Zwischenpunkt um 3.8 km
  - r20990994 „Weg der Schweiz“: Endpunkte passen nicht (Start 3.7 km, Ziel 4.1 km entfernt)

### Golzern – Golzernsee – Windgällenhütte (`golzernsee-windgaellenhuette`)

- Ergebnis: **OSM-Relation**
- start: „Golzern“ → Übrige Bahnen Golzern (Bergstation) (UR) - Silenen (gazetteer, 46.77470/8.72213)
- end: „Windgällenhütte“ → Gebaeude Windgällenhütte AACZ (UR) - Silenen (gazetteer, 46.79023/8.75570)
- via1: „See: Golzerensee“ → See Golzerensee (UR) - Silenen (gazetteer, 46.77571/8.73959)
- Track-Anfang 977 m vom Startort, Track-Ende 26 m vom Zielort
- SAC-Anteile (Länge): T2 100 %
- Verworfene Namenstreffer (3):
  - r1765845 „Windgällenhütte - Öfeli“: verfehlt Zwischenpunkt um 2.0 km
  - r1765906 „Golzern Talstation - Balmenschachen“: Endpunkte passen nicht (Start 1.0 km, Ziel 1.6 km entfernt)
  - r1765907 „Golzern Talstation - Lägni“: verfehlt Zwischenpunkt um 0.8 km

### Rundwanderung Göscheneralpsee (`goescheneralpsee`)

- Ergebnis: **OSM-Relation**
- start: „Göscheneralp, Dammagletscher“ → Bus Göscheneralp, Dammagletscher (haltestellen, 46.64902/8.49919)
- end: „Göscheneralp, Dammagletscher“ → Bus Göscheneralp, Dammagletscher (haltestellen, 46.64902/8.49919)
- via1: „See: Göscheneralpsee“ → See Göscheneralpsee (UR) - Göschenen (gazetteer, 46.64585/8.48389)
- Track-Anfang 17 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T2 92 %, ohne Angabe 8 %

### Bürgenstock Felsenweg (`buergenstock-felsenweg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Bürgenstock“ → Ort Bürgenstock (NW) - Ennetbürgen (gazetteer, 46.99667/8.38019)
- end: „Ort: Bürgenstock“ → Ort Bürgenstock (NW) - Ennetbürgen (gazetteer, 46.99667/8.38019)
- via1: „Hammetschwand“ → Uebrige Bahnen Hammetschwand Bergstation (LU) - Luzern (gazetteer, 47.00103/8.39632)
- Track-Anfang 4 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (1):
  - r1205166 „Felsenweg“: verfehlt Zwischenpunkt um 7.6 km

### Pilatus Kulm – Blumenpfad – Tomlishorn (`pilatus-tomlishorn`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Pilatus Kulm“ → Übrige Bahnen Pilatus Kulm (NW) - Hergiswil (NW) (gazetteer, 46.97968/8.25643)
- end: „Tomlishorn“ → Gipfel Tomlishorn (NW) - Hergiswil (NW) (gazetteer, 46.97393/8.24124)
- Track-Anfang 23 m vom Startort, Track-Ende 3 m vom Zielort
- SAC-Anteile (Länge): T1 69 %, T2 16 %, ohne Angabe 15 %

### Weg der Visionen Flüeli-Ranft – Sachseln (`weg-der-visionen`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Flüeli-Ranft“ → Ort Flüeli-Ranft (OW) - Sachseln (gazetteer, 46.87159/8.26847)
- end: „Ort: Sachseln“ → Ort Sachseln (OW) - Sachseln (gazetteer, 46.86636/8.23629)
- via1: „Ranft“ → Quartierteil Ranft (OW) - Kerns (gazetteer, 46.86901/8.27271)
- Track-Anfang 27 m vom Startort, Track-Ende 16 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (1):
  - r2147073 „Bruder-Klausen-Weg“: Lücke von 13602 m im Verlauf

### Little Patagonia Engelberg (Fürenalp – Stäuber) (`little-patagonia`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Engelberg“ → Ort Engelberg (OW) - Engelberg (gazetteer, 46.82146/8.40501)
- end: „Ort: Engelberg“ → Ort Engelberg (OW) - Engelberg (gazetteer, 46.82146/8.40501)
- via1: „Fürenalp“ → Gebiet Fürenalp (OW) - Engelberg (gazetteer, 46.80521/8.47140)
- via2: „Stäuber“ → Wasserfall Stäuber (UR) - Attinghausen (gazetteer, 46.81398/8.50354)
- Track-Anfang 18 m vom Startort, Track-Ende 18 m vom Zielort
- SAC-Anteile (Länge): T1 5 %, T2 52 %, T4 6 %, ohne Angabe 37 %

### Urwaldweg Bödmeren (`urwaldweg-boedmeren`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Eigeliswald“ → Flurname swisstopo Eigeliswald (SZ) - Muotathal (gazetteer, 46.97832/8.82241)
- end: „Eigeliswald“ → Flurname swisstopo Eigeliswald (SZ) - Muotathal (gazetteer, 46.97832/8.82241)
- via1: „Bödmeren“ → Gebiet Bödmeren (SZ) - Muotathal (gazetteer, 46.97846/8.86238)
- Track-Anfang 156 m vom Startort, Track-Ende 156 m vom Zielort
- SAC-Anteile (Länge): T2 72 %, ohne Angabe 28 %

### Zugerberg – Gnipen – Wildspitz – Sattel (`zugerberg-wildspitz`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Zugerberg“ → Ort Zugerberg (ZG) - Zug (gazetteer, 47.14439/8.53482)
- end: „Sattel-Aegeri“ → haltestellen_ Sattel-Aegeri (haltestellen, 47.07986/8.62726)
- via1: „Gnipen“ → Gipfel Gnipen (SZ) - Arth (gazetteer, 47.08176/8.56315)
- via2: „Wildspitz“ → Wildspitz (ZG,SZ) - Steinerberg,Zug (gazetteer, 47.08402/8.57703)
- Track-Anfang 23 m vom Startort, Track-Ende 24 m vom Zielort
- SAC-Anteile (Länge): T1 34 %, T2 19 %, ohne Angabe 47 %
- Verworfene Namenstreffer (1):
  - r11734380 „Obhegkapelle - Wildspitz“: verfehlt Zwischenpunkt um 1.1 km

### Clariden-Höhenweg Klausenpass – Fisetenpass (`clariden-hoehenweg`)

- Ergebnis: **OSM-Relation**
- start: „Klausenpass“ → Pass Klausenpass (UR) - Spiringen (gazetteer, 46.86819/8.85548)
- end: „Fisetenpass“ → Pass Fisetenpass (UR) - Spiringen (gazetteer, 46.88511/8.93336)
- via1: „Gemsfairenhüttli“ → Gebaeude Gemsfairenhüttli (UR) - Spiringen (gazetteer, 46.87323/8.89803)
- Track-Anfang 13 m vom Startort, Track-Ende 122 m vom Zielort
- SAC-Anteile (Länge): T2 96 %, ohne Angabe 4 %

### Brienzer Rothorn – Eisee – Sörenberg (`brienzer-rothorn-soerenberg`)

- Ergebnis: **OSM-Relation**
- start: „Brienzer Rothorn“ → Hauptgipfel Brienzer Rothorn (BE) - Brienz (BE) (gazetteer, 46.78711/8.04691)
- end: „Ort: Sörenberg“ → Ort Sörenberg (LU) - Flühli (gazetteer, 46.82256/8.03374)
- via1: „See: Eisee“ → See Eisee (OW) - Giswil (gazetteer, 46.79102/8.06528)
- Track-Anfang 224 m vom Startort, Track-Ende 114 m vom Zielort
- SAC-Anteile (Länge): T1 7 %, T2 16 %, ohne Angabe 77 %
- Verworfene Namenstreffer (6):
  - r3082514 „Emmenuferweg - Etappe 3“: verfehlt Zwischenpunkt um 18.1 km
  - r4097974 „Chäseren - Eiseesattel“: verfehlt Zwischenpunkt um 0.7 km
  - r4097976 „Eiseesattel - Rothorn / Gipfel“: verfehlt Zwischenpunkt um 0.7 km
  - r4097984 „Stäfeli - Eiseesattel“: Endpunkte passen nicht (Start 0.8 km, Ziel 4.1 km entfernt)
  - r7509230 „Emmenuferweg - Etappe 4“: verfehlt Zwischenpunkt um 28.3 km
  - r20086014 „Emmenuferweg - Etappe 2“: verfehlt Zwischenpunkt um 4.1 km

### Hochstollen-Rundtour Melchsee-Frutt (`hochstollen-rundtour`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Melchsee-Frutt“ → Ort Melchsee-Frutt (OW) - Kerns (gazetteer, 46.77593/8.26932)
- end: „Ort: Melchsee-Frutt“ → Ort Melchsee-Frutt (OW) - Kerns (gazetteer, 46.77593/8.26932)
- via1: „Balmeregghorn“ → Skilift Distelboden-Balmeregghorn (OW,BE) - Kerns,Hasliberg (gazetteer, 46.76135/8.28007)
- via2: „Gipfel: Hochstollen“ → Gipfel Hochstollen (OW) - Kerns (gazetteer, 46.77339/8.23852)
- Track-Anfang 8 m vom Startort, Track-Ende 8 m vom Zielort
- SAC-Anteile (Länge): T1 4 %, T2 46 %, T4 24 %, ohne Angabe 26 %

### 5-Seen-Wanderung Pizol (`pizol-5-seen`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Pizolhütte“ → Übrige Bahnen Pizolhütte (SG) - Vilters-Wangs (gazetteer, 46.97948/9.41761)
- end: „Gaffia“ → Übrige Bahnen Gaffia (Bergstation) (SG) - Vilters-Wangs (gazetteer, 46.99087/9.41364)
- via1: „See: Wildsee“ → See Wildsee (SG) - Mels (gazetteer, 46.97031/9.39486)
- via2: „See: Schottensee“ → See Schottensee (SG) - Mels (gazetteer, 46.97606/9.39300)
- via3: „See: Baschalvasee“ → See Baschalvasee (SG) - Vilters-Wangs (gazetteer, 46.99453/9.40054)
- Track-Anfang 17 m vom Startort, Track-Ende 12 m vom Zielort
- SAC-Anteile (Länge): T2 85 %, T3 11 %, ohne Angabe 4 %

### Drei-Seen-Wanderung Alpstein (`alpstein-drei-seen`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Wasserauen“ → Ort Wasserauen (AI) - Schwende-Rüte (gazetteer, 47.28612/9.42964)
- end: „Ort: Brülisau“ → Ort Brülisau (AI) - Schwende-Rüte (gazetteer, 47.29754/9.45538)
- via1: „Meglisalp“ → Gebiet Meglisalp (AI) - Schwende-Rüte (gazetteer, 47.25375/9.38757)
- via2: „See: Fählensee“ → See Fählensee (AI) - Schwende-Rüte (gazetteer, 47.25162/9.41765)
- via3: „See: Sämtisersee“ → See Sämtisersee (AI) - Schwende-Rüte (gazetteer, 47.27091/9.45781)
- Track-Anfang 47 m vom Startort, Track-Ende 17 m vom Zielort
- SAC-Anteile (Länge): T1 30 %, T2 37 %, T3 2 %, T4 7 %, T5 3 %, ohne Angabe 21 %
- Verworfene Namenstreffer (1):
  - r16021665 „Chemin de Compostelle, Drei Seen Weg - Basel-Payerne“: verfehlt Zwischenpunkt um 136.6 km

### Klangweg Toggenburg (`klangweg-toggenburg`)

- Ergebnis: **OSM-Relation**
- start: „Alp Sellamatt“ → Übrige Bahnen Alp Sellamatt (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.18244/9.29702)
- end: „Ort: Oberdorf“ → Ort Oberdorf (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.19168/9.34324)
- via1: „Iltios“ → Skilift Iltios (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.18166/9.31294)
- Track-Anfang 48 m vom Startort, Track-Ende 165 m vom Zielort
- SAC-Anteile (Länge): T1 42 %, ohne Angabe 58 %
- Verworfene Namenstreffer (2):
  - r19828753 „Klangweg“: Endpunkte passen nicht (Start 0.0 km, Ziel 2.5 km entfernt)
  - r20992888 „Sinn- und Klangweg / Sentier des sens et des sons“: verfehlt Zwischenpunkt um 165.6 km

### Iltios – Chäserrugg (`chaeserrugg-iltios`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Iltios“ → Luftseilbahn Iltios-Chäserrugg (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.17032/9.31211)
- end: „Chäserrugg“ → Hauptgipfel Chäserrugg (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.15479/9.31233)
- via1: „Stöfeli“ → Übrige Bahnen Stöfeli (Mittelstation) (SG) - Wildhaus-Alt St. Johann (gazetteer, 47.17245/9.31449)
- Track-Anfang 63 m vom Startort, Track-Ende 6 m vom Zielort
- SAC-Anteile (Länge): T1 18 %, T2 82 %
- Verworfene Namenstreffer (1):
  - r6618572 „Bergblumenweg Chäserrugg - Rosenboden“: verfehlt Zwischenpunkt um 2.0 km

### Braunwald – Oberblegisee – Luchsingen (`oberblegisee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Grotzenbüel“ → Uebrige Bahnen Grotzenbüel (Seblengrat) (GL) - Glarus Süd (gazetteer, 46.94956/8.99290)
- end: „Brunnenberg“ → Flurname swisstopo Brunnenberg (GL) - Glarus Süd (gazetteer, 46.97059/9.02093)
- via1: „See: Oberblegisee“ → See Oberblegisee (GL) - Glarus Süd (gazetteer, 46.98019/9.01319)
- Track-Anfang 12 m vom Startort, Track-Ende 18 m vom Zielort
- SAC-Anteile (Länge): T1 49 %, ohne Angabe 51 %

### Murgseen-Rundtour (`murgseen`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Merlen“ → Lokalname swisstopo Merlen (SG) - Quarten (gazetteer, 47.07497/9.19874)
- end: „Merlen“ → Lokalname swisstopo Merlen (SG) - Quarten (gazetteer, 47.07497/9.19874)
- via1: „See: Murgsee“ → See Unterer Murgsee (SG) - Quarten (gazetteer, 47.04155/9.16924)
- Track-Anfang 48 m vom Startort, Track-Ende 48 m vom Zielort
- SAC-Anteile (Länge): T1 51 %, T2 1 %, ohne Angabe 48 %

### Witzweg Heiden – Walzenhausen (`witzweg`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Heiden“ → Ort Heiden (AR) - Heiden (gazetteer, 47.44348/9.53259)
- end: „Ort: Walzenhausen“ → Ort Walzenhausen (AR) - Walzenhausen (gazetteer, 47.45133/9.60279)
- via1: „Wolfhalden“ → Ort Wolfhalden (AR) - Wolfhalden (gazetteer, 47.45363/9.55031)
- Track-Anfang 413 m vom Startort, Track-Ende 117 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (3):
  - r37360 „European Long distance path E1 - part Switzerland“: Lücke von 50918 m im Verlauf
  - r963212 „European long distance path E4 - part Switzerland“: verfehlt Zwischenpunkt um 2.1 km
  - r8172910 „Witzeweg“: verfehlt Zwischenpunkt um 82.6 km

### Klöntalersee (`kloentalersee`)

- Ergebnis: **Teilstück einer OSM-Relation**
- start: „Rhodannenberg“ → Ort Rhodannenberg (GL) - Glarus (gazetteer, 47.03629/9.00654)
- end: „Vorauen“ → Standplatzareal Vorauen (GL) - Glarus (gazetteer, 47.02475/8.94575)
- Track-Anfang 114 m vom Startort, Track-Ende 132 m vom Zielort
- SAC-Anteile (Länge): T1 51 %, ohne Angabe 49 %

### Taminaschlucht – Altes Bad Pfäfers (`taminaschlucht`)

- Ergebnis: **OSM-Relation** – Lücken der Relation über das Wegnetz geschlossen (1233 m)
- start: „Ort: Bad Ragaz“ → Ort Bad Ragaz (SG) - Bad Ragaz (gazetteer, 47.00826/9.50169)
- end: „Ort: Bad Ragaz“ → Ort Bad Ragaz (SG) - Bad Ragaz (gazetteer, 47.00826/9.50169)
- via1: „Altes Bad Pfäfers“ → Gebaeude Altes Bad Pfäfers (SG) - Pfäfers (gazetteer, 46.97379/9.48795)
- via2: „Ort: Pfäfers“ → Ort Pfäfers (SG) - Pfäfers (gazetteer, 46.98970/9.50013)
- Track-Anfang 310 m vom Startort, Track-Ende 323 m vom Zielort
- SAC-Anteile (Länge): T1 32 %, ohne Angabe 68 %
- Verworfene Namenstreffer (1):
  - r325840 „Spazier Rundweg Tamina“: verfehlt Zwischenpunkt um 7.9 km

### Gratwanderung Weissbad – Kronberg (`kronberg-gratwanderung`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Weissbad“ → Ort Weissbad (AI) - Schwende-Rüte (gazetteer, 47.30880/9.43526)
- end: „Gipfel: Kronberg“ → Gipfel Kronberg (AI) - Schwende-Rüte (gazetteer, 47.29145/9.32936)
- via1: „Klosterspitz“ → Haupthuegel Klosterspitz (AI) - Appenzell (gazetteer, 47.31099/9.40056)
- via2: „Scheidegg“ → Flurname swisstopo Scheidegg (AI) - Schwende-Rüte (gazetteer, 47.29821/9.35321)
- Track-Anfang 7 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 44 %, T2 6 %, ohne Angabe 50 %
- Verworfene Namenstreffer (1):
  - r6552255 „Blattendürren-Kronberg“: verfehlt Zwischenpunkt um 5.8 km

### Weesen – Seerenbachfälle – Quinten (`weesen-quinten`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Weesen“ → Ort Weesen (SG) - Weesen (gazetteer, 47.13583/9.10181)
- end: „Ort: Quinten“ → Ort Quinten (SG) - Quarten (gazetteer, 47.12918/9.21472)
- via1: „Ort: Betlis“ → Ort Betlis (SG) - Amden (gazetteer, 47.13659/9.15794)
- Track-Anfang 34 m vom Startort, Track-Ende 15 m vom Zielort
- SAC-Anteile (Länge): T1 8 %, T2 11 %, ohne Angabe 81 %
- Verworfene Namenstreffer (4):
  - r8241900 „Quinten - Bidem“: verfehlt Zwischenpunkt um 3.3 km
  - r8241902 „Seerenwald - Quinten“: verfehlt Zwischenpunkt um 2.4 km
  - r8733509 „Walenstadtberg - Quinten“: verfehlt Zwischenpunkt um 4.5 km
  - r14347811 „Quinten Seeweg“: verfehlt Zwischenpunkt um 4.5 km

### ViaRhenana Schaffhausen – Rheinfall – Rheinau (`viarhenana-rheinfall`)

- Ergebnis: **OSM-Relation**
- start: „Schaffhausen, Bahnhof“ → Bus Schaffhausen, Bahnhof (haltestellen, 47.69786/8.63274)
- end: „Ort: Rheinau“ → Ort Rheinau (ZH) - Rheinau (gazetteer, 47.63912/8.60145)
- via1: „Ort: Flurlingen“ → Ort Flurlingen (ZH) - Flurlingen (gazetteer, 47.68568/8.62886)
- via2: „Rheinfall“ → Wasserfall Rheinfall (ZH) - Laufen-Uhwiesen (gazetteer, 47.67772/8.61570)
- Track-Anfang 57 m vom Startort, Track-Ende 734 m vom Zielort
- SAC-Anteile (Länge): T1 6 %, ohne Angabe 94 %
- Verworfene Namenstreffer (12):
  - r1702824 „ViaRhenana“: Lücke von 39970 m im Verlauf
  - r8861401 „Rheinfelder Rheinuferweg“: Lücke von 1220 m im Verlauf
  - r12906907 „ViaRhenana“: verfehlt Zwischenpunkt um 26.5 km
  - r12907280 „ViaRhenana“: verfehlt Zwischenpunkt um 17.5 km
  - r12907562 „ViaRhenana“: verfehlt Zwischenpunkt um 1.2 km
  - r12908063 „ViaRhenana“: verfehlt Zwischenpunkt um 4.6 km
  - r12909840 „ViaRhenana“: verfehlt Zwischenpunkt um 26.5 km
  - r12909841 „ViaRhenana“: verfehlt Zwischenpunkt um 14.9 km
  - … 4 weitere

### Steg – Hörnli (`hoernli-steg`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Steg“ → Ort Steg im Tösstal (ZH) - Fischenthal (gazetteer, 47.34944/8.93372)
- end: „Gipfel: Hörnli“ → Gipfel Hörnli (ZH) - Fischenthal (gazetteer, 47.37090/8.94185)
- Track-Anfang 14 m vom Startort, Track-Ende 9 m vom Zielort
- SAC-Anteile (Länge): T1 19 %, T2 35 %, ohne Angabe 46 %
- Verworfene Namenstreffer (11):
  - r309605 „Baldegg-Chörnlisberg“: Endpunkte passen nicht (Start 51.2 km, Ziel 51.2 km entfernt)
  - r309606 „Chörnlisberg-Gebenstorfer Horn“: Endpunkte passen nicht (Start 52.7 km, Ziel 52.7 km entfernt)
  - r2911083 „Ober Teufen - Hörnli“: Endpunkte passen nicht (Start 35.2 km, Ziel 34.0 km entfernt)
  - r2911178 „Hörnli - Irchel Hochwacht“: Endpunkte passen nicht (Start 35.2 km, Ziel 34.1 km entfernt)
  - r5287527 „Hörnli - Uelisgraben“: Endpunkte passen nicht (Start 139.8 km, Ziel 141.9 km entfernt)
  - r5287528 „Adelboden - Hörnli“: Endpunkte passen nicht (Start 139.8 km, Ziel 141.9 km entfernt)
  - r8467258 „Anzflue - Chörnlisberg“: Endpunkte passen nicht (Start 52.7 km, Ziel 52.7 km entfernt)
  - r9791136 „Hörnligübel“: Endpunkte passen nicht (Start 2.0 km, Ziel 0.2 km entfernt)
  - … 3 weitere

### Albispass – Albishorn – Sihlwald (`albisgrat`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Albispasshöhe“ → Pass Albispasshöhe (ZH) - Langnau am Albis (gazetteer, 47.27600/8.52122)
- end: „Ort: Sihlwald“ → Ort Sihlwald (ZH) - Oberrieden (gazetteer, 47.27186/8.55625)
- via1: „Albishorn“ → Haupthuegel Albishorn (ZH) - Horgen (gazetteer, 47.25106/8.54467)
- Track-Anfang 1 m vom Startort, Track-Ende 4 m vom Zielort
- SAC-Anteile (Länge): T1 34 %, T2 1 %, ohne Angabe 66 %
- Verworfene Namenstreffer (5):
  - r132474 „Albisgüetli - Uetliberg Uto Kulm“: verfehlt Zwischenpunkt um 11.1 km
  - r175309 „Albisrieden - Altstetten“: verfehlt Zwischenpunkt um 14.4 km
  - r8144690 „Albishorn - Hinter Albis“: Endpunkte passen nicht (Start 3.4 km, Ziel 2.5 km entfernt)
  - r8144691 „Albishorn - Äbni“: Endpunkte passen nicht (Start 2.8 km, Ziel 2.5 km entfernt)
  - r12988848 „Albisgrat-Höhenweg“: verfehlt Zwischenpunkt um 5.7 km

### Hinwil – Bachtel (`bachtel`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Hinwil“ → Ort Hinwil (ZH) - Hinwil (gazetteer, 47.30115/8.83810)
- end: „Gipfel: Bachtel“ → Gipfel Bachtel (ZH) - Hinwil (gazetteer, 47.29479/8.88626)
- Track-Anfang 10 m vom Startort, Track-Ende 2 m vom Zielort
- SAC-Anteile (Länge): T1 62 %, ohne Angabe 38 %
- Verworfene Namenstreffer (10):
  - r8347814 „Bachtele - Riburg“: Endpunkte passen nicht (Start 80.9 km, Ziel 84.6 km entfernt)
  - r8347816 „Rheinfelden - Bachtele“: Endpunkte passen nicht (Start 81.6 km, Ziel 85.3 km entfernt)
  - r8347817 „Bachtele - Chräbis“: Endpunkte passen nicht (Start 80.3 km, Ziel 84.0 km entfernt)
  - r10051361 „Bachtelspalt - Tänler“: Endpunkte passen nicht (Start 4.7 km, Ziel 1.0 km entfernt)
  - r12954206 „Bachtelweiher“: Endpunkte passen nicht (Start 3.8 km, Ziel 0.0 km entfernt)
  - r12954207 „Bachtel-Kulm“: Endpunkte passen nicht (Start 3.8 km, Ziel 0.0 km entfernt)
  - r12954208 „Bachtel-Spalt“: Endpunkte passen nicht (Start 3.8 km, Ziel 0.1 km entfernt)
  - r12954209 „Um den Bachtel“: Endpunkte passen nicht (Start 3.8 km, Ziel 0.2 km entfernt)
  - … 2 weitere

### Lüderenalp – Napf (`luederenalp-napf`)

- Ergebnis: **OSM-Relation**
- start: „Lüderenalp“ → Gebiet Lüderenalp (BE) - Sumiswald (gazetteer, 47.00914/7.83257)
- end: „Gipfel: Napf“ → Gipfel Napf (BE) - Trub (gazetteer, 47.00362/7.94005)
- Track-Anfang 898 m vom Startort, Track-Ende 70 m vom Zielort
- SAC-Anteile (Länge): T1 33 %, T2 4 %, T3 1 %, ohne Angabe 62 %
- Verworfene Namenstreffer (30):
  - r1625039 „Grenzpfad Napfbergland“: Lücke von 57018 m im Verlauf
  - r3372194 „Alpenpanorama-Weg“: Lücke von 128866 m im Verlauf
  - r10124100 „Chemin panorama alpin“: Endpunkte passen nicht (Start 86.6 km, Ziel 92.8 km entfernt)
  - r10956639 „Alpenpanorama-Weg“: Endpunkte passen nicht (Start 131.4 km, Ziel 123.9 km entfernt)
  - r10958220 „Alpenpanorama-Weg“: Endpunkte passen nicht (Start 124.8 km, Ziel 117.2 km entfernt)
  - r10958788 „Alpenpanorama-Weg“: Endpunkte passen nicht (Start 116.1 km, Ziel 108.4 km entfernt)
  - r10959004 „Alpenpanorama-Weg“: Endpunkte passen nicht (Start 107.9 km, Ziel 100.1 km entfernt)
  - r10960038 „Alpenpanorama-Weg“: Endpunkte passen nicht (Start 82.9 km, Ziel 75.1 km entfernt)
  - … 22 weitere

### Jura-Höhenweg Balsthal – Weissenstein (`jura-hoehenweg-balsthal-weissenstein`)

- Ergebnis: **OSM-Relation**
- start: „Ort: Balsthal“ → Ort Balsthal (SO) - Balsthal (gazetteer, 47.31321/7.69343)
- end: „Aussichtspunkt: Weissenstein“ → Aussichtspunkt Weissenstein (SO) - Oberdorf (SO) (gazetteer, 47.25156/7.50841)
- Track-Anfang 89 m vom Startort, Track-Ende 301 m vom Zielort
- SAC-Anteile (Länge): T1 10 %, T2 19 %, ohne Angabe 71 %
- Verworfene Namenstreffer (16):
  - r120118 „Chemin des Crêtes du Jura“: Lücke von 45721 m im Verlauf
  - r3323831 „Jurahöhenweg Liestal-Belchenflue“: Endpunkte passen nicht (Start 10.3 km, Ziel 25.9 km entfernt)
  - r8749923 „Chemin des Crêtes du Jura“: Endpunkte passen nicht (Start 105.9 km, Ziel 90.3 km entfernt)
  - r8749924 „Jura-Höhenweg“: Endpunkte passen nicht (Start 30.8 km, Ziel 46.4 km entfernt)
  - r8749925 „Jura-Höhenweg“: Endpunkte passen nicht (Start 43.1 km, Ziel 58.7 km entfernt)
  - r8894394 „Jura-Höhenweg“: Endpunkte passen nicht (Start 15.3 km, Ziel 30.9 km entfernt)
  - r9383592 „Jura-Höhenweg“: Endpunkte passen nicht (Start 0.1 km, Ziel 15.7 km entfernt)
  - r16818455 „Jura-Höhenweg“: Endpunkte passen nicht (Start 15.6 km, Ziel 0.3 km entfernt)
  - … 8 weitere

### Seeuferweg Hallwilersee (`hallwilersee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Mosen“ → Ort Mosen (LU) - Hitzkirch (gazetteer, 47.24473/8.22451)
- end: „Ort: Mosen“ → Ort Mosen (LU) - Hitzkirch (gazetteer, 47.24473/8.22451)
- via1: „Ort: Meisterschwanden“ → Ort Meisterschwanden (AG) - Meisterschwanden (gazetteer, 47.29576/8.22941)
- via2: „Schloss Hallwyl“ → Historisches Areal Schloss Hallwyl (AG) - Seengen (gazetteer, 47.32267/8.19411)
- via3: „Ort: Beinwil am See“ → Ort Beinwil am See (AG) - Beinwil am See (gazetteer, 47.26620/8.20350)
- Track-Anfang 19 m vom Startort, Track-Ende 19 m vom Zielort
- SAC-Anteile (Länge): T1 1 %, ohne Angabe 99 %
- Verworfene Namenstreffer (1):
  - r1386253 „Rundgang Hallwilersee“: verfehlt Zwischenpunkt um 0.7 km

### Rebenweg Biel – La Neuveville (`rebenweg-bielersee`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 4 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Biel/Bienne, Rebenweg“ → Bus Biel/Bienne, Rebenweg/Chemin des Vignes (haltestellen, 47.12830/7.21367)
- end: „Ort: La Neuveville“ → Ort La Neuveville Neuenstadt (BE) - La Neuveville (gazetteer, 47.06667/7.09834)
- via1: „Ort: Twann“ → Ort Twann Douanne (BE) - Twann-Tüscherz (gazetteer, 47.09642/7.16520)
- via2: „Ort: Ligerz“ → Ort Ligerz Gléresse (BE) - Ligerz (gazetteer, 47.08446/7.13659)
- Track-Anfang 10 m vom Startort, Track-Ende 11 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %
- Verworfene Namenstreffer (6):
  - r251679 „Rebenweg“: Lücke von 1168 m im Verlauf
  - r571348 „Chemin des vignes en terrasses“: verfehlt Zwischenpunkt um 110.5 km
  - r3420746 „Rebenweg“: verfehlt Zwischenpunkt um 54.9 km
  - r17578144 „Rebenweg“: verfehlt Zwischenpunkt um 1.0 km
  - r19060228 „Chemin des Vignes“: verfehlt Zwischenpunkt um 86.0 km
  - r19628375 „Thurgauer Rebenweg“: verfehlt Zwischenpunkt um 140.5 km

### Twannbachschlucht (`twannbachschlucht`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 2 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 1.0 km länger – nicht übernommen, kürzester Weg
- start: „Ort: Twann“ → Ort Twann Douanne (BE) - Twann-Tüscherz (gazetteer, 47.09642/7.16520)
- end: „Ort: Lamboing“ → Ort Lamboing (BE) - Plateau de Diesse (gazetteer, 47.11671/7.13489)
- Track-Anfang 12 m vom Startort, Track-Ende 43 m vom Zielort
- SAC-Anteile (Länge): ohne Angabe 100 %

### ViaSurprise Dornach – Gempen – Seewen (`gempen-viasurprise`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 5 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D); Variante auf dem offiziellen Wanderwegnetz wäre 2.1 km länger – nicht übernommen, kürzester Weg
- start: „Ort: Dornach“ → Ort Dornach (SO) - Dornach (gazetteer, 47.48119/7.61550)
- end: „Ort: Seewen“ → Ort Seewen SO (SO) - Seewen (gazetteer, 47.43559/7.65825)
- via1: „Ermitage“ → Oeffentliches Parkareal Ermitage Arlesheim (BL) - Arlesheim (gazetteer, 47.49196/7.62656)
- via2: „Schartenflue“ → Huegel Schartenflue (SO) - Gempen (gazetteer, 47.47755/7.64749)
- via3: „Ort: Hochwald“ → Ort Hochwald (SO) - Hochwald (gazetteer, 47.45407/7.64425)
- Track-Anfang 16 m vom Startort, Track-Ende 14 m vom Zielort
- SAC-Anteile (Länge): T1 3 %, ohne Angabe 97 %
- Verworfene Namenstreffer (7):
  - r8188414 „ViaSurprise“: Lücke von 1217 m im Verlauf
  - r20058239 „ViaSurprise - Etappe 1“: verfehlt Zwischenpunkt um 0.8 km
  - r20058248 „ViaSurprise - Etappe 2“: verfehlt Zwischenpunkt um 6.7 km
  - r20058324 „ViaSurprise - Etappe 3“: verfehlt Zwischenpunkt um 14.2 km
  - r20058334 „ViaSurprise - Etappe 4“: verfehlt Zwischenpunkt um 7.5 km
  - r20058338 „ViaSurprise - Etappe 5“: verfehlt Zwischenpunkt um 9.3 km
  - r20058350 „ViaSurprise - Etappe 6“: verfehlt Zwischenpunkt um 1.2 km

### Gratwanderung zur Belchenflue (`belchenflue`)

- Ergebnis: **Geroutet (Wegnetz)** – keine passende OSM-Relation; Weg im OSM-Wegnetz über 3 Punkte, Vorrang für das offizielle Wanderwegnetz (swissTLM3D)
- start: „Ort: Hauenstein“ → Ort Hauenstein (SO) - Hauenstein-Ifenthal (gazetteer, 47.37761/7.87192)
- end: „Ort: Langenbruck“ → Ort Langenbruck (BL) - Langenbruck (gazetteer, 47.34983/7.76874)
- via1: „Belchenflue“ → Haupthuegel Belchenflue (BL) - Eptingen (gazetteer, 47.36290/7.81046)
- Track-Anfang 19 m vom Startort, Track-Ende 10 m vom Zielort
- SAC-Anteile (Länge): T1 5 %, T2 2 %, ohne Angabe 94 %
- Verworfene Namenstreffer (6):
  - r2188447 „Gwidemhöchi - Belchen Süd“: Endpunkte passen nicht (Start 5.1 km, Ziel 3.2 km entfernt)
  - r2188471 „Belchen Süd - Chall“: Endpunkte passen nicht (Start 3.3 km, Ziel 3.3 km entfernt)
  - r2188472 „Belchen Süd - Chambersberg“: Endpunkte passen nicht (Start 3.8 km, Ziel 3.3 km entfernt)
  - r2188475 „Belchen Süd - General Wille Haus“: Endpunkte passen nicht (Start 3.1 km, Ziel 3.3 km entfernt)
  - r3323831 „Jurahöhenweg Liestal-Belchenflue“: Endpunkte passen nicht (Start 5.0 km, Ziel 3.4 km entfernt)
  - r15737433 „Tüfelschlucht-Belchen-Weg“: Endpunkte passen nicht (Start 3.9 km, Ziel 6.1 km entfernt)

## Katalog (SchweizMobil- und OSM-Wanderrouten)

Auswahlregeln: pipeline/catalog.py (Kopfkommentar). Zähler der Auswahl:

- anzeige_dedupliziert: 52
- anzeige_mit_bahn: 0
- anzeige_punkte_nachher: 293246
- anzeige_punkte_vorher: 295810
- anzeige_tracks: 998
- anzeige_umkehrpunkt: 31
- aufgenommen_osm: 1145
- aufgenommen_schweizmobil: 565
- ausserhalb_schweiz: 48
- bereits_kuratiert: 37
- duplikat: 40
- kandidat_osm: 8455
- kandidat_schweizmobil: 684
- laenge_ausserhalb: 6989
- landschaft_glacier: 103
- landschaft_lake: 262
- landschaft_panorama: 472
- landschaft_summit: 328
- landschaft_waterfall: 217
- luecken: 296
- ohne_geometrie: 19
- top_ausgewaehlt: 1000
- top_kandidaten: 1844
- top_score_min: 17.0

Routen in routes.json nach Stufe: empfohlen: 134, osm: 322, schweizmobil: 544

Nach Region: Basel: 25, Berner Oberland: 67, Freiburg: 25, Genferseegebiet: 38, Graubünden: 182, Jura: 27, Mittelland: 73, Ostschweiz: 120, Tessin: 127, Wallis: 175, Zentralschweiz: 107, Zürich: 34

## Abgleich mit dem offiziellen Wanderwegnetz (swissTLM3D)

Quelle: swissTLM3D Wanderwege (© swisstopo, OGD), Stand 2026-07-28, `https://data.geo.admin.ch/ch.swisstopo.swisstlm3d-wanderwege/swisstlm3d-wanderwege/swisstlm3d-wanderwege_2056_5728.gpkg.zip` (SHA-256 `fb87b78c3b16…`). Track alle 10 m abgetastet; ≤ 15 m vom Netz = auf dem Wanderweg. Abschnitte ausserhalb der Schweiz zählen nicht (keine Netzdaten).

Verteilung des Anteils: ≥ 99 %: 433, 95–99 %: 322, 90–95 %: 123, 75–90 %: 73, 50–75 %: 39, < 50 %: 8

### Routen unter 90 % (120)

| Route | Verfahren | Anteil | abseits (km-Abschnitte) |
|---|---|---:|---|
| Badener Running Walking Trail Lang: Baldegg – Baldegg (`badener-running-walking-trail-lang-baldegg-balde-r10993086`) | relation | 10 % | 0.02–9.13, 9.49–10.47 |
| Badener Running Walking Trail Mittel: Baldegg – Baldegg (`badener-running-walking-trail-mittel-baldegg-bal-r10978279`) | relation | 34 % | 1.45–5.48, 5.84–6.82 |
| Falli-Hölli - Fuchses Schwyberg (`falli-holli-fuchses-schwyberg-r1796412`) | relation | 37 % | 0–4.27 |
| Stadtgolf Freiburg (`stadtgolf-freiburg-r3164696`) | relation | 40 % | 0–1.7, 2.23–2.31, 4.02–4.84, 4.99–5.12, 5.33–6.07, 6.17–6.36, 6.65–6.96 |
| Schwängimatt - Hellchöpfli (`schwangimatt-hellchopfli-r2901667`) | relation | 44 % | 0–3.34, 3.43–3.84 |
| Flughafen-Rundweg (`flughafen-rundweg-r10279558`) | relation | 47 % | 0–0.16, 0.94–4.84, 10.64–11.42, 12.56–14.42, 14.45–16.61 |
| Dragon bleu 🐉 - Au fil de l'eau (1h10m ou 2h) - Corminboeuf (`dragon-bleu-au-fil-de-l-eau-1h10m-ou-2h-corminbo-r20252049`) | relation | 48 % | 0.13–0.26, 0.62–1.79, 4.43–6.81 |
| Rheinliebe-Weg (`rheinliebe-weg-r9199808`) | relation | 50 % | 0.94–3.06 |
| 03-Tour pédestre du Val d'Hérens: Arolla – Evolène (`03-tour-pedestre-du-val-d-herens-arolla-evolene-r19746602`) | relation | 51 % | 1–1.35, 1.79–1.86, 3.4–5.51, 6.22–8.24, 8.48–8.63, 10.2–10.63, 10.77–11.59, 12.74–13.02 … (+2) |
| Les Marindes-Motélon (`les-marindes-motelon-r1868793`) | relation | 53 % | 0.02–1.05, 1.62–2.67 |
| Himmelreich-Jakobusweg: Hüfingen – Basel (`himmelreich-jakobusweg-hufingen-basel-r14326067`) | relation | 54 % | 0.27–1.86, 2.69–2.82, 2.85–3.06, 3.09–3.17, 3.48–3.63 |
| Cammino del Lago Maggiore: Cannobio – Ascona (`cammino-del-lago-maggiore-cannobio-ascona-r19507361`) | relation | 54 % | 0.7–2.22, 2.25–2.92, 4.12–4.5, 4.58–7.6, 10.77–10.82 |
| grosser dorfrundgang: Bassersdorf – Bassersdorf (`grosser-dorfrundgang-bassersdorf-bassersdorf-r16718135`) | relation | 54 % | 0.06–0.79, 3.77–4.18, 4.23–5.74, 6.19–6.57, 6.69–6.75 |
| Julia Uferweg: Tinizong, Cadras (Bushaltestelle) – Savognin, posta (Bushaltestelle) (`julia-uferweg-tinizong-cadras-bushaltestelle-sav-r19788971`) | relation | 55 % | 0–0.54, 1.65–2.2, 3.05–3.26, 3.68–4.01, 4.08–4.66 |
| Kräuterlehrpfad Mur: Andermatt – Andermatt (`krauterlehrpfad-mur-andermatt-andermatt-r11352902`) | relation | 55 % | 0.29–0.59, 0.95–2.36, 2.53–4.1, 5.57–5.72 |
| Schmetterlingspfad Lungern: Lungern, Turren – Kaiserstuhl (`schmetterlingspfad-lungern-lungern-turren-kaiser-r9819627`) | relation | 56 % | 0.81–1.32, 1.37–1.46, 1.53–2.7 |
| Flösserweg: Laufenburg Bahnhof – Stilli Aarebrücke Bushaltestelle (`flosserweg-laufenburg-bahnhof-stilli-aarebrucke-r150186`) | relation | 57 % | 0.31–0.36, 5.35–6.58, 8.21–9.04, 9.58–14.22, 18.42–20.58 |
| Fuchslochweg: Menzberg – Menzberg (`fuchslochweg-menzberg-menzberg-r13283775`) | relation | 57 % | 1.92–2.5, 2.85–4.82 |
| Sentiero del Monte Gambarogno (`monte-gambarogno`) | routed | 60 % | 0.42–0.51, 2.22–4, 5.97–6.04, 6.32–7.33 |
| Wanderweg Schwarzsee - Kaiseregg (`wanderweg-schwarzsee-kaiseregg-r2135331`) | relation | 60 % | 0–0.24, 0.37–2.06, 2.29–3.14 |
| Dragon gris 🐉 - Histoire et de patrimoine (1h40m) - Corminboeuf (`dragon-gris-histoire-et-de-patrimoine-1h40m-corm-r20251739`) | relation | 62 % | 0.15–2.03, 2.63–2.98, 5.9–6.6, 7.3–7.44, 7.57–7.64 |
| Chemin des berges du Rhône: Ardon centre (Arrête de bus) – Sion (`chemin-des-berges-du-rhone-ardon-centre-arrete-d-r4471731`) | relation | 62 % | 0–0.71, 1.87–2.98, 8.44–10.77 |
| Brienzergratweg: Rothorn – Harder Kulm (`brienzergratweg-rothorn-harder-kulm-r11144280`) | relation | 62 % | 1.91–3.16, 3.22–3.32, 3.5–3.89, 3.93–5.02, 5.05–6.7, 6.75–9.63 |
| Trans Swiss Trail: Chézar-St-Martin – Neuchâtel (`trans-swiss-trail-chezar-st-martin-neuchatel-r1260722`) | relation | 62 % | 0.8–3.3, 6.11–6.54, 8.44–8.49, 8.86–9.33, 10.31–11.04 |
| Wageti-Rundweg (`wageti-rundweg-r19730919`) | relation | 63 % | 2.13–2.55, 2.6–3.62 |
| Chemin de l'abeille orange: Lycée Blaise-Cendrars (Bus 301) – Bois du Petit-Château (Bus 304) (`chemin-de-l-abeille-orange-lycee-blaise-cendrars-r13435112`) | relation | 63 % | 0–0.2, 1.42–2.38, 2.41–3.04, 3.72–4.38, 6.19–6.24 |
| Hardergrat (`hardergrat`) | routed | 64 % | 10.32–13.2, 13.24–16.01, 16.05–16.44, 16.63–16.73, 16.78–18.03, 20.48–20.53 |
| Baselbieter Wiesentouren (`baselbieter-wiesentouren-r12498612`) | relation | 64 % | 2.13–2.74, 3.3–3.84, 4.37–5.99 |
| Schwarzsee – Kaiseregg (`kaiseregg`) | routed | 64 % | 0–0.75, 2.37–4.83, 7.95–8.14, 9.76–9.84 |
| Twannbachschlucht (`twannbachschlucht`) | routed | 64 % | 0.77–0.86, 1.29–1.82, 1.87–2.51, 2.56–2.82, 4.51–4.58 |
| 2. Solothurner Waldwanderung (`2-solothurner-waldwanderung-r11266091`) | relation | 65 % | 2.07–3.32, 4.13–4.57, 7.79–8.84, 10.78–11.4, 12.25–12.84, 13.91–14.03, 14.09–16.33 |
| Triel Meierhof: Triel Seilbahn – Meierhof Bushatestelle (`triel-meierhof-triel-seilbahn-meierhof-bushatest-r19534024`) | relation | 66 % | 0.16–0.9, 1.15–2.59, 4.4–4.6, 7.48–8.1 |
| ViaJacobi: Genève – Genève (frontière) (`viajacobi-geneve-geneve-frontiere-r11063902`) | relation | 66 % | 1.93–2.98, 3.11–3.67, 5.88–6.4, 6.96–8 |
| Prui - Ftan (`prui-ftan-r9745618`) | relation | 66 % | 1.75–3.19 |
| Itinerario "L’uomo e la vite" (`itinerario-luomo-e-la-vite-r6083144`) | relation | 67 % | 0.65–1.13, 1.8–2.3, 2.74–3.03, 5.57–5.84, 7.6–8.74, 10.49–11.7 |
| Saumweg: Zug Unter Altstadt – Horgen (Schiff) (`saumweg-zug-unter-altstadt-horgen-schiff-r10766349`) | relation | 68 % | 3.31–4.33, 11.63–12.47, 12.77–14.33, 15.27–17.54 |
| Wiesenweg: Badischer Bahnhof – Riehen (`wiesenweg-badischer-bahnhof-riehen-r17569606`) | relation | 68 % | 0.12–0.19, 2.75–4.42 |
| Bisse du Torrent-Neuf (`torrent-neuf`) | relation | 69 % | 3.69–3.84, 4.57–6.4 |
| Via Alta della Verzasca Tappa 1: Capanna Borgna – Capanna Cornavosa (`via-alta-della-verzasca-tappa-1-capanna-borgna-c-r9053284`) | relation | 69 % | 1.22–1.37, 1.42–1.83, 4.77–5.29, 5.33–5.91, 7.11–7.21, 7.33–7.75, 7.81–8.12 |
| Linth-Uferweg: Schwanden GL Bahnhof – Netststal Bahnhof (`linth-uferweg-schwanden-gl-bahnhof-netststal-bah-r19789318`) | relation | 70 % | 0.81–0.87, 3.14–3.26, 3.3–3.36, 3.42–3.62, 3.88–4.81, 7.05–8.29, 8.96–9.19 |
| 06-Tour pédestre du Val d'Hérens: Nax – Sion gare (`06-tour-pedestre-du-val-d-herens-nax-sion-gare-r3084276`) | relation | 70 % | 0.02–0.55, 6–6.43, 7.05–7.77, 7.88–8.87 |
| Weg der drei Kantone (`weg-der-drei-kantone-r14046180`) | relation | 70 % | 0.01–1.41, 1.46–2.16 |
| Eiger Trail (`eiger-trail`) | relation | 70 % | 0–0.09, 0.22–1.31, 2.12–2.4, 2.55–2.96 |
| 00-Tour pédestre du Val d'Hérens: Sion – Thyon 2000 (`00-tour-pedestre-du-val-d-herens-sion-thyon-2000-r19744840`) | relation | 72 % | 0.13–1.12, 1.23–1.95, 2.31–3.62, 8.57–9.01, 13.26–13.58, 13.83–14.02 |
| Gletscherhorn - 3107 m (`gletscherhorn-3107-m-r8781400`) | relation | 72 % | 5.49–7.63 |
| Wartauer Sagen- und Geschichtsweg (`wartauer-sagen-und-geschichtsweg-r14379828`) | relation | 72 % | 0.1–0.42, 0.51–2.53, 7.44–7.49, 7.61–8.23, 8.46–8.63, 11.19–11.64 |
| Planetenweg: Delta Maggia – Tegna (`planetenweg-delta-maggia-tegna-r19761332`) | relation | 74 % | 1.4–1.59, 1.65–2.44, 3.28–3.35, 5.54–6.1 |
| Flaz Uferweg: Pontresina (Bahnhof) – Bever (Bahnhof) (`flaz-uferweg-pontresina-bahnhof-bever-bahnhof-r19673252`) | relation | 75 % | 6.78–8.32, 8.5–9.36 |
| ViaJacobi: Interlaken – Spiez (`viajacobi-interlaken-spiez-r11053341`) | relation | 76 % | 4.33–4.42, 12.99–17.1 |
| Circuito Dongio-Satro (`circuito-dongio-satro-r17773100`) | relation | 76 % | 2.63–2.72, 4.85–5.34, 5.53–6.56 |
| Giro lungolago Agno–Caslano: Agno stazione – Caslano stazione (`giro-lungolago-agnocaslano-agno-stazione-caslano-r19730338`) | relation | 77 % | 0.34–1.11, 3.05–3.23, 4–4.19, 4.83–5.07 |
| ViaSurprise Dornach – Gempen – Seewen (`gempen-viasurprise`) | routed | 77 % | 0–0.77, 1.08–1.6, 1.89–2.19, 4.18–4.52, 8.75–9.63, 12.86–12.94 |
| Val Bavona Foroglio – San Carlo (`val-bavona`) | routed | 78 % | 0.37–0.59, 2.13–2.24, 3.03–3.23, 5.02–5.09, 6.04–6.93 |
| Rotten-Weg Bitsch–Lalden: Bitsch Bahnhof (Bushaltestelle) – Lalden Dprf (Bushaltestelle) (`rotten-weg-bitschlalden-bitsch-bahnhof-bushaltes-r19789349`) | relation | 78 % | 3.58–4.72, 9.31–10.38 |
| Sentiero Panoramico Casaccia – Soglio (`sentiero-panoramico-bregaglia`) | clipped | 78 % | 0.04–0.84, 4.45–4.53, 4.57–6.74 |
| Via Glaralpina: Panixerpass – Martinsmadhütte SAC (`via-glaralpina-panixerpass-martinsmadhutte-sac-r12271570`) | relation | 79 % | 1.29–1.61, 6.91–7.57, 7.67–8.46, 8.97–9.03, 9.08–9.3, 9.58–9.71 |
| 03-Chemin du Vignoble: Sion – Venthône (`03-chemin-du-vignoble-sion-venthone-r15538200`) | relation | 79 % | 6.35–7.71, 7.98–10.71 |
| 15 - Capanna Alcasca - Capanna Canee (`15-capanna-alcasca-capanna-canee-r18290473`) | relation | 80 % | 0.35–0.7, 2.35–2.52, 3–3.06, 3.18–3.29, 3.82–4.27, 4.84–4.89 |
| Uferrundweg Stein am Rhein (`uferrundweg-stein-am-rhein-r9096154`) | relation | 80 % | 1.1–1.15, 2.81–2.98, 3.01–3.33, 5.47–6.23 |
| Tour Monte Rosa Etappe 1: Zermatt – Rifugio del Teodulo (`tour-monte-rosa-etappe-1-zermatt-rifugio-del-teo-r9237283`) | relation | 80 % | 9.17–9.33, 10.05–12.22 |
| Alpe di Giumella - Rossa (`alpe-di-giumella-rossa-r19652949`) | relation | 81 % | 0–0.13, 1.14–1.23, 1.33–1.43, 2.54–2.59, 2.98–3.27, 3.32–3.38, 3.9–4.1, 5.25–5.47 |
| 01-Sentiero Cristallina: Bignasco – S. Carlo (Val Bavona) (`01-sentiero-cristallina-bignasco-s-carlo-val-bav-r19757452`) | relation | 81 % | 2.44–3.78, 5.18–5.33, 7.24–7.31, 7.94–8.16, 8.46–8.64, 9.61–9.72, 10.71–10.91, 12.29–12.37 |
| WasserWeltenSteig: Triberg – Schaffhausen (`wasserweltensteig-triberg-schaffhausen-r16255144`) | relation | 81 % | 1.84–4.44, 13.98–14.08, 21.56–22.85, 23.05–23.26 |
| Prätschli-Eichhörnliweg (hindernisfreier Wanderweg): Prätschli Bushaltestelle – Arosa Bahnhof (`pratschli-eichhornliweg-hindernisfreier-wanderwe-r17439990`) | relation | 82 % | 2.8–3.46 |
| Augst-Rankhof-Büchlihau- Chapf (`augst-rankhof-buchlihau-chapf-r5990817`) | relation | 82 % | 1.19–2.26 |
| Albisgrat-Höhenweg: Uetliberg – Buechenegg (`albisgrat-hohenweg-uetliberg-buechenegg-r12988848`) | relation | 82 % | 0.52–0.85, 5–5.38, 5.45–6.1 |
| Cardada – Cimetta – Alpe Vegnasca (`cardada-cimetta`) | routed | 83 % | 0–0.11, 1.61–2.03, 3.22–3.6, 5.85–5.95 |
| 06-Chemin des Bisses: Nax centre (Arrêt de bus) – Vercorin (`06-chemin-des-bisses-nax-centre-arret-de-bus-ver-r19743011`) | relation | 83 % | 2.99–3.15, 3.21–3.27, 5.7–6.05, 9.61–9.86, 13.63–13.84, 13.96–14.49, 14.65–15.77 |
| 07S Fusio - Capanna Poncione di Braga (`07s-fusio-capanna-poncione-di-braga-r18280499`) | relation | 83 % | 0.21–0.37, 4.06–4.24, 4.44–4.51, 4.74–4.84, 5.45–5.55, 5.59–5.68, 6.86–6.96, 8.43–9.49 |
| WALSA-Weg - Etappe 4: Murg – Amden (`walsa-weg-etappe-4-murg-amden-r11134715`) | relation | 83 % | 0.45–2.25 |
| Knonaueramt-Weg: Türlen – Mettmenstetten (`knonaueramt-weg-turlen-mettmenstetten-r17314428`) | relation | 84 % | 3.06–3.93, 4.97–5.65, 7.9–8.12, 12.73–13.24, 13.87–14 |
| Gemmipass Schwarenbach: Gemmipass Seilbahn – Schwarenbach Hotel (`gemmipass-schwarenbach-gemmipass-seilbahn-schwar-r18507055`) | relation | 84 % | 0.01–0.5, 1.99–2.27 |
| Jakobsweg Graubünden: Lü – S-charl (`jakobsweg-graubunden-lu-s-charl-r17057571`) | relation | 84 % | 0.99–2.63, 9.24–9.84 |
| Flaschen - Rinderhütte (`flaschen-rinderhutte-r19694470`) | relation | 84 % | 1.33–1.87, 4.04–4.11 |
| Via Panoramica Val Bregaglia (`via-panoramica-val-bregaglia-r14414965`) | relation | 84 % | 4.48–6.77 |
| Blockhaus - Alp Prasüra - Sella da Piz Cotschen (`blockhaus-alp-prasura-sella-da-piz-cotschen-r3225587`) | relation | 84 % | 0.85–0.94, 1.03–1.09, 1.66–1.8, 3.8–3.85, 7.06–8.04 |
| Turtmanntaler Aussichtsweg: Gruben/Meiden – Gruben/Meiden (`turtmanntaler-aussichtsweg-gruben-meiden-gruben-r13237405`) | relation | 84 % | 0.92–1.38, 10.24–10.39, 10.44–11.65 |
| St.Galler Brückenweg: St.Gallen, Haggen – St.Gallen, Spisegg (`st-galler-bruckenweg-st-gallen-haggen-st-gallen-r14321198`) | relation | 85 % | 1.68–1.97, 2.64–3.11, 7.62–7.95, 8.22–8.4 |
| Walliser Sonnenweg Etappe 2: Leukerbad Dorfplatz – Gampel Brücke (`walliser-sonnenweg-etappe-2-leukerbad-dorfplatz-r19702381`) | relation | 85 % | 0.98–1.07, 2.32–2.43, 6.74–7.66, 11.36–12.2, 12.43–12.49, 14.05–14.17, 14.21–15.37 |
| Walserweg Gottardo - Etappe 7: Bignasco – Robiei (`walserweg-gottardo-etappe-7-bignasco-robiei-r20121346`) | relation | 86 % | 2.44–3.78, 5.18–5.33, 7.24–7.31, 7.94–8.16, 8.46–8.64, 9.6–9.72, 10.71–10.91, 12.29–12.37 … (+2) |
| Via Glaralpina: Urnerboden – Claridenhütte SAC (`via-glaralpina-urnerboden-claridenhutte-sac-r12271100`) | relation | 86 % | 1.53–1.6, 2.96–3.16, 7.2–7.52, 7.59–7.98, 8.2–8.41 |
| Rebenweg (`rebenweg-r3420746`) | relation | 86 % | 0–0.08, 0.14–0.43, 4.1–4.37 |
| Plan-Francey – Crête du Moléson (`moleson-crete`) | routed | 86 % | 0–0.33, 5.93–6.5 |
| Jaman – Rochers de Naye (`rochers-de-naye`) | routed | 87 % | 0–0.15, 3.19–3.51 |
| Mursenas-Beverin Lucke-Piz Beverin-Beverin Pintg-Mursenas (`mursenas-beverin-lucke-piz-beverin-beverin-pintg-r9880691`) | relation | 87 % | 1.12–1.76, 3.74–3.8, 4.69–4.75, 5.16–5.28 |
| Planetenweg Uetliberg – Felsenegg (`planetenweg-uetliberg`) | relation | 87 % | 0.24–0.57, 4.08–4.7 |
| Kandersteg – Gasterntal – Selden (`gasterntal`) | relation | 87 % | 1.97–2.57, 2.61–2.84, 7.48–8 |
| Alp Spinas-Chamanna Jenatsch (`alp-spinas-chamanna-jenatsch-r1074662`) | relation | 87 % | 1.08–1.64, 6.39–7.38 |
| Avegno Bassa di Cimetta (`avegno-bassa-di-cimetta-r19775412`) | relation | 88 % | 1.15–1.82, 3.27–3.34 |
| Lago Tremorgio – Passo Campolungo – Capanna Leìt (`tremorgio-campolungo`) | routed | 88 % | 0–0.46, 5.57–5.64, 5.85–5.92, 8.9–9.37 |
| 08-Alpenpässe-Weg: Vella – Vrin (`08-alpenpasse-weg-vella-vrin-r18575181`) | relation | 88 % | 2.65–3.39, 3.45–3.77, 3.87–5.31 |
| Sentiero Lago di Lugano: Capanna Tomaro – Medeglia (`sentiero-lago-di-lugano-capanna-tomaro-medeglia-r17035563`) | relation | 88 % | 3.93–4.44, 4.53–4.97, 5–5.28, 5.41–6, 6.06–6.62, 8.03–8.1, 9.1–9.25, 19.09–19.15 … (+1) |
| Via Glaralpina: Claridenhütte SAC – Fridolinshütte SAC (`via-glaralpina-claridenhutte-sac-fridolinshutte-r12271099`) | relation | 88 % | 2.83–3.45, 4.46–4.51, 5.59–5.68, 5.92–6 |
| Engelberger Rundweg: Engelberg Bahnhof – Engelberg Bahnhof (`engelberger-rundweg-engelberg-bahnhof-engelberg-r19734292`) | relation | 88 % | 0.58–1.3, 1.33–1.62 |
| ViaGottardo: Airolo – Rodi (`viagottardo-airolo-rodi-r18565600`) | relation | 88 % | 0.87–1.26, 2.11–3.35 |
| Rueun - Fuorcla da Ranasca (`rueun-fuorcla-da-ranasca-r8553163`) | relation | 88 % | 4.74–5.99, 9.77–9.84, 10.33–10.45 |
| Planetenweg: Vorderweissenstein/Kurhaus Weissenstein – Obergrenchenberg (`planetenweg-vorderweissenstein-kurhaus-weissenst-r49844`) | relation | 88 % | 0.02–1.03, 4.09–4.17, 9.92–9.98 |
| Eiger Trail: Eigergletscher – Alpiglen (`eiger-trail-eigergletscher-alpiglen-r19465820`) | relation | 88 % | 1.69–1.96, 2.12–2.53 |
| Oberdorf-Grenchen-Waldrandweg (`oberdorf-grenchen-waldrandweg-r12856324`) | relation | 88 % | 10.91–11.65, 12.56–13.06, 14.02–14.45 |
| Étang de la Gruère – Saignelégier (`etang-de-la-gruere`) | routed | 88 % | 0–0.09, 1.98–2.58, 4.46–4.51 |
| Westweg (Westliche Variante) (`westweg-westliche-variante-r62897`) | relation | 89 % | 4.57–5.21, 6.08–6.15 |
| Camerino-Isone (`camerino-isone-r1904462`) | relation | 89 % | 0.15–0.29, 0.57–0.71, 6.6–7.14 |
| Tour Monte Rosa Etappe 6: Macugnaga Staffa – Saas Fee (`tour-monte-rosa-etappe-6-macugnaga-staffa-saas-f-r9214075`) | relation | 89 % | 11.01–11.59, 12.98–13.09, 13.39–13.45, 13.5–13.63, 13.66–13.72, 15.58–15.92, 15.96–16.1, 16.17–16.41 … (+2) |
| Via Alpina Stage 81: Champex-Lac - Bourg St. Pierre (`via-alpina-stage-81-champex-lac-bourg-st-pierre-r20133689`) | relation | 89 % | 3.59–3.76, 4.59–5.86, 6.37–6.58, 10.89–11.11 |
| Via Engiadina - Etappe 5: Sent – Tschlin (`via-engiadina-etappe-5-sent-tschlin-r4039345`) | relation | 89 % | 0.5–2.26, 10.73–10.78, 13.93–13.99 |
| Bärgmandlipfad Giswil: Mörlialp – Mörlialp (`bargmandlipfad-giswil-morlialp-morlialp-r7387079`) | relation | 89 % | 2.02–2.17, 11.39–12.59 |
| Brusio - Piaz - San Romerio (`brusio-piaz-san-romerio-r14470523`) | relation | 89 % | 0.22–0.76, 0.8–1.15 |
| 05W - Capanna Tomeo - Rifugio Alpe Fontana (`05w-capanna-tomeo-rifugio-alpe-fontana-r18280316`) | relation | 89 % | 0.92–1.12, 3.63–3.69, 3.9–4.28, 6.83–6.95, 7.13–7.18, 9.16–9.23, 9.89–9.96 |
| Tal der 72 Wasserfälle Lauterbrunnen – Stechelberg (`lauterbrunnen-stechelberg`) | routed | 89 % | 0–0.11, 0.82–1.5 |
| Jura-Höhenweg (`jura-hohenweg-r8749923`) | relation | 89 % | 10.4–10.92, 13.92–14.56, 19.88–20.67, 22.47–22.55, 24.41–26.02, 29.61–29.78 |
| Sentier des Alpages (`sentier-des-alpages-r1843064`) | relation | 89 % | 7.21–7.27, 9.96–10.52, 10.65–11.26 |
| Curaglia Camona da Medel: Curaglia posta Bushaltestelle – Capanna Michela Motterascio (`curaglia-camona-da-medel-curaglia-posta-bushalte-r19571003`) | relation | 89 % | 0.15–0.55, 5.18–5.51, 5.58–5.64 |
| 01-Alpenpässe-Weg: St-Moritz, Corviglia – Chamanna Jenatsch (`01-alpenpasse-weg-st-moritz-corviglia-chamanna-j-r18572187`) | relation | 89 % | 1.5–2.22, 2.27–2.34, 2.59–2.75, 2.8–2.96, 5.63–5.7 |
| Grotti di Biasca - Capanna Cava (`grotti-di-biasca-capanna-cava-r17768077`) | relation | 89 % | 3.86–4.05, 5.44–5.81, 6.03–6.41 |
| Col des Mosses – Lac Lioson (`lac-lioson`) | routed | 89 % | 0.23–0.57 |
| Chemin de Compostelle, Basel -Laufen (`chemin-de-compostelle-basel-laufen-r16021353`) | relation | 90 % | 6.43–7.46, 13.68–13.85, 14.17–15.36, 24.25–24.48 |
| Rosswald-Saflischpass (`rosswald-saflischpass-r1772454`) | relation | 90 % | 0.27–0.64, 2.73–2.93 |
| Pilatus Kulm – Blumenpfad – Tomlishorn (`pilatus-tomlishorn`) | routed | 90 % | 0–0.1, 1.58–1.65 |
| Sta. Maria - Pass Umbrail (`sta-maria-pass-umbrail-r3225595`) | relation | 90 % | 0.65–0.73, 1.24–1.33, 1.87–2.05, 4.56–4.72, 7.3–7.39 |
| Kaien-St.-Anton-Weg: Kaien (Bushaltestelle) – St. Anton (Bushaltestelle) (`kaien-st-anton-weg-kaien-bushaltestelle-st-anton-r19828843`) | relation | 90 % | 0.06–0.43 |

### Formauffälligkeiten abseits des offiziellen Netzes (129)

Gerade Sprünge, Hin-und-her-Spitzen und Zickzack im begangenen Track, die das offizielle Netz nicht abdeckt (pipeline/trail_network.py, `detect_artifacts`). Bei Relationen stammt jede Linie aus OSM-Wegen; Ursache ist dann grob erfasste OSM-Geometrie, eine Schiffs- oder Bahnstrecke in der Relation oder ein Weg ausserhalb des signalisierten Netzes.

| Route | Verfahren | Befund | km |
|---|---|---|---|
| ViaJacobi: Interlaken – Spiez (`viajacobi-interlaken-spiez-r11053341`) | relation | 12 gerade Sprünge ≥ 150 m abseits des Netzes (längster 470 m) | 13.07, 13.51, 13.81, 14.17, 14.52, 14.84, 15.04, 15.22, 15.41, 15.62 |
| Hardergrat (`hardergrat`) | routed | 10 Zickzack-Abschnitte abseits des Netzes | 11.46, 11.73, 12.3, 12.7, 12.89, 12.98, 13.49, 14.6, 16.68, 17.76 |
| Brienzergratweg: Rothorn – Harder Kulm (`brienzergratweg-rothorn-harder-kulm-r11144280`) | relation | 10 Zickzack-Abschnitte abseits des Netzes | 2.06, 3.06, 3.14, 5.17, 6.24, 6.75, 7.04, 7.56, 8.06, 8.21 |
| Tour Monte Rosa Etappe 6: Macugnaga Staffa – Saas Fee (`tour-monte-rosa-etappe-6-macugnaga-staffa-saas-f-r9214075`) | relation | 8 Zickzack-Abschnitte abseits des Netzes | 0.39, 0.56, 1.51, 1.68, 2.38, 10.98, 11.08, 11.43 |
| Flughafen-Rundweg (`flughafen-rundweg-r10279558`) | relation | 7 gerade Sprünge ≥ 150 m abseits des Netzes (längster 337 m) | 13.2, 13.93, 14.63, 15.4, 15.57, 15.8, 16.31 |
| Sentiero Cristallina: Bignasco – Airolo (`sentiero-cristallina-bignasco-airolo-r19757453`) | relation | 5 Zickzack-Abschnitte abseits des Netzes | 2.83, 3.68, 15.4, 38.45, 40.74 |
| Stadtgolf Freiburg (`stadtgolf-freiburg-r3164696`) | relation | 4 Zickzack-Abschnitte abseits des Netzes | 0.1, 4.33, 4.66, 5.43 |
| 03-Tour pédestre du Val d'Hérens: Arolla – Evolène (`03-tour-pedestre-du-val-d-herens-arolla-evolene-r19746602`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 353 m); 3 Zickzack-Abschnitte abseits des Netzes | 4.78, 6.45, 6.57, 12.71 |
| WALSA-Weg - Etappe 4: Murg – Amden (`walsa-weg-etappe-4-murg-amden-r11134715`) | relation | 4 gerade Sprünge ≥ 150 m abseits des Netzes (längster 398 m) | 0.62, 1.02, 1.29, 1.7 |
| Tour Monte Rosa Etappe 8: Grächen – Europahütte (`tour-monte-rosa-etappe-8-grachen-europahutte-r9234975`) | relation | 4 Zickzack-Abschnitte abseits des Netzes | 8.55, 8.68, 10.68, 11.08 |
| Hochstollen-Rundtour Melchsee-Frutt (`hochstollen-rundtour`) | routed | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 171 m); 2 Zickzack-Abschnitte abseits des Netzes | 9.67, 9.84, 10.41 |
| Himmelreich-Jakobusweg: Hüfingen – Basel (`himmelreich-jakobusweg-hufingen-basel-r14326067`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 265 m); 2 Zickzack-Abschnitte abseits des Netzes | 0, 1.15, 2.83 |
| Wiesenweg: Badischer Bahnhof – Riehen (`wiesenweg-badischer-bahnhof-riehen-r17569606`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 155 m); 1 Zickzack-Abschnitte abseits des Netzes | 2.86, 3.67, 3.82 |
| 00-Tour pédestre du Val d'Hérens: Sion – Thyon 2000 (`00-tour-pedestre-du-val-d-herens-sion-thyon-2000-r19744840`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 184 m); 1 Zickzack-Abschnitte abseits des Netzes | 2.32, 8.53, 13.86 |
| Walserweg Gottardo - Etappe 7: Bignasco – Robiei (`walserweg-gottardo-etappe-7-bignasco-robiei-r20121346`) | relation | 3 Zickzack-Abschnitte abseits des Netzes | 2.83, 3.68, 15.4 |
| Chemin des berges du Rhône: Ardon centre (Arrête de bus) – Sion (`chemin-des-berges-du-rhone-ardon-centre-arrete-d-r4471731`) | relation | 3 gerade Sprünge ≥ 150 m abseits des Netzes (längster 307 m) | 1.96, 2.26, 10.07 |
| Rotten-Weg Bitsch–Lalden: Bitsch Bahnhof (Bushaltestelle) – Lalden Dprf (Bushaltestelle) (`rotten-weg-bitschlalden-bitsch-bahnhof-bushaltes-r19789349`) | relation | 3 gerade Sprünge ≥ 150 m abseits des Netzes (längster 222 m) | 3.82, 3.99, 9.92 |
| Zustieg Alpe Spluga (`zustieg-alpe-spluga-r17856597`) | relation | 3 Zickzack-Abschnitte abseits des Netzes | 4.88, 5.05, 5.54 |
| 15 - Capanna Alcasca - Capanna Canee (`15-capanna-alcasca-capanna-canee-r18290473`) | relation | 3 gerade Sprünge ≥ 150 m abseits des Netzes (längster 361 m) | 2.32, 3.65, 4.01 |
| Arolla – Lac Bleu – La Gouille (`lac-bleu-arolla`) | routed | 2 Zickzack-Abschnitte abseits des Netzes | 3.41, 5.91 |
| Tal der 72 Wasserfälle Lauterbrunnen – Stechelberg (`lauterbrunnen-stechelberg`) | routed | 2 Zickzack-Abschnitte abseits des Netzes | 0.81, 1.16 |
| Schwarzsee – Kaiseregg (`kaiseregg`) | routed | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 333 m) | 2.8, 4.08 |
| Lago Tremorgio – Passo Campolungo – Capanna Leìt (`tremorgio-campolungo`) | routed | 2 Zickzack-Abschnitte abseits des Netzes | 0.39, 8.87 |
| Sardona-Welterbe-Weg Etappe 3: Spitzmeilenhütte – Weisstannen (`sardona-welterbe-weg-etappe-3-spitzmeilenhutte-w-r8538963`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 183 m); 1 Zickzack-Abschnitte abseits des Netzes | 1.68, 13.61 |
| Via Alpina: Vaduz – Sargans (`via-alpina-vaduz-sargans-r12359032`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 172 m) | 1.32, 1.49 |
| ViaRhenana: Bad Säckingen – Rheinfelden (`viarhenana-bad-sackingen-rheinfelden-r12909844`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 196 m) | 9.47, 11.49 |
| Baselbieter Wiesentouren (`baselbieter-wiesentouren-r12498612`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 318 m) | 2.46, 4.67 |
| WasserWeltenSteig: Triberg – Schaffhausen (`wasserweltensteig-triberg-schaffhausen-r16255144`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 167 m); 1 Zickzack-Abschnitte abseits des Netzes | 0.09, 21.93 |
| 41-Alpenpässe-Weg: Morgins – Torgon (`41-alpenpasse-weg-morgins-torgon-r18585001`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 246 m) | 4.28, 4.51 |
| Sanetsch-Muveran-Weg: Gsteig – Ovronnaz (`sanetsch-muveran-weg-gsteig-ovronnaz-r3931537`) | relation | 2 Zickzack-Abschnitte abseits des Netzes | 34.21, 36.23 |
| 03-Sentiero Cristallina: Cap. Cristallina – Airolo (`03-sentiero-cristallina-cap-cristallina-airolo-r1622283`) | relation | 2 Zickzack-Abschnitte abseits des Netzes | 13.01, 15.3 |
| Tour Monte Rosa Etappe 1: Zermatt – Rifugio del Teodulo (`tour-monte-rosa-etappe-1-zermatt-rifugio-del-teo-r9237283`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 375 m) | 10.07, 10.82 |
| Flösserweg: Laufenburg Bahnhof – Stilli Aarebrücke Bushaltestelle (`flosserweg-laufenburg-bahnhof-stilli-aarebrucke-r150186`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 277 m) | 13.5, 13.68 |
| 01-Sentiero Cristallina: Bignasco – S. Carlo (Val Bavona) (`01-sentiero-cristallina-bignasco-s-carlo-val-bav-r19757452`) | relation | 2 Zickzack-Abschnitte abseits des Netzes | 2.83, 3.68 |
| Turtmanntaler Aussichtsweg: Gruben/Meiden – Gruben/Meiden (`turtmanntaler-aussichtsweg-gruben-meiden-gruben-r13237405`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 183 m); 1 Zickzack-Abschnitte abseits des Netzes | 1.28, 10.9 |
| 14 - Capanna Ribia - Capanna Alzasca (`14-capanna-ribia-capanna-alzasca-r18290469`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 209 m) | 6.27, 6.45 |
| Jakobsweg Graubünden: Disentis – Amsteg (`jakobsweg-graubunden-disentis-amsteg-r17069122`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 233 m) | 12.54, 12.75 |
| ViaJacobi: Schwyz – Stans (`viajacobi-schwyz-stans-r11050568`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 1051 m) | 6.08, 7.28 |
| ViaJacobi: Märstetten – Fischingen (`viajacobi-marstetten-fischingen-r11066998`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 214 m) | 10.38, 23.21 |
| 07S Fusio - Capanna Poncione di Braga (`07s-fusio-capanna-poncione-di-braga-r18280499`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 268 m) | 4.13, 5.4 |
| ViaJacobi: Genève – Genève (frontière) (`viajacobi-geneve-geneve-frontiere-r11063902`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 288 m); 1 Zickzack-Abschnitte abseits des Netzes | 3.1, 7.76 |
| Ze Steinu - Brischeru (`ze-steinu-brischeru-r16367612`) | relation | 2 Zickzack-Abschnitte abseits des Netzes | 0.55, 0.79 |
| Julia Uferweg: Tinizong, Cadras (Bushaltestelle) – Savognin, posta (Bushaltestelle) (`julia-uferweg-tinizong-cadras-bushaltestelle-sav-r19788971`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 174 m) | 1.85, 2.02 |
| Alpe di Giumella - Rossa (`alpe-di-giumella-rossa-r19652949`) | relation | 2 gerade Sprünge ≥ 150 m abseits des Netzes (längster 218 m) | 3.14, 3.84 |
| Eiger Trail (`eiger-trail`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 2.09 |
| Höhenweg Schynige Platte – First (`schynige-platte-first`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 10.86 |
| Lägerngrat Baden – Regensberg (`laegern-grat`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 0.21 |
| Stockalperweg Simplon Dorf – Gondo (`stockalperweg-gondo`) | clipped | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 281 m) | 6.49 |
| Ferret – Lacs de Fenêtre – Grand-St-Bernard (`lacs-de-fenetre`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 2.14 |
| Höhenweg Kreuzboden – Almagelleralp – Saas-Almagell (`hoehenweg-almagelleralp`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.4 |
| Jaman – Rochers de Naye (`rochers-de-naye`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 3.26 |
| Plan-Francey – Crête du Moléson (`moleson-crete`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 5.91 |
| Oberalppass – Lai da Tuma (Rheinquelle) (`lai-da-tuma`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.49 |
| Arosa Hörnli – Urdental – Parpaner Rothorn (`hoernli-urdental-rothorn`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 3.96 |
| Sentiero dell'olivo Castagnola – Gandria (`sentiero-dell-olivo`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 0.03 |
| Pilatus Kulm – Blumenpfad – Tomlishorn (`pilatus-tomlishorn`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 0.02 |
| Rebenweg Biel – La Neuveville (`rebenweg-bielersee`) | routed | 1 Zickzack-Abschnitte abseits des Netzes | 7.28 |
| ViaSurprise Dornach – Gempen – Seewen (`gempen-viasurprise`) | routed | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 211 m) | 1.23 |
| Senda Segantini - Etappe 2: Bivio – Maloja (`senda-segantini-etappe-2-bivio-maloja-r1117582`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 13.35 |
| Jura-Höhenweg: Weissenstein – Frinvillier (`jura-hohenweg-weissenstein-frinvillier-r16818455`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 171 m) | 9.15 |
| ViaSuworow: Biel-Chinzig – Muotathal (`viasuworow-biel-chinzig-muotathal-r9027593`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.24 |
| Via Gottardo: Gotthardpass – Airolo (`via-gottardo-gotthardpass-airolo-r2927507`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 6.77 |
| Jura-Höhenweg: St-Cergue – Nyon (`jura-hohenweg-st-cergue-nyon-r16819435`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 24.74 |
| ViaJacobi: Fischingen – Rapperswil (SG) (`viajacobi-fischingen-rapperswil-sg-r11068098`) | relation | 1 Hin-und-her-Spitzen abseits des Netzes | 1.67 |
| Trans Swiss Trail: Chézar-St-Martin – Neuchâtel (`trans-swiss-trail-chezar-st-martin-neuchatel-r1260722`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 653 m) | 0.78 |
| Dragon gris 🐉 - Histoire et de patrimoine (1h40m) - Corminboeuf (`dragon-gris-histoire-et-de-patrimoine-1h40m-corm-r20251739`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.58 |
| Rheinliebe-Weg (`rheinliebe-weg-r9199808`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 160 m) | 2.62 |
| Falli-Hölli - Fuchses Schwyberg (`falli-holli-fuchses-schwyberg-r1796412`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 190 m) | 4.1 |
| Les Marindes-Motélon (`les-marindes-motelon-r1868793`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 1.55 |
| Westweg (Westliche Variante) (`westweg-westliche-variante-r62897`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.1 |
| Via Alpina: Lenk – Gstaad (`via-alpina-lenk-gstaad-r14249128`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 21.26 |
| Senda Scuol-Samnaun (`senda-scuol-samnaun-r407628`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.22 |
| 16-Alpenpässe-Weg: Binn – Rosswald (`16-alpenpasse-weg-binn-rosswald-r19758369`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.9 |
| Appenzeller Alpenweg: Urnäsch – Urnäsch (`appenzeller-alpenweg-urnasch-urnasch-r4048688`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 165 m) | 25.37 |
| Bernina Tour: Mittelstation Murtèl – Maloja (`bernina-tour-mittelstation-murtel-maloja-r17040732`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 15.66 |
| Aroser-Weisshorn-Weg: Arosa (Mittelstation) Weisshorn – Arosa (`aroser-weisshorn-weg-arosa-mittelstation-weissho-r19714121`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.93 |
| 34-Alpenpässe-Weg: 34-Col du Grand Saint-Bernard – La Fouly (`34-alpenpasse-weg-34-col-du-grand-saint-bernard-r18581583`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 10.15 |
| Walserweg - Etappe 2: Hinterrhein – Vals (`walserweg-etappe-2-hinterrhein-vals-r17036348`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.56 |
| 06-Tour pédestre du Val d'Hérens: Nax – Sion gare (`06-tour-pedestre-du-val-d-herens-nax-sion-gare-r3084276`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.42 |
| 01-Alpenpässe-Weg: St-Moritz, Corviglia – Chamanna Jenatsch (`01-alpenpasse-weg-st-moritz-corviglia-chamanna-j-r18572187`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.63 |
| 27-Alpenpässe-Weg: Arolla – Cabane des Dix (`27-alpenpasse-weg-arolla-cabane-des-dix-r18581237`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 1.58 |
| Via Alpina Blue D5 (`via-alpina-blue-d5-r4070330`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 19.89 |
| 02-Sentiero Cristallina: S. Carlo – Cap. Cristallina (`02-sentiero-cristallina-s-carlo-cap-cristallina-r19757451`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 2.6 |
| 15-Alpenpässe-Weg: Rifugio Margaroli – Binn (`15-alpenpasse-weg-rifugio-margaroli-binn-r19758370`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 1.64 |
| 02-Alpenpässe-Weg: Chamanna Jenatsch – Tigias (`02-alpenpasse-weg-chamanna-jenatsch-tigias-r18572186`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 2.81 |
| Planetenweg: Vorderweissenstein/Kurhaus Weissenstein – Obergrenchenberg (`planetenweg-vorderweissenstein-kurhaus-weissenst-r49844`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 171 m) | 0.27 |
| Sentiero Lago di Lugano: Capanna Tomaro – Medeglia (`sentiero-lago-di-lugano-capanna-tomaro-medeglia-r17035563`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 7.96 |
| Sardona-Welterbe-Weg Etappe 1: Filzbach – Murgsee (`sardona-welterbe-weg-etappe-1-filzbach-murgsee-r8451513`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 14.07 |
| 29-Alpenpässe-Weg: 29-Cabane de Prafleuri – Cabane de Louvie (`29-alpenpasse-weg-29-cabane-de-prafleuri-cabane-r18581241`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.78 |
| ViaGottardo: Zofingen – Sursee (`viagottardo-zofingen-sursee-r18562078`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 151 m) | 20.43 |
| Thurweg: Frauenfeld – Andelfingen (`thurweg-frauenfeld-andelfingen-r12926503`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 231 m) | 4.67 |
| ViaGottardo: Airolo – Rodi (`viagottardo-airolo-rodi-r18565600`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 166 m) | 3.17 |
| Eiger Trail: Eigergletscher – Alpiglen (`eiger-trail-eigergletscher-alpiglen-r19465820`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 1.67 |
| Via Alpina Blue D3 (`via-alpina-blue-d3-r4070328`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 7.28 |
| Via Alta della Verzasca Tappa 2: Capanna Cornavosa – Capanna Efra (`via-alta-della-verzasca-tappa-2-capanna-cornavos-r9053281`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 3.33 |
| Via Alta della Verzasca Tappa 1: Capanna Borgna – Capanna Cornavosa (`via-alta-della-verzasca-tappa-1-capanna-borgna-c-r9053284`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 7.12 |
| Tour Monte Rosa Etappe 9: Europahütte – Zermatt (`tour-monte-rosa-etappe-9-europahutte-zermatt-r9235092`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 8.28 |
| 03-Chemin du Vignoble: Sion – Venthône (`03-chemin-du-vignoble-sion-venthone-r15538200`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 9.24 |
| 01-Chemin du Vignoble: Martigny – Saillon (`01-chemin-du-vignoble-martigny-saillon-r15467501`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 199 m) | 9.77 |
| Simplon-Höhenweg (`simplon-hohenweg-r2270044`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 192 m) | 3.51 |
| ViaJacobi: Payern – Moudon (Curtilles) (`viajacobi-payern-moudon-curtilles-r6090276`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.2 |
| ViaJacobi: Coppet – Genève (`viajacobi-coppet-geneve-r11063708`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 16.71 |
| Alpenpanorama-Weg: Nyon – Chavannes-de-Bogis (`alpenpanorama-weg-nyon-chavannes-de-bogis-r11036483`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.12 |
| Via Engiadina - Etappe 1 Zernez Guarda (`via-engiadina-etappe-1-zernez-guarda-r4039340`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 3.86 |
| Alpenpanorama-Weg: Chavannes-de-Bogis – Genève (`alpenpanorama-weg-chavannes-de-bogis-geneve-r10963203`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 26.97 |
| Glarus-Rundweg (`glarus-rundweg-r11786923`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 9.78 |
| Via Glaralpina: Glärnischhütte SAC – Ortstockhaus (Braunwald) (`via-glaralpina-glarnischhutte-sac-ortstockhaus-b-r12271103`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 12.56 |
| Ancubona - Alp de Rog (`ancubona-alp-de-rog-r1999351`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.19 |
| Géoglyphe de Grande Tête (`geoglyphe-de-grande-tete-r5825143`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 2.11 |
| Rueun - Fuorcla da Ranasca (`rueun-fuorcla-da-ranasca-r8553163`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 157 m) | 10.3 |
| Via Glaralpina: Bifertenhütte – Panixerpass (`via-glaralpina-bifertenhutte-panixerpass-r12271571`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 248 m) | 0.31 |
| Badener Running Walking Trail Lang: Baldegg – Baldegg (`badener-running-walking-trail-lang-baldegg-balde-r10993086`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 174 m) | 0.73 |
| Grotti di Biasca - Capanna Cava (`grotti-di-biasca-capanna-cava-r17768077`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.97 |
| Panoramaweg Gebidem (`panoramaweg-gebidem-r14589546`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.68 |
| Linth-Uferweg: Schwanden GL Bahnhof – Netststal Bahnhof (`linth-uferweg-schwanden-gl-bahnhof-netststal-bah-r19789318`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 153 m) | 8.94 |
| Circuito Dongio-Satro (`circuito-dongio-satro-r17773100`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 192 m) | 5.15 |
| Tour du Vallon des Vaux: Yvonand – Yvonand (`tour-du-vallon-des-vaux-yvonand-yvonand-r12394309`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 156 m) | 1.84 |
| Alpenpanorama-Weg: Malters – Wolhusen (`alpenpanorama-weg-malters-wolhusen-r10960529`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 156 m) | 3.32 |
| Saumweg: Zug Unter Altstadt – Horgen (Schiff) (`saumweg-zug-unter-altstadt-horgen-schiff-r10766349`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 16.73 |
| Gottardo Wanderweg (`gottardo-wanderweg-r117484`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 0.02 |
| Via Glaralpina: Muttseehütte SAC – Bifertenhütte (`via-glaralpina-muttseehutte-sac-bifertenhutte-r12271346`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 179 m) | 6.33 |
| Tour des Combins (Stage 6 - CABANE CHANRION – CABANE LETEY À CHAMPILLON - 22,7 km - 7.50 h) (`tour-des-combins-stage-6-cabane-chanrion-cabane-r12362502`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 7.8 |
| Tour des Combins (Stage 3 - CABANE BRUNET - CABANE PANOSSIÈRE F-X BAGNOUD - 6,8 km - 2.30/3.00 h) (`tour-des-combins-stage-3-cabane-brunet-cabane-pa-r12334352`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.04 |
| Chemin de l'abeille orange: Lycée Blaise-Cendrars (Bus 301) – Bois du Petit-Château (Bus 304) (`chemin-de-l-abeille-orange-lycee-blaise-cendrars-r13435112`) | relation | 1 gerade Sprünge ≥ 150 m abseits des Netzes (längster 161 m) | 1.62 |
| Valendas Brün (`valendas-brun-r19535135`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 6.63 |
| Ze Steinu - Baltschiederklause SAC (`ze-steinu-baltschiederklause-sac-r16367611`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 7.52 |
| grosser dorfrundgang: Bassersdorf – Bassersdorf (`grosser-dorfrundgang-bassersdorf-bassersdorf-r16718135`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 5.43 |
| Hinterbalm-Cavardirashütte (`hinterbalm-cavardirashutte-r187027`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 4.63 |
| Fuchslochweg: Menzberg – Menzberg (`fuchslochweg-menzberg-menzberg-r13283775`) | relation | 1 Zickzack-Abschnitte abseits des Netzes | 2.87 |
