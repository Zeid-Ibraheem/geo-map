"""Téléchargement avec cache local.

- chaque URL est téléchargée une fois dans le cache, puis réutilisée ;
- max_age_days : au-delà, on retélécharge (données qui bougent, ex. OpenStreetMap) ;
- si le retéléchargement échoue, l'ancienne copie sert encore (mieux que rien).
"""

from __future__ import annotations

import hashlib
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

USER_AGENT = "geo-map-builder/1.0 (+https://github.com/Zeid-Ibraheem/geo-map)"
TIMEOUT_S = 960  # Overpass peut mettre plusieurs minutes sur une requête mondiale
RETRY_STATUS = {429, 502, 503, 504}
RETRY_WAITS_S = (45, 120)  # attente avant chaque nouvelle tentative


class OfflineMiss(RuntimeError):
    """Le fichier n'est pas en cache et le mode hors ligne est actif."""


def cache_path(cache_dir: Path, url: str) -> Path:
    """Nom de fichier stable et lisible : <hash court>-<nom d'origine>."""
    digest = hashlib.sha1(url.encode()).hexdigest()[:12]
    name = Path(urlparse(url).path).name or "index"
    return cache_dir / f"{digest}-{name[:60]}"


def _age_days(path: Path) -> float:
    return (time.time() - path.stat().st_mtime) / 86400


def _download(url: str, target: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    tmp = target.with_suffix(target.suffix + ".part")
    for wait in (*RETRY_WAITS_S, None):
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response, open(tmp, "wb") as out:
                while chunk := response.read(1 << 16):
                    out.write(chunk)
            os.replace(tmp, target)  # écriture atomique : jamais de fichier à moitié écrit en cache
            return
        except urllib.error.HTTPError as exc:
            if exc.code not in RETRY_STATUS or wait is None:
                raise
            time.sleep(wait)  # serveur occupé : on réessaie un peu plus tard


def fetch(url: str, cache_dir: Path, *, refresh: bool = False, offline: bool = False,
          max_age_days: float | None = None) -> Path:
    """Renvoie le chemin local du contenu de `url`, en le téléchargeant si besoin."""
    target = cache_path(cache_dir, url)
    fresh = target.exists() and (max_age_days is None or _age_days(target) < max_age_days)
    if fresh and not refresh:
        return target
    if offline:
        if target.exists():
            return target
        raise OfflineMiss(f"absent du cache (mode hors ligne) : {url}")

    cache_dir.mkdir(parents=True, exist_ok=True)
    try:
        _download(url, target)
    except Exception as exc:  # noqa: BLE001
        if target.exists():
            print(f"    (téléchargement impossible, ancienne copie utilisée : {exc})", file=sys.stderr)
            return target
        raise
    return target
