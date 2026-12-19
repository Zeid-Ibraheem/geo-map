// Couches en direct : conversion des réponses des services en GeoJSON, adresses selon la vue.

const EARTH_KM = 6371;
const KM_PER_NM = 1.852;

/** Réponse au format ADS-B Exchange v2 (adsb.lol, adsb.fi…) → points GeoJSON. */
export function adsbToGeojson(payload) {
  const features = [];
  for (const ac of payload?.ac ?? []) {
    if (typeof ac.lat !== "number" || typeof ac.lon !== "number") continue;
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [ac.lon, ac.lat] },
      properties: {
        flight: (ac.flight ?? "").trim() || ac.r || ac.hex,
        t: ac.t ?? null,
        r: ac.r ?? null,
        alt_baro: typeof ac.alt_baro === "number" ? ac.alt_baro : null,
        gs: typeof ac.gs === "number" ? Math.round(ac.gs) : null,
        track: ac.track ?? ac.true_heading ?? ac.mag_heading ?? 0,
        hex: ac.hex ?? null,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

export function toGeojson(format, payload) {
  if (format === "adsb") return adsbToGeojson(payload);
  return payload; // déjà du GeoJSON (USGS…)
}

/** Distance entre deux points en km (formule de haversine). */
export function distanceKm([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(a));
}

/** Adresse d'une couche qui suit la vue : centre et rayon (en milles nautiques, plafonné). */
export function liveUrl(live, center, corner) {
  if (!live.follow_view) return live.url;
  const radiusNm = Math.ceil(distanceKm(center, corner) / KM_PER_NM);
  const dist = Math.max(5, Math.min(live.max_dist_nm ?? 250, radiusNm));
  return live.url
    .replace("{lat}", center[1].toFixed(3))
    .replace("{lon}", center[0].toFixed(3))
    .replace("{dist}", String(dist));
}
