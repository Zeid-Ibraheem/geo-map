// Recherche : objets des couches chargées (bases, centrales…) + lieux du monde (Photon, OpenStreetMap).

import { escapeHtml } from "./format.js";

const normalize = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Index d'une couche : nom + coordonnées de chaque point nommé. */
export function indexFeatures(overlay, geojson) {
  const key = overlay.popup?.title;
  if (!key) return [];
  const out = [];
  for (const f of geojson.features) {
    if (f.geometry?.type !== "Point") continue;
    const name = f.properties?.[key];
    if (name) out.push({ name: String(name), key: normalize(name), coords: f.geometry.coordinates, layer: overlay.id, layerTitle: overlay.title });
  }
  return out;
}

/** Les meilleurs résultats : d'abord ceux qui commencent par le texte cherché. */
export function searchIndex(entries, query, limit = 6) {
  const q = normalize(query).trim();
  if (q.length < 2) return [];
  const starts = [];
  const contains = [];
  for (const e of entries) {
    if (e.key.startsWith(q)) starts.push(e);
    else if (e.key.includes(q)) contains.push(e);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Réponse de Photon → résultats affichables (avec emprise quand il y en a une). */
export function parsePhoton(payload) {
  return (payload?.features ?? []).map((f) => {
    const p = f.properties ?? {};
    const where = [p.state, p.country].filter((x) => x && x !== p.name).join(", ");
    return {
      name: p.name ?? "?",
      detail: [p.osm_value, where].filter(Boolean).join(" · "),
      coords: f.geometry.coordinates,
      extent: p.extent ?? null, // [ouest, nord, est, sud]
    };
  });
}

/**
 * Relie le champ de recherche à la carte.
 * @param onPick(result) appelé au choix d'un résultat
 */
export function bindSearch(input, list, { geocoderUrl, localEntries, onPick }) {
  let timer = null;
  let results = [];
  let controller = null;

  function render() {
    list.innerHTML = results.length
      ? results.map((r, i) => `
          <button class="result" data-i="${i}" role="option">
            <span class="result-name">${escapeHtml(r.name)}</span>
            <span class="result-detail">${escapeHtml(r.detail ?? r.layerTitle ?? "")}</span>
          </button>`).join("")
      : "";
    list.hidden = results.length === 0;
  }

  async function run(query) {
    const local = searchIndex(localEntries(), query, 5).map((e) => ({ ...e, detail: e.layerTitle }));
    results = local;
    render();
    if (normalize(query).trim().length < 3 || !geocoderUrl) return;
    controller?.abort();
    controller = new AbortController();
    try {
      const response = await fetch(geocoderUrl.replace("{q}", encodeURIComponent(query)), { signal: controller.signal });
      const places = parsePhoton(await response.json());
      results = [...local, ...places].slice(0, 9);
      render();
    } catch (err) {
      if (err.name !== "AbortError") console.warn("Recherche de lieux indisponible :", err.message);
    }
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), 220);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && results[0]) { onPick(results[0]); list.hidden = true; input.blur(); }
    if (e.key === "Escape") { list.hidden = true; input.blur(); }
  });
  list.addEventListener("click", (e) => {
    const button = e.target.closest(".result");
    if (!button) return;
    onPick(results[Number(button.dataset.i)]);
    list.hidden = true;
  });
  document.addEventListener("click", (e) => {
    if (!list.contains(e.target) && e.target !== input) list.hidden = true;
  });
}
