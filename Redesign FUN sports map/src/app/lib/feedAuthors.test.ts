import { describe, expect, it } from "vitest";
import type { GlobalNetworkItem, UnifiedFeedItem } from "../../lib/api";
import type { FeedMediaPostRow } from "../../lib/supabase";
import { authorIdsFor, feedPostAuthor, feedPostVerb } from "./feedAuthors";

const base = { created_at: "2026-12-13T18:00:00Z", comment_count: 0, like_count: 0, liked_by_me: false };
const note = (by: string | null): GlobalNetworkItem => ({
  type: "unified",
  item: { ...base, kind: "note", id: "n", lat: 0, lng: 0, body: "Courts open", visibility: "public", created_by: by } as UnifiedFeedItem,
});
const game = (by: string): GlobalNetworkItem => ({
  type: "unified",
  item: { ...base, kind: "game", id: "g", lat: 0, lng: 0, title: "4v4", body: null, sport: "basketball", visibility: "public", created_by: by, game: null } as UnifiedFeedItem,
});
const photo = (variant: "post" | "reel"): GlobalNetworkItem => ({
  type: "media",
  variant,
  item: { id: "m", user_id: "u9", body: null, storage_path: "feed/posts/u9/a.jpg", created_at: base.created_at, visibility: "public", authorName: "Dre", authorAvatarUrl: "a.png" } as FeedMediaPostRow,
});

describe("authorIdsFor", () => {
  it("collects unified authors once, sorted, and skips media and anonymous rows", () => {
    expect(authorIdsFor([game("b"), note("a"), game("b"), note(null), photo("post")])).toEqual(["a", "b"]);
  });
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
  it("reads media authors off the row and unified ones from the lookup", () => {
    expect(feedPostAuthor(photo("post"), null)).toEqual({ id: "u9", name: "Dre", avatarUrl: "a.png" });
    expect(feedPostAuthor(game("a"), { a: { name: "Maya", avatarUrl: null } })).toEqual({ id: "a", name: "Maya", avatarUrl: null });
    expect(feedPostAuthor(game("a"), null)).toEqual({ id: "a", name: null, avatarUrl: null });
  });
});
