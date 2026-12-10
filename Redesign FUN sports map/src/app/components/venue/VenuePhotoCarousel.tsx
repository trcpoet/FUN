import { useEffect, useMemo, useState } from "react";
import { Camera, Flag, Trash2 } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "../ui/carousel";
import { formatPhotoCredit, shouldLoadSlide } from "../../lib/venuePhotos";
import type { GalleryPhoto } from "../../lib/venuePhotos";
import { cn } from "../ui/utils";

type Props = {
  photos: GalleryPhoto[];
  /** Shown when the gallery is empty or every slide failed. */
  fallbackEmoji: string;
  /**
   * An image for an empty gallery — the satellite snapshot of the venue — so a
   * place nobody has photographed still opens on a picture of itself.
   */
  fallbackImageUrl?: string | null;
  title: string;
  loading?: boolean;
  onAddPhoto?: () => void;
  onDeletePhoto?: (photoId: string) => void;
  onReportPhoto?: (photoId: string) => void;
  /**
   * `hero` is the place panel's full-bleed banner, with its controls and credit
   * on the image; `inset` is a rounded feature image with them underneath.
   */
  variant?: "hero" | "inset";
  /**
   * Tapping the picture itself opens this — the venue's own page, from the map's panel.
   * The photo controls stay their own buttons above it, and a swipe is still a swipe.
   */
  onOpen?: () => void;
  /** The accessible name of that tap target. */
  openLabel?: string;
};

/**
 * Venue photo gallery.
 *
 * Two behaviours here are load-bearing rather than cosmetic:
 *
 *  - Only the active slide and its neighbours render a real <img>. Every Google
 *    slide is a billed Photo API call on a cold CDN, so eagerly mounting six
 *    would cost six fetches for someone who never swipes.
 *  - A slide whose image fails is REMOVED, not left broken. Google photo
 *    references go stale and the proxy then 404/502s; dropping the slide keeps
 *    the gallery honest instead of showing a torn-image icon.
 */
export function VenuePhotoCarousel({
  photos,
  fallbackEmoji,
  fallbackImageUrl = null,
  title,
  loading = false,
  onAddPhoto,
  onDeletePhoto,
  onReportPhoto,
  variant = "inset",
  onOpen,
  openLabel,
}: Props) {
  const [api, setApi] = useState<CarouselApi>();
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const hero = variant === "hero";

  // A new venue's gallery must not inherit the previous one's failures.
  useEffect(() => {
    setFailed(new Set());
    setActive(0);
  }, [photos.map((p) => p.key).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setFallbackFailed(false);
  }, [fallbackImageUrl]);

  useEffect(() => {
    if (!api) return;
    const onSelect = () => setActive(api.selectedScrollSnap());
    onSelect();
    api.on("select", onSelect);
    return () => {
      api.off("select", onSelect);
    };
  }, [api]);

  const visible = useMemo(() => photos.filter((p) => !failed.has(p.key)), [photos, failed]);

  const markFailed = (key: string) =>
    setFailed((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  const frame = hero
    ? // Full-bleed, tall enough to be a picture of the place rather than a strip.
      "relative h-[clamp(14rem,40vh,22rem)] w-full overflow-hidden bg-gradient-to-br from-emerald-900/40 via-slate-900 to-violet-900/30"
    : "relative aspect-[16/9] overflow-hidden rounded-xl bg-gradient-to-br from-emerald-900/40 via-slate-900 to-violet-900/30";

  // The hero's bottom fades into the panel, so the title below reads as part of it.
  const scrim = hero
    ? "absolute inset-0 bg-[linear-gradient(to_bottom,rgba(2,6,23,0.55),transparent_28%,transparent_55%,var(--background))]"
    : "absolute inset-0 bg-gradient-to-t from-background via-transparent to-transparent";

  // Rendered after the image and its scrim and before the controls, so the controls stay on top.
  const openTarget = onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={openLabel ?? `Open the page for ${title}`}
      title={openLabel ?? `Open the page for ${title}`}
      className="absolute inset-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60"
    />
  ) : null;

  if (visible.length === 0) {
    const showFallbackImage = Boolean(fallbackImageUrl) && !fallbackFailed;
    return (
      <div className={hero ? "" : "mx-4"}>
        <div className={frame}>
          {loading && !showFallbackImage ? (
            <div className="absolute inset-0 animate-pulse bg-white/5" />
          ) : showFallbackImage ? (
            <img
              src={fallbackImageUrl!}
              alt={`Satellite view of ${title}`}
              className="absolute inset-0 size-full object-cover"
              loading="eager"
              decoding="async"
              onError={() => setFallbackFailed(true)}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-5xl opacity-80" aria-hidden>
              {fallbackEmoji}
            </div>
          )}
          <div className={scrim} />
          {openTarget}
          {hero && onAddPhoto && !loading ? (
            <button
              type="button"
              onClick={onAddPhoto}
              className="absolute bottom-4 right-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-slate-950/70 px-4 text-sm font-medium text-slate-100 backdrop-blur-md transition-colors hover:bg-slate-900/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <Camera className="size-4 text-primary" aria-hidden />
              Add the first photo
            </button>
          ) : null}
        </div>
        {!hero && onAddPhoto && !loading ? (
          <button
            type="button"
            onClick={onAddPhoto}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-emerald-500/40 hover:bg-white/[0.06] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <Camera className="h-4 w-4 text-emerald-400" aria-hidden />
            Add the first photo
          </button>
        ) : null}
      </div>
    );
  }

  const current = visible[Math.min(active, visible.length - 1)];

  const credit = current ? (
    <p className={cn("min-w-0 text-[10px] leading-snug", hero ? "text-slate-300/90" : "text-slate-500")}>
      {current.caption ? <span className={hero ? "text-slate-200" : "text-slate-400"}>{current.caption} · </span> : null}
      {current.creditUrl ? (
        <a
          href={current.creditUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-dotted underline-offset-2 hover:text-slate-100"
        >
          {formatPhotoCredit(current)}
        </a>
      ) : (
        formatPhotoCredit(current)
      )}
    </p>
  ) : null;

  const controlClass = hero
    ? "rounded-full bg-slate-950/60 p-2 text-slate-200 backdrop-blur-md transition-colors hover:bg-slate-900/90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    : "rounded-full p-1.5 text-slate-400 transition-colors hover:bg-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40";

  const controls = (
    <div className="flex shrink-0 items-center gap-1">
      {current?.isMine && current.photoId && onDeletePhoto ? (
        <button
          type="button"
          onClick={() => onDeletePhoto(current.photoId!)}
          className={cn(controlClass, "hover:text-rose-300")}
          aria-label="Delete your photo"
          title="Delete your photo"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {/* Reporting only applies to member uploads — Google and Wikimedia have their own channels. */}
      {current?.source === "member" && !current.isMine && current.photoId && onReportPhoto ? (
        <button
          type="button"
          onClick={() => onReportPhoto(current.photoId!)}
          className={cn(controlClass, "hover:text-amber-300")}
          aria-label="Report this photo"
          title="Report this photo"
        >
          <Flag className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {onAddPhoto ? (
        <button
          type="button"
          onClick={onAddPhoto}
          className={cn(controlClass, "hover:text-emerald-300")}
          aria-label="Add a photo"
          title="Add a photo"
        >
          <Camera className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );

  const dots =
    visible.length > 1 ? (
      <div className={cn("flex items-center justify-center gap-1.5", hero ? "" : "mt-1.5")} aria-hidden>
        {visible.map((photo, i) => (
          <span
            key={photo.key}
            className={
              i === active
                ? "h-1.5 w-4 rounded-full bg-primary/90 transition-all"
                : "h-1.5 w-1.5 rounded-full bg-white/40 transition-all"
            }
          />
        ))}
      </div>
    ) : null;

  return (
    <div className={hero ? "relative" : "mx-4"}>
      <Carousel setApi={setApi} opts={{ loop: visible.length > 1 }} className="w-full">
        <CarouselContent className="-ml-0">
          {visible.map((photo, i) => (
            <CarouselItem key={photo.key} className="pl-0">
              <div className={frame}>
                {shouldLoadSlide(i, active) ? (
                  <img
                    src={photo.url}
                    alt={photo.caption?.trim() || `Photo of ${title}`}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading={i === 0 ? "eager" : "lazy"}
                    decoding="async"
                    // Drop the slide rather than render a broken image box.
                    onError={() => markFailed(photo.key)}
                  />
                ) : (
                  <div className="absolute inset-0 bg-white/[0.03]" />
                )}
                <div className={scrim} />
                {/* One tap target, on the slide in view — not one tab stop per slide. */}
                {i === active ? openTarget : null}
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>

        {visible.length > 1 ? (
          <>
            <CarouselPrevious className="left-2 h-8 w-8 border-white/20 bg-black/40 text-white hover:bg-black/60" />
            <CarouselNext className="right-2 h-8 w-8 border-white/20 bg-black/40 text-white hover:bg-black/60" />
          </>
        ) : null}
      </Carousel>

      {hero ? (
        <div className="pointer-events-none absolute inset-x-4 bottom-3 flex items-end justify-between gap-3">
          <div className="pointer-events-auto min-w-0 space-y-1.5">
            {dots}
            {credit}
          </div>
          <div className="pointer-events-auto">{controls}</div>
        </div>
      ) : (
        <>
          {dots}
          <div className="mt-1 flex items-start justify-between gap-2">
            {credit}
            {controls}
          </div>
        </>
      )}
    </div>
  );
}
