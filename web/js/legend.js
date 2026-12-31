// Légende (à droite) : ce que signifie chaque couleur et chaque icône visible.

import { escapeHtml, formatValue } from "./format.js";
import { iconDataUrl } from "./icons.js";
import { legendEntries } from "./styles.js";
import { yearLabel } from "./timebar.js";

/** Pastille HTML : icône, trait, surface ou rond selon le type de couche. */
export function swatchHtml({ type, icon, color, dash }) {
  if (type === "icon") return `<img class="swatch-icon" alt="" src="${iconDataUrl(icon, color)}">`;
  if (type === "label") return `<span class="swatch-text" style="--c:${color}">Aa</span>`;
  const cls = type === "line" ? (dash ? "swatch-line dashed" : "swatch-line") : type === "fill" || type === "raster" ? "swatch-fill" : "swatch-circle";
  return `<span class="swatch ${cls}" style="--c:${color}"></span>`;
}

const HEAT_GRADIENT = "linear-gradient(90deg, #5a0b2e, #b5172d, #ff6a00, #ffd23f, #fffbe6)";

function indicatorHtml(indicator, scale, noDataColor) {
  const fmt = (v) => formatValue(v, indicator.format, indicator.unit);
  const years = scale.years ? (scale.years[0] === scale.years[1] ? `${scale.years[0]}` : `${scale.years[0]}–${scale.years[1]}`) : null;
  const rows = scale.kind === "category"
    ? scale.categories.map((c) => `<div class="legend-row">${swatchHtml({ type: "fill", color: c.color })}${escapeHtml(c.label)} <span class="muted-text">· ${c.count}</span></div>`)
    : scale.ranges.map((r) => `<div class="legend-row">${swatchHtml({ type: "fill", color: r.color })}${escapeHtml(fmt(r.from))} → ${escapeHtml(fmt(r.to))}</div>`);
  return `
    <section>
      <div class="legend-title">${escapeHtml(indicator.title)}</div>
      ${rows.join("")}
      <div class="legend-row">${swatchHtml({ type: "fill", color: noDataColor })}${escapeHtml(indicator.no_data_label ?? "Pas de donnée")}</div>
      <div class="legend-note">${scale.count} pays${years ? ` · ${escapeHtml(years)}` : ""} · ${escapeHtml(indicator.attribution)}</div>
    </section>`;
}

function overlayHtml(overlay) {
  if (overlay.style.type === "heatmap") {
    return `
      <section>
        <div class="legend-title">${escapeHtml(overlay.title)}</div>
        <div class="legend-row"><span class="heat-bar" style="background:${HEAT_GRADIENT}"></span></div>
        <div class="legend-note">Densité des événements (pondérée par le nombre de morts). De près, chaque point est un événement :</div>
        ${legendEntries(overlay).map((e) => `<div class="legend-row">${swatchHtml({ ...e, type: "circle" })}${escapeHtml(e.label)}</div>`).join("")}
      </section>`;
  }
  const entries = legendEntries(overlay);
  const single = entries.length === 1;
  return `
    <section>
      ${single ? "" : `<div class="legend-title">${escapeHtml(overlay.title)}</div>`}
      ${entries.map((e) => `<div class="legend-row">${swatchHtml(e)}${escapeHtml(e.label)}</div>`).join("")}
    </section>`;
}

/**
 * Frontières historiques. view : {id, title, description}, entries : [{label, color}] (empires ou
 * religions présents cette année-là, les plus étendus d'abord).
 */
function historyHtml(year, palette, view, entries, noDataColor) {
  const title = `${view?.id === "religions" ? "Religions" : view?.id === "empires" ? "Empires" : "Frontières"} en ${yearLabel(year)}`;
  const rows = entries?.length
    ? entries.map((e) => `<div class="legend-row">${swatchHtml({ type: "fill", color: e.color })}${escapeHtml(e.label)}</div>`).join("")
    : `<div class="legend-row"><span class="palette-bar">${palette.slice(0, 6).map((c) => `<span style="background:${c}"></span>`).join("")}</span>Une couleur par État</div>`;
  return `
    <section>
      <div class="legend-title">${escapeHtml(title)}</div>
      ${rows}
      ${view?.id === "empires" ? `<div class="legend-row">${swatchHtml({ type: "fill", color: "#4a4e58" })}Autres États</div>` : ""}
      ${view?.id === "religions" ? `<div class="legend-row">${swatchHtml({ type: "fill", color: noDataColor })}Non classé</div>` : ""}
      ${view?.description ? `<div class="legend-note">${escapeHtml(view.description)}</div>` : ""}
    </section>`;
}

/**
 * @param state {indicator, scale, noDataColor, overlays, history, palette, collapsed}
 */
export function renderLegend(root, state, onToggle) {
  const parts = [];
  if (state.indicator && state.scale) parts.push(indicatorHtml(state.indicator, state.scale, state.noDataColor));
  if (state.history) parts.push(historyHtml(state.history, state.palette, state.historyView, state.historyEntries, state.noDataColor));
  for (const ov of state.overlays) parts.push(overlayHtml(ov));
  root.hidden = parts.length === 0;
  if (!parts.length) return;
  root.innerHTML = `
    <button class="card-head legend-head" aria-expanded="${!state.collapsed}">
      <span>Légende</span><span class="muted-text">${state.collapsed ? "▸" : "▾"}</span>
    </button>
    <div class="legend-body" ${state.collapsed ? "hidden" : ""}>${parts.join("")}</div>`;
  root.querySelector(".legend-head").addEventListener("click", onToggle);
}
