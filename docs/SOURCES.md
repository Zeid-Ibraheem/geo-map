# Sources des données

Chaque couche est décrite dans `web/catalog.json` (adresse, filtre, licence). Ce tableau résume d'où vient quoi.

| Données | Source | Licence | Mise à jour |
|---|---|---|---|
| Fond de carte détaillé | OpenFreeMap (OpenStreetMap) | ODbL | en direct |
| Satellite Sentinel-2 2024 | EOX | CC BY-NC-SA 4.0 | fixe |
| Image du jour, points chauds, relief, lumières | NASA GIBS | domaine public | quotidienne |
| Pays, capitales, territoires disputés, régions, fleuves, ports, voies ferrées, fuseaux, noms des mers, montagnes et déserts | Natural Earth | domaine public | fixe |
| Routes maritimes | Benden (2022), Global Shipping Lanes | CC BY 4.0 | fixe |
| Territoires ukrainiens occupés | DeepStateMap, copie quotidienne de cyterat/deepstate-map-data | citation (projet ukrainien) | quotidienne |
| Aéroports et bases aériennes | OurAirports | domaine public | fixe (version figée) |
| Centrales électriques | WRI Global Power Plant Database | CC BY 4.0 | fixe (2021) |
| Réacteurs nucléaires | GeoNuclearData | ODbL | fixe (2024) |
| Bases militaires et navales, raffineries, plateformes, oléoducs, gazoducs, lignes THT, câbles sous-marins, centres de données | OpenStreetMap (API Overpass) | ODbL | mensuelle |
| Violences armées | UCDP GED 26.1 + événements 2026 (Uppsala) | CC BY 4.0 | annuelle |
| Oléoducs, gazoducs, GNL, gisements (fichier manuel) | Global Energy Monitor | CC BY 4.0 | à la main |
| ZEE | Marine Regions | CC BY 4.0 | fixe |
| Volcans | Smithsonian Global Volcanism Program | conditions du Smithsonian | fixe |
| Plaques tectoniques | PB2002 (Bird, 2003) | ODC-BY | fixe |
| Frontières historiques | historical-basemaps (A. Ourednik) | GPL-3.0 | fixe |
| Empire dont dépend chaque territoire historique | champ SUBJECTO de historical-basemaps, noms traduits (`static-data/empires.json`) | GPL-3.0 | fixe |
| Religion dominante des États historiques (jusqu'en 1914) | classement fait à la main, 658 États (`static-data/religions-historiques.json`) | — | à la main |
| Religions par pays (2020) | Pew Research Center (2025), via Our World in Data | CC BY 4.0 | annuelle |
| Peuples et religions en détail | CIA World Factbook, dernière édition avant sa fermeture en février 2026 (copie factbook/factbook.json) | domaine public | fixe |
| Colonisation européenne | COLDAT, B. Becker (2019) (`static-data/coldat-colonies.csv`) | CC0 | fixe |
| Séismes | USGS | domaine public | en direct |
| Avions | adsb.lol | ODbL | en direct |
| Indicateurs par pays | Banque mondiale (CC BY 4.0), FMI, SIPRI | voir chaque source | hebdomadaire |
| Production de pétrole, gaz, charbon ; part du nucléaire | Our World in Data (d'après Energy Institute et Ember) | CC BY 4.0 | annuelle |
| Minerais critiques | USGS, Mineral Commodity Summaries 2026 (copie de datasets/world-mineral-production) | domaine public | annuelle |
| Têtes nucléaires | SIPRI Yearbook 2026 (saisi à la main) | citation | annuelle |
| Alliances | liste vérifiée le 19/12/2026 (`static-data/alliances-2026.json`) | — | à la main |
| Points de passage maritimes | liste de l'EIA + 2 ajouts (`static-data/chokepoints.geojson`) | — | à la main |

## Pas inclus, et pourquoi

- **Liste complète des câbles sous-marins** : les données de TeleGeography sont vendues sous licence. La carte montre ceux qu'OpenStreetMap a cartographiés (incomplet) ; la liste complète est sur Submarine Cable Map, dans « Ouvrir dans… ».
- **Liveuamap, MarineTraffic, Flightradar24** : pas de données ouvertes. Liens directs, centrés au même endroit, dans « Ouvrir dans… ».
- **Fronts des autres guerres** (Soudan, Birmanie, Sahel…) : aucune source ouverte et tenue à jour comme DeepStateMap pour l'Ukraine. Les violences armées (UCDP) montrent où l'on se bat.
- **Religions avant 1914 en chiffres** : aucune source ouverte ne donne la part de chaque religion par État avant le XXe siècle. La vue « Religions » des frontières historiques montre la religion du pouvoir (ou des habitants pour les colonies et les peuples sans État), classée à la main : à vérifier, et à corriger dans `static-data/religions-historiques.json`.
- **Colonisation hors Europe de l'Ouest** (empires ottoman, russe, japonais, chinois) : COLDAT ne couvre que 8 puissances européennes d'outre-mer. Ces empires apparaissent dans la vue « Empires » des frontières historiques. COLDAT compte aussi le Sahara occidental avec le Maroc : l'Espagne y apparaît comme dernier colonisateur.
- **Navires en direct** : les sources gratuites (AIS) exigent une clé, qu'une page publique ne peut pas cacher.
