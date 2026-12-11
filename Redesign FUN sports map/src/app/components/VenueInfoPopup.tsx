import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import {
  ChevronRight,
  Map as MapIcon,
  MapPin,
  Navigation,
  Share2,
  Bookmark,
  StickyNote,
  Globe,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "./ui/utils";
import type { VenueSelection } from "./mapboxMapTypes";
import type { GameRow, MapNoteRow } from "../../lib/supabase";
import { formatVenueGameTimerSummary, isGameLive } from "../../lib/mapGameTimer";
import { haversineDistanceMeters } from "../lib/gamesAtVenue";
import { getSportIconEmoji } from "../map/gameSportIcons";
import { venueSportEmoji } from "../lib/venueSportIcon";
import { venueAccessTier } from "../lib/venueAccess";
import { noteCreatedLabel, noteVisibilityLabel } from "../lib/noteVisibility";
import {
  fetchSavedVenueIds,
  fetchVenueById,
  fetchVenueEnrichment,
  getGamesAtVenue,
  toggleSavedVenue,
} from "../../lib/api";
import { useRouteDirections } from "../../hooks/useRouteDirections";
import type { NavigateToOptions } from "../../lib/directions";
import {
  prettyLabel,
  formatCoords,
  normalizeWebsite,
  directionsHref,
  nextEnrichKey,
  osmHref,
  venueDisplayName,
} from "../lib/venueInfoHelpers";
import type { VenueGameRow, VenueGoogleDetails, VenuePhoto } from "../../lib/api";
import { deleteVenuePhoto, fetchVenuePhotos, fetchVenueReviews, reportVenuePhoto } from "../../lib/venueSocial";
import type { VenuePhotoRow } from "../../lib/venueSocial";
import { mergeVenuePhotos } from "../lib/venuePhotos";
import { satelliteSnapshotUrl } from "../../lib/staticMap";
import { VenuePhotoCarousel } from "./venue/VenuePhotoCarousel";
import { VenuePhotoUploadPanel } from "./venue/VenuePhotoUploadPanel";
import { VenueOpenChip } from "./venue/VenueOpenChip";
import { VenueRatingLine } from "./venue/VenueRatingLine";
import { VenuePlayedHere } from "./venue/VenuePlayedHere";
import { VenueFactGrid } from "./venue/VenueFactGrid";
import { VenueReviewsSection } from "./venue/VenueReviewsSection";
import { VenueCommentsSection } from "./venue/VenueCommentsSection";
import { VenueSuggestEdits } from "./venue/VenueSuggestEdits";
import { VenueNoteHistory } from "./venue/VenueNoteHistory";
import { GoogleMapsLinkButton } from "./GoogleMapsLinkButton";
import { GameActionBar } from "./game/GameActionBar";
import { GameStatusChip } from "./game/GameStatusChip";
import { gameViewerRole } from "../lib/gameViewerRole";
import { PlacePanel, PanelBarButton } from "./place/PlacePanel";
import { MetaLine } from "./cards/MetaLine";
import { DetailSection } from "./cards/DetailRow";
import { NoteTimeLeft } from "./NoteTimeLeft";
import { rememberMapVenue, venuePagePath } from "../../lib/venuePath";

/**
 * A venue, in the place panel: full screen on a phone, the left half of the
 * window on a wider screen with the map live beside it.
 *
 * One page, four tabs. Above the tabs is everything that decides whether you
 * would go — photo, name, how far, open or not, rating, and the actions — and
 * the main action, starting a game here, stays in reach: a sticky bar at the
 * bottom, or a card beside the content when the panel is wide.
 */
type Tab = "games" | "notes" | "reviews" | "about";

type VenueInfoPopupProps = {
  /** Whether the venue's data should load. The panel is mounted only while open. */
  open: boolean;
  venue: VenueSelection;
  /**
   * Games sitting *on* this venue — the exact set its composite map pin absorbed, so the
   * badge on the map and the "At this venue" list here can never disagree. Pre-sorted
   * live-first by the caller.
   */
  gamesNearby?: GameRow[];
  /**
   * Games in the wider discovery ring around the venue. These keep their own map pins, so
   * they are listed under a separate "Nearby" heading rather than claimed as this venue's.
   */
  gamesNearbyRing?: GameRow[];
  /**
   * Notes left at this venue. They intentionally have no pin of their own — a note marker
   * is a DOM element and would cover the venue's GL icon and swallow its click — so this
   * panel is the only place they can be read.
   */
  notesAtVenue?: MapNoteRow[];
  /** Open a note's comment thread. */
  onOpenNote?: (note: MapNoteRow) => void;
  joinedGameIds?: Set<string>;
  onClose: () => void;
  /** Start a game here. The caller checks the session, then swaps this panel for the form. */
  onCreateGame?: (venue: VenueSelection) => void;
  /** Leave a note at this venue. Same shape as onCreateGame; App opens the same form. */
  onCreateNote?: (venue: VenueSelection) => void;
  /** Join a specific game at this venue (unlock chat). */
  onJoinGame?: (game: GameRow) => void;
  /** Leave a game listed here. */
  onLeaveGame?: (game: GameRow) => void;
  /** Open messenger for a game (user should already be joined for chat). */
  onOpenChat?: (game: GameRow) => void;
  /**
   * Open a listed game's own panel. Games absorbed by this venue's composite pin have no pin
   * of their own, so without this the game — walk time, roster, Start/End/Delete — is only
   * reachable while it happens to sit inside the live strip's 3-hour window.
   */
  onOpenGameDetails?: (game: GameRow) => void;
  /**
   * Host-only controls for games listed here. Without these a host could see their own game
   * at a venue but had no way to start, end or delete it.
   */
  onStartHostedGame?: (game: GameRow) => Promise<void> | void;
  onEndHostedGame?: (game: GameRow) => Promise<void> | void;
  onDeleteHostedGame?: (game: GameRow) => Promise<boolean> | void;
  /** Viewer location for directions shortcut. */
  viewerCoords?: { lat: number; lng: number } | null;
  /** Draw Mapbox walking route on the map. */
  onNavigateTo?: (dest: { lat: number; lng: number }, opts?: NavigateToOptions) => void;
  /** Marks the viewer's own reviews, comments and photos. */
  currentUserId?: string | null;
  /** Opens the sign-in gate for guests instead of failing a write. */
  ensureSession?: () => Promise<boolean>;
  /** The same gate, worded for suggesting a fix to the venue's facts. */
  ensureEditSession?: () => Promise<boolean>;
  /**
   * `overlay` (default): the panel over the map, which links to the venue's own page.
   * `page`: that page, at `/venues/…` (see `VenuePage`).
   */
  layout?: "overlay" | "page";
  /** The page's way back to the map, focused on this venue. */
  onShowOnMap?: () => void;
};

/**
 * One game in the venue's list.
 *
 * A live game is the thing a player most wants to spot, so it gets the loudest treatment the
 * list has: an emerald tile, matching the LIVE badge used on the recommended-games list
 * and the map's live tone.
 */
function GameListRow({
  game,
  now,
  joined,
  currentUserId,
  onJoin,
  onLeave,
  onChat,
  onOpenDetails,
  onStart,
  onEnd,
  onDelete,
  distanceLabel,
}: {
  game: GameRow;
  now: number;
  joined: boolean;
  currentUserId: string | null;
  onJoin?: (g: GameRow) => void;
  onLeave?: (g: GameRow) => void;
  onChat?: (g: GameRow) => void;
  onOpenDetails?: (g: GameRow) => void;
  onStart?: (g: GameRow) => Promise<void> | void;
  onEnd?: (g: GameRow) => Promise<void> | void;
  onDelete?: (g: GameRow) => Promise<boolean> | void;
  distanceLabel?: string;
}) {
  const live = isGameLive(game, now);
  const filled = game.participant_count ?? 0;
  const total = game.spots_needed;

  // No `hostGameIds` here — the venue panel only ever receives `currentUserId`, so the role
  // helper falls back to `created_by`, the same test the live strip uses.
  const role = gameViewerRole(game, {
    currentUserId,
    joinedGameIds: joined ? new Set([game.id]) : new Set<string>(),
    nowMs: now,
  });

  // The row opens the game, because for a game absorbed by this venue's pin there is no other
  // way in. The opener is its own button and the actions sit beside it, not inside it: a
  // button inside a role="button" row is two controls fighting over one click, and screen
  // readers announced the row as one control with the actions unreachable.
  return (
    <li className="rounded-xl bg-surface-1">
      <div className="flex items-start gap-3 p-3">
        <button
          type="button"
          onClick={onOpenDetails ? () => onOpenDetails(game) : undefined}
          disabled={!onOpenDetails}
          aria-label={`${game.title || "Pickup"} — open game`}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left transition-colors enabled:hover:text-white disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <span
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-xl text-2xl",
              live ? "bg-emerald-500/12" : "bg-violet-500/10",
            )}
            aria-hidden
          >
            {getSportIconEmoji(game.sport)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-slate-100">{game.title || "Pickup"}</span>
              <GameStatusChip game={game} nowMs={now} size="xs" />
            </span>
            <span className="mt-1 block truncate font-mono text-xs tracking-tight text-slate-400">
              {formatVenueGameTimerSummary(game, now)}
              {distanceLabel ? ` · ${distanceLabel} mi` : ""}
            </span>
            <span className="mt-0.5 block font-mono text-xs tabular-nums tracking-tight text-slate-400">
              {filled}/{total} in
            </span>
          </span>
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 px-3 pb-3">
        <GameActionBar
          game={game}
          role={role}
          density="compact"
          onJoin={onJoin}
          onLeave={onLeave}
          onChat={onChat}
          onStart={onStart}
          onEnd={onEnd}
          onDelete={onDelete}
        />
      </div>
    </li>
  );
}

/** A pill in the action row under the title — Google Maps' Directions / Save / Share row. */
function ActionPill({
  icon: Icon,
  children,
  onClick,
  href,
  primary = false,
  label,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: React.ReactNode;
  onClick?: () => void;
  href?: string;
  primary?: boolean;
  label?: string;
}) {
  const className = cn(
    "inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
    primary
      ? "bg-primary text-primary-foreground shadow-[var(--glow-md)] hover:bg-primary-container"
      : "bg-surface-2 text-slate-100 hover:bg-surface-3",
  );
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} aria-label={label}>
        <Icon className="size-4" aria-hidden />
        {children}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className} aria-label={label}>
      <Icon className="size-4" aria-hidden />
      {children}
    </button>
  );
}

export function VenueInfoPopup({
  open,
  venue,
  gamesNearby = [],
  gamesNearbyRing = [],
  notesAtVenue = [],
  onOpenNote,
  joinedGameIds = new Set(),
  onClose,
  onCreateGame,
  onCreateNote,
  onJoinGame,
  onLeaveGame,
  onOpenChat,
  onOpenGameDetails,
  onStartHostedGame,
  onEndHostedGame,
  onDeleteHostedGame,
  viewerCoords = null,
  onNavigateTo,
  currentUserId = null,
  ensureSession,
  ensureEditSession,
  layout = "overlay",
  onShowOnMap,
}: VenueInfoPopupProps) {
  const reduceMotion = useReducedMotion();
  const navigate = useNavigate();
  const isPage = layout === "page";
  const TitleTag = isPage ? "h1" : "h2";
  // On the page the name is the h1, so the side card and each tab get an h2 of their own
  // and the sections inside (h3) step down from it — as they do under the dialog's h2.
  const AsideHeading = isPage ? "h2" : "h3";
  const tabHeading = (label: string) => (isPage ? <h2 className="sr-only">{label}</h2> : null);
  const pagePath = venuePagePath(venue.id);

  /**
   * From the map's panel to the venue's own page. The map unmounts on the way, so the
   * venue is remembered for App to reopen when Back returns to the map.
   */
  const openFullPage = useCallback(() => {
    rememberMapVenue(venue.id);
    navigate(venuePagePath(venue.id));
  }, [navigate, venue.id]);
  const [tab, setTab] = useState<Tab>("games");
  const [details, setDetails] = useState<VenueSelection>(venue);
  /**
   * Hours, website and the hero arrive from the single-row read rather than
   * riding along on every pin in the viewport (see osmVenueColumns.ts). That is
   * ~300ms after open, so the panel says so instead of rearranging itself.
   */
  const [detailsLoading, setDetailsLoading] = useState(true);
  /** Bumped when a suggestion may have changed what the venue shows, to read it again. */
  const [detailsNonce, setDetailsNonce] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [heroImageUrl, setHeroImageUrl] = useState<string | null>(venue.hero_image_url ?? null);
  const [photoAttributions, setPhotoAttributions] = useState<string[]>(
    venue.photo_attributions ?? []
  );
  const [enriching, setEnriching] = useState(false);
  const [enrichKey, setEnrichKey] = useState<string | null>(null);
  const [enrichPhotos, setEnrichPhotos] = useState<VenuePhoto[]>([]);
  const [googleDetails, setGoogleDetails] = useState<VenueGoogleDetails | null>(null);
  const [userPhotos, setUserPhotos] = useState<VenuePhotoRow[]>([]);
  const [uploadOpen, setUploadOpen] = useState(false);
  /** "Played here" — our own DB, so it loads with the panel rather than on a tab. */
  const [playedHere, setPlayedHere] = useState<VenueGameRow[]>([]);
  const [playedHereLoading, setPlayedHereLoading] = useState(true);
  /** FUN's own rating aggregate for the header line. One row, not the list. */
  const [funReviews, setFunReviews] = useState<{ avg: number | null; count: number }>({
    avg: null,
    count: 0,
  });
  /** null until we know; avoids a bookmark that flickers filled on open. */
  const [saved, setSaved] = useState<boolean | null>(null);
  const [savingVenue, setSavingVenue] = useState(false);

  // Reset per-venue state if the selected venue changes while the panel stays mounted.
  useEffect(() => {
    // Open on whichever tab actually has something in it: a venue with notes and no games
    // would otherwise greet you with an empty list.
    setTab(
      gamesNearby.length === 0 && gamesNearbyRing.length === 0 && notesAtVenue.length > 0
        ? "notes"
        : "games"
    );
    setDetails(venue);
    setDetailsLoading(true);
    setHeroImageUrl(venue.hero_image_url ?? null);
    setPhotoAttributions(venue.photo_attributions ?? []);
    setEnriching(false);
    setEnrichKey((k) => nextEnrichKey(k, venue.id, "venue-changed"));
    setEnrichPhotos([]);
    setGoogleDetails(null);
    setUserPhotos([]);
    setUploadOpen(false);
    setPlayedHere([]);
    setPlayedHereLoading(true);
    setFunReviews({ avg: null, count: 0 });
    setSaved(null);
  }, [venue.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tick for live game countdowns.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Lightweight load on open: full OSM row (+ any already-cached hero/description).
  // This is a direct table read, NOT the /api/venue-enrich call.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchVenueById(venue.id).then(({ data }) => {
      if (cancelled) return;
      setDetailsLoading(false);
      if (!data) return;
      // `community` is replaced, not merged: a withdrawn fix must stop showing.
      setDetails((prev) => ({ ...prev, ...data, community: data.community, center: prev.center }));
      if (data.hero_image_url) setHeroImageUrl(data.hero_image_url);
    });
    return () => {
      cancelled = true;
    };
  }, [open, venue.id, detailsNonce]);

  // Lazy Wikidata/Google enrichment — only once a tab that renders it is opened.
  //
  // Driven by `enrichKey`, which only the tab handler writes. Nothing this effect
  // sets appears in its own dep array: an earlier version depended on a flag it
  // set itself, so the re-render tore the effect down and the cleanup cancelled
  // the in-flight fetch before it could ever resolve.
  useEffect(() => {
    if (!enrichKey) return;
    setEnriching(true);
    let cancelled = false;
    void fetchVenueEnrichment(enrichKey)
      .then(({ data }) => {
        if (cancelled || !data) return;
        if (data.heroImageUrl) setHeroImageUrl(data.heroImageUrl);
        if (data.photoAttributions?.length) setPhotoAttributions(data.photoAttributions);
        if (data.photos?.length) setEnrichPhotos(data.photos);
        if (data.google) setGoogleDetails(data.google);
        setDetails((prev) => ({
          ...prev,
          hero_image_url: data.heroImageUrl ?? prev.hero_image_url,
          wikidata_label: data.label ?? prev.wikidata_label,
          wikidata_description: data.description ?? prev.wikidata_description,
          photo_attributions: data.photoAttributions ?? prev.photo_attributions,
          enrichment_source: data.source ?? prev.enrichment_source,
        }));
      })
      .finally(() => {
        if (!cancelled) setEnriching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enrichKey]);

  /**
   * Arm the billed Google enrichment.
   *
   * `/api/venue-enrich` is a Places call, so it stays behind an explicit
   * intent rather than firing on every venue tap: opening the About or Reviews
   * tab, the only two places its output is rendered. The rating and open/closed
   * in the header come from the `google_details` column already on the row.
   */
  const armEnrichment = useCallback(() => {
    setEnrichKey((k) => (k ? k : nextEnrichKey(k, venue.id, "open-details")));
  }, [venue.id]);

  /**
   * "Played here" and the FUN rating aggregate.
   *
   * Both read our own Postgres, not Google, so they load with the panel rather
   * than waiting for a tab: the rating belongs in the header, and the history
   * is the venue's most distinguishing fact. `getGamesAtVenue` swallows a
   * missing RPC, and `fetchVenueReviews` returns an empty summary the same way,
   * so neither can break the panel.
   */
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPlayedHereLoading(true);
    void getGamesAtVenue({
      lat: venue.center.lat,
      lng: venue.center.lng,
      radiusM: 150,
      includeCompleted: true,
      limit: 30,
    }).then((r) => {
      if (cancelled) return;
      setPlayedHereLoading(false);
      setPlayedHere(r.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, venue.id, venue.center.lat, venue.center.lng]);

  useEffect(() => {
    if (!open || !currentUserId) return;
    let cancelled = false;
    void fetchSavedVenueIds([venue.id]).then((ids) => {
      if (!cancelled) setSaved(ids.has(venue.id));
    });
    return () => {
      cancelled = true;
    };
  }, [open, venue.id, currentUserId]);

  const handleToggleSave = async () => {
    if (savingVenue) return;
    if (ensureSession && !(await ensureSession())) return;
    setSavingVenue(true);
    // Optimistic: the bookmark is the feedback, so it must not wait on a round-trip.
    const next = !(saved ?? false);
    setSaved(next);
    const { saved: confirmed, error } = await toggleSavedVenue(venue.id);
    setSavingVenue(false);
    if (error) {
      setSaved(!next);
      toast.error("Couldn't save that", { description: error.message });
      return;
    }
    setSaved(confirmed);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // limit 1: the aggregate repeats on every row, so one is enough for the header.
    void fetchVenueReviews({ venueId: venue.id, limit: 1 }).then(({ summary }) => {
      if (cancelled) return;
      setFunReviews({ avg: summary.average, count: summary.count });
    });
    return () => {
      cancelled = true;
    };
  }, [open, venue.id]);

  // Member photos load alongside enrichment, on the same tab trigger.
  useEffect(() => {
    if (!enrichKey) return;
    let cancelled = false;
    void fetchVenuePhotos(enrichKey).then(({ data }) => {
      if (!cancelled) setUserPhotos(data);
    });
    return () => {
      cancelled = true;
    };
  }, [enrichKey]);

  /**
   * The gallery, merged from every source.
   *
   * `heroImageUrl` is the pre-v2 single-photo path and still feeds slide 0 for
   * rows that haven't been re-enriched yet; once `photos` arrives it supersedes
   * it, and mergeVenuePhotos de-duplicates by URL so the two cannot double up.
   */
  const gallery = useMemo(() => {
    const legacy: VenuePhoto[] =
      enrichPhotos.length === 0 && heroImageUrl
        ? [
            {
              source: (details.enrichment_source as VenuePhoto["source"]) || "google",
              url: heroImageUrl,
              attribution: photoAttributions[0] ?? null,
              attribution_url: null,
            },
          ]
        : [];
    return mergeVenuePhotos({
      enrichmentPhotos: enrichPhotos.length > 0 ? enrichPhotos : legacy,
      userPhotos,
      currentUserId,
    });
  }, [
    enrichPhotos,
    userPhotos,
    currentUserId,
    heroImageUrl,
    photoAttributions,
    details.enrichment_source,
  ]);

  const osmLink = osmHref(details.id);

  /**
   * Add a photo. The upload form sits under the header rather than inside a tab:
   * the hero's camera button is visible from every tab, and a form that only
   * rendered on About meant tapping it from Games did nothing at all.
   */
  const handleAddPhoto = async () => {
    if (ensureSession && !(await ensureSession())) return;
    setUploadOpen(true);
  };

  const handleDeletePhoto = async (photoId: string) => {
    const prev = userPhotos;
    setUserPhotos((p) => p.filter((x) => x.id !== photoId));
    const { error } = await deleteVenuePhoto(photoId);
    if (error) {
      setUserPhotos(prev);
      toast.error("Couldn't delete that photo", { description: error.message });
    }
  };

  const handleReportPhoto = async (photoId: string) => {
    if (ensureSession && !(await ensureSession())) return;
    const { error } = await reportVenuePhoto({ photoId });
    if (error) {
      toast.error("Couldn't report that photo", { description: error.message });
      return;
    }
    toast.success("Reported — thanks", { description: "We'll hide it if others agree." });
  };

  const title = venueDisplayName(details);

  /**
   * The type line under the name.
   *
   * OSM packs multiple sports into one semicolon-joined value, so a leisure
   * centre arrives as "basketball;volleyball;climbing;martial_arts;gymnastics;
   * weightlifting;hiking;cycling" — which, printed whole, is a wall of text that
   * gets ellipsised mid-word and tells you nothing. Lead with two and count the
   * rest; the full list is in the About tab.
   */
  const sub = useMemo(() => {
    const sports = (details.sport ?? "")
      .split(";")
      .map((x) => prettyLabel(x.trim()))
      .filter((x): x is string => Boolean(x));
    const l = prettyLabel(details.leisure);

    const s =
      sports.length > 2
        ? `${sports.slice(0, 2).join(", ")} +${sports.length - 2}`
        : sports.join(", ");

    if (s && l) return `${s} · ${l}`;
    return s || l || "Pickup games nearby";
  }, [details.sport, details.leisure]);

  const websiteHref = normalizeWebsite(details.website);
  // Google's editorial summary is a real sentence about the place; Wikidata's
  // is usually a bare classifier ("sports venue in Texas"), so it plays backup.
  const description =
    googleDetails?.editorialSummary?.trim() || details.wikidata_description?.trim() || null;

  const totalGames = gamesNearby.length + gamesNearbyRing.length;

  /** Stands in for a missing photo — same glyph the venue draws on the map. */
  const venueEmoji = useMemo(
    () => venueSportEmoji(details.sport, details.leisure),
    [details.sport, details.leisure]
  );

  /** The venue from above, for a gallery nobody has added to yet. */
  const satelliteHero = useMemo(
    () => satelliteSnapshotUrl({ lat: details.center.lat, lng: details.center.lng }, "hero"),
    [details.center.lat, details.center.lng]
  );

  /**
   * Whether this venue may host a game, and what to say if not.
   *
   * `hidden` venues are filtered out of the map layer, so the only way to land on one here is a
   * shared link or a stale selection — which is exactly why the gate lives on the verdict rather
   * than on "did this render as a pin".
   */
  const accessVerdict = useMemo(
    () => venueAccessTier({ access: details.access, leisure: details.leisure, name: details.name }),
    [details.access, details.leisure, details.name]
  );

  const viewerDistanceMiles = useMemo(() => {
    if (!viewerCoords) return null;
    const m = haversineDistanceMeters(
      viewerCoords.lat,
      viewerCoords.lng,
      details.center.lat,
      details.center.lng
    );
    return m / 1609.34;
  }, [viewerCoords, details.center.lat, details.center.lng]);

  const distanceMiles = (g: GameRow) => {
    const m = haversineDistanceMeters(details.center.lat, details.center.lng, g.lat, g.lng);
    return (m / 1609.34).toFixed(1);
  };

  const mapsHref = useMemo(
    () => directionsHref({ lat: details.center.lat, lng: details.center.lng }, viewerCoords),
    [viewerCoords, details.center.lat, details.center.lng]
  );

  const {
    summary: walkSummary,
    loading: walkLoading,
    result: walkResult,
  } = useRouteDirections({
    from: viewerCoords,
    to: details.center,
    enabled: open && Boolean(viewerCoords),
  });

  const handleShowRoute = () => {
    // Hand over the route this panel already fetched for its ETA label — no second network call.
    onNavigateTo?.(
      { lat: details.center.lat, lng: details.center.lng },
      { result: walkResult, label: title }
    );
  };

  const handleShare = async () => {
    // The venue's own page: it opens signed out, and it is a page rather than a map state.
    const pageUrl = `${window.location.origin}${pagePath}`;
    const coordsLine = `📍 ${formatCoords(details.center.lat, details.center.lng)}`;
    const text = [title, sub, coordsLine, pageUrl].filter(Boolean).join("\n");
    const shareData: ShareData = { title, text, url: pageUrl };
    const canNativeShare =
      typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(shareData));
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
      toast.success("Copied", { description: "The venue and its link are on your clipboard." });
    } catch {
      window.prompt("Copy this venue link:", pageUrl);
    }
  };

  /** Arm the billed enrichment the first time a tab that renders it is opened. */
  const selectTab = (next: Tab) => {
    setTab(next);
    if (next === "about" || next === "reviews") armEnrichment();
  };

  const canStartGame = Boolean(onCreateGame) && accessVerdict.canCreateGame;
  const startGame = () => onCreateGame?.(details);
  const leaveNote = () => onCreateNote?.(details);
  const canRoute = Boolean(onNavigateTo && viewerCoords);

  /** "0.4 mi · 9 min walk", or where it is when we don't know where you are. */
  const whereLine =
    viewerDistanceMiles != null
      ? [
          `${viewerDistanceMiles.toFixed(1)} mi away`,
          walkLoading ? "working out the walk…" : walkSummary || null,
        ]
          .filter(Boolean)
          .join(" · ")
      : formatCoords(details.center.lat, details.center.lng);

  const TAB_META: { key: Tab; label: string; count?: number }[] = [
    { key: "games", label: "Games", count: totalGames },
    { key: "notes", label: "Notes", count: notesAtVenue.length },
    { key: "reviews", label: "Reviews", count: funReviews.count || undefined },
    { key: "about", label: "About" },
  ];

  const routeAction = canRoute ? (
    <ActionPill icon={Navigation} onClick={handleShowRoute}>
      Route
    </ActionPill>
  ) : (
    <ActionPill icon={Navigation} href={mapsHref}>
      Directions
    </ActionPill>
  );

  const playHereLine =
    totalGames > 0
      ? `${totalGames} ${totalGames === 1 ? "game is" : "games are"} on here or close by. Join one, or start your own.`
      : "No games here yet. Start one and players nearby see it on the map.";

  return (
    <PlacePanel
      kind="venue"
      layout={layout}
      title={title}
      onClose={onClose}
      barActions={({ onImage }) => (
        <>
          <PanelBarButton
            label={saved ? "Remove from saved" : "Save venue"}
            pressed={saved ?? false}
            onClick={() => void handleToggleSave()}
            onImage={onImage}
          >
            <Bookmark className={cn("size-5", saved ? "fill-primary text-primary" : "")} aria-hidden />
          </PanelBarButton>
          <PanelBarButton label="Share venue" onClick={() => void handleShare()} onImage={onImage}>
            <Share2 className="size-5" aria-hidden />
          </PanelBarButton>
        </>
      )}
      hero={
        <VenuePhotoCarousel
          variant="hero"
          photos={gallery}
          fallbackEmoji={venueEmoji}
          fallbackImageUrl={satelliteHero}
          title={title}
          loading={enriching && gallery.length === 0}
          onAddPhoto={() => void handleAddPhoto()}
          onDeletePhoto={(photoId) => void handleDeletePhoto(photoId)}
          onReportPhoto={(photoId) => void handleReportPhoto(photoId)}
          onOpen={isPage ? undefined : openFullPage}
          openLabel={`Open the page for ${title}`}
        />
      }
      aside={
        <div className="space-y-4 rounded-xl bg-surface-1 p-5 shadow-[var(--glow-md)]">
          <div>
            <AsideHeading className="font-display text-lg font-bold text-white">Play here</AsideHeading>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">{playHereLine}</p>
          </div>
          <div className="flex flex-col gap-2">
            {canStartGame ? (
              <ActionPill icon={Plus} onClick={startGame} primary>
                Start a game here
              </ActionPill>
            ) : null}
            {isPage && onShowOnMap ? (
              <ActionPill icon={MapIcon} onClick={onShowOnMap}>
                Show on map
              </ActionPill>
            ) : null}
            {routeAction}
            {onCreateNote ? (
              <ActionPill icon={StickyNote} onClick={leaveNote}>
                Leave a note
              </ActionPill>
            ) : null}
          </div>
        </div>
      }
      footer={
        <div className="flex items-center gap-2">
          <div className="flex-1 [&>*]:w-full">{routeAction}</div>
          {canStartGame ? (
            <div className="flex-[1.4] [&>*]:w-full">
              <ActionPill icon={Plus} onClick={startGame} primary>
                Start a game here
              </ActionPill>
            </div>
          ) : null}
        </div>
      }
    >
      {/* Name, where, open or not, rating — everything that decides whether you would go. */}
      <header className="pt-2">
        <MetaLine icon={MapPin}>{whereLine}</MetaLine>
        {/* The page's one h1; inside the map's dialog the name stays an h2. */}
        <TitleTag className="mt-2 font-display text-2xl font-bold leading-tight tracking-tight text-white @md:text-3xl">
          {title}
        </TitleTag>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-400">
          <span>{sub}</span>
          {/* Renders nothing unless the hours can be answered honestly. */}
          <VenueOpenChip
            key={detailsLoading ? "loading" : "ready"}
            spec={details.opening_hours}
            googleOpenNow={googleDetails?.openNow ?? details.google_details?.openNow ?? null}
            now={new Date(now)}
          />
        </p>

        {/*
          The lean map row carries nine columns; hours, google_details and the
          rest arrive ~300ms later with fetchVenueById. Hold the space rather
          than letting lines pop in under the title.
        */}
        {detailsLoading ? (
          <div className="mt-2 space-y-1.5" aria-hidden>
            <div className="h-3 w-40 animate-pulse rounded bg-white/5" />
          </div>
        ) : null}

        <VenueRatingLine
          className="mt-2"
          funRating={funReviews.avg}
          funCount={funReviews.count}
          googleRating={googleDetails?.rating ?? details.google_details?.rating ?? null}
          googleCount={googleDetails?.userRatingCount ?? details.google_details?.userRatingCount ?? null}
          onOpenReviews={() => selectTab("reviews")}
        />
      </header>

      {/* The action row: where Google Maps puts Directions, Save and Share. */}
      <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide @md:-mx-6 @md:px-6">
        {isPage && onShowOnMap ? (
          <ActionPill icon={MapIcon} onClick={onShowOnMap}>
            Show on map
          </ActionPill>
        ) : null}
        {routeAction}
        {canRoute ? (
          <GoogleMapsLinkButton href={mapsHref} className="rounded-full border-0 bg-surface-2 hover:bg-surface-3" />
        ) : null}
        {onCreateNote ? (
          <ActionPill icon={StickyNote} onClick={leaveNote}>
            Note
          </ActionPill>
        ) : null}
        {websiteHref ? (
          <ActionPill icon={Globe} href={websiteHref} label="Visit website (opens in a new tab)">
            Website
          </ActionPill>
        ) : null}
      </div>

      {accessVerdict.advisory ? (
        <div
          className={cn(
            "mt-4 flex items-start gap-2.5 rounded-xl px-3 py-2.5",
            accessVerdict.tier === "restricted" ? "bg-amber-500/10 text-amber-300" : "bg-surface-1 text-slate-300",
          )}
        >
          {accessVerdict.tier === "restricted" ? (
            <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium leading-tight">{accessVerdict.advisory}</p>
            {accessVerdict.advisoryDetail ? (
              <p className="mt-0.5 text-xs leading-snug opacity-80">{accessVerdict.advisoryDetail}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {uploadOpen ? (
        <div className="-mx-4 mt-2">
          <VenuePhotoUploadPanel
            venue={details}
            onUploaded={(photo) => setUserPhotos((prev) => [photo, ...prev])}
            onClose={() => setUploadOpen(false)}
          />
        </div>
      ) : null}

      {/* Tabs stay under the top bar while the panel scrolls. */}
      <div
        role="tablist"
        aria-label="Venue"
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 mt-6 flex border-b border-white/[0.08] bg-background/95 px-2 backdrop-blur-xl @md:-mx-6 @md:px-4"
      >
        {TAB_META.map(({ key, label, count }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`venue-tab-${key}`}
              aria-selected={selected}
              aria-controls={`venue-panel-${key}`}
              onClick={() => selectTab(key)}
              className={cn(
                "relative flex-1 cursor-pointer px-2 py-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/50",
                selected ? "text-white" : "text-slate-400 hover:text-slate-200",
              )}
            >
              {label}
              {count ? (
                <span className={cn("ml-1.5 font-mono text-xs tabular-nums", selected ? "text-primary" : "text-slate-400")}>
                  {count}
                </span>
              ) : null}
              {selected ? (
                <motion.span
                  layoutId="venue-tab-underline"
                  transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-primary"
                  aria-hidden
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {tab === "games" ? (
        <div id="venue-panel-games" role="tabpanel" aria-labelledby="venue-tab-games" className="pt-4">
          {tabHeading("Games")}
          {gamesNearby.length > 0 || gamesNearbyRing.length > 0 ? (
            <div className="space-y-5">
              {gamesNearby.length > 0 ? (
                <div className="space-y-2">
                  {gamesNearbyRing.length > 0 ? (
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      At this venue
                    </h3>
                  ) : null}
                  <ul className="space-y-2">
                    {gamesNearby.map((game) => (
                      <GameListRow
                        key={game.id}
                        game={game}
                        now={now}
                        joined={joinedGameIds.has(game.id)}
                        currentUserId={currentUserId}
                        onJoin={onJoinGame}
                        onLeave={onLeaveGame}
                        onChat={onOpenChat}
                        onOpenDetails={onOpenGameDetails}
                        onStart={onStartHostedGame}
                        onEnd={onEndHostedGame}
                        onDelete={onDeleteHostedGame}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
              {gamesNearbyRing.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Nearby</h3>
                  <ul className="space-y-2">
                    {gamesNearbyRing.map((game) => (
                      <GameListRow
                        key={game.id}
                        game={game}
                        now={now}
                        distanceLabel={distanceMiles(game)}
                        joined={joinedGameIds.has(game.id)}
                        currentUserId={currentUserId}
                        onJoin={onJoinGame}
                        onLeave={onLeaveGame}
                        onChat={onOpenChat}
                        onOpenDetails={onOpenGameDetails}
                        onStart={onStartHostedGame}
                        onEnd={onEndHostedGame}
                        onDelete={onDeleteHostedGame}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl bg-surface-1 px-4 py-5">
              <p className="text-sm font-semibold text-white">No games here yet</p>
              <p className="mt-1 text-sm text-slate-400">
                {canStartGame
                  ? "Start one and the players around here will see it on the map."
                  : "Check the access note above before planning a game here."}
              </p>
              {canStartGame ? (
                <div className="mt-3">
                  <ActionPill icon={Plus} onClick={startGame} primary>
                    Start a game here
                  </ActionPill>
                </div>
              ) : null}
            </div>
          )}

          <VenuePlayedHere rows={playedHere} loading={playedHereLoading} className="mt-6 pt-1" />
        </div>
      ) : null}

      {tab === "notes" ? (
        <div id="venue-panel-notes" role="tabpanel" aria-labelledby="venue-tab-notes" className="pt-4">
          {tabHeading("Notes")}
          {notesAtVenue.length > 0 ? (
            <ul className="space-y-2">
              {notesAtVenue.map((note) => (
                <li key={note.id}>
                  <button
                    type="button"
                    onClick={() => onOpenNote?.(note)}
                    disabled={!onOpenNote}
                    className="w-full rounded-xl bg-surface-1 px-4 py-3 text-left transition-colors enabled:hover:bg-surface-2 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <p className="line-clamp-3 text-[15px] leading-relaxed text-slate-200">{note.body}</p>
                    <p className="mt-1.5 flex items-center gap-1.5 font-mono text-xs tracking-tight text-slate-400">
                      <span>{noteVisibilityLabel(note.visibility)}</span>
                      <span aria-hidden className="text-slate-700">·</span>
                      <span>{noteCreatedLabel(note.created_at)}</span>
                      <NoteTimeLeft note={note} separator="flex" separatorClassName="text-slate-700" />
                      {note.comment_count ? (
                        <>
                          <span aria-hidden className="text-slate-700">·</span>
                          <span>
                            {note.comment_count} {note.comment_count === 1 ? "reply" : "replies"}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl bg-surface-1 px-4 py-5">
              <p className="text-sm text-slate-400">No notes here yet.</p>
              {onCreateNote ? (
                <div className="mt-3">
                  <ActionPill icon={StickyNote} onClick={leaveNote}>
                    Leave the first note
                  </ActionPill>
                </div>
              ) : null}
            </div>
          )}
          {/* Notes that have left the map but that their authors kept in this place's history. */}
          <VenueNoteHistory key={venue.id} venueId={venue.id} venueName={title} onOpenNote={onOpenNote} />
        </div>
      ) : null}

      {/* Reviews and the open comment thread are both people talking about the
          venue, so they share a tab and the strip stays at four labels. */}
      {tab === "reviews" ? (
        <div id="venue-panel-reviews" role="tabpanel" aria-labelledby="venue-tab-reviews" className="-mx-4 pt-1">
          {tabHeading("Reviews")}
          <VenueReviewsSection venue={details} currentUserId={currentUserId} ensureSession={ensureSession} />
          <VenueCommentsSection venue={details} currentUserId={currentUserId} ensureSession={ensureSession} />
        </div>
      ) : null}

      {tab === "about" ? (
        <div id="venue-panel-about" role="tabpanel" aria-labelledby="venue-tab-about" className="space-y-6 pt-5">
          {tabHeading("About")}
          {/* The map's panel is a glance; the venue's own page is where it all lives. A real
              link, so it can be opened in a new tab or copied. */}
          {!isPage ? (
            <a
              href={pagePath}
              onClick={(e) => {
                if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                openFullPage();
              }}
              className="flex items-center gap-3 rounded-xl bg-surface-1 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary" aria-hidden>
                <MapPin className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-white">Open the page for {title}</span>
                <span className="block text-xs text-slate-400">Everything about this place, on one page you can share</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
            </a>
          ) : null}

          {description ? (
            <DetailSection title="Overview" id="venue-overview-heading">
              <p className="text-[15px] leading-relaxed text-slate-300">{description}</p>
            </DetailSection>
          ) : enriching ? (
            <div className="space-y-2" aria-hidden>
              <div className="h-3 w-full animate-pulse rounded bg-white/5" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-white/5" />
            </div>
          ) : null}

          <VenueFactGrid venue={details} google={googleDetails} websiteHref={websiteHref} />

          <VenueSuggestEdits
            venue={details}
            isMember={currentUserId != null}
            ensureSession={ensureEditSession ?? ensureSession}
            onChanged={() => setDetailsNonce((n) => n + 1)}
          />

          {/* Fix-it-at-the-source: most facts above come from OSM, and editing
              there is the only way they ever improve. */}
          {osmLink ? (
            <a
              href={osmLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 transition-colors hover:text-slate-200"
            >
              <MapPin className="size-3.5" aria-hidden />
              View on OpenStreetMap
              <ExternalLink className="size-3 opacity-60" aria-hidden />
            </a>
          ) : null}

          {/* Attribution — a licence requirement, not decoration. */}
          <p className="text-[10px] text-slate-400">
            Data © OpenStreetMap contributors{details.wikidata ? " · Wikidata" : ""}
            {googleDetails || details.google_details ? " · Places data © Google" : ""}
            {satelliteHero && gallery.length === 0 ? " · Imagery © Mapbox" : ""}
          </p>
        </div>
      ) : null}
    </PlacePanel>
  );
}
