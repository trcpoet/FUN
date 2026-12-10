import { describe, it, expect } from "vitest";
import { readableOsm, venueCardMeta, venueKindLabel, venueQualityLabel } from "./venueCardMeta";
import { UNNAMED_VENUE, type HotPickVenue } from "./hotPicks";
import type { GameRow } from "../../lib/supabase";

// Thu Dec 10 2026, 10:00 local — a weekday morning.
const NOW = new Date(2026, 11, 10, 10, 0).getTime();

function venue(over: Partial<HotPickVenue> = {}): HotPickVenue {
  return {
    id: "way/1",
    name: "Lincoln Park Courts",
    sport: "basketball",
    leisure: "pitch",
    lat: 32.73,
    lng: -97.11,
    distanceKm: 1.234,
    surface: null,
    lit: null,
    access: null,
    openingHours: null,
    website: null,
    operator: null,
    heroImageUrl: null,
    games: [],
    ...over,
  };
}

function game(over: Partial<GameRow> = {}): GameRow {
  return {
    id: "g1",
    title: "Run",
    sport: "Basketball",
    spots_needed: 10,
    participant_count: 6,
    spots_remaining: 4,
    starts_at: new Date(NOW - 10 * 60_000).toISOString(),
    created_by: null,
    created_at: new Date(NOW - 3600_000).toISOString(),
    status: "live",
    live_started_at: new Date(NOW - 10 * 60_000).toISOString(),
    duration_minutes: 90,
    ends_at: new Date(NOW + 80 * 60_000).toISOString(),
    distance_km: 1,
    lat: 32.73,
    lng: -97.11,
    ...over,
  };
}

describe("readableOsm / venueKindLabel", () => {
  it("turns snake_case and multi-values into words", () => {
    expect(readableOsm("sports_centre")).toBe("Sports Centre");
    expect(readableOsm("grass,dirt")).toBe("Grass Dirt");
    expect(venueKindLabel({ sport: "basketball;volleyball", leisure: "pitch" })).toBe("Basketball Volleyball · Pitch");
    expect(venueKindLabel({ sport: null, leisure: null })).toBe("Sports venue");
  });
});

describe("venueQualityLabel", () => {
  it("names surface, lights and real access limits, and drops 'Public'", () => {
    expect(venueQualityLabel({ surface: "asphalt", lit: "yes", access: "yes" })).toBe("Asphalt · Lit");
    expect(venueQualityLabel({ surface: null, lit: null, access: "customers" })).toBe("Members only");
    expect(venueQualityLabel({ surface: null, lit: "no", access: null })).toBeNull();
  });
});

describe("venueCardMeta", () => {
  it("leads with the name and keeps what it is as the kind line", () => {
    const m = venueCardMeta(venue(), NOW);
    expect(m.title).toBe("Lincoln Park Courts");
    expect(m.kind).toBe("Basketball · Pitch");
    expect(m.distance).toBe("1.2 km");
  });

  it("promotes the kind to the title when OSM never named the place", () => {
    const m = venueCardMeta(venue({ name: UNNAMED_VENUE }), NOW);
    expect(m.title).toBe("Basketball · Pitch");
    expect(m.kind).toBeNull();
  });

  it("says open or closed only when the hours can be read", () => {
    expect(venueCardMeta(venue({ openingHours: "Mo-Su 06:00-22:00" }), NOW)).toMatchObject({
      hours: "Open now",
      chip: { label: "Open now", tone: "open" },
    });
    const late = new Date(2026, 11, 10, 23, 30).getTime();
    expect(venueCardMeta(venue({ openingHours: "Mo-Su 06:00-22:00" }), late)).toMatchObject({
      hours: "Closed now",
      chip: { label: "Closed", tone: "closed" },
    });
    expect(venueCardMeta(venue(), NOW)).toMatchObject({ hours: "Hours not listed", chip: null });
  });

  it("talks about the live game first, and chips it as live", () => {
    const m = venueCardMeta(venue({ games: [game()] }), NOW);
    expect(m.chip).toEqual({ label: "Live", tone: "live" });
    expect(m.activity.startsWith("Live")).toBe(true);
  });

  it("falls back to why the place is worth a trip when nothing is on", () => {
    expect(venueCardMeta(venue({ surface: "asphalt", lit: "yes" }), NOW).activity).toBe("Asphalt · Lit");
    expect(venueCardMeta(venue(), NOW).activity).toBe("No games on yet");
  });
});
