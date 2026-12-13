<p align="center">
  <img src="docs/brand/logo-1024.png" alt="Logo Wanderrouten Schweiz" width="120" />
</p>

<h1 align="center">Wanderrouten Schweiz</h1>

<p align="center">
  <strong>Une carte tactique pour planifier randonnées et courses à ski en Suisse.</strong><br />
  Relief 3D, 998 itinéraires de randonnée, planificateur, simulateur de randonnée et livre des sommets – en local,
  sans compte et sans pistage.
</p>

<p align="center">
  <a href="README.md">Deutsch</a> · <a href="README.en.md">English</a> · <strong>Français</strong>
</p>

<p align="center">
  <a href="https://github.com/Agent4Forensic/wanderrouten-schweiz/releases/latest"><strong>Télécharger l’application de bureau</strong></a>
  &nbsp;·&nbsp; macOS · Windows · Linux
</p>

![Vue d’ensemble : l’Oberland bernois en 3D avec itinéraires, cabanes et remontées](docs/screenshots/uebersicht.png)

> **Une aide à la planification, sans garantie.** Les temps de marche, la difficulté, la saison, la météo et les
> informations sur les avalanches sont des calculs, des estimations ou des données de tiers. Sur place, le
> balisage et les indications des autorités font foi. Utilisation à vos propres risques – voir
> l’[exclusion de responsabilité](#exclusion-de-responsabilité).

L’application elle-même est en allemand. Cette page est une traduction de [README.md](README.md) ; en cas de
divergence, la version allemande et [LICENSE.md](LICENSE.md) font foi.

## Qu’est-ce que l’application ?

Wanderrouten Schweiz montre la Suisse sur une seule carte, sobre, pensée pour préparer les courses : relief et
terrain en 3D, réseau de chemins de randonnée par catégorie, cabanes, arrêts des transports publics, remontées
mécaniques et, en hiver, pistes, itinéraires de randonnée à ski et à raquettes. S’y ajoutent un catalogue
d’itinéraires avec profil altimétrique et planification de la journée, un planificateur pour ses propres
itinéraires et un simulateur qui permet de parcourir un itinéraire à hauteur d’yeux avant de partir.
L’application fonctionne comme application de bureau (macOS, Windows, Linux) ou localement dans le navigateur.

## Fonctions

**Carte**

- Relief 3D à l’échelle réelle (sans exagération verticale) ; rochers, éboulis, forêt, glaciers et courbes de
  niveau tirés des données vectorielles de swisstopo ; le paysage suit la saison du mois choisi.
- Réseau de randonnée par catégorie (chemin de randonnée, de montagne, alpin) et sentiers non balisés,
  différenciés et avec les détails d’OpenStreetMap au clic.
- Cabanes, auberges et restaurants, arrêts avec toutes leurs lignes, remontées mécaniques avec stations et durée
  du trajet.
- Couches tactiques : pentes de plus de 30°, déclivité des chemins, bulletin d’avalanches du SLF.
- Couches d’hiver (automatiquement de décembre à avril) : pistes et domaines skiables, 3452 itinéraires de
  randonnée à ski et à raquettes de swisstopo et du CAS, zones de tranquillité et districts francs.
- En option, arbres en 3D d’après l’Inventaire forestier national (dès le zoom 14 ; dans l’application de bureau
  avec le paquet de végétation le long de tous les itinéraires).

**Trouver un itinéraire**

- 998 itinéraires de randonnée avec tracé : recommandations choisies, itinéraires du réseau SchweizMobil et
  itinéraires nommés d’OpenStreetMap.
- Filtres par difficulté (échelle CAS), longueur, temps de marche, montée, point culminant, région, saison,
  points forts (panorama, lac, vue sur un glacier, cascade, sommet), randonnée sur crête et transports publics au
  départ.
- « Start ab » (départ de) une gare ou de sa position avec un rayon, et une règle approximative « en bus et en
  train en 30 min … 3 h » (distance à vol d’oiseau, pas un horaire).

**Consulter un itinéraire et planifier la journée**

- Profil altimétrique avec tronçons de crête et bandes pour le type de chemin et la déclivité ; repères de temps
  de marche sur la carte.
- Cabanes, points de vue, fontaines, remontées et parkings le long de l’itinéraire.
- Planificateur de journée : météo des prochains jours le long de l’itinéraire, correspondances des transports
  publics à l’aller et au retour ou temps de trajet en voiture, pauses, comparaison avec le coucher du soleil ;
  export en GPX et en entrée de calendrier.

**Planifier son propre itinéraire**

- Départ, arrivée et étapes par recherche ou clic ; tronçons à pied sur le réseau de randonnée ou en train ;
  boucle ou retour par le même chemin ; variantes selon le temps de marche, la raideur et la desserte.
- Les sentiers non balisés sont utilisables, mais clairement signalés comme tels.

**Vivre et garder une trace**

- Simulateur de randonnée : parcourir un itinéraire automatiquement à hauteur d’yeux, ou poser un personnage et se
  promener.
- Croix sommitales : se placer sur un sommet et regarder tout autour.
- Liste de favoris, « Mein Wanderjahr » (mon année de randonnée) et un livre des sommets personnel avec une ligne
  de crête (altitude et date par sommet).

**Local et hors ligne**

- Itinéraires, réseau de chemins, arrêts, remontées et cabanes font partie de l’application. Les tuiles de carte
  et les réponses des services sont stockées localement et lues d’abord sur place.
- Application de bureau : précharger une carte hors ligne de la Suisse (avec estimation de la taille) et mode
  hors ligne sans aucune requête vers l’extérieur.

![Vue d’un itinéraire : Hardergrat avec repères de temps de marche, cabanes et chiffres clés](docs/screenshots/route.png)

## Installation

### Application de bureau

Les fichiers d’installation se trouvent sous
[Releases](https://github.com/Agent4Forensic/wanderrouten-schweiz/releases). Toutes les versions ne contiennent
pas de paquets pour tous les systèmes ; s’il en manque un, prenez une version antérieure ou compilez
l’application vous-même (voir plus bas). L’application n’est pas signée ; le système d’exploitation demande donc
une confirmation au premier lancement.

| Système               | Installer                                                                                                                                  | Supprimer                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| macOS                 | Ouvrir le `.dmg`, glisser l’app dans « Applications » ; premier lancement : clic droit → « Ouvrir »                                        | Glisser l’app de « Applications » dans la corbeille                 |
| Windows               | `…_x64-setup.exe` (sans droits d’administrateur) ou `.msi` ; avec SmartScreen : « Informations complémentaires » → « Exécuter quand même » | Paramètres → Applications → « Wanderrouten Schweiz » → Désinstaller |
| Linux (Debian/Ubuntu) | `sudo apt install ./Wanderrouten.Schweiz_<version>_amd64.deb`                                                                              | `sudo apt remove wanderrouten-schweiz`                              |
| Linux (autres)        | Rendre le fichier `.AppImage` exécutable et le lancer                                                                                      | Supprimer le fichier                                                |

La désinstallation conserve vos données (favoris, année de randonnée, itinéraires personnels, cartes
enregistrées). Pour tout effacer, supprimez aussi le dossier de données :

- macOS : `~/Library/Application Support/ch.wanderrouten.app` (ainsi que `~/Library/Caches/ch.wanderrouten.app`
  et `~/Library/WebKit/ch.wanderrouten.app`)
- Windows : `%APPDATA%\ch.wanderrouten.app` et `%LOCALAPPDATA%\ch.wanderrouten.app` (l’installateur Windows
  propose de les supprimer lors de la désinstallation)
- Linux : `~/.local/share/ch.wanderrouten.app`

Pour garder vos données, exportez-les d’abord sous « Meine Daten → Exportieren (JSON) ».

### Compiler l’application de bureau

Prérequis : Node.js 20.19+ ou 22.12+, Rust 1.92+ et les
[prérequis de Tauri](https://v2.tauri.app/start/prerequisites/) pour votre système.

```bash
npm ci
npm run app:build   # installateurs dans src-tauri/target/release/bundle/
```

### Version web en local

```bash
npm ci
npm run dev                        # serveur de développement, http://localhost:5173
npm run build && npm run preview   # build statique dans dist/ et aperçu local
```

`dist/` fonctionne sur n’importe quel serveur web statique. Ouvrir `dist/index.html` directement via `file://` ne
fonctionne pas, car le navigateur bloque alors les web workers et `fetch`.

## Protection des données

- Pas de serveur propre à l’application, pas de compte, pas de pistage, pas de publicité, pas de cookies
  d’analyse.
- Favoris, année de randonnée, livre des sommets, itinéraires personnels, évaluations et domicile restent sur
  l’appareil : dans le stockage local du navigateur, ou dans un fichier SQLite du dossier de données de
  l’application de bureau. Export et import en JSON sous « Meine Daten ».
- Les requêtes vers l’extérieur ne vont qu’aux services du tableau ci-dessous (tuiles de carte, météo, horaire,
  temps de trajet en voiture, bulletin d’avalanches, photos) et, dans l’application de bureau sur demande, à
  GitHub pour le paquet de végétation. Comme pour toute visite d’un site web, ces services voient l’adresse IP et
  le lieu ou la portion de carte demandés ; les coordonnées sont arrondies lorsque c’est possible. Les réponses
  sont mises en cache localement.
- Sous « Einstellungen » (paramètres), l’application de bureau liste toutes les requêtes vers l’extérieur des
  derniers jours et propose un mode hors ligne.

## Sources des données et attributions

L’application utilise des données ouvertes. Les conditions de chaque fournisseur s’appliquent ; la liste
complète avec jeux de données, licences et dates de consultation figure dans [DATA_SOURCES.md](DATA_SOURCES.md).

| Source                                                      | Utilisation                                                                                                                                 | Licence / attribution                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Office fédéral de topographie swisstopo                     | Carte de base et relief (tuiles vectorielles), swissTLM3D, swissNAMES3D, swissALTI3D/MNT25, SWISSIMAGE, classes de pente, swissBOUNDARIES3D | Données publiques en libre accès (OGD), « © swisstopo »                                                                           |
| swisstopo et CAS                                            | Itinéraires de randonnée à ski et à raquettes                                                                                               | Opendata BY, « © swisstopo, SAC »                                                                                                 |
| OpenStreetMap (extrait de Geofabrik)                        | Itinéraires, chemins, cabanes et restaurants, remontées, pistes, parkings, sommets                                                          | ODbL 1.0, « © contributeurs OpenStreetMap » ; données dérivées dans `data/` aussi sous ODbL                                       |
| Mapzen Terrain Tiles (AWS Open Data)                        | Modèle d’altitude du relief 3D                                                                                                              | selon l’[attribution Tilezen](https://github.com/tilezen/joerd/blob/master/docs/attribution.md), « Relief: Mapzen Terrain Tiles » |
| Inventaire forestier national IFN (OFEV/WSL)                | Degré de mélange et hauteur de la végétation pour les arbres 3D                                                                             | opendata.swiss, mention de la source, « Bäume: LFI (BAFU/WSL) »                                                                   |
| Cantons et OFEV                                             | Zones de tranquillité et districts francs (couche de carte)                                                                                 | « Kt. [BAFU] » ou « BAFU »                                                                                                        |
| opentransportdata.swiss                                     | Arrêts et lignes (horaire GTFS)                                                                                                             | Conditions d’utilisation d’opentransportdata.swiss, source mentionnée                                                             |
| Office fédéral des transports OFT                           | Arrêts des transports publics (rapprochement des remontées)                                                                                 | « öV-Haltestellen Bundesamt für Verkehr BAV »                                                                                     |
| transport.opendata.ch                                       | Correspondances et départs                                                                                                                  | « Fahrplan: transport.opendata.ch »                                                                                               |
| Open-Meteo (modèles de MétéoSuisse)                         | Météo le long de l’itinéraire                                                                                                               | CC BY 4.0, « Weather data by Open-Meteo.com »                                                                                     |
| Institut WSL pour l’étude de la neige et des avalanches SLF | Bulletin d’avalanches comme couche de carte                                                                                                 | CC BY 4.0, source avec lien vers slf.ch                                                                                           |
| OSRM sur le serveur de FOSSGIS e.V.                         | Temps de trajet en voiture                                                                                                                  | « OSRM/FOSSGIS, données © contributeurs OpenStreetMap »                                                                           |
| Wikimedia Commons, Wikidata                                 | Photos des itinéraires et des sommets                                                                                                       | chaque photo sous sa propre licence (CC0, domaine public, CC BY, CC BY-SA) avec auteur ; Wikidata CC0                             |

Le temps de marche suit la formule publiée par SchweizMobil et Suisse Rando (Schweizer Wanderwege), avec les
coefficients repris du code de geoadmin/web-mapviewer (BSD-3-Clause). Les licences des bibliothèques logicielles
fournies sont listées dans l’application sous « Über diese App ».

**Indépendance :** Wanderrouten Schweiz est un projet privé et indépendant. Il n’est lié ni à swisstopo, ni à
SchweizMobil, ni à Suisse Rando, ni au CAS, ni aux CFF, ni au SLF, ni à MétéoSuisse, ni à OpenStreetMap, ni à
aucun autre organisme cité ici ; aucun d’eux n’a vérifié ou recommandé l’application. Leurs noms n’apparaissent
qu’à titre d’indication de source.

## Exclusion de responsabilité

Wanderrouten Schweiz est une aide à la planification fournie sans garantie. Elle ne remplace ni votre propre
appréciation avant et pendant la course, ni les informations des autorités et des services spécialisés.

- **Calculé ou estimé :** temps de marche, montée et descente, difficulté, saison, adéquation pour les familles,
  part de crête, revêtement, pauses, temps de trajet et vue 3D sont des approximations fondées sur des règles
  empiriques et des modèles, pas des mesures.
- **Données de tiers :** chemins, cabanes, remontées, horaires, heures d’ouverture, météo, bulletin d’avalanches
  et photos proviennent de tiers. Ils peuvent être erronés, incomplets ou périmés, et l’application les montre
  de façon simplifiée.
- **Sur place font foi :** le balisage sur le terrain, les fermetures et instructions des autorités, les règles
  des zones de tranquillité ainsi que les informations actuelles des sources d’origine – en particulier le
  bulletin d’avalanches du [SLF](https://www.slf.ch/), les alertes de
  [MétéoSuisse](https://www.meteosuisse.admin.ch/) et les horaires des entreprises de transport.

Avant chaque course, vérifiez vous-même : état des chemins, météo, danger d’avalanches, horaire, équipement et vos
propres capacités. L’utilisation se fait à vos propres risques et sous votre propre responsabilité. Dans la mesure
permise par la loi, toute responsabilité est exclue ; [LICENSE.md](LICENSE.md), section 4, fait foi.

## État

Version 0.7.0, en cours de développement. Les points ouverts et les limites connues figurent dans
[TODO.md](TODO.md), les décisions et hypothèses dans [DECISIONS.md](DECISIONS.md) (tous deux en allemand).

## Développement

Vite et TypeScript sans framework, MapLibre GL JS pour la carte, Tauri 2 avec un noyau Rust (bases SQLite
propres, module réseau « cache d’abord ») pour l’application de bureau, et un pipeline Python qui produit les
données de `data/`. Les contrôles se font en local avec `npx tsc --noEmit`, `npm test` (Vitest, 744 tests),
`npm run lint` (ESLint et Prettier), `.venv/bin/pytest` (283 tests), `cargo test` et `cargo clippy`.

Structure, commandes et pipeline (en allemand) : [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md).

## Licence

© 2026 Jan (GitHub : Agent4Forensic). Tous droits réservés. Projet privé et non commercial : la consultation et
l’utilisation privée de l’application sont autorisées, tout autre usage nécessite une autorisation. Les données
et bibliothèques de tiers conservent leurs propres licences. Seules les conditions de [LICENSE.md](LICENSE.md)
(en allemand) font foi.
