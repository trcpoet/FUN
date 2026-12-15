import { describe, expect, it } from "vitest";
import {
  HUD_PRIMARY,
  MAP_INBOX_PATH,
  NEARBY_PAGE_PATH,
  badgeText,
  hudItemsFor,
  resolveHudAction,
} from "./hudNav";

describe("hudItemsFor", () => {
  it("leads with Shop", () => {
    expect(HUD_PRIMARY[0]?.id).toBe("shop");
  });

  it("hides account-only items from guests but keeps the gated ones visible", () => {
    const guest = hudItemsFor(true);
    expect(guest.secondary.map((i) => i.id)).toEqual(["messages", "saved", "settings"]);
    expect(guest.primary.map((i) => i.id)).toContain("feed");
    expect(hudItemsFor(false).secondary.map((i) => i.id)).toEqual(["messages", "saved", "alerts", "settings"]);
  });
});

describe("resolveHudAction", () => {
  it("asks a guest to sign in for the feed and returns them to it", () => {
    expect(resolveHudAction("feed", { isGuest: true, surface: "map" })).toEqual({
      kind: "gate",
      action: "feed",
      returnTo: "/feed",
    });
  });

  it("asks a guest to sign in for messages and returns them to the inbox", () => {
    expect(resolveHudAction("messages", { isGuest: true, surface: "page" })).toEqual({
      kind: "gate",
      action: "chat",
      returnTo: MAP_INBOX_PATH,
    });
  });

  it("lets a guest into the shop and nearby", () => {
    expect(resolveHudAction("shop", { isGuest: true, surface: "map" })).toEqual({ kind: "navigate", to: "/shop" });
    expect(resolveHudAction("nearby", { isGuest: true, surface: "map" })).toEqual({ kind: "openNearby" });
  });

  it("opens Nearby and Messages in place on the map, and through the map from a page", () => {
    expect(resolveHudAction("nearby", { isGuest: false, surface: "map" })).toEqual({ kind: "openNearby" });
    expect(resolveHudAction("messages", { isGuest: false, surface: "map" })).toEqual({ kind: "openMessages" });
    expect(resolveHudAction("nearby", { isGuest: false, surface: "page" })).toEqual({
      kind: "navigate",
      to: NEARBY_PAGE_PATH,
    });
    expect(resolveHudAction("messages", { isGuest: false, surface: "page" })).toEqual({
      kind: "navigate",
      to: MAP_INBOX_PATH,
    });
  });

  it("opens Saved for members and asks a guest to sign in for it", () => {
    expect(resolveHudAction("saved", { isGuest: false, surface: "map" })).toEqual({ kind: "navigate", to: "/feed/saved" });
    expect(resolveHudAction("saved", { isGuest: true, surface: "page" })).toEqual({ kind: "gate", action: "save", returnTo: "/feed/saved" });
  });

  it("says Train is coming rather than opening an empty screen", () => {
    expect(resolveHudAction("train", { isGuest: false, surface: "map" })).toEqual({ kind: "soon" });
    expect(resolveHudAction("train", { isGuest: true, surface: "page" })).toEqual({ kind: "soon" });
  });

  it("sends settings and alerts to their screens", () => {
    expect(resolveHudAction("settings", { isGuest: false, surface: "map" })).toEqual({
      kind: "navigate",
      to: "/profile?settings=1",
    });
    expect(resolveHudAction("alerts", { isGuest: false, surface: "page" })).toEqual({
      kind: "navigate",
      to: "/feed?tab=notifications",
    });
  });
});

describe("badgeText", () => {
  it("shows nothing at zero and caps at 9+", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(-2)).toBeNull();
    expect(badgeText(3)).toBe("3");
    expect(badgeText(12)).toBe("9+");
  });
});
