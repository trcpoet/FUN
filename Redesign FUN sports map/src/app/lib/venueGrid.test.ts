import { describe, expect, it } from "vitest";
import { haversineDistanceMeters } from "./gamesAtVenue";
import type { VenueAnchor } from "./notesAtVenue";
import { venueIndexFor } from "./venueGrid";

/** The scan the grid replaced: every venue, nearest within radius, ties to the first. */
function bruteForce(venues: VenueAnchor[], lat: number, lng: number, radius: number): VenueAnchor | null {
  let best: VenueAnchor | null = null;
  let bestDistance = Infinity;
  for (const v of venues) {
    const d = haversineDistanceMeters(v.lat, v.lng, lat, lng);
    if (d <= radius && d < bestDistance) {
      best = v;
      bestDistance = d;
    }
  }
  return best;
}

/** Deterministic, so a failure reproduces. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("venueIndexFor", () => {
  it("answers exactly what scanning every venue answers", () => {
    for (const [seed, centerLat] of [
      [1, 32.93],
      [2, -33.87],
      [3, 59.9],
      [4, 0.004],
    ] as const) {
      const rand = rng(seed);
      // Venues packed tightly enough that many points sit near several at once.
      const venues: VenueAnchor[] = Array.from({ length: 3000 }, (_, i) => ({
        id: `v${i}`,
        lat: centerLat + (rand() - 0.5) * 0.05,
        lng: -97.08 + (rand() - 0.5) * 0.05,
      }));
      const index = venueIndexFor(venues);
      for (let i = 0; i < 800; i++) {
        const lat = centerLat + (rand() - 0.5) * 0.06;
        const lng = -97.08 + (rand() - 0.5) * 0.06;
        for (const radius of [42, 120, 600]) {
          expect(index.nearestWithin(lat, lng, radius)?.id ?? null).toBe(
            bruteForce(venues, lat, lng, radius)?.id ?? null
          );
        }
      }
    }
  });

  it("finds a venue across a cell edge", () => {
    // 0.01° cells: these two points are 20 m apart but in different cells.
    const venues = [{ id: "east", lat: 32.93, lng: -97.0099 }];
    const index = venueIndexFor(venues);
    expect(index.nearestWithin(32.93, -97.0101, 42)?.id).toBe("east");
  });

  it("gives a tie to the venue that comes first in the list, as the scan did", () => {
    // ±2⁻¹⁰° of longitude is exact in binary, so both are precisely the same ~109 m away.
    const venues = [
      { id: "first", lat: 0, lng: 10 + 2 ** -10 },
      { id: "second", lat: 0, lng: 10 - 2 ** -10 },
    ];
    expect(bruteForce(venues, 0, 10, 120)?.id).toBe("first");
    expect(venueIndexFor(venues).nearestWithin(0, 10, 120)?.id).toBe("first");
    expect(venueIndexFor([...venues].reverse()).nearestWithin(0, 10, 120)?.id).toBe("second");
  });

  it("returns null with no venue in range, or no venues at all", () => {
    expect(venueIndexFor([{ id: "far", lat: 33, lng: -97 }]).nearestWithin(32.9, -97, 120)).toBeNull();
    expect(venueIndexFor([]).nearestWithin(32.9, -97, 120)).toBeNull();
  });

  it("reuses one index for the same list", () => {
    const venues = [{ id: "a", lat: 1, lng: 1 }];
    expect(venueIndexFor(venues)).toBe(venueIndexFor(venues));
  });
});
