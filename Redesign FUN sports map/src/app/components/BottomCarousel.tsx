import React from "react";
import { motion } from "motion/react";
import { Flame, MapPin, ChevronRight, Clock } from "lucide-react";
import { format } from "date-fns";
import { cn } from "./ui/utils";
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
  /** The bottom HUD row, rendered under the Live Now strip. */
  hud?: React.ReactNode;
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
  hud,
}: BottomCarouselProps) => {
  void mapMinuteEpoch;
  const liveNowMs = Date.now();
  return (
    <div className="absolute bottom-0 left-0 right-0 z-40 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-12 bg-gradient-to-t from-background via-background/80 to-transparent pointer-events-none flex flex-col justify-end">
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

      {/* The HUD row — player badge, Orb, Nearby tracker — sits under the strip. */}
      {hud ? <div className="mt-3 px-4">{hud}</div> : null}
    </div>
  );
};
