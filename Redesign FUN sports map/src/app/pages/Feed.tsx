import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Compass,
  HeartPulse,
  Sparkles,
  Users,
  Search,
  ChevronRight,
  ChevronLeft,
  MapPin,
  Loader2,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { cn } from "../components/ui/utils";
import { useNotifications } from "../../hooks/useNotifications";
import { useApproxLocation } from "../../hooks/useGeolocation";
import { PeopleSearchSheet } from "../components/people/PeopleSearchSheet";
import { useMyProfile } from "../../hooks/useMyProfile";
import { Badge } from "../components/ui/badge";
import {
  fetchLocalNews,
  joinGame,
  leaveGame,
  upsertMyStatus,
  setFeedSave,
  type GlobalNetworkItem,
  type LocalNewsItem,
} from "../../lib/api";
import {
  FEED_TTL_MS,
  SUGGESTED_RADIUS_KM,
  feedQueries,
} from "../../lib/feedQueries";
import { useIdleReady } from "../../hooks/useIdleReady";
import { prefetchChunk } from "../../lib/staleChunk";
import { prefetchPublicProfile } from "../../lib/profileQueries";
import { useQuery } from "../../hooks/useCachedQuery";
import { useNoteExpiryClock } from "../../hooks/useNoteExpiryClock";
import type { GameRow } from "../../lib/supabase";
import { AVAILABILITY_OPTIONS } from "../../lib/athleteProfile";
import {
  GameFeedCard,
  MediaFeedCard,
  NoteFeedCard,
  StatusFeedCard,
} from "../components/feed/UnifiedFeedCards";
import { SuggestedGamesShelf } from "../components/feed/SuggestedGamesShelf";
import { LocalNewsSection } from "../components/feed/LocalNewsSection";
import { glassMessengerPage } from "../styles/glass";
import { FeedPost } from "../components/feed/FeedPost";
import { FeedComposer } from "../components/feed/FeedComposer";
import { GamesForYou, NearbyCard, PlayersLikeYou, RailCard } from "../components/feed/FeedRail";
import { feedPostAuthor, feedPostVerb, feedSaveTarget } from "../lib/feedAuthors";
import { useInfiniteFeed } from "../../hooks/useInfiniteFeed";
import { useLoadMoreSentinel } from "../../hooks/useLoadMoreSentinel";
import { isNoteExpired } from "../../lib/noteLifetime";
import { PageMapButton, PageMenuButton } from "../components/hud/PageHud";
import { useAuth } from "../contexts/AuthContext";
import { reverseGeocodeLabel } from "../../lib/geocoding";
import { friendlyRpcError } from "../../lib/rpcErrors";
import { notificationHref, notificationLabel } from "../../lib/notificationText";

/**
 * For you, Following, Notes — the three tabs. Similar ("Players like you") and Alerts are views
 * without a tab: the rail's See all and the bell open them.
 */
type TabId = "foryou" | "following" | "notes" | "similar" | "notifications";

const TABS: { id: TabId; label: string }[] = [
  { id: "foryou", label: "For you" },
  { id: "following", label: "Following" },
  { id: "notes", label: "Notes" },
];

/** One empty array for every "nothing yet", so the memos below see a stable input. */
const EMPTY: never[] = [];

function availabilityLabel(value: string | null): string | null {
  if (!value) return null;
  return AVAILABILITY_OPTIONS.find((a) => a.value === value)?.label ?? null;
}

function LiveSectionSkeleton() {
  return (
    <div className="grid gap-10" aria-hidden>
      {[0, 1].map((i) => (
        <PostSkeleton key={i} posterClass="aspect-[16/8]" />
      ))}
    </div>
  );
}

function GlobalNetworkSkeleton() {
  return (
    <div className="grid gap-10" aria-hidden>
      {[0, 1, 2].map((i) => (
        <PostSkeleton key={i} posterClass="aspect-[41/30]" />
      ))}
    </div>
  );
}

/** A post-shaped placeholder: poster, the meta line, the headline, the action row. */
function PostSkeleton({ posterClass }: { posterClass: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div className={cn("w-full animate-pulse rounded-lg bg-surface-1", posterClass)} />
      <div className="h-3 w-40 animate-pulse rounded bg-white/10" />
      <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-white/5" />
    </div>
  );
}

/** A failed load that can be tried again, instead of a skeleton that never resolves. */
function ErrorRetry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <p className="max-w-xs text-sm text-slate-400">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-10 items-center rounded-full bg-white/[0.06] px-5 text-xs font-bold uppercase tracking-widest text-white transition-colors hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        Try again
      </button>
    </div>
  );
}

/**
 * What a row is, never where it sits: a card keeps its state (a reply being typed) when rows
 * above it come or go — a note ending, a new post on top.
 */
function globalNetworkRowKey(row: GlobalNetworkItem): string {
  if (row.type === "media") return `m:${row.item.id}`;
  return `${row.item.kind}:${row.item.id}`;
}

const NO_SAVES: Record<string, boolean> = {};

function postKindLabel(row: GlobalNetworkItem): string {
  if (row.type === "media") return row.variant === "reel" ? "Reel" : "Photo";
  return row.item.kind === "game" ? "Game" : row.item.kind === "note" ? "Note" : "Status";
}

/** Every post leads with its author (Snapgram's card): the frame adds who, the card the rest. */
function renderGlobalNetworkItem(
  row: GlobalNetworkItem,
  ctx: {
    userId: string | null | undefined;
    navigate: (to: string) => void;
    refreshFeeds: () => void;
    onJoinGame: (game: GameRow) => Promise<boolean>;
    onLeaveGame: (game: GameRow) => Promise<boolean>;
    /** Photos and games: whether it is saved (after any tap here) and how to toggle it. */
    saveFor: (row: GlobalNetworkItem) => { saved: boolean; onToggle: () => void } | undefined;
  },
): React.ReactNode {
  return (
    <FeedPost
      author={feedPostAuthor(row)}
      save={ctx.saveFor(row)}
      verb={feedPostVerb(row)}
      createdAt={row.item.created_at}
      kind={postKindLabel(row)}
      onOpenProfile={(id) => ctx.navigate(`/athlete/${encodeURIComponent(id)}`)}
    >
      {renderPostBody(row, ctx)}
    </FeedPost>
  );
}

function renderPostBody(
  row: GlobalNetworkItem,
  ctx: {
    userId: string | null | undefined;
    navigate: (to: string) => void;
    refreshFeeds: () => void;
    onJoinGame: (game: GameRow) => Promise<boolean>;
    onLeaveGame: (game: GameRow) => Promise<boolean>;
  },
): React.ReactNode {
  const { userId, navigate, refreshFeeds, onJoinGame, onLeaveGame } = ctx;
  if (row.type === "media") {
    return (
      <MediaFeedCard
        item={row.item}
        variant={row.variant}
        hideAuthor
        onOpenProfile={() => navigate(`/athlete/${encodeURIComponent(row.item.user_id)}`)}
      />
    );
  }
  const it = row.item;
  if (it.kind === "note") {
    return (
      <NoteFeedCard
        item={it}
        currentUserId={userId ?? null}
        onOpenOnMap={() => navigate(`/?focusNoteId=${encodeURIComponent(it.id)}`)}
        onInvalidate={refreshFeeds}
      />
    );
  }
  if (it.kind === "game") {
    return (
      <GameFeedCard
        item={it}
        currentUserId={userId ?? null}
        onOpenOnMap={() => navigate(`/?focusGameId=${encodeURIComponent(it.id)}`)}
        onInvalidate={refreshFeeds}
        onJoin={onJoinGame}
        onLeave={onLeaveGame}
        // Chat is on the map, where the messenger lives. Landing on the game and
        // opening its thread from there beats a second messenger in the feed.
        onOpenChat={(g) => navigate(`/?focusGameId=${encodeURIComponent(g.id)}&chat=1`)}
      />
    );
  }
  return <StatusFeedCard item={it} currentUserId={userId ?? null} onInvalidate={refreshFeeds} bare />;
}

const TAB_IDS: readonly TabId[] = ["foryou", "following", "notes", "similar", "notifications"];

/** Old links still land: Explore and Feed became For you, Friends became Following. */
const TAB_ALIASES: Record<string, TabId> = { discovery: "foryou", activity: "foryou", friends: "following" };

function parseTab(value: string | null): TabId {
  // Own keys only: `?tab=constructor` must not find Object's.
  if (value && Object.prototype.hasOwnProperty.call(TAB_ALIASES, value)) return TAB_ALIASES[value]!;
  return TAB_IDS.find((t) => t === value) ?? "foryou";
}

export default function Feed() {
  /**
   * The tab lives in the URL. It used to be component state that only *read*
   * `?tab=`, so opening a player from Similar and pressing back landed on Explore,
   * scrolled to wherever the profile had been.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get("tab"));
  const setTab = useCallback(
    (next: TabId) => {
      setSearchParams(
        (prev) => {
          const qs = new URLSearchParams(prev);
          if (next === "foryou") qs.delete("tab");
          else qs.set("tab", next);
          return qs;
        },
        { replace: true },
      );
      // The header is sticky, so the tabs stay put; the new tab's content should
      // start at its top, not at the old tab's scroll depth.
      window.scrollTo({ top: 0 });
    },
    [setSearchParams],
  );
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  /** The players sheet, opened by the search button in the header. */
  const [peopleOpen, setPeopleOpen] = useState(false);
  const { notifications, loading: notificationsLoading, markRead } = useNotifications({ limit: 12 });
  const { coords, locating, unavailable } = useApproxLocation();
  /**
   * Matching turned on here. The write can succeed while the profile re-read behind it fails,
   * and then the profile still says off: the controls trust the successful write.
   */
  const [discoveryTurnedOn, setDiscoveryTurnedOn] = useState(false);
  const {
    avatarUrl: myAvatarUrl,
    athleteProfile,
    discoverableForMatching,
    loading: myProfileLoading,
    updateProfile: updateMyProfileFields,
  } = useMyProfile();
  const discoverable = discoverableForMatching || discoveryTurnedOn;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  /*
    Every list below reads through the request cache: a revisit paints what the
    feed held last time on its first frame, then refreshes behind it. Skeletons
    are only for a first visit, and the map prefetches these same keys while it
    is idle, so even that is usually instant.
  */
  // One read per tab, a page at a time (`get_feed_page`): For you, Following, or Notes.
  const feedScope = tab === "following" ? "following" : tab === "notes" ? "notes" : "for_you";
  const feedOn = tab === "foryou" || tab === "following" || tab === "notes";
  const feed = useInfiniteFeed(userId, coords ?? null, feedScope, feedOn);
  // A note leaves the feed when it ends, even one painted from cache or held open for hours.
  const noteClockMs = useNoteExpiryClock(
    feed.items.flatMap((row) => (row.type === "unified" && row.item.kind === "note" ? [row.item] : [])),
  );
  const rows = useMemo(
    () => feed.items.filter((row) => !(row.type === "unified" && row.item.kind === "note" && isNoteExpired(row.item, noteClockMs))),
    [feed.items, noteClockMs],
  );
  /** Nothing to show yet: the first page is out, or the position it needs is still coming. */
  const streamLoading = coords ? feed.loading : locating;
  const refreshing = feed.refreshing;

  // Players like you: the Similar view, the phone's shelf, and the desktop rail — which is beside
  // every tab, so the read runs on every tab. Disabled, it would hand the rail an empty list
  // that reads as "nobody within 25 km".
  const similar = useQuery(coords && discoverable ? feedQueries.similar(userId, coords) : null, FEED_TTL_MS);
  // Who you follow: the Following stream, and the Follow buttons beside every tab.
  const following = useQuery(userId ? feedQueries.following(userId) : null, FEED_TTL_MS);
  // The rail's three games — the same entry the shelf and the map's prefetch fill.
  const suggested = useQuery(coords ? feedQueries.suggested(userId, coords, SUGGESTED_RADIUS_KM) : null, FEED_TTL_MS);
  const followedIds = following.data ?? null;

  const news = useQuery(coords ? feedQueries.news(coords) : null, FEED_TTL_MS);
  /** "Show more" pages, kept against the first page they extend. */
  const [newsMore, setNewsMore] = useState<{ key: string; items: LocalNewsItem[]; available: number } | null>(null);
  const [localNewsLoadingMore, setLocalNewsLoadingMore] = useState(false);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [enablingDiscovery, setEnablingDiscovery] = useState(false);
  /** The rail shows five stories; "Show more" opens the rest in place. */
  const [railNewsOpen, setRailNewsOpen] = useState(false);

  const newsKey = coords ? feedQueries.news(coords).key : null;
  const extraNews = newsMore && newsMore.key === newsKey ? newsMore : null;
  const localNews = useMemo(() => {
    const first = news.data?.items ?? [];
    if (!extraNews) return first;
    const seen = new Set(first.map((item) => item.id));
    return [...first, ...extraNews.items.filter((item) => !seen.has(item.id))];
  }, [news.data, extraNews]);
  const localNewsAvailable = extraNews?.available ?? news.data?.available ?? 0;

  /**
   * Join and leave, from the feed.
   *
   * The same two RPCs the map's popup calls; the refetch afterwards is what makes
   * the card's spots bar and "You're in" state agree with the server, since the
   * feed row carries `joined_by_me` from the same query.
   */
  const refreshFeedsRef = useRef<(() => void) | null>(null);


  const handleJoinGame = useCallback(
    async (game: GameRow) => {
      const { error: err, role } = await joinGame(game.id);
      if (err) {
        toast.error("Couldn't join", { description: err.message });
        return false;
      }
      toast.success(
        role === "substitute" ? "You're on the waitlist" : "You're in",
        { description: role === "substitute" ? "We'll tell you if a spot opens." : "The squad chat is on the map." },
      );
      refreshFeedsRef.current?.();
      return true;
    },
    [],
  );

  const handleLeaveGame = useCallback(
    async (game: GameRow) => {
      const err = await leaveGame(game.id);
      if (err) {
        toast.error("Couldn't leave", { description: err.message });
        return false;
      }
      toast.success("You're out");
      refreshFeedsRef.current?.();
      return true;
    },
    [],
  );

  /** The composer's status: posted in place, then the feed refreshes behind it. */
  const handlePostUpdate = useCallback(async (body: string) => {
    const err = await upsertMyStatus(body);
    if (err) {
      toast.error("Couldn't post that", { description: err.message });
      return false;
    }
    toast.success("Posted");
    refreshFeedsRef.current?.();
    return true;
  }, []);

  /** Fetch again with the current rows left on screen — a refresh, never a skeleton. */
  const refreshFeeds = useCallback(() => {
    feed.refetch();
  }, [feed.refetch]);

  // The join/leave handlers are declared above this and must not close over
  // `refreshFeeds` directly — that would rebuild them on every feed change, and
  // GameActionBar resets its busy state when its handlers change identity.
  refreshFeedsRef.current = refreshFeeds;



  /**
   * Saves tapped on this visit, over what the rows said — the bookmark answers at once. They are
   * one account's: another account signing in on this screen starts with none.
   */
  const [saves, setSaves] = useState<{ owner: string | null; map: Record<string, boolean> }>({ owner: userId, map: {} });
  const savesNow = saves.owner === userId ? saves.map : NO_SAVES;
  /** One request per bookmark at a time: a second tap waits for the first to settle. */
  const savingRef = useRef<Set<string>>(new Set());
  /** Who is on screen now: a reply that lands after another account signs in here is not theirs. */
  const viewerRef = useRef(userId);
  useEffect(() => {
    viewerRef.current = userId;
  }, [userId]);
  const toggleSave = useCallback(
    async (kind: "media" | "game", id: string, current: boolean) => {
      const owner = userId;
      const key = `${kind}:${id}`;
      const lock = `${owner ?? ""}|${key}`;
      if (savingRef.current.has(lock)) return;
      savingRef.current.add(lock);
      const put = (value: boolean) =>
        setSaves((s) =>
          viewerRef.current !== owner ? s : { owner, map: { ...(s.owner === owner ? s.map : {}), [key]: value } },
        );
      put(!current);
      // The state asked for, not a flip: a retry after a lost reply can't undo it.
      const { saved, error } = await setFeedSave(kind, id, !current, owner);
      savingRef.current.delete(lock);
      const stillHere = viewerRef.current === owner;
      if (error) {
        put(current);
        if (stillHere) toast.error("Couldn't save that", { description: error.message });
        return;
      }
      put(Boolean(saved));
      if (saved && stillHere) toast.success("Saved", { description: "It's in Saved, in the menu.", id: "feed-save" });
    },
    [userId],
  );
  const saveFor = useCallback(
    (row: GlobalNetworkItem) => {
      const target = feedSaveTarget(row);
      if (!target) return undefined;
      const key = `${target.kind}:${target.id}`;
      const saved = savesNow[key] ?? target.saved;
      return { saved, onToggle: () => void toggleSave(target.kind, target.id, saved) };
    },
    [savesNow, toggleSave],
  );

  const postCtx = {
    userId: user?.id,
    navigate,
    refreshFeeds,
    onJoinGame: handleJoinGame,
    onLeaveGame: handleLeaveGame,
    saveFor,
  };

  // The next page arrives before the reader reaches the end.
  // Paused while a refresh replaces the list; turning back on reconnects the observer, so a footer
  // that stayed in view through the refresh still loads the next page.
  const moreRef = useLoadMoreSentinel(feed.loadMore, feed.hasMore && !feed.loadingMore && !feed.refreshing, rows.length);
  const moreFooter = feed.moreError ? (
    <div className="flex justify-center py-4">
      <button type="button" onClick={feed.retryMore} className="rounded-full bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/[0.1]">
        Couldn&apos;t load more — try again
      </button>
    </div>
  ) : feed.hasMore ? (
    <div ref={moreRef} className="flex justify-center py-4" aria-hidden>
      <Loader2 className="size-5 animate-spin text-primary/70" />
    </div>
  ) : rows.length > 0 ? (
    <p className="py-6 text-center text-sm text-slate-500">You&apos;re all caught up.</p>
  ) : null;


  /**
   * The pages one tap from here. Their code is lazy, and React Router holds the
   * current screen while a chunk downloads, so an unfetched one made a tile feel
   * dead for a beat. Fetch it while the feed is idle instead.
   */
  const idle = useIdleReady();
  useEffect(() => {
    if (!idle) return;
    prefetchChunk(() => import("./RecommendedGames"));
    prefetchChunk(() => import("./PopularVenues"));
    prefetchChunk(() => import("./Profile"));
    prefetchChunk(() => import("./PublicProfile"));
  }, [idle]);

  const handleEnableDiscovery = useCallback(async () => {
    setEnablingDiscovery(true);
    const err = await updateMyProfileFields({ discoverable_for_matching: true });
    setEnablingDiscovery(false);
    // Say why it is still off, and leave the button there to try again.
    if (err) toast.error("Couldn't turn on matching", { description: err.message });
    else setDiscoveryTurnedOn(true);
  }, [updateMyProfileFields]);

  /** Players like you, in the stream on a phone (the rail has it on a wide screen). */
  const playersShelf = (
    <section aria-label="Players like you" className="space-y-3 lg:hidden">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-white">Players like you</h2>
        {discoverable ? (
          <button type="button" onClick={() => setTab("similar")} className="text-sm font-semibold text-primary hover:underline">
            See all
          </button>
        ) : null}
      </div>
      <PlayersLikeYou
        layout="shelf"
        athletes={(similar.data ?? EMPTY).slice(0, 8)}
        loading={similar.loading || (locating && !coords)}
        noLocation={unavailable}
        error={similar.error && !similar.data ? friendlyRpcError(similar.error, "athlete matching") : null}
        onRetry={similar.refetch}
        discoverable={discoverable}
        enabling={enablingDiscovery}
        onEnable={handleEnableDiscovery}
        followedIds={followedIds}
        onOpen={(id) => navigate(`/athlete/${encodeURIComponent(id)}`)}
      />
    </section>
  );

  useEffect(() => {
    if (!coords) {
      setPlaceLabel(null);
      return;
    }
    let cancelled = false;
    void reverseGeocodeLabel(coords.lat, coords.lng).then((l) => {
      if (!cancelled) setPlaceLabel(l);
    });
    return () => {
      cancelled = true;
    };
  }, [coords?.lat, coords?.lng]);

  const handleLoadMoreLocalNews = useCallback(() => {
    if (!coords || !newsKey || localNewsLoadingMore) return;
    setLocalNewsLoadingMore(true);
    void fetchLocalNews({
      lat: coords.lat,
      lng: coords.lng,
      radiusKm: 25,
      limit: 10,
      offset: localNews.length,
    }).then((r) => {
      setLocalNewsLoadingMore(false);
      if (r.error) {
        // A failed "show more" keeps the stories already on screen; it used to
        // replace them with an error box.
        toast.error("Couldn't load more stories", { description: "Try again in a moment." });
        return;
      }
      setNewsMore((prev) => {
        const base = prev && prev.key === newsKey ? prev.items : [];
        return { key: newsKey, items: [...base, ...(r.data ?? [])], available: r.available };
      });
    });
  }, [coords, newsKey, localNews.length, localNewsLoadingMore]);

  return (
    <div className="min-h-screen bg-[#050505] text-foreground selection:bg-primary selection:text-white">
      {/* Dynamic Background Elements */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className={cn("absolute inset-0 opacity-90", glassMessengerPage())} />
        <div className="absolute -top-[10%] -left-[10%] size-[40%] rounded-full bg-primary/10 blur-[120px]" />
        <div className="absolute top-[20%] -right-[5%] size-[30%] rounded-full bg-blue-500/5 blur-[100px]" />
      </div>

      <header className="sticky top-0 z-[60] border-b border-white/[0.06] bg-background/80 backdrop-blur-2xl">
        <div className="mx-auto w-full max-w-[972px] px-4">
          <div className="flex h-16 items-center gap-3">
            <PageMapButton />
            <h1 className="font-display text-2xl font-bold text-white">Feed</h1>
            {/* A cached feed is on screen while a newer one loads: say so quietly, never with a skeleton. */}
            {refreshing ? <Loader2 className="size-4 animate-spin text-primary" aria-label="Updating" /> : null}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPeopleOpen(true)}
                className="grid size-11 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-slate-200 transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50"
                aria-label="Search players"
              >
                <Search className="size-5" />
              </button>
              <button
                type="button"
                onClick={() => setTab("notifications")}
                aria-label={unreadCount > 0 ? `Alerts, ${unreadCount} unread` : "Alerts"}
                aria-pressed={tab === "notifications"}
                className={cn(
                  "relative grid size-11 place-items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50",
                  tab === "notifications"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-primary/40 hover:text-primary",
                )}
              >
                <Bell className="size-5" />
                {unreadCount > 0 && (
                  <span
                    className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-background bg-rose-500 px-1 text-[10px] font-bold tabular-nums text-white"
                    aria-hidden
                  >
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
              <PageMenuButton />
            </div>
          </div>
          <div role="tablist" aria-label="Feed" className="-mx-1 flex gap-1 overflow-x-auto pb-3 scrollbar-hide">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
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

      {/* Snapgram's Home: a centred column of posts, and a rail of people and places beside it on a wide screen. */}
      <div className="relative mx-auto w-full max-w-[972px] px-4 pb-24 pt-6 lg:grid lg:grid-cols-[minmax(0,600px)_340px] lg:justify-center lg:gap-8">
      <main className="min-w-0 space-y-6">
        {/*
          Mounted on every tab and hidden off For you: a draft — or a status on its way — survives a
          look at Notes, and coming back can't send the same status twice.
        */}
        <div hidden={tab !== "foryou"}>
          <FeedComposer
            avatarUrl={myAvatarUrl ?? null}
            onPost={handlePostUpdate}
            onPhoto={() => navigate("/profile?compose=photo")}
            onNote={() => navigate("/?host=note")}
            onHost={() => navigate("/?host=1")}
          />
        </div>

        {tab === "foryou" && (
          <div className="space-y-6">
            {/* On a phone the rail's best parts sit in the stream; on a wide screen they are beside it. */}
            <div className="lg:hidden">
              <SuggestedGamesShelf
                lat={coords?.lat ?? null}
                lng={coords?.lng ?? null}
                userId={userId}
                locating={locating}
                mySports={athleteProfile?.primarySports ?? undefined}
                onOpenGame={(gameId) => navigate(`/?focusGameId=${encodeURIComponent(gameId)}`)}
                onHostGame={() => navigate("/?host=1")}
                onSeeAll={() => navigate("/feed/games")}
              />
            </div>

            {streamLoading && rows.length === 0 ? (
              <GlobalNetworkSkeleton />
            ) : feed.error && rows.length === 0 ? (
              <ErrorRetry message="Couldn't load the feed." onRetry={feed.refetch} />
            ) : rows.length === 0 ? (
              <div className="rounded-[24px] bg-surface-1/70 px-5 py-10 text-center">
                <p className="font-display text-base font-bold text-white">Nothing near you yet</p>
                <p className="mx-auto mt-1 max-w-xs text-sm text-slate-400">
                  Post what you&apos;re playing, drop a note at a court, or host a game — it shows up here for the players around you.
                </p>
              </div>
            ) : (
              <ul className="space-y-6">
                {rows.map((row, i) => (
                  <li key={globalNetworkRowKey(row)} className="space-y-6">
                    {renderGlobalNetworkItem(row, postCtx)}
                    {i === 2 ? playersShelf : null}
                  </li>
                ))}
              </ul>
            )}
            {/* A short stream still gets it, after the last post (or the empty state). */}
            {!(streamLoading && rows.length === 0) && rows.length < 3 ? playersShelf : null}
            {moreFooter}

            <div className="lg:hidden">
              <LocalNewsSection
                items={localNews}
                loading={news.loading || locating}
                loadingMore={localNewsLoadingMore}
                error={news.error}
                locationLabel={placeLabel}
                available={localNewsAvailable}
                onLoadMore={handleLoadMoreLocalNews}
              />
            </div>
          </div>
        )}

        {tab === "notes" && (
          <section className="space-y-6" aria-label="Map notes near you">
            <p className="text-sm text-slate-400">Live map notes within 25 km — what players are saying about the courts right now.</p>
            {unavailable ? (
              <div className="rounded-[24px] bg-amber-500/10 px-4 py-3 text-sm text-amber-100/90">
                Turn on location to load nearby map notes.
              </div>
            ) : !coords || (streamLoading && rows.length === 0) ? (
              <LiveSectionSkeleton />
            ) : feed.error && rows.length === 0 ? (
              // A failed read is not an empty one: say so, and offer the retry.
              <ErrorRetry message="Couldn't load map notes." onRetry={feed.refetch} />
            ) : rows.length === 0 ? (
              <div className="rounded-[24px] bg-surface-1/70 px-5 py-10 text-center">
                <p className="font-display text-base font-bold text-white">No notes in range</p>
                <button type="button" onClick={() => navigate("/?host=note")} className="mt-3 text-sm font-semibold text-primary hover:underline">
                  Drop the first one
                </button>
              </div>
            ) : (
              <ul className="space-y-6">
                {rows.map((row) => (
                  <li key={globalNetworkRowKey(row)}>{renderGlobalNetworkItem(row, postCtx)}</li>
                ))}
              </ul>
            )}
            {moreFooter}
          </section>
        )}

        {tab === "similar" && (
          <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab("foryou")}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-white/[0.04] px-3 text-sm font-semibold text-slate-300 hover:text-white"
              >
                <ChevronLeft className="size-4" aria-hidden />
                For you
              </button>
              <h2 className="font-display text-xl font-bold text-white">Players like you</h2>
            </div>
            {unavailable ? (
              <div className="rounded-[28px] border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-100/90 text-center">
                Turn on location to find athletes like you nearby.
              </div>
            ) : !coords || myProfileLoading ? (
              <div className="flex justify-center py-20" aria-hidden>
                <Loader2 className="size-6 animate-spin text-primary" />
              </div>
            ) : !discoverable ? (
              <div className="text-center py-20">
                <div className="size-20 bg-white/[0.03] border border-white/5 rounded-full flex items-center justify-center mx-auto mb-6">
                  <Users className="size-8 text-muted-foreground" />
                </div>
                <h2 className="text-xl font-black italic uppercase text-white mb-2">Find Your Rivals</h2>
                <p className="text-sm text-muted-foreground max-w-xs mx-auto mb-6">
                  Opt in to show up in other athletes&apos; Similar lists and see who nearby shares your sports and
                  availability. This is separate from your map visibility.
                </p>
                <button
                  type="button"
                  onClick={handleEnableDiscovery}
                  disabled={enablingDiscovery}
                  className="rounded-2xl bg-primary px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-primary-foreground shadow-[var(--glow-md)] transition-opacity disabled:opacity-60"
                >
                  {enablingDiscovery ? "Enabling…" : "Enable discovery"}
                </button>
              </div>
            ) : similar.loading ? (
              <LiveSectionSkeleton />
            ) : similar.error && !similar.data ? (
              <ErrorRetry message={friendlyRpcError(similar.error, "athlete matching")} onRetry={similar.refetch} />
            ) : (similar.data ?? EMPTY).length === 0 ? (
              <div className="text-center py-20">
                <div className="size-20 bg-white/[0.03] border border-white/5 rounded-full flex items-center justify-center mx-auto mb-6">
                  <Users className="size-8 text-muted-foreground" />
                </div>
                <h2 className="text-xl font-black italic uppercase text-white mb-2">No matches yet</h2>
                {/* This is the empty result, not a loading state: "we're scanning the
                    city" read as a spinner that never finished. */}
                <p className="text-sm text-muted-foreground max-w-xs mx-auto">
                  Nobody within 25 km shares your sports and availability yet. Check back as more players join.
                </p>
              </div>
            ) : (
              <ul className="grid gap-4">
                {(similar.data ?? EMPTY).map((a) => (
                  <li key={a.profile_id}>
                    <button
                      type="button"
                      onPointerDown={() => prefetchPublicProfile(a.profile_id)}
                      onPointerEnter={() => prefetchPublicProfile(a.profile_id)}
                      onClick={() => navigate(`/athlete/${encodeURIComponent(a.profile_id)}`)}
                      className="w-full flex items-center gap-4 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-4 text-left transition-all hover:border-primary/40"
                    >
                      <div className="size-12 shrink-0 rounded-2xl bg-white/10 overflow-hidden flex items-center justify-center">
                        {a.avatar_url ? (
                          <img src={a.avatar_url} alt="" className="size-full object-cover" />
                        ) : (
                          <Users className="size-5 text-muted-foreground" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white truncate">{a.display_name ?? "Athlete"}</p>
                        {a.shared_sports.length > 0 && (
                          <p className="text-[10px] text-primary font-semibold uppercase tracking-wide truncate">
                            {a.shared_sports.slice(0, 3).join(" · ")}
                          </p>
                        )}
                        <p className="text-[10px] text-muted-foreground font-medium mt-0.5 flex items-center gap-1">
                          <MapPin className="size-3" />
                          {a.distance_km < 1 ? "< 1 km away" : `${a.distance_km.toFixed(1)} km away`}
                          {availabilityLabel(a.availability) ? ` · ${availabilityLabel(a.availability)}` : ""}
                        </p>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === "following" && (
          <section className="space-y-6">
            {feed.error && rows.length === 0 ? (
              <ErrorRetry message="Couldn't load the people you follow." onRetry={feed.refetch} />
            ) : streamLoading && rows.length === 0 ? (
              <GlobalNetworkSkeleton />
            ) : rows.length === 0 ? (
              <div className="rounded-[24px] bg-surface-1/70 px-5 py-12 text-center">
                <p className="font-display text-lg font-bold text-white">
                  {followedIds?.size === 0 ? "Nobody yet" : "Nothing new"}
                </p>
                <p className="mx-auto mt-1 max-w-xs text-sm text-slate-400">
                  {followedIds?.size === 0
                    ? "Follow the players you meet and their games, notes and photos land here."
                    : "The people you follow have not posted or hosted anything nearby lately."}
                </p>
                <button
                  type="button"
                  onClick={() => setTab("similar")}
                  className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-110"
                >
                  Find players like you
                </button>
              </div>
            ) : (
              <>
                <ul className="space-y-6">
                  {rows.map((row, i) => (
                    <li key={globalNetworkRowKey(row)} className="space-y-6">
                      {renderGlobalNetworkItem(row, postCtx)}
                      {i === 2 ? playersShelf : null}
                    </li>
                  ))}
                </ul>
                {rows.length < 3 ? playersShelf : null}
              </>
            )}
            {moreFooter}
          </section>
        )}

        {tab === "notifications" && (
          <section className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-4">
             <div className="flex items-center justify-between px-2 mb-6">
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
                  Alerts
                </h2>
                <p className="text-[10px] text-muted-foreground uppercase tracking-[0.2em] font-bold">Stay updated</p>
              </div>
              {unreadCount > 0 && (
                <Badge className="bg-rose-500/20 text-rose-500 border-none font-black tabular-nums">{unreadCount} NEW</Badge>
              )}
            </div>

            <div className="overflow-hidden rounded-[32px] border border-white/[0.08] bg-card/40 backdrop-blur-md">
              <ul className="divide-y divide-white/[0.05]" aria-busy={notificationsLoading}>
                {notificationsLoading ? (
                  // "Clear skies" used to show here while the list was still loading.
                  [0, 1, 2].map((i) => (
                    <li key={i} className="flex items-center gap-4 px-6 py-5 animate-pulse" aria-hidden>
                      <div className="size-10 shrink-0 rounded-2xl bg-white/10" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3 w-3/5 rounded bg-white/10" />
                        <div className="h-2.5 w-24 rounded bg-white/5" />
                      </div>
                    </li>
                  ))
                ) : notifications.length === 0 ? (
                  <li className="px-6 py-20 text-center flex flex-col items-center gap-4">
                    <div className="size-16 rounded-full bg-white/[0.03] flex items-center justify-center">
                      <Bell className="size-6 text-slate-700" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-300 uppercase tracking-widest">Clear Skies</p>
                      <p className="text-xs text-slate-500">You're all caught up for now.</p>
                    </div>
                  </li>
                ) : (
                  notifications.map((n) => {
                    const href = notificationHref(n);
                    return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.is_read) markRead(n.id);
                          if (href) navigate(href);
                        }}
                        className={cn(
                          "flex w-full items-center gap-4 px-6 py-5 text-left transition-all hover:bg-white/[0.03]",
                          !n.is_read && "bg-primary/[0.03] relative",
                        )}
                      >
                        {!n.is_read && (
                          <div className="absolute left-2 top-1/2 -translate-y-1/2 size-1.5 rounded-full bg-primary" />
                        )}
                        <div className="size-10 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-center shrink-0">
                          {n.type === "badge_earned" ? (
                            <Sparkles className="size-5 text-amber-500" />
                          ) : n.type === "new_follower" ? (
                            <Users className="size-5 text-sky-400" />
                          ) : n.type === "game_nearby" || n.type === "game_invite" ? (
                            <MapPin className="size-5 text-violet-400" />
                          ) : n.type === "map_note_nearby" || n.type === "note_new_activity" ? (
                            <Compass className="size-5 text-cyan-400" />
                          ) : (
                            <HeartPulse className="size-5 text-primary" />
                          )}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-bold text-white tracking-tight">{notificationLabel(n)}</span>
                          <span className="text-[10px] text-muted-foreground mt-1 uppercase tracking-tighter">
                            {new Date(n.created_at).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        {/* Only when the tap goes somewhere; otherwise it just marks it read. */}
                        {href ? <ChevronRight className="size-4 text-muted-foreground ml-auto" aria-hidden /> : null}
                      </button>
                    </li>
                    );
                  })
                )}
              </ul>
            </div>
          </section>
        )}
      </main>

      {/* The rail: people, games and places beside the posts. Sticky, and scrolls on its own when taller than the screen. */}
      <aside aria-label="Around you" className="hidden lg:block">
        <div className="sticky top-[136px] max-h-[calc(100dvh-152px)] space-y-4 overflow-y-auto pb-4 scrollbar-hide">
          <RailCard
            title="Players like you"
            action={discoverable ? { label: "See all", onClick: () => setTab("similar") } : undefined}
          >
            <PlayersLikeYou
              layout="rail"
              athletes={(similar.data ?? EMPTY).slice(0, 4)}
              loading={similar.loading || (locating && !coords)}
              noLocation={unavailable}
              error={similar.error && !similar.data ? friendlyRpcError(similar.error, "athlete matching") : null}
              onRetry={similar.refetch}
              discoverable={discoverable}
              enabling={enablingDiscovery}
              onEnable={handleEnableDiscovery}
              followedIds={followedIds}
              onOpen={(id) => navigate(`/athlete/${encodeURIComponent(id)}`)}
            />
          </RailCard>
          <RailCard title="Games for you" action={{ label: "See all", onClick: () => navigate("/feed/games") }}>
            <GamesForYou
              games={suggested.data ?? EMPTY}
              loading={suggested.loading || (locating && !coords)}
              noLocation={unavailable}
              error={suggested.error && !suggested.data ? friendlyRpcError(suggested.error, "suggested games") : null}
              onRetry={suggested.refetch}
              onOpen={(id) => navigate(`/?focusGameId=${encodeURIComponent(id)}`)}
              onHost={() => navigate("/?host=1")}
            />
          </RailCard>
          <NearbyCard placeLabel={placeLabel} onOpen={() => navigate("/nearby")} />
          <LocalNewsSection
            items={railNewsOpen ? localNews : localNews.slice(0, 5)}
            loading={news.loading || locating}
            loadingMore={localNewsLoadingMore}
            error={news.error}
            locationLabel={placeLabel}
            available={localNewsAvailable}
            // First "Show more" opens what is already loaded; after that it loads more.
            onLoadMore={() => {
              // Open on the first tap; fetch only when nothing already loaded is still hidden.
              setRailNewsOpen(true);
              if (railNewsOpen || localNews.length <= 5) handleLoadMoreLocalNews();
            }}
          />
        </div>
      </aside>
      </div>

      <PeopleSearchSheet
        open={peopleOpen}
        onOpenChange={setPeopleOpen}
        viewerCoords={coords ?? null}
        currentUserId={user?.id ?? null}
      />
    </div>
  );
}
