# Prüfliste für Jan (Desktop-App)

Einmal in Ruhe durchklicken, etwa 30 Minuten. Was nicht passt, kurz notieren (Nummer + Satz).

1. **Zoomen:** Zoom 10 → 16 → 10 in 2D und 3D, auch in neuem Gebiet. Sieht man Nachladen oder harte Wechsel?
2. **Route ansehen:** Eine Route wählen. Stimmen Verlauf, Höhenprofil, Gehzeit, Auf-/Abstieg, Grat-Anteil?
3. **GPX:** GPX einer Katalog- und einer eigenen Route herunterladen und in einer Wander-App öffnen.
4. **Planer:** Eigene Route mit Start, Ziel, Zwischenpunkt und einer Bahn; auch langes Drücken (Touch).
5. **Gipfel:** Gipfelkreuz anklicken, Rundblick, „Im Gipfelbuch eintragen“, Gipfelbuch öffnen und zurück;
   nach einem Neustart ist der Eintrag noch da.
6. **Wandersimulator:** „Ablaufen“ und Figur ziehen. Tempo 20× und sofortiger Start passend?
7. **Bahnen und Winter:** Seilbahn anklicken, Pisten, Lawinenbulletin, Hangneigung.
8. **Karte:** Hover, Klickliste, Filter, Legende im Dunkelmodus.
9. **Speicher:** Nach einer Stunde Nutzung läuft die App noch flüssig?
10. **Ruckeln vorher/nachher (Paket G):** Gleiche Bewegung zweimal: Niesen, Zoom 15.7, Neigung 85°, langsam schwenken.
    Einmal normal, einmal nach `tools/install-world.sh --remove` (Neustart der App), danach `tools/install-world.sh`.
    Die Zeilen `Messung: Ruckeln beim Bewegen …` aus dem Terminal kopieren (Median, p90, „über 50 ms“).
    Bleibt der Median über 30 ms, hilft nur noch Paket H1 (Chromium statt WebKitGTK).

Offene Entscheide stehen in [ENTSCHEIDE-ZUR-PRUEFUNG.md](ENTSCHEIDE-ZUR-PRUEFUNG.md).
