import { afterEach, describe, expect, it } from "vitest";
import {
  MAP_RETURN_MAX_AGE_MS,
  forgetMapVenue,
  rememberMapVenue,
  takeMapVenue,
  venueIdFromSplat,
  venueMapActionFrom,
  venueOnMapPath,
  venuePagePath,
} from "./venuePath";

describe("venuePagePath / venueIdFromSplat", () => {
  it("keeps an OSM id's slash as a path segment", () => {
    expect(venuePagePath("way/287016135")).toBe("/venues/way/287016135");
    expect(venuePagePath("node/42")).toBe("/venues/node/42");
  });

  it("encodes each segment on its own", () => {
    expect(venuePagePath("custom/a b?c")).toBe("/venues/custom/a%20b%3Fc");
  });

  it("round-trips through the route's splat", () => {
    for (const id of ["way/287016135", "relation/9", "custom/a b?c"]) {
      const splat = venuePagePath(id).slice("/venues/".length);
      expect(venueIdFromSplat(splat)).toBe(id);
    }
  });

  it("accepts a splat the router already decoded", () => {
    expect(venueIdFromSplat("custom/a b")).toBe("custom/a b");
  });

  it("ignores stray slashes and refuses an empty splat", () => {
    expect(venueIdFromSplat("/way/1/")).toBe("way/1");
    expect(venueIdFromSplat("")).toBeNull();
    expect(venueIdFromSplat("///")).toBeNull();
    expect(venueIdFromSplat(undefined)).toBeNull();
  });

  it("leaves a malformed escape as it is rather than throwing", () => {
    expect(venueIdFromSplat("way/%E0%A4%A")).toBe("way/%E0%A4%A");
  });
});

describe("venueMapActionFrom / venueOnMapPath", () => {
  it("knows the three map actions and nothing else", () => {
    expect(venueMapActionFrom("route")).toBe("route");
    expect(venueMapActionFrom(" Create ")).toBe("create");
    expect(venueMapActionFrom("note")).toBe("note");
    expect(venueMapActionFrom("delete")).toBeNull();
    expect(venueMapActionFrom("")).toBeNull();
    expect(venueMapActionFrom(null)).toBeNull();
  });

  it("builds the map link the focusVenueId effect reads", () => {
    expect(venueOnMapPath("way/1")).toBe("/?focusVenueId=way%2F1");
    expect(venueOnMapPath("way/1", "create")).toBe("/?focusVenueId=way%2F1&then=create");
    expect(venueOnMapPath("way/1", null)).toBe("/?focusVenueId=way%2F1");
  });
});

describe("rememberMapVenue / takeMapVenue", () => {
  afterEach(() => forgetMapVenue());

  it("hands the venue back once", () => {
    rememberMapVenue("way/7", 1_000);
    expect(takeMapVenue(2_000)).toBe("way/7");
    expect(takeMapVenue(2_000)).toBeNull();
  });

  it("drops a stale or future-dated visit", () => {
    rememberMapVenue("way/7", 1_000);
    expect(takeMapVenue(1_000 + MAP_RETURN_MAX_AGE_MS + 1)).toBeNull();
    rememberMapVenue("way/7", 5_000);
    expect(takeMapVenue(1_000)).toBeNull();
  });

  it("forgets on request and survives junk in storage", () => {
    rememberMapVenue("way/7", 1_000);
    forgetMapVenue();
    expect(takeMapVenue(1_500)).toBeNull();
    sessionStorage.setItem("fun_map_return_venue", "{not json");
    expect(takeMapVenue(1_500)).toBeNull();
    sessionStorage.setItem("fun_map_return_venue", JSON.stringify({ id: 4, at: 1_000 }));
    expect(takeMapVenue(1_500)).toBeNull();
  });
});
