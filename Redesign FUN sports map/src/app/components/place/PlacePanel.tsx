import React, { useCallback, useRef, useState, type ReactNode } from "react";
import { motion, useDragControls, useReducedMotion, type PanInfo } from "motion/react";
import { ArrowLeft, ChevronDown, X } from "lucide-react";
import { useModalA11y } from "../../../hooks/useModalA11y";
import { useHistoryBackClose } from "../../../hooks/useHistoryBackClose";
import { useIsNarrowViewport } from "../../../hooks/useIsNarrowViewport";
import { PLACE_PANEL_FRACTION, PLACE_PANEL_MIN_WIDTH_PX } from "../../map/mapConfig";
import { cn } from "../ui/utils";

/**
 * The place panel: what a venue, a game or a pressed-and-held spot opens into.
 *
 * Modelled on Google Maps' place page. On a phone it takes the whole screen —
 * sliding up from the bottom, closed by the chevron, a swipe down on its top bar,
 * Escape or the Back button. On a wider screen it fades in from the left over
 * half the window and the map stays live beside it, so the selection is still in
 * view (the camera puts it in the middle of the visible half — see
 * `placePanelCamera.ts`, which reads the same width constants as this).
 *
 * It is a shell: the venue, game and create-game panels supply the hero, the
 * body, an optional side column (shown when the panel itself is wide — container
 * queries, not the window) and an optional sticky footer.
 *
 * Mount it inside `AnimatePresence` so it can animate out.
 */

const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1];
const EASE_IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];

/** Swipe this far down (or flick this fast) on the top bar and a phone's panel closes. */
const SWIPE_CLOSE_PX = 120;
const SWIPE_CLOSE_VELOCITY = 600;

export type PlacePanelProps = {
  onClose: () => void;
  /** The accessible name, and the title the top bar shows once the hero has scrolled away. */
  title: string;
  /** A back arrow before the close button — "back to the venue" from a game or the create form. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * Round buttons on the right of the top bar (share, save). Use `PanelBarButton`;
   * pass a function to style them for floating over the hero (`onImage`).
   */
  barActions?: ReactNode | ((ctx: { onImage: boolean }) => ReactNode);
  /** Full-bleed media at the very top; the top bar floats over it until you scroll. */
  hero?: ReactNode;
  children: ReactNode;
  /**
   * A side column for a wide panel (≥ 42rem): the CTA card, a preview. Narrower
   * panels never show it, so anything in it must also be reachable from the body
   * or the footer.
   */
  aside?: ReactNode;
  /** Sticky bottom bar — the main action, always in reach of a thumb. */
  footer?: ReactNode;
  /** Hide the footer where the aside is showing (the aside carries the same action). */
  footerHiddenWithAside?: boolean;
  /** For tests and the camera: which panel this is. */
  kind: "venue" | "game" | "create";
  /**
   * `overlay` (default) is the panel over the map. `page` is the same content as a page of
   * its own — the venue page at `/venues/…`: in the normal flow, centred, no slide or swipe,
   * no focus trap, and a single back arrow that calls `onClose` (the page's "go back").
   */
  layout?: "overlay" | "page";
};

export function PlacePanel({
  onClose,
  title,
  onBack,
  backLabel = "Back",
  barActions,
  hero,
  children,
  aside,
  footer,
  footerHiddenWithAside = true,
  kind,
  layout = "overlay",
}: PlacePanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const narrow = useIsNarrowViewport();
  const reduceMotion = useReducedMotion();
  const dragControls = useDragControls();
  const [scrolled, setScrolled] = useState(false);
  const page = layout === "page";

  // A phone's panel is a modal page: trap focus. A desktop panel sits beside a
  // live map: move focus in on open and out on close, but let Tab leave. A real
  // page is neither — the router owns Back, and nothing sits behind it.
  useModalA11y(panelRef, !page, onClose, { trapFocus: narrow });
  useHistoryBackClose(narrow && !page, onClose);

  const heroThreshold = hero ? 160 : 4;
  const onScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      setScrolled(e.currentTarget.scrollTop > heroThreshold);
    },
    [heroThreshold],
  );

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > SWIPE_CLOSE_PX || info.velocity.y > SWIPE_CLOSE_VELOCITY) onClose();
  };

  const motionProps = page
    ? {}
    : reduceMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1, transition: { duration: 0.15 } },
        exit: { opacity: 0, transition: { duration: 0.12 } },
      }
    : narrow
      ? {
          initial: { y: "100%" },
          animate: { y: 0, transition: { duration: 0.38, ease: EASE_OUT } },
          exit: { y: "100%", transition: { duration: 0.26, ease: EASE_IN_OUT } },
        }
      : {
          initial: { opacity: 0, x: -32 },
          animate: { opacity: 1, x: 0, transition: { duration: 0.38, ease: EASE_OUT } },
          exit: { opacity: 0, x: -32, transition: { duration: 0.22, ease: EASE_IN_OUT } },
        };

  // The bar is see-through over a hero and solid once it has scrolled away, or
  // from the start when there is no hero to float over.
  const solidBar = scrolled || !hero;
  const swipeable = narrow && !reduceMotion && !page;
  // A page is the document's main landmark — a real <main>, so the header inside it
  // is not read as a second page banner.
  const Root = page ? motion.main : motion.div;

  return (
    <Root
      // Either element: the ref is only ever read as an HTMLElement.
      ref={panelRef as React.RefObject<HTMLDivElement>}
      role={page ? undefined : "dialog"}
      aria-modal={!page && narrow ? true : undefined}
      aria-label={title}
      tabIndex={-1}
      data-place-panel={kind}
      data-layout={layout}
      {...motionProps}
      drag={swipeable ? "y" : false}
      dragListener={false}
      dragControls={dragControls}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0, bottom: 0.9 }}
      onDragEnd={onDragEnd}
      className={cn(
        "@container flex flex-col overflow-hidden text-slate-100 outline-none",
        page
          ? // A page: the whole height, centred and capped on a wide screen.
            "relative mx-auto h-[100dvh] w-full max-w-5xl bg-background md:border-x md:border-[var(--outline-ghost)]"
          : [
              "fixed z-[70]",
              // Phone: the whole screen, solid.
              "inset-0 h-[100dvh] bg-background",
              // Wider: the left part of the window, glass, the map live beside it.
              "md:inset-y-0 md:left-0 md:right-auto md:h-full md:border-r md:border-[var(--outline-ghost)]",
              "md:bg-[rgba(10,15,28,0.93)] md:shadow-[24px_0_60px_rgba(0,0,0,0.45)] md:backdrop-blur-[24px]",
            ],
      )}
      style={narrow || page ? undefined : { width: `max(${PLACE_PANEL_MIN_WIDTH_PX}px, ${PLACE_PANEL_FRACTION * 100}vw)` }}
    >
      {/* Top bar. Floats over the hero; becomes solid once the hero scrolls away. */}
      <div
        className={cn(
          "absolute inset-x-0 top-0 z-20 pt-[env(safe-area-inset-top)] transition-colors duration-200",
          solidBar ? "bg-background/95 shadow-[0_1px_0_rgba(150,248,255,0.08)] backdrop-blur-xl" : "bg-transparent",
        )}
        onPointerDown={(e) => {
          // Swipe down from the bar (not from its buttons) to close a phone's panel.
          if (!swipeable) return;
          if ((e.target as Element).closest("button, a, input")) return;
          dragControls.start(e);
        }}
        style={swipeable ? { touchAction: "none" } : undefined}
      >
        {swipeable ? (
          <span className="absolute left-1/2 top-[calc(0.375rem+env(safe-area-inset-top))] h-1 w-10 -translate-x-1/2 rounded-full bg-white/30" aria-hidden />
        ) : null}
        <div className="flex h-14 items-center gap-2 px-3">
          {page ? (
            <PanelBarButton label={backLabel} onClick={onClose} onImage={!solidBar}>
              <ArrowLeft className="size-5" aria-hidden />
            </PanelBarButton>
          ) : (
            <>
              {onBack ? (
                <PanelBarButton label={backLabel} onClick={onBack} onImage={!solidBar}>
                  <ArrowLeft className="size-5" aria-hidden />
                </PanelBarButton>
              ) : null}
              <PanelBarButton label="Close" onClick={onClose} onImage={!solidBar}>
                {narrow ? <ChevronDown className="size-5" aria-hidden /> : <X className="size-5" aria-hidden />}
              </PanelBarButton>
            </>
          )}
          <p
            className={cn(
              "min-w-0 flex-1 truncate font-display text-base font-semibold text-white transition-opacity duration-200",
              solidBar ? "opacity-100" : "opacity-0",
            )}
            aria-hidden={!solidBar}
          >
            {title}
          </p>
          {barActions ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {typeof barActions === "function" ? barActions({ onImage: !solidBar }) : barActions}
            </div>
          ) : null}
        </div>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-hide",
          !hero && "pt-[calc(3.5rem+env(safe-area-inset-top))]",
        )}
        onScroll={onScroll}
      >
        {hero}
        <div
          className={cn(
            "px-4 pb-8 @md:px-6",
            aside && "@2xl:grid @2xl:grid-cols-[minmax(0,1fr)_17rem] @2xl:items-start @2xl:gap-8",
          )}
        >
          <div className="min-w-0">{children}</div>
          {aside ? (
            <aside className="hidden @2xl:sticky @2xl:top-20 @2xl:mt-5 @2xl:block">{aside}</aside>
          ) : null}
        </div>
      </div>

      {footer ? (
        <div
          className={cn(
            "shrink-0 border-t border-white/[0.06] bg-background/95 px-4 pt-3 backdrop-blur-xl",
            "pb-[max(0.75rem,env(safe-area-inset-bottom))] @md:px-6",
            aside && footerHiddenWithAside && "@2xl:hidden",
          )}
        >
          {footer}
        </div>
      ) : null}
    </Root>
  );
}

/**
 * A round button in the panel's top bar. Dark glass while it floats over the
 * hero image, quieter once the bar is solid.
 */
export function PanelBarButton({
  label,
  onClick,
  children,
  onImage = false,
  pressed,
  className,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  onImage?: boolean;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        onImage
          ? "bg-slate-950/70 text-slate-100 backdrop-blur-md hover:bg-slate-900/90"
          : "bg-surface-2 text-slate-200 hover:bg-surface-3 hover:text-white",
        className,
      )}
    >
      {children}
    </button>
  );
}
