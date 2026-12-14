# Plan: Karte flüssig, wie ein Spiel (Jan, 2026-12-14)

Frage Jan: Warum ruckelt die Karte und laden Layer nach und nach? Wie geht es maximal smooth ohne Nachladen
(Spieleindustrie: vorberechnen, nur Sichtbares, Vektor)? Entscheid: **A und B sofort, Rest sinnvoll danach.**

## Befund

- Ursache (DECISIONS Nr. 105, Messung WebKit): Der Hauptthread des Webviews übernimmt jede Kachel (Dekodieren,
  Hochladen, Schattieren). Chromium mit derselben GPU: ≤ 1 % Bilder > 33 ms.
- Layer kommen nacheinander, weil jede Quelle (Karte, Relief, Höhen, Raster, ≈ 25 GeoJSON) einzeln lädt und
  nichts den Wechsel bündelt.
- `tiles.mbtiles` ist nur ein Zwischenspeicher fremder Kacheln, nichts ist verknüpft oder vorgebacken. Die
  Hangschattierung wird bei jedem Start im Webview aus 30-m-Höhen gerechnet.
- Vektor sind Basiskarte und Relief schon. Raster sind Höhen, swisstopo-Raster, Ebenen; GeoJSON ist Laufzeitarbeit.

## Regeln

- Höhenlinien, Wege, Fels, Geröll und der Aufbau der Berge müssen deutlich bleiben (Jan). Höhenlinien, Fels,
  Geröll, Wege bleiben die swisstopo-Vektorebenen; gebacken wird die Schattierung.
- Externe Server nie überlasten: ≤ 2 Anfragen/s gesamt, STAC 1/s, Rückzug bei 429/5xx, Abbruch nach 6 Fehlern.
- Rechenlast: ein schwerer Lauf, `claude.slice`, `nice`, Zeitlimit. Push nur bei Meilenstein.

## Pakete und Stand

Zeitbudget: Der erste Lauf endete 17:00; danach auf Wunsch Jans weiter bis alle Blöcke vorliegen (≈ 8 h, leichte Last: `nice`, 2 Anfragen/s).

| Nr. | Paket | Tokens (Schätzung) | Stand |
|---|---|---|---|
| A | Werkzeug (rasterio im venv, Messbasis) | 60k | **erledigt** (Messung je Quelle im Ruckel-Log noch offen) |
| B1 | Pipeline `pipeline/shade_tiles.py` (2 m, Zoom 12–15, 512 px, verlustfreies WebP, 24 Alphastufen) | 120k | **erledigt**, 5 Tests grün |
| B2 | Rust `src-tauri/src/shade.rs` (Datei lesen, `wrtile://…/shade/z/x/y.webp`, `shade_status`) | 40k | **erledigt**, 3 Tests grün |
| B3 | Kartenanbindung `src/map/shade.ts` (Rasterlayer statt `hillshade`, nur mit Datei) | 30k | **erledigt**, tsc/eslint sauber; **nicht in der App geprüft** |
| B4 | Vollauf Schweiz (1097 Blöcke, **rund 10 h** wegen der Bremse von 2 Anfragen/s, fortsetzbar) | 30k | **läuft** (Jan 16:40: bis zum Ende weiterbauen, `data/world/chain.sh`, Log `build2.log`); Reihenfolge ab Berner Oberland nach aussen |
| B5 | Stufen 5–11 (`--coarse 5`) aus den gespeicherten Höhen | 20k | wird am Ende von `chain.sh` automatisch gebaut |
| B6 | Datei in den App-Ordner, Sichtprüfung in der App, Vorher/Nachher | 40k | offen |
| C | Eigene Daten zu einem Vektorsatz: `pipeline/overlay_tiles.py` → `overlay.mbtiles` (26 MB, 23'138 Kacheln, Zoom 0–14) | 250k | **Pipeline erledigt** (7 Tests); Client `src/map/overlay.ts` umgestellt für Pisten, Skigebiete, Skitouren (5 Tests); Hütten, Haltestellen, Lifts, Gipfelwege, Routen-Übersicht **offen** (Sichtprüfung nötig, siehe `docs/fluessig-C.md`) |
| D | Pakete: Rust `tilefile.rs` (gemeinsam für `shade.mbtiles`, `overlay.mbtiles`), `overlay.rs`, Befehl `overlay_status` | 70k | **Rust erledigt** (14 Tests grün); Download, Prüfsumme, Version **offen** |
| E | Atomarer Wechsel: `src/logic/atomic.ts`, `src/map/atomic.ts` (Standbild bis alle Quellen geladen, 120 ms–1,5 s, dann 250 ms überblenden) | 80k | **erledigt** (10 Tests); Sichtprüfung offen; Entscheid: Flug entfällt bei Sprüngen (`docs/fluessig-E.md`) |
| F | Horizont-Culling und Detailstufen in der Ferne | 90k | offen |
| G | Messung vorher/nachher, Doku (DECISIONS, ENTSCHEIDE-ZUR-PRUEFUNG) | 60k | offen |
| H | Engine oder Chromium (nur wenn A–G nicht reichen) | 300–500k | offen, Entscheid nach G |

H1 = Webview auf Chromium (CEF/Electron), Rust-Kern bleibt. H2 = eigene wgpu-Karte (Höhenfeld mit Detailstufen,
vorgebackene Texturen). H2 ist praktisch eine neue Karte.

## Entscheidungen zur Prüfung

1. Licht der gebackenen Schattierung fest aus Nordwest. Der Sonnenstand nach Monat im realistischen 3D-Modus
   wirkt darauf nicht mehr. Akzeptabel?
2. Zoom 15 mit 512 px (1,6 m/Pixel) macht rund 80 % der Datei. Geschätzt 4–5 GB insgesamt; ohne Zoom 15 etwa 1 GB.
3. Standard-Auslieferung: Zoom 5–14 im Basispaket, Zoom 15 als Zusatz? Offen bis D.

## Prüfung (Jan)

- Eiger, Matterhorn, Säntis: Grate, Rinnen, Wände gut lesbar? Keine Blockkanten, kein Banding?
- Gleiche Fahrt wie in Nr. 113 (Simulator, Schwenken in 3D, Zoomen) vor und nach dem Umbau: Anteil Bilder > 33 ms.

## Aufbau und Befehle

```
.venv/bin/python -m pipeline.shade_tiles --all --rate 2 --center 8.1,46.6 --max-minutes 95 \
    --out data/world/shade.mbtiles          # fortsetzbar (Tabelle units)
.venv/bin/python -m pipeline.shade_tiles --coarse 5 --out data/world/shade.mbtiles   # Stufen 5–11
WR_SHADE_FILE=$PWD/data/world/shade.mbtiles   # Datei für die Desktop-App ohne Kopieren
```

Daten (nicht im Git): `data/world/` (Kacheln, `dem12/` Höhen je Block), `pipeline/cache/alti-world/` (nur zwei
Blöcke Quelldaten gleichzeitig).
