/**
 * Satellite snapshots of a spot, from the Mapbox Static Images API.
 *
 * Most venues have no photo, and no game or note ever does. A card that leads
 * with a big image (the DevEvent poster layout) needs something real to show,
 * and the court or field itself, seen from above, is the most honest picture of
 * a pickup spot there is.
 *
 * Cost is per image request, so the URLs are built to be cache-friendly: a few
 * fixed sizes rather than whatever width a card happens to have, and coordinates
 * rounded to 5 decimal places (about a metre), so every card for one venue asks
 * for byte-identical URLs. Images are only requested when a poster scrolls into
 * view (`loading="lazy"` at the call site).
 *
 * Mapbox's logo and attribution stay on the image: they are a licence
 * requirement unless attribution is shown elsewhere, and it isn't.
 */

const MAPBOX_TOKEN =
  (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim() || undefined;

/** Plain imagery, no labels: a poster, not a map. */
const SATELLITE_STYLE = "mapbox/satellite-v9";

/** The Static Images API refuses anything larger on either side. */
const MAX_SIDE_PX = 1280;

export type SnapshotSize = "card" | "hero" | "thumb";

/**
 * The only sizes the app asks for.
 *
 * `card` is DevEvent's 410×300 poster. `hero` is the place panel's banner.
 * `thumb` is the create panel's "here is your pin" preview, a step further out
 * so the surroundings are recognisable.
 */
export const SNAPSHOT_SIZES: Record<SnapshotSize, { width: number; height: number; zoom: number }> = {
  card: { width: 410, height: 300, zoom: 17 },
  hero: { width: 800, height: 450, zoom: 17 },
  thumb: { width: 400, height: 225, zoom: 16 },
};

export type SnapshotOptions = {
  /** Drop a teal pin on the spot — for "this is where your game will be". */
  pin?: boolean;
};

function roundCoord(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

function validLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

/**
 * The URL itself, with the token passed in so it can be tested.
 *
 * Returns `null` rather than a URL that would 401 or 422: no token, or a
 * coordinate that is not on Earth. Callers treat null as "use the artwork".
 */
export function buildSatelliteSnapshotUrl(
  token: string | null | undefined,
  point: { lat: number; lng: number },
  size: SnapshotSize,
  options: SnapshotOptions = {},
): string | null {
  const key = token?.trim();
  if (!key) return null;
  if (!validLatLng(point.lat, point.lng)) return null;

  const spec = SNAPSHOT_SIZES[size];
  const width = Math.min(spec.width, MAX_SIDE_PX);
  const height = Math.min(spec.height, MAX_SIDE_PX);
  const lat = roundCoord(point.lat);
  const lng = roundCoord(point.lng);

  // Overlays come before the camera in the path: `pin-l+<hex>(lng,lat)/`.
  const overlay = options.pin ? `pin-l+00f2fe(${lng},${lat})/` : "";

  return (
    `https://api.mapbox.com/styles/v1/${SATELLITE_STYLE}/static/` +
    `${overlay}${lng},${lat},${spec.zoom},0/${width}x${height}@2x` +
    `?access_token=${encodeURIComponent(key)}`
  );
}

/** A snapshot of the spot, or `null` when there is no token configured. */
export function satelliteSnapshotUrl(
  point: { lat: number; lng: number } | null | undefined,
  size: SnapshotSize,
  options: SnapshotOptions = {},
): string | null {
  if (!point) return null;
  return buildSatelliteSnapshotUrl(MAPBOX_TOKEN, point, size, options);
}
