"""Tests du script de données : python3 -m unittest discover tests"""

import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

from geomap import transform as tf  # noqa: E402
from geomap.sources import ManualFileMissing, read_features  # noqa: E402
from geomap.indicators import load_indicator, parse_imf, parse_worldbank  # noqa: E402

REPO = Path(__file__).resolve().parent.parent


class TransformTests(unittest.TestCase):
    def test_keep_and_props(self):
        feats = [
            {"type": "Feature", "geometry": None, "properties": {"featurecla": "Admin-0 capital", "name": "Paris", "x": 1}},
            {"type": "Feature", "geometry": None, "properties": {"featurecla": "Populated place", "name": "Nancy", "x": 2}},
        ]
        kept = tf.select_props(tf.apply_filters(feats, [{"prop": "featurecla", "in": ["Admin-0 capital"]}]), ["name"])
        self.assertEqual([f["properties"] for f in kept], [{"name": "Paris"}])

    def test_regex_filters(self):
        feats = [{"type": "Feature", "geometry": None, "properties": {"name": n}} for n in ("Ramstein Air Base", "Nancy-Essey", None)]
        mil = [{"prop": "name", "regex": "air base"}]
        self.assertEqual([f["properties"]["name"] for f in tf.apply_filters(feats, mil)], ["Ramstein Air Base"])
        civil = [{**mil[0], "negate": True}]
        self.assertEqual([f["properties"]["name"] for f in tf.apply_filters(feats, civil)], ["Nancy-Essey", None])

    def test_points_from_records_skips_missing(self):
        pts = tf.points_from_records([{"Latitude": 48.7, "Longitude": 6.2, "Name": "A"}, {"Latitude": None, "Longitude": 1}], "Latitude", "Longitude")
        self.assertEqual(len(pts), 1)
        self.assertEqual(pts[0]["geometry"]["coordinates"], [6.2, 48.7])
        self.assertEqual(pts[0]["properties"], {"Name": "A"})

    def test_simplify_removes_collinear_points(self):
        line = [[0, 0], [1, 0.0001], [2, 0], [3, 5]]
        self.assertEqual(tf.simplify_line(line, 0.01), [[0, 0], [2, 0], [3, 5]])

    def test_simplify_keeps_small_rings_valid(self):
        ring = [[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]]
        geom = tf.transform_geometry({"type": "Polygon", "coordinates": [ring]}, precision=None, simplify=1)
        self.assertGreaterEqual(len(geom["coordinates"][0]), 4)

    def test_precision(self):
        geom = tf.transform_geometry({"type": "Point", "coordinates": [1.23456, 2.98765]}, precision=2, simplify=None)
        self.assertEqual(geom["coordinates"], [1.23, 2.99])

    def test_empty_geometry(self):
        geom = tf.transform_geometry({"type": "MultiLineString", "coordinates": [[]]}, precision=3, simplify=0.01)
        self.assertEqual(geom["coordinates"], [[]])

    def test_countries_iso_fallback(self):
        feats = [{"type": "Feature", "geometry": None, "properties": {"ISO_A3_EH": "-99", "ADM0_A3": "KOS", "NAME_FR": None, "NAME": "Kosovo"}}]
        out = tf.prepare_countries(feats, ["ISO_A3_EH", "ADM0_A3"], ["NAME_FR", "NAME"])
        self.assertEqual(out[0]["properties"], {"iso3": "KOS", "name": "Kosovo"})


class SourceTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = Path(tempfile.mkdtemp())

    def test_csv_points_with_numbers(self):
        csv_file = self.tmp / "plants.csv"
        csv_file.write_text("name,latitude,longitude,capacity_mw,primary_fuel\nA,48.7,6.2,1300.0,Nuclear\nB,,1,5,Gas\nC,10,20,,Gas\n")
        src = {"url": "x", "format": "csv-points", "lat": "latitude", "lon": "longitude", "numeric": ["capacity_mw"],
               "filters": [{"prop": "primary_fuel", "in": ["Gas"]}]}
        feats = read_features(src, lambda url, **_: csv_file, self.tmp, REPO)
        self.assertEqual([f["properties"] for f in feats], [{"name": "C", "capacity_mw": None, "primary_fuel": "Gas"}])

    def test_manual_zip(self):
        import json
        import zipfile
        manual = self.tmp / "manual"
        manual.mkdir()
        gj = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}, "properties": {"Name": "Druzhba"}}]}
        with zipfile.ZipFile(manual / "GEM-GGIT-2026.zip", "w") as z:
            z.writestr("GGIT/pipelines.geojson", json.dumps(gj))
            z.writestr("GGIT/terminals.geojson", json.dumps({"type": "FeatureCollection", "features": []}))
        src = {"manual": {"file": "*GGIT*", "member": "*pipeline*.geojson", "how": "test"}}
        self.assertEqual(read_features(src, None, manual, REPO)[0]["properties"]["Name"], "Druzhba")
        with self.assertRaises(ManualFileMissing):
            read_features({"manual": {"file": "*GOIT*", "how": "test"}}, None, manual, REPO)

    def test_repo_file(self):
        feats = read_features({"path": "static-data/chokepoints.geojson"}, None, self.tmp, REPO)
        self.assertEqual(len(feats), 10)


class NewSourceTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.tmp = Path(tempfile.mkdtemp())

    def test_overpass_points_and_lines(self):
        import json
        from geomap.sources import overpass_features, overpass_url
        payload = {"elements": [
            {"type": "node", "id": 1, "lat": 48.7, "lon": 6.2, "tags": {"name": "Raffinerie A"}},
            {"type": "way", "id": 2, "center": {"lat": 10, "lon": 20}, "tags": {"name": "Base B"}},
            {"type": "way", "id": 3, "geometry": [{"lat": 0, "lon": 0}, {"lat": 1, "lon": 1}], "tags": {"name": "Gazoduc C"}},
        ]}
        feats = overpass_features(payload)
        self.assertEqual([f["geometry"]["type"] for f in feats], ["Point", "Point", "LineString"])
        self.assertEqual(feats[1]["geometry"]["coordinates"], [20, 10])
        self.assertEqual(feats[0]["properties"]["osm"], "node/1")
        content = self.tmp / "op.json"
        content.write_text(json.dumps(payload))
        points = read_features({"overpass": "nwr[x];", "props": ["name"]}, lambda url, **_: content, self.tmp, REPO)
        self.assertEqual([f["properties"]["name"] for f in points], ["Raffinerie A", "Base B"])
        lines = read_features({"overpass": "way[x];", "geometry": "line"}, lambda url, **_: content, self.tmp, REPO)
        self.assertEqual(len(lines), 1)
        self.assertIn("out%20tags%20center", overpass_url("nwr[x];"))
        self.assertIn("out%20tags%20geom", overpass_url("way[x];", "line"))

    def test_several_urls_with_zip(self):
        import zipfile
        z = self.tmp / "ged.zip"
        with zipfile.ZipFile(z, "w") as archive:
            archive.writestr("GEDEvent_v26_1.csv", "year,latitude,longitude,best\n2024,1,2,10\n2010,3,4,5\n")
        plain = self.tmp / "candidate.csv"
        plain.write_text("year,latitude,longitude,best\n2026,5,6,1\n")
        files = {"a": z, "b": plain}
        src = {"urls": ["a", "b"], "zip_member": "*.csv", "format": "csv-points", "lat": "latitude", "lon": "longitude",
               "numeric": ["year", "best"], "filters": [{"prop": "year", "regex": "^(202[0-9])$"}]}
        feats = read_features(src, lambda url, **_: files[url], self.tmp, REPO)
        self.assertEqual([f["properties"]["year"] for f in feats], [2024, 2026])

    def test_alliances(self):
        countries = [{"type": "Feature", "geometry": None, "properties": {"iso3": c, "name": c}} for c in ("FRA", "ARM", "RUS", "CHE")]
        feats = read_features({"alliance": "otsc", "path": "static-data/alliances-2026.json"}, None, self.tmp, REPO, lambda: countries)
        self.assertEqual({f["properties"]["iso3"]: f["properties"]["statut"] for f in feats}, {"ARM": "gelé", "RUS": "membre"})
        import json
        data = json.loads((REPO / "static-data/alliances-2026.json").read_text())
        self.assertEqual(len(data["alliances"]["otan"]["members"]), 32)
        self.assertEqual(len(data["alliances"]["ue"]["members"]), 27)

    def test_overpass_fallback_server(self):
        import json
        from geomap.sources import OVERPASS_ENDPOINTS
        content = self.tmp / "op2.json"
        content.write_text(json.dumps({"elements": [{"type": "node", "id": 9, "lat": 1, "lon": 2, "tags": {"name": "Base"}}]}))
        tried = []

        def get_path(url, **_):
            tried.append(url.split("?")[0])
            if url.startswith(OVERPASS_ENDPOINTS[0]):
                raise OSError("HTTP Error 504: Gateway Timeout")
            return content

        feats = read_features({"overpass": "nwr[x];"}, get_path, self.tmp, REPO)
        self.assertEqual(feats[0]["properties"]["name"], "Base")
        self.assertEqual(tried, OVERPASS_ENDPOINTS[:2])

    def test_overpass_bad_answer_goes_to_next_server(self):
        import json
        from geomap.sources import OVERPASS_ENDPOINTS
        html = self.tmp / "busy.html"
        html.write_text("<html>Server busy</html>")
        partial = self.tmp / "partial.json"
        partial.write_text(json.dumps({"elements": [], "remark": "runtime error: Query timed out in \"query\" at line 1"}))
        good = self.tmp / "good.json"
        good.write_text(json.dumps({"elements": [{"type": "node", "id": 1, "lat": 1, "lon": 2, "tags": {"name": "Base"}}]}))
        answers = dict(zip(OVERPASS_ENDPOINTS, [html, partial, good]))
        feats = read_features({"overpass": "nwr[x];"}, lambda url, **_: answers[url.split("?")[0]], self.tmp, REPO)
        self.assertEqual(feats[0]["properties"]["name"], "Base")
        self.assertFalse(html.exists())  # la mauvaise réponse est retirée du cache
        self.assertFalse(partial.exists())

    def test_aggregate_points(self):
        pts = [
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [36.21, 33.51]}, "properties": {"year": 2021, "best": 3, "type_of_violence": 1, "country": "Syrie"}},
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [36.25, 33.55]}, "properties": {"year": 2024, "best": 7, "type_of_violence": 1, "country": "Syrie"}},
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [36.22, 33.52]}, "properties": {"year": 2023, "best": 1, "type_of_violence": 3, "country": "Syrie"}},
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [37.9, 33.5]}, "properties": {"year": 2022, "best": 2, "type_of_violence": 1, "country": "Syrie"}},
        ]
        spec = {"grid": 0.1, "by": ["type_of_violence"], "sum": ["best"], "count": "events", "min": ["year"], "max": ["year"], "first": ["country"]}
        out = tf.aggregate_points(pts, spec)
        self.assertEqual(len(out), 3)
        cell = next(f for f in out if f["properties"]["events"] == 2)
        self.assertEqual(cell["properties"], {"type_of_violence": 1, "best": 10, "country": "Syrie", "year_min": 2021, "year_max": 2024, "events": 2})
        self.assertAlmostEqual(cell["geometry"]["coordinates"][0], 36.23)

    def test_label_point_stays_inside_a_crescent(self):
        # mer en « C » : son centre géométrique tombe dehors (sur la « terre »), pas le point d'étiquette
        ring = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 8], [10, 8], [10, 10], [0, 10], [0, 0]]
        feats = tf.label_points([{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"name": "Mer"}}])
        x, y = feats[0]["geometry"]["coordinates"]
        self.assertTrue(0 < x < 2 and 0 < y < 10, (x, y))
        self.assertEqual(feats[0]["properties"], {"name": "Mer"})

    def test_label_point_uses_largest_part(self):
        small = [[[50, 50], [51, 50], [51, 51], [50, 51], [50, 50]]]
        big = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]
        feats = tf.label_points([{"type": "Feature", "geometry": {"type": "MultiPolygon", "coordinates": [small, big]}, "properties": {}}])
        x, y = feats[0]["geometry"]["coordinates"]
        self.assertAlmostEqual(x, 5, delta=0.2)
        self.assertAlmostEqual(y, 5, delta=0.2)

    def test_label_source_with_capitalize(self):
        import json
        gj = self.tmp / "mers.geojson"
        ring = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]
        gj.write_text(json.dumps({"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"name_fr": "mer Noire", "x": 1}}]}))
        src = {"url": "x", "props": ["name_fr"], "capitalize": ["name_fr"], "label_points": True, "precision": 1}
        feats = read_features(src, lambda url, **_: gj, self.tmp, REPO)
        self.assertEqual(feats[0]["properties"], {"name_fr": "Mer Noire"})
        self.assertEqual(feats[0]["geometry"], {"type": "Point", "coordinates": [2.0, 2.0]})

    def test_latest_dated_file(self):
        import io
        import json
        import urllib.error
        published = self.tmp / "front.geojson"
        published.write_text(json.dumps({"type": "FeatureCollection", "features": [
            {"type": "Feature", "geometry": {"type": "Point", "coordinates": [37, 48]}, "properties": {}}]}))
        asked = []

        def get_path(url, **_):
            asked.append(url)
            if "20261230" in url:  # pas encore publié aujourd'hui
                raise urllib.error.HTTPError(url, 404, "Not Found", None, io.BytesIO())
            return published

        src = {"latest": {"url": "https://x/data_{date}.geojson", "date_format": "%Y%m%d", "days": 5, "date_prop": "date"}, "props": []}
        feats = read_features(src, get_path, self.tmp, REPO, today=date(2026, 12, 30))
        self.assertEqual(feats[0]["properties"], {"date": "2026-12-29"})
        self.assertEqual(asked, ["https://x/data_20261230.geojson", "https://x/data_20261229.geojson"])

    def test_latest_dated_file_gives_up(self):
        import io
        import urllib.error

        def missing(url, **_):
            raise urllib.error.HTTPError(url, 404, "Not Found", None, io.BytesIO())

        src = {"latest": {"url": "https://x/{date}.geojson", "days": 3}}
        with self.assertRaisesRegex(ValueError, "3 derniers jours"):
            read_features(src, missing, self.tmp, REPO, today=date(2026, 12, 30))

    def test_stable_index(self):
        self.assertEqual(tf.stable_index("France", 10), tf.stable_index("France", 10))
        self.assertTrue(0 <= tf.stable_index("Empire ottoman", 10) < 10)
        self.assertEqual(tf.stable_index(None, 10), 0)


class FetchTests(unittest.TestCase):
    def test_stale_copy_used_when_download_fails(self):
        import os
        import tempfile
        import time
        from geomap import fetch as fetch_mod
        cache = Path(tempfile.mkdtemp())
        url = "https://exemple.invalid/donnees.json"
        old = fetch_mod.cache_path(cache, url)
        old.write_text("ancien")
        os.utime(old, (time.time() - 40 * 86400,) * 2)
        original = fetch_mod._download
        fetch_mod._download = lambda u, t: (_ for _ in ()).throw(OSError("réseau coupé"))
        try:
            self.assertEqual(fetch_mod.fetch(url, cache, max_age_days=30).read_text(), "ancien")
        finally:
            fetch_mod._download = original


class RepoTests(unittest.TestCase):
    def test_scripts_are_executable(self):
        # un script commité sans droit d'exécution donne « Permission denied » chez l'utilisateur
        import os
        scripts = [*REPO.glob("tools/*.sh"), *REPO.glob("scripts/hooks/*"), REPO / "scripts/install-hooks.sh"]
        self.assertTrue(scripts)
        for path in scripts:
            self.assertTrue(os.access(path, os.X_OK), f"{path.relative_to(REPO)} n'est pas exécutable")


class IndicatorTests(unittest.TestCase):
    def test_worldbank(self):
        payload = [{"page": 1}, [
            {"countryiso3code": "FRA", "date": "2024", "value": 3.1e12},
            {"countryiso3code": "", "date": "2024", "value": 1},
            {"countryiso3code": "XXX", "date": "2024", "value": None},
        ]]
        self.assertEqual(parse_worldbank(payload), {"FRA": {"v": 3.1e12, "y": 2024}})

    def test_worldbank_error_message(self):
        with self.assertRaises(ValueError):
            parse_worldbank([{"message": [{"value": "Invalid indicator"}]}])

    def test_imf_ignores_projections(self):
        payload = {"values": {"GGXWDG_NGDP": {"FRA": {"2024": 113.0, "2025": 116.0, "2030": 125.0}}}}
        self.assertEqual(parse_imf(payload, "GGXWDG_NGDP", 2025), {"FRA": {"v": 116.0, "y": 2025}})

    def test_imf_v2_format(self):
        # format réel de l'API v2 : année de projection annoncée + entrée vide parasite
        payload = {
            "indicators": {"GGXWDG_NGDP": {"projection-year": 2026}},
            "values": {"GGXWDG_NGDP": {"FRA": {"2023": 109.5, "2024": 112.6, "2025": 115.5, "2026": 118.5}, "": None}},
        }
        values = load_indicator({"provider": "imf", "code": "GGXWDG_NGDP"}, get_json=lambda url: payload,
                                repo_root=REPO, today=date(2026, 11, 21))
        self.assertEqual(values, {"FRA": {"v": 115.5, "y": 2025}})

    def test_table_share_of_world(self):
        from geomap.indicators import parse_table
        text = ("country,iso_code,year,oil_production\n"
                "World,,2023,100\nWorld,,2024,200\nFrance,FRA,2023,1\nFrance,FRA,2024,\n"
                "Russia,RUS,2024,30\nEurope,OWID_EUR,2024,50\n")
        spec = {"iso": "iso_code", "year": "year", "value": "oil_production", "share_of": {"column": "country", "value": "World"}}
        # France : pas de chiffre en 2024 → on garde 2023 (part calculée sur le total mondial de 2023)
        self.assertEqual(parse_table(text, spec), {"FRA": {"v": 1.0, "y": 2023}, "RUS": {"v": 15.0, "y": 2024}})

    def test_table_with_country_names_and_where(self):
        from geomap.indicators import parse_table
        text = ("commodity,country,detail,year,value\n"
                "Cobalt,Congo (Kinshasa),Mine production,2025,230000\n"
                "Cobalt,Other countries,Mine production,2025,9100\n"
                "Cobalt,United States,Mine production,2025,W\n"
                "Cobalt,World total,Mine production: rounded,2025,310000\n"
                "Lithium,Chile,Mine production,2025,10\n")
        spec = {"country": "country", "year": "year", "value": "value",
                "where": {"commodity": "Cobalt", "detail": ["Mine production", "Mine production: rounded"]},
                "share_of": {"column": "country", "value": "World total"}}
        names = {"Congo (Kinshasa)": "COD", "United States": "USA", "Chile": "CHL"}
        self.assertEqual(parse_table(text, spec, names), {"COD": {"v": 74.194, "y": 2025}})

    def test_table_refuses_ambiguous_rows(self):
        from geomap.indicators import parse_table
        text = "iso,year,v\nFRA,2024,1\nFRA,2024,2\n"
        with self.assertRaisesRegex(ValueError, "plusieurs lignes"):
            parse_table(text, {"iso": "iso", "year": "year", "value": "v"})

    def test_country_codes_file(self):
        import json
        import re
        names = json.loads((REPO / "static-data/country-codes.json").read_text(encoding="utf-8"))["names"]
        self.assertTrue(all(re.match(r"^[A-Z]{3}$", code) for code in names.values()))
        self.assertEqual(names["Congo (Kinshasa)"], "COD")
        self.assertEqual(names["United Kingdom"], "GBR")

    def test_sipri_file(self):
        spec = {"provider": "file", "path": "static-data/nuclear-warheads-sipri-2026.json", "field": "total_inventory"}
        values = load_indicator(spec, get_json=None, repo_root=REPO, today=date(2026, 11, 21))
        self.assertEqual(len(values), 9)
        self.assertEqual(sum(v["v"] for v in values.values()), 12187)  # total publié par le SIPRI
        deployed = load_indicator({**spec, "field": "deployed"}, get_json=None, repo_root=REPO)
        self.assertEqual(sum(v["v"] for v in deployed.values()), 4012)


class ProfileTests(unittest.TestCase):
    """Peuples, religions en détail (CIA) et colonisation (COLDAT)."""

    WORDS = {"hausa": "Haoussas", "other": "autres", "arab": "Arabes", "muslim": "musulmans", "christian": "chrétiens"}

    def test_shares_with_year_ranges_and_translation(self):
        from geomap.profiles import parse_shares
        out = parse_shares("Hausa 30%, Yoruba 15.5%, Arab 75-80%, other <1% (2018 est.)", self.WORDS)
        self.assertEqual(out["year"], 2018)
        self.assertEqual(out["items"], [
            {"n": "Haoussas", "p": "30", "v": 30.0}, {"n": "Yoruba", "p": "15.5", "v": 15.5},
            {"n": "Arabes", "p": "75-80", "v": 77.5}, {"n": "autres", "p": "<1", "v": 1.0}])

    def test_shares_keep_detail_and_html_entities(self):
        from geomap.profiles import parse_shares
        out = parse_shares("Muslim (official) 95-98% (Shia 61-64%, Sunni 29-34%), C&ocirc;te 1%", self.WORDS,
                           detail_words={"Shia": "chiites", "Sunni": "sunnites", "official": "officielle"})
        self.assertEqual(out["items"][0], {"n": "musulmans", "d": "officielle; chiites 61-64%, sunnites 29-34%", "p": "95-98", "v": 96.5})
        self.assertEqual(out["items"][1]["n"], "Côte")
        # le pourcentage est dans la parenthèse : ce n'est pas la part du groupe
        inner = parse_shares("Muslim (citizens are 85-90% Sunni)", self.WORDS)
        self.assertEqual(inner["items"], [{"n": "musulmans", "d": "citizens are 85-90% Sunni"}])

    def test_top_group_skips_other(self):
        from geomap.profiles import parse_shares, top_group
        out = parse_shares("other 60%, Hausa 30%", self.WORDS)
        self.assertEqual(top_group(out)["n"], "Haoussas")

    def test_factbook_zip(self):
        import io
        import json
        import zipfile
        from geomap.profiles import factbook_profiles
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("factbook.json-abc/africa/ni.json", json.dumps({"People and Society": {
                "Ethnic groups": {"text": "Hausa 30%, other 70% (2018 est.)"}, "Religions": {"text": "Muslim 53.5%, Christian 45.9%"}}}))
            z.writestr("factbook.json-abc/africa/xx.json", "{}")
        out = factbook_profiles(buf.getvalue(), {"africa/ni": "NGA"}, {"ethnies": self.WORDS, "religions": self.WORDS})
        self.assertEqual(list(out), ["NGA"])
        self.assertEqual(out["NGA"]["ethnie_majoritaire"], {"n": "Haoussas", "v": 30.0, "y": 2018})
        self.assertEqual(out["NGA"]["religions"]["items"][1]["n"], "chrétiens")

    def test_colonial_periods(self):
        from geomap.profiles import colonial_profiles
        text = ("country,col.britain,col.france,colstart.britain_mean,colend.britain_mean,colstart.france_mean,colend.france_mean,colstart.france_max,colend.france_max\n"
                "Cameroon,1,1,1916,1961,1922,1960,NA,NA\nAlgeria,0,1,NA,NA,NA,NA,1848,1962\nFrance,0,0,NA,NA,NA,NA,NA,NA\n")
        out = colonial_profiles(text, {"Cameroon": "CMR", "Algeria": "DZA", "France": "FRA"}, {"britain": {}, "france": {}})
        self.assertEqual(out["CMR"]["colonisation"], [{"e": "britain", "de": 1916, "a": 1961}, {"e": "france", "de": 1922, "a": 1960}])
        self.assertEqual(out["CMR"]["colonisateur"], "britain")
        self.assertEqual(out["CMR"]["annees_coloniales"], 45)  # années communes comptées une fois
        self.assertEqual(out["DZA"]["colonisation"], [{"e": "france", "de": 1848, "a": 1962}])  # repli sur « _max »
        self.assertNotIn("FRA", out)


class HistoryViewTests(unittest.TestCase):
    def test_religion_by_period_and_pattern(self):
        table = tf.ReligionTable({"names": {"Persia": [[-600, "zoroastrisme"], [651, "sunnite"], [1501, "chiite"]], "Japan": "japonaises"},
                                  "patterns": [["hunter-gatherers", "traditionnelles"]]}, max_year=1914)
        self.assertEqual(table.family("Persia", tf.history_year("bc500")), "zoroastrisme")
        self.assertEqual(table.family("Persia", 1200), "sunnite")
        self.assertEqual(table.family("Persia", 1783), "chiite")
        self.assertEqual(table.family("Japan", 1600), "japonaises")
        self.assertEqual(table.family("Amazon hunter-gatherers", 1000), "traditionnelles")
        self.assertIsNone(table.family("Atlantis", 1000))
        self.assertIsNone(table.family("Japan", 1945))  # après la date limite

    def test_empire_of(self):
        empires = {"aliases": {"United Kingdom of Great Britain and Ireland": "Royaume-Uni", "France": "France"}, "ignore": ["3"]}
        self.assertEqual(tf.empire_of({"NAME": "Egypt", "SUBJECTO": "United Kingdom of Great Britain and Ireland"}, empires), "Royaume-Uni")
        self.assertEqual(tf.empire_of({"NAME": "France", "SUBJECTO": "France"}, empires), "France")
        self.assertEqual(tf.empire_of({"NAME": "Siam", "SUBJECTO": "3"}, empires), "Siam")
        self.assertEqual(tf.empire_of({"NAME": None, "SUBJECTO": None}, empires), "")

    def test_flag_empires(self):
        feats = [{"properties": {"e": "Royaume-Uni"}}, {"properties": {"e": "Royaume-Uni"}},
                 {"properties": {"e": "Siam"}}, {"properties": {"e": "Japon"}}, {"properties": {"e": ""}}]
        tf.flag_empires(feats, {"Japon"})
        self.assertEqual([f["properties"].get("ei") for f in feats], [1, 1, None, 1, None])

    def test_area(self):
        square = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]}
        self.assertAlmostEqual(tf.area_km2(square), 12364, delta=40)  # 1° × 1° à l'équateur

    def test_static_tables_match_catalog(self):
        import json
        import re
        catalog = json.loads((REPO / "web/catalog.json").read_text(encoding="utf-8"))
        views = catalog["history"]["views"]
        families = set(views["religions"]["families"])
        table = json.loads((REPO / views["religions"]["table"]).read_text(encoding="utf-8"))
        used = {r if isinstance(r, str) else f for r in table["names"].values() for f in ([r] if isinstance(r, str) else [x[1] for x in r])}
        used |= {f for _, f in table["patterns"]}
        self.assertEqual(used - families, set(), "familles de religion inconnues du catalogue")
        for rule in table["names"].values():
            if isinstance(rule, list):
                self.assertEqual([y for y, _ in rule], sorted(y for y, _ in rule))
        codes = json.loads((REPO / catalog["profiles"]["factbook"]["codes"]).read_text(encoding="utf-8"))["codes"]
        self.assertTrue(all(re.match(r"^[A-Z]{3}$", v) for v in codes.values()))
        self.assertEqual(len(set(codes.values())), len(codes))
        self.assertEqual(codes["europe/fr"], "FRA")


class DerivedIndicatorTests(unittest.TestCase):
    def test_largest_and_profile_fields(self):
        from geomap.indicators import from_profiles, largest_of
        computed = {"christians": {"FRA": {"v": 46.5, "y": 2020}, "IDN": {"v": 10.0, "y": 2020}},
                    "muslims": {"FRA": {"v": 9.1, "y": 2020}, "IDN": {"v": 87.0, "y": 2020}}}
        self.assertEqual(largest_of(computed, ["christians", "muslims"]),
                         {"FRA": {"v": "christians", "y": 2020, "p": 46.5}, "IDN": {"v": "muslims", "y": 2020, "p": 87.0}})
        profiles = {"RUS": {"ethnie_majoritaire": {"n": "Russes", "v": 77.7, "y": 2010}, "colonisateur": None},
                    "DZA": {"colonisateur": "france"}}
        self.assertEqual(from_profiles(profiles, "ethnie_majoritaire"), {"RUS": {"v": 77.7, "y": 2010, "n": "Russes"}})
        self.assertEqual(from_profiles(profiles, "colonisateur"), {"DZA": {"v": "france", "y": None}})

    def test_owid_value_column_by_position(self):
        from geomap.indicators import parse_table
        text = "Entity,Code,Year,Share of the population who are Muslims\nFrance,FRA,2010,6.6\nFrance,FRA,2020,9.1\nWorld,OWID_WRL,2020,25.6\n"
        self.assertEqual(parse_table(text, {"iso": "Code", "year": "Year", "value": 3}), {"FRA": {"v": 9.1, "y": 2020}})


if __name__ == "__main__":
    unittest.main()
