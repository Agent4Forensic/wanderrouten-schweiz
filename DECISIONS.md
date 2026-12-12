# Entscheidungen und Annahmen

Format: Datum · Entscheidung · Begründung. Offene Annahmen sind als **Annahme** markiert.

## Phase 1 (2026-12-12)

1. **Frontend: Vite + TypeScript ohne Framework.** Der Funktionsumfang (Liste, Filter, Karte, Profil) ist mit
   schlanken Modulen gut beherrschbar; kein Framework-Overhead, einfacher statischer Build.
2. **Karte: MapLibre GL JS 6** statt Leaflet. Gründe: gewünschte **3D-Ansicht** (Terrain + Neigung),
   späterer Offline-Modus mit PMTiles/Vektorstil (Phase 6), GPU-Rendering vieler Tracks.
   MapLibre 6 liefert den Web-Worker als eigenes ES-Modul; er wird über `?worker&url` von Vite gebündelt
   (`src/map/createMap.ts`).
3. **Basiskarten:** swisstopo-WMTS in EPSG:3857 — Landeskarte farbig (`ch.swisstopo.pixelkarte-farbe`),
   Luftbild (`ch.swisstopo.swissimage`), Overlay Wanderwege (`ch.swisstopo.swisstlm3d-wanderwege`).
   Die Quellen sind auf die swisstopo-Abdeckung begrenzt (`bounds`), weil Kacheln ausserhalb HTTP 400 liefern
   (fiel bei geneigter 3D-Ansicht auf).
4. **3D-Relief:** Terrain-RGB aus den AWS-Open-Data „Terrain Tiles“ (Terrarium-Kodierung), ohne API-Schlüssel.
   swisstopo bietet kein Terrain-RGB für MapLibre an (nur Quantized Mesh für Cesium). Das Relief dient nur der
   Darstellung; **Höhenwerte für Kennzahlen kommen ausschliesslich aus der swisstopo-Profil-API** (Phase 3).
   Standard: 2D, 3D per Schalter (Überhöhung 1.3, Neigung 60°).
5. **Keine Webfonts, kein CDN.** Systemschriften; alle JS/CSS lokal gebündelt. Einzige externe Anfragen sind
   die Kartenkacheln (Leitplanke „kein Tracking“).
6. **Design-Tokens** in `src/styles/tokens.css` (Primitive → Semantik), Hell/Dunkel über
   `prefers-color-scheme`, Bewegung aus bei `prefers-reduced-motion`, Bedienelemente ≥ 44 px.
   Akzent Signalorange `#C2410C` (Kontrast auf Weiss ≥ 4.5:1), Links/Fokus Petrol `#0E7490`.
   SAC-Farben angelehnt an die Schweizer Wegmarkierung (gelb / weiss-rot-weiss / weiss-blau-weiss).
   Der automatische Vorschlag des Design-Skills (Storytelling-Layout, verspielte Schrift) passte nicht zu einer
   kartenzentrierten Arbeitsoberfläche und wurde nur in der Farbidee (Orange + Kartentürkis) übernommen.
7. **Layout:** Desktop Liste links (340–420 px) und Karte rechts; ≤ 800 px Karte oben (55 dvh), Liste darunter.
8. **Wanderwege-Overlay** standardmässig an, mit zoomabhängiger Deckkraft (0.45 bei z7 → 0.9 bei z11), damit die
   Übersicht lesbar bleibt.
9. **Python-Pipeline** in `.venv` (nicht versioniert); Abhängigkeiten `requirements.txt`, Lint mit ruff.
10. **Git:** lokales Repo; Push auf GitHub erst bei Meilensteinen.

## Nach Phase 1 (2026-12-12, Entscheid Jan)

11. **Release als Desktop-App mit Tauri 2** für macOS (`.dmg`, Universal: Apple Silicon + Intel) und Windows
    (`.msi`/`.exe`). Gebaut über GitHub Actions auf `macos-latest` und `windows-latest`, veröffentlicht als
    GitHub-Release (Push erst zu diesem Meilenstein). Die App bündelt Frontend und Daten; nur die Kartenkacheln
    kommen aus dem Netz (mit Phase 6 auch offline). **Annahme:** zunächst unsigniert. Beim ersten Start
    erscheint dann eine Warnung von Gatekeeper (Mac) bzw. SmartScreen (Windows). Signieren ist später möglich,
    braucht aber einen Apple-Developer-Account bzw. ein Code-Signing-Zertifikat.
    Folge für das Frontend: keine Annahmen über `http://localhost`; Daten relativ laden, `localStorage`
    bleibt in der App-Webview erhalten. MapLibre läuft in WKWebView (Mac) und WebView2 (Windows).
12. **Zusatzfunktionen in Phase 4/5 eingeplant:** eigene Sterne-Bewertung, Status „erledigt“ (mit Datum) und
    „will ich noch“, beides lokal gespeichert mit JSON-Export/-Import. Je Route Links auf offizielle Seiten
    (SchweizMobil, map.geo.admin.ch). Hütten und Restaurants entlang des Tracks aus OSM (Overpass, ODbL), in der
    Pipeline vorberechnet. Keine fremden Fotos oder Bewertungen übernommen (Scraping ausgeschlossen), nur Links.

## Phasenplan (ergänzt)

| Phase | Inhalt |
|---|---|
| 1 | Gerüst, Tooling, Karte ✅ |
| 2 | Pipeline: Seed, Overpass, Tracks, Report |
| 3 | Pipeline: Höhenprofil, Distanz, Gehzeit, Abgleich, POIs (Hütten/Restaurants) |
| 4 | Frontend: Funktionsparität Prototyp + Bewertung, Erledigt-/Wunschliste |
| 5 | Frontend: Tracks, Höhenprofil, GPX, Quellenpanel, Vergleich, offizielle Links |
| 6 (optional) | Offline-Modus (PMTiles) |
| 7 | Release: Tauri-App Mac/Windows, CI-Build, GitHub-Release, README/.gitignore final |

## Offene Punkte

- **Prototyp fehlt:** `wanderrouten-schweiz.html` liegt nicht im Projektordner. Die ~30 Seed-Routen,
  Richtwerte für den Abgleich (Phase 2/3) und die Referenz-UI (Phase 4) hängen davon ab.
- GitHub-Repository (Name, öffentlich/privat) für das Release in Phase 7.
