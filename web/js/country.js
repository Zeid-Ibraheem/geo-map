// Fiche pays : tous les indicateurs d'un pays, avec son rang, et ses alliances.

import { escapeHtml, formatValue } from "./format.js";

/** Drapeau à partir du code à 2 lettres (caractères « indicateur régional » d'Unicode). */
export function flagEmoji(iso2) {
  if (!/^[A-Z]{2}$/.test(iso2 ?? "")) return "";
  return String.fromCodePoint(...[...iso2].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/** Rang (1 = plus grande valeur) et nombre de pays qui ont une donnée. */
export function rankOf(values, iso3) {
  const mine = values?.[iso3]?.v;
  if (!Number.isFinite(mine)) return null;
  const all = Object.values(values).map((d) => d.v).filter(Number.isFinite);
  return { rank: all.filter((v) => v > mine).length + 1, total: all.length };
}

/** Lignes de la fiche, regroupées par thème, dans l'ordre du catalogue. */
export function countryProfile(iso3, indicators, stats) {
  const groups = new Map();
  for (const ind of indicators) {
    const d = stats[ind.id]?.[iso3];
    if (!d) continue;
    if (!groups.has(ind.group)) groups.set(ind.group, []);
    groups.get(ind.group).push({ id: ind.id, title: ind.title, value: formatValue(d.v, ind.format, ind.unit), year: d.y, rank: rankOf(stats[ind.id], iso3) });
  }
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

export function alliancesOf(iso3, alliances) {
  return Object.values(alliances?.alliances ?? {})
    .filter((a) => a.members.includes(iso3))
    .map((a) => ({ name: a.name.split(" (")[0], status: a.status?.[iso3] ?? null }));
}

export function renderCountry(root, { iso3, iso2, name }, indicators, stats, alliances, activeIndicator) {
  const groups = countryProfile(iso3, indicators, stats);
  const tags = alliancesOf(iso3, alliances)
    .map((a) => `<span class="tag${a.status ? " muted" : ""}">${escapeHtml(a.name)}${a.status ? ` · ${escapeHtml(a.status)}` : ""}</span>`).join("");
  const rows = groups.map(({ group, rows: list }) => `
    <div class="fiche-group">${escapeHtml(group)}</div>
    ${list.map((r) => `
      <div class="fiche-row${r.id === activeIndicator ? " active" : ""}" data-indicator="${escapeHtml(r.id)}">
        <span class="fiche-label">${escapeHtml(r.title)}</span>
        <span class="fiche-value">${escapeHtml(r.value)}</span>
        <span class="fiche-rank">${r.rank ? `${r.rank.rank}<sup>e</sup>/${r.rank.total}` : ""} · ${escapeHtml(String(r.year ?? ""))}</span>
      </div>`).join("")}`).join("");
  root.innerHTML = `
    <div class="card-head">
      <div class="fiche-title"><span class="flag">${flagEmoji(iso2)}</span>${escapeHtml(name ?? iso3)}</div>
      <button class="icon-btn" data-action="close" title="Fermer (Échap)" aria-label="Fermer">✕</button>
    </div>
    ${tags ? `<div class="tags">${tags}</div>` : ""}
    ${rows || `<p class="muted-text">Aucun indicateur disponible pour ce pays.</p>`}
    <p class="muted-text small">Rang : 1 = valeur la plus haute. Clique sur une ligne pour colorer la carte.</p>`;
  root.hidden = false;
}
