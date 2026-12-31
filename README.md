# geo-map

Une carte du monde pour comprendre la géopolitique d'un coup d'œil : armées, nucléaire, énergie, conflits, économie, alliances et frontières à travers l'histoire. En globe ou à plat, avec autant de couches superposées que tu veux.

**👉 [Ouvrir la carte](https://zeid-ibraheem.github.io/geo-map/)**

J'en avais marre de jongler entre dix sites (Liveuamap, Global Firepower, OpenInfraMap, ADS-B Exchange…) qui montrent chacun un bout. Ici, tout est au même endroit, et quand une donnée n'est pas ouverte, un clic ouvre le bon site centré au même endroit.

## Ce qu'on peut faire

- **Choisir une vue toute prête** : Conflits, Armée, Énergie, Mers, Économie, Ressources, Religions, Alliances, Empires, Religions dans l'histoire, Vue du ciel. Ou tout régler soi-même dans le panneau de gauche.
- **Superposer 50 couches** : noms des mers, routes maritimes, points de passage, bases militaires et navales, avions militaires en vol, territoires occupés en Ukraine, violences armées depuis 2020, centrales (nucléaire, charbon, gaz, fioul, barrages, renouvelables), raffineries, plateformes en mer, oléoducs, gazoducs, lignes à très haute tension, câbles sous-marins, ports, aéroports, ZEE, montagnes et déserts, séismes, volcans…
- **Colorer les pays** selon 47 indicateurs : PIB, dette, dépenses militaires, têtes nucléaires, part du pétrole, du gaz ou des terres rares produits dans le monde, religion majoritaire et part de chaque religion, groupe ethnique majoritaire, dernier colonisateur, population…
- **Cliquer sur un pays** pour sa fiche : drapeau, alliances, tous ses chiffres avec son rang mondial, ses peuples, ses religions en détail (sunnites et chiites, catholiques et protestants) et son passé colonial.
- **Remonter le temps** : frontières du monde à 43 dates, de 3000 av. J.-C. à 2010, avec une frise et un bouton lecture. Trois couleurs au choix : les États, les empires (colonies, protectorats, vassaux), ou la religion dominante de chaque État jusqu'en 1914.
- **Voir la Terre hier** : image satellite du jour et points chauds (feux, mais aussi frappes et combats), date au choix.
- **Zoomer jusqu'aux villages**, partout, sur un plan détaillé ou en satellite.
- **Chercher** un lieu, ou une base, une centrale, un port parmi les couches affichées (touche `/`).
- **Partager** : l'adresse de la page garde la vue exacte (endroit, couches, indicateur, année).

## Les données

Toutes ouvertes : Natural Earth, OpenStreetMap, NASA, Banque mondiale, FMI, SIPRI, université d'Uppsala (UCDP), USGS, Our World in Data, DeepStateMap, WRI, OurAirports, adsb.lol… Le détail, avec les licences, est dans [docs/SOURCES.md](docs/SOURCES.md).

Les données fixes (frontières, gisements, centrales) sont téléchargées une fois. Les données qui bougent (OpenStreetMap, indicateurs) sont rafraîchies chaque lundi par GitHub, et les couches en direct (avions, séismes) par le navigateur.

## Installer chez soi

Il faut Python 3.11 ou plus, rien d'autre : le script n'utilise que la bibliothèque standard.

```bash
git clone https://github.com/Zeid-Ibraheem/geo-map.git && cd geo-map
python3 scripts/build_data.py --tolerant     # télécharge et prépare les données (quelques minutes la première fois)
python3 -m http.server 8080 --directory web  # puis ouvrir http://localhost:8080
```

`--tolerant` : si une source est en panne, les autres couches sont quand même prêtes.

### Oléoducs et gazoducs détaillés (facultatif)

OpenStreetMap donne déjà les grands oléoducs et gazoducs. Pour la base la plus complète, celle de Global Energy Monitor, il faut remplir leur formulaire gratuit, puis déposer les fichiers reçus dans `manual-data/` :

| Base GEM | Le nom du fichier contient | Couches |
|---|---|---|
| Global Oil Infrastructure Tracker | `GOIT` | oléoducs |
| Global Gas Infrastructure Tracker | `GGIT` | gazoducs, terminaux GNL |
| Global Oil and Gas Extraction Tracker | `GOGET` | gisements |

Puis `python3 scripts/build_data.py --only oil_pipelines gas_pipelines lng_terminals oil_gas_fields`.

## Comment c'est fait

| Partie | Rôle |
|---|---|
| `web/catalog.json` | **Le seul endroit qui décrit les couches** : source, filtre, couleur, fenêtre d'info, vues, liens. Le script et la page le lisent tous les deux. |
| `scripts/build_data.py` | Télécharge (avec cache), filtre, allège et écrit `web/data/`. |
| `scripts/geomap/` | `fetch` (réseau et cache), `sources` (GeoJSON, CSV, OpenStreetMap, fichier du jour, fichiers manuels), `transform` (filtres, géométrie, points où écrire les noms), `indicators` (Banque mondiale, FMI, tableaux CSV), `profiles` (peuples, religions en détail, colonisation). |
| `web/js/` | `styles` (catalogue → couches de la carte), `panel`, `legend`, `country` (fiche pays), `search`, `timebar` (frise), `live` (avions), `state` (adresse de la page), `main` (assemblage). |
| `static-data/` | Données saisies à la main avec leur source : têtes nucléaires, alliances, points de passage, religions des États historiques, noms des empires, traductions, codes ISO des pays. |

La carte utilise [MapLibre GL JS](https://maplibre.org) (libre, globe et plat). Pas de framework, pas d'étape de compilation : la page est servie telle quelle.

### Ajouter une couche

Un bloc de plus dans `overlays` de `web/catalog.json`, puis `python3 scripts/build_data.py --only MON_ID`. Exemple, toutes les éoliennes en mer d'OpenStreetMap :

```json
{
  "id": "offshore_wind", "title": "Éoliennes en mer", "group": "Électricité",
  "source": { "overpass": "nwr[\"generator:source\"=\"wind\"][\"location\"=\"offshore\"];", "props": ["name", "operator"] },
  "style": { "type": "circle", "color": "#a0e7e5", "radius": 2 },
  "popup": { "title": "name", "fields": [{ "label": "Exploitant", "prop": "operator" }] },
  "attribution": "© contributeurs OpenStreetMap (ODbL)"
}
```

## Publier une version

```bash
tools/release.sh patch|minor|major
git push --follow-tags origin main
```

L'étiquette déclenche la construction des données et la publication sur GitHub Pages. Une seule fois, avant la première publication : dans les réglages du dépôt, **Settings → Pages → Source : GitHub Actions**. Après un clone : `scripts/install-hooks.sh` active les verrous anti-fuite ([docs/SECURITY.md](docs/SECURITY.md)).

## Tests

```bash
python3 -m unittest discover -s tests
node --test tests/*.test.mjs
```

## Licence

Code sous licence MIT. Chaque jeu de données garde sa propre licence (voir [docs/SOURCES.md](docs/SOURCES.md)).
