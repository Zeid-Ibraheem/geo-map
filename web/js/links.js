// « Ouvrir cette vue dans… » : adresses des autres cartes, centrées au même endroit.

/**
 * @param template adresse avec {lat} {lon} {z} (zoom décimal) {zi} (zoom entier) {w} {s} {e} {n} (bords)
 * @param view     {lat, lon, zoom, bounds: [w, s, e, n]}
 */
export function fillTemplate(template, view) {
  const [w, s, e, n] = view.bounds.map((v) => v.toFixed(4));
  const values = {
    lat: view.lat.toFixed(4),
    lon: view.lon.toFixed(4),
    z: view.zoom.toFixed(1),
    zi: String(Math.max(1, Math.round(view.zoom))),
    w, s, e, n,
  };
  return template.replace(/\{(lat|lon|zi|z|w|s|e|n)\}/g, (_, key) => values[key]);
}

/** Le lien suit-il la vue, ou ouvre-t-il juste le site ? */
export function followsView(template) {
  return /\{(lat|lon|w)\}/.test(template);
}
