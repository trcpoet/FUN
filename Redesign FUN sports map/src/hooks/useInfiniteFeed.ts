import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchFeedPage, type FeedCursor, type FeedScope, type GlobalNetworkItem } from "../lib/api";
import { FEED_TTL_MS, feedQueries } from "../lib/feedQueries";
import { mergeFeedPages } from "../lib/feedPages";
import { useQuery } from "./useCachedQuery";

/**
 * A feed tab that scrolls without end.
 *
 * Page one reads through the request cache (`feedQueries.page`), so a revisit — or a cold start —
 * paints the last copy on its first frame and refreshes behind it. Later pages come from the
 * scroll and live here; a refresh of page one starts the list again from the top.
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

  const [more, setMore] = useState<{ key: string; items: GlobalNetworkItem[]; cursor: FeedCursor | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const inFlight = useRef(false);

  // A fresh first page (a refresh, another place, another tab) starts the list over.
  useEffect(() => {
    setMore(null);
    setMoreError(null);
  }, [first.data, key]);

  const extra = more && more.key === key ? more : null;
  const cursor = extra ? extra.cursor : first.data?.cursor ?? null;
  const items = useMemo(
    () => mergeFeedPages(first.data?.items ?? [], extra?.items ?? []),
    [first.data, extra],
  );

  const loadMore = useCallback(async () => {
    if (!key || !coords || !cursor || inFlight.current) return;
    inFlight.current = true;
    setLoadingMore(true);
    const { data, error } = await fetchFeedPage({ lat: coords.lat, lng: coords.lng, scope, cursor });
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

  return {
    items,
    loading: first.loading,
    refreshing: first.refreshing,
    error: first.error,
    refetch: first.refetch,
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
