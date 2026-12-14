# Paket E: Atomarer Wechsel (Entwurfsnotizen, Stand 2026-12-14)

Dateien: `src/logic/atomic.ts` (reine Entscheidungen), `src/map/atomic.ts` (MapLibre-Anbindung),
Einbindung `installAtomic(map)` in `src/map/createMap.ts`, Tests `tests/atomic.test.ts` (10 grün).

## Wortlaut für DECISIONS

**Atomarer Ansichtswechsel (Paket E, PLAN-fluessig)**: Programmatische Sprünge der Ansicht (`flyTo`, `easeTo`,
`jumpTo`, `fitBounds` mit Ziel mehr als 1,2 Bildschirmbreiten entfernt oder Zoomsprung über 2,5 Stufen; Suche,
Routenwahl, Home) werden als Schnitt ausgeführt: Ein Standbild der alten Ansicht (Kopie der WebGL-Fläche) liegt
über der Karte, die Kamera springt ohne Flug, und das Bild wird erst entfernt, wenn `areTilesLoaded()` und alle
Quellen (`isSourceLoaded`, damit auch die GeoJSON-Quellen) fertig sind, frühestens nach 120 ms und 2 gezeichneten
Bildern, spätestens nach 1,5 s. Dann Überblenden in 250 ms (bei reduzierter Bewegung sofort). Schwenken,
Zoomen und Drehen von Hand (Ereignis mit `originalEvent`) sowie kleine Bewegungen bleiben unberührt. Bei jedem
Fehler (kein Bild, kein 2D-Kontext, Ausnahme) läuft der Aufruf wie vorher. Aus: `localStorage wr.atomic = "0"`.
Messzeile im Log: `Messung: Ansichtswechsel nach N ms (loaded|timeout)`.

## Entscheidungen (beste Option gewählt)

1. Gedeckte Sprünge fliegen nicht mehr (Dauer 0), sonst wäre ein eingefrorenes Bild während des Flugs zu sehen.
   Der Übergang ist Schnitt plus Überblenden. Alternative: Flug lassen und nur am Ende decken (nicht gewählt).
2. Standbild per `drawImage` im `render`-Ereignis (ohne `preserveDrawingBuffer`, kostet nichts im Normalbetrieb).
   Kommt binnen 250 ms kein Bild, springt die Karte ohne Decke.
3. Eingriff über das Überschreiben der vier Kameramethoden der Karteninstanz (Wiedereintritt geschützt, da
   `fitBounds` intern `flyTo`/`easeTo` ruft). Folge: Der Aufruf eines gedeckten Sprungs wirkt um ein Bild
   verzögert (Kamera ändert sich im nächsten Bild); Rückgabewert ist die Karte. Code, der direkt nach
   `fitBounds` `getCenter()` liest, sähe noch den alten Stand (bisher kein solcher Fall gefunden).
4. Ein zweiter Sprung während einer Decke behält das erste Standbild und startet nur das Warten neu.

## Offen für ENTSCHEIDE-ZUR-PRUEFUNG

- Sichtprüfung in der App fehlt (kein GUI erlaubt): Suche, Routenwahl, Home, Ortswechsel in 3D. Wirkt das
  Überblenden ruhig? Ist 1,5 s als Obergrenze richtig? Schwellen 1,2 Bildschirme / 2,5 Zoomstufen passend?
- Flug erhalten statt Schnitt (Entscheidung 1)? Hängt an Jans Gefühl.
- Das Standbild deckt auch HTML-Marker nicht (nur die Karten-Fläche); Marker springen sofort. Prüfen.
- Messen: Ruckel-Log vorher/nachher bei Sprüngen (Paket G).
- Zusammenspiel mit `sphere.ts` (Welt im Speicher): die Quelle `sphere` wird bei `viewComplete` mitgezählt;
  falls sie dauernd lädt, greift nur das Zeitlimit (Log `timeout` beobachten).
