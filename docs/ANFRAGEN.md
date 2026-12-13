# Anfragen an Datenanbieter

Hier stehen Anfragen an Datenanbieter und ihre Antworten. **Regel (Jan, 13.12.2026):** Sobald eine Antwort vorliegt,
wird sie hier wörtlich (oder als genaue Zusammenfassung mit Datum) eingetragen, und die App richtet sich nach ihr.
Solange keine Antwort vorliegt, gilt der jeweilige Entscheid in `docs/ENTSCHEIDE-ZUR-PRUEFUNG.md`.

## swisstopo / BGDI: Vektorkacheln offline (Entscheid Nr. 43)

- **Gesendet:** 13.12.2026 an info@geo.admin.ch, Betreff „Anfrage: Vektorkacheln Basiskarte und Relief für
  Offline-Nutzung in privater Wander-App“ (Gmail-Thread `1a26df5f7cc31042`).
- **Gefragt:**
  1. Ist Vorladen und lokales Speichern über den Kacheldienst zulässig (Übersicht bis Zoom 12 ≈ 3'400 Kacheln,
     auf Wunsch Zoom 13–14 entlang der Routen, ≤ 4 Kacheln/s, 2 Verbindungen), und mit welcher Höchstrate?
  2. Oder stattdessen die MBTiles-Datei „Vektorielle Kartenbasis (Vector Tileset)“ von opendata.swiss? Gibt es sie
     auch für `ch.swisstopo.relief.vt`, und hat sie dieselben Zoomstufen wie der Dienst?
  3. Wie oft wird die MBTiles-Datei aktualisiert, gibt es eine feste Adresse für die neueste Version?
  4. Vorgaben zum User-Agent oder zur Kennzeichnung?
- **Antwort:** noch keine.
- **Umsetzen nach Antwort:** Tempo und Umfang in `crates/wr-net/src/pack.rs` (`PackRun::default`, `base_options`)
  bzw. Bezug aus MBTiles (Plan Phase 4) anpassen; Entscheid Nr. 43 in `docs/ENTSCHEIDE-ZUR-PRUEFUNG.md` nachführen.
- **Hinweis aus der Recherche:** Auf opendata.swiss gibt es die Basiskarte als MBTiles zum Herunterladen
  (https://opendata.swiss/en/dataset/vektorielle-kartenbasis-vector-tileset). Das wäre der in den BGDI-Bedingungen
  vorgesehene Weg für Offline-Nutzung.
