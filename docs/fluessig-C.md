# Paket C: Eigene Daten zu einem Kachelsatz (Stand 2026-12-14)

Ziel: statt rund 25 GeoJSON-Quellen, die der Webview zur Laufzeit auf dem Hauptthread in Kacheln schneidet, ein
vorgebauter Vektorsatz `data/world/overlay.mbtiles` (MVT, Zoom 0–14, je Thema eine Ebene), den die Karte wie eine
Quelle lädt.

## Gebaut

- `pipeline/overlay_tiles.py` (reines Python: shapely + mapbox-vector-tile im venv; tippecanoe ist nicht
  installiert und wäre ein Bau ohne Not). Befehl:
  `.venv/bin/python -m pipeline.overlay_tiles --out data/world/overlay.mbtiles` (Lauf rund 30 s, eine CPU).
- `pipeline/tests/test_overlay_tiles.py` (7 Tests, grün; ruff sauber).
- `src/map/overlay.ts` (+ `tests/overlay.test.ts`, 5 Tests): Quelle `overlay`, Protokoll `wroverlay`,
  `viaOverlay(layerSpec)`, `useOverlay(map)` (fragt `overlay_status`; fehlt der Befehl oder die Datei: `false`,
  alles bleibt wie bisher).
- Angebunden (schaltbar, Rückfall GeoJSON): in `src/map/ski.ts` Pisten, Skigebiete, benannte Pisten, Skitouren.
- Erzeugte Datei: `data/world/overlay.mbtiles`, **26,2 MB**, 23 138 Kacheln (Zoom 14: 16 248 Kacheln, 7,1 MB;
  grösste Kachel 272 KB bei Zoom 8). Liegt unter `data/world/` (gitignored).
- Hinweis: `tsc`, `eslint`, `prettier`, `vitest` (neue Datei) sauber.

## 1. Inventar der GeoJSON-Quellen

| Quelle (Datei im Code) | Daten | Geometrie | Eigenschaften (von Ebenen/Filtern/Klicks gebraucht) | Zoom | Einstufung |
|---|---|---|---|---|---|
| `routes` (layers.ts), promoteId `i` | overview-coarse/-fine.geojson | Linie | `i c g w k`; feature-state `h` (Filter) und `hover` | 0+ | statisch, im Satz (`routes`), **Client nicht umgestellt** (s. u.) |
| `lifts` (lifts.ts) | lifts.json `geo` | Linie | `id k tun h py ms`; Filter `k` (Ski/Nicht-Ski), `tun`, `id` (Hervorhebung) | 8+ (Linien ab 10) | statisch, im Satz (`lifts`; `py` als Anzahl, `h`/`ms` ausgelassen) |
| `lift-points` | aus lifts.json (Stationen `st`, Masten `py`) | Punkt | `t id si n ski` | 11+/13+ | statisch, im Satz (`lift_points`) |
| `huts` (huts.ts) | huts.json | Punkt | `i c g n`, dazu **dynamisch** `x` (geschlossen am gewählten Tag), `r` (auf gewählter Route) | 9–13 je Gruppe | im Satz (`huts`, nur `i c g n`), **Client nicht umgestellt** (Icon hängt von `x`) |
| `huts-building` (BLDG_SRC) | zur Laufzeit | Fläche | `h b c` | 16+ | dynamisch, bleibt GeoJSON |
| `pt-stops` (stops.ts) | stops.json | Punkt | `i m big n`; Filter `i` (Ring um Routenenden) | 9 (gross), 12 (klein) | im Satz (`stops`), **Client nicht umgestellt** |
| `ski-areas`, `ski-pistes`, `ski-pistes-named` (ski.ts) | ski-pistes.json | Fläche/Linie | `id n` / `id d` / `id d label` | 8+ | im Satz (`ski_areas`, `ski_pistes` mit `label`), **Client umgestellt** |
| `ski-tours` (ski.ts) | ski-tours.json `geo` | Linie | `k` (s/b/w), `r` (",12,34," für Hervorhebung) | 8+ | im Satz (`ski_tours`), **Client umgestellt** |
| `summitways` (summitways.ts) | summitpaths.json | Punkt | `i icon ele` (`id` = Index) | 10+ | im Satz (`summitways`), **Client nicht umgestellt** |
| `start-area`, `hover-start`, `sel-track`, `sel-pois`, `profile-cursor`, `sel-marks`, `route-starts` (Cluster) | Laufzeit | – | – | – | dynamisch, bleiben GeoJSON |
| `ownroute/*`, `weathermap`, `avalanche` (EMPTY, gefüllt), `trailslope`, `wayengine` (Worker), `gipfelbuch/minimap`, `basemap mask`, `lookaround` | Laufzeit/Planer | – | – | – | dynamisch, bleiben GeoJSON |
| `tracks/<id>.geojson` | gewählte Route, bei Auswahl geladen | Linie | – | – | nicht im Satz (einzeln nachgeladen, nicht Teil der Übersicht) |
| `trailgraph/`, `wayclass/`, `veg/` | Planer/Vegetation | – | – | – | nicht Karte-GeoJSON, nicht im Satz |

Höhenlinien, Fels und Geröll kommen weiter aus swisstopo (Vektorebenen), nicht nachgebaut.

## 2. Aufbau des Satzes

- Ebenen (`source-layer`): `routes`, `lifts`, `lift_points`, `ski_pistes`, `ski_areas`, `ski_tours`, `huts`,
  `stops`, `summitways`. Eigenschaften wie in der Tabelle; Namen und Typen unverändert, damit Ebenen, Filter und
  Klicks (`queryRenderedFeatures`) ohne Änderung weiterlaufen.
- Kachelgeometrie: Extent 4096, Puffer 64, Web Mercator, TMS-Zeilen in der Datei (wie `shade_tiles.py`), gzip
  je Kachel, Metadaten `format=pbf`, `json.vector_layers`, `maxzoom=14`.
- Vereinfachung pro Zoom: `shapely.simplify` mit 2 Einheiten (unter einem Pixel einer 512-px-Kachel);
  **Linien werden nie fallengelassen**, nur vereinfacht. Wege/Routen bleiben auf allen Zoomstufen vollständig
  (Test `test_route_survives_every_zoom_and_clips`). Punkte werden nur über ihren Mindestzoom gelichtet
  (Hütten nach Gruppe 9/10/11/12, Haltestellen gross ab 9, klein ab 12, Masten ab 13).
- Ab Zoom 15 (Überzoom): MapLibre skaliert die Zoom-14-Kachel. Linien sind bei 4096 Einheiten und Zoom 14 ≈ 0,6 m
  genau genug; Symbole sind Punkte.

## 3. Client-Umstellung

Muster (analog `shade.ts`): `useOverlay(map)` fragt einmal `overlay_status`; ist die Datei da, wird eine
Vektorquelle `overlay` (`wroverlay://{z}/{x}/{y}`) angelegt. Jede Ebene wird mit `viaOverlay(spec)` auf
`source: "overlay"` + `source-layer` umgestellt (Paint, Layout, Filter bleiben; bei der Teilmenge „benannte Pisten“
kommt `["has","label"]` dazu). Das Protokoll holt `wrtile://…/overlay/z/x/y.pbf`, 404 = leere Kachel, gzip wird
bei Bedarf im Client entpackt (`DecompressionStream`), falls Rust es nicht schon getan hat.

Umgesetzt: Pisten, Skigebiete, Skitouren (`src/map/ski.ts`). Die Datensätze (`ski-pistes.json`,
`ski-tours.json`) werden weiter geladen: sie liefern die Sachdaten (Name, Höhe, Länge) für Klick-Fenster; gespart
wird nur das Schneiden der Geometrie.

Nicht umgestellt, mit Begründung und Weg:

- **Lifts/Lift-Punkte** (`lifts.ts`): sehr risikoarm (nur `id`/`k`/`tun`), aber Hervorhebung per `id`-Filter und
  `liftHitAt` nutzen `queryRenderedFeatures` mit Eigenschaften `py`/`h`, die ich verkleinert habe; vor der
  Umstellung prüfen, ob Klick-Code `py` als Liste braucht. Nächster Kandidat.
- **Hütten**: Symbolwahl hängt am Tageszustand `x` und an `r` (auf der Route). `icon-image` kennt kein
  `feature-state`. Weg: zwei Ebenen je Gruppe (offen/geschlossen) mit Filter über eine ID-Liste
  (`["in",["get","i"],["literal",[…]]]`, wie `pt-stops-hl`); Filter-Neusetzen bei Tageswechsel ist billig.
- **Haltestellen**: Ebenen `pt-stops-hl` filtert nach `i`; geht direkt, wenn `hitAt` weiter `Number(f.properties.i)`
  liest. Mit Hütten zusammen umstellen.
- **Routen-Übersicht** (`routes`): `promoteId: "i"` und feature-state `h`/`hover` funktionieren bei
  Vektorquellen auch (`promoteId` an der Quelle; `setFeatureState({source, sourceLayer:"routes", id})`), aber
  `layers.ts` setzt den Zustand ohne `sourceLayer`, und coarse/fine werden dort per `setData` getauscht. Der Satz
  enthält die feine Fassung, vereinfacht je Zoom. Umstellung berührt Hover, Filter und Auswahl, deshalb erst mit
  Sichtprüfung in der App.
- **Gipfelwege** (`summitways.ts`): einfache Punktebene, `id` = Index; geht wie Stops. Zeilen mit Status
  `keiner` sind nicht im Satz (wie bisher kein Symbol).

## 4. Aufgabe für Jan/Rust: Verallgemeinerung auf mehrere Dateien

`src-tauri/src/shade.rs` ist für eine Datei (`shade.mbtiles`, `shade/z/x/y.webp`) gebaut. Gebraucht:

1. Gemeinsames Modul (z. B. `tilefile.rs`) mit `TileFile { conn, status }`, `open(dir, name, env_var)`,
   `get(z, x, y)` (unverändert: XYZ -> TMS), `status()`; `ShadeState` und `OverlayState` sind dann dünne Hüllen.
   `AppState` bekommt `overlay: OverlayState` (Datei `overlay.mbtiles`, Umgebungsvariable `WR_OVERLAY_FILE`).
2. `serve()` um Präfix `overlay/` und Endung `.pbf` erweitern. Antwort: Inhaltstyp
   `application/x-protobuf`, **Kachelinhalt in der Datei ist gzip**. Entweder mit Header
   `Content-Encoding: gzip` ausliefern (dann entpackt der Webview) oder in Rust entpacken (`flate2`); der Client
   erkennt beides (Magic `1f 8b`). Leere Kachel: 404, der Client macht daraus eine leere Kachel.
3. Befehl `overlay_status` -> `{ ready, minZoom, maxZoom }` (aus `metadata`, `ready` nur wenn Tabelle `tiles`
   lesbar), registrieren neben `shade_status` in `lib.rs`.
4. Tests: `parse_path` für `overlay/z/x/y.pbf`, `get` mit Mini-Datei (Muster aus `shade.rs`), fehlende Datei = `ready: false`.
5. Auslieferung (Paket D): Datei ist klein (26 MB), kann im Basispaket liegen; Version in `metadata.version`.

Ohne diese Aufgabe fällt `useOverlay` auf GeoJSON zurück (der Befehl `overlay_status` existiert dann nicht), die
Umstellung ist also gefahrlos mitgeliefert.

## 5. Notizen für DECISIONS (Wortlaut-Vorschlag)

> **Nr. 1xx Eigene Daten als vorgebauter Vektorsatz (Fluessig-Paket C).** Hütten, Haltestellen, Bahnen/Seile,
> Pisten, Skitouren, Wegübersicht und Gipfelwege sind in `data/world/overlay.mbtiles` (MVT, Zoom 0–14, 26 MB,
> reines Python: `pipeline/overlay_tiles.py`) vorgeschnitten, statt zur Laufzeit im Webview als GeoJSON. Linien
> werden pro Zoom nur vereinfacht, nie entfernt; Höhenlinien, Fels und Geröll bleiben swisstopo. Dynamisches
> (gewählte Route, Hover, eigene Route, Wetter, Rundblick, Hüttentageszustand) bleibt GeoJSON. Der Client nutzt
> den Satz nur, wenn die App `overlay_status` kennt und die Datei da ist (`src/map/overlay.ts`); sonst GeoJSON wie
> bisher. Umgestellt: Pisten, Skigebiete, Skitouren. Nach Rust-Verallgemeinerung folgen Lifts, Hütten,
> Haltestellen, Gipfelwege, Routen-Übersicht.

## 6. Offene Punkte für ENTSCHEIDE-ZUR-PRÜFUNG

1. Rust-Verallgemeinerung (Abschnitt 4) steht aus; bis dahin ist der Satz in der App wirkungslos.
2. Sichtprüfung in der App nach Rust: Pisten/Skitouren vorher/nachher (Farben, Linienenden an Kachelrändern,
   Hervorhebung `ski-tour-hl`, Klick auf Piste/Tour, Label der benannten Pisten).
3. Hütten: Tageszustand über zwei Ebenen mit ID-Filter statt Icon-Ausdruck; akzeptabel?
4. Routen-Übersicht: feine Fassung in allen Zoomstufen (vereinfacht); die grobe Datei (`overview-coarse`) entfällt
   dann. Der Satz hat dafür keine eigene Grobfassung.
5. Satz neu bauen nach jedem Lauf von `snap`, `lifts`, `stops`, `ski`, `huts`, `summitpaths` (30 s); in
   `pipeline/build.py` aufnehmen? (nicht angefasst).
6. Aktualität: Der Satz enthält Daten vom Bauzeitpunkt; Änderungen an `data/*.json` ohne Neubau erscheinen im
   Satz nicht, im GeoJSON-Rückfall schon. Prüfsumme/Version in Paket D.

## Nicht geprüft

- Laufzeit in der App (kein Rust-Teil, keine GUI): Darstellung, Klicks, Rückfall sind nur durch Typen, Lint und
  Unit-Tests der reinen Funktionen abgesichert.
- Kachelinhalt gegen tippecanoe-Vergleich oder in MapLibre gerendert: nur per Dekodieren geprüft (Eigenschaften,
  Zahl der Elemente, Koordinaten innerhalb Kachel plus Puffer).
