import { describe, expect, it } from "vitest";
import { feedPageCursor, feedPageRowToItem, type GlobalNetworkItem } from "./api";
import { FEED_FIRST_PAGE, feedItemKey, mergeFeedPages, rereadFeed, rowsOlderThan, type FeedPageReader } from "./feedPages";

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

/** A feed of `n` notes, newest first ("n{n-1}" … "n0"), served by keyset like the RPC. */
function serverOf(ids: string[]): { read: FeedPageReader; calls: { cursor: string | null; limit: number }[] } {
  const calls: { cursor: string | null; limit: number }[] = [];
  const read: FeedPageReader = async (cursor, limit) => {
    calls.push({ cursor: cursor?.beforeId ?? null, limit });
    const start = cursor ? ids.indexOf(cursor.beforeId) + 1 : 0;
    const slice = ids.slice(start, start + limit);
    const last = slice[slice.length - 1];
    return {
      data: {
        items: slice.map(note),
        cursor: slice.length === limit && last ? { before: "2026-12-13T10:00:00Z", beforeId: last } : null,
      },
      error: null,
    };
  };
  return { read, calls };
}
const feedOf = (n: number, prefix = "n") => Array.from({ length: n }, (_, i) => `${prefix}${n - 1 - i}`);
const ids = (rows: GlobalNetworkItem[]) => rows.map((r) => (r.item as { id: string }).id);

describe("rereadFeed", () => {
  it("re-reads only page one when only page one was loaded", async () => {
    const { read, calls } = serverOf(feedOf(100));
    const out = await rereadFeed(read, 20);
    if ("error" in out) throw out.error;
    expect(out.first.items.length).toBe(FEED_FIRST_PAGE);
    expect(out.more).toBeNull();
    expect(calls).toEqual([{ cursor: null, limit: 20 }]);
  });

  it("reads back as deep as the reader had scrolled, in the largest pages", async () => {
    const { read, calls } = serverOf(feedOf(200));
    const out = await rereadFeed(read, 60);
    if ("error" in out) throw out.error;
    expect(calls.map((c) => c.limit)).toEqual([20, 50]);
    const all = [...out.first.items, ...out.more!.items];
    expect(all.length).toBe(70);
    // Continuous: page one and the rest meet without a gap or a repeat.
    expect(ids(all)).toEqual(feedOf(200).slice(0, 70));
    expect(out.more!.cursor?.beforeId).toBe(feedOf(200)[69]);
  });

  it("keeps the place when new posts arrive on top", async () => {
    // 60 loaded; three new posts since. Page one now starts with them, and nothing is skipped.
    const now = [...["new2", "new1", "new0"], ...feedOf(100)];
    const { read } = serverOf(now);
    const out = await rereadFeed(read, 60);
    if ("error" in out) throw out.error;
    const all = ids([...out.first.items, ...out.more!.items]);
    expect(all.slice(0, 3)).toEqual(["new2", "new1", "new0"]);
    expect(all).toEqual(now.slice(0, all.length));
    expect(all.length).toBeGreaterThanOrEqual(60);
  });

  it("drops a deleted post and still fills the loaded depth", async () => {
    const before = feedOf(100);
    const after = before.filter((id) => id !== before[30]);
    const { read } = serverOf(after);
    const out = await rereadFeed(read, 60);
    if ("error" in out) throw out.error;
    const all = ids([...out.first.items, ...out.more!.items]);
    expect(all).not.toContain(before[30]);
    expect(all.length).toBeGreaterThanOrEqual(60);
  });

  it("ends where the feed ends", async () => {
    const { read } = serverOf(feedOf(45));
    const out = await rereadFeed(read, 60);
    if ("error" in out) throw out.error;
    expect(out.first.items.length + out.more!.items.length).toBe(45);
    expect(out.more!.cursor).toBeNull();
  });

  it("stops at the ceiling", async () => {
    const { read, calls } = serverOf(feedOf(1000));
    const out = await rereadFeed(read, 900, { maxRows: 120 });
    if ("error" in out) throw out.error;
    expect(calls.length).toBe(3); // 20 + 50 + 50
    expect(out.more!.cursor).not.toBeNull();
  });

  it("reports a failed read instead of a partial list", async () => {
    let n = 0;
    const read: FeedPageReader = async (cursor, limit) => {
      n += 1;
      if (n === 2) return { data: { items: [], cursor: null }, error: new Error("503") };
      return serverOf(feedOf(200)).read(cursor, limit);
    };
    const out = await rereadFeed(read, 60);
    expect("error" in out && out.error.message).toBe("503");
  });
});

describe("rowsOlderThan", () => {
  const at = (id: string, iso: string): GlobalNetworkItem =>
    ({ type: "unified", item: { kind: "status", id, created_at: iso } }) as unknown as GlobalNetworkItem;
  const a = at("a", "2026-12-14T10:00:00.000Z");
  const b = at("b", "2026-12-14T09:00:00.000Z");
  const c1 = at("c1", "2026-12-14T08:00:00.000Z");
  const c2 = at("c2", "2026-12-14T08:00:00.000Z");

  it("keeps what lies below the pivot, newest first", () => {
    expect(ids(rowsOlderThan([a, b, c2, c1], b))).toEqual(["c2", "c1"]);
  });

  it("breaks a tie on time by id, as the server pages", () => {
    expect(ids(rowsOlderThan([c2, c1], c2))).toEqual(["c1"]);
    expect(ids(rowsOlderThan([c2, c1], c1))).toEqual([]);
  });

  it("never includes the pivot or anything above it", () => {
    expect(ids(rowsOlderThan([a, b], a))).toEqual(["b"]);
    expect(rowsOlderThan([a], a)).toEqual([]);
  });
});
