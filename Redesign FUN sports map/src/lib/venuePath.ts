/**
 * Where a venue's own page lives, and how the map is asked to act on one.
 *
 * A venue id is an OSM reference such as `way/287016135`, so the page is
 * `/venues/way/287016135`: the slash stays a slash (each segment is encoded on
 * its own), and the route reads everything after `/venues/` as the id.
 */

export function venuePagePath(venueId: string): string {
  const segments = venueId
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(encodeURIComponent);
  return `/venues/${segments.join("/")}`;
}

/** The venue id from the `/venues/*` splat, or null when there is none. */
export function venueIdFromSplat(splat: string | null | undefined): string | null {
  if (typeof splat !== "string") return null;
  const segments = splat
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  return segments.length > 0 ? segments.join("/") : null;
}

/**
 * What the map should do once it has opened a venue from `?focusVenueId=` —
 * the venue page's "Route", "Start a game here" and "Leave a note" hand off
 * to the map this way, because those live on the map.
 */
export type VenueMapAction = "route" | "create" | "note";

const VENUE_MAP_ACTIONS: readonly VenueMapAction[] = ["route", "create", "note"];

export function venueMapActionFrom(raw: string | null | undefined): VenueMapAction | null {
  const value = raw?.trim().toLowerCase();
  return (VENUE_MAP_ACTIONS as readonly string[]).includes(value ?? "") ? (value as VenueMapAction) : null;
}

/** The map, focused on a venue, optionally asked to do one thing there. */
export function venueOnMapPath(venueId: string, then?: VenueMapAction | null): string {
  const params = new URLSearchParams({ focusVenueId: venueId });
  if (then) params.set("then", then);
  return `/?${params.toString()}`;
}

/**
 * The venue to reopen when Back returns to the map from that venue's page.
 *
 * Opening the page unmounts the map, so the panel the person left from would
 * otherwise be gone when they came back. Session storage, not history state:
 * the map's own panel entry (`useHistoryBackClose`) owns the history stack here,
 * and rewriting it on the way out would race that bookkeeping.
 */
const RETURN_KEY = "fun_map_return_venue";
/** Long enough to read a page; short enough that an old visit can't reopen anything. */
export const MAP_RETURN_MAX_AGE_MS = 30 * 60 * 1000;

export function rememberMapVenue(venueId: string, nowMs: number = Date.now()): void {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ id: venueId, at: nowMs }));
  } catch {
    // Private mode or storage full: Back simply lands on the map without the panel.
  }
}

export function forgetMapVenue(): void {
  try {
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Nothing to forget.
  }
}

/** Read and clear the remembered venue; null when there is none or it is stale. */
export function takeMapVenue(nowMs: number = Date.now()): string | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { id?: unknown; at?: unknown };
    if (typeof parsed.id !== "string" || !parsed.id.trim()) return null;
    if (typeof parsed.at !== "number" || nowMs - parsed.at > MAP_RETURN_MAX_AGE_MS || parsed.at > nowMs) {
      return null;
    }
    return parsed.id;
  } catch {
    return null;
  }
}
