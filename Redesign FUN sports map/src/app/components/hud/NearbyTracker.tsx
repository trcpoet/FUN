import { useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, MapPin } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import { formatLiveStripCardSummary, isGameLive } from "../../../lib/mapGameTimer";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import { useIsNarrowViewport } from "../../../hooks/useIsNarrowViewport";
import type { HotPickVenue } from "../../lib/hotPicks";
import type { NearbySummary } from "../../lib/nearbyTracker";
import { venueCardMeta } from "../../lib/venueCardMeta";
import { formatDistanceKm } from "../../lib/eventCardFormat";
import { sportGradientClass } from "../../lib/sportArt";
import { PosterImage } from "../cards/PosterImage";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { cn } from "../ui/utils";

export type NearbyTrackerProps = {
  summary: NearbySummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Venues are still arriving for this area. */
  loading?: boolean;
  /** Fly there and open the venue's panel. */
  onOpenVenue: (venueId: string) => void;
  onOpenGame: (game: GameRow) => void;
  /** The full list. Absent when the viewer can't open it yet. */
  onSeeAll?: () => void;
};

type View = "venues" | "games";

/**
 * Bottom-right of the HUD: what is near you, at a glance — the game's "nearby" tracker.
 *
 * Collapsed, it shows three venues and how many games are live. Open, it lists the venues with
 * something on first, then the closest, and the games around you; a row takes you there on the
 * map. It replaces the Popular Venues tile that used to sit four levels down in the feed.
 */
export function NearbyTracker({
  summary,
  open,
  onOpenChange,
  loading = false,
  onOpenVenue,
  onOpenGame,
  onSeeAll,
}: NearbyTrackerProps) {
  const narrow = useIsNarrowViewport();
  const [view, setView] = useState<View>("venues");
  const live = summary.liveCount;
  const label = live > 0 ? `Nearby, ${live} live` : "Nearby";

  return (
    <>
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={() => onOpenChange(true)}
        aria-label={`${label}: courts, fields and games around you`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "pointer-events-auto flex h-14 max-w-[9.5rem] items-center gap-2 rounded-full py-2 pl-2 pr-3",
          "border border-white/10 bg-surface-1/85 backdrop-blur-xl shadow-[0_12px_36px_rgba(0,0,0,0.45)]",
          "transition-[border-color] duration-[var(--dur-hover)] hover:border-primary/40",
          "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50",
        )}
      >
        <Thumbs venues={summary.thumbs} />
        <span className="flex min-w-0 flex-col items-start leading-tight">
          <span className="font-display text-sm font-bold text-foreground">Nearby</span>
          {live > 0 ? (
            <span className="mt-0.5 rounded-full bg-alert px-1.5 py-px text-[11px] font-bold text-alert-foreground">
              {live} live
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">Courts</span>
          )}
        </span>
      </motion.button>

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side={narrow ? "bottom" : "right"}
          className={cn(
            "gap-0 overflow-hidden p-0",
            narrow ? "max-h-[82dvh] rounded-t-[24px]" : "w-full sm:max-w-[420px]",
          )}
        >
          {narrow ? <div aria-hidden className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-white/15" /> : null}
          <SheetHeader className="px-5 pb-3 pt-4">
            <SheetTitle className="font-display text-2xl font-bold">Nearby</SheetTitle>
            <SheetDescription>Courts, fields and games around you</SheetDescription>
          </SheetHeader>

          <div role="tablist" aria-label="Show" className="mx-5 mb-3 grid grid-cols-2 rounded-full bg-surface-2 p-1">
            {(["venues", "games"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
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
              <VenueList
                summary={summary}
                loading={loading}
                onOpen={(id) => {
                  onOpenChange(false);
                  onOpenVenue(id);
                }}
              />
            ) : (
              <GameList
                games={summary.games}
                onOpen={(g) => {
                  onOpenChange(false);
                  onOpenGame(g);
                }}
              />
            )}
            {onSeeAll && summary.center != null ? (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onSeeAll();
                }}
                className="mx-2 mb-2 mt-3 flex h-12 w-[calc(100%-1rem)] items-center justify-center rounded-full border border-white/12 font-display text-sm font-bold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
              >
                See all nearby
              </button>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function Thumbs({ venues }: { venues: HotPickVenue[] }) {
  if (venues.length === 0) {
    return (
      <span aria-hidden className="grid size-10 place-items-center rounded-full bg-surface-2 text-primary">
        <MapPin className="size-5" />
      </span>
    );
  }
  return (
    <span aria-hidden className="flex shrink-0 -space-x-3">
      {venues.map((v) => (
        <span
          key={v.id}
          className={cn(
            "grid size-9 place-items-center rounded-full border-2 border-surface-1 text-base",
            sportGradientClass(v.sport),
          )}
        >
          {sportEmojiFor(v.sport ?? "")}
        </span>
      ))}
    </span>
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
    return loading ? <Skeleton /> : <Empty text="No courts or fields mapped around here yet." />;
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

function Skeleton() {
  return (
    <ul aria-label="Loading venues" className="space-y-2 p-2">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-3">
          <span className="size-14 animate-pulse rounded-xl bg-white/[0.06]" />
          <span className="h-4 flex-1 animate-pulse rounded bg-white/[0.06]" />
        </li>
      ))}
    </ul>
  );
}
