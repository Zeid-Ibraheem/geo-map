"""Transformations géographiques pures (sans réseau, sans fichier) : faciles à tester."""

from __future__ import annotations

import heapq
import math
import re
from typing import Any, Iterable

Feature = dict[str, Any]


# ---------- filtres et propriétés ----------

def _passes(props: dict, rule: dict) -> bool:
    value = props.get(rule["prop"])
    if "in" in rule:
        ok = value in rule["in"]
    elif "regex" in rule:
        ok = value is not None and re.search(rule["regex"], str(value), re.IGNORECASE) is not None
    else:
        raise ValueError(f"filtre sans 'in' ni 'regex' : {rule}")
    return ok != rule.get("negate", False)


def apply_filters(features: Iterable[Feature], filters: list[dict] | None) -> list[Feature]:
    """Garde les objets qui respectent toutes les règles.

    Règle : {"prop": "type", "in": [...]} ou {"prop": "name", "regex": "..."},
    avec "negate": true pour inverser.
    """
    if not filters:
        return list(features)
    return [f for f in features if all(_passes(f.get("properties") or {}, r) for r in filters)]


def select_props(features: Iterable[Feature], props: list[str] | None) -> list[Feature]:
    """Ne garde que les propriétés utiles (réduit fortement la taille des fichiers)."""
    if props is None:
        return list(features)
    out = []
    for f in features:
        p = f.get("properties") or {}
        out.append({**f, "properties": {k: p.get(k) for k in props}})
    return out


def _number(value):
    if value in (None, ""):
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        return value
    return int(n) if n.is_integer() else n


def points_from_records(records: Iterable[dict], lat: str, lon: str, numeric: list[str] | None = None) -> list[Feature]:
    """Convertit des enregistrements (lat/lon en colonnes, ex. CSV) en points GeoJSON.

    `numeric` : colonnes à convertir en nombres (un CSV ne contient que du texte).
    """
    features = []
    for r in records:
        y, x = _number(r.get(lat)), _number(r.get(lon))
        if not isinstance(y, (int, float)) or not isinstance(x, (int, float)):
            continue
        props = {k: (_number(v) if numeric and k in numeric else v) for k, v in r.items() if k not in (lat, lon)}
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [float(x), float(y)]},
            "properties": {k: (None if v == "" else v) for k, v in props.items()},
        })
    return features


def aggregate_points(features: Iterable[Feature], spec: dict) -> list[Feature]:
    """Regroupe des points proches en un seul, par carré de grille (en degrés).

    spec : grid (taille du carré), by (propriétés qui séparent les groupes),
    sum (additionnées), count (nom du compteur), min / max (gardent l'extrême,
    suffixes _min / _max), first (première valeur rencontrée).
    """
    grid = spec["grid"]
    groups: dict[tuple, dict] = {}
    for f in features:
        geom = f.get("geometry") or {}
        if geom.get("type") != "Point":
            continue
        x, y = geom["coordinates"][:2]
        p = f.get("properties") or {}
        key = (math.floor(x / grid), math.floor(y / grid), *(p.get(k) for k in spec.get("by", [])))
        g = groups.get(key)
        if g is None:
            g = groups[key] = {"n": 0, "sx": 0.0, "sy": 0.0, "props": {k: p.get(k) for k in spec.get("by", [])}}
            for k in spec.get("sum", []):
                g["props"][k] = 0
            for k in spec.get("first", []):
                g["props"][k] = p.get(k)
        g["n"] += 1
        g["sx"] += x
        g["sy"] += y
        props = g["props"]
        for k in spec.get("sum", []):
            props[k] += p.get(k) or 0
        for k in spec.get("min", []):
            if p.get(k) is not None and (props.get(f"{k}_min") is None or p[k] < props[f"{k}_min"]):
                props[f"{k}_min"] = p[k]
        for k in spec.get("max", []):
            if p.get(k) is not None and (props.get(f"{k}_max") is None or p[k] > props[f"{k}_max"]):
                props[f"{k}_max"] = p[k]
    out = []
    for g in groups.values():
        if spec.get("count"):
            g["props"][spec["count"]] = g["n"]
        out.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [g["sx"] / g["n"], g["sy"] / g["n"]]},  # centre des événements
            "properties": g["props"],
        })
    return out


# ---------- géométrie ----------

def _perp_dist(p, a, b) -> float:
    (x, y), (x1, y1), (x2, y2) = p, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(x - x1, y - y1)
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def simplify_line(points: list, tolerance: float) -> list:
    """Douglas-Peucker itératif : retire les points qui ne changent presque pas le tracé."""
    if tolerance <= 0 or len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        best_i, best_d = -1, tolerance
        for i in range(start + 1, end):
            d = _perp_dist(points[i], points[start], points[end])
            if d > best_d:
                best_i, best_d = i, d
        if best_i != -1:
            keep[best_i] = True
            stack.append((start, best_i))
            stack.append((best_i, end))
    return [p for p, k in zip(points, keep) if k]


def _simplify_ring(ring: list, tolerance: float) -> list:
    simplified = simplify_line(ring, tolerance)
    return simplified if len(simplified) >= 4 else ring  # un anneau valide a au moins 4 points


def _round_coords(coords, precision: int):
    if not coords:
        return coords  # géométrie vide : certaines sources en contiennent
    if isinstance(coords[0], (int, float)):
        return [round(c, precision) for c in coords]
    return [_round_coords(c, precision) for c in coords]


def transform_geometry(geom: dict | None, *, precision: int | None, simplify: float | None) -> dict | None:
    if geom is None:
        return None
    gtype, coords = geom["type"], geom.get("coordinates")
    if simplify:
        if gtype == "LineString":
            coords = simplify_line(coords, simplify)
        elif gtype == "MultiLineString":
            coords = [simplify_line(line, simplify) for line in coords]
        elif gtype == "Polygon":
            coords = [_simplify_ring(r, simplify) for r in coords]
        elif gtype == "MultiPolygon":
            coords = [[_simplify_ring(r, simplify) for r in poly] for poly in coords]
    if precision is not None and coords is not None:
        coords = _round_coords(coords, precision)
    return {"type": gtype, "coordinates": coords}


def transform_features(features: Iterable[Feature], *, precision: int | None = None,
                       simplify: float | None = None) -> list[Feature]:
    if precision is None and not simplify:
        return list(features)
    return [
        {**f, "geometry": transform_geometry(f.get("geometry"), precision=precision, simplify=simplify)}
        for f in features
    ]


# ---------- points d'étiquette ----------

def _ring_area(ring: list) -> float:
    return sum(x1 * y2 - x2 * y1 for (x1, y1, *_), (x2, y2, *_) in zip(ring, ring[1:])) / 2


def _point_to_polygon(x: float, y: float, polygon: list) -> float:
    """Distance signée du point au bord du polygone : positive dedans, négative dehors."""
    inside = False
    best = math.inf
    for ring in polygon:
        for (ax, ay, *_), (bx, by, *_) in zip(ring, ring[1:]):
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                inside = not inside
            best = min(best, _perp_dist((x, y), (ax, ay), (bx, by)))
    return best if inside else -best


def pole_of_inaccessibility(polygon: list, precision: float | None = None) -> tuple[float, float]:
    """Point du polygone le plus éloigné de ses bords (algorithme « polylabel » de Mapbox).

    C'est le meilleur endroit pour écrire un nom : le centre géométrique d'une mer
    en forme de croissant tombe souvent sur la terre, pas ce point-là.
    """
    xs = [p[0] for p in polygon[0]]
    ys = [p[1] for p in polygon[0]]
    min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)
    size = min(max_x - min_x, max_y - min_y)
    if size == 0:
        return min_x, min_y
    precision = precision or max(max_x - min_x, max_y - min_y) / 200

    def cell(cx, cy, h):
        d = _point_to_polygon(cx, cy, polygon)
        return (-(d + h * math.sqrt(2)), cx, cy, h, d)  # clé de tri : meilleur potentiel d'abord

    queue: list = []
    h = size / 2
    x = min_x
    while x < max_x:
        y = min_y
        while y < max_y:
            heapq.heappush(queue, cell(x + h, y + h, h))
            y += size
        x += size
    # premier candidat : le centre de gravité de l'anneau extérieur
    area = _ring_area(polygon[0])
    if area:
        cx = sum((x1 + x2) * (x1 * y2 - x2 * y1) for (x1, y1, *_), (x2, y2, *_) in zip(polygon[0], polygon[0][1:])) / (6 * area)
        cy = sum((y1 + y2) * (x1 * y2 - x2 * y1) for (x1, y1, *_), (x2, y2, *_) in zip(polygon[0], polygon[0][1:])) / (6 * area)
        best = cell(cx, cy, 0)
    else:
        best = cell(min_x, min_y, 0)
    while queue:
        c = heapq.heappop(queue)
        _, cx, cy, ch, d = c
        if d > best[4]:
            best = c
        if -c[0] - best[4] <= precision:
            continue  # cette case ne peut pas faire mieux
        half = ch / 2
        for dx in (-half, half):
            for dy in (-half, half):
                heapq.heappush(queue, cell(cx + dx, cy + dy, half))
    return best[1], best[2]


def label_points(features: Iterable[Feature]) -> list[Feature]:
    """Polygones → un point par objet, au cœur de sa plus grande partie (pour écrire son nom)."""
    out = []
    for f in features:
        geom = f.get("geometry") or {}
        if geom.get("type") == "Polygon":
            parts = [geom["coordinates"]]
        elif geom.get("type") == "MultiPolygon":
            parts = geom["coordinates"]
        else:
            continue
        parts = [p for p in parts if p and len(p[0]) >= 4]
        if not parts:
            continue
        largest = max(parts, key=lambda p: abs(_ring_area(p[0])))
        x, y = pole_of_inaccessibility(largest)
        out.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [x, y]}, "properties": f.get("properties") or {}})
    return out


# ---------- pays ----------

def first_valid(props: dict, keys: list[str]) -> str | None:
    """Première valeur exploitable (Natural Earth met « -99 » quand le code n'existe pas)."""
    for k in keys:
        v = props.get(k)
        if v not in (None, "", "-99", -99):
            return v
    return None


def prepare_countries(features: Iterable[Feature], id_props: list[str], name_props: list[str],
                      iso2_props: list[str] | None = None) -> list[Feature]:
    """Ajoute `iso3` (clé de jointure avec les indicateurs), `iso2` (drapeau) et `name`, retire le reste."""
    out = []
    for f in features:
        p = f.get("properties") or {}
        props = {"iso3": first_valid(p, id_props), "name": first_valid(p, name_props)}
        if iso2_props:
            props["iso2"] = first_valid(p, iso2_props)
        out.append({"type": "Feature", "geometry": f.get("geometry"), "properties": props})
    return out


def stable_index(text: str | None, modulo: int) -> int:
    """Même texte → même numéro, quel que soit le lancement (contrairement à hash())."""
    return sum(ord(ch) * (i + 1) for i, ch in enumerate(text or "")) % modulo


def area_km2(geom: dict | None) -> float:
    """Surface approchée sur la sphère (assez précis pour classer des pays par taille)."""
    if not geom or geom.get("type") not in ("Polygon", "MultiPolygon"):
        return 0.0
    polygons = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]

    def ring(r):
        return abs(sum((x2 - x1) * (math.sin(math.radians(y1)) + math.sin(math.radians(y2)))
                       for (x1, y1, *_), (x2, y2, *_) in zip(r, r[1:])) / 2)

    rad2 = sum(ring(p[0]) - sum(ring(h) for h in p[1:]) for p in polygons if p)
    return rad2 * math.pi / 180 * 6371.0 ** 2


def history_year(key: str) -> int:
    """« bc500 » → -500, « 1914 » → 1914."""
    return -int(key[2:]) if key.startswith("bc") else int(key)


class ReligionTable:
    """Religion dominante d'un État historique, d'après static-data/religions-historiques.json."""

    def __init__(self, table: dict, max_year: int | None = None):
        self.names = table.get("names", {})
        self.patterns = [(re.compile(rx, re.I), family) for rx, family in table.get("patterns", [])]
        self.max_year = max_year  # après cette année, pas de classement (voir l'indicateur actuel)

    def family(self, name: str | None, year: int) -> str | None:
        if not name or (self.max_year is not None and year > self.max_year):
            return None
        rule = self.names.get(name)
        if rule is None:
            return next((family for rx, family in self.patterns if rx.search(name)), None)
        if isinstance(rule, str):
            return rule
        current = rule[0][1]  # avant la première date : la première religion connue
        for start, family in rule:
            if year >= start:
                current = family
        return current


def empire_of(props: dict, empires: dict) -> str:
    """Empire ou État dont dépend le territoire (en français quand on le connaît), sinon lui-même."""
    aliases, ignore = empires.get("aliases", {}), set(empires.get("ignore", []))
    name, ruler = props.get("NAME") or "", props.get("SUBJECTO")
    if ruler and ruler != name and ruler not in ignore:
        return aliases.get(ruler, ruler)
    return aliases.get(name, name)


def flag_empires(features: list[Feature], known: set[str]) -> None:
    """« ei » = 1 pour les territoires d'un empire : il en compte au moins deux cette année-là,
    ou c'est un empire connu du catalogue. Les autres États restent neutres dans la vue « Empires »."""
    counts: dict[str, int] = {}
    for f in features:
        e = f["properties"].get("e")
        if e:
            counts[e] = counts.get(e, 0) + 1
    for f in features:
        e = f["properties"].get("e")
        if e and (counts[e] >= 2 or e in known):
            f["properties"]["ei"] = 1


def feature_collection(features: list[Feature]) -> dict:
    return {"type": "FeatureCollection", "features": features}
