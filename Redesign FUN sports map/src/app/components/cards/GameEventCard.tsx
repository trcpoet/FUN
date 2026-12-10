import type { ReactNode } from "react";
import { CalendarDays, Clock, MapPin } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import { formatDistanceKm, formatEventDay, formatEventTimeRange } from "../../lib/eventCardFormat";
import { GameStatusChip } from "../game/GameStatusChip";
import { MetaLine, MetaRow } from "./MetaLine";
import { PosterChip, PosterImage } from "./PosterImage";
import { cn } from "../ui/utils";

/**
 * A game as an event card — the DevEvent reference's EventCard, for FUN's events.
 *
 * Poster on top (a satellite snapshot of the spot, with the sport and the game's
 * state on it), then where in monospace under a pin, the name, and when as a
 * date | time row. The same card previews a game in the create panel, lists them
 * on "Games near you", and heads a game post in the feed, so a game looks the
 * same wherever it turns up.
 *
 * With `onOpen`, the card opens the game: the title is the real button (for
 * keyboards and screen readers) and a click anywhere on the poster or the lines
 * under it does the same. What a caller adds below (spots, actions, a comment
 * thread) is not part of that target — reading a comment must not navigate away.
 */
export type GameEventCardProps = {
  game: GameRow;
  nowMs: number;
  /** `compact` for shelves and grids: a shorter poster and a smaller title. */
  size?: "full" | "compact";
  /** Distance in km, when the caller knows it better than `game.distance_km`. */
  distanceKm?: number | null;
  onOpen?: () => void;
  /** Accessible name for the open action. Defaults to "Open <title>". */
  openLabel?: string;
  /** A control on the poster's top-right (a like, a save). */
  posterAction?: ReactNode;
  /** Heading level — `h3` inside a titled section, `h2` at the top of a list. */
  as?: "h2" | "h3";
  /** Whatever follows the meta rows: spots, actions, engagement. */
  children?: ReactNode;
  className?: string;
  /** Poster shape overrides — a single-column feed wants a wider, shorter poster than a grid. */
  posterClassName?: string;
};

export function GameEventCard({
  game,
  nowMs,
  size = "full",
  distanceKm,
  onOpen,
  openLabel,
  posterAction,
  as: Heading = "h3",
  children,
  className,
  posterClassName,
}: GameEventCardProps) {
  const title = game.title?.trim() || "Pickup game";
  const sport = game.sport?.trim() || "Sport";
  const place = game.location_label?.trim() || "Dropped pin";
  const distance = formatDistanceKm(distanceKm ?? game.distance_km);
  const day = formatEventDay(game.starts_at, nowMs);
  const time = formatEventTimeRange(game.starts_at, game.duration_minutes);
  const hasPoint = Number.isFinite(game.lat) && Number.isFinite(game.lng);

  return (
    <article className={cn("group relative flex min-w-0 flex-col gap-3", className)}>
      <div
        className={cn("flex min-w-0 flex-col gap-3", onOpen && "cursor-pointer")}
        onClick={
          onOpen
            ? (e) => {
                // Other controls on the card keep their own meaning.
                const control = (e.target as Element).closest("button, a, input, textarea, select, label");
                if (control && !control.hasAttribute("data-card-open")) return;
                onOpen();
              }
            : undefined
        }
      >
      <PosterImage
        point={hasPoint ? { lat: game.lat, lng: game.lng } : null}
        snapshotSize="card"
        sport={game.sport}
        glyph={sportEmojiFor(game.sport ?? "")}
        className={cn(
          size === "compact" ? "aspect-[16/10]" : undefined,
          "transition-[filter] duration-200",
          onOpen && "group-hover:brightness-110",
          posterClassName,
        )}
        topLeft={
          <>
            <PosterChip>
              <span aria-hidden>{sportEmojiFor(game.sport ?? "")}</span>
              {sport}
            </PosterChip>
            {/* The chip's own tints are translucent; a dark backing keeps them legible on imagery. */}
            <span className="inline-flex rounded-full bg-slate-950/70 backdrop-blur-md">
              <GameStatusChip game={game} nowMs={nowMs} size="xs" />
            </span>
          </>
        }
        topRight={posterAction}
      />

      <MetaLine icon={MapPin} title={place}>
        {distance ? `${place} · ${distance}` : place}
      </MetaLine>

      <Heading
        className={cn(
          "line-clamp-1 font-display font-semibold tracking-tight text-white",
          size === "compact" ? "text-base" : "text-xl",
        )}
      >
        {onOpen ? (
          <button
            type="button"
            data-card-open
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            aria-label={openLabel ?? `Open ${title}`}
            className="max-w-full truncate rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            {title}
          </button>
        ) : (
          title
        )}
      </Heading>

      <MetaRow
        items={[
          { key: "day", icon: CalendarDays, label: day ?? "Any day" },
          { key: "time", icon: Clock, label: time ?? "No set time" },
        ]}
      />
      </div>

      {children}
    </article>
  );
}
