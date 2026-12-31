// État de la carte dans l'adresse de la page (#…) : une vue se partage en copiant le lien.
// Exemple : #c=2.35,48.85,5.2&b=plan&i=gdp&l=capitals,ports&h=1914&d=2026-12-18

const round = (n, digits) => Number(n.toFixed(digits));

export function buildHash(state) {
  const parts = [];
  if (state.center) parts.push(`c=${round(state.center[0], 4)},${round(state.center[1], 4)},${round(state.zoom, 2)}`);
  if (state.base) parts.push(`b=${encodeURIComponent(state.base)}`);
  if (state.indicator) parts.push(`i=${encodeURIComponent(state.indicator)}`);
  if (state.layers?.length) parts.push(`l=${state.layers.map(encodeURIComponent).join(",")}`);
  if (state.history) parts.push(`h=${encodeURIComponent(state.history)}`);
  if (state.history && state.historyView) parts.push(`hv=${encodeURIComponent(state.historyView)}`);
  if (state.date) parts.push(`d=${state.date}`);
  return `#${parts.join("&")}`;
}

export function parseHash(hash) {
  const out = {};
  for (const part of hash.replace(/^#/, "").split("&")) {
    const [key, raw = ""] = part.split("=");
    const value = decodeURIComponent(raw);
    if (key === "c") {
      const [lon, lat, zoom] = value.split(",").map(Number);
      if ([lon, lat, zoom].every(Number.isFinite)) Object.assign(out, { center: [lon, lat], zoom });
    } else if (key === "b" && value) out.base = value;
    else if (key === "i" && value) out.indicator = value;
    else if (key === "l") out.layers = raw ? raw.split(",").map(decodeURIComponent).filter(Boolean) : [];
    else if (key === "h" && value) out.history = value;
    else if (key === "hv" && /^[a-z]+$/.test(value)) out.historyView = value;
    else if (key === "d" && /^\d{4}-\d{2}-\d{2}$/.test(value)) out.date = value;
  }
  return out;
}

/** Date d'hier en UTC (les images satellite du jour ne sont complètes que le lendemain). */
export function yesterdayUtc(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return d.toISOString().slice(0, 10);
}

export function shiftDate(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
