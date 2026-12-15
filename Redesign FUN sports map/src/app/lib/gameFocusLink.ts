import type { GameRow } from "../../lib/supabase";

/**
 * A link that opens a game on the map, saying where it is.
 *
 * The map holds only the games around its centre. For one outside it the map has to find where
 * the game is first, and `get_game_lat_lng` is for members — so a guest's link to a game 20 km
 * away used to end in "That game isn't on the map anymore". A link that carries the game's
 * (public) location needs no lookup: the map moves there and opens the card when it loads.
 */
export function gameFocusPath(g: Pick<GameRow, "id" | "lat" | "lng"> & { visibility?: string | null }): string {
  const id = `focusGameId=${encodeURIComponent(g.id)}`;
  // Only a public game's place goes in the address: a friends-only or invite-only game's stays
  // behind the members' lookup, rather than in a URL that can be copied.
  const isPublic = (g.visibility ?? "public") === "public";
  const near =
    isPublic && Number.isFinite(g.lat) && Number.isFinite(g.lng) ? `&near=${g.lat.toFixed(5)},${g.lng.toFixed(5)}` : "";
  return `/?${id}${near}`;
}

/** The `near` of a focus link, or null when it is missing or not a place on Earth. */
export function parseNearHint(raw: string | null): { lat: number; lng: number } | null {
  if (!raw) return null;
  const parts = raw.split(",");
  if (parts.length !== 2) return null;
  const [lat, lng] = parts.map((p) => (p.trim() === "" ? Number.NaN : Number(p)));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
