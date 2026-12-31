// Frise du bas : année des frontières historiques et date des images satellite.

import { shiftDate } from "./state.js";

/** « bc500 » → « 500 av. J.-C. », « 1914 » → « 1914 ». */
export function yearLabel(key) {
  return key.startsWith("bc") ? `${Number(key.slice(2)).toLocaleString("fr-FR")} av. J.-C.` : key;
}

/**
 * @param state   {history: année|null, showHistory, date, showDate, years,
 *                 views: [{id, title, disabled, hint}], historyView}
 * @param actions {onYear(année), onDate(date), onPlay(), onView(id)}
 */
export function renderTimebar(root, state, actions) {
  const parts = [];
  if (state.showHistory && state.years.length) {
    const i = Math.max(0, state.years.indexOf(state.history));
    parts.push(`
      <div class="tb-block">
        <span class="tb-title">Frontières</span>
        <button class="icon-btn" data-step="-1" title="Date précédente">‹</button>
        <input class="tb-range" type="range" min="0" max="${state.years.length - 1}" value="${i}" aria-label="Année">
        <button class="icon-btn" data-step="1" title="Date suivante">›</button>
        <button class="icon-btn" data-play title="Lecture">${state.playing ? "❚❚" : "▶"}</button>
        <span class="tb-value">${yearLabel(state.years[i])}</span>
        ${state.views?.length ? `<span class="tb-views" role="group" aria-label="Couleurs">${state.views.map((v) => `
          <button data-view="${v.id}" class="${v.id === state.historyView ? "active" : ""}" ${v.disabled ? "disabled" : ""}
            title="${v.hint ?? ""}">${v.title}</button>`).join("")}</span>` : ""}
      </div>`);
  }
  if (state.showDate) {
    parts.push(`
      <div class="tb-block">
        <span class="tb-title">Images du</span>
        <button class="icon-btn" data-day="-1" title="Jour précédent">‹</button>
        <input class="tb-date" type="date" value="${state.date}" max="${state.maxDate}">
        <button class="icon-btn" data-day="1" title="Jour suivant" ${state.date >= state.maxDate ? "disabled" : ""}>›</button>
      </div>`);
  }
  root.innerHTML = parts.join("");
  root.hidden = parts.length === 0;
  if (!parts.length) return;

  const range = root.querySelector(".tb-range");
  range?.addEventListener("input", () => actions.onYear(state.years[Number(range.value)]));
  root.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const i = Math.max(0, Math.min(state.years.length - 1, state.years.indexOf(state.history) + Number(b.dataset.step)));
    actions.onYear(state.years[i]);
  }));
  root.querySelector("[data-play]")?.addEventListener("click", () => actions.onPlay());
  root.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => actions.onView?.(b.dataset.view)));
  const dateInput = root.querySelector(".tb-date");
  dateInput?.addEventListener("change", () => dateInput.value && actions.onDate(dateInput.value));
  root.querySelectorAll("[data-day]").forEach((b) => b.addEventListener("click", () => {
    const next = shiftDate(state.date, Number(b.dataset.day));
    if (next <= state.maxDate) actions.onDate(next);
  }));
}
