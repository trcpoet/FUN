import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Loader2, Radio } from "lucide-react";
import { toast } from "sonner";
import { useApproxLocation } from "../../hooks/useGeolocation";
import { useGoBack } from "../../hooks/useGoBack";
import { cachedAsync, cachePeek } from "../../lib/requestCache";
import { FEED_TTL_MS, venuesKey } from "../../lib/feedQueries";
import { useAuth } from "../contexts/AuthContext";
import { fetchSportsVenuesFromDb } from "../lib/sportsVenues";
import { rankHotPickVenues, pickActiveVenues, type HotPickVenue } from "../lib/hotPicks";
import { partitionGamesByVenue } from "../lib/venueActivity";
import { VENUE_GAME_LIST_RADIUS_METERS } from "../map/mapConfig";
import { fetchMySavedVenues, getGamesNearby, toggleSavedVenue } from "../../lib/api";
import { reverseGeocodeLabel } from "../../lib/geocoding";
import { primaryVenueSportSuffix } from "../lib/venueSportIcon";
import { SPORTS_CATALOG } from "../../lib/sportsCatalog";
import { formatDistanceKm } from "../lib/eventCardFormat";
import { EVENT_GRID, EventGridSection, EventPageShell } from "../components/cards/EventPageShell";
import { VenuePosterCard, VenuePosterSkeleton } from "../components/cards/VenuePosterCard";
import { TogglePill } from "../components/cards/Pill";
import { venuePagePath } from "../../lib/venuePath";
import { prefetchChunk } from "../../lib/staleChunk";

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
/** With one sport picked, the grid grows a page at a time. */
const FILTERED_PAGE = 12;

/**
 * Popular Venues, laid out like the DevEvent reference's event listing: a light-ray
 * hero, a sport filter, then poster cards — "Happening now" first, then the nearest of
 * each sport. A card opens the venue's place panel on the map.
 */
export default function PopularVenues() {
  const navigate = useNavigate();
  const { coords, unavailable } = useApproxLocation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const goBack = useGoBack("/feed");
  const [radiusKm, setRadiusKm] = useState(START_RADIUS_KM);
  /** Where the current list was centred: a ring only extends a list around the same point. */
  const centerKey = coords ? `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}` : null;
  // The first ring's ranking from last time, if there is one: a revisit opens on the
  // grid while it refreshes, rather than on placeholders.
  const [venues, setVenues] = useState<HotPickVenue[]>(
    () => (coords && cachePeek<HotPickVenue[]>(venuesKey(userId, coords, START_RADIUS_KM))) || [],
  );
  const [loading, setLoading] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** The first fetch has settled, so an empty list means "none", not "not yet". */
  const [loadedOnce, setLoadedOnce] = useState(
    () => coords != null && cachePeek(venuesKey(userId, coords, START_RADIUS_KM)) !== undefined,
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
  /** Venues the member has saved; null until known, so a bookmark never flickers. */
  const [savedIds, setSavedIds] = useState<Set<string> | null>(null);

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

    // Games are advisory: if the RPC fails the page still renders as a place directory, which
    // is the whole point of having place quality as the always-on layer. Venues are not: a
    // failed read throws, so it is never cached as "nothing here".
    void cachedAsync(venuesKey(userId, coords, radiusKm), FEED_TTL_MS, async () => {
      const [outcome, gamesResult] = await Promise.all([
        // Every venue in the circle — or, past the first, only the new ring.
        fetchSportsVenuesFromDb({
          lat: coords.lat,
          lng: coords.lng,
          radiusKm,
          minRadiusKm: extending ? radiusKm - RADIUS_STEP_KM : 0,
        }),
        getGamesNearby(coords.lat, coords.lng, radiusKm).catch(() => ({ data: null, error: null })),
      ]);
      // "empty" and "uncached" are answers (nothing imported here yet); "unavailable" is not.
      if (outcome.status === "unavailable") throw new Error(outcome.error);
      const ring = rankHotPickVenues(outcome.status === "ok" ? outcome.geojson : null, { center: coords });

      // A ring lies wholly outside the list it extends, so appending keeps nearest-first.
      const known = new Set(before.map((v) => v.id));
      const merged = [
        ...before.map((v) => (v.games.length ? { ...v, games: [] } : v)),
        ...ring.filter((v) => !known.has(v.id)),
      ];

      // Over the whole list, not just the ring: a game is attached once, to its nearest venue.
      // Same 120 m discovery radius the venue panel lists games at — not the tighter 42 m
      // absorb radius, which is about pins covering each other on the map.
      const { anchored } = partitionGamesByVenue(
        gamesResult?.data ?? [],
        merged,
        VENUE_GAME_LIST_RADIUS_METERS,
        Date.now(),
      );
      return merged.map((v) => (anchored.has(v.id) ? { ...v, games: anchored.get(v.id)! } : v));
    })
      .then((withGames) => {
        if (cancelled) return;
        listRef.current = { centerKey, radiusKm, venues: withGames };
        // The end is an empty ring — never "the count stopped growing", which the old
        // 1,000-row cap made happen in every dense area — or the furthest ring there is.
        if (extending && withGames.length <= before.length) setReachedEnd(true);
        if (radiusKm >= MAX_RADIUS_KM) setReachedEnd(true);
        setVenues(withGames);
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
  }, [coords?.lat, coords?.lng, centerKey, radiusKm, userId, retryNonce]);

  // Which venues the member has saved: their own list, once — a member saves a handful, while
  // the page lists thousands, so sending every id on the page to ask about each was backwards.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void fetchMySavedVenues(500).then(({ data }) => {
      if (!cancelled) setSavedIds(new Set(data.map((r) => r.venue_id)));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const savingRef = useRef<Set<string>>(new Set());
  const toggleSave = useCallback(async (venueId: string) => {
    if (savingRef.current.has(venueId)) return;
    savingRef.current.add(venueId);
    // Optimistic: the bookmark is the feedback, so it must not wait on a round-trip.
    let next = false;
    setSavedIds((prev) => {
      const s = new Set(prev ?? []);
      next = !s.has(venueId);
      if (next) s.add(venueId);
      else s.delete(venueId);
      return s;
    });
    const { saved, error } = await toggleSavedVenue(venueId);
    savingRef.current.delete(venueId);
    setSavedIds((prev) => {
      const s = new Set(prev ?? []);
      const confirmed = error ? !next : saved;
      if (confirmed) s.add(venueId);
      else s.delete(venueId);
      return s;
    });
    if (error) toast.error("Couldn't save that", { description: error.message });
  }, []);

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

  const savedFor = (id: string): boolean | null => (savedIds ? savedIds.has(id) : null);
  const selectedGroup = filter === "all" ? null : groups.find((g) => g.key === filter) ?? null;
  const onToggleSave = userId ? toggleSave : undefined;

  const toolbar =
    groups.length > 1 ? (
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
    ) : undefined;

  return (
    <EventPageShell
      title="Popular Venues"
      subtitle={
        <>
          Courts, fields and pools near {placeLabel ?? "you"} — what&apos;s on now first, then the nearest
          of each sport.
        </>
      }
      placeLabel={placeLabel}
      onBack={goBack}
      backLabel="Back to Explore"
      toolbar={toolbar}
    >
      {unavailable ? (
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
              {selectedGroup.venues.length > filteredShown ? (
                <ShowMore
                  label={`Show ${Math.min(FILTERED_PAGE, selectedGroup.venues.length - filteredShown)} more`}
                  onClick={() => setFilteredShown((n) => n + FILTERED_PAGE)}
                />
              ) : null}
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
