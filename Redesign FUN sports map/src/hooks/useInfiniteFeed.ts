import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchFeedPage, type FeedCursor, type FeedScope, type GlobalNetworkItem } from "../lib/api";
import { FEED_TTL_MS, feedQueries } from "../lib/feedQueries";
import { mergeFeedPages, rereadFeed, rowsOlderThan } from "../lib/feedPages";
import { useQuery } from "./useCachedQuery";

type More = { key: string; items: GlobalNetworkItem[]; cursor: FeedCursor | null };

/**
 * A feed tab that scrolls without end.
 *
 * Page one reads through the request cache (`feedQueries.page`), so a revisit — or a cold start —
 * paints the last copy on its first frame and refreshes behind it. Later pages come from the
 * scroll and live here.
 *
 * `refresh` (after joining a game, posting, deleting) re-reads everything that was loaded and
 * swaps it in at once (`rereadFeed`): the cards change, the reader stays where they were. Only a
 * new key — another place, another tab — starts the list over. Every request carries the
 * generation it started in, and one that lands after a refresh or a new key is dropped, so an
 * old page can never be stitched onto a newer list.
 */
export function useInfiniteFeed(
  userId: string | null,
  coords: { lat: number; lng: number } | null,
  scope: FeedScope,
  enabled: boolean,
) {
  const query = enabled && coords ? feedQueries.page(userId, coords, scope) : null;
  const first = useQuery(query, FEED_TTL_MS);
  const key = query?.key ?? null;

  const [more, setMore] = useState<More | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [rereading, setRereading] = useState(false);
  const inFlight = useRef(false);
  /** A refresh is replacing the loaded pages: no page may load from the old cursor meanwhile. */
  const rereadingRef = useRef(false);
  /** Bumped by a new key and by a refresh; a reply from an older generation is dropped. */
  const generation = useRef(0);

  // Another place, scope or viewer: a different list, from the top.
  useEffect(() => {
    generation.current += 1;
    inFlight.current = false;
    rereadingRef.current = false;
    setLoadingMore(false);
    setRereading(false);
    setMore(null);
    setMoreError(null);
  }, [key]);

  const extra = more && more.key === key ? more : null;
  const cursor = extra ? extra.cursor : first.data?.cursor ?? null;
  const items = useMemo(
    () => mergeFeedPages(first.data?.items ?? [], extra?.items ?? []),
    [first.data, extra],
  );
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const loadMore = useCallback(async () => {
    if (!key || !coords || !cursor || inFlight.current || rereadingRef.current) return;
    const gen = generation.current;
    inFlight.current = true;
    setLoadingMore(true);
    const { data, error } = await fetchFeedPage({ lat: coords.lat, lng: coords.lng, scope, cursor });
    if (gen !== generation.current) return; // refreshed or moved on: this page belongs to an older list
    inFlight.current = false;
    setLoadingMore(false);
    if (error) {
      setMoreError(error.message);
      return;
    }
    setMoreError(null);
    setMore((prev) => ({
      key,
      items: [...(prev && prev.key === key ? prev.items : []), ...data.items],
      cursor: data.cursor,
    }));
  }, [key, coords, cursor, scope]);

  const { refetch: refetchFirst, mutate: setFirst } = first;
  const refresh = useCallback(() => {
    if (!key || !coords) return;
    generation.current += 1;
    const gen = generation.current;
    inFlight.current = false;
    setLoadingMore(false);
    setMoreError(null);
    // Only page one on screen: the ordinary refetch, which also clears a failed first read.
    if (!extra || extra.items.length === 0) {
      setMore(null);
      refetchFirst();
      return;
    }
    setRereading(true);
    rereadingRef.current = true;
    const loaded = itemsRef.current;
    const oldCursor = extra.cursor;
    void rereadFeed(
      (c, limit) => fetchFeedPage({ lat: coords.lat, lng: coords.lng, scope, cursor: c, limit }),
      loaded.length,
    ).then((out) => {
      if (gen !== generation.current) return;
      rereadingRef.current = false;
      setRereading(false);
      // A failed re-read leaves the list as it was: stale for a moment beats empty.
      if ("error" in out) return;
      let more = out.more;
      const fresh = [...out.first.items, ...(out.more?.items ?? [])];
      const deepest = fresh[fresh.length - 1];
      // Stopped at its ceiling above where the reader had scrolled: keep the rows below it as they
      // were (and where the next page starts), so the list doesn't shrink under them.
      if (out.more?.cursor && deepest && loaded.length > fresh.length) {
        const tail = rowsOlderThan(loaded, deepest);
        if (tail.length > 0) more = { items: [...out.more.items, ...tail], cursor: oldCursor };
      }
      setFirst(() => out.first);
      setMore(more ? { key, items: more.items, cursor: more.cursor } : null);
    });
  }, [key, coords, scope, extra, refetchFirst, setFirst]);

  return {
    items,
    loading: first.loading,
    refreshing: first.refreshing || rereading,
    error: first.error,
    /** Read again, keeping the reader's place. */
    refetch: refresh,
    hasMore: cursor != null && !moreError,
    loadingMore,
    moreError,
    loadMore,
    retryMore: () => {
      setMoreError(null);
      void loadMore();
    },
  };
}
