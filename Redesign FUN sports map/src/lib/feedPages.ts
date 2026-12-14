import type { FeedCursor, FeedPage, GlobalNetworkItem } from "./api";

/** The identity of a post across pages: kind and id (a game and a note may share neither). */
export function feedItemKey(row: GlobalNetworkItem): string {
  return row.type === "media" ? `media:${row.item.id}` : `${row.item.kind}:${row.item.id}`;
}

/**
 * The first page followed by the pages the scroll fetched, each post once.
 *
 * A post can show up twice when something new arrives between two reads and pushes the rest
 * down a slot; the first copy wins, since it is the one already on screen.
 */
export function mergeFeedPages(first: readonly GlobalNetworkItem[], more: readonly GlobalNetworkItem[]): GlobalNetworkItem[] {
  const seen = new Set<string>();
  const out: GlobalNetworkItem[] = [];
  for (const row of [...first, ...more]) {
    const key = feedItemKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/** One read of the feed: where to start (null: the top) and how many rows. */
export type FeedPageReader = (
  cursor: FeedCursor | null,
  limit: number,
) => Promise<{ data: FeedPage; error: Error | null }>;

/** Page one's size — what `feedQueries.page` caches — and the server's largest page. */
export const FEED_FIRST_PAGE = 20;
export const FEED_MAX_PAGE = 50;
/** How far a refresh re-reads. Past this the list restarts from there, a page at a time. */
export const FEED_REREAD_MAX_ROWS = 200;

/**
 * Read a feed again from the top, as far down as it had been scrolled.
 *
 * A refresh after joining a game, posting or deleting must change what is on screen — the
 * joined game is usually the card being looked at, 60 rows down — without taking the reader
 * back to the first 20. So it re-reads the rows that were loaded: page one at its usual size
 * (so the cache keeps the same shape), then the largest pages the server gives, until at
 * least as many rows are back as were loaded, or the feed ends. The two halves replace page one
 * and the scrolled pages at once, so nothing is skipped or shown twice between them.
 */
export async function rereadFeed(
  read: FeedPageReader,
  loadedRows: number,
  { maxRows = FEED_REREAD_MAX_ROWS }: { maxRows?: number } = {},
): Promise<{ first: FeedPage; more: FeedPage | null } | { error: Error }> {
  const head = await read(null, FEED_FIRST_PAGE);
  if (head.error) return { error: head.error };
  const want = Math.min(Math.max(loadedRows, 0), maxRows);
  let total = head.data.items.length;
  if (total >= want || head.data.cursor == null) return { first: head.data, more: null };

  const items: GlobalNetworkItem[] = [];
  let cursor: FeedCursor | null = head.data.cursor;
  while (cursor && total < want) {
    const page = await read(cursor, FEED_MAX_PAGE);
    if (page.error) return { error: page.error };
    items.push(...page.data.items);
    total += page.data.items.length;
    cursor = page.data.items.length > 0 ? page.data.cursor : null;
  }
  return { first: head.data, more: { items, cursor } };
}
