import { useEffect, useMemo, useState, type ReactNode } from "react";
import { satelliteSnapshotUrl, type SnapshotSize } from "../../../lib/staticMap";
import { sportGradientClass } from "../../lib/sportArt";
import { cn } from "../ui/utils";

/**
 * The image at the top of an event card or a place panel.
 *
 * DevEvent's cards lead with a photo. Most venues here have none, and no game or
 * note ever does, so the poster steps down a chain until something loads:
 *
 *   1. the place's own photo, when there is one;
 *   2. a satellite snapshot of the spot (`staticMap.ts`) — the real court from above;
 *   3. artwork: the sport's gradient with its glyph — no network at all.
 *
 * A source that fails moves to the next one instead of leaving a torn image, the
 * same rule the venue carousel follows for stale Google photos.
 */
export type PosterImageProps = {
  /** The place's own photo, if it has one. */
  photoUrl?: string | null;
  /** Where the spot is, for the satellite snapshot. */
  point?: { lat: number; lng: number } | null;
  /** Which fixed snapshot size to ask for (see `SNAPSHOT_SIZES`). */
  snapshotSize?: SnapshotSize;
  /** Drop a pin on the snapshot ("this is where it will be"). */
  pin?: boolean;
  /** Sport label, alias or OSM value — colours the artwork. */
  sport?: string | null;
  /** The glyph drawn on the artwork. */
  glyph?: string;
  /** Empty for a decorative poster, which is what a card's image usually is. */
  alt?: string;
  /** Load now rather than when scrolled near (the panel's hero). */
  priority?: boolean;
  /** Rounding, aspect and size. Defaults to DevEvent's 410×300 card. */
  className?: string;
  /** Overlays: chips at top-left, an action at top-right, anything along the bottom. */
  topLeft?: ReactNode;
  topRight?: ReactNode;
  bottom?: ReactNode;
};

export function PosterImage({
  photoUrl,
  point,
  snapshotSize = "card",
  pin = false,
  sport,
  glyph = "🏟️",
  alt = "",
  priority = false,
  className,
  topLeft,
  topRight,
  bottom,
}: PosterImageProps) {
  const sources = useMemo(() => {
    const out: string[] = [];
    const photo = photoUrl?.trim();
    if (photo) out.push(photo);
    const snapshot = satelliteSnapshotUrl(point ?? null, snapshotSize, { pin });
    if (snapshot) out.push(snapshot);
    return out;
  }, [photoUrl, point?.lat, point?.lng, snapshotSize, pin]); // eslint-disable-line react-hooks/exhaustive-deps

  const sourcesKey = sources.join("|");
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);

  // A different place starts again from its own best source.
  useEffect(() => {
    setIndex(0);
    setLoaded(false);
  }, [sourcesKey]);

  const src = sources[index];

  return (
    <div
      className={cn(
        "relative isolate aspect-[41/30] w-full overflow-hidden rounded-lg bg-gradient-to-br",
        sportGradientClass(sport),
        className,
      )}
    >
      {/* Artwork: always underneath, so a slow or failed image never leaves a hole. */}
      <span
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-5xl opacity-90 drop-shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
        aria-hidden
      >
        {glyph}
      </span>

      {src ? (
        <img
          key={src}
          src={src}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          // Snapshots and Google photos are cross-origin; no cookies, no referrer detail needed.
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setIndex((i) => i + 1);
          }}
          className={cn(
            "absolute inset-0 size-full object-cover transition-opacity duration-300",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
      ) : null}

      {/* A light scrim so chips and the bottom row read on any image. */}
      {topLeft || topRight || bottom ? (
        <span
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(2,6,23,0.45),transparent_30%,transparent_65%,rgba(2,6,23,0.55))]"
          aria-hidden
        />
      ) : null}

      {topLeft ? (
        <div className="absolute left-2.5 top-2.5 flex max-w-[calc(100%-4rem)] flex-wrap items-center gap-1.5">
          {topLeft}
        </div>
      ) : null}
      {topRight ? <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">{topRight}</div> : null}
      {bottom ? <div className="absolute inset-x-2.5 bottom-2.5">{bottom}</div> : null}
    </div>
  );
}

/** A chip that sits on a poster: dark glass so it reads on satellite and on artwork. */
export function PosterChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-slate-950/65 px-2.5 py-1 text-[11px] font-semibold text-slate-100 backdrop-blur-md",
        className,
      )}
    >
      {children}
    </span>
  );
}
