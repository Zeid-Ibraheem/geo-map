#!/usr/bin/env python3
"""Prépare les données de la carte à partir de web/catalog.json.

Télécharge chaque source (avec cache), la filtre et l'allège, puis écrit dans web/data/ :
  countries.json            contours des pays (codes ISO, nom)
  <id>.json                 une couche par fichier
  history/<année>.json      frontières historiques
  layers.json               couches prêtes (la page n'affiche que celles-ci)
  stats.json                indicateurs par pays (PIB, dette, ogives…)
  report.json               ce qui a échoué ou attend un fichier manuel
et la bibliothèque MapLibre dans web/vendor/ (version figée dans le catalogue).

Exemples :
  python3 scripts/build_data.py                         # tout
  python3 scripts/build_data.py --only ports            # une seule couche
  python3 scripts/build_data.py --only stats --refresh  # retélécharge les indicateurs
  python3 scripts/build_data.py --tolerant              # sur GitHub : une source en panne ne bloque pas la publication
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from geomap import profiles as prof  # noqa: E402
from geomap import transform as tf  # noqa: E402
from geomap.fetch import fetch  # noqa: E402
from geomap.indicators import load_indicator  # noqa: E402
from geomap.sources import ManualFileMissing, read_features  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
WEB = REPO / "web"
DATA = WEB / "data"


def write_json(path: Path, data) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
    return len(text.encode())


def read_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def load_countries(spec: dict, get_path) -> list[dict]:
    raw = json.loads(get_path(spec["url"]).read_text(encoding="utf-8"))
    features = tf.prepare_countries(raw["features"], spec["id_props"], spec["name_props"], spec.get("iso2_props"))
    return tf.transform_features(features, precision=spec.get("precision"))


def build_stats(indicators: list[dict], get_json, get_text, previous: dict, profiles: dict | None = None) -> tuple[dict, list[str]]:
    """Un indicateur en échec garde sa version précédente au lieu de disparaître."""
    out, errors = {}, []
    for spec in indicators:
        try:
            values = load_indicator(spec, get_json=get_json, get_text=get_text, repo_root=REPO,
                                    profiles=profiles, computed=out)
            if not values:
                raise ValueError("aucune valeur reçue")
            out[spec["id"]] = values
            print(f"  ok      indicateur {spec['id']:<22} {len(values)} pays")
        except Exception as exc:  # noqa: BLE001 — on veut continuer avec les autres
            errors.append(f"indicateur {spec['id']} : {exc}")
            kept = spec["id"] in previous
            if kept:
                out[spec["id"]] = previous[spec["id"]]
            print(f"  ÉCHEC   indicateur {spec['id']:<22} {'(ancienne version conservée) ' if kept else ''}{exc}")
    return out, errors


def vendor_maplibre(version: str, get_path) -> None:
    base = f"https://unpkg.com/maplibre-gl@{version}/dist/"
    for name in ("maplibre-gl.js", "maplibre-gl.css"):
        target = WEB / "vendor" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(get_path(base + name).read_bytes())


def write_summary(errors: list[str], waiting: list[str], manifest: dict) -> None:
    """Résumé lisible dans l'onglet Actions de GitHub (variable fournie par GitHub)."""
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary:
        return
    lines = [f"## Données de la carte : {len(manifest)} couches prêtes", ""]
    if errors:
        lines += ["### Échecs", *[f"- {e}" for e in errors], ""]
    if waiting:
        lines += ["### En attente d'un fichier manuel", *[f"- {w}" for w in waiting], ""]
    with open(summary, "a", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--catalog", type=Path, default=WEB / "catalog.json")
    parser.add_argument("--cache-dir", type=Path, default=REPO / ".cache")
    parser.add_argument("--manual-dir", type=Path, default=REPO / "manual-data",
                        help="dossier des fichiers téléchargés à la main (défaut : manual-data/)")
    parser.add_argument("--only", nargs="+", metavar="ID",
                        help="ne construire que ces couches (ou 'countries', 'history', 'profiles', 'stats', 'vendor')")
    parser.add_argument("--refresh", action="store_true", help="ignorer le cache et retélécharger")
    parser.add_argument("--offline", action="store_true", help="n'utiliser que le cache, aucun accès réseau")
    parser.add_argument("--tolerant", action="store_true", help="terminer sans erreur même si des sources échouent")
    args = parser.parse_args()

    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    wanted = set(args.only) if args.only else None

    def selected(item_id: str) -> bool:
        return wanted is None or item_id in wanted

    def get_path(url: str, max_age_days: float | None = None) -> Path:
        return fetch(url, args.cache_dir, refresh=args.refresh, offline=args.offline, max_age_days=max_age_days)

    def get_json(url: str):
        return json.loads(get_path(url).read_text(encoding="utf-8"))

    def get_text(url: str, max_age_days: float | None = None) -> str:
        return get_path(url, max_age_days).read_text(encoding="utf-8-sig")

    countries_cache: list[dict] = []

    def countries() -> list[dict]:
        if not countries_cache:
            countries_cache.extend(load_countries(catalog["countries"], get_path))
        return countries_cache

    errors: list[str] = []
    waiting: list[str] = []

    def step(label: str, action) -> bool:
        try:
            size = action()
            suffix = f"{size / 1e6:6.2f} Mo" if isinstance(size, int) else ""
            print(f"  ok      {label:<28} {suffix}")
            return True
        except ManualFileMissing as exc:
            waiting.append(f"{label} : {exc}")
            print(f"  ATTENTE {label:<28} fichier manuel absent (voir la fin)")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{label} : {exc}")
            print(f"  ÉCHEC   {label:<28} {exc}")
        return False

    print("Préparation des données…")
    if selected("vendor"):
        version = catalog["map"]["maplibre_version"]
        step(f"maplibre {version}", lambda: vendor_maplibre(version, get_path))
    if selected("countries"):
        step("countries", lambda: write_json(DATA / "countries.json", tf.feature_collection(countries())))

    manifest_path = DATA / "layers.json"
    manifest = read_json(manifest_path, {})
    known = {ov["id"] for ov in catalog["overlays"]} | {"history"}
    manifest = {k: v for k, v in manifest.items() if k in known}  # oublie les couches retirées du catalogue

    for layer in catalog["overlays"]:
        if "live" in layer or "raster" in layer or not selected(layer["id"]):
            continue  # couches en direct et images : lues par le navigateur, rien à préparer

        def build(layer=layer) -> int:
            features = read_features(layer["source"], get_path, args.manual_dir, REPO, countries)
            if not features:
                raise ValueError("aucun objet après filtrage")
            size = write_json(DATA / f"{layer['id']}.json", tf.feature_collection(features))
            manifest[layer["id"]] = {"features": len(features)}
            return size

        step(layer["id"], build)

    history = catalog.get("history")
    if history and selected("history"):
        views = history.get("views", {})
        religions = (tf.ReligionTable(read_json(REPO / views["religions"]["table"], {}), views["religions"].get("max_year"))
                     if "religions" in views else None)
        empires = read_json(REPO / views["empires"]["aliases"], {}) if "empires" in views else {}
        done = []
        for year in history["years"]:
            def build_year(year=year) -> int:
                src = {**history["source"], "url": history["source"]["url"].replace("{year}", year)}
                features = read_features(src, get_path, args.manual_dir, REPO)
                when = tf.history_year(year)
                for f in features:
                    p = f["properties"]
                    p["c"] = tf.stable_index(p.get("NAME"), 10)  # même pays = même couleur d'une année à l'autre
                    p["e"] = tf.empire_of(p, empires)             # empire dont il dépend
                    p["ec"] = tf.stable_index(p["e"], 10)
                    p["a"] = round(tf.area_km2(f.get("geometry")))  # pour classer la légende
                    family = religions.family(p.get("NAME"), when) if religions else None
                    if family:
                        p["r"] = family
                tf.flag_empires(features, set(views.get("empires", {}).get("colors", {})))
                return write_json(DATA / "history" / f"{year}.json", tf.feature_collection(features))
            if step(f"frontières {year}", build_year):
                done.append(year)
        if done:
            manifest["history"] = {"years": done}
    write_json(manifest_path, manifest)

    profiles_spec = catalog.get("profiles")
    profiles_data: dict = read_json(DATA / "profiles.json", {})
    if profiles_spec and selected("profiles"):
        def build_profiles() -> int:
            nonlocal profiles_data
            words = read_json(REPO / profiles_spec["translations"], {})
            fb, col = profiles_spec["factbook"], profiles_spec["colonial"]
            parts = [
                prof.factbook_profiles(get_path(fb["url"]).read_bytes(), read_json(REPO / fb["codes"], {})["codes"], words),
                prof.colonial_profiles((REPO / col["path"]).read_text(encoding="utf-8"),
                                       read_json(REPO / col["names"], {})["names"], col["empires"]),
            ]
            profiles_data = prof.merge(*parts)
            return write_json(DATA / "profiles.json", profiles_data)
        step("fiches pays (peuples, religions, colonisation)", build_profiles)

    alliances = catalog["map"].get("alliances_file")
    if alliances and selected("countries"):  # la fiche pays affiche les alliances de chaque pays
        step("alliances", lambda: write_json(DATA / "alliances.json", read_json(REPO / alliances, {})))

    if selected("stats"):
        stats_path = DATA / "stats.json"
        previous = read_json(stats_path, {"indicators": {}})["indicators"]
        indicators, stat_errors = build_stats(catalog["indicators"], get_json, get_text, previous, profiles_data)
        errors += stat_errors
        write_json(stats_path, {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "indicators": indicators,
        })

    write_json(DATA / "report.json", {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "errors": errors,
        "waiting": waiting,
    })
    write_summary(errors, waiting, manifest)

    if waiting:
        print(f"\n{len(waiting)} couche(s) en attente d'un fichier téléchargé à la main :")
        for w in waiting:
            print("  -", w)
    if errors:
        print(f"\n{len(errors)} erreur(s) :")
        for e in errors:
            print("  -", e)
        return 0 if args.tolerant else 1
    print("\nTerminé." + (" (couches manuelles en attente, voir ci-dessus)" if waiting else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
