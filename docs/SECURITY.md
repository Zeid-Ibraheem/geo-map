# Sécurité

**Niveau 2** (dépôt public) : verrous anti-fuite. Le site n'a ni compte, ni serveur à lui, ni clé d'accès.

## Ce que fait le navigateur du visiteur

Le site est une page statique. Le navigateur contacte directement ces services publics, sans clé :

| Service | Pourquoi |
|---|---|
| OpenFreeMap | fond de carte détaillé |
| NASA GIBS, EOX | images satellite, relief, lumières nocturnes, points chauds |
| adsb.lol | avions en direct (seulement si la couche est activée) |
| USGS | séismes (seulement si la couche est activée) |
| Photon (Komoot) | recherche de lieux (seulement quand on tape dans la recherche) |

Ces services voient l'adresse IP du visiteur, comme pour n'importe quel site. Rien n'est enregistré par geo-map : pas de traceur, pas de cookie ; l'état de la carte vit seulement dans l'adresse de la page.

Les textes affichés dans les fenêtres d'information viennent de sources extérieures (OpenStreetMap…) : ils sont toujours échappés avant affichage, jamais interprétés comme du HTML.

## Dépôt

- `tools/check-public.sh` : liste noire personnelle (hors dépôt, `~/.config/homelab/blacklist.txt` ou `$BLACKLIST`) + gitleaks (outil qui repère clés, jetons et mots de passe).
- Hooks Git (`scripts/install-hooks.sh`) : contrôle avant chaque commit (fichiers ajoutés) et avant chaque push (tout l'historique).
- Sur GitHub : `public-safety.yml` repasse gitleaks sur tout l'historique à chaque envoi.
- Les fichiers téléchargés à la main (`manual-data/`) et les données générées (`web/data/`) ne sont jamais commités.

## Si une source demande un jour une clé

Elle passera par un petit service sur le serveur (niveau 1 : jeton, écoute sur l'adresse du VPN uniquement, conteneur Docker), avec la clé dans un `.env` hors du dépôt et un `.env.example` à valeurs fictives. Jamais de clé dans la page.
