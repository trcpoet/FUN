import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Radio, CalendarDays, History } from "lucide-react";
import { useApproxLocation } from "../../hooks/useGeolocation";
import { useMyProfile } from "../../hooks/useMyProfile";
import { useGoBack } from "../../hooks/useGoBack";
import { useQuery } from "../../hooks/useCachedQuery";
import { useSharedNow } from "../../hooks/useSharedNow";
import { FEED_TTL_MS, RECOMMENDED_GAMES_RADIUS_KM, feedQueries } from "../../lib/feedQueries";
import type { GameRow } from "../../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { splitGamesByLiveness } from "../lib/hotPicks";
import { reverseGeocodeLabel } from "../../lib/geocoding";
import { EVENT_GRID, EventGridSection, EventPageShell } from "../components/cards/EventPageShell";
import { GameEventCard } from "../components/cards/GameEventCard";

const SEARCH_RADIUS_KM = RECOMMENDED_GAMES_RADIUS_KM;

const NO_GAMES: GameRow[] = [];

/** A poster-shaped placeholder that holds a card's space while games load. */
function GameCardSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="aspect-[41/30] w-full animate-pulse rounded-lg bg-surface-1" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-white/10" />
      <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-white/5" />
    </div>
  );
}

/**
 * Games near you, as event cards — the DevEvent listing, for FUN's events.
 *
 * Live first, then what is coming up, each a grid of the same card a game has in the
 * create preview and the feed. Ended games sit behind a button: they are history, not
 * plans. A card opens the game's place panel on the map.
 */
export default function RecommendedGames() {
  const navigate = useNavigate();
  const { coords, unavailable } = useApproxLocation();
  const { athleteProfile } = useMyProfile();
  const { user } = useAuth();
  const goBack = useGoBack("/feed");
  const nowMs = useSharedNow(30_000);
  // Cached per user and position, so returning from a game on the map is instant.
  const nearby = useQuery(
    coords ? feedQueries.nearbyGames(user?.id ?? null, coords, SEARCH_RADIUS_KM) : null,
    FEED_TTL_MS,
  );
  const games = nearby.data ?? NO_GAMES;
  const loaded = nearby.data !== undefined || nearby.error != null;
  const [showEnded, setShowEnded] = useState(false);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);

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

  const { live, upcoming, ended } = useMemo(
    () => splitGamesByLiveness(games, { primarySports: athleteProfile.primarySports ?? [] }),
    [games, athleteProfile.primarySports],
  );

  const openGame = (id: string) => navigate(`/?focusGameId=${encodeURIComponent(id)}`);

  const grid = (list: GameRow[], dim = false) => (
    <ul className={EVENT_GRID}>
      {list.map((g) => (
        <li key={g.id} className={dim ? "opacity-75" : undefined}>
          <GameEventCard game={g} nowMs={nowMs} onOpen={() => openGame(g.id)} />
        </li>
      ))}
    </ul>
  );

  return (
    <EventPageShell
      title="Games near you"
      subtitle={
        <>
          Pickup games within {SEARCH_RADIUS_KM} km of {placeLabel ?? "you"} — live now first, then what&apos;s
          coming up.
        </>
      }
      placeLabel={placeLabel}
      onBack={goBack}
      backLabel="Back to the feed"
    >
      {unavailable ? (
        <div className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-100/90">
          Turn on location to find games near you.
        </div>
      ) : !loaded ? (
        <div className={EVENT_GRID} role="status" aria-label="Loading games">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <GameCardSkeleton key={i} />
          ))}
        </div>
      ) : nearby.error && !nearby.data ? (
        // A failed load used to read as "No games nearby", which is a claim about
        // the neighbourhood, not about the request.
        <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
          <p className="text-sm font-bold text-slate-200">Couldn&apos;t load games</p>
          <p className="mt-1 text-sm text-slate-400">Check your connection and try again.</p>
          <button
            type="button"
            onClick={nearby.refetch}
            className="mt-4 inline-flex min-h-10 items-center rounded-full bg-white/[0.08] px-5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            Try again
          </button>
        </div>
      ) : games.length === 0 ? (
        <div className="rounded-xl bg-surface-1 px-5 py-10 text-center">
          <p className="text-sm font-bold text-slate-200">No games nearby</p>
          <p className="mt-1 text-sm text-slate-400">Press and hold the map to start one.</p>
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mt-4 inline-flex min-h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[var(--glow-md)] transition hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            Open the map
          </button>
        </div>
      ) : (
        <div className="space-y-16">
          <EventGridSection
            id="games-live-heading"
            title="Live now"
            icon={<Radio className="size-5 text-alert" />}
            count={live.length}
          >
            {live.length === 0 ? (
              <p className="text-sm text-slate-400">No live games nearby right now.</p>
            ) : (
              grid(live)
            )}
          </EventGridSection>

          {/* Scheduled but not yet started. These used to be filed under "Live", which is how
              a game starting next week ended up wearing a live badge. */}
          <EventGridSection
            id="games-upcoming-heading"
            title="Coming up"
            icon={<CalendarDays className="size-5 text-primary" />}
            count={upcoming.length}
          >
            {upcoming.length === 0 ? (
              <p className="text-sm text-slate-400">Nothing scheduled nearby yet.</p>
            ) : (
              grid(upcoming)
            )}
          </EventGridSection>

          {ended.length > 0 ? (
            <EventGridSection
              id="games-ended-heading"
              title="Recently ended"
              icon={<History className="size-5 text-slate-400" />}
              count={ended.length}
            >
              {showEnded ? (
                grid(ended, true)
              ) : (
                <button
                  type="button"
                  onClick={() => setShowEnded(true)}
                  className="inline-flex min-h-11 items-center rounded-full bg-surface-1 px-6 text-sm font-semibold text-slate-100 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  Show {ended.length} ended {ended.length === 1 ? "game" : "games"}
                </button>
              )}
            </EventGridSection>
          ) : null}
        </div>
      )}
    </EventPageShell>
  );
}
