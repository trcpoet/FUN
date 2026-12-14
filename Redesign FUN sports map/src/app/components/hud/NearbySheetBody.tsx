import type React from "react";
import { ChevronRight } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import { formatLiveStripCardSummary, isGameLive } from "../../../lib/mapGameTimer";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import type { HotPickVenue } from "../../lib/hotPicks";
import type { NearbySummary } from "../../lib/nearbyTracker";
import { venueCardMeta } from "../../lib/venueCardMeta";
import { formatDistanceKm } from "../../lib/eventCardFormat";
import { sportGradientClass } from "../../lib/sportArt";
import { PosterImage } from "../cards/PosterImage";
import { cn } from "../ui/utils";
import { NearbySkeleton } from "./NearbySkeleton";

export type NearbyView = "venues" | "games";

export type NearbySheetBodyProps = {
  summary: NearbySummary;
  /** Kept by the tracker, so the tab survives closing and reopening the sheet. */
  view: NearbyView;
  onViewChange: (view: NearbyView) => void;
  loading: boolean;
  /** Each closes the sheet first. */
  onOpenVenue: (venueId: string) => void;
  onOpenGame: (game: GameRow) => void;
  onSeeAll?: () => void;
};

/**
 * What the Nearby sheet lists. Loaded on its own, the first time someone reaches for the tracker
 * (or once the map is idle): the photos, opening hours and card wording it needs are no part of
 * drawing the map.
 */
export default function NearbySheetBody({
  summary,
  view,
  onViewChange,
  loading,
  onOpenVenue,
  onOpenGame,
  onSeeAll,
}: NearbySheetBodyProps) {
  return (
    <>
      <div role="tablist" aria-label="Show" className="mx-5 mb-3 grid grid-cols-2 rounded-full bg-surface-2 p-1">
        {(["venues", "games"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => onViewChange(v)}
            className={cn(
              "h-10 rounded-full font-display text-sm font-bold transition-colors",
              view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {v === "venues" ? "Venues" : "Games"}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {summary.center == null ? (
          <Empty text="Turn on location to see what's nearby." />
        ) : view === "venues" ? (
          <VenueList summary={summary} loading={loading} onOpen={onOpenVenue} />
        ) : (
          <GameList games={summary.games} onOpen={onOpenGame} />
        )}
        {onSeeAll && summary.center != null ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="mx-2 mb-2 mt-3 flex h-12 w-[calc(100%-1rem)] items-center justify-center rounded-full border border-white/12 font-display text-sm font-bold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
          >
            See all nearby
          </button>
        ) : null}
      </div>
    </>
  );
}

function VenueList({
  summary,
  loading,
  onOpen,
}: {
  summary: NearbySummary;
  loading: boolean;
  onOpen: (venueId: string) => void;
}) {
  const now = Date.now();
  if (summary.active.length === 0 && summary.closest.length === 0) {
    return loading ? <NearbySkeleton /> : <Empty text="No courts or fields mapped around here yet." />;
  }
  return (
    <>
      {summary.active.length > 0 ? (
        <Section title="Happening now">
          {summary.active.map((v) => (
            <VenueRow key={v.id} venue={v} now={now} onOpen={onOpen} />
          ))}
        </Section>
      ) : null}
      {summary.closest.length > 0 ? (
        <Section title="Closest to you">
          {summary.closest.map((v) => (
            <VenueRow key={v.id} venue={v} now={now} onOpen={onOpen} />
          ))}
        </Section>
      ) : null}
    </>
  );
}

function VenueRow({ venue, now, onOpen }: { venue: HotPickVenue; now: number; onOpen: (id: string) => void }) {
  const meta = venueCardMeta(venue, now);
  const where = [meta.kind, meta.distance].filter(Boolean).join(" · ");
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(venue.id)}
        className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <PosterImage
          photoUrl={venue.heroImageUrl}
          point={{ lat: venue.lat, lng: venue.lng }}
          snapshotSize="thumb"
          sport={venue.sport}
          glyph={sportEmojiFor(venue.sport ?? "")}
          className="size-14 shrink-0 rounded-xl"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-[15px] font-bold text-foreground">{meta.title}</span>
          <span className="block truncate text-sm text-muted-foreground">{where || meta.activity}</span>
        </span>
        {meta.chip ? <Chip tone={meta.chip.tone}>{meta.chip.label}</Chip> : null}
      </button>
    </li>
  );
}

function GameList({ games, onOpen }: { games: GameRow[]; onOpen: (g: GameRow) => void }) {
  const now = Date.now();
  if (games.length === 0) return <Empty text="No games around you right now. Host one from the map." />;
  return (
    <Section title="Live and coming up">
      {games.map((g) => {
        const live = isGameLive(g, now);
        const distance = formatDistanceKm(g.distance_km);
        return (
          <li key={g.id}>
            <button
              type="button"
              onClick={() => onOpen(g)}
              className="flex w-full items-center gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <span
                aria-hidden
                className={cn("grid size-14 shrink-0 place-items-center rounded-xl text-2xl", sportGradientClass(g.sport))}
              >
                {sportEmojiFor(g.sport ?? "")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[15px] font-bold text-foreground">
                  {g.title?.trim() || "Pickup game"}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                  {[formatLiveStripCardSummary(g, now), distance].filter(Boolean).join(" · ")}
                </span>
              </span>
              {live ? <Chip tone="live">Live</Chip> : <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
            </button>
          </li>
        );
      })}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-2">
      <h3 className="px-2 pb-1 pt-2 font-display text-sm font-bold text-muted-foreground">{title}</h3>
      <ul>{children}</ul>
    </section>
  );
}

function Chip({ tone, children }: { tone: "live" | "soon" | "open" | "closed"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-1 font-display text-xs font-bold",
        tone === "live" && "bg-alert text-alert-foreground",
        tone === "soon" && "bg-primary/15 text-primary",
        tone === "open" && "bg-white/[0.06] text-foreground",
        tone === "closed" && "text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-3 py-8 text-center text-sm text-muted-foreground">{text}</p>;
}
