/**
 * "Which venue is this point at?" without comparing every point with every venue.
 *
 * Games and notes attach to the nearest venue within a few dozen metres
 * (`partitionGamesByVenue`, `partitionNotesByVenue`). Those used to test every point against
 * every venue, which was fine while a venue read stopped at 1,000. It no longer does — a
 * 25 km circle holds 4,000–8,000 venues — and the map re-runs the game pass every minute.
 *
 * So venues are bucketed into a grid of 0.01° cells (about 1.1 km north–south, and never
 * less than the radii used here), and a point only looks at the cells its radius reaches.
 * The answer is exactly the brute-force one: same haversine, same radius test, and ties go
 * to the venue that comes first in the list.
 */
import { haversineDistanceMeters } from "./gamesAtVenue";
import type { VenueAnchor } from "./notesAtVenue";

const CELL_DEG = 0.01;

/**
 * Metres per degree, rounded DOWN from the haversine's ~111,319.5 so a radius always spans
 * at least the degrees it really covers. Too many cells costs a few comparisons; too few
 * would miss a venue.
 */
const M_PER_DEG_FLOOR = 110_000;

export type VenueIndex = {
  /** The nearest venue within `radiusMeters` of the point, or null. */
  nearestWithin(lat: number, lng: number, radiusMeters: number): VenueAnchor | null;
};

function cellKey(y: number, x: number): string {
  return `${y}:${x}`;
}

function buildIndex(venues: readonly VenueAnchor[]): VenueIndex {
  /** Venue positions in the list, per cell — positions, so ties can still go to the first. */
  const cells = new Map<string, number[]>();
  for (let i = 0; i < venues.length; i++) {
    const v = venues[i]!;
    const key = cellKey(Math.floor(v.lat / CELL_DEG), Math.floor(v.lng / CELL_DEG));
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }

  return {
    nearestWithin(lat, lng, radiusMeters) {
      if (venues.length === 0) return null;
      const latSpan = radiusMeters / M_PER_DEG_FLOOR;
      // The widest longitude span inside the latitude band, clamped so a pole stays finite.
      const edgeLat = Math.min(Math.abs(lat) + latSpan, 89.9);
      const lngSpan = radiusMeters / (M_PER_DEG_FLOOR * Math.cos((edgeLat * Math.PI) / 180));
      const y0 = Math.floor((lat - latSpan) / CELL_DEG);
      const y1 = Math.floor((lat + latSpan) / CELL_DEG);
      const x0 = Math.floor((lng - lngSpan) / CELL_DEG);
      const x1 = Math.floor((lng + lngSpan) / CELL_DEG);

      let best = -1;
      let bestDistance = Infinity;
      const consider = (i: number) => {
        const v = venues[i]!;
        const d = haversineDistanceMeters(v.lat, v.lng, lat, lng);
        if (d <= radiusMeters && (d < bestDistance || (d === bestDistance && i < best))) {
          best = i;
          bestDistance = d;
        }
      };

      if ((y1 - y0 + 1) * (x1 - x0 + 1) > venues.length) {
        // A radius wider than the venue list is long: scanning them all is cheaper.
        for (let i = 0; i < venues.length; i++) consider(i);
      } else {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const bucket = cells.get(cellKey(y, x));
            if (bucket) for (const i of bucket) consider(i);
          }
        }
      }
      return best < 0 ? null : venues[best]!;
    },
  };
}

/**
 * One index per venue list, reused for as long as that list is: the map hands the same
 * memoised array to the game pass every minute and to the note pass on every change.
 * Keyed by identity, so a list must not be mutated once it has been indexed — every caller
 * builds a new array when its venues change.
 */
const indexes = new WeakMap<readonly VenueAnchor[], VenueIndex>();

export function venueIndexFor(venues: readonly VenueAnchor[]): VenueIndex {
  let index = indexes.get(venues);
  if (!index) {
    index = buildIndex(venues);
    indexes.set(venues, index);
  }
  return index;
}
