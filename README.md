<p align="center">
  <img src="docs/brand/logo-1024.png" alt="Logo Wanderrouten Schweiz" width="120" />
</p>

<h1 align="center">Wanderrouten Schweiz</h1>

<p align="center">
  <strong>1'000 Wanderungen auf einer echten 3D-Karte der Schweiz – finden, planen, losgehen.</strong><br />
  Ohne Werbung, ohne Konto, ohne Tracking.
</p>

<p align="center">
  <a href="https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/latest"><strong>⬇ App herunterladen</strong></a>
  &nbsp;·&nbsp; macOS · Windows · Linux
</p>

![Die Schweiz in 3D mit allen Wanderrouten](docs/screenshots/uebersicht.png)

## Was die App kann

- **Berge zum Anfassen** – das ganze Land in 3D, gezeichnet wie eine Karte, mit Seen, Gletschern und Gipfeln.
- **Die richtige Tour in Sekunden** – nach Schwierigkeit, Länge, Höhe, Gehzeit, Saison oder Highlights wie
  Panorama, See, Gletschersicht und Wasserfall filtern. Oder einfach: „Was erreiche ich in 1 Stunde mit Bus
  und Bahn?“
- **Den ganzen Tag geplant** – Wetter für die nächsten 7 Tage, echte Zug- und Busverbindungen hin und zurück,
  Parkplatz am Start, Pausen bei Hütten und Restaurants am Weg.
- **Jedes Detail der Route** – Höhenprofil, Gehzeit-Marken entlang des Wegs, Hütten, Aussichtspunkte,
  Bahnhöfe und Gebäude in 3D.
- **Dein Wanderjahr** – Routen merken, als gelaufen eintragen und sehen, wo du in der Schweiz schon überall
  warst.

![Eine Route mit Höhenprofil, Wetter und Verbindungen](docs/screenshots/route.png)

## Auf harten Fakten

Jeder Weg auf der Karte stammt aus offiziellen und offenen Daten (swisstopo, OpenStreetMap) und wird mit dem
signalisierten Wanderwegnetz abgeglichen. Nichts wird geraten oder von einer KI erfunden. Was geschätzt ist,
steht als Schätzung da, und jede Angabe zeigt ihre Quelle.

Daten: © swisstopo · © OpenStreetMap-Mitwirkende (ODbL) · Wetter: Open-Meteo · Fahrplan:
transport.opendata.ch – Details in [DATA_SOURCES.md](DATA_SOURCES.md).

## Installieren und entfernen

Die Installationsdateien liegen unter [Releases](https://github.com/Agent4Forensic/wanderrouten-schweiz/releases).
Die App ist nicht signiert; das Betriebssystem fragt deshalb beim ersten Start nach.

| System | Installieren | Entfernen |
| --- | --- | --- |
| macOS | `.dmg` öffnen, App in „Programme“ ziehen; erster Start: Rechtsklick → „Öffnen“ | App aus „Programme“ in den Papierkorb ziehen |
| Windows | `…_x64-setup.exe` ausführen (ohne Administratorrechte) oder `.msi` | Einstellungen → Apps → „Wanderrouten Schweiz“ → Deinstallieren |
| Linux (Debian/Ubuntu) | `sudo apt install ./Wanderrouten.Schweiz_<Version>_amd64.deb` | `sudo apt remove wanderrouten-schweiz` |
| Linux (andere) | `.AppImage` ausführbar machen und starten, keine Installation | Datei löschen |

Beim Entfernen bleiben deine eigenen Daten (Merkliste, Wanderjahr, eigene Routen, gespeicherte Karten) erhalten,
damit sie bei einer Neuinstallation wieder da sind. Wer alles löschen will, löscht zusätzlich diesen Ordner:

- macOS: `~/Library/Application Support/ch.wanderrouten.app` (dazu `~/Library/Caches/ch.wanderrouten.app` und
  `~/Library/WebKit/ch.wanderrouten.app`)
- Windows: `%APPDATA%\ch.wanderrouten.app` und `%LOCALAPPDATA%\ch.wanderrouten.app` (der Windows-Installer bietet
  beim Deinstallieren an, sie mitzulöschen)
- Linux: `~/.local/share/ch.wanderrouten.app`

Vorher lassen sich die eigenen Daten unter „Meine Daten → Exportieren (JSON)“ sichern.

## Aktueller Stand

Die App ist in Arbeit. Bekannte Probleme werden gerade bearbeitet und hoffentlich bald behoben, unter anderem:
Ruckeln und Nachladen beim Bewegen der 3D-Karte, nicht jede Bergbahn richtig eingezeichnet, Hütten und Restaurants
auf der Karte noch nicht klar von gewöhnlichen Häusern zu unterscheiden. Offene Punkte stehen in [TODO.md](TODO.md).

## Ohne Gewähr – Nutzung auf eigene Gefahr

Wanderrouten Schweiz ist ein privates, nicht kommerzielles Projekt: ohne Bezahlfunktionen, ohne Werbung, ohne
Verkauf von Daten. Es hilft, mögliche Wanderrouten zu sehen, zu finden und zu
planen – mehr nicht. Für nichts davon gibt es eine Garantie: Routen, Wege, Schwierigkeit, Gehzeit, Höhen,
Fahrplan, Öffnungszeiten, Wetter und alle anderen Angaben können falsch, unvollständig oder veraltet sein.

Wer damit eine Tour plant oder unterwegs ist, tut das auf eigene Gefahr und in eigener Verantwortung. Vor
jeder Tour selbst prüfen: Wegzustand, Wetter, Lawinenlage (SLF), Fahrplan und die eigenen Fähigkeiten. Im
Gelände gilt, was vor Ort signalisiert ist, nicht die Karte.

## Rechte

© 2026 Jan (GitHub: Agent4Forensic). Alle Rechte vorbehalten. Das Projekt gehört Jan; ansehen und die App
privat nutzen ist erlaubt, alles Weitere nur mit seiner Zustimmung. Karten- und Geodaten sowie verwendete
Bibliotheken behalten ihre eigenen Lizenzen. Die vollständigen Bedingungen stehen in [LICENSE.md](LICENSE.md).

---

<sub>Für Entwicklerinnen und Entwickler: [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md) · Entscheidungen:
[DECISIONS.md](DECISIONS.md)</sub>
