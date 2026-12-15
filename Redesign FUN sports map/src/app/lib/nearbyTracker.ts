import type { GameRow } from "../../lib/supabase";
import { isGameLive } from "../../lib/mapGameTimer";
import { VENUE_GAME_LIST_RADIUS_METERS } from "../map/mapConfig";
import {
  pickActiveVenues,
  rankHotPickVenues,
  splitGamesByLiveness,
  type HotPickVenue,
  type LatLng,
} from "./hotPicks";
import type { SportsVenueGeoJSON } from "./sportsVenueTypes";
import { partitionGamesByVenue } from "./venueActivity";

/**
 * What the map's Nearby tracker shows, from what the map already holds.
 *
 * The tracker replaces the Popular Venues tile that sat four levels deep in the feed. It asks
 * the network for nothing: the venues are the ones the map just drew, the games the ones on
 * its pins. That keeps it honest — it can never list a court the map doesn't show — and free.
 */
export type NearbySummary = {
  /** Where the list is measured from. Null: no location yet, so nothing is "near". */
  center: LatLng | null;
  /** Something live or starting soon, nearest live first. */
  active: HotPickVenue[];
  /** The closest venues with nothing on, after the active ones. */
  closest: HotPickVenue[];
  /** Games happening right now in the area the map loaded. */
  liveCount: number;
  /** Up to three venues for the collapsed widget's thumbnails. */
  thumbs: HotPickVenue[];
  /** Live games first, then the soonest to start. */
  games: GameRow[];
};

export const EMPTY_NEARBY: NearbySummary = {
  center: null,
  active: [],
  closest: [],
  liveCount: 0,
  thumbs: [],
  games: [],
};

export type NearbyOptions = {
  /**
   * How many of the nearest venues to consider. The map can hold thousands; the tracker is a
   * glance, and attaching games to the nearest few hundred keeps it cheap on every update.
   */
  pool?: number;
  activeLimit?: number;
  closestLimit?: number;
  gamesLimit?: number;
};

export function summarizeNearby(
  venues: SportsVenueGeoJSON | null,
  games: readonly GameRow[],
  center: LatLng | null,
  nowMs: number,
  opts: NearbyOptions = {},
): NearbySummary {
  const { pool = 240, activeLimit = 4, closestLimit = 6, gamesLimit = 8 } = opts;
  if (!center) return EMPTY_NEARBY;

  const nearest = rankHotPickVenues(venues, { center, limit: pool });
  const { anchored } = partitionGamesByVenue(
    games as GameRow[],
    nearest,
    VENUE_GAME_LIST_RADIUS_METERS,
    nowMs,
  );
  const withGames = nearest.map((v) => (anchored.has(v.id) ? { ...v, games: anchored.get(v.id)! } : v));

  const active = pickActiveVenues(withGames, nowMs, { limit: activeLimit });
  const activeIds = new Set(active.map((v) => v.id));
  const closest = withGames.filter((v) => !activeIds.has(v.id)).slice(0, closestLimit);

  const { live, upcoming } = splitGamesByLiveness(games as GameRow[], {}, nowMs);

  return {
    center,
    active,
    closest,
    liveCount: games.filter((g) => isGameLive(g, nowMs)).length,
    thumbs: [...active, ...closest].slice(0, 3),
    games: [...live, ...upcoming].slice(0, gamesLimit),
  };
}
