import { describe, expect, it } from "vitest";
import type { GlobalNetworkItem, UnifiedFeedItem } from "../../lib/api";
import type { FeedMediaPostRow } from "../../lib/supabase";
import { feedPostAuthor, feedPostVerb, feedSaveTarget } from "./feedAuthors";

const base = { created_at: "2026-12-13T18:00:00Z", comment_count: 0, like_count: 0, liked_by_me: false };
const note = (by: string | null, name: string | null = null): GlobalNetworkItem => ({
  type: "unified",
  item: { ...base, kind: "note", id: "n", lat: 0, lng: 0, body: "Courts open", visibility: "public", created_by: by, author_name: name } as UnifiedFeedItem,
});
const game = (by: string, saved = false): GlobalNetworkItem => ({
  type: "unified",
  item: { ...base, kind: "game", id: "g", lat: 0, lng: 0, title: "4v4", body: null, sport: "basketball", visibility: "public", created_by: by, game: null, author_name: "Maya", saved_by_me: saved } as UnifiedFeedItem,
});
const photo = (variant: "post" | "reel", saved = false): GlobalNetworkItem => ({
  type: "media",
  variant,
  item: { id: "m", user_id: "u9", body: null, storage_path: "feed/posts/u9/a.jpg", created_at: base.created_at, visibility: "public", authorName: "Dre", authorAvatarUrl: "a.png", savedByMe: saved } as FeedMediaPostRow,
});

describe("feedPostVerb", () => {
  it("says what the author did", () => {
    expect(feedPostVerb(game("a"))).toBe("is hosting");
    expect(feedPostVerb(note("a"))).toBe("left a note");
    expect(feedPostVerb(photo("post"))).toBe("shared a photo");
    expect(feedPostVerb(photo("reel"))).toBe("shared a reel");
  });
});

describe("feedPostAuthor", () => {
  it("reads the author off either kind of row", () => {
    expect(feedPostAuthor(photo("post"))).toEqual({ id: "u9", name: "Dre", avatarUrl: "a.png" });
    expect(feedPostAuthor(game("a"))).toEqual({ id: "a", name: "Maya", avatarUrl: null });
    expect(feedPostAuthor(note(null))).toEqual({ id: null, name: null, avatarUrl: null });
  });
});

describe("feedSaveTarget", () => {
  it("offers no bookmark on rows from the older reads, which carry no saved state", () => {
    const legacy: GlobalNetworkItem = {
      type: "media",
      variant: "post",
      item: { id: "m", user_id: "u", body: null, storage_path: "a.jpg", created_at: base.created_at, visibility: "public" } as FeedMediaPostRow,
    };
    expect(feedSaveTarget(legacy)).toBeNull();
  });

  it("lets photos and games be saved, never notes or statuses", () => {
    expect(feedSaveTarget(photo("post", true))).toEqual({ kind: "media", id: "m", saved: true });
    expect(feedSaveTarget(game("a"))).toEqual({ kind: "game", id: "g", saved: false });
    expect(feedSaveTarget(note("a"))).toBeNull();
  });
});
