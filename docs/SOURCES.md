# Sources des données

Chaque couche est décrite dans `web/catalog.json` (adresse, filtre, licence). Ce tableau résume d'où vient quoi.

| Données | Source | Licence | Mise à jour |
|---|---|---|---|
| Fond de carte détaillé | OpenFreeMap (OpenStreetMap) | ODbL | en direct |
| Satellite Sentinel-2 2024 | EOX | CC BY-NC-SA 4.0 | fixe |
| Image du jour, points chauds, relief, lumières | NASA GIBS | domaine public | quotidienne |
| Pays, capitales, territoires disputés, régions, fleuves, ports, voies ferrées, fuseaux | Natural Earth | domaine public | fixe |
| Aéroports et bases aériennes | OurAirports | domaine public | fixe (version figée) |
| Centrales électriques | WRI Global Power Plant Database | CC BY 4.0 | fixe (2021) |
| Réacteurs nucléaires | GeoNuclearData | ODbL | fixe (2024) |
| Bases militaires et navales, raffineries, plateformes, oléoducs, gazoducs, lignes THT, centres de données | OpenStreetMap (API Overpass) | ODbL | mensuelle |
| Violences armées | UCDP GED 26.1 + événements 2026 (Uppsala) | CC BY 4.0 | annuelle |
| Oléoducs, gazoducs, GNL, gisements (fichier manuel) | Global Energy Monitor | CC BY 4.0 | à la main |
| ZEE | Marine Regions | CC BY 4.0 | fixe |
| Volcans | Smithsonian Global Volcanism Program | conditions du Smithsonian | fixe |
| Plaques tectoniques | PB2002 (Bird, 2003) | ODC-BY | fixe |
| Frontières historiques | historical-basemaps (A. Ourednik) | GPL-3.0 | fixe |
| Séismes | USGS | domaine public | en direct |
| Avions | adsb.lol | ODbL | en direct |
| Indicateurs par pays | Banque mondiale (CC BY 4.0), FMI, SIPRI | voir chaque source | hebdomadaire |
| Têtes nucléaires | SIPRI Yearbook 2026 (saisi à la main) | citation | annuelle |
| Alliances | liste vérifiée le 19/12/2026 (`static-data/alliances-2026.json`) | — | à la main |
| Points de passage maritimes | liste de l'EIA + 2 ajouts (`static-data/chokepoints.geojson`) | — | à la main |

## Pas inclus, et pourquoi

- **Câbles sous-marins** : les données de TeleGeography sont vendues sous licence, seule la carte elle-même est sous Creative Commons. Lien direct dans « Ouvrir dans… ».
- **Liveuamap, DeepStateMap, MarineTraffic, Flightradar24** : pas de données ouvertes. Liens directs, centrés au même endroit, dans « Ouvrir dans… ».
- **Navires en direct** : les sources gratuites (AIS) exigent une clé, qu'une page publique ne peut pas cacher.
