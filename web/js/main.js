// Point d'entrée : charge le catalogue, crée la carte et relie tous les morceaux de la page.

import { buildCategoryScale, buildScale, categoriesOf, fillColorExpression } from "./choropleth.js";
import { renderCountry } from "./country.js";
import { escapeHtml, formatValue } from "./format.js";
import { iconImageData, parseIconId } from "./icons.js";
import { renderLegend } from "./legend.js";
import { fillTemplate, followsView } from "./links.js";
import { liveUrl, toGeojson } from "./live.js";
import { buildPanel } from "./panel.js";
import { bindSearch, indexFeatures } from "./search.js";
import { buildHash, parseHash, yesterdayUtc } from "./state.js";
import {
  LAYER, RANK, clickableLayerId, composeStyle, datedTiles, glyphUrl, historyEntries, historyFill, historyLayers, labelFont,
  opacityProperty, overlayLayers, overlaySource,
} from "./styles.js";
import { renderTimebar, yearLabel } from "./timebar.js";

const $ = (selector) => document.querySelector(selector);

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
  return response.json();
}

function showError(message) {
  const box = $("#error");
  box.textContent = message;
  box.hidden = false;
}

function toast(message, kind = "info", ms = 4500) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), ms);
}

/**
 * Polices des noms : la police normale du fond, plus celles du catalogue (italique…)
 * si le serveur de polices les a. Sinon, on garde la police normale.
 */
async function availableFonts(glyphs, wanted, regular) {
  const fonts = { regular };
  await Promise.all(Object.entries(wanted ?? {}).map(async ([kind, name]) => {
    try {
      const response = glyphs ? await fetch(glyphUrl(glyphs, name)) : null;
      fonts[kind] = response?.ok ? [name] : regular;
    } catch {
      fonts[kind] = regular;
    }
  }));
  return fonts;
}

function popupHtml(title, rows) {
  const lines = rows
    .filter(([, value]) => value !== "—" && value !== "" && value != null)
    .map(([label, value]) => `<div><span class="pl">${escapeHtml(label)}</span> ${escapeHtml(value)}</div>`)
    .join("");
  return `<div class="pt">${escapeHtml(title ?? "")}</div>${lines}`;
}

/** Fenêtre d'info d'un objet : champs décrits dans le catalogue, ou toutes ses propriétés (« auto »). */
function overlayPopup(ov, p) {
  if (ov.popup === "auto") {
    const entries = Object.entries(p).filter(([, v]) => v !== null && v !== "" && typeof v !== "object").slice(0, 10);
    const titleKey = Object.keys(p).find((k) => /name|nom/i.test(k)) ?? entries[0]?.[0];
    return popupHtml(p[titleKey], entries.filter(([k]) => k !== titleKey).map(([k, v]) => [k, String(v)]));
  }
  // traduction : table propre au champ, sinon légende de la propriété qui colore la couche
  const translated = (f) => f.values?.[p[f.prop]] ?? (ov.legend && ov.style.color?.by === f.prop ? ov.legend[p[f.prop]] : undefined);
  const title = p[ov.popup.title] || ov.title;
  return popupHtml(title, ov.popup.fields.map((f) => [f.label, translated(f) ?? formatValue(p[f.prop], f.format ?? "text", f.unit)]));
}

function bboxOf(geojson) {
  let [w, s, e, n] = [180, 90, -180, -90];
  const visit = (c) => {
    if (typeof c[0] === "number") {
      w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]);
    } else c.forEach(visit);
  };
  for (const f of geojson.features) if (f.geometry) visit(f.geometry.coordinates);
  return w <= e ? [[w, s], [e, n]] : null;
}

async function start() {
  if (typeof maplibregl === "undefined") {
    showError("MapLibre est absent : lance d'abord « python3 scripts/build_data.py ».");
    return;
  }
  const catalog = await fetchJson("catalog.json");
  const [stats, built, report, alliances, vectorStyle] = await Promise.all([
    fetchJson("data/stats.json").then((s) => s.indicators).catch(() => ({})),
    fetchJson("data/layers.json").catch(() => ({})),
    fetchJson("data/report.json").catch(() => null),
    fetchJson("data/alliances.json").catch(() => null),
    fetchJson(catalog.map.vector_style).catch((err) => {
      console.warn("Fond détaillé indisponible, fond simple utilisé :", err.message);
      return null;
    }),
  ]);

  const overlays = new Map(catalog.overlays.map((o) => [o.id, o]));
  const isAvailable = (o) => !!(o && (o.live || o.raster || built[o.id]));
  const years = built.history?.years ?? [];
  const maxDate = yesterdayUtc();
  const hash = parseHash(location.hash);
  const defaultBase = catalog.bases.find((b) => b.default) ?? catalog.bases[0];

  const state = {
    base: catalog.bases.some((b) => b.id === hash.base) ? hash.base : defaultBase.id,
    indicator: hash.indicator && stats[hash.indicator] ? hash.indicator : null,
    layers: new Set(),
    history: hash.history && years.includes(hash.history) ? hash.history : null,
    historyView: catalog.history?.views?.[hash.historyView] ? hash.historyView : "states",
    date: hash.date && hash.date <= maxDate ? hash.date : maxDate,
    legendCollapsed: window.innerWidth < 700,
    country: null,
  };
  const startLayers = (hash.layers ?? catalog.overlays.filter((o) => o.visible).map((o) => o.id))
    .filter((id) => isAvailable(overlays.get(id)));

  // ---------- carte ----------
  const map = new maplibregl.Map({
    container: "map",
    style: composeStyle(catalog, vectorStyle, state.date),
    center: hash.center ?? catalog.map.center,
    zoom: hash.zoom ?? catalog.map.zoom,
    maxZoom: catalog.map.max_zoom,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
  map.addControl(new maplibregl.GlobeControl(), "bottom-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
  map.on("style.load", () => map.setProjection({ type: catalog.map.projection }));
  map.on("error", (e) => console.warn("Carte :", e.error?.message ?? e));
  map.on("styleimagemissing", (e) => {
    const icon = parseIconId(e.id);
    if (icon && !map.hasImage(e.id)) map.addImage(e.id, iconImageData(icon.shape, icon.color), { pixelRatio: 2 });
  });
  await new Promise((resolve) => map.once("load", resolve));
  const font = labelFont(map.getStyle(), catalog.map.fallback_font);
  const fonts = await availableFonts(map.getStyle().glyphs, catalog.map.fonts, font);

  // ---------- empilement des couches ajoutées à la demande ----------
  const stack = []; // [{id, rank}] du bas vers le haut
  function addLayerAt(layer, rank) {
    const above = stack.find((entry) => entry.rank > rank);
    map.addLayer(layer, above?.id);
    const at = above ? stack.indexOf(above) : stack.length;
    stack.splice(at, 0, { id: layer.id, rank });
  }

  // ---------- couches superposables ----------
  const loaded = new Map(); // id → {layerIds, bbox}
  const searchEntries = new Map();
  const timers = new Map();
  const warned = new Set();
  let panel = null;

  function updateCount(ov, geojson, live = false) {
    const time = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    panel?.setStatus(ov.id, live ? "live" : "", `${geojson.features.length} objets${live ? ` · mis à jour à ${time}` : ""}`);
  }

  async function loadStatic(ov) {
    panel?.setStatus(ov.id, "loading");
    try {
      const geojson = await fetchJson(`data/${ov.id}.json`);
      map.getSource(ov.id).setData(geojson);
      loaded.get(ov.id).bbox = bboxOf(geojson);
      searchEntries.set(ov.id, indexFeatures(ov, geojson));
      updateCount(ov, geojson);
    } catch (err) {
      panel?.setStatus(ov.id, "error", err.message);
      toast(`${ov.title} : chargement impossible`, "error");
    }
  }

  function viewForLive() {
    const c = map.getCenter();
    const b = map.getBounds();
    return { center: [c.lng, c.lat], corner: [b.getEast(), b.getNorth()] };
  }

  function startLive(ov) {
    stopLive(ov.id);
    const tick = async () => {
      if (!state.layers.has(ov.id)) return;
      try {
        const view = viewForLive();
        const response = await fetch(liveUrl(ov.live, view.center, view.corner));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const geojson = toGeojson(ov.live.format, await response.json());
        map.getSource(ov.id).setData(geojson);
        loaded.get(ov.id).bbox = bboxOf(geojson);
        updateCount(ov, geojson, true);
      } catch (err) {
        panel?.setStatus(ov.id, "error", `Source injoignable : ${err.message}`);
        if (!warned.has(ov.id)) toast(`${ov.title} : source injoignable pour le moment`, "error");
        warned.add(ov.id);
      }
    };
    tick();
    timers.set(ov.id, { interval: setInterval(tick, ov.live.refresh_s * 1000), tick });
  }

  function stopLive(id) {
    clearInterval(timers.get(id)?.interval);
    timers.delete(id);
  }

  let moveTimer = null;
  map.on("moveend", () => {
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      for (const [id, t] of timers) if (overlays.get(id).live.follow_view) t.tick();
    }, 800);
  });

  function ensureOverlay(ov) {
    if (loaded.has(ov.id)) return;
    map.addSource(ov.id, overlaySource(ov, state.date));
    const layers = overlayLayers({ ...ov, visible: false }, fonts);
    for (const layer of layers) addLayerAt(layer, RANK[ov.style.type]);
    loaded.set(ov.id, { layerIds: layers.map((l) => l.id), bbox: null });
    if (!ov.live && !ov.raster) loadStatic(ov);
  }

  function setOverlay(id, on) {
    const ov = overlays.get(id);
    if (!isAvailable(ov)) return;
    if (on) ensureOverlay(ov);
    if (on) state.layers.add(id);
    else state.layers.delete(id);
    for (const layerId of loaded.get(id)?.layerIds ?? []) map.setLayoutProperty(layerId, "visibility", on ? "visible" : "none");
    if (ov.live) (on ? startLive(ov) : stopLive(id));
    panel?.setLayer(id, on);
    refresh();
  }

  // ---------- frontières historiques ----------
  const historyCache = new Map();
  let historyReady = false;
  async function setHistory(year) {
    if (!year) {
      state.history = null;
      for (const id of [LAYER.history, LAYER.historyLine, LAYER.historyLabel]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      panel?.setLayer("history", false);
      refresh();
      return;
    }
    if (!historyReady) {
      map.addSource("history", { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: catalog.history.attribution });
      for (const layer of historyLayers(catalog.map.history_palette, font)) addLayerAt(layer, RANK.history);
      historyReady = true;
      applyHistoryView(state.historyView);
    }
    state.history = year;
    state.lastHistory = year;
    for (const id of [LAYER.history, LAYER.historyLine, LAYER.historyLabel]) map.setLayoutProperty(id, "visibility", "visible");
    panel?.setLayer("history", true);
    refresh();
    try {
      if (!historyCache.has(year)) historyCache.set(year, await fetchJson(`data/history/${year}.json`));
      if (state.history === year) {
        map.getSource("history").setData(historyCache.get(year));
        if (state.historyView === "religions" && !religionsAvailable(year)) applyHistoryView("states");
        refreshLegend();
      }
    } catch {
      toast(`Frontières de ${yearLabel(year)} : chargement impossible`, "error");
    }
  }

  // ---------- couleurs des frontières : États, empires, religions ----------
  const historyViews = catalog.history?.views ?? {};
  const religionsMaxYear = historyViews.religions?.max_year ?? 1914;
  const yearNumber = (key) => (key.startsWith("bc") ? -Number(key.slice(2)) : Number(key));
  function religionsAvailable(year) {
    return !!historyViews.religions && yearNumber(year) <= religionsMaxYear;
  }
  function applyHistoryView(viewId) {
    state.historyView = historyViews[viewId] ? viewId : "states";
    if (map.getLayer(LAYER.history)) {
      map.setPaintProperty(LAYER.history, "fill-color",
        historyFill(state.historyView, historyViews, catalog.map.history_palette, catalog.map.colors.no_data));
      map.setPaintProperty(LAYER.history, "fill-opacity", state.historyView === "states" ? 0.42 : 0.62);
    }
    refresh();
  }
  function timebarViews() {
    return Object.entries(historyViews).map(([id, v]) => ({
      id, title: v.title,
      disabled: id === "religions" && state.history && !religionsAvailable(state.history),
      hint: id === "religions" ? `Jusqu'en ${religionsMaxYear}. Après : indicateur « Religion majoritaire ».` : v.description ?? "",
    }));
  }

  let playTimer = null;
  function togglePlay() {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    } else {
      playTimer = setInterval(() => {
        const i = years.indexOf(state.history);
        if (i < 0 || i >= years.length - 1) return togglePlay();
        setHistory(years[i + 1]);
      }, 1600);
    }
    refreshTimebar();
  }

  // ---------- fond, date, indicateur ----------
  function applyBase(id) {
    state.base = id;
    for (const b of catalog.bases) {
      if (b.tiles) map.setLayoutProperty(LAYER.base(b.id), "visibility", b.id === id ? "visible" : "none");
    }
    panel?.setBase(id);
    refresh();
  }

  function setDate(date) {
    state.date = date;
    const update = (sourceId, tiles) => map.getSource(sourceId)?.setTiles?.(datedTiles(tiles, date));
    for (const b of catalog.bases) if (b.dated) update(`base-${b.id}`, b.tiles);
    for (const ov of catalog.overlays) if (ov.dated && loaded.has(ov.id)) update(ov.id, ov.raster.tiles);
    refresh();
  }

  let activeClasses = {};
  let activeScale = null;
  function applyIndicator(id) {
    for (const iso of Object.keys(activeClasses)) map.removeFeatureState({ source: "countries", id: iso });
    activeClasses = {};
    const indicator = catalog.indicators.find((i) => i.id === id && stats[i.id]) ?? null;
    state.indicator = indicator?.id ?? null;
    activeScale = !indicator ? null
      : indicator.format === "category" ? buildCategoryScale(stats[indicator.id], categoriesOf(indicator, catalog))
        : buildScale(stats[indicator.id], catalog.map.palette);
    if (activeScale) {
      activeClasses = activeScale.classes;
      for (const [iso, cls] of Object.entries(activeClasses)) map.setFeatureState({ source: "countries", id: iso }, { cls });
      map.setPaintProperty(LAYER.choropleth, "fill-color", fillColorExpression(activeScale.colors, catalog.map.colors.no_data));
    }
    const show = indicator ? "visible" : "none";
    map.setLayoutProperty(LAYER.choropleth, "visibility", show);
    if (vectorStyle) map.setLayoutProperty(LAYER.borders, "visibility", show);
    panel?.setIndicator(state.indicator);
    if (state.country) openCountry(state.country);
    refresh();
  }

  // ---------- fiche pays ----------
  const countryBox = $("#country");
  let profiles = null; // data/profiles.json, chargé à la première fiche ouverte
  async function loadProfiles() {
    if (profiles || !catalog.profiles) return;
    try {
      profiles = await fetchJson("data/profiles.json");
    } catch {
      profiles = {};
    }
    if (state.country) renderCountry(countryBox, state.country, catalog.indicators, stats, alliances, state.indicator, profiles[state.country.iso3], catalog);
  }
  function openCountry(props) {
    state.country = props;
    renderCountry(countryBox, props, catalog.indicators, stats, alliances, state.indicator, profiles?.[props.iso3], catalog);
    loadProfiles();
    map.setFilter(LAYER.highlight, ["==", ["get", "iso3"], props.iso3 ?? ""]);
    document.body.classList.add("has-country");
  }
  function closeCountry() {
    state.country = null;
    countryBox.hidden = true;
    map.setFilter(LAYER.highlight, ["==", ["get", "iso3"], ""]);
    document.body.classList.remove("has-country");
  }
  countryBox.addEventListener("click", (e) => {
    if (e.target.closest("[data-action=close]")) return closeCountry();
    const row = e.target.closest("[data-indicator]");
    if (row) applyIndicator(row.dataset.indicator === state.indicator ? null : row.dataset.indicator);
  });

  // ---------- légende, frise, adresse ----------
  function refreshLegend() {
    renderLegend($("#legend"), {
      indicator: catalog.indicators.find((i) => i.id === state.indicator),
      scale: activeScale,
      noDataColor: catalog.map.colors.no_data,
      overlays: catalog.overlays.filter((o) => state.layers.has(o.id)),
      history: state.history,
      historyView: state.history ? { id: state.historyView, ...historyViews[state.historyView] } : null,
      historyEntries: state.history
        ? historyEntries(historyCache.get(state.history)?.features, state.historyView, historyViews, catalog.map.history_palette)
        : [],
      palette: catalog.map.history_palette,
      collapsed: state.legendCollapsed,
    }, () => {
      state.legendCollapsed = !state.legendCollapsed;
      refreshLegend();
    });
  }

  function refreshTimebar() {
    const datedBase = catalog.bases.find((b) => b.id === state.base)?.dated;
    const datedLayer = catalog.overlays.some((o) => o.dated && state.layers.has(o.id));
    renderTimebar($("#timebar"), {
      showHistory: !!state.history,
      history: state.history,
      views: timebarViews(),
      historyView: state.historyView,
      years,
      playing: !!playTimer,
      showDate: !!(datedBase || datedLayer),
      date: state.date,
      maxDate,
    }, { onYear: setHistory, onDate: setDate, onPlay: togglePlay, onView: applyHistoryView });
  }

  function currentHash() {
    const c = map.getCenter();
    return buildHash({
      center: [c.lng, c.lat],
      zoom: map.getZoom(),
      base: state.base === defaultBase.id ? null : state.base,
      indicator: state.indicator,
      layers: [...state.layers],
      history: state.history,
      historyView: state.historyView === "states" ? null : state.historyView,
      date: state.date === maxDate ? null : state.date,
    });
  }
  let hashTimer = null;
  function refreshHash() {
    clearTimeout(hashTimer);
    hashTimer = setTimeout(() => history.replaceState(null, "", currentHash()), 300);
  }
  map.on("moveend", refreshHash);

  function refresh() {
    refreshLegend();
    refreshTimebar();
    refreshHash();
    document.querySelectorAll("#presets .chip").forEach((c) => c.classList.remove("active"));
  }

  // ---------- panneau ----------
  panel = buildPanel($("#panel"), { catalog, stats, built, report }, {
    onBase: applyBase,
    onIndicator: applyIndicator,
    onToggle: (id, on) => (id === "history" ? setHistory(on ? state.lastHistory ?? (years.includes(catalog.history.default) ? catalog.history.default : years.at(-1)) : null) : setOverlay(id, on)),
    onOpacity(id, value) {
      const ids = id === "history" ? [LAYER.history] : loaded.get(id)?.layerIds ?? [];
      for (const layerId of ids) {
        const layer = map.getLayer(layerId);
        if (!layer) continue;
        const prop = opacityProperty(layer.type, overlays.get(id)?.style.type);
        if (prop) map.setPaintProperty(layerId, prop, id === "history" ? 0.42 * value : value);
      }
    },
    onZoomTo(id) {
      const bbox = loaded.get(id)?.bbox;
      if (bbox) map.fitBounds(bbox, { padding: 60, maxZoom: 8 });
      else toast("Active d'abord la couche pour la voir en entier.");
    },
    onHideAll() {
      for (const id of [...state.layers]) setOverlay(id, false);
      setHistory(null);
      applyIndicator(null);
    },
  });

  // ---------- vues prédéfinies ----------
  const presets = $("#presets");
  presets.innerHTML = catalog.presets.map((p) => `<button class="chip" data-preset="${escapeHtml(p.id)}">${escapeHtml(p.title)}</button>`).join("");
  presets.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-preset]");
    if (!chip) return;
    const preset = catalog.presets.find((p) => p.id === chip.dataset.preset);
    const wanted = new Set(preset.layers.filter((id) => isAvailable(overlays.get(id))));
    for (const id of [...state.layers]) if (!wanted.has(id)) setOverlay(id, false);
    for (const id of wanted) if (!state.layers.has(id)) setOverlay(id, true);
    applyIndicator(preset.indicator ?? null);
    if (preset.base) applyBase(preset.base);
    state.historyView = historyViews[preset.history_view] ? preset.history_view : "states";
    setHistory(preset.history && years.includes(preset.history) ? preset.history : null);
    applyHistoryView(state.historyView);
    panel.openGroupsOf(wanted);
    chip.classList.add("active");
  });

  // ---------- ouvrir dans…, partager ----------
  const linksMenu = $("#links-menu");
  $("#btn-links").addEventListener("click", (e) => {
    e.stopPropagation();
    if (!linksMenu.hidden) return (linksMenu.hidden = true);
    const c = map.getCenter();
    const b = map.getBounds();
    const view = { lat: c.lat, lon: c.lng, zoom: map.getZoom(), bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] };
    const item = (l) => `<a href="${escapeHtml(fillTemplate(l.url, view))}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.title)}</a>`;
    linksMenu.innerHTML = `
      <div class="menu-title">À cet endroit</div>${catalog.links.filter((l) => followsView(l.url)).map(item).join("")}
      <div class="menu-title">Sites de référence</div>${catalog.links.filter((l) => !followsView(l.url)).map(item).join("")}`;
    linksMenu.hidden = false;
  });
  document.addEventListener("click", (e) => {
    if (!linksMenu.contains(e.target)) linksMenu.hidden = true;
  });
  $("#btn-share").addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}${currentHash()}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("Lien de cette vue copié.");
    } catch {
      prompt("Copie ce lien :", url);
    }
  });
  $("#btn-panel").addEventListener("click", () => document.body.classList.toggle("panel-hidden"));
  if (window.innerWidth < 700) document.body.classList.add("panel-hidden");

  // ---------- recherche ----------
  const marker = new maplibregl.Marker({ element: Object.assign(document.createElement("div"), { className: "found" }) });
  bindSearch($("#search"), $("#search-results"), {
    geocoderUrl: catalog.search?.geocoder,
    localEntries: () => [...searchEntries].filter(([id]) => state.layers.has(id)).flatMap(([, entries]) => entries), // couches affichées
    onPick(result) {
      if (result.extent) {
        const [w, n, e, s] = result.extent;
        map.fitBounds([[w, s], [e, n]], { padding: 60, maxZoom: 12 });
      } else {
        map.flyTo({ center: result.coords, zoom: Math.max(map.getZoom(), result.layer ? 9 : 11) });
      }
      marker.setLngLat(result.coords).addTo(map);
    },
  });
  document.addEventListener("keydown", (e) => {
    const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName);
    if (e.key === "/" && !typing) {
      e.preventDefault();
      $("#search").focus();
    }
    if (e.key === "Escape") {
      closeCountry();
      linksMenu.hidden = true;
    }
  });

  // ---------- clics sur la carte ----------
  map.on("click", (e) => {
    const shown = (id) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
    const clickable = catalog.overlays.filter((o) => o.popup && state.layers.has(o.id)).map(clickableLayerId);
    const layers = [...clickable, LAYER.history, LAYER.hit].filter(shown);
    const [feature] = map.queryRenderedFeatures(e.point, { layers });
    if (!feature) return;
    const layerId = feature.layer.id;
    const p = feature.properties;
    if (layerId === LAYER.hit) return openCountry(p);
    const html = layerId === LAYER.history
      ? popupHtml(p.NAME, [
        ["Empire", p.e && p.e !== p.NAME ? p.e : "—"],
        ["Religion dominante", historyViews.religions?.families?.[p.r]?.label ?? "—"],
        ["Date", yearLabel(state.history)],
      ])
      : overlayPopup(catalog.overlays.find((o) => clickableLayerId(o) === layerId), p);
    new maplibregl.Popup({ maxWidth: "320px" }).setLngLat(e.lngLat).setHTML(html).addTo(map);
  });
  map.on("mousemove", (e) => {
    const ids = catalog.overlays.filter((o) => o.popup && state.layers.has(o.id)).map(clickableLayerId).filter((id) => map.getLayer(id));
    map.getCanvas().style.cursor = ids.length && map.queryRenderedFeatures(e.point, { layers: ids }).length ? "pointer" : "";
  });

  // ---------- état de départ (lien partagé ou catalogue) ----------
  applyBase(state.base);
  for (const id of startLayers) setOverlay(id, true);
  if (state.indicator) applyIndicator(state.indicator);
  if (state.history) setHistory(state.history);
  panel.openGroupsOf(startLayers);
  refresh();
}

start().catch((err) => {
  console.error(err);
  showError(`Erreur au démarrage : ${err.message}`);
});
