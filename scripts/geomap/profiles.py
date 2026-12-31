"""Fiches par pays : peuples et religions en détail (CIA World Factbook), colonisation (COLDAT).

Chaque fonction renvoie {"ISO3": {...}} ; build_data.py fusionne le tout dans profiles.json.
"""

from __future__ import annotations

import csv
import html
import io
import json
import re
import zipfile

TRAILING_YEAR = re.compile(r"\s*\(([^()]*?\b(\d{4})\b[^()]*)\)\s*$")
SHARE = re.compile(
    r"^(?P<name>.*?)[\s(]*(?P<approx>approximately |about |nearly |less than |<)?\s*"
    r"(?P<p>\d+(?:\.\d+)?)(?:\s*-\s*(?P<p2>\d+(?:\.\d+)?))?\s*%\)?(?P<rest>.*)$"
)
# groupes qui ne comptent pas comme « groupe majoritaire »
NOT_A_GROUP = re.compile(r"^(other|others|unspecified|and other|none|unknown|not specified)\b", re.I)


def clean(text: str | None) -> str:
    """Retire les balises et entités HTML de la CIA (« C&ocirc;te » → « Côte »)."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text or ""))).strip()


def split_top(text: str) -> list[str]:
    """Coupe sur les virgules et points-virgules qui ne sont pas entre parenthèses."""
    parts, depth, current = [], 0, ""
    for ch in text:
        depth += (ch == "(") - (ch == ")")
        if ch in ",;" and depth == 0:
            parts.append(current.strip())
            current = ""
        else:
            current += ch
    if current.strip():
        parts.append(current.strip())
    return [p for p in parts if p]


def translate_words(text: str, words: dict[str, str]) -> str:
    """Traduit mot à mot les termes connus d'une précision (« Shia 61-64% » → « chiites 61-64% »)."""
    for en, fr in sorted(words.items(), key=lambda kv: -len(kv[0])):
        text = re.sub(rf"(?<![\w-]){re.escape(en)}(?![\w-])", fr, text, flags=re.I)
    return text


def parse_shares(text: str | None, words: dict[str, str], limit: int = 12, detail_words: dict | None = None) -> dict | None:
    """« Hausa 30%, Yoruba 15.5%, other 24.9% (2018 est.) » → éléments, pourcentages et année.

    Les noms connus de `words` sont traduits en français, les autres restent en anglais.
    """
    t = clean(text)
    if not t:
        return None
    year = None
    m = TRAILING_YEAR.search(t)
    if m and ("est" in m.group(1) or re.fullmatch(r"\d{4}", m.group(1).strip())):
        year = int(m.group(2))
        t = t[: m.start()].strip()
    items = []
    for part in split_top(t):
        m = SHARE.match(part)
        if m and m.group("name").count("(") > m.group("name").count(")"):
            m = None  # le pourcentage est dans la précision : « Muslim (citizens are 85-90% Sunni…) »
        name = (m.group("name") if m else part).strip(" ,(")
        detail = ""
        inner = re.match(r"^(.*?)\s*\((.*)\)$", name)  # « Muslim (official) » : le nom, puis la précision
        if inner and inner.group(1).lower() in words:
            name, detail = inner.group(1), inner.group(2)
        if m and m.group("rest").strip(" ()"):
            detail = "; ".join(x for x in (detail, m.group("rest").strip(" ()")) if x)
        key = re.sub(r"\s+", " ", name.lower())
        item = {"n": words.get(key, name)}
        if detail:
            item["d"] = translate_words(detail, detail_words or {})
        if m:
            low, high = float(m.group("p")), m.group("p2")
            item["p"] = ("<" if m.group("approx") in ("less than ", "<") else "") + m.group("p") + (f"-{high}" if high else "")
            item["v"] = (low + float(high)) / 2 if high else low
        if name:
            items.append(item)
    if not items:
        return None
    return {"items": items[:limit], "year": year}


def top_group(shares: dict | None) -> dict | None:
    """Plus grand groupe nommé (sans « autres », « non précisé »), avec son pourcentage."""
    best = None
    for it in (shares or {}).get("items", []):
        if "v" in it and not NOT_A_GROUP.match(it["n"]) and it["n"] not in ("autres", "non précisé"):
            if best is None or it["v"] > best["v"]:
                best = it
    return best


def factbook_profiles(zip_bytes: bytes, codes: dict[str, str], words: dict) -> dict:
    """Archive du dépôt factbook.json → {ISO3: {"ethnies": …, "religions": …}}.

    codes : {"europe/fr": "FRA"} (la CIA n'utilise pas les codes ISO).
    """
    out = {}
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as z:
        for member in z.namelist():
            parts = member.rstrip("/").split("/")
            if len(parts) < 3 or not member.endswith(".json"):
                continue
            iso = codes.get(f"{parts[-2]}/{parts[-1][:-5]}")
            if not iso:
                continue
            people = json.loads(z.read(member)).get("People and Society", {})
            entry = {}
            for key, field, dictionary in (("ethnies", "Ethnic groups", "ethnies"), ("religions", "Religions", "religions")):
                shares = parse_shares((people.get(field) or {}).get("text"), words.get(dictionary, {}),
                                      detail_words=words.get("precisions", {}))
                if shares:
                    entry[key] = shares
            top = top_group(entry.get("ethnies"))
            if top:
                entry["ethnie_majoritaire"] = {"n": top["n"], "v": top["v"], "y": entry["ethnies"]["year"]}
            if entry:
                out[iso] = entry
    return out


def colonial_profiles(text: str, names: dict[str, str], empires: dict[str, str]) -> dict:
    """COLDAT (format large) → {ISO3: {"colonisation": [{"e": "france", "de": 1836, "a": 1962}], …}}.

    Dates : moyenne des sources réunies par COLDAT (« _mean »), sinon la plus tardive (« _max »).
    """
    def year(row, kind, empire):
        for suffix in ("mean", "max"):
            v = row.get(f"col{kind}.{empire}_{suffix}")
            if v not in (None, "", "NA"):
                return round(float(v))
        return None

    out = {}
    for row in csv.DictReader(io.StringIO(text)):
        iso = names.get(row["country"])
        if not iso:
            continue
        periods = []
        for empire in empires:
            if row.get(f"col.{empire}") == "1":
                periods.append({"e": empire, "de": year(row, "start", empire), "a": year(row, "end", empire)})
        if not periods:
            continue
        periods.sort(key=lambda p: p["de"] or 0)
        last = max(periods, key=lambda p: p["a"] or 0)
        covered = set()
        for p in periods:
            if p["de"] and p["a"]:
                covered.update(range(p["de"], p["a"]))
        out[iso] = {"colonisation": periods, "colonisateur": last["e"], "annees_coloniales": len(covered)}
    return out


def merge(*parts: dict) -> dict:
    out: dict = {}
    for part in parts:
        for iso, entry in part.items():
            out.setdefault(iso, {}).update(entry)
    return dict(sorted(out.items()))
