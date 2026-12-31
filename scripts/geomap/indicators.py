"""Lecture des indicateurs par pays (Banque mondiale, FMI, tableaux CSV, fichiers locaux).

Chaque fournisseur renvoie le même format : {"ISO3": {"v": valeur, "y": année}}.
"""

from __future__ import annotations

import csv
import io
import json
import re
from datetime import date
from pathlib import Path
from typing import Callable

Values = dict[str, dict]


def worldbank_url(code: str) -> str:
    # mrnev=1 : dernière valeur non vide pour chaque pays
    return f"https://api.worldbank.org/v2/country/all/indicator/{code}?format=json&per_page=20000&mrnev=1"


def parse_worldbank(payload) -> Values:
    if not isinstance(payload, list) or len(payload) < 2 or payload[1] is None:
        message = payload[0].get("message") if isinstance(payload, list) and payload else payload
        raise ValueError(f"réponse Banque mondiale inattendue : {message}")
    out: Values = {}
    for row in payload[1]:
        iso3, value = row.get("countryiso3code"), row.get("value")
        if iso3 and value is not None:
            out[iso3] = {"v": value, "y": int(row["date"])}
    return out


def imf_url(code: str) -> str:
    # la v1 renvoie 404 depuis fin 2026 ; la v2 garde le même format
    return f"https://www.imf.org/external/datamapper/api/v2/{code}"


def imf_max_year(payload, code: str, today: date) -> int:
    """Dernière année réelle : celle avant la première année de projection annoncée par le FMI."""
    projection = (payload.get("indicators") or {}).get(code, {}).get("projection-year")
    return int(projection) - 1 if projection else today.year - 1


def parse_imf(payload, code: str, max_year: int) -> Values:
    """Le FMI publie aussi des projections : on garde la dernière année <= max_year."""
    series = payload["values"][code]
    out: Values = {}
    for iso3, by_year in series.items():
        if not iso3 or not isinstance(by_year, dict):
            continue  # la v2 contient une entrée vide ("": null)
        years = [int(y) for y, v in by_year.items() if v is not None and int(y) <= max_year]
        if years:
            y = max(years)
            out[iso3] = {"v": by_year[str(y)], "y": y}
    return out


def parse_file(data: dict, field: str) -> Values:
    year = data.get("year")
    return {
        iso3: {"v": row[field], "y": year}
        for iso3, row in data["values"].items()
        if row.get(field) is not None
    }


ISO3 = re.compile(r"^[A-Z]{3}$")


def _number(text: str | None) -> float | None:
    try:
        return float(text) if text not in (None, "") else None
    except ValueError:
        return None  # « W » (secret), « NA », « — »… : pas de chiffre


def _matches(row: dict, where: dict) -> bool:
    """where : {"colonne": "valeur"} ou {"colonne": ["valeur 1", "valeur 2"]}."""
    return all(row.get(k) in (v if isinstance(v, list) else [v]) for k, v in where.items())


def parse_table(text: str, spec: dict, names: dict[str, str] | None = None) -> Values:
    """Tableau CSV : une ligne par pays et par année.

    spec : value (colonne du chiffre), year (colonne de l'année), iso (colonne du code ISO)
    ou country (colonne du nom, traduit par `names`), where (lignes à garder),
    share_of {"column", "value"} : la ligne « monde » → on calcule la part du pays en %.
    Pour chaque pays, on garde la dernière année qui a un chiffre (et un total mondial).
    """
    reader = csv.DictReader(io.StringIO(text))
    if isinstance(spec["value"], int):  # numéro de colonne : quand son nom change selon la série (OWID)
        spec = {**spec, "value": reader.fieldnames[spec["value"]]}
    rows = [r for r in reader if _matches(r, spec.get("where", {}))]
    share = spec.get("share_of")
    world: dict[int, float] = {}
    by_country: dict[str, dict[int, float]] = {}
    for r in rows:
        year, value = _number(r.get(spec["year"])), _number(r.get(spec["value"]))
        if year is None or value is None:
            continue
        year = int(year)
        if share and r.get(share["column"]) == share["value"]:
            world[year] = value
            continue
        iso = r.get(spec["iso"]) if "iso" in spec else (names or {}).get(r.get(spec["country"], ""))
        if not iso or not ISO3.match(iso):
            continue  # régions, « autres pays », agrégats (OWID_WRL…)
        years = by_country.setdefault(iso, {})
        if year in years:
            raise ValueError(f"plusieurs lignes pour {iso} en {year} : précise « where » dans le catalogue")
        years[year] = value
    if share and not world:
        raise ValueError(f"aucune ligne « {share['value']} » pour calculer les parts")
    out: Values = {}
    for iso, years in by_country.items():
        usable = [y for y in years if not share or world.get(y)]
        if not usable:
            continue
        y = max(usable)
        v = years[y] / world[y] * 100 if share else years[y]
        out[iso] = {"v": round(v, 3), "y": y}
    return out


def largest_of(computed: dict[str, Values], ids: list[str]) -> Values:
    """Pour chaque pays, l'indicateur de la liste qui a la plus grande valeur (ex. religion majoritaire)."""
    out: Values = {}
    for ind in ids:
        for iso, d in computed.get(ind, {}).items():
            if iso not in out or d["v"] > out[iso]["share"]:
                out[iso] = {"v": ind, "y": d["y"], "share": d["v"]}
    if not out:
        raise ValueError(f"aucun des indicateurs {ids} n'est disponible")
    return {iso: {"v": d["v"], "y": d["y"], "p": round(d["share"], 1)} for iso, d in out.items()}


def from_profiles(profiles: dict, field: str) -> Values:
    """Valeur tirée des fiches pays (profiles.json) : nombre, catégorie, ou {"n", "v", "y"}."""
    out: Values = {}
    for iso, entry in profiles.items():
        value = entry.get(field)
        if isinstance(value, dict):
            out[iso] = {"v": value["v"], "y": value.get("y"), **({"n": value["n"]} if "n" in value else {})}
        elif value is not None:
            out[iso] = {"v": value, "y": None}
    if not out:
        raise ValueError(f"aucune fiche pays n'a « {field} » (construire d'abord 'profiles')")
    return out


def load_indicator(spec: dict, *, get_json: Callable[[str], object], repo_root: Path,
                   today: date | None = None, get_text: Callable[..., str] | None = None,
                   profiles: dict | None = None, computed: dict | None = None) -> Values:
    """`get_json(url)` et `get_text(url, max_age_days)` sont injectés : ils gèrent le cache
    et le réseau, ce module n'en sait rien. `computed` : indicateurs déjà calculés (pour « largest »)."""
    provider = spec["provider"]
    if provider == "worldbank":
        return parse_worldbank(get_json(worldbank_url(spec["code"])))
    if provider == "imf":
        payload = get_json(imf_url(spec["code"]))
        max_year = imf_max_year(payload, spec["code"], today or date.today())
        return parse_imf(payload, spec["code"], max_year)
    if provider == "table":
        names = None
        if "names" in spec:
            names = json.loads((repo_root / spec["names"]).read_text(encoding="utf-8"))["names"]
        return parse_table(get_text(spec["url"], spec.get("max_age_days")), spec, names)
    if provider == "largest":
        return largest_of(computed or {}, spec["of"])
    if provider == "profile":
        return from_profiles(profiles or {}, spec["field"])
    if provider == "file":
        data = json.loads((repo_root / spec["path"]).read_text(encoding="utf-8"))
        return parse_file(data, spec["field"])
    raise ValueError(f"fournisseur inconnu : {provider}")
