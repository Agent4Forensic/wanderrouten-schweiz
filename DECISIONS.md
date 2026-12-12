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

## Offene Punkte

- **Prototyp fehlt:** `wanderrouten-schweiz.html` liegt nicht im Projektordner. Die ~30 Seed-Routen,
  Richtwerte für den Abgleich (Phase 2/3) und die Referenz-UI (Phase 4) hängen davon ab.
- **Wünsche aus der Beschreibung, die über den Auftrag hinausgehen** (eigene Bewertung, „schon gemacht“-Liste,
  Links auf offizielle Routenseiten mit Fotos/Hütten/Restaurants): Vorschlag siehe Phasenbericht, noch nicht
  entschieden.
