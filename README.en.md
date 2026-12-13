<p align="center">
  <img src="docs/brand/logo-1024.png" alt="Wanderrouten Schweiz logo" width="120" />
</p>

<h1 align="center">Wanderrouten Schweiz</h1>

<p align="center">
  <strong>A tactical map for planning hikes and ski tours in Switzerland.</strong><br />
  3D relief, 998 hiking routes, a route planner, a hiking simulator and a summit log – local, no account, no
  tracking.
</p>

<p align="center">
  <a href="README.md">Deutsch</a> · <strong>English</strong> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/latest"><strong>Download the desktop app</strong></a>
  &nbsp;·&nbsp; macOS · Windows · Linux
</p>

![Overview: Bernese Oberland in 3D with routes, huts and lifts](docs/screenshots/uebersicht.png)

> **A planning aid without warranty.** Walking times, difficulty, season, weather and avalanche information are
> calculations, estimates or third-party data. On site, the signposting and the information from the authorities
> take precedence. Use at your own risk – see the [disclaimer](#disclaimer).

The app itself is in German. This page is a translation of [README.md](README.md); if the two differ, the German
version and [LICENSE.md](LICENSE.md) apply.

## What the app is

Wanderrouten Schweiz shows Switzerland on a single, calm map made for planning tours: relief and terrain in 3D,
the hiking network by category, huts, public transport stops, mountain lifts and, in winter, pistes, ski touring
and snowshoe routes. On top of that come a catalogue of hiking routes with elevation profiles and day planning, a
planner for your own routes, and a simulator that lets you walk a route at eye level before you go. The app runs
as a desktop app (macOS, Windows, Linux) or locally in the browser.

## Features

**Map**

- 3D relief at true scale (no vertical exaggeration); rock, scree, forest, glaciers and contour lines from the
  swisstopo vector data; the landscape follows the season of the selected month.
- Hiking network by category (hiking trail, mountain trail, alpine trail) plus unmarked paths, shown in grades
  and with OpenStreetMap details on click.
- Huts, inns and restaurants, stops with all their lines, mountain lifts with stations and travel time.
- Tactical layers: slopes steeper than 30°, gradient of the paths, SLF avalanche bulletin.
- Winter layers (automatically from December to April): pistes and ski areas, 3,452 ski touring and snowshoe
  routes from swisstopo and the SAC, wildlife rest areas and wildlife reserves.
- Optional 3D trees from National Forest Inventory data (from zoom 14; in the desktop app with the vegetation
  package along all routes).

**Finding routes**

- 998 hiking routes with a track: curated recommendations, routes of the SchweizMobil network and named hiking
  routes from OpenStreetMap.
- Filters for difficulty (SAC scale), length, walking time, ascent, highest point, region, season, highlights
  (panorama, lake, glacier view, waterfall, summit), ridge walks and public transport at the start.
- "Start ab" (start from) a railway station or your own location with a radius, plus a rough rule of thumb
  "by bus and train in 30 min … 3 h" (straight-line distance, not a timetable).

**Viewing a route and planning the day**

- Elevation profile with ridge sections and bands for path type and gradient; walking-time marks on the map.
- Huts, viewpoints, fountains, lifts and car parks along the route.
- Day planner: weather for the coming days along the route, public transport connections there and back or
  driving time, breaks, check against sunset; export as GPX and as a calendar entry.

**Planning your own route**

- Start, destination and waypoints by search or click; sections on foot on the hiking network or by train;
  round trip or same way back; variants by walking time, steepness and connections.
- Unmarked paths can be used but are clearly labelled as such.

**Experiencing and recording**

- Hiking simulator: walk a route automatically at eye level, or drop a figure and walk around.
- Summit crosses: stand on a summit and look around.
- Bookmarks, "Mein Wanderjahr" (my hiking year) and a personal summit log with a ridge line (height and date per
  summit).

**Local and offline**

- Routes, path network, stops, lifts and huts are part of the app. Map tiles and service responses are stored
  locally and read from there first.
- Desktop app: preload an offline map of Switzerland (with a size estimate) and an offline mode with no requests
  to the outside.

![Route view: Hardergrat with walking-time marks, huts and key figures](docs/screenshots/route.png)

## Installation

### Desktop app

The installers are on the [Releases](https://github.com/Agent4Forensic/wanderrouten-schweiz/releases) page. Not
every version contains packages for all systems; if one is missing, use an earlier version or build the app
yourself (see below). The app is not signed, so the operating system asks for confirmation on first launch.

| System                | Install                                                                                                  | Remove                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| macOS                 | Open the `.dmg`, drag the app to "Applications"; first launch: right-click → "Open"                      | Move the app from "Applications" to the Bin          |
| Windows               | `…_x64-setup.exe` (no administrator rights needed) or `.msi`; at SmartScreen: "More info" → "Run anyway" | Settings → Apps → "Wanderrouten Schweiz" → Uninstall |
| Linux (Debian/Ubuntu) | `sudo apt install ./Wanderrouten.Schweiz_<version>_amd64.deb`                                            | `sudo apt remove wanderrouten-schweiz`               |
| Linux (other)         | Make the `.AppImage` executable and run it                                                               | Delete the file                                      |

Uninstalling keeps your own data (bookmarks, hiking year, own routes, stored maps). To remove everything, also
delete the data folder:

- macOS: `~/Library/Application Support/ch.wanderrouten.app` (plus `~/Library/Caches/ch.wanderrouten.app` and
  `~/Library/WebKit/ch.wanderrouten.app`)
- Windows: `%APPDATA%\ch.wanderrouten.app` and `%LOCALAPPDATA%\ch.wanderrouten.app` (the Windows installer offers
  to delete them when uninstalling)
- Linux: `~/.local/share/ch.wanderrouten.app`

To keep your data, export it first under "Meine Daten → Exportieren (JSON)".

### Building the desktop app yourself

Requirements: Node.js 20.19+ or 22.12+, Rust 1.92+ and the
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system.

```bash
npm ci
npm run app:build   # installers in src-tauri/target/release/bundle/
```

### Web version, locally

```bash
npm ci
npm run dev                        # development server, http://localhost:5173
npm run build && npm run preview   # static build in dist/ and local preview
```

`dist/` runs on any static web server. Opening `dist/index.html` directly via `file://` does not work, because
the browser then blocks web workers and `fetch`.

## Privacy

- No app server, no account, no tracking, no advertising, no analytics cookies.
- Bookmarks, hiking year, summit log, own routes, ratings and your home location stay on the device: in the
  browser's local storage, or in an SQLite file in the data folder of the desktop app. Export and import as JSON
  under "Meine Daten".
- Requests to the outside only go to the services in the table below (map tiles, weather, timetable, driving
  time, avalanche bulletin, photos) and, in the desktop app on request, to GitHub for the vegetation package.
  Like any website request, these services see the IP address and the place or map area requested; coordinates
  are rounded where possible. Responses are cached locally.
- Under "Einstellungen" (settings) the desktop app lists all requests to the outside of the last days and offers
  an offline mode.

## Data sources and attribution

The app uses open data. The terms of each provider apply; the full list with datasets, licences and retrieval
dates is in [DATA_SOURCES.md](DATA_SOURCES.md).

| Source                                            | Used for                                                                                                                      | Licence / attribution                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Federal Office of Topography swisstopo            | Base map and relief (vector tiles), swissTLM3D, swissNAMES3D, swissALTI3D/DHM25, SWISSIMAGE, slope classes, swissBOUNDARIES3D | Open government data (OGD), "© swisstopo"                                                                                       |
| swisstopo and SAC                                 | Ski touring and snowshoe routes                                                                                               | Opendata BY, "© swisstopo, SAC"                                                                                                 |
| OpenStreetMap (extract by Geofabrik)              | Routes, paths, huts and restaurants, lifts, pistes, car parks, summits                                                        | ODbL 1.0, "© OpenStreetMap contributors"; derived data in `data/` also ODbL                                                     |
| Mapzen Terrain Tiles (AWS Open Data)              | Elevation model for the 3D relief                                                                                             | per the [Tilezen attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), "Relief: Mapzen Terrain Tiles" |
| National Forest Inventory NFI (FOEN/WSL)          | Forest mixture and vegetation height for the 3D trees                                                                         | opendata.swiss, source required, "Bäume: LFI (BAFU/WSL)"                                                                        |
| Cantons and FOEN                                  | Wildlife rest areas and wildlife reserves (map layer)                                                                         | "Kt. [BAFU]" or "BAFU"                                                                                                          |
| opentransportdata.swiss                           | Stops and lines (GTFS timetable)                                                                                              | opentransportdata.swiss terms of use, source named                                                                              |
| Federal Office of Transport FOT                   | Public transport stops (matching of the lifts)                                                                                | "öV-Haltestellen Bundesamt für Verkehr BAV"                                                                                     |
| transport.opendata.ch                             | Connections and departures                                                                                                    | "Fahrplan: transport.opendata.ch"                                                                                               |
| Open-Meteo (MeteoSwiss models)                    | Weather along the route                                                                                                       | CC BY 4.0, "Weather data by Open-Meteo.com"                                                                                     |
| WSL Institute for Snow and Avalanche Research SLF | Avalanche bulletin as a map layer                                                                                             | CC BY 4.0, source with link to slf.ch                                                                                           |
| OSRM on the FOSSGIS e.V. server                   | Driving time                                                                                                                  | "OSRM/FOSSGIS, data © OpenStreetMap contributors"                                                                               |
| Wikimedia Commons, Wikidata                       | Photos of routes and summits                                                                                                  | each photo under its own licence (CC0, public domain, CC BY, CC BY-SA) with author; Wikidata CC0                                |

Walking times follow the hiking time formula published by SchweizMobil and Swiss Hiking Trails (Schweizer
Wanderwege), with coefficients taken from the geoadmin/web-mapviewer code (BSD-3-Clause). The licences of the
bundled software libraries are listed in the app under "Über diese App".

**Independence:** Wanderrouten Schweiz is an independent, private project. It is not affiliated with swisstopo,
SchweizMobil, Swiss Hiking Trails, the SAC, SBB, the SLF, MeteoSwiss, OpenStreetMap or any other body named
here; none of them has reviewed or endorsed the app. Their names appear only as source attributions.

## Disclaimer

Wanderrouten Schweiz is a planning aid provided without warranty. It does not replace your own judgement before
and during a tour, nor information from authorities and expert bodies.

- **Calculated or estimated:** walking time, ascent and descent, difficulty, season, family suitability, ridge
  share, surface, breaks, travel times and the 3D view are approximations based on rules of thumb and models,
  not measurements.
- **Third-party data:** paths, huts, lifts, timetables, opening hours, weather, avalanche bulletin and photos come
  from third parties. They may be wrong, incomplete or out of date, and the app shows them in simplified form.
- **On site:** the signposting in the terrain, closures and instructions from the authorities, the rules in
  wildlife rest areas and the current information from the original sources apply – in particular the avalanche
  bulletin of the [SLF](https://www.slf.ch/), the warnings of [MeteoSwiss](https://www.meteoswiss.admin.ch/) and
  the timetables of the transport companies.

Before every tour, check for yourself: trail conditions, weather, avalanche danger, timetable, equipment and your
own abilities. Use is at your own risk and responsibility. To the extent permitted by law, all liability is
excluded; [LICENSE.md](LICENSE.md), section 4, applies.

## Status

Version 0.7.0, work in progress. Open items and known limitations are in [TODO.md](TODO.md), decisions and
assumptions in [DECISIONS.md](DECISIONS.md) (both in German).

## Development

Vite and TypeScript without a framework, MapLibre GL JS for the map, Tauri 2 with a Rust core (own SQLite
databases, network module with cache-first) for the desktop app, and a Python pipeline that produces the data in
`data/`. Checks run locally with `npx tsc --noEmit`, `npm test` (Vitest, 744 tests), `npm run lint` (ESLint and
Prettier), `.venv/bin/pytest` (283 tests), `cargo test` and `cargo clippy`.

Structure, commands and pipeline (in German): [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md).

## Licence

© 2026 Jan (GitHub: Agent4Forensic). All rights reserved. A private, non-commercial project: viewing it and using
the app privately are permitted; anything else requires permission. Third-party data and libraries keep their
own licences. Only the terms in [LICENSE.md](LICENSE.md) (German) are binding.
