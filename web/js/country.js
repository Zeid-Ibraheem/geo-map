// Fiche pays : tous les indicateurs d'un pays, avec son rang, ses alliances,
// ses peuples et religions en détail et son passé colonial.

import { categoriesOf } from "./choropleth.js";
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

/** Texte d'une valeur : nombre, catégorie (« Musulmans · 86,9 % »), ou groupe nommé (« Russes · 77,7 % »). */
export function valueText(d, indicator, catalog) {
  if (indicator.format === "category") {
    const label = categoriesOf(indicator, catalog)[d.v]?.label ?? String(d.v);
    return Number.isFinite(d.p) ? `${label} · ${formatValue(d.p, "decimal", "%")}` : label;
  }
  const text = formatValue(d.v, indicator.format, indicator.unit);
  return d.n ? `${d.n} · ${text}` : text;
}

/** Lignes de la fiche, regroupées par thème, dans l'ordre du catalogue. */
export function countryProfile(iso3, indicators, stats, catalog) {
  const groups = new Map();
  for (const ind of indicators) {
    const d = stats[ind.id]?.[iso3];
    if (!d) continue;
    if (!groups.has(ind.group)) groups.set(ind.group, []);
    groups.get(ind.group).push({
      id: ind.id, title: ind.title, value: valueText(d, ind, catalog), year: d.y,
      rank: ind.format === "category" ? null : rankOf(stats[ind.id], iso3),
    });
  }
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

/** « Haoussas 30 % · Yorubas 15,5 % · … » ; la précision de la source en infobulle. */
export function sharesHtml(shares, limit = 8) {
  const items = (shares?.items ?? []).slice(0, limit).map((it) => {
    const pct = it.p ? ` ${escapeHtml(it.p.replace(".", ","))} %` : "";
    const title = it.d ? ` title="${escapeHtml(it.d)}"` : "";
    return `<span class="share${it.d ? " has-detail" : ""}"${title}>${escapeHtml(it.n)}<b>${pct}</b></span>`;
  });
  return items.join(`<span class="share-sep">·</span>`);
}

/** Sections « Peuples », « Religions en détail », « Colonisation » à partir de profiles.json. */
export function profileHtml(profile, catalog) {
  if (!profile) return "";
  const parts = [];
  const year = (s) => (s?.year ? ` (${s.year})` : "");
  if (profile.ethnies) {
    parts.push(`<div class="fiche-group">Peuples${year(profile.ethnies)}</div><div class="fiche-shares">${sharesHtml(profile.ethnies)}</div>`);
  }
  if (profile.religions) {
    parts.push(`<div class="fiche-group">Religions en détail${year(profile.religions)}</div><div class="fiche-shares">${sharesHtml(profile.religions)}</div>`);
  }
  const empires = catalog?.profiles?.colonial?.empires ?? {};
  if (profile.colonisation?.length) {
    const rows = profile.colonisation.map((c) => `
      <span class="share"><i class="dot" style="background:${empires[c.e]?.color ?? "#888"}"></i>${escapeHtml(empires[c.e]?.label ?? c.e)}<b> ${c.de ?? "?"}–${c.a ?? "?"}</b></span>`);
    parts.push(`<div class="fiche-group">Colonisation européenne</div><div class="fiche-shares">${rows.join("")}</div>`);
  }
  if (!parts.length) return "";
  const sources = [catalog?.profiles?.factbook?.attribution, profile.colonisation ? catalog?.profiles?.colonial?.attribution : null].filter(Boolean);
  return `${parts.join("")}<p class="muted-text small">Survole un groupe pour la précision de la source. ${escapeHtml(sources.join(" · "))}</p>`;
}

export function alliancesOf(iso3, alliances) {
  return Object.values(alliances?.alliances ?? {})
    .filter((a) => a.members.includes(iso3))
    .map((a) => ({ name: a.name.split(" (")[0], status: a.status?.[iso3] ?? null }));
}

export function renderCountry(root, { iso3, iso2, name }, indicators, stats, alliances, activeIndicator, profile = null, catalog = null) {
  const groups = countryProfile(iso3, indicators, stats, catalog);
  const tags = alliancesOf(iso3, alliances)
    .map((a) => `<span class="tag${a.status ? " muted" : ""}">${escapeHtml(a.name)}${a.status ? ` · ${escapeHtml(a.status)}` : ""}</span>`).join("");
  const rows = groups.map(({ group, rows: list }) => `
    <div class="fiche-group">${escapeHtml(group)}</div>
    ${list.map((r) => `
      <div class="fiche-row${r.id === activeIndicator ? " active" : ""}" data-indicator="${escapeHtml(r.id)}">
        <span class="fiche-label">${escapeHtml(r.title)}</span>
        <span class="fiche-value">${escapeHtml(r.value)}</span>
        <span class="fiche-rank">${[r.rank ? `${r.rank.rank}<sup>e</sup>/${r.rank.total}` : "", escapeHtml(String(r.year ?? ""))].filter(Boolean).join(" · ")}</span>
      </div>`).join("")}`).join("");
  root.innerHTML = `
    <div class="card-head">
      <div class="fiche-title"><span class="flag">${flagEmoji(iso2)}</span>${escapeHtml(name ?? iso3)}</div>
      <button class="icon-btn" data-action="close" title="Fermer (Échap)" aria-label="Fermer">✕</button>
    </div>
    ${tags ? `<div class="tags">${tags}</div>` : ""}
    ${rows || `<p class="muted-text">Aucun indicateur disponible pour ce pays.</p>`}
    ${profileHtml(profile, catalog)}
    <p class="muted-text small">Rang : 1 = valeur la plus haute. Clique sur une ligne pour colorer la carte.</p>`;
  root.hidden = false;
}
