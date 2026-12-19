// Panneau des couches (à gauche) : fonds, indicateur, couches par thème, filtre, réglages.
// Ne connaît pas MapLibre : il appelle seulement les fonctions qu'on lui donne.

import { escapeHtml, formatValue } from "./format.js";
import { swatchHtml } from "./legend.js";
import { legendEntries } from "./styles.js";

const normalize = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const g = item[key] ?? "Autres";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(item);
  }
  return groups;
}

function baseCard(base, checked) {
  const [a, b, c] = base.preview ?? ["#222", "#333", "#444"];
  return `
    <label class="base-card" title="${escapeHtml(base.title)}">
      <input type="radio" name="base" value="${escapeHtml(base.id)}" ${checked ? "checked" : ""}>
      <span class="base-thumb" style="background:linear-gradient(135deg, ${a} 0 45%, ${b} 45% 75%, ${c} 75%)"></span>
      <span class="base-name">${escapeHtml(base.title.replace(/ \(.*\)$/, ""))}</span>
    </label>`;
}

function indicatorSelect(indicators, stats) {
  const groups = groupBy(indicators, "group");
  const options = [...groups].map(([group, items]) => `
    <optgroup label="${escapeHtml(group)}">
      ${items.map((i) => `<option value="${escapeHtml(i.id)}" ${stats[i.id] ? "" : "disabled"}>${escapeHtml(i.title)}${stats[i.id] ? "" : " (pas de données)"}</option>`).join("")}
    </optgroup>`).join("");
  return `<select id="indicator" class="select"><option value="">Aucun</option>${options}</select>`;
}

function layerRow(item, count) {
  const sample = item.isHistory
    ? { type: "fill", color: "#e9c46a" }
    : item.style.type === "raster" ? { type: "fill", color: item.style.color } : legendEntries(item)[0];
  const search = normalize(`${item.title} ${item.description ?? ""} ${item.group}`);
  return `
    <div class="layer" data-id="${escapeHtml(item.id)}" data-search="${escapeHtml(search)}">
      <label class="layer-main">
        <span class="switch"><input type="checkbox" data-toggle ${item.visible ? "checked" : ""}><span></span></span>
        <span class="swatch-box">${swatchHtml(sample)}</span>
        <span class="layer-title">${escapeHtml(item.title)}</span>
        <span class="layer-state"></span>
      </label>
      <button class="icon-btn info-btn" data-info title="Détails et réglages" aria-label="Détails">ⓘ</button>
      <div class="layer-details" hidden>
        ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
        <p class="muted-text">Source : ${escapeHtml(item.attribution ?? "?")}${count ? ` · ${formatValue(count, "integer")} objets` : ""}</p>
        <div class="details-row">
          <label class="opacity">Opacité <input type="range" min="0.1" max="1" step="0.05" value="1" data-opacity></label>
          ${item.isHistory || item.style.type === "raster" ? "" : `<button class="text-btn" data-zoom>Voir tout</button>`}
        </div>
      </div>
    </div>`;
}

/**
 * @param data    {catalog, stats, built, report}
 * @param actions {onBase, onIndicator, onToggle(id, on), onOpacity(id, v), onZoomTo(id), onHideAll}
 */
export function buildPanel(root, { catalog, stats, built, report }, actions) {
  const available = catalog.overlays.filter((o) => o.live || o.raster || built[o.id]);
  const missing = catalog.overlays.filter((o) => !(o.live || o.raster || built[o.id]));
  const items = [...available];
  if (catalog.history && built.history) {
    items.push({ ...catalog.history, id: "history", isHistory: true, group: catalog.history.group, style: { type: "fill" } });
  }
  const order = [...(catalog.groups ?? []), catalog.history?.group];
  const groups = [...groupBy(items, "group")].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));

  root.innerHTML = `
    <div class="panel-head">
      <input id="layer-filter" class="input" type="search" placeholder="Filtrer les couches…" autocomplete="off">
    </div>
    <div class="panel-scroll">
      <section class="block">
        <div class="block-title">Fond de carte</div>
        <div class="base-grid">${catalog.bases.map((b) => baseCard(b, b.default)).join("")}</div>
      </section>
      <section class="block">
        <div class="block-title">Colorer les pays selon</div>
        ${indicatorSelect(catalog.indicators, stats)}
      </section>
      ${groups.map(([group, list]) => `
        <details class="group" data-group="${escapeHtml(group)}">
          <summary><span>${escapeHtml(group)}</span><span class="count-badge" hidden></span></summary>
          ${list.map((item) => layerRow(item, built[item.id]?.features)).join("")}
        </details>`).join("")}
      <div class="panel-foot">
        <button class="text-btn" data-hide-all>Tout masquer</button>
        ${missing.length || report?.errors?.length ? `
          <details class="missing">
            <summary>${missing.length} couche(s) indisponible(s)</summary>
            <ul>${missing.map((o) => `<li>${escapeHtml(o.title)}</li>`).join("")}</ul>
            <p class="muted-text small">Source en panne lors de la dernière mise à jour, ou fichier à télécharger à la main (voir le README).</p>
          </details>` : ""}
      </div>
    </div>`;

  // --- événements ---
  root.querySelectorAll('input[name="base"]').forEach((r) => r.addEventListener("change", () => actions.onBase(r.value)));
  const select = root.querySelector("#indicator");
  select.addEventListener("change", () => actions.onIndicator(select.value || null));
  root.querySelector("[data-hide-all]").addEventListener("click", () => actions.onHideAll());

  root.querySelectorAll(".layer").forEach((row) => {
    const id = row.dataset.id;
    row.querySelector("[data-toggle]").addEventListener("change", (e) => actions.onToggle(id, e.target.checked));
    row.querySelector("[data-info]").addEventListener("click", () => {
      const details = row.querySelector(".layer-details");
      details.hidden = !details.hidden;
      row.classList.toggle("open", !details.hidden);
    });
    row.querySelector("[data-opacity]").addEventListener("input", (e) => actions.onOpacity(id, Number(e.target.value)));
    row.querySelector("[data-zoom]")?.addEventListener("click", () => actions.onZoomTo(id));
  });

  const filter = root.querySelector("#layer-filter");
  filter.addEventListener("input", () => {
    const q = normalize(filter.value).trim();
    root.querySelectorAll(".group").forEach((g) => {
      let shown = 0;
      g.querySelectorAll(".layer").forEach((row) => {
        const match = !q || row.dataset.search.includes(q);
        row.hidden = !match;
        if (match) shown++;
      });
      g.hidden = shown === 0;
      if (q) g.open = true;
    });
  });

  // --- mises à jour depuis la carte ---
  function refreshBadges() {
    root.querySelectorAll(".group").forEach((g) => {
      const n = g.querySelectorAll("[data-toggle]:checked").length;
      const badge = g.querySelector(".count-badge");
      badge.textContent = String(n);
      badge.hidden = n === 0;
    });
  }
  refreshBadges();

  return {
    setLayer(id, on) {
      const box = root.querySelector(`.layer[data-id="${CSS.escape(id)}"] [data-toggle]`);
      if (box) box.checked = on;
      refreshBadges();
    },
    setBase(id) {
      const radio = root.querySelector(`input[name="base"][value="${CSS.escape(id)}"]`);
      if (radio) radio.checked = true;
    },
    setIndicator(id) {
      select.value = id ?? "";
    },
    /** état d'une couche : "chargement", "erreur", ou rien */
    setStatus(id, status, message = "") {
      const cell = root.querySelector(`.layer[data-id="${CSS.escape(id)}"] .layer-state`);
      if (!cell) return;
      cell.className = `layer-state ${status ?? ""}`;
      cell.title = message;
    },
    openGroupsOf(ids) {
      for (const id of ids) root.querySelector(`.layer[data-id="${CSS.escape(id)}"]`)?.closest(".group")?.setAttribute("open", "");
    },
    refreshBadges,
  };
}
