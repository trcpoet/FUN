import { describe, expect, it } from "vitest";
import { gameTimeLabel, gamesThisWeek, gearShelfTitle, isTonight, sportCounts, spotsLabel, type NearbyGame } from "./nearby";

// Thursday, December 10 2026, 12:00 local.
const now = new Date(2026, 11, 10, 12, 0, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

function game(id: string, sport: string, starts_at: string | null, extra: Partial<NearbyGame> = {}): NearbyGame {
  return { id, title: id, sport, starts_at, status: "open", spots_remaining: 3, location_label: null, lat: 0, lng: 0, distance_km: 1, ...extra };
}

describe("gamesThisWeek", () => {
  it("keeps open, full and live games in the next week — live first, then soonest", () => {
    const games = [
      game("later", "Soccer", at(14, 10)),
      game("tonight", "Basketball", at(10, 19)),
      game("live", "Pickleball", at(10, 11), { status: "live" }),
      game("next-month", "Soccer", at(28, 10)),
      game("done", "Soccer", at(10, 9), { status: "completed" }),
      game("cancelled", "Soccer", at(11, 9), { status: "cancelled" }),
      game("full", "Basketball", at(11, 18), { status: "full", spots_remaining: 0 }),
      game("long-ago", "Basketball", at(10, 6)),
      game("unscheduled", "Tennis", null),
    ];
    expect(gamesThisWeek(games, now).map((g) => g.id)).toEqual(["live", "tonight", "full", "later", "unscheduled"]);
  });

  it("still counts a game that started within the last few hours", () => {
    expect(gamesThisWeek([game("running-late", "Basketball", at(10, 10))], now)).toHaveLength(1);
  });
});

describe("sportCounts", () => {
  it("counts games per sport, most first, ties by name", () => {
    const games = [game("a", "Soccer", null), game("b", "Basketball", null), game("c", "Basketball", null), game("d", "Pickleball", null), game("e", " ", null)];
    expect(sportCounts(games)).toEqual([
      { sport: "Basketball", count: 2 },
      { sport: "Pickleball", count: 1 },
      { sport: "Soccer", count: 1 },
    ]);
  });
});

describe("labels", () => {
  it("says when, the way people say it", () => {
    expect(gameTimeLabel(game("x", "B", at(10, 19)), now, "en-US")).toBe("Tonight · 7 PM");
    expect(gameTimeLabel(game("x", "B", at(10, 15, 30)), now, "en-US")).toBe("Today · 3:30 PM");
    expect(gameTimeLabel(game("x", "B", at(11, 9)), now, "en-US")).toBe("Tomorrow · 9 AM");
    expect(gameTimeLabel(game("x", "B", at(12, 10)), now, "en-US")).toBe("Sat · 10 AM");
    expect(gameTimeLabel(game("x", "B", at(10, 11), { status: "live" }), now, "en-US")).toBe("Live now");
    expect(gameTimeLabel(game("x", "B", null), now, "en-US")).toBe("Time to be set");
  });

  it("says how many can still join", () => {
    expect(spotsLabel({ spots_remaining: 3, status: "open" })).toBe("3 spots left");
    expect(spotsLabel({ spots_remaining: 1, status: "open" })).toBe("1 spot left");
    expect(spotsLabel({ spots_remaining: 0, status: "open" })).toBe("Full — waitlist open");
    expect(spotsLabel({ spots_remaining: 2, status: "full" })).toBe("Full — waitlist open");
  });

  it("titles the shelf by tonight's game when there is one", () => {
    const games = [game("t", "Basketball", at(10, 19)), game("s", "Soccer", at(13, 10))];
    expect(isTonight(games[0], now)).toBe(true);
    expect(gearShelfTitle("Basketball", games, now)).toBe("Gear for tonight's basketball game");
    expect(gearShelfTitle("Soccer", games, now)).toBe("Gear for soccer near you");
  });
});
