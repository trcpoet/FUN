import { describe, expect, it } from "vitest";
import { feedPageCursor, feedPageRowToItem, type GlobalNetworkItem } from "./api";
import { feedItemKey, mergeFeedPages } from "./feedPages";

const note = (id: string): GlobalNetworkItem =>
  ({ type: "unified", item: { kind: "note", id, created_at: "2026-12-13T10:00:00Z" } }) as unknown as GlobalNetworkItem;
const game = (id: string): GlobalNetworkItem =>
  ({ type: "unified", item: { kind: "game", id, created_at: "2026-12-13T10:00:00Z" } }) as unknown as GlobalNetworkItem;

describe("mergeFeedPages", () => {
  it("keeps order and drops repeats, first copy wins", () => {
    const merged = mergeFeedPages([note("1"), game("2")], [game("2"), note("3")]);
    expect(merged.map(feedItemKey)).toEqual(["note:1", "game:2", "note:3"]);
  });

  it("treats the same id of different kinds as different posts", () => {
    expect(mergeFeedPages([note("x")], [game("x")]).length).toBe(2);
  });
});

describe("feedPageCursor", () => {
  const rows = [
    { id: "a", created_at: "2026-12-13T10:00:00Z" },
    { id: "b", created_at: "2026-12-13T09:00:00Z" },
  ];
  it("points after the last row of a full page", () => {
    expect(feedPageCursor(rows, 2)).toEqual({ before: "2026-12-13T09:00:00Z", beforeId: "b" });
  });
  it("is null for a short page, the end", () => {
    expect(feedPageCursor(rows, 3)).toBeNull();
    expect(feedPageCursor([], 20)).toBeNull();
  });
});

describe("feedPageRowToItem", () => {
  const base = {
    id: "m1", created_at: "2026-12-13T10:00:00Z", lat: null, lng: null, title: null, body: "run", sport: null,
    visibility: "public", comment_count: 2, created_by: "u1", like_count: 5, liked_by_me: true, game: null,
    storage_path: "feed/reels/u1/a.mp4", author_name: "Bea", author_avatar_url: null, saved_by_me: true,
  };
  it("turns a media row into the card's item, counts and save included", () => {
    const row = feedPageRowToItem({ ...base, kind: "media" });
    expect(row.type).toBe("media");
    if (row.type !== "media") return;
    expect(row.variant).toBe("reel");
    expect(row.item.authorName).toBe("Bea");
    expect(row.item.engagement).toEqual({ likeCount: 5, commentCount: 2, likedByMe: true });
    expect(row.item.savedByMe).toBe(true);
  });
  it("passes other kinds through with their author fields", () => {
    const row = feedPageRowToItem({ ...base, id: "g1", kind: "game", storage_path: null });
    expect(row.type).toBe("unified");
    if (row.type !== "unified") return;
    expect(row.item.kind).toBe("game");
    expect(row.item.author_name).toBe("Bea");
  });
});
