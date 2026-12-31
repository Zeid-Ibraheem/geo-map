# Journal des versions

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/). Numéros : [versionnage sémantique](https://semver.org/lang/fr/).

## [Non publié]

## [0.5.0] - 2026-12-31

### Ajouté
- Religions aujourd'hui : part des chrétiens, musulmans, sans religion, hindous, bouddhistes, juifs et autres religions dans chaque pays (Pew 2020), et carte de la religion majoritaire.
- Peuples : composition ethnique de chaque pays dans sa fiche, et part du groupe majoritaire (CIA World Factbook, dernière édition).
- Religions en détail dans la fiche pays (sunnites et chiites, catholiques et protestants…).
- Colonisation européenne : colonisateurs et dates dans la fiche pays, cartes du dernier colonisateur et des années de colonisation (COLDAT).
- Frontières historiques : bouton « Empires » (chaque territoire prend la couleur de l'empire dont il dépend) et bouton « Religions » (religion dominante de chaque État, de 3000 av. J.-C. à 1914).
- Vues « Religions », « Empires » et « Religions (histoire) ».

### Corrigé
- Sur téléphone, la frise prend toute la largeur au lieu d'être coupée.

## [0.4.0] - 2026-12-30

### Ajouté
- Noms des mers et des océans en français, affichés par défaut : océans, mers, golfes, baies et détroits, les plus petits apparaissant quand on zoome.
- Montagnes, déserts et grandes régions (Himalaya, Sahara, Sahel, plateau tibétain…).
- Routes maritimes : grandes routes, routes secondaires et petites routes du commerce mondial.
- Ukraine : territoires occupés par la Russie selon DeepStateMap, mis à jour chaque jour.
- Câbles sous-marins de télécommunication et câbles électriques sous-marins (OpenStreetMap).
- 13 indicateurs : part de la production mondiale de pétrole, de gaz et de charbon, part du nucléaire dans l'électricité, et 9 minerais critiques (terres rares, lithium, cobalt, graphite, gallium, nickel, cuivre, tungstène, antimoine).
- Vue « Ressources » (terres rares, routes maritimes, points de passage).

### Corrigé
- Un lien partagé n'affiche plus cochées des couches qui ne sont pas affichées.

## [0.3.1] - 2026-12-22

### Corrigé
- OpenStreetMap : une réponse qui n'est pas du JSON, ou un résultat coupé par le serveur, passe au serveur suivant au lieu de faire échouer la couche (bases militaires, plateformes en mer).

## [0.3.0] - 2026-12-21

### Ajouté
- Publication automatique sur GitHub Pages à chaque version, et rafraîchissement des données chaque lundi.
- Barre du haut : recherche de lieux (Photon) et d'objets affichés (bases, centrales…), 9 vues toutes prêtes (Conflits, Armée, Énergie, Mers, Économie, Alliances, Histoire, Vue du ciel…), menu « Ouvrir dans… » vers 19 autres cartes centrées au même endroit, bouton « Partager ».
- Fiche pays au clic : drapeau, alliances, tous les indicateurs avec le rang du pays ; un clic sur une ligne colore la carte.
- Frontières historiques à 43 dates (de 3000 av. J.-C. à 2010) avec une frise, une couleur par État et le nom des empires.
- Image satellite du jour (NASA) et points chauds détectés par satellite, avec choix de la date.
- Avions militaires en vol dans le monde et tous les avions autour de la zone affichée (adsb.lol), orientés selon leur cap.
- Violences armées depuis 2020 (UCDP) : carte de densité vue de loin, événements un par un de près.
- OpenStreetMap : bases militaires, bases navales, raffineries, plateformes en mer, oléoducs et gazoducs, lignes à très haute tension, centres de données.
- Alliances : OTAN, Union européenne, BRICS, OTSC, OCS (statuts particuliers indiqués).
- Panneau : filtre des couches, interrupteurs, nombre de couches actives par thème, détails, opacité et « Voir tout » pour chaque couche.
- État de la carte dans l'adresse : un lien partagé rouvre exactement la même vue.
- Socle du dépôt : licence MIT, `tools/release.sh`, verrous anti-fuite (hooks, gitleaks), vérification automatique.

### Modifié
- Interface refaite : barre du haut, panneau à interrupteurs, fonds en vignettes, légende repliable, version téléphone.
- Les couches ne se chargent qu'au moment où on les active : ouverture bien plus rapide.

### Corrigé
- OpenStreetMap : deux serveurs de secours et des requêtes plus légères, car le serveur principal refusait les requêtes mondiales (erreurs 502 et 504).
- Violences armées : événements regroupés par carrés d'environ 10 km (30 Mo → quelques Mo), avec le nombre d'événements, de morts et les années.
- Données servies en `.json`, que GitHub Pages compresse.
- Le cache des téléchargements est gardé même quand la publication échoue.

### Retiré
- Indicateur « réfugiés par pays d'origine » : archivé par la Banque mondiale.
- Services systemd du dossier `deploy/` : le site est publié par GitHub Pages.

## [0.2.0] - 2026-11-25

### Ajouté
- Fond détaillé jusqu'aux villages (OpenFreeMap) et satellite Sentinel-2.
- Icônes dessinées, une couleur par couche, légende en haut à droite.
- Centrales électriques (WRI), aéroports et bases aériennes (OurAirports), points de passage maritimes, ZEE, volcans, frontières de 1815 à 1994, 24 indicateurs.

### Corrigé
- Dette publique : passage à l'API v2 du FMI.

## [0.1.0] - 2026-11-21

### Ajouté
- Première carte : globe ou plat, panneau de couches, 14 couches et 8 indicateurs.
