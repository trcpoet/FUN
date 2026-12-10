/**
 * The storefront's map card: one Mapbox Static Images request in the app's own map
 * style (no map library on the shop's pages), with the game pins drawn over it by us
 * so they can glow. Web Mercator, 512px tiles — what the Static Images API renders.
 */

export type LngLat = { lng: number; lat: number };

const TILE = 512;

/** World pixel coordinates of a point at a zoom level. */
export function project(p: LngLat, zoom: number): { x: number; y: number } {
  const size = TILE * 2 ** zoom;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((p.lng + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Where a point lands on a `width`×`height` image centered on `center`, as fractions (0–1). */
export function pinPosition(center: LngLat, p: LngLat, zoom: number, width: number, height: number): { x: number; y: number } {
  const c = project(center, zoom);
  const q = project(p, zoom);
  return { x: 0.5 + (q.x - c.x) / width, y: 0.5 + (q.y - c.y) / height };
}

/** The closest zoom (to a quarter step) that keeps every point `pad` px inside the image. */
export function fitZoom(center: LngLat, points: LngLat[], width: number, height: number, pad = 32, min = 9, max = 14): number {
  if (points.length === 0) return 12;
  const c = project(center, 0);
  let dx = 0;
  let dy = 0;
  for (const p of points) {
    const q = project(p, 0);
    dx = Math.max(dx, Math.abs(q.x - c.x));
    dy = Math.max(dy, Math.abs(q.y - c.y));
  }
  const fits = (z: number) => dx * 2 ** z <= width / 2 - pad && dy * 2 ** z <= height / 2 - pad;
  for (let z = max; z >= min; z -= 0.25) if (fits(z)) return z;
  return min;
}

/** Rounded to ~1 km: the backdrop needs no more of where someone is, and it caches better. */
export function coarse(p: LngLat): LngLat {
  return { lng: Math.round(p.lng * 100) / 100, lat: Math.round(p.lat * 100) / 100 };
}

/**
 * The Static Images URL for a `mapbox://styles/<owner>/<id>` style, or null when there
 * is no token or the style isn't a Mapbox-hosted one. Width and height are CSS pixels;
 * the image is fetched at 2x.
 */
export function staticMapUrl(opts: { style: string; token: string | undefined; center: LngLat; zoom: number; width: number; height: number }): string | null {
  const token = opts.token?.trim();
  const m = /^mapbox:\/\/styles\/([^/]+)\/([^/?#]+)$/.exec(opts.style.trim());
  if (!token || !m) return null;
  const w = Math.min(1280, Math.round(opts.width));
  const h = Math.min(1280, Math.round(opts.height));
  const { lng, lat } = opts.center;
  return (
    `https://api.mapbox.com/styles/v1/${m[1]}/${m[2]}/static/` +
    `${lng.toFixed(4)},${lat.toFixed(4)},${opts.zoom.toFixed(2)},0/${w}x${h}@2x` +
    `?access_token=${encodeURIComponent(token)}`
  );
}
