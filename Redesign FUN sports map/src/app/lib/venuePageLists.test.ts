import { describe, expect, it } from "vitest";
import type { GameRow, MapNoteRow } from "../../lib/supabase";
import { NOTE_LIFETIME_MS } from "../../lib/noteLifetime";
import { GAME_VENUE_ABSORB_RADIUS_METERS, VENUE_GAME_LIST_RADIUS_METERS } from "../map/mapConfig";
import { venuePageLists } from "./venuePageLists";

const VENUE = { id: "way/1", lat: 32.712213, lng: -97.115704 };
const NOW = Date.parse("2026-12-10T18:00:00.000Z");

const METERS_PER_DEG_LAT = 111_320;
function northOf(lat: number, meters: number): number {
  return lat + meters / METERS_PER_DEG_LAT;
}
function iso(offsetMs: number): string {
  return new Date(NOW + offsetMs).toISOString();
}
function game(id: string, metersNorth: number, over: Partial<GameRow> = {}): GameRow {
  return {
    id,
    lat: northOf(VENUE.lat, metersNorth),
    lng: VENUE.lng,
    created_at: iso(-60 * 60_000),
    starts_at: iso(60 * 60_000),
    duration_minutes: 90,
    spots_needed: 4,
    ...over,
  } as GameRow;
}
function note(id: string, metersNorth: number, createdAgoMs = 60 * 60_000): MapNoteRow {
  return { id, lat: northOf(VENUE.lat, metersNorth), lng: VENUE.lng, created_at: iso(-createdAgoMs) } as MapNoteRow;
}

describe("venuePageLists", () => {
  it("splits games into the ones the pin absorbs and the wider ring, as the map does", () => {
    const on = game("on", GAME_VENUE_ABSORB_RADIUS_METERS - 5);
    const ring = game("ring", VENUE_GAME_LIST_RADIUS_METERS - 10);
    const far = game("far", VENUE_GAME_LIST_RADIUS_METERS + 50);
    const lists = venuePageLists({ venue: VENUE, neighbours: [], games: [far, ring, on], notes: [], nowMs: NOW });
    expect(lists.atVenue.map((g) => g.id)).toEqual(["on"]);
    expect(lists.nearby.map((g) => g.id)).toEqual(["ring"]);
  });

  it("gives a game between two venues to the nearer one, and lists it as nearby here", () => {
    const neighbour = { id: "way/2", lat: northOf(VENUE.lat, 40), lng: VENUE.lng };
    const between = game("between", 30); // 30 m from this venue, 10 m from the neighbour
    const lists = venuePageLists({ venue: VENUE, neighbours: [neighbour], games: [between], notes: [], nowMs: NOW });
    expect(lists.atVenue).toEqual([]);
    expect(lists.nearby.map((g) => g.id)).toEqual(["between"]);
  });

  it("puts a live game first and leaves finished games out", () => {
    const later = game("later", 5, { starts_at: iso(3 * 60 * 60_000) });
    const live = game("live", 5, { status: "live", live_started_at: iso(-10 * 60_000), starts_at: iso(-10 * 60_000) });
    const done = game("done", 5, { status: "completed" });
    const lists = venuePageLists({ venue: VENUE, neighbours: [], games: [later, done, live], notes: [], nowMs: NOW });
    expect(lists.atVenue.map((g) => g.id)).toEqual(["live", "later"]);
    expect(lists.nearby).toEqual([]);
  });

  it("keeps the venue's own notes and drops ones past their lifetime", () => {
    const here = note("here", 5);
    const expired = note("expired", 5, NOTE_LIFETIME_MS + 60_000);
    const away = note("away", 500);
    const lists = venuePageLists({ venue: VENUE, neighbours: [], games: [], notes: [away, expired, here], nowMs: NOW });
    expect(lists.notes.map((n) => n.id)).toEqual(["here"]);
  });

  it("does not let the venue's own row in the neighbour list change anything", () => {
    const on = game("on", 5);
    const lists = venuePageLists({ venue: VENUE, neighbours: [VENUE], games: [on], notes: [], nowMs: NOW });
    expect(lists.atVenue.map((g) => g.id)).toEqual(["on"]);
  });
});
