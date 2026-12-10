import { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import type { GameRow } from "../../lib/supabase";
import { format } from "date-fns";
import { CalendarDays, ChevronRight, Clock, MapPin, Navigation, Pencil, Share2, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { sportEmojiFor } from "../../lib/sportDisplay";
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
import { useSharedNow } from "../../hooks/useSharedNow";
import { formatDistanceKm, formatEventDay, formatEventTimeRange } from "../lib/eventCardFormat";
import { PlacePanel, PanelBarButton } from "./place/PlacePanel";
import { PosterChip, PosterImage } from "./cards/PosterImage";
import { MetaLine, MetaRow } from "./cards/MetaLine";
import { DetailSection } from "./cards/DetailRow";
import { getSportDef } from "../../lib/sportsCatalog";
import { shopBrowsePath } from "../../lib/shop/filters";

function formatCoords(lat: number, lng: number): string {
  const latStr = Math.abs(lat).toFixed(2) + (lat >= 0 ? "°N" : "°S");
  const lngStr = Math.abs(lng).toFixed(2) + (lng >= 0 ? "°E" : "°W");
  return `${latStr}, ${lngStr}`;
}

type GameEventPopupProps = {
  game: GameRow;
  onClose: () => void;
  /** "← Back to <venue>" when the game was opened from a venue's list. */
  onBack?: () => void;
  backLabel?: string;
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
  /** Signed out: the panel still says what, where, when and how full — never who. */
  isGuest?: boolean;
  /** Guest tapped something that needs an account. */
  onRequestSignIn?: () => void;
  /** Viewer location for distance / directions (browser geolocation). */
  viewerCoords?: { lat: number; lng: number } | null;
  /** Draw Mapbox walking route on the map. */
  onNavigateTo?: (dest: { lat: number; lng: number }, opts?: NavigateToOptions) => void;
  /** Host only: edit the game (time, size, name, who can join). */
  onEdit?: (game: GameRow) => void;
};

/**
 * A game, in the place panel — the same page a venue opens into.
 *
 * It used to be a 320px card hanging off the pin with two views behind an ℹ️
 * toggle: what you can do, and what the game is. With the whole screen (or half
 * of it) there is room for both on one page, in the DevEvent detail layout:
 * the spot from above, then where, the name, when, and the countdown; how full;
 * who hosts; the host's note; the details. Join, Chat and the host's controls
 * stay in the sticky bar at the bottom, or in the side card when the panel is wide.
 */
export function GameEventPopup({
  game,
  onClose,
  onBack,
  backLabel,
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
  onEdit,
}: GameEventPopupProps) {
  const navigate = useNavigate();
  const hasCoords = typeof game.lat === "number" && typeof game.lng === "number";
  /**
   * One shared second-tick drives the headline, the status chip and the role
   * gates together, and `useSharedNow` keeps it to one interval for the whole
   * app rather than one per panel.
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

  const title = game.title?.trim() || "Pickup game";

  const handleShowRoute = () => {
    if (!dest) return;
    // Hand over the route this panel already fetched for its ETA label — no second network call.
    onNavigateTo?.(dest, { result: walkResult, label: title });
  };

  const handleShare = async () => {
    const whenLine = game.starts_at ? format(new Date(game.starts_at), "MMM d, h:mm a") : "Time on app";
    const coordsLine = hasCoords ? `📍 ${formatCoords(game.lat, game.lng)}` : "";
    const urlLine = mapsHref ?? "";
    const text = [title, `${game.sport} · ${whenLine}`, coordsLine, urlLine].filter(Boolean).join("\n");

    const shareData: ShareData = { title, text, url: urlLine || undefined };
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
      toast.success("Copied", { description: "The game and its directions link are on your clipboard." });
    } catch {
      window.prompt("Copy this game link:", urlLine || text);
    }
  };

  const emoji = sportEmojiFor(game.sport ?? "");
  // A finished game is history; everything else its host can still change.
  const canEdit = Boolean(onEdit) && role.isHost && !role.isEnded;
  const sportDef = game.sport ? getSportDef(game.sport) : undefined;
  const gearSport = sportDef?.popular ? sportDef.id : null;
  const place = game.location_label?.trim() || "Dropped pin";
  const distance = formatDistanceKm(game.distance_km);
  const day = formatEventDay(game.starts_at, nowMs);
  const time = formatEventTimeRange(game.starts_at, game.duration_minutes);

  const actions = (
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
    />
  );

  const routeRow =
    hasCoords && mapsHref ? (
      <div className="flex items-center gap-2">
        {onNavigateTo && viewerCoords ? (
          <button
            type="button"
            onClick={handleShowRoute}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            aria-label={walkSummary ? `Show route — ${walkSummary}` : "Show route"}
          >
            <Navigation className="size-4" aria-hidden />
            {walkLoading ? "Working out the walk…" : walkSummary ? `Route · ${walkSummary}` : "Route"}
          </button>
        ) : (
          <a
            href={mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-full bg-surface-2 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <Navigation className="size-4" aria-hidden />
            Directions
          </a>
        )}
        {onNavigateTo && viewerCoords ? (
          <GoogleMapsLinkButton href={mapsHref} className="rounded-full border-0 bg-surface-2 hover:bg-surface-3" />
        ) : null}
      </div>
    ) : null;

  return (
    <PlacePanel
      kind="game"
      title={title}
      onClose={onClose}
      onBack={onBack}
      backLabel={backLabel}
      barActions={({ onImage }) => (
        <>
          {canEdit ? (
            <PanelBarButton label="Edit game" onClick={() => onEdit!(game)} onImage={onImage}>
              <Pencil className="size-5" aria-hidden />
            </PanelBarButton>
          ) : null}
          <PanelBarButton label="Share game" onClick={() => void handleShare()} onImage={onImage}>
            <Share2 className="size-5" aria-hidden />
          </PanelBarButton>
        </>
      )}
      hero={
        <PosterImage
          point={dest}
          snapshotSize="hero"
          priority
          sport={game.sport}
          glyph={emoji}
          alt={hasCoords ? `Satellite view of where ${title} is` : ""}
          className="aspect-auto h-[clamp(13rem,36vh,20rem)] rounded-none"
          bottom={
            <div className="flex flex-wrap items-center gap-1.5 px-1.5 pb-1.5">
              <PosterChip>
                <span aria-hidden>{emoji}</span>
                {game.sport?.trim() || "Sport"}
              </PosterChip>
              <span className="inline-flex rounded-full bg-slate-950/70 backdrop-blur-md">
                <GameStatusChip game={game} nowMs={nowMs} />
              </span>
            </div>
          }
        />
      }
      aside={
        <div className="space-y-4 rounded-xl bg-surface-1 p-5 shadow-[var(--glow-md)]">
          <div>
            <GameHeadline game={game} nowMs={nowMs} />
            <SpotsBar game={game} className="mt-3" />
          </div>
          {actions}
        </div>
      }
      footer={actions}
    >
      <header className="pt-4">
        <MetaLine icon={MapPin} title={place}>
          {distance ? `${place} · ${distance}` : place}
        </MetaLine>
        <h2 className="mt-2 font-display text-2xl font-bold leading-tight tracking-tight text-white @md:text-3xl">
          {title}
        </h2>
        <MetaRow
          className="mt-2"
          items={[
            { key: "day", icon: CalendarDays, label: day ?? "Any day" },
            { key: "time", icon: Clock, label: time ?? "No set time" },
          ]}
        />
        {/* When it starts is the one fact that decides whether you can go, so it is the loudest. */}
        <GameHeadline game={game} nowMs={nowMs} className="mt-3 text-lg" />
      </header>

      {routeRow ? <div className="mt-4">{routeRow}</div> : null}

      <SpotsBar game={game} className="mt-6" />

      {/* Null for a guest, because the guest wrapper nulls the column. */}
      <HostRow game={game} className="mt-4" onOpenProfile={(id) => navigate(`/athlete/${id}`)} />

      {game.description?.trim() ? (
        <DetailSection title="From the host" className="mt-7" id="game-host-note-heading">
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-300">{game.description.trim()}</p>
        </DetailSection>
      ) : null}

      <DetailSection title="Details" className="mt-7" id="game-details-heading">
        <GameDetailsView game={game} nowMs={nowMs} isGuest={isGuest} onRequestSignIn={onRequestSignIn} />
      </DetailSection>

      {/* Play → Shop: the gear for this game's sport. Popular sports only — those are
          the ones the shop stocks, so the link never opens an empty shelf. */}
      {gearSport ? (
        <Link
          to={shopBrowsePath({ sport: gearSport })}
          className="mt-7 flex min-h-12 items-center justify-between gap-3 rounded-xl bg-surface-2 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <span className="inline-flex items-center gap-2.5">
            <ShoppingBag className="size-4 text-primary" aria-hidden />
            Gear for {gearSport.toLowerCase()}
          </span>
          <ChevronRight className="size-4 text-slate-400" aria-hidden />
        </Link>
      ) : null}
    </PlacePanel>
  );
}
