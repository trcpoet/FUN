import { lazy, Suspense, useEffect, useState } from "react";
import { motion } from "motion/react";
import { MapPin } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import { prefetchChunk, recoverFromStaleChunk } from "../../../lib/staleChunk";
import { useIsNarrowViewport } from "../../../hooks/useIsNarrowViewport";
import { useIdleReady } from "../../../hooks/useIdleReady";
import type { HotPickVenue } from "../../lib/hotPicks";
import type { NearbySummary } from "../../lib/nearbyTracker";
import { sportGradientClass } from "../../lib/sportArt";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "../ui/sheet";
import { cn } from "../ui/utils";
import { ChunkBoundary } from "./ChunkBoundary";
import { NearbySkeleton } from "./NearbySkeleton";
import type { NearbyView } from "./NearbySheetBody";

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

/** The sheet's lists, loaded apart from the map (see `NearbySheetBody`). */
export const preloadNearbySheetBody = () => import("./NearbySheetBody");
/** A fresh lazy wrapper: React keeps a rejected import forever, so a retry needs a new one. */
const makeSheetBody = () => lazy(preloadNearbySheetBody);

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
  const [view, setView] = useState<NearbyView>("venues");
  const [SheetBody, setSheetBody] = useState(makeSheetBody);
  const [attempt, setAttempt] = useState(0);
  const live = summary.liveCount;
  const label = live > 0 ? `Nearby, ${live} live` : "Nearby";

  // Warm the lists once the map has settled, so the first open is instant without the map's
  // first load paying for them.
  const idle = useIdleReady(4000);
  useEffect(() => {
    if (idle && !loading) prefetchChunk(preloadNearbySheetBody);
  }, [idle, loading]);
  const warm = () => prefetchChunk(preloadNearbySheetBody);

  return (
    // The launcher is the sheet's own trigger, so Escape and Close hand focus back to it.
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onPointerEnter={warm}
          onPointerDown={warm}
          onFocus={warm}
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
      </SheetTrigger>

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

        <ChunkBoundary
          key={attempt}
          onError={(error) => {
            recoverFromStaleChunk(error);
          }}
          fallback={
            <div className="px-5 py-8 text-center">
              <p className="text-sm text-muted-foreground">Couldn't load what's nearby.</p>
              <button
                type="button"
                onClick={() => {
                  setSheetBody(makeSheetBody);
                  setAttempt((n) => n + 1);
                }}
                className="mt-3 h-11 rounded-full border border-white/12 px-5 font-display text-sm font-bold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
              >
                Try again
              </button>
            </div>
          }
        >
          <Suspense fallback={<NearbySkeleton />}>
            <SheetBody
              summary={summary}
              view={view}
              onViewChange={setView}
              loading={loading}
              onOpenVenue={(id) => {
                onOpenChange(false);
                onOpenVenue(id);
              }}
              onOpenGame={(g: GameRow) => {
                onOpenChange(false);
                onOpenGame(g);
              }}
              onSeeAll={
                onSeeAll
                  ? () => {
                      onOpenChange(false);
                      onSeeAll();
                    }
                  : undefined
              }
            />
          </Suspense>
        </ChunkBoundary>
      </SheetContent>
    </Sheet>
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
