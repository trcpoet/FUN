/**
 * The venue page's game and note lists, computed the way the map computes them.
 *
 * On the map, a venue's panel lists the games its composite pin absorbed ("At this
 * venue"), the active games in the wider discovery ring ("Nearby"), and the notes its
 * pin absorbed. The page has no map, so it reads games, notes and the neighbouring
 * venues itself and runs them through the same partition helpers and radii — a game
 * that sits between two venues still belongs to the nearer one, on both screens.
 */
import type { GameRow, MapNoteRow } from "../../lib/supabase";
import { withoutExpiredNotes } from "../../lib/noteLifetime";
import {
  GAME_VENUE_ABSORB_RADIUS_METERS,
  NOTE_VENUE_ABSORB_RADIUS_METERS,
  VENUE_GAME_LIST_RADIUS_METERS,
} from "../map/mapConfig";
import { partitionNotesByVenue, type VenueAnchor } from "./notesAtVenue";
import { activeGamesNearPoint, partitionGamesByVenue, sortGamesForVenueList } from "./venueActivity";

export type VenuePageLists = {
  /** Games this venue's pin absorbs on the map, live first. */
  atVenue: GameRow[];
  /** Other active games within the venue's discovery ring. */
  nearby: GameRow[];
  /** Notes this venue's pin absorbs, without any past their lifetime. */
  notes: MapNoteRow[];
};

export function venuePageLists(input: {
  venue: VenueAnchor;
  /** Venues around it, so a game between two venues attaches to the nearer one. */
  neighbours: VenueAnchor[];
  games: GameRow[];
  notes: MapNoteRow[];
  nowMs: number;
}): VenuePageLists {
  const { venue, neighbours, games, notes, nowMs } = input;
  const anchors: VenueAnchor[] = [venue, ...neighbours.filter((n) => n.id !== venue.id)];

  const absorbed = partitionGamesByVenue(games, anchors, GAME_VENUE_ABSORB_RADIUS_METERS, nowMs).anchored.get(venue.id) ?? [];
  const absorbedIds = new Set(absorbed.map((g) => g.id));
  const ring = activeGamesNearPoint(games, venue.lat, venue.lng, VENUE_GAME_LIST_RADIUS_METERS, nowMs).filter(
    (g) => !absorbedIds.has(g.id),
  );

  const liveNotes = withoutExpiredNotes(notes, nowMs);
  const notesHere = partitionNotesByVenue(liveNotes, anchors, NOTE_VENUE_ABSORB_RADIUS_METERS).anchored.get(venue.id) ?? [];

  return {
    atVenue: sortGamesForVenueList(absorbed, nowMs),
    nearby: sortGamesForVenueList(ring, nowMs),
    notes: notesHere,
  };
}
