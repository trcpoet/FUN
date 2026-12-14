import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Bookmark, Loader2, Play, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import {
  feedMediaLooksVideo,
  feedMediaPublicUrl,
  fetchMySavedFeed,
  setFeedSave,
  type SavedFeedItem,
} from "../../lib/api";
import { sportEmojiFor } from "../../lib/sportDisplay";
import { useLoadMoreSentinel } from "../../hooks/useLoadMoreSentinel";
import { useAuth } from "../contexts/AuthContext";
import { PageMapButton, PageMenuButton } from "../components/hud/PageHud";
import { SavedVenuesSection } from "../components/venue/SavedVenuesSection";
import { formatEventDay, formatEventStart, formatEventTimeRange } from "../lib/eventCardFormat";
import { SAVED_TABS, parseSavedTab, restoreSavedRow, type SavedTab } from "../lib/savedHub";
import { sportGradientClass } from "../lib/sportArt";
import { cn } from "../components/ui/utils";
import { glassMessengerPage } from "../styles/glass";

const PAGE = 24;

const rowKey = (it: SavedFeedItem) => `${it.item_kind}:${it.item_id}`;

/**
 * Saved — everything you kept, in one place: the photos and games you bookmarked in the feed,
 * the courts you saved on Nearby and the venue pages, and the gear you saved in the shop. The
 * tab is in the URL (`?tab=courts`), so Back and a shared link keep it.
 */
export default function SavedPosts() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [params, setParams] = useSearchParams();
  const tab = parseSavedTab(params.get("tab"));
  const setTab = (next: SavedTab) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "posts") p.delete("tab");
        else p.set("tab", next);
        return p;
      },
      { replace: true },
    );

  return (
    <div className="min-h-screen bg-[#050505] text-foreground">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        <div className={cn("absolute inset-0 opacity-90", glassMessengerPage())} />
      </div>

      <header className="sticky top-0 z-[60] border-b border-white/[0.06] bg-background/80 backdrop-blur-2xl">
        <div className="mx-auto flex h-16 w-full max-w-[972px] items-center gap-3 px-4">
          <PageMapButton />
          <h1 className="font-display text-2xl font-bold text-white">Saved</h1>
          <div className="ml-auto">
            <PageMenuButton />
          </div>
        </div>
        <div className="mx-auto w-full max-w-[972px] px-4 pb-3">
          <div role="tablist" aria-label="Saved" className="flex gap-1 overflow-x-auto scrollbar-hide">
            {SAVED_TABS.map((t) => (
              <button
                key={t.id}
                id={`saved-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                aria-controls="saved-panel"
                onClick={() => setTab(t.id)}
                className={cn(
                  "h-10 shrink-0 rounded-full px-4 font-display text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
                  tab === t.id ? "bg-primary text-primary-foreground" : "text-slate-300 hover:bg-white/[0.05] hover:text-white",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main
        id="saved-panel"
        role="tabpanel"
        aria-labelledby={`saved-tab-${tab}`}
        className="relative mx-auto w-full max-w-[972px] px-4 pb-24 pt-6"
      >
        {tab === "posts" ? (
          // Keyed by account: another member signing in here starts from their own list, and
          // nothing the previous one loaded or was removing can land in it.
          <SavedPostsGrid key={userId ?? "none"} />
        ) : tab === "courts" ? (
          <SavedVenuesSection currentUserId={userId} heading={null} />
        ) : (
          <SavedGear />
        )}
      </main>
    </div>
  );
}

/** Photos and games bookmarked in the feed, newest save first; a tap on the bookmark removes it. */
function SavedPostsGrid() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const [items, setItems] = useState<SavedFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** A later page failed. Loading stops until "Try again" — the sentinel would ask again forever. */
  const [moreError, setMoreError] = useState<string | null>(null);
  /** Removals on their way, one per tile. */
  const removingRef = useRef<Set<string>>(new Set());
  /**
   * Where the next page starts: the last row the server sent, not the last tile on screen — a
   * removal must not move the boundary back into rows already loaded.
   */
  const [cursor, setCursor] = useState<string | null>(null);
  /** Tiles removed on this visit: a page that was already on its way can't bring one back. */
  const goneRef = useRef<Set<string>>(new Set());

  const loadFirst = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await fetchMySavedFeed(null, PAGE);
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    setError(null);
    setMoreError(null);
    goneRef.current.clear();
    setItems(data);
    setCursor(data[data.length - 1]?.saved_at ?? null);
    setDone(data.length < PAGE);
  }, []);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  const loadMore = useCallback(async () => {
    if (loadingMore || done || moreError || !cursor) return;
    setLoadingMore(true);
    const { data, error: err } = await fetchMySavedFeed(cursor, PAGE);
    setLoadingMore(false);
    if (err) {
      setMoreError(err.message);
      return;
    }
    setItems((prev) => {
      const seen = new Set(prev.map(rowKey));
      return [...prev, ...data.filter((it) => !seen.has(rowKey(it)) && !goneRef.current.has(rowKey(it)))];
    });
    setCursor(data[data.length - 1]?.saved_at ?? cursor);
    if (data.length < PAGE) setDone(true);
  }, [loadingMore, done, moreError, cursor]);
  const moreRef = useLoadMoreSentinel(
    () => void loadMore(),
    !done && !loadingMore && !moreError && cursor != null,
    `${items.length}:${cursor ?? ""}`,
  );

  const unsave = async (it: SavedFeedItem) => {
    const key = rowKey(it);
    if (removingRef.current.has(key)) return;
    removingRef.current.add(key);
    setItems((list) => list.filter((x) => rowKey(x) !== key));
    // "Not saved", not a toggle: if another device already removed it, this can't save it again.
    const { saved, error: err } = await setFeedSave(it.item_kind, it.item_id, false, viewerId);
    removingRef.current.delete(key);
    if (!err && !saved) goneRef.current.add(key);
    if (err || saved) {
      // Only this tile comes back, where it belongs in the list as it is now.
      setItems((list) => restoreSavedRow(list, it));
      if (err) toast.error("Couldn't remove that", { description: err.message });
    }
  };

  const now = Date.now();

  if (loading && items.length === 0) {
    return (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Loading saved posts">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <li key={i} className="aspect-square animate-pulse rounded-[20px] bg-white/[0.05]" />
        ))}
      </ul>
    );
  }
  if (error && items.length === 0) {
    return (
      <div className="rounded-[24px] bg-surface-1/70 px-5 py-10 text-center">
        <p className="font-display text-base font-bold text-white">Couldn&apos;t load your saved posts</p>
        <button
          type="button"
          onClick={() => void loadFirst()}
          className="mt-4 rounded-full bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/[0.1]"
        >
          Try again
        </button>
      </div>
    );
  }
  // Empty only when there is nothing left to load: with older pages still to come (or one that
  // failed), every loaded tile having been removed is not "nothing saved".
  if (items.length === 0 && done) {
    return (
      <div className="rounded-[24px] bg-surface-1/70 px-5 py-12 text-center">
        <Bookmark className="mx-auto size-8 text-primary" aria-hidden />
        <p className="mt-3 font-display text-lg font-bold text-white">Nothing saved yet</p>
        <p className="mx-auto mt-1 max-w-xs text-sm text-slate-400">
          Tap the bookmark on a photo or a game in the feed and it waits for you here.
        </p>
        <button
          type="button"
          onClick={() => navigate("/feed")}
          className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-110"
        >
          Open the feed
        </button>
      </div>
    );
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((it) => (
          <li key={rowKey(it)} className="relative">
            {it.item_kind === "media" ? (
              <MediaTile item={it} onOpen={() => it.created_by && navigate(`/athlete/${encodeURIComponent(it.created_by)}`)} />
            ) : (
              <GameTile item={it} now={now} onOpen={() => navigate(`/?focusGameId=${encodeURIComponent(it.item_id)}`)} />
            )}
            <button
              type="button"
              onClick={() => void unsave(it)}
              aria-label="Remove from saved"
              className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-black/55 text-primary backdrop-blur transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <Bookmark className="size-5 fill-primary" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {moreError ? (
        <div className="flex justify-center py-6">
          <button
            type="button"
            onClick={() => {
              setMoreError(null);
              void loadMore();
            }}
            className="rounded-full bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/[0.1]"
          >
            Couldn&apos;t load more — try again
          </button>
        </div>
      ) : !done ? (
        <div ref={moreRef} className="flex justify-center py-6" aria-hidden>
          <Loader2 className="size-5 animate-spin text-primary/70" />
        </div>
      ) : null}
    </>
  );
}

/** Gear is kept with the bag, in the shop — a tap from checkout — so this tab points there. */
function SavedGear() {
  const navigate = useNavigate();
  return (
    <div className="rounded-[24px] bg-surface-1/70 px-5 py-12 text-center">
      <ShoppingBag className="mx-auto size-8 text-primary" aria-hidden />
      <p className="mt-3 font-display text-lg font-bold text-white">Your saved gear is in the shop</p>
      <p className="mx-auto mt-1 max-w-xs text-sm text-slate-400">
        It stays next to your bag, so anything you saved is one tap from checkout.
      </p>
      <button
        type="button"
        onClick={() => navigate("/shop/saved")}
        className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-110"
      >
        Open saved gear
      </button>
    </div>
  );
}

function MediaTile({ item, onOpen }: { item: SavedFeedItem; onOpen: () => void }) {
  const url = item.storage_path ? feedMediaPublicUrl(item.storage_path) : null;
  const video = item.storage_path ? feedMediaLooksVideo(item.storage_path, url) : false;
  const name = item.author_name?.trim() || "A player";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${video ? "Reel" : "Photo"} by ${name}${item.body?.trim() ? `: ${item.body.trim().slice(0, 80)}` : ""}`}
      className="group relative block aspect-square w-full overflow-hidden rounded-[20px] bg-black/60 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      {url && !video ? (
        <img src={url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-[var(--dur-panel)] group-hover:scale-[1.03]" />
      ) : url && video ? (
        <video src={url} muted playsInline preload="metadata" className="size-full object-cover" />
      ) : null}
      {video ? (
        <span aria-hidden className="absolute left-2 top-2 grid size-8 place-items-center rounded-full bg-black/55 text-white">
          <Play className="size-4 fill-white" />
        </span>
      ) : null}
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 to-transparent p-3 pt-8">
        <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3 text-[11px] font-bold text-slate-200">
          {item.author_avatar_url ? <img src={item.author_avatar_url} alt="" className="size-full object-cover" /> : name.slice(0, 1).toUpperCase()}
        </span>
        <span className="truncate text-sm font-semibold text-white">{name}</span>
      </span>
    </button>
  );
}

function GameTile({ item, now, onOpen }: { item: SavedFeedItem; now: number; onOpen: () => void }) {
  const day = formatEventDay(item.starts_at, now);
  // The real length when the read carries it; otherwise the start alone — never a guessed end.
  const time =
    item.duration_minutes != null
      ? formatEventTimeRange(item.starts_at, item.duration_minutes)
      : formatEventStart(item.starts_at);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "relative flex aspect-square w-full flex-col justify-between overflow-hidden rounded-[20px] p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        sportGradientClass(item.sport),
      )}
    >
      <span aria-hidden className="text-3xl">
        {sportEmojiFor(item.sport ?? "")}
      </span>
      <span className="space-y-0.5">
        <span className="block line-clamp-2 font-display text-base font-bold leading-tight text-white drop-shadow">
          {item.title?.trim() || "Pickup game"}
        </span>
        <span className="block truncate text-xs font-semibold text-white/85">
          {[day, time].filter(Boolean).join(" · ") || "Any time"}
        </span>
        {item.location_label ? <span className="block truncate text-xs text-white/75">{item.location_label}</span> : null}
      </span>
    </button>
  );
}
