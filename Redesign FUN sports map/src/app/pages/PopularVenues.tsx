import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Loader2, Radio, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useApproxLocation } from "../../hooks/useGeolocation";
import { useGoBack } from "../../hooks/useGoBack";
import { cachedAsync, cachePeek } from "../../lib/requestCache";
import { FEED_TTL_MS, feedQueries, nearbyGamesKey, nearbyVenuesKey } from "../../lib/feedQueries";
import { useQuery } from "../../hooks/useCachedQuery";
import { gameVisibleToViewer } from "../lib/gameFilters";
import { useAuth } from "../contexts/AuthContext";
import { fetchSportsVenuesFromDb } from "../lib/sportsVenues";
import { rankHotPickVenues, pickActiveVenues, splitGamesByLiveness, type HotPickVenue } from "../lib/hotPicks";
import { partitionGamesByVenue } from "../lib/venueActivity";
import { VENUE_GAME_LIST_RADIUS_METERS } from "../map/mapConfig";
import { fetchGamesNearPoint, fetchMySavedVenues, toggleSavedVenue } from "../../lib/api";
import type { GameRow } from "../../lib/supabase";
import { reverseGeocodeLabel } from "../../lib/geocoding";
import { primaryVenueSportSuffix } from "../lib/venueSportIcon";
import { SPORTS_CATALOG } from "../../lib/sportsCatalog";
import { formatDistanceKm } from "../lib/eventCardFormat";
import { EVENT_GRID, EventGridSection, EventPageShell } from "../components/cards/EventPageShell";
import { VenuePosterCard, VenuePosterSkeleton } from "../components/cards/VenuePosterCard";
import { TogglePill } from "../components/cards/Pill";
import { venuePagePath } from "../../lib/venuePath";
import { prefetchChunk } from "../../lib/staleChunk";
import { GameEventCard } from "../components/cards/GameEventCard";
import { SignInGate } from "../components/SignInGate";
import { cn } from "../components/ui/utils";
import { venueMatchesQuery } from "../lib/venueSearch";
import { useLoadMoreSentinel } from "../../hooks/useLoadMoreSentinel";
import { gameFocusPath } from "../lib/gameFocusLink";

/**
 * A games read: whose (a member's read can list games only they may see) and where (a read for
 * another place is never shown as this place's games, even while its replacement fails).
 */
type GameRead = { viewer: string | null; at: string | null; games: GameRow[]; readAt: number };
const NO_GAMES: GameRow[] = [];
const NO_FOLLOWS: Set<string> = new Set();
/** A failed saved-list read tries again on its own, after these waits, and when the device is back online. */
const SAVED_RETRY_MS = [5_000, 15_000, 45_000];

/**
 * The page opens on every venue within 25 km — all of them, since the read stopped
 * stopping at 1,000 — and "Look further" adds one 25 km ring per tap, up to 100 km.
 *
 * A tap, not a scroll: the sport groups are collapsed to a few cards each, so the bottom
 * of the page comes up almost at once, and widening on sight downloaded thousands of
 * venues 25–50 km away that nobody had asked about.
 */
const START_RADIUS_KM = 25;
const RADIUS_STEP_KM = 25;
const MAX_RADIUS_KM = 100;

/**
 * Live headlines count down in MM:SS, so the page ticks every second. Cards below the
 * "Happening now" grid only need to know whether something is live, so they get a coarser
 * clock and a `memo` boundary — otherwise several hundred cards would re-render every second.
 */
const TICK_MS = 1000;
const COARSE_TICK_MS = 30_000;

/** mapbox suffix → display label + emoji, for grouping venues by sport. */
const SUFFIX_META = new Map<string, { label: string; emoji: string }>(
  SPORTS_CATALOG.map((s) => [s.mapboxSuffix, { label: s.id, emoji: s.emoji }])
);
const OTHER_GROUP = { key: "other", label: "Other venues", emoji: "🏟️" };

type VenueGroup = { key: string; label: string; emoji: string; venues: HotPickVenue[] };

/** Bucket distance-ranked venues by their primary sport; keep nearest-sport groups first. */
function groupVenuesBySport(venues: HotPickVenue[]): VenueGroup[] {
  const groups = new Map<string, VenueGroup>();
  for (const v of venues) {
    const suffix = primaryVenueSportSuffix(v.sport, v.leisure);
    const meta = SUFFIX_META.get(suffix);
    const key = meta ? suffix : OTHER_GROUP.key;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        label: meta?.label ?? OTHER_GROUP.label,
        emoji: meta?.emoji ?? OTHER_GROUP.emoji,
        venues: [],
      });
    }
    groups.get(key)!.venues.push(v);
  }
  // `venues` is already distance-ranked, so venues[0] is each group's nearest. The catch-all
  // goes last whatever its distance: it is mostly unnamed park polygons, dozens of them in a
  // few blocks, and leading with them buried the courts and fields the page is about.
  return [...groups.values()].sort((a, b) => {
    if ((a.key === OTHER_GROUP.key) !== (b.key === OTHER_GROUP.key)) return a.key === OTHER_GROUP.key ? 1 : -1;
    return (a.venues[0]?.distanceKm ?? Infinity) - (b.venues[0]?.distanceKm ?? Infinity);
  });
}

/**
 * How many cards a sport shows before asking.
 *
 * A group used to render every venue it had — 113 baseball pitches in range is a wall of
 * near-identical cards. Two rows of three is enough to judge whether the nearest few are
 * worth the trip, which is the actual job of this page; the rest is a tap away.
 */
const GROUP_PREVIEW_COUNT = 6;
/** With one sport picked, or a search typed, the grid grows a page at a time as you scroll. */
const FILTERED_PAGE = 12;

/**
 * Nearby — the page behind the map's Nearby tracker ("See all"), and what Popular Venues
 * became. Open to guests: venues are public, and games come through the guest-safe read
 * (what, where, when, how many — never who). Venues: "Happening now", then the nearest of
 * each sport; Games: live now, then coming up. A venue card opens the venue's own page.
 */
export default function PopularVenues() {
  const navigate = useNavigate();
  const { coords, unavailable } = useApproxLocation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const goBack = useGoBack("/");
  const [radiusKm, setRadiusKm] = useState(START_RADIUS_KM);
  /** Where the current list was centred: a ring only extends a list around the same point. */
  const centerKey = coords ? `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}` : null;
  // The first ring's ranking from last time, if there is one: a revisit opens on the
  // grid while it refreshes, rather than on placeholders.
  const [venueRows, setVenueRows] = useState<HotPickVenue[]>(
    () => (coords && cachePeek<HotPickVenue[]>(nearbyVenuesKey(coords, START_RADIUS_KM))) || [],
  );
  /**
   * Games are read apart from venues, so neither failure hides the other: a directory still
   * renders without games, and games still list when the directory can't load.
   */
  const [gameRead, setGameRead] = useState<GameRead | null>(() => {
    const hit = coords ? cachePeek<GameRow[]>(nearbyGamesKey(userId, coords, START_RADIUS_KM)) : undefined;
    return hit ? { viewer: userId, at: centerKey, games: hit, readAt: Date.now() } : null;
  });
  const [gamesLoading, setGamesLoading] = useState(false);
  const [gamesFailed, setGamesFailed] = useState(false);
  const [gamesRetry, setGamesRetry] = useState(0);
  // Only the signed-in viewer's own read, for this place, is ever shown. After a sign-out (or a
  // switch of account, or a move) the last read is withheld on the very next render, before its
  // replacement lands.
  const gamesCurrent = gameRead != null && gameRead.viewer === userId && gameRead.at === centerKey;
  // Discovery rules, as on the map: a member's read can carry friends-only and invite-only games
  // the server didn't filter; show only what this viewer may discover.
  const following = useQuery(userId ? feedQueries.following(userId) : null, FEED_TTL_MS);
  const followedIds = following.data ?? NO_FOLLOWS;
  /** Who you follow couldn't be read: friends-only games stay hidden (fail closed), and we say so. */
  const followingFailed = userId != null && following.error != null && following.data === undefined;
  const games = useMemo(
    () => (gamesCurrent ? gameRead.games.filter((g) => gameVisibleToViewer(g, userId, followedIds)) : NO_GAMES),
    [gamesCurrent, gameRead, userId, followedIds],
  );
  const gamesReadAt = gamesCurrent ? gameRead.readAt : 0;
  const [loading, setLoading] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** The first fetch has settled, so an empty list means "none", not "not yet". */
  const [loadedOnce, setLoadedOnce] = useState(
    () => coords != null && cachePeek(nearbyVenuesKey(coords, START_RADIUS_KM)) !== undefined,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  /**
   * The list as it stood at the last settled radius, and where it was centred. A ring
   * request extends exactly this — it downloads only the new ground.
   */
  const listRef = useRef<{ centerKey: string | null; radiusKm: number; venues: HotPickVenue[] }>({
    centerKey: null,
    radiusKm: 0,
    venues: [],
  });

  /** Which sport the grid shows — "all" for every sport, grouped. */
  const [filter, setFilter] = useState<string>("all");
  /** Cards shown per group past its preview, under "all". */
  const [expanded, setExpanded] = useState<Map<string, number>>(new Map());
  /** How many cards the single-sport grid shows. */
  const [filteredShown, setFilteredShown] = useState(FILTERED_PAGE);
  /**
   * Venues the member has saved, and whose list it is; null until known, so a bookmark never
   * flickers. Read through `savedIds`, which shows a list only to the account it belongs to.
   */
  const [saved, setSaved] = useState<{ viewer: string; ids: Set<string> } | null>(null);
  const savedIds = userId && saved?.viewer === userId ? saved.ids : null;
  /** A guest reached for the bookmark: ask for an account, then come back here. */
  const [saveGate, setSaveGate] = useState(false);

  /** Venues or games, in the URL so Back and a shared link keep it. */
  const [params, setParams] = useSearchParams();
  const view: "venues" | "games" = params.get("view") === "games" ? "games" : "venues";
  const setView = (next: "venues" | "games") =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "games") p.set("view", "games");
        else p.delete("view");
        return p;
      },
      { replace: true },
    );
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  // Each game is attached once, to its nearest venue, over the whole list. Same 120 m discovery
  // radius the venue panel lists games at — not the tighter 42 m absorb radius, which is about
  // pins covering each other on the map.
  const venues = useMemo(() => {
    if (games.length === 0) return venueRows;
    const { anchored } = partitionGamesByVenue(games, venueRows, VENUE_GAME_LIST_RADIUS_METERS, gamesReadAt);
    return anchored.size ? venueRows.map((v) => (anchored.has(v.id) ? { ...v, games: anchored.get(v.id)! } : v)) : venueRows;
  }, [venueRows, games, gamesReadAt]);
  const matched = useMemo(
    () => (searching ? venues.filter((v) => venueMatchesQuery(v, query)) : venues),
    [venues, query, searching],
  );
  const groups = useMemo(() => groupVenuesBySport(venues), [venues]);
  const active = useMemo(() => pickActiveVenues(venues, now), [venues, now]);
  // Cards in the sport grids only care about live-or-not, so round the clock down and let
  // `memo` skip them on the other 29 ticks.
  const coarseNow = Math.floor(now / COARSE_TICK_MS) * COARSE_TICK_MS;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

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

  // A new place starts again from the first ring: a ring only extends a list around its centre.
  useEffect(() => {
    setRadiusKm(START_RADIUS_KM);
    setReachedEnd(false);
  }, [centerKey]);

  // The first circle on arrival, then one more ring per "Look further".
  useEffect(() => {
    if (!coords) return;
    const prev = listRef.current;
    const extending = radiusKm > START_RADIUS_KM;
    // Wait for the reset above rather than extend a list centred somewhere else, or one
    // that has not reached the ring below this one yet.
    if (extending && (prev.centerKey !== centerKey || prev.radiusKm !== radiusKm - RADIUS_STEP_KM)) return;
    const before = extending ? prev.venues : [];
    let cancelled = false;
    setLoading(true);

    // Venue rows are public, so every viewer shares this entry. A failed read throws, so it is
    // never cached as "nothing here".
    void cachedAsync(nearbyVenuesKey(coords, radiusKm), FEED_TTL_MS, async () => {
      // Every venue in the circle — or, past the first, only the new ring.
      const outcome = await fetchSportsVenuesFromDb({
        lat: coords.lat,
        lng: coords.lng,
        radiusKm,
        minRadiusKm: extending ? radiusKm - RADIUS_STEP_KM : 0,
      });
      // "empty" and "uncached" are answers (nothing imported here yet); "unavailable" is not.
      if (outcome.status === "unavailable") throw new Error(outcome.error);
      const ring = rankHotPickVenues(outcome.status === "ok" ? outcome.geojson : null, { center: coords });
      // A ring lies wholly outside the list it extends, so appending keeps nearest-first.
      const known = new Set(before.map((v) => v.id));
      return [...before, ...ring.filter((v) => !known.has(v.id))];
    })
      .then((list) => {
        if (cancelled) return;
        listRef.current = { centerKey, radiusKm, venues: list };
        // The end is an empty ring — never "the count stopped growing", which the old
        // 1,000-row cap made happen in every dense area — or the furthest ring there is.
        if (extending && list.length <= before.length) setReachedEnd(true);
        if (radiusKm >= MAX_RADIUS_KM) setReachedEnd(true);
        setVenueRows(list);
        setLoadFailed(false);
      })
      .catch(() => {
        if (cancelled) return;
        if (extending) {
          // The list on screen is still right; step back so the next tap retries this ring.
          setRadiusKm(radiusKm - RADIUS_STEP_KM);
          toast.error("Couldn't look further", { description: "Check your connection and try again." });
          return;
        }
        setLoadFailed(true);
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setLoadedOnce(true);
      });
    return () => {
      cancelled = true;
    };
  }, [coords?.lat, coords?.lng, centerKey, radiusKm, retryNonce]);

  // Games in the same circle, through the guest-safe pair (`pickReadRpc`): a guest reads the
  // wrapper that names no one. Read per viewer, and a failure is a failure, never "no games".
  useEffect(() => {
    if (!coords) return;
    const viewer = userId;
    const at = centerKey;
    let cancelled = false;
    setGamesLoading(true);
    void cachedAsync(nearbyGamesKey(viewer, coords, radiusKm), FEED_TTL_MS, async () => {
      const { data, error } = await fetchGamesNearPoint(coords.lat, coords.lng, radiusKm);
      if (error) throw error;
      return data;
    })
      .then((list) => {
        if (cancelled) return;
        setGameRead({ viewer, at, games: list, readAt: Date.now() });
        setGamesFailed(false);
      })
      .catch(() => {
        if (!cancelled) setGamesFailed(true);
      })
      .finally(() => {
        if (!cancelled) setGamesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [coords?.lat, coords?.lng, centerKey, radiusKm, userId, gamesRetry]);

  // Which venues the member has saved: their own list, once — a member saves a handful, while
  // the page lists thousands, so sending every id on the page to ask about each was backwards.
  // Unknown stays unknown — an empty set would show every saved venue as unsaved — so the
  // bookmarks wait, and a failed read tries again by itself rather than needing a reload.
  const [savedAttempt, setSavedAttempt] = useState(0);
  useEffect(() => {
    if (!userId) return;
    const viewer = userId;
    const version = savedVersionRef.current;
    let cancelled = false;
    let timer: number | undefined;
    const again = () => {
      if (!cancelled) setSavedAttempt((n) => n + 1);
    };
    void fetchMySavedVenues(500).then(({ data, error }) => {
      if (cancelled) return;
      if (!error) {
        // A bookmark changed while this read was out: what's on screen is newer — keep it.
        if (savedVersionRef.current !== version && saved?.viewer === viewer) return;
        setSaved({ viewer, ids: new Set(data.map((r) => r.venue_id)) });
        return;
      }
      const wait = SAVED_RETRY_MS[savedAttempt];
      if (wait !== undefined) timer = window.setTimeout(again, wait);
    });
    window.addEventListener("online", again);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", again);
    };
  }, [userId, savedAttempt]);

  /** Toggles in flight, by account and venue: one at a time per bookmark. */
  const savingRef = useRef<Set<string>>(new Set());
  /** Bumped by every toggle: a list read that overlapped one is older than what's on screen. */
  const savedVersionRef = useRef(0);
  const toggleSave = useCallback(
    async (venueId: string) => {
      const viewer = userId;
      if (!viewer) return;
      const key = `${viewer}:${venueId}`;
      if (savingRef.current.has(key)) return;
      savingRef.current.add(key);
      savedVersionRef.current += 1;
      // Only this account's list changes, and only while it is still the one on screen.
      const update = (fn: (ids: Set<string>) => void) =>
        setSaved((prev) => {
          if (!prev || prev.viewer !== viewer) return prev;
          const ids = new Set(prev.ids);
          fn(ids);
          return { viewer, ids };
        });
      // Optimistic: the bookmark is the feedback, so it must not wait on a round-trip.
      let next = false;
      update((ids) => {
        next = !ids.has(venueId);
        if (next) ids.add(venueId);
        else ids.delete(venueId);
      });
      const result = await toggleSavedVenue(venueId);
      savingRef.current.delete(key);
      update((ids) => {
        const confirmed = result.error ? !next : result.saved;
        if (confirmed) ids.add(venueId);
        else ids.delete(venueId);
      });
      if (result.error) toast.error("Couldn't save that", { description: result.error.message });
    },
    [userId],
  );

  const lookFurther = () => {
    if (loading || reachedEnd) return;
    setRadiusKm((r) => Math.min(r + RADIUS_STEP_KM, MAX_RADIUS_KM));
  };

  // A card opens the venue's own page — what is there, who plays, when — rather than
  // dropping you on the map; the page has "Show on map" for that.
  const openVenue = useCallback((id: string) => navigate(venuePagePath(id)), [navigate]);
  useEffect(() => {
    prefetchChunk(() => import("./VenuePage"));
  }, []);

  const pickFilter = (key: string) => {
    setFilter(key);
    setFilteredShown(FILTERED_PAGE);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // A guest has nothing saved, and that is known: the bookmark shows, and asks for an account.
  const savedFor = (id: string): boolean | null => (!userId ? false : savedIds ? savedIds.has(id) : null);
  const selectedGroup = filter === "all" ? null : groups.find((g) => g.key === filter) ?? null;
  const askToSave = useCallback(() => setSaveGate(true), []);
  const onToggleSave = userId ? toggleSave : askToSave;

  // One sport, or a search: a flat grid that grows as you scroll (DevEvent's and Snapgram's
  // Explore). "All" keeps its per-sport previews, which a tap expands.
  const paged = searching ? matched : selectedGroup?.venues ?? null;
  const hasMore = paged != null && paged.length > filteredShown;
  const moreRef = useLoadMoreSentinel(() => setFilteredShown((n) => n + FILTERED_PAGE), hasMore, filteredShown);
  useEffect(() => setFilteredShown(FILTERED_PAGE), [query]);

  const { live: liveGames, upcoming: upcomingGames } = useMemo(
    () => splitGamesByLiveness(games, {}, coarseNow),
    [games, coarseNow],
  );
  // What the Games tab lists — live and coming up, not the ones that have ended.
  const gameCount = liveGames.length + upcomingGames.length;
  const openGame = useCallback((g: GameRow) => navigate(gameFocusPath(g)), [navigate]);

  const sportPills =
    view === "venues" && !searching && groups.length > 1 ? (
      <div
        role="group"
        aria-label="Filter by sport"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-hide sm:-mx-6 sm:px-6"
      >
        <TogglePill pressed={filter === "all"} onClick={() => pickFilter("all")}>
          All <span className="font-mono tabular-nums opacity-70">{venues.length}</span>
        </TogglePill>
        {groups.map((g) => (
          <TogglePill key={g.key} pressed={filter === g.key} onClick={() => pickFilter(g.key)}>
            <span aria-hidden>{g.emoji}</span>
            {g.label}
            <span className="font-mono tabular-nums opacity-70">{g.venues.length}</span>
          </TogglePill>
        ))}
      </div>
    ) : null;

  const toolbar = (
    <div className="space-y-3">
      <div className="flex items-center gap-2 sm:gap-3">
        <label className="relative flex min-w-0 flex-1 items-center">
          <span className="sr-only">Search venues or sports</span>
          <Search className="pointer-events-none absolute left-3.5 size-4 text-slate-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (view !== "venues") setView("venues");
            }}
            placeholder="Search venues or sports"
            className="h-11 w-full appearance-none rounded-full border border-white/10 bg-white/[0.04] pl-10 pr-10 text-base text-white placeholder:text-slate-500 focus:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:text-sm [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-1.5 grid size-8 place-items-center rounded-full text-slate-400 hover:text-white"
            >
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </label>
        <div role="tablist" aria-label="Show" className="grid w-40 shrink-0 grid-cols-2 rounded-full bg-white/[0.05] p-1 sm:w-56">
          {(["venues", "games"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "h-9 rounded-full font-display text-xs font-bold transition-colors sm:text-sm",
                view === v ? "bg-primary text-primary-foreground" : "text-slate-300 hover:text-white",
              )}
            >
              {v === "venues" ? "Venues" : `Games${gameCount ? ` ${gameCount}` : ""}`}
            </button>
          ))}
        </div>
      </div>
      {sportPills}
    </div>
  );

  return (
    <EventPageShell
      title="Nearby"
      subtitle={
        <>
          Courts, fields and games near {placeLabel ?? "you"} — what&apos;s on now first, then the nearest
          of each sport.
        </>
      }
      placeLabel={placeLabel}
      onBack={goBack}
      backLabel="Back to the map"
      backToMap
      toolbar={toolbar}
    >
      <SignInGate action={saveGate ? "save" : null} returnTo="/nearby" onClose={() => setSaveGate(false)} />
      {view === "games" && !unavailable ? (
        <GamesView
          live={liveGames}
          upcoming={upcomingGames}
          nowMs={now}
          loading={!gamesCurrent && !gamesFailed}
          failed={gamesFailed && gameCount === 0}
          refreshing={gamesLoading}
          onRetry={() => {
            setGamesRetry((n) => n + 1);
            if (followingFailed) following.refetch();
          }}
          followingFailed={followingFailed}
          onRetryFollowing={following.refetch}
          onOpen={openGame}
        />
      ) : unavailable ? (
        <div className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-100/90">
          Turn on location to find venues near you.
        </div>
      ) : venues.length === 0 && loadFailed && !loading ? (
        <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
          <p className="text-sm font-bold text-slate-200">Couldn&apos;t load venues</p>
          <p className="mt-1 text-sm text-slate-400">Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="mt-4 inline-flex min-h-10 items-center rounded-full bg-white/[0.08] px-5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            Try again
          </button>
        </div>
      ) : venues.length === 0 && (loading || !loadedOnce) ? (
        <div className={EVENT_GRID} role="status" aria-label="Loading venues">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <VenuePosterSkeleton key={i} />
          ))}
        </div>
      ) : venues.length === 0 ? (
        <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
          <p className="text-sm font-bold text-slate-200">No venues nearby yet</p>
          <p className="mt-1 text-sm text-slate-400">We don&apos;t have any imported venues in this area.</p>
        </div>
      ) : (
        <div className="space-y-16">
          {searching ? (
            <EventGridSection
              id="venues-search-heading"
              title={matched.length ? "Results" : "No matches"}
              icon={<Search className="size-5 text-primary" />}
              count={matched.length}
            >
              {matched.length === 0 ? (
                <p className="text-sm text-slate-400">
                  Nothing named or sorted under &ldquo;{query.trim()}&rdquo; within {radiusKm} km. Try a sport, or look further.
                </p>
              ) : (
                <ul className={EVENT_GRID}>
                  {matched.slice(0, filteredShown).map((v) => (
                    <li key={v.id}>
                      <VenuePosterCard
                        venue={v}
                        nowMs={coarseNow}
                        onOpen={openVenue}
                        saved={savedFor(v.id)}
                        onToggleSave={onToggleSave}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </EventGridSection>
          ) : null}
          {!searching ? (
          <>
          {/*
            "Happening now" is a promotion, not a move: these venues still appear under their
            sport below. When nothing is on it isn't rendered and the page is a place directory.
          */}
          {filter === "all" && active.length > 0 ? (
            <EventGridSection
              id="happening-now-heading"
              title="Happening now"
              icon={<Radio className="size-5 text-alert" />}
              count={active.length}
            >
              <ul className={EVENT_GRID}>
                {active.map((v) => (
                  <li key={v.id}>
                    <VenuePosterCard
                      venue={v}
                      nowMs={now}
                      onOpen={openVenue}
                      saved={savedFor(v.id)}
                      onToggleSave={onToggleSave}
                    />
                  </li>
                ))}
              </ul>
            </EventGridSection>
          ) : null}

          {selectedGroup ? (
            <EventGridSection
              id={`venues-${selectedGroup.key}-heading`}
              title={selectedGroup.label}
              icon={selectedGroup.emoji}
              count={selectedGroup.venues.length}
              aside={nearestLabel(selectedGroup)}
            >
              <ul className={EVENT_GRID}>
                {selectedGroup.venues.slice(0, filteredShown).map((v) => (
                  <li key={v.id}>
                    <VenuePosterCard
                      venue={v}
                      nowMs={coarseNow}
                      onOpen={openVenue}
                      saved={savedFor(v.id)}
                      onToggleSave={onToggleSave}
                    />
                  </li>
                ))}
              </ul>
              {/* The next page loads as this comes into view. */}
            </EventGridSection>
          ) : (
            groups.map((g) => {
              const shown = g.venues.slice(0, expanded.get(g.key) ?? GROUP_PREVIEW_COUNT);
              return (
                <EventGridSection
                  key={g.key}
                  id={`venues-${g.key}-heading`}
                  title={g.label}
                  icon={g.emoji}
                  count={g.venues.length}
                  // A long group still answers the only question worth asking about it:
                  // is any of this close enough to go to?
                  aside={nearestLabel(g)}
                >
                  <ul className={EVENT_GRID}>
                    {shown.map((v) => (
                      <li key={v.id}>
                        <VenuePosterCard
                          venue={v}
                          nowMs={coarseNow}
                          onOpen={openVenue}
                          saved={savedFor(v.id)}
                          onToggleSave={onToggleSave}
                        />
                      </li>
                    ))}
                  </ul>
                  {g.venues.length > shown.length ? (
                    // A page at a time, like the single-sport grid: with every venue in range
                    // loaded, a group can hold a thousand cards.
                    <ShowMore
                      label={`Show ${Math.min(FILTERED_PAGE, g.venues.length - shown.length)} more of ${g.venues.length}`}
                      onClick={() =>
                        setExpanded((prev) => new Map(prev).set(g.key, shown.length + FILTERED_PAGE))
                      }
                    />
                  ) : null}
                </EventGridSection>
              );
            })
          )}
          </>
          ) : null}

          {hasMore ? (
            <div ref={moreRef} className="flex justify-center py-2" aria-hidden>
              <Loader2 className="size-5 animate-spin text-primary/70" />
            </div>
          ) : null}

          <div className="flex items-center justify-center py-4">
            {loading ? (
              <Loader2 className="size-5 animate-spin text-primary" aria-label="Loading more venues" />
            ) : reachedEnd ? (
              <span className="font-mono text-xs tracking-tight text-slate-400">
                That&apos;s everything within {radiusKm} km
              </span>
            ) : (
              <ShowMore
                label={`Look further — up to ${Math.min(radiusKm + RADIUS_STEP_KM, MAX_RADIUS_KM)} km`}
                onClick={lookFurther}
              />
            )}
          </div>
        </div>
      )}
    </EventPageShell>
  );
}

/** Games around you, live first — the same cards Games near you uses, for guests too. */
function GamesView({
  live,
  upcoming,
  nowMs,
  loading,
  failed,
  refreshing,
  onRetry,
  followingFailed = false,
  onRetryFollowing,
  onOpen,
}: {
  live: GameRow[];
  upcoming: GameRow[];
  nowMs: number;
  /** No read for this viewer yet. */
  loading: boolean;
  /** The read failed and there is nothing to show: say so, never "no games". */
  failed: boolean;
  refreshing: boolean;
  onRetry: () => void;
  /** Who you follow couldn't be read, so friends-only games are hidden for now. */
  followingFailed?: boolean;
  onRetryFollowing?: () => void;
  onOpen: (game: GameRow) => void;
}) {
  const followingNotice = followingFailed ? (
    <p className="rounded-xl bg-white/[0.04] px-4 py-3 text-sm text-slate-300">
      Couldn&apos;t check who you follow, so games only friends can see are hidden for now.{" "}
      {onRetryFollowing ? (
        <button type="button" onClick={onRetryFollowing} className="font-semibold text-primary hover:underline">
          Try again
        </button>
      ) : null}
    </p>
  ) : null;
  if (failed) {
    return (
      <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
        <p className="text-sm font-bold text-slate-200">Couldn&apos;t load games</p>
        <p className="mt-1 text-sm text-slate-400">Check your connection and try again.</p>
        <button
          type="button"
          onClick={onRetry}
          disabled={refreshing}
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-white/[0.08] px-5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60"
        >
          {refreshing ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Try again
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className={EVENT_GRID} role="status" aria-label="Loading games">
        {[0, 1, 2].map((i) => (
          <VenuePosterSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (live.length === 0 && upcoming.length === 0) {
    return (
      <div className="space-y-4">
      {followingNotice}
      <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
        <p className="text-sm font-bold text-slate-200">No games around here yet</p>
        <p className="mt-1 text-sm text-slate-400">Host one from the map and the players nearby will see it.</p>
      </div>
      </div>
    );
  }
  const grid = (list: GameRow[]) => (
    <ul className={EVENT_GRID}>
      {list.map((g) => (
        <li key={g.id}>
          <GameEventCard game={g} nowMs={nowMs} onOpen={() => onOpen(g)} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-16">
      {followingNotice}
      {live.length > 0 ? (
        <EventGridSection id="games-live-heading" title="Live now" icon={<Radio className="size-5 text-alert" />} count={live.length}>
          {grid(live)}
        </EventGridSection>
      ) : null}
      {upcoming.length > 0 ? (
        <EventGridSection id="games-upcoming-heading" title="Coming up" count={upcoming.length}>
          {grid(upcoming)}
        </EventGridSection>
      ) : null}
    </div>
  );
}

function nearestLabel(g: VenueGroup): string | undefined {
  const d = formatDistanceKm(g.venues[0]?.distanceKm ?? null);
  return d ? `nearest ${d}` : undefined;
}

function ShowMore({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="flex justify-center">
      <button
        type="button"
        onClick={onClick}
        className="inline-flex min-h-11 items-center rounded-full bg-surface-1 px-6 text-sm font-semibold text-slate-100 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        {label}
      </button>
    </div>
  );
}
