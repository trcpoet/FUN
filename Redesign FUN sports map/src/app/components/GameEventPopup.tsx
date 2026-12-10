import React, { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Link, useNavigate } from "react-router";
import type { GameRow } from "../../lib/supabase";
import { cn } from "./ui/utils";
import { format } from "date-fns";
import { ArrowLeft, ChevronRight, Clock, Info, Navigation, Share2, ShoppingBag, X } from "lucide-react";
import { sportEmojiFor } from "../../lib/sportDisplay";
import { glassMessengerPanel } from "../styles/glass";
import { useRouteDirections } from "../../hooks/useRouteDirections";
import type { NavigateToOptions } from "../../lib/directions";
import { directionsHref } from "../lib/venueInfoHelpers";
import { GoogleMapsLinkButton } from "./GoogleMapsLinkButton";
import { GameActionBar } from "./game/GameActionBar";
import { GameDetailsView } from "./game/GameDetailsView";
import { GameHeadline } from "./game/GameHeadline";
import { GameStatusChip } from "./game/GameStatusChip";
import { HostRow } from "./game/HostRow";
import { SpotsBar } from "./game/SpotsBar";
import { gameViewerRole } from "../lib/gameViewerRole";
import { GAME_POPUP_ANCHOR_TRANSFORM } from "../map/mapConfig";
import { useSharedNow } from "../../hooks/useSharedNow";
import { getSportDef } from "../../lib/sportsCatalog";
import { shopBrowsePath } from "../../lib/shop/filters";

const SPORT_GRADIENT: Record<string, string> = {
  soccer:     'from-emerald-600 to-green-800',
  football:   'from-amber-600 to-orange-800',
  basketball: 'from-orange-500 to-red-700',
  tennis:     'from-yellow-500 to-lime-700',
  volleyball: 'from-blue-500 to-indigo-700',
  baseball:   'from-red-500 to-rose-800',
  hockey:     'from-sky-500 to-blue-800',
  cricket:    'from-teal-500 to-cyan-800',
  rugby:      'from-purple-600 to-violet-800',
  golf:       'from-lime-600 to-green-700',
};

function sportGradient(sport: string): string {
  return SPORT_GRADIENT[sport.toLowerCase()] ?? 'from-slate-600 to-slate-800';
}

function formatCoords(lat: number, lng: number): string {
  const latStr = Math.abs(lat).toFixed(2) + (lat >= 0 ? "°N" : "°S");
  const lngStr = Math.abs(lng).toFixed(2) + (lng >= 0 ? "°E" : "°W");
  return `${latStr}, ${lngStr}`;
}

type GameEventPopupProps = {
  game: GameRow;
  point?: { x: number; y: number };
  onClose: () => void;
  onJoin?: (game: GameRow) => void;
  onLeave?: (game: GameRow) => void;
  onOpenMessages?: (game: GameRow) => void;
  joined?: boolean;
  /** You created this game (host row in game_participants). Hide misleading "Unjoin" — you're organizing, not a guest who joined. */
  isHost?: boolean;
  /** Current user is on the waitlist as a substitute (joined when full). */
  isSubstitute?: boolean;
  /** Host-only: delete game for everyone. Return true when the row was removed. */
  onDeleteHostedGame?: (game: GameRow) => Promise<boolean>;
  /** Host-only: start the game (sets status=live). */
  onStartHostedGame?: (game: GameRow) => Promise<void> | void;
  /** Host-only: end the game (live -> completed; before live -> delete). */
  onEndHostedGame?: (game: GameRow) => Promise<void> | void;
  /** Signed out: the card still says what, where, when and how full — never who. */
  isGuest?: boolean;
  /** Guest tapped something that needs an account. */
  onRequestSignIn?: () => void;
  /** Viewer location for distance / directions (browser geolocation). */
  viewerCoords?: { lat: number; lng: number } | null;
  /** Draw Mapbox walking route on the map. */
  onNavigateTo?: (dest: { lat: number; lng: number }, opts?: NavigateToOptions) => void;
};

export function GameEventPopup({
  game,
  onClose,
  onJoin,
  onLeave,
  onOpenMessages,
  joined,
  isHost,
  isSubstitute = false,
  onDeleteHostedGame,
  onStartHostedGame,
  onEndHostedGame,
  isGuest = false,
  onRequestSignIn,
  viewerCoords = null,
  onNavigateTo,
}: GameEventPopupProps) {
  const [optimisticLive, setOptimisticLive] = useState(false);
  // Two views in one card: "actions" is what you do, "details" is what it is. Same pattern
  // (and the same reason) as the venue modal's ℹ️.
  const [view, setView] = useState<"actions" | "details">("actions");
  const reduceMotion = useReducedMotion();
  const navigate = useNavigate();
  const hasCoords = typeof game.lat === "number" && typeof game.lng === "number";
  /**
   * The clock was frozen: two inline `Date.now()` calls that were only ever
   * re-read when something else re-rendered the card, so a countdown never
   * counted. One shared second-tick drives the headline, the status chip and
   * the role gates together, and `useSharedNow` keeps it to one interval for
   * the whole app rather than one per popup.
   */
  const nowMs = useSharedNow(1000);

  // Membership belongs to the caller — it reads `game_participants` — so feed those props
  // straight in rather than letting the role helper fall back to `created_by`.
  const role = useMemo(
    () =>
      gameViewerRole(game, {
        currentUserId: null,
        joinedGameIds: joined ? new Set([game.id]) : new Set<string>(),
        hostGameIds: isHost ? new Set([game.id]) : new Set<string>(),
        substituteGameIds: isSubstitute ? new Set([game.id]) : new Set<string>(),
        nowMs,
      }),
    [game, joined, isHost, isSubstitute, nowMs],
  );
  const liveNow = role.isLive || optimisticLive;

  // Memoized, not inline: a fresh object here churns every consumer below it.
  const dest = useMemo(
    () => (hasCoords ? { lat: game.lat, lng: game.lng } : null),
    [hasCoords, game.lat, game.lng]
  );
  const {
    summary: walkSummary,
    loading: walkLoading,
    result: walkResult,
  } = useRouteDirections({
    from: viewerCoords,
    to: dest,
    enabled: hasCoords && Boolean(viewerCoords),
  });

  const mapsHref = useMemo(() => {
    if (!dest) return null;
    return directionsHref(dest, viewerCoords);
  }, [dest, viewerCoords]);

  const handleShowRoute = () => {
    if (!dest) return;
    // Hand over the route this popup already fetched for its ETA label — no second network call.
    onNavigateTo?.(dest, { result: walkResult, label: game.title || "Pickup game" });
  };

  const handleShare = async () => {
    const titleLine = game.title || "Pickup game";
    const whenLine = game.starts_at ? format(new Date(game.starts_at), "MMM d, h:mm a") : "Time on app";
    const coordsLine = hasCoords ? `📍 ${formatCoords(game.lat, game.lng)}` : "";
    const urlLine = mapsHref ?? "";
    const text = [titleLine, `${game.sport} · ${whenLine}`, coordsLine, urlLine].filter(Boolean).join("\n");

    const shareData: ShareData = { title: titleLine, text, url: urlLine || undefined };
    const canNativeShare =
      typeof navigator.share === "function" &&
      (!navigator.canShare || navigator.canShare(shareData));

    if (canNativeShare) {
      try {
        await navigator.share(shareData);
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy this game link:", urlLine || text);
    }
  };

  const gradient = sportGradient(game.sport);

  return (
    <div
      className={glassMessengerPanel(
        "absolute z-[1000] w-[min(20rem,calc(100vw-2rem))] max-w-[20rem] rounded-2xl overflow-hidden"
      )}
      style={{ transform: GAME_POPUP_ANCHOR_TRANSFORM }}
    >
      {/* Gradient header */}
      <div className={cn("relative bg-gradient-to-br px-4 pt-4 pb-3", gradient)}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white/70 uppercase tracking-wider mb-0.5">
              {sportEmojiFor(game.sport)} {game.sport}
              {liveNow && (
                <span className="ml-2 inline-flex items-center gap-1 text-orange-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
                  Live
                </span>
              )}
            </p>
            <p className="font-bold text-white text-base leading-snug truncate">
              {game.title || "Pickup game"}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setView((v) => (v === "details" ? "actions" : "details"))}
              className="inline-flex size-7 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              aria-label={view === "details" ? "Back to game actions" : "Game details"}
              title={view === "details" ? "Back" : "Details"}
            >
              {view === "details" ? (
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Info className="h-3.5 w-3.5" aria-hidden />
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex size-7 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              aria-label="Share game"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex size-7 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        </div>

        {/* Distance / ETA row — Mapbox walking time. Actions only: the details view is about
            the game itself, and the row is the tallest thing in the header. */}
        {view === "actions" && hasCoords && mapsHref ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/20 px-3 py-2">
            {onNavigateTo && viewerCoords ? (
              <button
                type="button"
                onClick={handleShowRoute}
                className="flex min-w-0 flex-1 items-center gap-3 text-left hover:bg-black/10 rounded-lg -mx-1 px-1 py-0.5 transition-colors"
                aria-label={walkSummary ? `Show route — ${walkSummary}` : "Show route"}
              >
                <Navigation className="h-4 w-4 text-white/80 shrink-0" aria-hidden />
                {walkLoading ? (
                  <span className="text-sm text-white/80">Calculating walk…</span>
                ) : walkSummary ? (
                  <span className="text-sm font-bold text-white tabular-nums">{walkSummary}</span>
                ) : (
                  <span className="text-sm text-white/80">Show route</span>
                )}
              </button>
            ) : (
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-w-0 flex-1 items-center gap-3"
                aria-label="Open in Maps"
              >
                <Navigation className="h-4 w-4 text-white/80 shrink-0" aria-hidden />
                <span className="text-sm text-white/80">Open in Maps</span>
              </a>
            )}
            {onNavigateTo && viewerCoords ? (
              <GoogleMapsLinkButton href={mapsHref} />
            ) : null}
          </div>
        ) : null}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {view === "details" ? (
          <motion.div
            key="details"
            initial={reduceMotion ? false : { opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: -12 }}
            transition={{ duration: 0.16 }}
          >
            <GameDetailsView
              game={game}
              nowMs={nowMs}
              isGuest={isGuest}
              onRequestSignIn={onRequestSignIn}
            />
          </motion.div>
        ) : (
          <motion.div
            key="actions"
            initial={reduceMotion ? false : { opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 12 }}
            transition={{ duration: 0.16 }}
            className="px-4 py-3 space-y-3"
          >
            {/*
              When it starts is the one fact that decides whether you can go, so
              it leads and it is the loudest thing here. It used to be an
              absolute date ("Oct 4, 7:00 PM") in the same `text-xs text-slate-400`
              as everything else, next to spots rendered as the string "1 / 4".
            */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <GameHeadline game={game} nowMs={nowMs} />
                {game.starts_at ? (
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Clock className="size-3 shrink-0" aria-hidden />
                    {format(new Date(game.starts_at), "EEE, MMM d · h:mm a")}
                  </p>
                ) : null}
              </div>
              <GameStatusChip game={game} nowMs={nowMs} className="mt-0.5" />
            </div>

            <SpotsBar game={game} />

            {/* Null for a guest, because the guest wrapper nulls the column. */}
            <HostRow game={game} onOpenProfile={(id) => navigate(`/athlete/${id}`)} />

            {/* Description */}
            {game.description?.trim() ? (
              <p className="text-slate-400 text-xs leading-snug line-clamp-2">
                {game.description.trim()}
              </p>
            ) : null}

            {/* Action buttons */}
            <GameActionBar
              game={game}
              role={role}
              density="full"
              onJoin={onJoin}
              onLeave={onLeave}
              onChat={
                onOpenMessages
                  ? (g) => {
                      onOpenMessages(g);
                      onClose();
                    }
                  : undefined
              }
              onStart={onStartHostedGame}
              onEnd={onEndHostedGame}
              onDelete={onDeleteHostedGame}
              onDeleted={onClose}
              onStarted={() => setOptimisticLive(true)}
            />

            {/* Play → Shop: the gear for this game's sport. Popular sports only — those
                are the ones the shop stocks, so the link never opens an empty shelf. */}
            {game.sport && getSportDef(game.sport)?.popular ? (
              <Link
                to={shopBrowsePath({ sport: getSportDef(game.sport)!.id })}
                className="flex min-h-11 items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs text-slate-300 transition-colors hover:border-primary/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <span className="inline-flex items-center gap-2">
                  <ShoppingBag className="size-4 text-primary" aria-hidden />
                  Gear for {getSportDef(game.sport)!.id.toLowerCase()}
                </span>
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
