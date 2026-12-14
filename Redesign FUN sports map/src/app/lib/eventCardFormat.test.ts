import { describe, it, expect } from "vitest";
import { formatDistanceKm, formatEventDay, formatEventStart, formatEventTimeRange } from "./eventCardFormat";

// Local-time constructors, so these hold in any timezone the suite runs in.
const NOW = new Date(2026, 11, 10, 9, 0).getTime(); // Thu Dec 10 2026, 9:00
const iso = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo, d, h, mi).toISOString();

describe("formatEventDay", () => {
  it("says Today and Tomorrow rather than a date", () => {
    expect(formatEventDay(iso(2026, 11, 10, 18, 30), NOW)).toBe("Today");
    expect(formatEventDay(iso(2026, 11, 11, 7), NOW)).toBe("Tomorrow");
  });

  it("prints a short date further out, with the year only when it differs", () => {
    expect(formatEventDay(iso(2026, 11, 12, 18), NOW)).toBe("Sat, Dec 12");
    expect(formatEventDay(iso(2027, 0, 2, 18), NOW)).toBe("Sat, Jan 2, 2027");
  });

  it("returns null for no time or a bad one", () => {
    expect(formatEventDay(null, NOW)).toBeNull();
    expect(formatEventDay("not a date", NOW)).toBeNull();
  });
});

describe("formatEventTimeRange", () => {
  it("shares AM/PM when both ends are in the same half of the day", () => {
    expect(formatEventTimeRange(iso(2026, 11, 10, 18, 30), 90)).toBe("6:30 – 8:00 PM");
  });

  it("spells out both halves when the game crosses noon", () => {
    expect(formatEventTimeRange(iso(2026, 11, 10, 11, 30), 90)).toBe("11:30 AM – 1:00 PM");
  });

  it("falls back to the server's 90-minute default", () => {
    expect(formatEventTimeRange(iso(2026, 11, 10, 18, 0), null)).toBe("6:00 – 7:30 PM");
    expect(formatEventTimeRange(iso(2026, 11, 10, 18, 0), 0)).toBe("6:00 – 7:30 PM");
  });

  it("returns null without a start", () => {
    expect(formatEventTimeRange(undefined, 60)).toBeNull();
  });
});

describe("formatDistanceKm", () => {
  it("uses metres under a kilometre, rounded to tens", () => {
    expect(formatDistanceKm(0.348)).toBe("350 m");
    expect(formatDistanceKm(0.001)).toBe("10 m");
  });

  it("uses one decimal under ten kilometres and whole numbers beyond", () => {
    expect(formatDistanceKm(1.234)).toBe("1.2 km");
    expect(formatDistanceKm(23.6)).toBe("24 km");
  });

  it("returns null for nothing useful", () => {
    expect(formatDistanceKm(null)).toBeNull();
    expect(formatDistanceKm(-1)).toBeNull();
    expect(formatDistanceKm(Number.NaN)).toBeNull();
  });
});

describe("formatEventStart", () => {
  it("prints the start alone", () => {
    expect(formatEventStart(iso(2026, 11, 10, 18, 30))).toBe("6:30 PM");
  });
  it("is null without a start", () => {
    expect(formatEventStart(null)).toBeNull();
    expect(formatEventStart("not a date")).toBeNull();
  });
});
