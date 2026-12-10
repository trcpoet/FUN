import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  Flame,
  MapPin,
  ChevronRight,
  Settings,
  Clock,
  ShoppingBag,
  Dumbbell,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { cn } from "./ui/utils";
import { useNavigate } from "react-router";
import { useShopCartCount } from "../../hooks/useShopCart";
import { prefetchChunk } from "../../lib/staleChunk";
import type { GameRow } from "../../lib/supabase";
import {
  formatLiveStripCardSummary,
  getLiveStripBadgeTone,
  type LiveStripBadgeTone,
} from "../../lib/mapGameTimer";

function formatDistance(km: number): string {
  const mi = km * 0.621371;
  if (mi < 0.1) return "Nearby";
  return `${mi.toFixed(1)} mi away`;
}

/**
 * The pillars, around the Map button: Shop, Workouts, Settings. Feed, alerts and chat
 * live in the map's top controls, so they are not repeated here.
 */
const NAV_ITEMS = [
  { id: "map", label: "Map", Icon: MapPin, active: true },
  { id: "shop", label: "Shop", Icon: ShoppingBag, active: false },
  { id: "workouts", label: "Workouts", Icon: Dumbbell, active: false },
  { id: "settings", label: "Settings", Icon: Settings, active: false },
];

export type BottomCarouselProps = {
  games: GameRow[];
  selectedGame: GameRow | null;
  onSelectGame: (game: GameRow | null) => void;
  /** Fly to the game on the map and open the join modal (does not join). */
  onOpenGame: (game: GameRow) => void;
  joinedGameIds: Set<string>;
  /** Used to show Host vs In on cards (hosts are in game_participants but aren’t “guest joins”). */
  currentUserId?: string | null;
  liveNowOpen?: boolean;
  /** Bumps when the clock minute changes so “Starts in X min” stays fresh. */
  mapMinuteEpoch?: number;
  /** Warm the shop (chunk + storefront data) when the pointer reaches its item. */
  onShopPrefetch?: () => Promise<unknown>;
};

const BADGE_TONE_CLASS: Record<LiveStripBadgeTone, string> = {
  live: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  soon: "bg-amber-500/20 text-amber-200 border-amber-500/35",
  calm: "bg-cyan-950/40 text-cyan-200/95 border-cyan-500/25",
};

export const BottomCarousel = ({
  games,
  selectedGame,
  onSelectGame,
  onOpenGame,
  joinedGameIds,
  currentUserId = null,
  liveNowOpen = false,
  mapMinuteEpoch = 0,
  onShopPrefetch,
}: BottomCarouselProps) => {
  void mapMinuteEpoch;
  const liveNowMs = Date.now();
  const navigate = useNavigate();
  const bagCount = useShopCartCount();
  const [radialMenuOpen, setRadialMenuOpen] = useState(false);
  const radialRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useReducedMotion();

  // Dismiss without capturing input. A full-screen backdrop would swallow every
  // pointer gesture and freeze the map underneath; listening on the document
  // instead lets the same drag both close the menu and pan the map.
  useEffect(() => {
    if (!radialMenuOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      if (radialRef.current?.contains(e.target as Node)) return;
      setRadialMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setRadialMenuOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [radialMenuOpen]);

  const handleNav = (id: string) => {
    setRadialMenuOpen(false);
    if (id === "workouts") {
      // The tracker's page is the next pillar; until it exists, say so rather than
      // open an empty screen.
      toast("Workout tracker is coming soon", {
        id: "workouts-soon",
        description: "Log workouts, track your PRs and see your training week — right next to the map.",
      });
      return;
    }
    if (id === "settings") {
      navigate("/profile?settings=1");
      return;
    }
    if (id === "shop") {
      navigate("/shop");
      return;
    }
  };

  return (
    <div className="absolute bottom-0 left-0 right-0 z-40 pb-6 pt-12 bg-gradient-to-t from-background via-background/80 to-transparent pointer-events-none flex flex-col justify-end">
      {/* Live Now carousel: only when Live Now button is pressed */}
      {liveNowOpen && (
        <>
          <div className="flex justify-center mb-4 pointer-events-auto">
            <div
              className="w-12 h-1.5 rounded-full bg-slate-700 cursor-grab active:cursor-grabbing hover:bg-slate-600 transition-colors"
              role="presentation"
              aria-hidden
            />
          </div>

          {games.length === 0 ? (
            <div className="pointer-events-auto mx-4 mb-4 rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-center text-sm text-slate-400">
              No games live or starting in the next 3 hours here. Turn off Live to see the full map, or widen filters.
            </div>
          ) : null}

          <div
            className="flex gap-4 overflow-x-auto px-4 pb-4 snap-x snap-mandatory hide-scrollbars pointer-events-auto"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
          >
        {games.map((game, idx) => {
          const isSelected = selectedGame?.id === game.id;
          const isJoined = joinedGameIds.has(game.id);
          const isHost = Boolean(currentUserId) && game.created_by === currentUserId;
          const summary = formatLiveStripCardSummary(game, liveNowMs);
          const tone = getLiveStripBadgeTone(game, liveNowMs);
          return (
            <motion.div
              key={game.id}
              initial={{ y: 50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{
                delay: idx * 0.05,
                type: "spring",
                stiffness: 200,
                damping: 20,
              }}
              onClick={() => onSelectGame(game)}
              className={cn(
                "relative min-w-[280px] w-[85vw] max-w-[340px] h-[160px] rounded-3xl overflow-hidden shadow-[0_10px_40px_-10px_rgba(0,0,0,0.5)] snap-center shrink-0 border flex flex-col justify-end bg-slate-900 cursor-pointer",
                isSelected
                  ? "border-orange-500/70 ring-2 ring-orange-500/30"
                  : "border-slate-700/50"
              )}
            >
              <div className="absolute inset-0 bg-slate-800 z-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-slate-700 via-slate-800 to-slate-900" />

              <div className="relative z-20 p-3 w-full">
                <div className="flex justify-between items-start mb-1.5 gap-2">
                  <span
                    className={cn(
                      "max-w-[min(100%,14rem)] px-2 py-0.5 text-[10px] font-semibold rounded-full flex items-center gap-1 backdrop-blur-md shadow-lg border",
                      BADGE_TONE_CLASS[tone]
                    )}
                  >
                    {tone === "live" ? (
                      <Flame className="w-2.5 h-2.5 shrink-0" aria-hidden />
                    ) : (
                      <Clock className="w-2.5 h-2.5 shrink-0 opacity-90" aria-hidden />
                    )}
                    <span className="min-w-0 truncate leading-snug">{summary}</span>
                  </span>
                  <span className="text-[11px] font-medium text-slate-300 flex items-center gap-1 bg-slate-900/60 backdrop-blur-md px-2 py-0.5 rounded-full border border-slate-700/50">
                    <MapPin className="w-2.5 h-2.5 text-slate-400" />
                    {formatDistance(game.distance_km)}
                  </span>
                </div>

                <h3 className="text-[15px] font-black text-white mb-0.5 leading-tight tracking-tight drop-shadow-md">
                  {game.title}
                </h3>
                {game.description?.trim() ? (
                  <p className="text-[11px] text-slate-300 leading-snug mb-1 line-clamp-2 drop-shadow-md">
                    {game.description.trim()}
                  </p>
                ) : null}
                <p className="text-[13px] text-slate-300 font-medium mb-1 drop-shadow-md">{game.sport}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300 mb-2">
                  <span className="flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5 shrink-0" />
                    {game.starts_at
                      ? format(new Date(game.starts_at), "MMM d, h:mm a")
                      : "Soon"}
                  </span>
                  <span className="flex items-center gap-1">
                    <MapPin className="w-2.5 h-2.5" />
                    {game.location_label?.trim()
                      ? game.location_label
                      : `${game.lat.toFixed(2)}°, ${game.lng.toFixed(2)}°`}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center -space-x-2 drop-shadow-lg">
                    <div className="w-8 h-8 rounded-full border-2 border-slate-900 bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-300">
                      ?
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenGame(game);
                    }}
                    className={cn(
                      "flex items-center justify-center w-9 h-9 rounded-full shadow-lg transition-transform hover:scale-105 active:scale-95 z-30",
                      isJoined
                        ? isHost
                          ? "bg-amber-600/30 text-amber-200 border border-amber-500/40 cursor-pointer"
                          : "bg-slate-600 text-slate-200 cursor-pointer"
                        : "bg-orange-500 text-slate-950 shadow-orange-500/30"
                    )}
                  >
                    {isJoined ? (
                      <span className="text-[10px] font-bold leading-tight text-center px-0.5">
                        {isHost ? "Host" : "In"}
                      </span>
                    ) : (
                      <ChevronRight className="w-4 h-4" strokeWidth={3} />
                    )}
                  </button>
                </div>
              </div>

              <div className="absolute bottom-0 left-0 h-1 w-full blur-[2px] opacity-70 z-30 bg-orange-500" />
            </motion.div>
          );
        })}

          </div>
        </>
      )}

      {/* Circular nav, on every screen size — the center Map button fans the pillars out
          above it. pointer-events stay off the full-width row and the 112px cluster box —
          only the actual controls take input, so the map is draggable right up to the
          edge of each button. */}
      <div className="flex justify-center mt-4 mb-4 pointer-events-none relative z-[50]">
          <div className="pointer-events-none relative w-28 h-28" ref={radialRef}>
            {/* Legibility scrim behind the cluster only — never intercepts pointers,
                so the map keeps every pan/pinch gesture while the menu is open. */}
            <AnimatePresence>
              {radialMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-36 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{
                    background:
                      "radial-gradient(circle, rgba(10,15,28,0.72) 0%, rgba(10,15,28,0.45) 45%, transparent 70%)",
                  }}
                  aria-hidden
                />
              )}
            </AnimatePresence>

            {/* Center = Map (active); press to open/close radial menu */}
            <motion.button
              type="button"
              className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-slate-800/95 border-2 border-emerald-500/50 shadow-xl flex items-center justify-center text-emerald-400 hover:border-emerald-500 transition-colors z-10"
              aria-label={radialMenuOpen ? "Close menu" : "Map"}
              aria-haspopup="menu"
              aria-expanded={radialMenuOpen}
              onClick={() => setRadialMenuOpen((v) => !v)}
              whileTap={{ scale: 0.95 }}
            >
              <MapPin className="w-6 h-6 drop-shadow-[0_0_6px_rgba(16,185,129,0.6)]" />
            </motion.button>

            {/* Satellite items: hidden until center is pressed; wrapper handles position so motion doesn't override translate */}
            <div
              className="pointer-events-none absolute inset-0"
              role="menu"
              aria-label="Navigation"
              aria-hidden={!radialMenuOpen}
            >
            <AnimatePresence>
              {radialMenuOpen &&
                NAV_ITEMS.filter((i) => i.id !== "map").map(({ id, label, Icon }, i, satellites) => {
                  // A fan over the top of the button — it sits at the bottom of the screen,
                  // so nothing should open downward. Up to four items share a 120–160° arc;
                  // at r=64 each 44px item clears the 56px Map button by 14px and its
                  // neighbour by 20px, so a thumb can't catch two at once.
                  const spread = satellites.length <= 3 ? 120 : 160;
                  const angle =
                    satellites.length === 1 ? -90 : -90 - spread / 2 + (i * spread) / (satellites.length - 1);
                  const r = 64;
                  const isShop = id === "shop";
                  const itemLabel = isShop && bagCount > 0 ? `${label}, ${bagCount} in your bag` : label;
                  const x = Math.cos((angle * Math.PI) / 180) * r;
                  const y = Math.sin((angle * Math.PI) / 180) * r;
                  return (
                    <div
                      key={id}
                      className="pointer-events-auto absolute w-11 h-11 flex items-center justify-center z-10"
                      role="none"
                      style={{
                        left: `calc(50% + ${x}px)`,
                        top: `calc(50% + ${y}px)`,
                        transform: "translate(-50%, -50%)",
                      }}
                    >
                      <motion.button
                        type="button"
                        role="menuitem"
                        initial={reduceMotion ? false : { scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={reduceMotion ? { opacity: 0 } : { scale: 0, opacity: 0 }}
                        transition={
                          reduceMotion
                            ? { duration: 0.12 }
                            : {
                                type: "spring",
                                stiffness: 400,
                                damping: 24,
                                delay: 0.03 * i,
                              }
                        }
                        className="relative w-11 h-11 rounded-full bg-slate-800/95 border border-slate-600 shadow-lg flex items-center justify-center text-slate-300 hover:text-emerald-400 hover:border-emerald-500/50 transition-colors"
                        title={label}
                        aria-label={itemLabel}
                        onPointerEnter={isShop && onShopPrefetch ? () => prefetchChunk(onShopPrefetch) : undefined}
                        onClick={() => handleNav(id)}
                      >
                        <Icon className="w-5 h-5" aria-hidden />
                        {isShop && bagCount > 0 ? (
                          <span
                            aria-hidden
                            className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-bold text-primary-foreground"
                          >
                            {bagCount > 9 ? "9+" : bagCount}
                          </span>
                        ) : null}
                      </motion.button>
                    </div>
                  );
                })}
            </AnimatePresence>
            </div>
          </div>
      </div>
    </div>
  );
};
