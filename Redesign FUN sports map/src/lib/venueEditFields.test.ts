import { describe, it, expect } from "vitest";
import {
  VENUE_EDIT_REPORT_REASONS,
  applyVenueOverrides,
  joinSportKeys,
  pendingFor,
  venueEditErrorMessage,
  venueEditKey,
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

describe("venueEditKey", () => {
  it("tells fields and values apart", () => {
    expect(venueEditKey("name", "A")).not.toBe(venueEditKey("name", "B"));
    expect(venueEditKey("name", "lit")).not.toBe(venueEditKey("lit", "name"));
    expect(venueEditKey("lit", "yes")).toBe(venueEditKey("lit", "yes"));
  });
});

describe("venueEditErrorMessage", () => {
  it("turns the server's refusals into sentences", () => {
    expect(venueEditErrorMessage({ message: "value_rejected" })).toMatch(/flagged/);
    expect(venueEditErrorMessage({ message: "nothing_to_report" })).toMatch(/nothing to report/);
    expect(venueEditErrorMessage({ message: "too_many_reports" })).toMatch(/30 reports/);
    expect(venueEditErrorMessage({ message: "too_many_suggestions" })).toMatch(/30 suggestions/);
  });

  it("reads an invalid value as its hint", () => {
    expect(venueEditErrorMessage({ message: "invalid_value", hint: "Lights are yes or no" })).toBe("Lights are yes or no.");
    expect(venueEditErrorMessage({ message: "invalid_value" })).toBe("That value isn't valid.");
  });

  it("passes anything else through", () => {
    expect(venueEditErrorMessage({ message: "Failed to fetch" })).toBe("Failed to fetch");
    expect(venueEditErrorMessage({})).toBe("Something went wrong.");
  });
});

describe("VENUE_EDIT_REPORT_REASONS", () => {
  it("offers exactly the reasons the server accepts", () => {
    expect(VENUE_EDIT_REPORT_REASONS.map((r) => r.reason).sort()).toEqual(["offensive", "other", "spam", "wrong"]);
  });
});
