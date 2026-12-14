import { describe, expect, it } from "vitest";
import { gameFocusPath, parseNearHint } from "./gameFocusLink";

describe("gameFocusPath", () => {
  it("names the game and where it is", () => {
    expect(gameFocusPath({ id: "g 1", lat: 40.7128, lng: -74.006 })).toBe("/?focusGameId=g%201&near=40.71280,-74.00600");
  });

  it("keeps a non-public game's place out of the address", () => {
    expect(gameFocusPath({ id: "g1", lat: 40.7, lng: -74, visibility: "friends_only" })).toBe("/?focusGameId=g1");
    expect(gameFocusPath({ id: "g1", lat: 40.7, lng: -74, visibility: "invite_only" })).toBe("/?focusGameId=g1");
    expect(gameFocusPath({ id: "g1", lat: 40.7, lng: -74, visibility: "public" })).toContain("&near=");
  });

  it("leaves the place out when it isn't known", () => {
    expect(gameFocusPath({ id: "g1", lat: Number.NaN, lng: 2 })).toBe("/?focusGameId=g1");
  });

  it("round-trips through the parser", () => {
    const path = gameFocusPath({ id: "g1", lat: -33.8688, lng: 151.2093 });
    expect(parseNearHint(new URLSearchParams(path.slice(2)).get("near"))).toEqual({ lat: -33.8688, lng: 151.2093 });
  });
});

describe("parseNearHint", () => {
  it("reads a lat,lng pair", () => {
    expect(parseNearHint("51.5,-0.12")).toEqual({ lat: 51.5, lng: -0.12 });
  });

  it.each([null, "", "51.5", "51.5,", ",2", "a,b", "1,2,3", "91,0", "0,181", "Infinity,0"])(
    "refuses %s",
    (raw) => {
      expect(parseNearHint(raw)).toBeNull();
    },
  );
});
