import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Bookmark, Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import {
  feedMediaLooksVideo,
  feedMediaPublicUrl,
  fetchMySavedFeed,
  toggleFeedSave,
  type SavedFeedItem,
} from "../../lib/api";
import { sportEmojiFor } from "../../lib/sportDisplay";
import { useLoadMoreSentinel } from "../../hooks/useLoadMoreSentinel";
import { PageMapButton, PageMenuButton } from "../components/hud/PageHud";
import { formatEventDay, formatEventTimeRange } from "../lib/eventCardFormat";
import { sportGradientClass } from "../lib/sportArt";
import { cn } from "../components/ui/utils";
import { glassMessengerPage } from "../styles/glass";

const PAGE = 24;

/**
 * Saved — Snapgram's Saved grid, for FUN: the photos and games you bookmarked in the feed,
 * newest save first. A photo opens its author's profile (where their posts live); a game opens
 * on the map. The bookmark on a tile unsaves it in place.
 */
export default function SavedPosts() {
  const navigate = useNavigate();
  const [items, setItems] = useState<SavedFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (before: string | null) => {
    const { data, error: err } = await fetchMySavedFeed(before, PAGE);
    if (err) {
      setError(err.message);
      return;
    }
    setError(null);
    setItems((prev) => (before ? [...prev, ...data] : data));
    if (data.length < PAGE) setDone(true);
  }, []);

  useEffect(() => {
    void load(null).finally(() => setLoading(false));
  }, [load]);

  const last = items[items.length - 1]?.saved_at ?? null;
  const loadMore = useCallback(() => {
    if (loadingMore || done || !last) return;
    setLoadingMore(true);
    void load(last).finally(() => setLoadingMore(false));
  }, [loadingMore, done, last, load]);
  const moreRef = useLoadMoreSentinel(loadMore, !done && !loadingMore && items.length > 0, items.length);

  const unsave = async (it: SavedFeedItem) => {
    const before = items;
    setItems((list) => list.filter((x) => !(x.item_kind === it.item_kind && x.item_id === it.item_id)));
    const { saved, error: err } = await toggleFeedSave(it.item_kind, it.item_id);
    if (err || saved) {
      // Saved again (or failed): put it back where it was.
      setItems(before);
      if (err) toast.error("Couldn't remove that", { description: err.message });
    }
  };

  const now = Date.now();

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
      </header>

      <main className="relative mx-auto w-full max-w-[972px] px-4 pb-24 pt-6">
        {loading ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Loading saved posts">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <li key={i} className="aspect-square animate-pulse rounded-[20px] bg-white/[0.05]" />
            ))}
          </ul>
        ) : error && items.length === 0 ? (
          <div className="rounded-[24px] bg-surface-1/70 px-5 py-10 text-center">
            <p className="font-display text-base font-bold text-white">Couldn&apos;t load your saved posts</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void load(null).finally(() => setLoading(false));
              }}
              className="mt-4 rounded-full bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/[0.1]"
            >
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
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
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {items.map((it) => (
              <li key={`${it.item_kind}:${it.item_id}`} className="relative">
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
        )}
        {!loading && !done && items.length > 0 ? (
          <div ref={moreRef} className="flex justify-center py-6" aria-hidden>
            <Loader2 className="size-5 animate-spin text-primary/70" />
          </div>
        ) : null}
      </main>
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
  const time = formatEventTimeRange(item.starts_at, null);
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
