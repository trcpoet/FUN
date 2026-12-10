import { memo } from "react";
import { Bookmark, CalendarDays, Clock, MapPin } from "lucide-react";
import type { HotPickVenue } from "../../lib/hotPicks";
import { venueCardMeta, type VenueCardChipTone } from "../../lib/venueCardMeta";
import { primaryVenueSportSuffix, venueSportEmoji } from "../../lib/venueSportIcon";
import { MetaLine, MetaRow } from "./MetaLine";
import { PosterChip, PosterImage } from "./PosterImage";
import { cn } from "../ui/utils";

const CHIP_TONE: Record<VenueCardChipTone, string> = {
  live: "bg-alert text-alert-foreground",
  soon: "bg-amber-400 text-slate-950",
  open: "bg-slate-950/65 text-emerald-300",
  closed: "bg-slate-950/65 text-slate-300",
};

/**
 * A venue as an event card — the DevEvent reference's EventCard, for a place.
 *
 * The poster is the venue's own photo when it has one and the court or field from
 * above when it doesn't, with what is on (Live / Soon) or whether it is open on it
 * and a save button. Under it, the DevEvent rhythm: where in monospace, the name,
 * then a clock | calendar row — the hours, and the game that is on or why the
 * place is worth the trip.
 *
 * `memo`, because the page re-renders every second for live countdowns and a list
 * of venues only needs to when its clock bucket changes.
 */
export const VenuePosterCard = memo(function VenuePosterCard({
  venue,
  nowMs,
  onOpen,
  saved,
  onToggleSave,
}: {
  venue: HotPickVenue;
  nowMs: number;
  /** Takes the id so the parent can pass one stable callback and keep `memo` effective. */
  onOpen: (venueId: string) => void;
  /** Null until the saved state is known — the button then waits rather than guessing. */
  saved: boolean | null;
  onToggleSave?: (venueId: string) => void;
}) {
  const meta = venueCardMeta(venue, nowMs);
  const emoji = venueSportEmoji(venue.sport, venue.leisure);
  const sportKey = primaryVenueSportSuffix(venue.sport, venue.leisure);
  const where = [meta.distance, meta.kind].filter(Boolean).join(" · ") || "Near you";

  return (
    <article
      className="group relative flex min-w-0 cursor-pointer flex-col gap-3"
      onClick={(e) => {
        const control = (e.target as Element).closest("button, a");
        if (control && !control.hasAttribute("data-card-open")) return;
        onOpen(venue.id);
      }}
    >
      <PosterImage
        photoUrl={venue.heroImageUrl}
        point={{ lat: venue.lat, lng: venue.lng }}
        snapshotSize="card"
        sport={sportKey}
        glyph={emoji}
        className="transition-[filter] duration-200 group-hover:brightness-110"
        topLeft={
          meta.chip ? (
            <PosterChip className={CHIP_TONE[meta.chip.tone]}>
              {meta.chip.tone === "live" ? (
                <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" aria-hidden />
              ) : null}
              {meta.chip.label}
            </PosterChip>
          ) : undefined
        }
        topRight={
          onToggleSave ? (
            <button
              type="button"
              onClick={() => onToggleSave(venue.id)}
              disabled={saved === null}
              aria-pressed={saved ?? false}
              aria-label={saved ? `Remove ${meta.title} from saved` : `Save ${meta.title}`}
              className="inline-flex size-9 items-center justify-center rounded-full bg-slate-950/65 text-slate-100 backdrop-blur-md transition-colors hover:bg-slate-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60"
            >
              <Bookmark className={cn("size-4", saved ? "fill-primary text-primary" : "")} aria-hidden />
            </button>
          ) : undefined
        }
      />

      <MetaLine icon={MapPin} title={where}>
        {where}
      </MetaLine>

      <h3 className="line-clamp-1 font-display text-xl font-semibold tracking-tight text-white">
        <button
          type="button"
          data-card-open
          onClick={(e) => {
            e.stopPropagation();
            onOpen(venue.id);
          }}
          className="max-w-full truncate rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          {meta.title}
        </button>
      </h3>

      <MetaRow
        items={[
          { key: "hours", icon: Clock, label: meta.hours },
          { key: "activity", icon: CalendarDays, label: meta.activity },
        ]}
      />
    </article>
  );
});

/** A poster-shaped placeholder that holds the card's space while venues load. */
export function VenuePosterSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden>
      <div className="aspect-[41/30] w-full animate-pulse rounded-lg bg-surface-1" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-white/10" />
      <div className="h-5 w-3/4 animate-pulse rounded bg-white/10" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-white/5" />
    </div>
  );
}
