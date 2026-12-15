import { lazy, Suspense, type ReactNode } from "react";
import { ArrowLeft, MapPin } from "lucide-react";
import { cn } from "../ui/utils";
import { glassMessengerPage } from "../../styles/glass";
import { PageMapButton, PageMenuButton } from "../hud/PageHud";

// The rays are a WebGL canvas (ogl); load them after the page itself.
const LightRays = lazy(() => import("../feed/LightRays"));

/**
 * The frame of a DevEvent-style listing page — Popular Venues and Games near you.
 *
 * DevEvent's home is a glass navbar, then a hero with light rays, a big gradient
 * headline and a subheading, then the event grid. Same here, in FUN's tokens: a
 * sticky glass bar with Back and where you are, a hero that scrolls away, then
 * whatever the page lists.
 */
export function EventPageShell({
  title,
  subtitle,
  placeLabel,
  onBack,
  backLabel,
  backToMap = false,
  raysColor = "#96f8ff",
  toolbar,
  children,
}: {
  title: string;
  subtitle: ReactNode;
  /** "Arlington, Texas" — where the page is looking. */
  placeLabel: string | null;
  onBack: () => void;
  backLabel: string;
  /**
   * A top-level page (Nearby): its way back is the world, shown as the Map button — which opens
   * the map, wherever the page was opened from (`onBack` is not used then).
   */
  backToMap?: boolean;
  raysColor?: string;
  /** A row under the bar that stays with it (the sport filters). */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#050505] text-foreground">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className={cn("absolute inset-0 opacity-90", glassMessengerPage())} />
      </div>

      <header className="sticky top-0 z-50 border-b border-white/[0.05] bg-black/45 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          {backToMap ? (
            <PageMapButton label={backLabel} />
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-slate-100 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              aria-label={backLabel}
            >
              <ArrowLeft className="size-5" aria-hidden />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base font-bold text-white" aria-hidden>
              {title}
            </p>
            <p className="flex items-center gap-1.5 truncate font-mono text-xs tracking-tight text-slate-400">
              <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden />
              Near {placeLabel ?? "you"}
            </p>
          </div>
          <PageMenuButton />
        </div>
        {toolbar ? <div className="mx-auto max-w-6xl px-4 pb-3 sm:px-6">{toolbar}</div> : null}
      </header>

      <main className="relative">
      <section className="relative overflow-hidden" aria-labelledby="event-page-title">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="absolute inset-0 bg-[radial-gradient(70%_120%_at_50%_0%,rgba(0,242,254,0.14)_0%,rgba(5,5,5,0)_65%)]" />
          <Suspense fallback={null}>
            <LightRays
              raysOrigin="top-center"
              raysColor={raysColor}
              raysSpeed={0.5}
              lightSpread={0.9}
              rayLength={1.4}
              followMouse
              mouseInfluence={0.02}
              noiseAmount={0}
              distortion={0.01}
              className="opacity-70"
              // Same budget as the feed's header: a fraction of the pixels, 30 fps.
              maxDpr={0.5}
              maxFps={30}
            />
          </Suspense>
        </div>
        <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-12 text-center sm:px-6 sm:pt-16">
          <h1
            id="event-page-title"
            className="bg-gradient-to-b from-white via-white to-primary-tint bg-clip-text font-display text-4xl font-bold tracking-tight text-transparent sm:text-6xl">
            {title}
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm text-slate-300 sm:text-lg">{subtitle}</p>
        </div>
      </section>

      <div className="relative mx-auto w-full max-w-6xl px-4 pb-32 sm:px-6">{children}</div>
      </main>
    </div>
  );
}

/** A section of the grid: DevEvent's "Featured Events" heading, with an optional count and aside. */
export function EventGridSection({
  id,
  title,
  icon,
  count,
  aside,
  children,
}: {
  id: string;
  title: string;
  icon?: ReactNode;
  count?: number;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id} className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight text-white">
          {icon ? <span aria-hidden>{icon}</span> : null}
          {title}
        </h2>
        {count != null ? (
          <span className="font-mono text-sm tabular-nums text-slate-400">{count}</span>
        ) : null}
        {aside ? <span className="font-mono text-xs tracking-tight text-slate-400">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** DevEvent's `.events` grid: one, two, then three posters across. */
export const EVENT_GRID = "grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3";
