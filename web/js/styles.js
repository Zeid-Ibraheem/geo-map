// Traduction du catalogue (web/catalog.json) en style et couches MapLibre.
// Fonctions pures : aucune dépendance à la carte ni à la page.

import { iconId } from "./icons.js";

export const LAYER = {
  background: "background",
  land: "countries-land",
  choropleth: "countries-choro",
  borders: "countries-line",
  hit: "countries-hit",
  highlight: "countries-highlight",
  labels: "countries-label",
  base: (id) => `base-${id}`,
  overlay: (id) => `ov-${id}`,
  outline: (id) => `ov-${id}-outline`,
  points: (id) => `ov-${id}-points`,
  history: "history-fill",
  historyLine: "history-line",
  historyLabel: "history-label",
};

// ordre d'empilement : images < densités < frontières historiques < surfaces < lignes < cercles < icônes < noms
export const RANK = { raster: 0, heatmap: 1, history: 1.5, fill: 2, line: 3, circle: 4, icon: 5, label: 6 };

// ---------- expressions ----------

function matchOn(color, valueOf) {
  const expr = ["match", ["to-string", ["get", color.by]]];
  for (const [value, c] of Object.entries(color.values)) expr.push(value, valueOf(c));
  expr.push(valueOf(color.default));
  return expr;
}

/** Valeur fixe, ou valeur qui dépend d'une propriété : {by, values, default}. */
export function valueExpression(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? matchOn(value, (v) => v) : value;
}

export const colorExpression = valueExpression;

export function iconImageExpression(shape, color) {
  return typeof color === "string" ? iconId(shape, color) : matchOn(color, (c) => iconId(shape, c));
}

/** Toutes les couleurs qu'une couche peut utiliser (pour la légende et les icônes). */
export function colorsOf(color) {
  return typeof color === "string" ? [color] : [...new Set([...Object.values(color.values), color.default])];
}

export function radiusExpression(radius) {
  if (typeof radius === "number") return radius;
  const expr = ["interpolate", ["linear"], ["to-number", ["get", radius.by], 0]];
  for (const [value, r] of radius.stops) expr.push(value, r);
  return expr;
}

/** Taille d'icône : grandit avec le zoom, et éventuellement avec une valeur (ex. puissance). */
export function iconSizeExpression(style) {
  const base = style.size ?? 1;
  let factor = base;
  if (style.size_by) {
    factor = ["interpolate", ["linear"], ["to-number", ["get", style.size_by.by], 0]];
    for (const [value, s] of style.size_by.stops) factor.push(value, s * base);
  }
  const at = (k) => (typeof factor === "number" ? factor * k : ["*", k, factor]);
  return ["interpolate", ["linear"], ["zoom"], 1, at(0.45), 5, at(0.75), 10, at(1)];
}

/** Adresse d'un morceau de police (pour vérifier qu'elle existe sur le serveur). */
export function glyphUrl(glyphs, font) {
  return glyphs.replace("{fontstack}", encodeURIComponent(font)).replace("{range}", "0-255");
}

/** Noms écrits sur la carte (mers, montagnes) : taille, espacement, zoom d'apparition. */
function labelLayer(overlay, base, fonts) {
  const s = overlay.style;
  const size = valueExpression(s.size ?? 12);
  const scaled = (k) => (typeof size === "number" ? size * k : ["*", k, size]);
  const filter = ["all"];
  if (s.min_zoom_prop) filter.push([">=", ["zoom"], ["to-number", ["get", s.min_zoom_prop], 0]]);
  if (s.max_zoom_prop) filter.push(["<", ["zoom"], ["to-number", ["get", s.max_zoom_prop], 24]]);
  return {
    ...base,
    id: LAYER.overlay(overlay.id),
    type: "symbol",
    ...(filter.length > 1 ? { filter } : {}),
    layout: {
      ...base.layout,
      "text-field": ["coalesce", ...s.text.map((k) => ["get", k])],
      "text-font": fonts?.[s.font ?? "regular"] ?? fonts?.regular ?? ["Open Sans Semibold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 1, scaled(0.85), 6, scaled(1.2)],
      "text-letter-spacing": valueExpression(s.letter_spacing ?? 0.05),
      "text-transform": valueExpression(s.transform ?? "none"),
      "text-max-width": s.max_width ?? 7,
      // les plus grands (qui apparaissent tôt) gagnent quand deux noms se chevauchent
      ...(s.min_zoom_prop ? { "symbol-sort-key": ["to-number", ["get", s.min_zoom_prop], 0] } : {}),
    },
    paint: {
      "text-color": colorExpression(s.color ?? "#ffffff"),
      "text-halo-color": s.halo ?? "rgba(8,10,14,0.85)",
      "text-halo-width": 1.3,
      "text-opacity": s.opacity ?? 0.95,
    },
  };
}

/** Remplace {date} dans les adresses d'images datées (NASA). */
export function datedTiles(tiles, date) {
  return tiles.map((t) => t.replaceAll("{date}", date));
}

// ---------- fond de carte ----------

function ownBaseLayers(catalog) {
  const c = catalog.map.colors;
  const rasters = catalog.bases.filter((b) => b.tiles).map((b) => ({
    id: LAYER.base(b.id),
    type: "raster",
    source: `base-${b.id}`,
    layout: { visibility: "none" },
  }));
  return [
    ...rasters,
    {
      id: LAYER.choropleth,
      type: "fill",
      source: "countries",
      layout: { visibility: "none" },
      paint: { "fill-color": c.no_data, "fill-opacity": catalog.map.choropleth_opacity ?? 0.7 },
    },
    { id: LAYER.hit, type: "fill", source: "countries", paint: { "fill-color": "#000000", "fill-opacity": 0 } },
    {
      id: LAYER.borders,
      type: "line",
      source: "countries",
      layout: { visibility: "none" },
      paint: { "line-color": c.border, "line-width": 0.8 },
    },
    {
      id: LAYER.highlight,
      type: "line",
      source: "countries",
      filter: ["==", ["get", "iso3"], ""],
      paint: { "line-color": "#ffffff", "line-width": 2.2 },
    },
  ];
}

function ownSources(catalog, date) {
  const sources = {
    countries: { type: "geojson", data: "data/countries.json", promoteId: "iso3", attribution: catalog.countries.attribution },
  };
  for (const b of catalog.bases) {
    if (b.tiles) {
      sources[`base-${b.id}`] = { type: "raster", tiles: datedTiles(b.tiles, date), tileSize: 256, maxzoom: b.maxzoom ?? 8, attribution: b.attribution };
    }
  }
  return sources;
}

const FRENCH_NAME = ["coalesce", ["get", "name:fr"], ["get", "name:latin"], ["get", "name"]];

/**
 * Style complet. Avec un fond vectoriel (rues, villes, villages), nos couches passent
 * sous ses étiquettes ; sans (hors ligne), on retombe sur un fond simple fait maison.
 */
export function composeStyle(catalog, vectorStyle, date) {
  const c = catalog.map.colors;
  const own = ownBaseLayers(catalog);

  if (!vectorStyle) {
    return {
      version: 8,
      glyphs: catalog.map.fallback_glyphs,
      projection: { type: catalog.map.projection },
      sources: ownSources(catalog, date),
      layers: [
        { id: LAYER.background, type: "background", paint: { "background-color": c.ocean } },
        { id: LAYER.land, type: "fill", source: "countries", paint: { "fill-color": c.land } },
        ...own.map((l) => (l.id === LAYER.borders ? { ...l, layout: { visibility: "visible" } } : l)),
        {
          id: LAYER.labels,
          type: "symbol",
          source: "countries",
          minzoom: 2.5,
          layout: { "text-field": ["get", "name"], "text-font": [catalog.map.fallback_font], "text-size": 12 },
          paint: { "text-color": c.label, "text-halo-color": c.ocean, "text-halo-width": 1.2 },
        },
      ],
    };
  }

  const layers = vectorStyle.layers.map((layer) => {
    const field = layer.layout?.["text-field"];
    if (layer.type !== "symbol" || !field || !JSON.stringify(field).includes("name")) return layer;
    return { ...layer, layout: { ...layer.layout, "text-field": FRENCH_NAME } };
  });
  const firstSymbol = layers.findIndex((l) => l.type === "symbol");
  const at = firstSymbol === -1 ? layers.length : firstSymbol;
  return {
    ...vectorStyle,
    projection: { type: catalog.map.projection },
    sources: { ...vectorStyle.sources, ...ownSources(catalog, date) },
    layers: [...layers.slice(0, at), ...own, ...layers.slice(at)],
  };
}

/** Police des étiquettes : celle du fond vectoriel s'il y en a une. */
export function labelFont(style, fallback) {
  const symbol = style.layers.find((l) => l.type === "symbol" && Array.isArray(l.layout?.["text-font"]));
  return symbol ? symbol.layout["text-font"] : [fallback];
}

// ---------- couches superposables ----------

export function overlaySource(overlay, date) {
  if (overlay.raster) {
    return {
      type: "raster",
      tiles: datedTiles(overlay.raster.tiles, date),
      tileSize: 256,
      maxzoom: overlay.raster.maxzoom ?? 9,
      attribution: overlay.attribution,
    };
  }
  return {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] }, // rempli après chargement (fetch), pour la recherche
    attribution: overlay.attribution,
  };
}

/**
 * Couches MapLibre d'un élément du catalogue.
 * fonts : polices disponibles pour les noms ({regular, italic}), voir main.js.
 */
export function overlayLayers(overlay, fonts) {
  const s = overlay.style;
  const visibility = overlay.visible ? "visible" : "none";
  const base = { source: overlay.id, layout: { visibility } };
  const color = s.color ? colorExpression(s.color) : "#ffffff";
  if (s.type === "raster") {
    return [{ ...base, id: LAYER.overlay(overlay.id), type: "raster", paint: { "raster-opacity": s.opacity ?? 0.9 } }];
  }
  if (s.type === "label") return [labelLayer(overlay, base, fonts)];
  if (s.type === "icon") {
    const layout = {
      visibility,
      "icon-image": iconImageExpression(s.icon, s.color),
      "icon-size": iconSizeExpression(s),
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    };
    if (s.size_by) layout["symbol-sort-key"] = ["-", 0, ["to-number", ["get", s.size_by.by], 0]];
    if (s.rotate_by) {
      layout["icon-rotate"] = ["to-number", ["get", s.rotate_by], 0];
      layout["icon-rotation-alignment"] = "map";
    }
    return [{ ...base, id: LAYER.overlay(overlay.id), type: "symbol", layout, paint: { "icon-opacity": s.opacity ?? 1 } }];
  }
  if (s.type === "circle") {
    return [{
      ...base,
      id: LAYER.overlay(overlay.id),
      type: "circle",
      paint: {
        "circle-color": color,
        "circle-radius": radiusExpression(s.radius ?? 3),
        "circle-opacity": s.opacity ?? 0.95,
        "circle-stroke-color": s.stroke ?? "#000000",
        "circle-stroke-width": 1,
      },
    }];
  }
  if (s.type === "heatmap") {
    // densité vue de loin, événements un par un de près
    const weight = s.weight_by ? ["ln", ["+", 1, ["to-number", ["get", s.weight_by], 0]]] : 1;
    return [
      {
        ...base,
        id: LAYER.overlay(overlay.id),
        type: "heatmap",
        maxzoom: 9,
        paint: {
          "heatmap-weight": ["interpolate", ["linear"], weight, 0, 0.15, 6, 1],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.5, 9, 2.5],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 3, 4, 9, 9, 22],
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
            0, "rgba(0,0,0,0)", 0.15, "#5a0b2e", 0.35, "#b5172d", 0.6, "#ff6a00", 0.85, "#ffd23f", 1, "#fffbe6"],
          "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 6, s.opacity ?? 0.9, 9, 0.25],
        },
      },
      {
        ...base,
        id: LAYER.points(overlay.id),
        type: "circle",
        minzoom: 6,
        paint: {
          "circle-color": color,
          "circle-radius": s.weight_by
            ? ["interpolate", ["linear"], ["to-number", ["get", s.weight_by], 0], 0, 3, 10, 5, 100, 9, 1000, 15]
            : 4,
          "circle-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0, 7.5, 0.85],
          "circle-stroke-color": "#000000",
          "circle-stroke-width": 0.6,
        },
      },
    ];
  }
  if (s.type === "line") {
    const paint = { "line-color": color, "line-width": valueExpression(s.width ?? 1.2), "line-opacity": s.opacity ?? 1 };
    if (s.dash) paint["line-dasharray"] = s.dash;
    return [{ ...base, id: LAYER.overlay(overlay.id), type: "line", paint }];
  }
  if (s.type === "fill") {
    return [
      { ...base, id: LAYER.overlay(overlay.id), type: "fill", paint: { "fill-color": color, "fill-opacity": s.opacity ?? 0.4 } },
      { ...base, id: LAYER.outline(overlay.id), type: "line", paint: { "line-color": s.outline ?? color, "line-width": s.outline_width ?? 1.2 } },
    ];
  }
  throw new Error(`type de style inconnu pour ${overlay.id} : ${s.type}`);
}

/** Propriété d'opacité de chaque type de couche (réglage du panneau). */
export function opacityProperty(layerType, styleType) {
  if (styleType === "label") return "text-opacity";
  return {
    raster: "raster-opacity",
    heatmap: "heatmap-opacity",
    fill: "fill-opacity",
    line: "line-opacity",
    circle: "circle-opacity",
    symbol: "icon-opacity",
  }[layerType];
}

/** Couche qu'on clique pour ouvrir la fenêtre d'information. */
export function clickableLayerId(overlay) {
  return overlay.style.type === "heatmap" ? LAYER.points(overlay.id) : LAYER.overlay(overlay.id);
}

/** Frontières historiques : une couleur par entité, contours, noms. */
export function historyLayers(palette, font) {
  const fill = ["match", ["get", "c"]];
  palette.forEach((color, i) => fill.push(i, color));
  fill.push(palette[0]);
  return [
    { id: LAYER.history, type: "fill", source: "history", paint: { "fill-color": fill, "fill-opacity": 0.42 } },
    { id: LAYER.historyLine, type: "line", source: "history", paint: { "line-color": "#f5f0e1", "line-width": 0.9, "line-opacity": 0.85 } },
    {
      id: LAYER.historyLabel,
      type: "symbol",
      source: "history",
      minzoom: 2,
      layout: { "text-field": ["get", "NAME"], "text-font": font, "text-size": ["interpolate", ["linear"], ["zoom"], 2, 10, 6, 14], "text-max-width": 8 },
      paint: { "text-color": "#fff8e7", "text-halo-color": "#1a1a1a", "text-halo-width": 1.4 },
    },
  ];
}

/**
 * Couleur des frontières historiques selon la vue choisie :
 * « states » une couleur par État, « empires » la couleur de l'empire dont dépend le territoire,
 * « religions » la religion dominante. Sans nom (territoire inconnu) : transparent.
 */
export const HISTORY_NEUTRAL = "#4a4e58";

export function historyFill(viewId, views, palette, noDataColor) {
  const unnamed = ["==", ["coalesce", ["get", "NAME"], ""], ""];
  const byIndex = (prop) => {
    const m = ["match", ["get", prop]];
    palette.forEach((color, i) => m.push(i, color));
    m.push(palette[0]);
    return m;
  };
  if (viewId === "empires") {
    const colors = Object.entries(views?.empires?.colors ?? {});
    const known = colors.length ? ["match", ["get", "e"], ...colors.flat(), byIndex("ec")] : byIndex("ec");
    return ["case", ["==", ["coalesce", ["get", "e"], ""], ""], "rgba(0,0,0,0)",
      ["==", ["get", "ei"], 1], known, HISTORY_NEUTRAL];
  }
  if (viewId === "religions") {
    const families = Object.entries(views?.religions?.families ?? {}).flatMap(([k, f]) => [k, f.color]);
    return ["case", unnamed, "rgba(0,0,0,0)", families.length ? ["match", ["get", "r"], ...families, noDataColor] : noDataColor];
  }
  return byIndex("c");
}

/** Lignes de légende des frontières : empires ou religions présents, les plus étendus d'abord. */
export function historyEntries(features, viewId, views, palette, limit = 10) {
  if (viewId !== "empires" && viewId !== "religions") return [];
  const prop = viewId === "empires" ? "e" : "r";
  const area = new Map();
  for (const f of features ?? []) {
    const key = f.properties?.[prop];
    if (!key || (viewId === "empires" && f.properties.ei !== 1)) continue;
    area.set(key, (area.get(key) ?? 0) + (f.properties.a ?? 0));
  }
  const colorOf = (key, f) => viewId === "religions"
    ? views.religions.families[key]?.color
    : views.empires.colors?.[key] ?? palette[(f?.properties.ec ?? 0) % palette.length];
  const firstOf = new Map((features ?? []).map((f) => [f.properties?.[prop], f]));
  return [...area].sort((x, y) => y[1] - x[1]).slice(0, limit).map(([key]) => ({
    label: viewId === "religions" ? views.religions.families[key]?.label ?? key : key,
    color: colorOf(key, firstOf.get(key)),
  }));
}

/** Ce qu'affiche la légende pour une couche : une ligne par couleur utilisée. */
export function legendEntries(overlay) {
  const s = overlay.style;
  const entry = (color, label) => ({ type: s.type, icon: s.icon, color, label, dash: !!s.dash });
  if (!s.color || typeof s.color === "string") return [entry(s.color ?? "#ffffff", overlay.title)];
  const labels = overlay.legend ?? {};
  const entries = Object.entries(s.color.values).map(([value, color]) => entry(color, labels[value] ?? value));
  if (labels.default && !Object.values(s.color.values).includes(s.color.default)) entries.push(entry(s.color.default, labels.default));
  return entries;
}
