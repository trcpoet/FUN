import { describe, it, expect } from "vitest";
import {
  applyVenueOverrides,
  joinSportKeys,
  pendingFor,
  type CommunityFact,
  type VenueEditField,
  type VenueSuggestion,
} from "./venueEditFields";

type TestVenue = {
  id: string;
  name?: string;
  sport?: string;
  surface?: string;
  lit?: string;
  community?: Partial<Record<VenueEditField, CommunityFact>>;
};
const venue: TestVenue = { id: "way/1", name: "Lincoln Park", sport: "basketball", surface: undefined, lit: "no" };

describe("applyVenueOverrides", () => {
  it("leaves a venue nobody fixed exactly as it was", () => {
    expect(applyVenueOverrides(venue, [])).toBe(venue);
  });

  it("lays agreed values over OSM and keeps the original beside them", () => {
    const out = applyVenueOverrides(venue, [
      { field: "name", value: "Lincoln Park Courts", supporters: 2 },
      { field: "surface", value: "acrylic", supporters: 3 },
    ]);
    expect(out.name).toBe("Lincoln Park Courts");
    expect(out.surface).toBe("acrylic");
    expect(out.sport).toBe("basketball");
    expect(out.community).toEqual({
      name: { value: "Lincoln Park Courts", supporters: 2, osm: "Lincoln Park" },
      surface: { value: "acrylic", supporters: 3, osm: null },
    });
  });

  it("ignores fields members cannot edit", () => {
    const out = applyVenueOverrides(venue, [{ field: "access", value: "private", supporters: 9 }]);
    expect((out as Record<string, unknown>).access).toBeUndefined();
    expect(out.community).toEqual({});
  });
});

describe("joinSportKeys", () => {
  it("writes the server's spelling, de-duplicated, at most four", () => {
    expect(joinSportKeys(["Basketball", "table tennis", "basketball"])).toBe("basketball;table_tennis");
    expect(joinSportKeys(["a", "b", "c", "d", "e"])).toBe("a;b;c;d");
  });
});

describe("pendingFor", () => {
  it("lists the alternatives for a field, best-backed first, without the shown one", () => {
    const all: VenueSuggestion[] = [
      { field: "name", value: "A", supporters: 1, mine: false, shown: false },
      { field: "name", value: "B", supporters: 2, mine: false, shown: true },
      { field: "name", value: "C", supporters: 1, mine: true, shown: false },
      { field: "lit", value: "yes", supporters: 1, mine: false, shown: false },
    ];
    expect(pendingFor(all, "name").map((s) => s.value)).toEqual(["A", "C"]);
  });
});
