// Tests de la logique de la page : node --test tests/*.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildCategoryScale, buildScale, categoriesOf, classify, computeBreaks, fillColorExpression, pickColors } from "../web/js/choropleth.js";
import { alliancesOf, countryProfile, flagEmoji, profileHtml, rankOf, valueText } from "../web/js/country.js";
import { formatValue } from "../web/js/format.js";
import { parseIconId } from "../web/js/icons.js";
import { fillTemplate, followsView } from "../web/js/links.js";
import { adsbToGeojson, distanceKm, liveUrl } from "../web/js/live.js";
import { indexFeatures, parsePhoton, searchIndex } from "../web/js/search.js";
import { buildHash, parseHash, shiftDate, yesterdayUtc } from "../web/js/state.js";
import {
  RANK, clickableLayerId, colorExpression, colorsOf, composeStyle, datedTiles, glyphUrl, historyEntries, historyFill, historyLayers,
  iconImageExpression, iconSizeExpression, legendEntries, opacityProperty, overlayLayers, overlaySource, radiusExpression,
} from "../web/js/styles.js";
import { yearLabel } from "../web/js/timebar.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const catalog = read("../web/catalog.json");
const alliances = read("../static-data/alliances-2026.json");

test("quantiles : classes croissantes et toutes les valeurs classées", () => {
  const breaks = computeBreaks(Array.from({ length: 100 }, (_, i) => i * i), 7);
  assert.equal(breaks.length, 6);
  assert.equal(classify(0, breaks), 0);
  assert.equal(classify(99 * 99, breaks), 6);
  assert.deepEqual(computeBreaks([5, 5, 5], 7), []);
  assert.equal(pickColors(["a", "b", "c"], 1).length, 1);
});

test("échelle des ogives SIPRI", () => {
  const sipri = read("../static-data/nuclear-warheads-sipri-2026.json");
  const values = Object.fromEntries(Object.entries(sipri.values).map(([k, v]) => [k, { v: v.total_inventory, y: 2026 }]));
  const scale = buildScale(values, catalog.map.palette);
  assert.equal(scale.count, 9);
  assert.ok(scale.classes.RUS >= scale.classes.FRA && scale.classes.FRA >= scale.classes.PRK);
  assert.equal(fillColorExpression(scale.colors, "#000").length, 3 + 2 * scale.colors.length);
});

test("format français", () => {
  assert.equal(formatValue(1234567, "integer", "$"), "1\u202f234\u202f567\u00a0$");
  assert.equal(formatValue(112.34, "decimal", "%"), "112,3\u00a0%");
  assert.equal(formatValue(2004.6, "year"), "2005");
  assert.equal(formatValue(null), "—");
});

test("adresse de la page : aller-retour de l'état", () => {
  const state = { center: [2.3522, 48.8566], zoom: 5.25, base: "satellite", indicator: "gdp", layers: ["capitals", "ports"], history: "bc500", date: "2026-12-01" };
  const parsed = parseHash(buildHash(state));
  assert.deepEqual(parsed, state);
  assert.deepEqual(parseHash("#c=abc&d=pas-une-date&l="), { layers: [] });
  assert.equal(yesterdayUtc(new Date("2026-03-01T10:00:00Z")), "2026-02-28");
  assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
});

test("liens « Ouvrir dans… »", () => {
  const view = { lat: 48.69, lon: 6.18, zoom: 7.6, bounds: [5, 48, 7, 49.5] };
  assert.equal(fillTemplate("https://x.org/#{zi}/{lat}/{lon}", view), "https://x.org/#8/48.6900/6.1800");
  assert.equal(fillTemplate("https://x.org/?v={w},{s},{e},{n}&z={z}", view), "https://x.org/?v=5.0000,48.0000,7.0000,49.5000&z=7.6");
  for (const link of catalog.links) {
    assert.ok(link.url.startsWith("https://"), link.title);
    assert.ok(!/\{(?!lat|lon|zi|z|w|s|e|n)[a-z]+\}/.test(link.url), `${link.title} : variable inconnue`);
  }
  assert.ok(catalog.links.filter((l) => followsView(l.url)).length >= 8);
});

test("avions en direct : conversion et rayon selon la vue", () => {
  const geo = adsbToGeojson({ ac: [
    { hex: "3b7541", flight: "CTM2004 ", t: "A400", lat: 48.6, lon: 6.1, alt_baro: 31000, gs: 410.6, track: 92 },
    { hex: "abc", lat: null, lon: 2 },
    { hex: "def", r: "F-HXXX", lat: 1, lon: 2, alt_baro: "ground" },
  ] });
  assert.equal(geo.features.length, 2);
  assert.deepEqual(geo.features[0].properties, { flight: "CTM2004", t: "A400", r: null, alt_baro: 31000, gs: 411, track: 92, hex: "3b7541" });
  assert.equal(geo.features[1].properties.flight, "F-HXXX");
  assert.equal(geo.features[1].properties.alt_baro, null);
  assert.ok(Math.abs(distanceKm([2.35, 48.86], [6.18, 48.69]) - 281) < 5);
  const live = { url: "https://api/v2/lat/{lat}/lon/{lon}/dist/{dist}", follow_view: true, max_dist_nm: 250 };
  assert.equal(liveUrl(live, [6.18, 48.69], [6.5, 48.9]), "https://api/v2/lat/48.690/lon/6.180/dist/18");
  assert.ok(liveUrl(live, [0, 0], [60, 60]).endsWith("/dist/250"));
  assert.equal(liveUrl({ url: "https://api/mil" }, [0, 0], [1, 1]), "https://api/mil");
});

test("fiche pays : rang, drapeau, alliances", () => {
  const stats = { gdp: { FRA: { v: 3, y: 2024 }, DEU: { v: 4, y: 2024 }, ITA: { v: 2, y: 2024 } } };
  assert.deepEqual(rankOf(stats.gdp, "FRA"), { rank: 2, total: 3 });
  assert.equal(rankOf(stats.gdp, "XXX"), null);
  const profile = countryProfile("FRA", catalog.indicators, stats);
  assert.equal(profile[0].group, "Économie");
  assert.equal(profile[0].rows[0].rank.rank, 2);
  assert.equal(flagEmoji("FR"), "🇫🇷");
  assert.equal(flagEmoji("-99"), "");
  assert.deepEqual(alliancesOf("ARM", alliances), [{ name: "OTSC", status: "gelé" }]);
  assert.deepEqual(alliancesOf("FRA", alliances).map((a) => a.name), ["OTAN", "Union européenne"]);
});

test("recherche : objets des couches et lieux Photon", () => {
  const ov = { id: "nuclear_plants", title: "Centrales", popup: { title: "Name" } };
  const entries = indexFeatures(ov, { features: [
    { geometry: { type: "Point", coordinates: [6.2, 49.4] }, properties: { Name: "Cattenom-1" } },
    { geometry: { type: "Point", coordinates: [4, 45] }, properties: { Name: "Saint-Alban" } },
    { geometry: { type: "LineString", coordinates: [] }, properties: { Name: "ligne" } },
  ] });
  assert.equal(entries.length, 2);
  assert.equal(searchIndex(entries, "catt")[0].name, "Cattenom-1");
  assert.equal(searchIndex(entries, "alban")[0].name, "Saint-Alban");
  assert.deepEqual(searchIndex(entries, "c"), []);
  const places = parsePhoton({ features: [{ geometry: { coordinates: [6.18, 48.69] }, properties: { name: "Nancy", osm_value: "city", state: "Grand Est", country: "France", extent: [6.1, 48.7, 6.2, 48.6] } }] });
  assert.equal(places[0].detail, "city · Grand Est, France");
  assert.deepEqual(places[0].extent, [6.1, 48.7, 6.2, 48.6]);
});

test("frise : libellés des années", () => {
  assert.equal(yearLabel("bc3000"), "3\u202f000 av. J.-C.");
  assert.equal(yearLabel("1914"), "1914");
});

test("expressions de couleur, d'icône et de taille", () => {
  const byType = { by: "s", values: { a: "#111111" }, default: "#222222" };
  assert.deepEqual(colorExpression(byType), ["match", ["to-string", ["get", "s"]], "a", "#111111", "#222222"]);
  assert.deepEqual(iconImageExpression("plane", byType), ["match", ["to-string", ["get", "s"]], "a", "icon:plane:#111111", "icon:plane:#222222"]);
  assert.deepEqual(parseIconId("icon:anchor:#3a86ff"), { shape: "anchor", color: "#3a86ff" });
  assert.equal(parseIconId("icon:inconnu:#111111"), null);
  assert.deepEqual(radiusExpression({ by: "mag", stops: [[4, 2], [8, 10]] }), ["interpolate", ["linear"], ["to-number", ["get", "mag"], 0], 4, 2, 8, 10]);
  assert.equal(iconSizeExpression({ size: 1, size_by: { by: "mw", stops: [[0, 0.5]] } })[2][0], "zoom");
  assert.deepEqual(datedTiles(["https://x/{date}/{z}/{y}/{x}.png"], "2026-12-18"), ["https://x/2026-12-18/{z}/{y}/{x}.png"]);
});

test("couches spéciales : densité, image datée, avions orientés, frontières historiques", () => {
  const heat = catalog.overlays.find((o) => o.id === "conflicts");
  const layers = overlayLayers(heat);
  assert.deepEqual(layers.map((l) => l.type), ["heatmap", "circle"]);
  assert.equal(clickableLayerId(heat), "ov-conflicts-points");
  const fires = catalog.overlays.find((o) => o.id === "fires");
  assert.equal(overlaySource(fires, "2026-12-18").tiles[0].includes("2026-12-18"), true);
  assert.equal(overlayLayers(fires)[0].type, "raster");
  const jets = overlayLayers(catalog.overlays.find((o) => o.id === "mil_aircraft"))[0];
  assert.deepEqual(jets.layout["icon-rotate"], ["to-number", ["get", "track"], 0]);
  const hist = historyLayers(catalog.map.history_palette, ["Noto Sans Regular"]);
  assert.equal(hist[0].paint["fill-color"].length, 2 + 2 * catalog.map.history_palette.length + 1);
  assert.ok(RANK.history > RANK.heatmap && RANK.history < RANK.fill);
});

test("catalogue : identifiants uniques, sources, icônes, vues", () => {
  const ids = catalog.overlays.map((o) => o.id);
  assert.equal(new Set(ids).size, ids.length);
  const layerIds = catalog.overlays.flatMap((o) => overlayLayers(o).map((l) => l.id));
  assert.equal(new Set(layerIds).size, layerIds.length);
  for (const o of catalog.overlays) {
    assert.ok(o.live || o.raster || o.source?.url || o.source?.urls || o.source?.latest || o.source?.manual || o.source?.path || o.source?.overpass || o.source?.alliance, `${o.id} sans source`);
    if (o.style.type === "label") assert.ok(o.style.text?.length && !o.popup, `${o.id} : nom sans texte, ou cliquable`);
    assert.ok(catalog.groups.includes(o.group), `${o.id} : groupe ${o.group} inconnu`);
    if (o.style.type === "icon") for (const c of colorsOf(o.style.color)) assert.ok(parseIconId(`icon:${o.style.icon}:${c}`), `${o.id} : icône ${o.style.icon} ${c}`);
    if (o.source?.alliance) assert.ok(alliances.alliances[o.source.alliance], o.id);
  }
  for (const p of catalog.presets) {
    for (const id of p.layers) assert.ok(ids.includes(id), `vue ${p.id} : couche ${id} inconnue`);
    if (p.indicator) assert.ok(catalog.indicators.some((i) => i.id === p.indicator), `vue ${p.id} : indicateur`);
    if (p.base) assert.ok(catalog.bases.some((b) => b.id === p.base), `vue ${p.id} : fond`);
    if (p.history) assert.ok(catalog.history.years.includes(p.history), `vue ${p.id} : année`);
  }
  assert.ok(catalog.history.years.includes(catalog.history.default));
  assert.equal(new Set(catalog.indicators.map((i) => i.id)).size, catalog.indicators.length);
  for (const i of catalog.indicators.filter((x) => x.provider === "table")) {
    assert.ok(i.url && i.year && i.value && (i.iso || (i.country && i.names)), `indicateur ${i.id} incomplet`);
  }
});

test("noms des mers : texte en français, zoom d'apparition, police choisie", () => {
  const seas = catalog.overlays.find((o) => o.id === "sea_names");
  const fonts = { regular: ["Noto Sans Regular"], italic: ["Noto Sans Italic"] };
  const [layer] = overlayLayers(seas, fonts);
  assert.equal(layer.type, "symbol");
  assert.deepEqual(layer.layout["text-field"], ["coalesce", ["get", "name_fr"], ["get", "name"]]);
  assert.deepEqual(layer.layout["text-font"], ["Noto Sans Italic"]);
  assert.deepEqual(layer.filter[1], [">=", ["zoom"], ["to-number", ["get", "min_label"], 0]]);
  assert.equal(layer.layout["text-transform"][0], "match");
  assert.equal(layer.layout["text-size"][2][0], "zoom");
  assert.ok(RANK.label > RANK.icon);
  assert.equal(opacityProperty("symbol", "label"), "text-opacity");
  assert.equal(opacityProperty("symbol", "icon"), "icon-opacity");
  // sans police italique sur le serveur : police normale
  assert.deepEqual(overlayLayers(seas, { regular: ["Noto Sans Regular"] })[0].layout["text-font"], ["Noto Sans Regular"]);
  assert.equal(glyphUrl("https://t/fonts/{fontstack}/{range}.pbf", "Noto Sans Italic"), "https://t/fonts/Noto%20Sans%20Italic/0-255.pbf");
  const lanes = overlayLayers(catalog.overlays.find((o) => o.id === "shipping_lanes"))[0];
  assert.equal(lanes.paint["line-width"][0], "match");
  const relief = legendEntries(catalog.overlays.find((o) => o.id === "landforms"));
  assert.deepEqual(relief.map((r) => r.label), ["Montagnes", "Déserts", "Plateaux, plaines, régions"]);
  assert.equal(relief[0].type, "label");
});

test("couleurs : aucune couche ponctuelle ne partage la couleur d'une autre", () => {
  const owner = new Map();
  for (const o of catalog.overlays) {
    if (!["icon", "circle"].includes(o.style.type)) continue;
    for (const c of colorsOf(o.style.color)) {
      const key = c.toLowerCase();
      assert.ok(!owner.has(key) || owner.get(key) === o.id, `${c} utilisé par ${owner.get(key)} et ${o.id}`);
      owner.set(key, o.id);
    }
  }
});

test("légende : une ligne par catégorie, libellés traduits", () => {
  const rows = legendEntries(catalog.overlays.find((o) => o.id === "nuclear_plants"));
  assert.equal(rows.length, 3);
  assert.equal(rows[0].label, "Réacteur en service");
  assert.equal(rows[0].icon, "atom");
  assert.equal(legendEntries(catalog.overlays.find((o) => o.id === "alliance_otsc"))[1].label, "Participation gelée (Arménie)");
});

test("fond vectoriel : nos couches sous les étiquettes, noms en français", () => {
  const vector = {
    version: 8,
    sources: { openmaptiles: { type: "vector", url: "x" } },
    layers: [
      { id: "water", type: "fill", source: "openmaptiles" },
      { id: "road", type: "line", source: "openmaptiles" },
      { id: "place", type: "symbol", source: "openmaptiles", layout: { "text-field": "{name:latin}", "text-font": ["Noto Sans Regular"] } },
      { id: "shield", type: "symbol", source: "openmaptiles", layout: { "text-field": "{ref}" } },
    ],
  };
  const style = composeStyle(catalog, vector, "2026-12-18");
  const ids = style.layers.map((l) => l.id);
  assert.ok(ids.indexOf("countries-choro") > ids.indexOf("road"));
  assert.ok(ids.indexOf("countries-hit") < ids.indexOf("place"));
  assert.ok(ids.indexOf("base-today") < ids.indexOf("place"));
  assert.equal(style.layers.find((l) => l.id === "place").layout["text-field"][0], "coalesce");
  assert.equal(style.layers.find((l) => l.id === "shield").layout["text-field"], "{ref}");
  assert.ok(style.sources["base-today"].tiles[0].includes("2026-12-18"));
  const fallback = composeStyle(catalog, null, "2026-12-18");
  assert.equal(fallback.layers.at(-1).id, "countries-label");
});

test("indicateurs par catégories : religion majoritaire, ancien colonisateur", () => {
  const religion = catalog.indicators.find((i) => i.id === "religion_major");
  const cats = categoriesOf(religion, catalog);
  assert.deepEqual(religion.of, Object.keys(cats));
  const scale = buildCategoryScale({ FRA: { v: "christians", y: 2020, p: 46.5 }, IDN: { v: "muslims", y: 2020 }, XXX: { v: "inconnue" } }, cats);
  assert.equal(scale.kind, "category");
  assert.deepEqual(scale.classes, { FRA: 0, IDN: 1 });
  assert.deepEqual(scale.categories.map((c) => c.label), ["Chrétiens", "Musulmans"]);
  assert.equal(scale.colors.length, Object.keys(cats).length);
  assert.equal(valueText({ v: "christians", p: 46.5 }, religion, catalog), "Chrétiens · 46,5 %");
  const colonizer = catalog.indicators.find((i) => i.id === "colonizer");
  assert.equal(categoriesOf(colonizer, catalog).france.label, "France");
  assert.equal(valueText({ v: "france" }, colonizer, catalog), "France");
  const ethnic = catalog.indicators.find((i) => i.id === "ethnic_majority");
  assert.equal(valueText({ v: 77.7, n: "Russes" }, ethnic, catalog), "Russes · 77,7 %");
  // une catégorie n'a pas de rang
  const rows = countryProfile("DZA", [colonizer], { colonizer: { DZA: { v: "france", y: null } } }, catalog)[0].rows;
  assert.equal(rows[0].rank, null);
});

test("fiche pays : peuples, religions en détail, colonisation (texte échappé)", () => {
  const html = profileHtml({
    ethnies: { items: [{ n: "Haoussas", p: "30", v: 30 }, { n: "<b>x</b>" }], year: 2018 },
    religions: { items: [{ n: "musulmans", p: "95-98", d: "chiites 61-64%" }] },
    colonisation: [{ e: "france", de: 1836, a: 1962 }],
  }, catalog);
  assert.match(html, /Peuples \(2018\)/);
  assert.match(html, /Haoussas<b> 30 %<\/b>/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /title="chiites 61-64%"/);
  assert.match(html, /France<b> 1836–1962<\/b>/);
  assert.equal(profileHtml(null, catalog), "");
});

test("frontières : couleurs par État, empire ou religion, et légende", () => {
  const views = catalog.history.views;
  const palette = catalog.map.history_palette;
  assert.equal(historyFill("states", views, palette, "#333")[1][1], "c");
  const empires = historyFill("empires", views, palette, "#333");
  assert.equal(empires[0], "case");
  assert.equal(empires[4][0], "match");
  assert.ok(empires[4].includes("Royaume-Uni"));
  assert.equal(empires.at(-1), "#4a4e58"); // État sans empire : neutre
  const religions = historyFill("religions", views, palette, "#333");
  assert.equal(religions[2], "rgba(0,0,0,0)"); // territoire sans nom : transparent
  assert.deepEqual(religions[3].slice(0, 2), ["match", ["get", "r"]]);
  assert.equal(religions[3].at(-1), "#333");
  const features = [
    { properties: { e: "Royaume-Uni", ei: 1, ec: 1, r: "hindouisme", a: 4000000 } },
    { properties: { e: "Royaume-Uni", ei: 1, ec: 1, r: "protestant", a: 300000 } },
    { properties: { e: "Siam", ei: 1, ec: 4, r: "bouddhisme", a: 500000 } },
    { properties: { e: "Brazil", ec: 2, r: "catholique", a: 8000000 } },
    { properties: { e: "", a: 1 } },
  ];
  assert.deepEqual(historyEntries(features, "empires", views, palette).map((x) => x.label), ["Royaume-Uni", "Siam"]);
  assert.equal(historyEntries(features, "empires", views, palette)[1].color, palette[4]);
  assert.deepEqual(historyEntries(features, "religions", views, palette).map((x) => x.label), ["Christianisme catholique (latin)", "Hindouisme", "Bouddhisme", "Christianisme protestant"]);
  assert.deepEqual(historyEntries(features, "states", views, palette), []);
  // vue dans l'adresse
  assert.equal(parseHash(buildHash({ history: "1914", historyView: "empires" })).historyView, "empires");
  assert.equal(parseHash("#h=1914&hv=<script>").historyView, undefined);
  for (const p of catalog.presets.filter((x) => x.history_view)) assert.ok(views[p.history_view], p.id);
});
