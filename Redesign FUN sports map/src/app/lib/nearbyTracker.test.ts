import { describe, expect, it } from "vitest";
import type { GameRow } from "../../lib/supabase";
import { EMPTY_NEARBY, summarizeNearby } from "./nearbyTracker";
import type { SportsVenueFeature, SportsVenueGeoJSON } from "./sportsVenueTypes";

const MIN = 60_000;
const NOW = Date.parse("2026-12-13T18:00:00.000Z");
const CENTER = { lat: 40.0, lng: -74.0 };

/** A venue `north` degrees north of the centre (0.001° ≈ 111 m). */
function venue(id: string, north: number, sport = "basketball"): SportsVenueFeature {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [CENTER.lng, CENTER.lat + north] },
    properties: { id, name: `Court ${id}`, sport, osm_type: "way", osm_id: Number(id.replace(/\D/g, "")) || 1 },
  };
}

function fc(features: SportsVenueFeature[]): SportsVenueGeoJSON {
  return { type: "FeatureCollection", features };
}

function game(o: Partial<GameRow>): GameRow {
  return {
    id: "g",
    title: "Pickup",
    sport: "basketball",
    spots_needed: 8,
    starts_at: null,
    created_by: null,
    created_at: new Date(NOW - 5 * MIN).toISOString(),
    distance_km: 0,
    lat: CENTER.lat,
    lng: CENTER.lng,
    ...o,
  };
}

const VENUES = fc([venue("v1", 0.001), venue("v2", 0.002), venue("v3", 0.005), venue("v4", 0.009), venue("v5", 0.02)]);

describe("summarizeNearby", () => {
  it("is empty without a location", () => {
    expect(summarizeNearby(VENUES, [], null, NOW)).toBe(EMPTY_NEARBY);
  });

  it("lists the closest venues when nothing is on", () => {
    const s = summarizeNearby(VENUES, [], CENTER, NOW, { closestLimit: 3 });
    expect(s.active).toEqual([]);
    expect(s.closest.map((v) => v.id)).toEqual(["v1", "v2", "v3"]);
    expect(s.thumbs.map((v) => v.id)).toEqual(["v1", "v2", "v3"]);
    expect(s.liveCount).toBe(0);
  });

  it("promotes a venue with a live game above closer quiet ones, and never lists it twice", () => {
    const live = game({
      id: "live",
      status: "live",
      live_started_at: new Date(NOW - 10 * MIN).toISOString(),
      lat: CENTER.lat + 0.009,
    });
    const s = summarizeNearby(VENUES, [live], CENTER, NOW);
    expect(s.active.map((v) => v.id)).toEqual(["v4"]);
    expect(s.active[0]?.games.map((g) => g.id)).toEqual(["live"]);
    expect(s.closest.map((v) => v.id)).not.toContain("v4");
    expect(s.thumbs[0]?.id).toBe("v4");
    expect(s.liveCount).toBe(1);
  });

  it("counts live games that sit on no venue too", () => {
    const onItsOwn = game({ id: "far", status: "live", lat: CENTER.lat + 0.5 });
    expect(summarizeNearby(VENUES, [onItsOwn], CENTER, NOW).liveCount).toBe(1);
  });

  it("orders games live first, then soonest", () => {
    const later = game({ id: "later", starts_at: new Date(NOW + 120 * MIN).toISOString() });
    const sooner = game({ id: "sooner", starts_at: new Date(NOW + 30 * MIN).toISOString() });
    const live = game({ id: "now", status: "live" });
    const s = summarizeNearby(VENUES, [later, sooner, live], CENTER, NOW);
    expect(s.games.map((g) => g.id)).toEqual(["now", "sooner", "later"]);
  });

  it("judges every game by the clock it is given, not the wall clock", () => {
    // Coming up at NOW; long over by the time this test runs. Every field must agree on NOW.
    const upcoming = game({ id: "up", starts_at: new Date(NOW + 30 * MIN).toISOString() });
    const s = summarizeNearby(VENUES, [upcoming], CENTER, NOW);
    expect(s.games.map((g) => g.id)).toEqual(["up"]);
    expect(summarizeNearby(VENUES, [upcoming], CENTER, NOW + 24 * 60 * MIN).games).toEqual([]);
  });

  it("only considers the nearest pool of venues", () => {
    const s = summarizeNearby(VENUES, [], CENTER, NOW, { pool: 2, closestLimit: 10 });
    expect(s.closest.map((v) => v.id)).toEqual(["v1", "v2"]);
  });
});
