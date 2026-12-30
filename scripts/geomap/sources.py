"""Lecture d'une source décrite dans le catalogue → liste d'objets GeoJSON.

Où sont les données :
  "url" / "urls"   une ou plusieurs adresses (contenus fusionnés)
  "latest"         fichier publié chaque jour sous un nom daté : on prend le plus récent
  "overpass"       requête OpenStreetMap (API Overpass)
  "path"           fichier du dépôt (données saisies à la main, avec leur source)
  "manual"         fichier téléchargé à la main (formulaire obligatoire), dans manual-data/
  "alliance"       pays membres d'une alliance (static-data/alliances-*.json)

Formats : "geojson" (défaut), "json-points", "csv-points" (colonnes lat/lon), "overpass".
"zip_member" : le contenu téléchargé est un .zip, on y prend le fichier qui correspond.
"label_points" : les polygones deviennent un point au cœur de chacun (pour écrire leur nom).
"capitalize" : propriétés dont la première lettre passe en majuscule (« mer Noire » → « Mer Noire »).
"""

from __future__ import annotations

import csv
import fnmatch
import io
import json
import urllib.error
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable
from urllib.parse import quote

from . import transform as tf
from .fetch import OfflineMiss

# serveur principal puis serveurs de secours (liste publique du wiki OpenStreetMap)
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]


class ManualFileMissing(RuntimeError):
    """Le fichier à télécharger à la main n'est pas encore là."""


def overpass_url(query: str, geometry: str = "point", endpoint: str = OVERPASS_ENDPOINTS[0]) -> str:
    """Requête complète encodée dans l'URL : centres des objets (points) ou tracés (lignes)."""
    body = " ".join(query.split())
    output = "out tags geom qt;" if geometry == "line" else "out tags center qt;"
    # délai et mémoire modérés : un serveur chargé refuse d'emblée les requêtes trop gourmandes
    return f"{endpoint}?data=" + quote(f"[out:json][timeout:600][maxsize:536870912];({body});{output}")


def _overpass_content(src: dict, get_path) -> bytes:
    """Essaie chaque serveur Overpass jusqu'à ce que l'un réponde."""
    errors = []
    for endpoint in OVERPASS_ENDPOINTS:
        url = overpass_url(src["overpass"], src.get("geometry", "point"), endpoint)
        try:
            path = get_path(url, max_age_days=src.get("max_age_days"))
            content = path.read_bytes()
            problem = _overpass_problem(content)
            if problem:
                path.unlink(missing_ok=True)  # réponse inutilisable : ne pas la garder en cache
                raise ValueError(problem)
            return content
        except Exception as exc:  # noqa: BLE001 — serveur suivant
            errors.append(f"{endpoint.split('/')[2]} : {exc}")
    raise RuntimeError(" ; ".join(errors))


def _overpass_problem(content: bytes) -> str | None:
    """Un serveur surchargé peut répondre « 200 » avec une page d'erreur ou un résultat coupé."""
    try:
        payload = json.loads(content)
    except ValueError:
        return f"réponse qui n'est pas du JSON ({content[:60]!r})"
    remark = payload.get("remark") or ""
    if "error" in remark.lower():
        return f"résultat incomplet : {remark[:120]}"
    return None


def _zip_member(content: bytes, member_glob: str) -> bytes:
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        members = [m for m in archive.namelist() if fnmatch.fnmatch(Path(m).name.lower(), member_glob.lower())]
        if not members:
            raise ValueError(f"aucun fichier « {member_glob} » dans l'archive")
        return archive.read(max(members, key=lambda m: archive.getinfo(m).file_size))


def _find_manual(manual_dir: Path, spec: dict) -> bytes:
    """Contenu du fichier manuel ; cherche aussi dans les .zip."""
    candidates = sorted(manual_dir.glob(spec["file"])) if manual_dir.exists() else []
    for path in reversed(candidates):  # le plus récent par ordre de nom (dates dans les noms)
        if path.suffix.lower() != ".zip":
            return path.read_bytes()
        try:
            return _zip_member(path.read_bytes(), spec.get("member", "*.geojson"))
        except ValueError:
            continue
    raise ManualFileMissing(f"à télécharger à la main : {spec['how']} → déposer dans {manual_dir}/ ({spec['file']})")


def overpass_features(payload: dict) -> list[dict]:
    """Éléments OpenStreetMap → points (nœuds, centres) ou lignes (chemins avec géométrie)."""
    features = []
    for el in payload.get("elements", []):
        props = {**el.get("tags", {}), "osm": f"{el['type']}/{el['id']}"}
        coords = [[p["lon"], p["lat"]] for p in el.get("geometry") or [] if p]
        if el["type"] == "way" and len(coords) >= 2:
            features.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": coords}, "properties": props})
            continue
        point = el.get("center") or (el if "lat" in el else None)
        if point is None:
            continue
        features.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [point["lon"], point["lat"]]}, "properties": props})
    return features


def _parse(content: bytes, src: dict) -> list[dict]:
    fmt = src.get("format", "overpass" if "overpass" in src else "geojson")
    if "zip_member" in src and content[:4] == b"PK\x03\x04":  # archive .zip (les autres URL passent telles quelles)
        content = _zip_member(content, src["zip_member"])
    text = content.decode("utf-8-sig")
    if fmt == "geojson":
        return json.loads(text)["features"]
    if fmt == "json-points":
        return tf.points_from_records(json.loads(text), src["lat"], src["lon"], src.get("numeric"))
    if fmt == "csv-points":
        return tf.points_from_records(csv.DictReader(io.StringIO(text)), src["lat"], src["lon"], src.get("numeric"))
    if fmt == "overpass":
        features = overpass_features(json.loads(text))
        wanted = "LineString" if src.get("geometry") == "line" else "Point"
        return [f for f in features if f["geometry"]["type"] == wanted]
    raise ValueError(f"format inconnu : {fmt}")


def alliance_features(src: dict, repo_root: Path, countries: list[dict]) -> list[dict]:
    """Contours des pays membres, avec leur statut (membre, gelé…)."""
    data = json.loads((repo_root / src["path"]).read_text(encoding="utf-8"))
    alliance = data["alliances"][src["alliance"]]
    members = set(alliance["members"])
    status = alliance.get("status", {})
    return [
        {**f, "properties": {**f["properties"], "statut": status.get(f["properties"]["iso3"], "membre")}}
        for f in countries if f["properties"]["iso3"] in members
    ]


def _latest_content(spec: dict, get_path, today: date) -> tuple[bytes, date]:
    """Fichier du jour, sinon de la veille, etc. : la source le publie parfois en retard."""
    misses = []
    for back in range(spec.get("days", 14)):
        day = today - timedelta(days=back)
        url = spec["url"].replace("{date}", day.strftime(spec.get("date_format", "%Y%m%d")))
        try:
            return get_path(url).read_bytes(), day
        except (urllib.error.HTTPError, OfflineMiss) as exc:
            if getattr(exc, "code", 404) != 404:
                raise
            misses.append(day.isoformat())
    raise ValueError(f"aucun fichier publié sur les {len(misses)} derniers jours ({misses[-1]} → {misses[0]})")


def _capitalize(features: list[dict], keys: list[str]) -> list[dict]:
    for f in features:
        for k in keys:
            v = f["properties"].get(k)
            if isinstance(v, str) and v:
                f["properties"][k] = v[0].upper() + v[1:]
    return features


def read_features(src: dict, get_path: Callable[..., Path], manual_dir: Path, repo_root: Path,
                  countries: Callable[[], list[dict]] | None = None, today: date | None = None) -> list[dict]:
    if "alliance" in src:
        return alliance_features(src, repo_root, countries())
    published = None
    if "latest" in src:
        content, published = _latest_content(src["latest"], get_path, today or datetime.now(timezone.utc).date())
        contents = [content]
    elif "manual" in src:
        contents = [_find_manual(manual_dir, src["manual"])]
    elif "path" in src:
        contents = [(repo_root / src["path"]).read_bytes()]
    elif "overpass" in src:
        contents = [_overpass_content(src, get_path)]
    else:
        urls = src.get("urls") or [src["url"]]
        contents = [get_path(u, max_age_days=src.get("max_age_days")).read_bytes() for u in urls]
    features = [f for content in contents for f in _parse(content, src)]
    features = tf.apply_filters(features, src.get("filters"))
    features = tf.select_props(features, src.get("props"))
    if published and src["latest"].get("date_prop"):
        for f in features:
            f["properties"] = {**(f.get("properties") or {}), src["latest"]["date_prop"]: published.isoformat()}
    if src.get("capitalize"):
        features = _capitalize(features, src["capitalize"])
    if "aggregate" in src:
        features = tf.aggregate_points(features, src["aggregate"])
    if src.get("label_points"):
        features = tf.label_points(features)
    return tf.transform_features(features, precision=src.get("precision"), simplify=src.get("simplify"))
