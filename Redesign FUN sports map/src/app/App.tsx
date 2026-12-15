import React, { Suspense, useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Loader2 } from "lucide-react";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import type { MapCameraRequest, VenueSelection } from "./components/mapboxMapTypes";
import { prefetchMapboxGl } from "./lib/mapboxCached";
import { FunOrbitLoader } from "./components/FunOrbitLoader";
import { useAuth } from "./contexts/AuthContext";
import { useIdleReady } from "../hooks/useIdleReady";

const MapboxMap = React.lazy(() =>
  import("./components/MapboxMap").then((m) => ({ default: m.MapboxMap }))
);
import { TopNavigation } from "./components/TopUI";
import { BottomCarousel } from "./components/BottomCarousel";
import { HudOrb } from "./components/hud/HudOrb";
import { PlayerBadge } from "./components/hud/PlayerBadge";
import { NearbyTracker } from "./components/hud/NearbyTracker";
import { LazyGameMenu, preloadGameMenu } from "./components/hud/LazyGameMenu";
import { useHudNavigation } from "./components/hud/useHudNavigation";
import { MAP_INBOX_PATH, type HudItemId } from "./components/hud/hudNav";
import { parseNearHint } from "./lib/gameFocusLink";
import { summarizeNearby } from "./lib/nearbyTracker";
import { venueSelectionFromProperties } from "./lib/venueSelection";
import type { SportsVenueGeoJSON } from "./lib/sportsVenueTypes";
import { useShopCartCount } from "../hooks/useShopCart";
import { SuggestedGamePrompt } from "./components/SuggestedGamePrompt";
const GameMessengerSheet = React.lazy(() =>
  import("./components/GameMessengerSheet").then((m) => ({ default: m.GameMessengerSheet }))
);
import type { MessengerThreadFocus, PlanRematchPayload } from "./components/GameMessengerSheet";
import type { CreateGamePrefill, CreateLocationSource } from "./components/CreateGameModal";
const CreateGameModal = React.lazy(() =>
  import("./components/CreateGameModal").then((m) => ({ default: m.CreateGameModal }))
);
import { toast } from "sonner";
import { AnimatePresence } from "motion/react";
import { venueDisplayName } from "./lib/venueInfoHelpers";
import { useIsNarrowViewport } from "../hooks/useIsNarrowViewport";
import { PLACE_PANEL_FRACTION, PLACE_PANEL_MIN_WIDTH_PX } from "./map/mapConfig";
import { FiltersModal, type FiltersState, DEFAULT_FILTERS } from "./components/FiltersModal";
import { useGeolocation, getLastKnownCoords } from "../hooks/useGeolocation";
import { prefetchFeed as prefetchFeedData } from "../lib/feedQueries";
import { prefetchShop } from "../lib/shop/shopQueries";
import { getSportDef } from "../lib/sportsCatalog";
import { prefetchChunk } from "../lib/staleChunk";
import { useNearbyMapQueries } from "../hooks/useNearbyMapQueries";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useNoteExpiryClock } from "../hooks/useNoteExpiryClock";
import { withoutExpiredNotes } from "../lib/noteLifetime";
import { useUnifiedSearch } from "../hooks/useUnifiedSearch";
import { SEARCH_DEBOUNCE_MS } from "../lib/searchConstants";
import type { ForwardGeocodeFeature } from "../lib/geocoding";
import { gamesMatchingSport, closestGame } from "../lib/sportSearch";
import type { DmInboxRow, GameInboxRow, ProfileNearbyRow, ProfileSearchRow } from "../lib/supabase";
import { useMyProfile } from "../hooks/useMyProfile";
import { useUserStats } from "../hooks/useUserStats";
import { useNotifications } from "../hooks/useNotifications";
import { useUnread } from "./contexts/UnreadContext";
import { supabase } from "../lib/supabase";
import { joinGame, leaveGame, deleteHostedGame, getGameLatLng, avatarIdToGlbUrl, startGame, endGame, fetchNotesNearby, fetchNoteById, fetchVenueById } from "../lib/api";
import { isPermissionDenied, friendlyRpcError } from "../lib/rpcErrors";
import { retryTransient } from "../lib/retryTransient";
import type { SignInGateAction } from "./components/SignInGate";
const SignInGate = React.lazy(() =>
  import("./components/SignInGate").then((m) => ({ default: m.SignInGate }))
);
import {
  fetchDirections,
  formatDirectionsSummary,
  type DirectionsProfile,
  type DirectionsResult,
  type NavigateToOptions,
} from "../lib/directions";
import { fetchMyDmInbox, getOrCreateDmThread } from "../lib/dmChat";
import { fetchMyGameInbox, sendGameMessage } from "../lib/gameChat";
import { visibilityEnumToLabel } from "../lib/gamePreferenceOptions";
import { sportEmoji } from "../lib/sportVisuals";
import type { GameRow, MapNoteRow } from "../lib/supabase";
import { filterGamesVisibleOnMap, isGameInLiveWindow } from "../lib/mapGameTimer";
import { useStableItems } from "../lib/stableItems";
import { gameMatchesFilters, countMatchingGames, deriveDefaultFiltersFromProfile, gameVisibleToViewer, parseRequirements } from "./lib/gameFilters";
import { SAME_GENDER_MATCH_TYPE } from "../lib/gamePreferenceOptions";
import { readLocationVisibility, writeLocationVisibility, type LocationVisibilityMode } from "../lib/locationVisibility";
import { readFollowedIds, writeFollowedIds } from "../lib/localFollows";
import { profileAuthPath, returnToForGame, returnToForNote, returnToForVenue } from "../lib/guestAccess";
import { forgetMapVenue, takeMapVenue, venueMapActionFrom, type VenueMapAction } from "../lib/venuePath";
import { updateMyPresence, fetchMyFollowedIds } from "../lib/api";
import { StarRating } from "./components/ui/StarRating";
import { NoteThreadDialog } from "./components/feed/NoteThreadDialog";
import {
  readStoredVenueSportIntent,
  venueIntentToSportFilter,
  writeStoredVenueSportIntent,
  type VenueSportIntent,
} from "./lib/venueSportIntent";

const DEFAULT_AVATAR_IMAGE = "/default-avatar.svg";

/**
 * Stable identity for "no nearby profiles yet".
 *
 * `nearbyProfiles ?? []` allocated a fresh array on every App render, and that
 * array is a dependency of MapboxMap's player-marker effect — so all 50 player
 * markers were torn down and hand-rebuilt (~30 createElement calls each) every
 * time anything in App re-rendered. Same pattern as EMPTY_GEOJSON in
 * lib/sportsVenues.ts.
 */
const EMPTY_PROFILES: ProfileNearbyRow[] = [];

const LOCATION_SEARCH_ZOOM = 12.5;
const FAR_SPORT_ZOOM = 11.5;
const EXTENDED_GAMES_RADIUS_KM = 120;

const APPLIED_FILTERS_KEY = "fun_applied_f_v2";
const FILTERS_SEEDED_KEY = "fun_applied_filters_seeded_v1";

/** A route currently drawn on the map, plus what the route chip needs to describe it. */
type ActiveRoute = DirectionsResult & {
  profile: DirectionsProfile;
  destLabel: string | null;
};

function readPersistedFilters(): FiltersState | null {
  try {
    const raw = localStorage.getItem(APPLIED_FILTERS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<FiltersState>;
    return { ...DEFAULT_FILTERS, ...p, sports: Array.isArray(p.sports) ? p.sports : [] };
  } catch {
    return null;
  }
}

function persistAppliedFilters(f: FiltersState) {
  try {
    localStorage.setItem(APPLIED_FILTERS_KEY, JSON.stringify(f));
  } catch {
    /* ignore */
  }
}

export default function App() {
  const { user, loading: authLoading } = useAuth();
  const currentUserId = user?.id ?? null;
  const secondaryReady = useIdleReady();
  const { coords: userCoords, error: locationError } = useGeolocation();
  // For this experiment: keep the app usable even if location is blocked.
  // (Browsers control permission prompts; we can't force "Allow", but we can fall back.)
  // Seed the fallback from the user's last known location (persisted across mounts)
  // so returning to the map (e.g. globe button) centers there immediately instead of
  // flashing Times Square while live geolocation resolves. Read once on mount.
  const lastKnownCoords = useMemo(() => getLastKnownCoords(), []);
  // Memoized so the last-resort literal doesn't mint a new object on every render —
  // this reference flows all the way down to the popups' directions lookups.
  const effectiveUserCoords = useMemo(
    () => userCoords ?? lastKnownCoords ?? { lat: 40.758, lng: -73.9855 }, // Times Square (first-ever visit only)
    [userCoords, lastKnownCoords]
  );

  /**
   * A *real* fix only, held in a ref so one-shot lookups can read it without
   * re-arming their effects. Deliberately not `effectiveUserCoords`: that falls
   * back to the Times Square literal, which would fabricate a distance rather
   * than admit it doesn't know one.
   */
  const realUserCoordsRef = useRef<{ lat: number; lng: number } | null>(null);
  useEffect(() => {
    realUserCoordsRef.current = userCoords ?? lastKnownCoords ?? null;
  }, [userCoords, lastKnownCoords]);

  /** Minute tick: drop expired untimed games from UI and refresh map countdown labels. */
  const [mapMinuteEpoch, setMapMinuteEpoch] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setMapMinuteEpoch((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearch = useDebouncedValue(searchQuery, SEARCH_DEBOUNCE_MS);
  const [mapSearchLocation, setMapSearchLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [mapSearchLocationName, setMapSearchLocationName] = useState<string | null>(null);
  /** Bumped when the user double-taps a spot: forces a fresh venue search even at the same center. */
  const [mapSearchEpoch, setMapSearchEpoch] = useState(0);
  const [sportFocus, setSportFocus] = useState<{ sport: string } | null>(null);
  const [mapCameraRequest, setMapCameraRequest] = useState<MapCameraRequest | null>(null);
  const mapCameraIdRef = useRef(0);
  const sportCameraSigRef = useRef("");
  const emptySportToastSportRef = useRef<string | null>(null);

  // An explicitly searched/tapped location outranks a lingering sport focus.
  const gamesFetchLat =
    mapSearchLocation?.lat ?? (sportFocus && userCoords ? userCoords.lat : effectiveUserCoords.lat);
  const gamesFetchLng =
    mapSearchLocation?.lng ?? (sportFocus && userCoords ? userCoords.lng : effectiveUserCoords.lng);

  const [appliedFilters, setAppliedFilters] = useState<FiltersState>(() => readPersistedFilters() ?? DEFAULT_FILTERS);
  const [filtersDraft, setFiltersDraft] = useState<FiltersState>(() => readPersistedFilters() ?? DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // sportFocus may auto-extend the games radius to 120km when a searched sport has 0 nearby games.
  // One-shot override per sportFocus session; user Apply always wins (single source of truth = appliedFilters).
  const [sportExtendRadius, setSportExtendRadius] = useState<number | null>(null);
  const sportExtendSessionRef = useRef<string | null>(null);
  const effectiveGamesRadiusKm = sportExtendRadius ?? appliedFilters.gamesRadiusKm;

  const notesErrorToastedRef = useRef(false);
  const refetchNotes = useCallback(async () => {
    // Guests get notes too, through the wrapper that returns public ones with no
    // author attached — a note about a court is about the court.
    const { data, error } = await fetchNotesNearby({
      lat: gamesFetchLat,
      lng: gamesFetchLng,
      // Keep notes roughly aligned with venue/game context so pins populate when the map area changes.
      radiusKm: Math.max(10, appliedFilters.venueRadiusKm),
      limit: 120,
    });
    if (error) {
      console.warn("[FUN] map notes fetch failed:", error.message);
      if (isPermissionDenied(error) && !notesErrorToastedRef.current) {
        notesErrorToastedRef.current = true;
        toast.error(friendlyRpcError(error, "Map Notes"));
      }
    }
    setMapNotes(data ?? []);
  }, [currentUserId, gamesFetchLat, gamesFetchLng, appliedFilters.venueRadiusKm]);

  const {
    games,
    profiles: nearbyProfiles,
    loading: nearbyLoading,
    refetch: refetchGames,
    gamesError,
  } = useNearbyMapQueries({
    gamesLat: gamesFetchLat,
    gamesLng: gamesFetchLng,
    gamesRadiusKm: effectiveGamesRadiusKm,
    profilesLat: userCoords?.lat ?? effectiveUserCoords.lat,
    profilesLng: userCoords?.lng ?? effectiveUserCoords.lng,
    athletesRadiusKm: appliedFilters.athletesRadiusKm,
    // Player locations are signed-in only (privacy); a guest's games come from
    // the anonymised wrapper, and neither viewer's results are cached for the other.
    viewerId: currentUserId,
  });
  const [venuesFetchLoading, setVenuesFetchLoading] = useState(false);
  const [filterApplySync, setFilterApplySync] = useState(false);
  const filterApplyStartedAtRef = useRef<number | null>(null);

  const handleVenuesFetchLoading = useCallback((loading: boolean) => {
    setVenuesFetchLoading(loading);
  }, []);

  /** Keep "Applying filters" visible briefly so fast API/venue updates still show feedback (React may batch loading toggles). */
  useEffect(() => {
    if (!filterApplySync) return;
    const idle = !nearbyLoading && !venuesFetchLoading;
    if (!idle) return;

    const minMs = 550;
    const started = filterApplyStartedAtRef.current ?? 0;
    const elapsed = Date.now() - started;
    const finish = () => {
      setFilterApplySync(false);
      filterApplyStartedAtRef.current = null;
    };

    if (elapsed < minMs) {
      const id = window.setTimeout(finish, minMs - elapsed);
      return () => window.clearTimeout(id);
    }
    finish();
  }, [filterApplySync, nearbyLoading, venuesFetchLoading]);

  const showMapLoadingBanner = venuesFetchLoading || filterApplySync;

  const {
    avatarId,
    avatarUrl,
    displayName,
    athleteProfile,
    gender: viewerGender,
  } = useMyProfile();

  /*
   * The "Games are hidden" card is gone with the rule it explained. Co-ed games
   * are visible to every viewer now — guests included — and only same-gender
   * games still need a gender on file (see
   * `20260922130000_guest_browse_read_paths.sql`). A map that shows games needs
   * no card apologising for showing none.
   */

  // Seed filter defaults from the user's profile prefs once (skill/age/matchType), filling only unset
  // fields. Guarded by localStorage so user Apply / persisted filters always win afterwards.
  const filtersSeededRef = useRef(false);
  useEffect(() => {
    if (filtersSeededRef.current) return;
    if (typeof localStorage === "undefined") return;
    if (localStorage.getItem(FILTERS_SEEDED_KEY)) return;
    if (localStorage.getItem(APPLIED_FILTERS_KEY)) {
      filtersSeededRef.current = true; // persisted override already exists; never seed over it
      return;
    }
    const seed = deriveDefaultFiltersFromProfile(athleteProfile);
    if (Object.keys(seed).length === 0) return; // wait until profile prefs load
    filtersSeededRef.current = true;
    localStorage.setItem(FILTERS_SEEDED_KEY, "1");
    setAppliedFilters((prev) => {
      const next = { ...prev };
      if (next.skillLevel === "Any" && seed.skillLevel) next.skillLevel = seed.skillLevel;
      if (next.ageRange === "Any" && seed.ageRange) next.ageRange = seed.ageRange;
      if (next.matchType === "Any" && seed.matchType) next.matchType = seed.matchType;
      persistAppliedFilters(next);
      return next;
    });
    setFiltersDraft((prev) => ({
      ...prev,
      skillLevel: prev.skillLevel === "Any" && seed.skillLevel ? seed.skillLevel : prev.skillLevel,
      ageRange: prev.ageRange === "Any" && seed.ageRange ? seed.ageRange : prev.ageRange,
      matchType: prev.matchType === "Any" && seed.matchType ? seed.matchType : prev.matchType,
    }));
  }, [athleteProfile]);
  const favoriteSport = athleteProfile.favoriteSport?.trim() ?? null;

  const [venueSportIntent, setVenueSportIntent] = useState<VenueSportIntent | null>(null);
  const [venueIntentReady, setVenueIntentReady] = useState(false);

  useEffect(() => {
    if (venueIntentReady) return;
    // A stored choice is the only thing that narrows the venue layer — the user picked it.
    //
    // The profile's favoriteSport used to seed this filter automatically, so a Soccer
    // favorite silently hid every tennis court, basketball court and untagged pitch on the
    // map, with no visible control saying why. A filter the user never chose is
    // indistinguishable from missing data. The favorite still pre-selects inside the venue
    // sport menu (see venueSportIntent prop) — it just no longer hides anything on its own.
    const stored = readStoredVenueSportIntent();
    setVenueSportIntent(stored !== undefined ? stored : null);
    setVenueIntentReady(true);
  }, [venueIntentReady]);
  const { stats } = useUserStats({ enabled: secondaryReady });
  const navigate = useNavigate();
  const location = useLocation();
  const navigationType = useNavigationType();
  const { notifications, markRead } = useNotifications({ enabled: secondaryReady });
  const unreadTotal = useUnread().total;
  // Counts belong to an account: a guest (or a sign-out mid-refresh) never shows one.
  const messagesUnreadCount = currentUserId ? unreadTotal : 0;
  const [locationVisibility, setLocationVisibility] = useState<LocationVisibilityMode>(() => readLocationVisibility());
  // DB-backed follows (seeded from any legacy localStorage set for instant first paint).
  const [followedIds, setFollowedIds] = useState<Set<string>>(() => readFollowedIds());
  const presenceHeartbeatAtRef = useRef(0);
  const [selectedGame, setSelectedGame] = useState<GameRow | null>(null);
  const [selectedVenue, setSelectedVenue] = useState<VenueSelection | null>(null);
  // A shown route outlives the popup that started it — it is only cleared from the route chip's ✕.
  const [activeRoute, setActiveRoute] = useState<ActiveRoute | null>(null);

  const handleNavigateTo = useCallback(
    async (dest: { lat: number; lng: number }, opts?: NavigateToOptions) => {
      const from = userCoords ?? lastKnownCoords;
      if (!from) return;
      // Popups already fetched this exact route for their ETA label; reuse it when it's ready.
      const data = opts?.result ?? (await fetchDirections({ from, to: dest, profile: "walking" })).data;
      if (data?.geometry) {
        setActiveRoute({ ...data, profile: "walking", destLabel: opts?.label ?? null });
      }
    },
    [userCoords, lastKnownCoords]
  );

  /** Tooltip for the rail's clear-route button; non-null is also the "a route is drawn" signal. */
  const routeSummary = activeRoute
    ? `${formatDirectionsSummary(activeRoute.profile, activeRoute)}${
        activeRoute.destLabel ? ` to ${activeRoute.destLabel}` : ""
      }`
    : null;
  const [gamePopupRequest, setGamePopupRequest] = useState<{ nonce: number; gameId: string } | null>(null);
  const openGamePopupNonceRef = useRef(0);
  const [createGameOpen, setCreateGameOpen] = useState(false);
  /** Which half the create sheet opens on — the venue card can ask for "note". */
  const [createGameKind, setCreateGameKind] = useState<"game" | "note">("game");
  const [createGameCoords, setCreateGameCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [createGameLocationLabel, setCreateGameLocationLabel] = useState<string | null>(null);
  /** Where the create panel's spot came from — decides how its location card reads. */
  const [createGameSource, setCreateGameSource] = useState<CreateLocationSource>("pin");
  /** The venue the create panel was opened from, for its "Back to <venue>" arrow. */
  const [createFromVenue, setCreateFromVenue] = useState<VenueSelection | null>(null);
  /** The game the create form is editing, when the host pressed Edit on it. */
  const [editingGame, setEditingGame] = useState<GameRow | null>(null);
  /** The map's venue or game panel is open (reported by MapboxMap). */
  const [mapPlacePanelOpen, setMapPlacePanelOpen] = useState(false);
  const narrowViewport = useIsNarrowViewport();
  const [createGamePrefill, setCreateGamePrefill] = useState<CreateGamePrefill | null>(null);
  const [joinedGameIds, setJoinedGameIds] = useState<Set<string>>(new Set());
  const [hostGameIds, setHostGameIds] = useState<Set<string>>(new Set());
  const [substituteGameIds, setSubstituteGameIds] = useState<Set<string>>(new Set());
  const [messagesOpen, setMessagesOpen] = useState(false);
  /**
   * Both sheets are code-split, but rendering them closed still downloads and
   * mounts them (107KB together) while the map is fetching mapbox-gl and its
   * tiles. Mount on first open instead, and keep them mounted afterwards so the
   * close animation and their internal state survive.
   */
  const [messengerMounted, setMessengerMounted] = useState(false);
  useEffect(() => {
    if (messagesOpen) setMessengerMounted(true);
  }, [messagesOpen]);
  const [messengerFocus, setMessengerFocus] = useState<MessengerThreadFocus | null>(null);
  const [mapNotes, setMapNotes] = useState<MapNoteRow[]>([]);
  // A note leaves the map when it ends (its author's choice), even if nothing refetches.
  const noteClockMs = useNoteExpiryClock(mapNotes);
  const liveMapNotes = withoutExpiredNotes(mapNotes, noteClockMs);
  const [activeMapNote, setActiveMapNote] = useState<MapNoteRow | null>(null);
  /**
   * Stable across renders because MapboxMap lists it in the dependency array of
   * the note-marker effect: an inline arrow here rebuilt every note marker
   * (each one re-parsing an inline SVG through innerHTML) on every App render.
   */
  const handleOpenNoteThread = useCallback((note: MapNoteRow) => setActiveMapNote(note), []);
  /** Idle prefetch so opening Messages isn't blocked by cold RPCs. */
  const [gameInboxBootstrap, setGameInboxBootstrap] = useState<GameInboxRow[] | null>(null);
  /**
   * Bumped whenever a game's lifecycle changes under us (started, ended).
   *
   * The messenger only reloads its inbox when the sheet opens on the list, so a
   * host who ended a game from inside its own thread kept reading a cached row
   * that still said `live`. The inbox row is what the thread header reasons with,
   * so invalidating it is the whole fix.
   */
  const [gameLifecycleEpoch, setGameLifecycleEpoch] = useState(0);
  const [dmInboxBootstrap, setDmInboxBootstrap] = useState<DmInboxRow[] | null>(null);
  const [satelliteOn, setSatelliteOn] = useState(false);
  const [liveNowOpen, setLiveNowOpen] = useState(false);
  const [centerOnUserTrigger, setCenterOnUserTrigger] = useState(0);

  // Notes: fetch nearby whenever the map's "games center" changes (deferred until idle).
  useEffect(() => {
    if (!secondaryReady) return;
    void refetchNotes();
  }, [refetchNotes, secondaryReady]);

  /**
   * The game a `focusGameId` link names, while the map looks for it.
   *
   * The map only holds games near its centre, but the feed lists them up to 120 km
   * away and an invite can be anywhere — so for a game outside the loaded area the
   * link did nothing at all, and stayed in the URL. Now it finds where the game is
   * and moves the map there; when that area's games arrive, the effect below runs
   * again and opens it.
   */
  const focusLookupRef = useRef<string | null>(null);
  /**
   * The game a link opened. Shown even when the map's preferences — filters, a sport search, Live —
   * would hide it, so the card the person asked for actually opens; never past who may see it.
   */
  const [pinnedGameId, setPinnedGameId] = useState<string | null>(null);
  /** Each focus link is its own attempt: a give-up timer belongs to the attempt that set it. */
  const focusAttemptRef = useRef(0);
  const focusGiveUpTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(focusGiveUpTimerRef.current), []);

  // Deep link from Feed → map game focus.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const gid = params.get("focusGameId");
    if (!gid) return;
    setPinnedGameId(gid);
    const game = games.find((g) => g.id === gid);
    if (!game) {
      // Not loaded *yet* is not the same as off the map: on a cold start the list
      // is empty until the first fetch lands, and a game nearby is about to be in
      // it. Decide only once this area's games are in.
      if (nearbyLoading) return;
      if (focusLookupRef.current === gid) return;
      focusLookupRef.current = gid;
      window.clearTimeout(focusGiveUpTimerRef.current);
      const attempt = ++focusAttemptRef.current;
      const giveUp = () => {
        const qs = new URLSearchParams(window.location.search);
        // Found meanwhile, superseded by another link (even to the same game), or the person has
        // moved on: nothing to say.
        if (
          focusAttemptRef.current !== attempt ||
          focusLookupRef.current !== gid ||
          window.location.pathname !== "/" ||
          qs.get("focusGameId") !== gid
        ) {
          return;
        }
        focusLookupRef.current = null;
        toast("That game isn't on the map anymore", { description: "It may have ended or been removed." });
        qs.delete("focusGameId");
        qs.delete("near");
        qs.delete("chat");
        navigate({ pathname: "/", search: qs.toString() ? `?${qs.toString()}` : "" }, { replace: true });
      };
      // A link that says where the game is (Nearby's cards) needs no lookup — and a guest can't
      // make one: `get_game_lat_lng` is for members.
      const near = parseNearHint(params.get("near"));
      void (near ? Promise.resolve(near) : getGameLatLng(gid)).then((coords) => {
        if (focusLookupRef.current !== gid) return;
        if (!coords) {
          giveUp();
          return;
        }
        setMapSearchLocation(coords);
        handleCenterOnCoords(coords);
        // Located but never loaded (ended, cancelled, not visible to you): say so
        // rather than leave the map silently somewhere else.
        focusGiveUpTimerRef.current = window.setTimeout(giveUp, 12_000);
      });
      return;
    }
    focusLookupRef.current = null;
    window.clearTimeout(focusGiveUpTimerRef.current);
    // Ensure venues + notes fetch around the deep-linked point (otherwise the map can look empty).
    setMapSearchLocation({ lat: game.lat, lng: game.lng });
    setMapSearchLocationName(game.location_label?.trim() || null);
    handleCenterOnCoords({ lat: game.lat, lng: game.lng });
    openGamePopupNonceRef.current += 1;
    setGamePopupRequest({ nonce: openGamePopupNonceRef.current, gameId: game.id });
    // `&chat=1` from a feed card's Chat button: the messenger lives here, not in
    // the feed, so the link has to be able to ask for the thread as well as the pin.
    if (params.get("chat") === "1") {
      setMessengerFocus({
        kind: "game",
        gameId: game.id,
        title: game.title,
        sport: game.sport,
        startsAt: game.starts_at,
        endsAt: game.ends_at ?? null,
        endedAt: game.ended_at ?? null,
        liveStartedAt: game.live_started_at ?? null,
        status: game.status,
        durationMinutes: game.duration_minutes ?? null,
        createdAt: game.created_at,
        participantCount: game.participant_count,
        spotsRemaining: game.spots_remaining,
        createdBy: game.created_by,
        visibility: game.visibility ?? null,
        lat: game.lat,
        lng: game.lng,
        locationLabel: game.location_label ?? null,
      });
      setMessagesOpen(true);
      params.delete("chat");
    }
    params.delete("focusGameId");
    params.delete("near");
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" }, { replace: true });
  }, [games, nearbyLoading, location.pathname, location.search, navigate]);

  /**
   * The note a `focusNoteId` link is fetching. Without it, a note that could not be
   * fetched (deleted, say, after its "new replies" alert went out) was fetched
   * again on every notes refresh, and the link stayed in the URL with nothing on
   * screen to say why.
   */
  const noteLookupRef = useRef<string | null>(null);

  // Deep link from Feed / messenger → map note focus (centers + opens dialog).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const nid = params.get("focusNoteId");
    if (!nid) return;
    const note = liveMapNotes.find((n) => n.id === nid);
    if (!note) {
      if (noteLookupRef.current === nid) return;
      noteLookupRef.current = nid;
      // Note may be outside the current radius cache (e.g. Feed-only far note).
      // Fetch it directly so the map can fly to the creation location.
      void fetchNoteById(nid, realUserCoordsRef.current).then((r) => {
        noteLookupRef.current = null;
        if (r.error || !r.data) {
          toast("That note isn't on the map anymore", {
            description: "It has ended, or its author removed it.",
          });
          params.delete("focusNoteId");
          navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" }, { replace: true });
          return;
        }
        setMapNotes((prev) => (prev.some((n) => n.id === r.data!.id) ? prev : [...prev, r.data!]));
        // Ensure venues + notes fetch around the deep-linked point.
        setMapSearchLocation({ lat: r.data.lat, lng: r.data.lng });
        setMapSearchLocationName(r.data.place_name?.trim() || "Pinned note");
        handleCenterOnCoords({ lat: r.data.lat, lng: r.data.lng });
        setActiveMapNote(r.data);
        params.delete("focusNoteId");
        navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" }, { replace: true });
      });
      return;
    }
    // Ensure venues + notes fetch around the deep-linked point.
    setMapSearchLocation({ lat: note.lat, lng: note.lng });
    setMapSearchLocationName(note.place_name?.trim() || "Pinned note");
    handleCenterOnCoords({ lat: note.lat, lng: note.lng });
    setActiveMapNote(note);
    params.delete("focusNoteId");
    navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" }, { replace: true });
  }, [liveMapNotes, location.pathname, location.search, navigate, refetchNotes]);

  // Deep link from a shop product ("Find a basketball game near you") → the map focused
  // on that sport, exactly as if it had been picked in the map search. Unknown ids are
  // dropped: the parameter comes from a URL anyone can edit.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const raw = params.get("sport");
    if (raw == null) return;
    params.delete("sport");
    const def = getSportDef(raw);
    if (def) {
      setSportFocus({ sport: def.id });
      setSearchQuery("");
      setMapSearchLocation(null);
      setMapSearchLocationName(null);
    }
    navigate(
      { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
      { replace: true },
    );
  }, [location.search, location.pathname, navigate]);

  /**
   * Back from a venue's own page lands here with that venue remembered (the map unmounted
   * when the page opened): reopen its panel, through the same deep link a shared link uses.
   * Any other arrival — a link, a tab, a fresh load of another path — forgets it.
   */
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const linked = params.has("focusVenueId") || params.has("focusGameId") || params.has("focusNoteId");
    const back = navigationType === "POP" && !linked ? takeMapVenue() : null;
    if (!back) {
      forgetMapVenue();
      return;
    }
    params.set("focusVenueId", back);
    navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true });
    // Once, on arrival: later navigations within the map are not "coming back".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * What the venue page asked the map to do once the venue is open (`&then=`): the route,
   * the create form and the note form live here, not on the page. Run by an effect further
   * down, after the handlers it needs exist.
   */
  const [pendingVenueAction, setPendingVenueAction] = useState<{
    venue: VenueSelection;
    action: VenueMapAction;
  } | null>(null);

  // Deep link from Feed Hot Picks, a venue page or a shared link → map venue focus
  // (centers + opens the venue panel), optionally followed by `&then=route|create|note`.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const vid = params.get("focusVenueId");
    if (!vid) return;
    const then = venueMapActionFrom(params.get("then"));
    const strip = () => {
      params.delete("focusVenueId");
      params.delete("then");
      navigate(
        { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
        { replace: true },
      );
    };
    void fetchVenueById(vid).then((r) => {
      if (r.error || !r.data) {
        // It used to strip the link and leave the map as it was, without a word.
        toast("Couldn't open that venue", { description: "Try it again from the map." });
        strip();
        return;
      }
      const venue = r.data;
      // Ensure venues + notes fetch around the deep-linked point.
      setMapSearchLocation({ lat: venue.center.lat, lng: venue.center.lng });
      setMapSearchLocationName(venue.name?.trim() || "Venue");
      handleCenterOnCoords({ lat: venue.center.lat, lng: venue.center.lng });
      setSelectedVenue(venue);
      if (then) setPendingVenueAction({ venue, action: then });
      strip();
    });
  }, [location.pathname, location.search, navigate]);

  // Deep link from public profile Message → open / create Direct DM thread.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const otherId = params.get("dm")?.trim() ?? "";
    if (!otherId) return;

    const strip = () => {
      params.delete("dm");
      navigate(
        { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
        { replace: true },
      );
    };

    if (authLoading) return;

    if (!currentUserId) {
      navigate(profileAuthPath("signin"), { replace: true, state: { from: location } });
      return;
    }

    if (otherId === currentUserId) {
      toast.error("That's your own profile — pick someone else to message.");
      strip();
      return;
    }

    let cancelled = false;
    void (async () => {
      const { threadId, error } = await getOrCreateDmThread(otherId);
      if (cancelled) return;
      if (error || !threadId) {
        toast.error(error?.message ?? "Couldn't start a direct message.");
        strip();
        return;
      }

      const inboxRes = await fetchMyDmInbox();
      if (cancelled) return;
      const rows = inboxRes.data ?? [];
      setDmInboxBootstrap(rows);
      const row = rows.find((r) => r.thread_id === threadId);
      setMessengerFocus({
        kind: "dm",
        threadId,
        otherUserId: otherId,
        displayName: row?.display_name ?? null,
        avatarUrl: row?.avatar_url ?? null,
      });
      setMessagesOpen(true);
      strip();
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, currentUserId, location.pathname, location.search, navigate]);

  // Presence heartbeat: sync location + chosen visibility mode (throttled 30s).
  // Mode changes fire an immediate update via onLocationVisibilityChange.
  useEffect(() => {
    if (!userCoords || !currentUserId) return;
    const now = Date.now();
    if (now - presenceHeartbeatAtRef.current < 30_000) return;
    presenceHeartbeatAtRef.current = now;
    void updateMyPresence({ lat: userCoords.lat, lng: userCoords.lng, mode: locationVisibility });
  }, [userCoords, currentUserId, locationVisibility]);

  // Who you follow, from the database, into the local copy that chat trust and the people
  // carousel read. The database is the only source: this used to push the local copy back up at
  // every sign-in (a one-time import of the pre-June local follows that never stopped running),
  // which undid unfollows made on another device and turned requests to private players into
  // accepted follows. Accepted follows only; a failed read keeps the copy as it was.
  useEffect(() => {
    if (!currentUserId) return;
    let cancelled = false;
    void fetchMyFollowedIds().then(({ data, error }) => {
      if (cancelled || error) return;
      setFollowedIds(data);
      writeFollowedIds(data);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  // Set + persist presence mode and push it to the server immediately (used by the
  // visibility toggle and the ghost banner; the GPS heartbeat above re-asserts it).
  const applyVisibilityMode = useCallback(
    (mode: LocationVisibilityMode) => {
      setLocationVisibility(mode);
      writeLocationVisibility(mode);
      if (userCoords && currentUserId) {
        presenceHeartbeatAtRef.current = Date.now();
        void updateMyPresence({ lat: userCoords.lat, lng: userCoords.lng, mode });
      }
    },
    [userCoords, currentUserId]
  );

  useEffect(() => {
    prefetchMapboxGl();
  }, []);

  /**
   * Have the account screen ready before anyone reaches for it.
   *
   * React Router wraps navigation in `startTransition`, so a route whose chunk
   * has not been fetched leaves the current screen up with no feedback at all —
   * which is exactly what "tapping Sign up does nothing" was. Fetching it while
   * the map is idle costs a few KB and removes the wait entirely.
   */
  const prefetchAccountScreen = useCallback(() => {
    return currentUserId ? import("./pages/Profile") : import("./pages/GuestProfile");
  }, [currentUserId]);
  /**
   * The feed is the other route reachable in one tap from the map: its chunk, and
   * the first lists it shows. The data lands in the entries Feed reads on its first
   * render, and from the position it will read (`getLastKnownCoords` is where
   * `useApproxLocation` starts), so the page opens on rows instead of skeletons.
   */
  const prefetchFeed = useCallback(() => {
    if (currentUserId) prefetchFeedData(currentUserId, getLastKnownCoords());
    return import("./pages/Feed");
  }, [currentUserId]);
  // Intent only (hover / press), never on idle: most map visitors never open the shop.
  // Keyed on the member's sports so it warms exactly the storefront ShopHome will read.
  const shopSports = currentUserId ? (athleteProfile.primarySports ?? []) : [];
  const prefetchShopScreen = useCallback(() => {
    prefetchShop(shopSports);
    return import("./pages/shop/ShopHome");
  }, [shopSports]);
  // Again when the first fix lands: it is persisted as the last known position, so
  // the feed will query from there, and a prefetch from last session's spot would miss.
  const hasLocationFix = userCoords != null;
  useEffect(() => {
    if (!secondaryReady) return;
    prefetchChunk(prefetchAccountScreen);
    if (currentUserId) prefetchChunk(prefetchFeed); // guests get the sign-up sheet, not the route
  }, [secondaryReady, prefetchAccountScreen, prefetchFeed, currentUserId, hasLocationFix]);

  // Guests get a friendly "sign in to continue" sheet instead of a hard redirect.
  const [signInGate, setSignInGate] = useState<SignInGateAction | null>(null);
  const [signInGateReturnTo, setSignInGateReturnTo] = useState<string | null>(null);
  const ensureSession = useCallback(
    async (action: SignInGateAction = "join", returnTo?: string | null): Promise<boolean> => {
      if (currentUserId) return true;
      const { data: { session } } = await supabase!.auth.getSession();
      if (session?.user) return true;
      setSignInGateReturnTo(returnTo ?? null);
      setSignInGate(action);
      return false;
    },
    [currentUserId]
  );

  /** Start a game or leave a note at a venue: check first, swap second. */
  const openCreateAtVenue = useCallback(
    async (venue: VenueSelection, kind: "game" | "note") => {
      // A guest's sign-in sheet opens over the venue they were looking at, and brings
      // them back to it.
      if (!(await ensureSession("create", returnToForVenue(venue.id)))) return;
      setSelectedVenue(null);
      setCreateGameCoords({ lat: venue.center.lat, lng: venue.center.lng });
      setCreateGameLocationLabel(venueDisplayName(venue));
      setCreateGameSource("venue");
      setCreateFromVenue(venue);
      setCreateGameKind(kind);
      setCreateGameOpen(true);
    },
    [ensureSession]
  );

  useEffect(() => {
    if (!pendingVenueAction) return;
    const { venue, action } = pendingVenueAction;
    setPendingVenueAction(null);
    if (action === "create" || action === "note") {
      void openCreateAtVenue(venue, action === "create" ? "game" : "note");
      return;
    }
    if (!(userCoords ?? lastKnownCoords)) {
      toast("Turn on location to see the route", {
        description: "The venue is open on the map — Directions in its panel works without it.",
      });
      return;
    }
    void handleNavigateTo(
      { lat: venue.center.lat, lng: venue.center.lng },
      { label: venueDisplayName(venue) }
    );
  }, [pendingVenueAction, openCreateAtVenue, handleNavigateTo, userCoords, lastKnownCoords]);

  /**
   * `?host=1` — "Host one", from the feed's empty state.
   *
   * The useful reply to "nobody is playing your sport near you" is the button
   * that fixes it, and the button has to land on a create sheet rather than on
   * the map with a hint. Uses the viewer's own position, which is the only spot
   * this link can mean.
   */
  const hostHandledRef = useRef<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    // `?host=1` opens the create sheet for a game, `?host=note` for a map note (the feed's composer).
    const hostKind = params.get("host");
    if (hostKind !== "1" && hostKind !== "note") return;
    // Once per link: a new position must not open the sheet a second time.
    if (hostHandledRef.current === location.key) return;
    const strip = () => {
      params.delete("host");
      navigate(
        { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
        { replace: true },
      );
    };
    const here = userCoords ?? lastKnownCoords ?? null;
    if (!here) {
      // No fix yet: keep the request, and this runs again when one arrives. Only when the
      // position can't be had does the link give up — and then it says why.
      if (!locationError) return;
      hostHandledRef.current = location.key;
      toast(hostKind === "note" ? "Couldn't drop a note here" : "Couldn't start a game here", {
        description: "Turn on location — a note and a game are pinned where you are.",
      });
      strip();
      return;
    }
    hostHandledRef.current = location.key;
    void (async () => {
      // A guest signs in and comes back to this same request, which then opens the sheet.
      if (!(await ensureSession(hostKind === "note" ? "note" : "create", `/?host=${hostKind}`))) {
        strip();
        return;
      }
      setCreateGameCoords({ lat: here.lat, lng: here.lng });
      setCreateGameLocationLabel(null);
      setCreateGameSource("here");
      setCreateFromVenue(null);
      setCreateGameKind(hostKind === "note" ? "note" : "game");
      setCreateGameOpen(true);
      strip();
    })();
  }, [location.pathname, location.search, location.key, navigate, ensureSession, userCoords, lastKnownCoords, locationError]);


  const reloadJoinedGameIds = useCallback(async () => {
    if (!supabase || !currentUserId) return;
    // Retried: this is where host identity comes from. Losing it to a blip on first load
    // makes you look like a stranger to your own games — no Start, no Delete, no chat.
    const { data } = await retryTransient(() =>
      supabase!.from("game_participants").select("game_id, role").eq("user_id", currentUserId),
    );
    if (data) {
      setJoinedGameIds(new Set(data.map((r) => r.game_id)));
      setHostGameIds(new Set(data.filter((r) => r.role === "host").map((r) => r.game_id)));
      setSubstituteGameIds(new Set(data.filter((r) => r.role === "substitute").map((r) => r.game_id)));
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!secondaryReady) return;
    void reloadJoinedGameIds();
  }, [reloadJoinedGameIds, secondaryReady]);

  const handlePickGeocode = (f: ForwardGeocodeFeature) => {
    setMapSearchLocation({ lat: f.center[1], lng: f.center[0] });
    setMapSearchLocationName(f.place_name?.split(',')[0]?.trim() ?? null);
    setSearchQuery("");
    setSportFocus(null);
    // Same "explicit commit" treatment as double-tap: bump the epoch so stale venue
    // coverage/pins are cleared and the debounce is skipped instead of waiting on the
    // fly animation + a full debounce cycle before venues near the new spot show up.
    setMapSearchEpoch((n) => n + 1);
    mapCameraIdRef.current += 1;
    setMapCameraRequest({
      id: mapCameraIdRef.current,
      kind: "fly",
      lat: f.center[1],
      lng: f.center[0],
      zoom: LOCATION_SEARCH_ZOOM,
    });
  };

  const handlePickSport = (sport: string) => {
    setSportFocus({ sport });
    setSearchQuery("");
    setMapSearchLocation(null);
    setMapSearchLocationName(null);
  };

  const handlePickPerson = (p: ProfileSearchRow) => {
    setSearchQuery("");
    setMapSearchLocation(null);
    setMapSearchLocationName(null);
    setSportFocus(null);
    navigate(`/athlete/${p.profile_id}`);
  };

  const clearMapSearch = () => {
    setSearchQuery("");
    setMapSearchLocation(null);
    setMapSearchLocationName(null);
    setSportFocus(null);
    setSportExtendRadius(null);
    sportExtendSessionRef.current = null;
  };

  const handleCenterOnUser = () => {
    if (userCoords) {
      setMapSearchLocation(null);
      setMapSearchLocationName(null);
      setCenterOnUserTrigger((n) => n + 1);
      // Recenter should also refresh nearby content (games + notes).
      refetchGames();
      void refetchNotes();
    }
  };

  /** Resolves true once joined, so the button can say so before the refetch lands. */
  const handleJoinGame = async (gameId: string): Promise<boolean> => {
    const ok = await ensureSession("join", returnToForGame(gameId));
    if (!ok) return false;
    const result = await joinGame(gameId);
    if (result.error) {
      toast.error("Couldn't join game", { description: result.error.message });
      return false;
    }
    await reloadJoinedGameIds();
    refetchGames();
    return true;
  };

  const handleLeaveGame = async (gameId: string): Promise<Error | null> => {
    const ok = await ensureSession("join", returnToForGame(gameId));
    if (!ok) return new Error("Sign in to leave this game.");

    const err = await leaveGame(gameId);
    if (err) return err;

    await reloadJoinedGameIds();
    refetchGames();

    // The thread is gone, but the messenger isn't: drop back to the inbox rather than
    // shutting the whole sheet, which reads as the app closing itself on you.
    if (messengerFocus?.kind === "game" && messengerFocus.gameId === gameId) {
      setMessengerFocus(null);
    }
    return null;
  };

  const handleDeleteHostedGame = async (game: GameRow): Promise<boolean> => {
    const ok = await ensureSession();
    if (!ok) return false;
    const err = await deleteHostedGame(game.id);
    if (err) {
      return false;
    }
    await reloadJoinedGameIds();
    refetchGames();
    if (selectedGame?.id === game.id) setSelectedGame(null);
    // Same as leaving: return to the inbox, don't yank the messenger shut.
    if (messengerFocus?.kind === "game" && messengerFocus.gameId === game.id) {
      setMessengerFocus(null);
    }
    return true;
  };

  const handleStartHostedGame = async (game: GameRow) => {
    const ok = await ensureSession();
    if (!ok) return;
    const err = await startGame(game.id);
    if (err) {
      // Silence here was the bug: the button stopped spinning, the game never
      // went live, and nothing said why — including when the RPC is simply not
      // deployed, which is a message the host can act on.
      toast.error("Couldn't start the game", { description: err.message });
      return;
    }
    refetchGames();
    setGameLifecycleEpoch((n) => n + 1);
  };

  const handleEndHostedGame = async (game: GameRow) => {
    const ok = await ensureSession();
    if (!ok) return;
    const err = await endGame(game.id);
    if (err) {
      // Same hole as Start, and worse: a swallowed failure here leaves a game
      // that everyone still sees as live, with no sign anything went wrong.
      toast.error("Couldn't end the game", { description: err.message });
      return;
    }
    await reloadJoinedGameIds();
    refetchGames();
    setGameLifecycleEpoch((n) => n + 1);
    if (selectedGame?.id === game.id) setSelectedGame(null);
    // Ending your own game used to shut the whole messenger, which is the one place
    // the game still has anything to say: this is where the squad agrees it happened
    // and where a rematch gets organised. Return to the inbox, the way leaving and
    // deleting already do, and let the refreshed row move the thread to Past games.
    if (messengerFocus?.kind === "game" && messengerFocus.gameId === game.id) {
      setMessengerFocus(null);
    }
  };

  const handleOpenGameFromCard = (game: GameRow) => {
    // 1) Center camera on the game's location.
    mapCameraIdRef.current += 1;
    setMapCameraRequest({
      id: mapCameraIdRef.current,
      kind: "fly",
      lat: game.lat,
      lng: game.lng,
      zoom: 16,
    });

    // 2) Trigger the popup to open once the camera arrives (or immediately).
    openGamePopupNonceRef.current += 1;
    setGamePopupRequest({ nonce: openGamePopupNonceRef.current, gameId: game.id });
  };

  const handleOpenUserProfile = (userId: string) => {
    navigate(`/athlete/${userId}`);
  };

  const handleCenterOnCoords = (coords: { lat: number; lng: number }) => {
    mapCameraIdRef.current += 1;
    setMapCameraRequest({
      id: mapCameraIdRef.current,
      kind: "fly",
      lat: coords.lat,
      lng: coords.lng,
      zoom: 16,
    });
  };

  const searchAnchorLat = gamesFetchLat;
  const searchAnchorLng = gamesFetchLng;

  /**
   * Games the map would actually show (TTL + filters + visibility), before sport-focus.
   * Sport search "N games in current radius" must use this — not the raw RPC list — or
   * expired untimed pickups (still `status=open`, `ends_at` null) inflate the count while
   * filterGamesVisibleOnMap has already dropped their pins.
   */
  const mapCountableGames = useMemo(() => {
    let list = filterGamesVisibleOnMap(games, Date.now());
    list = list.filter((g) => gameMatchesFilters(g, appliedFilters, viewerGender));
    list = list.filter((g) => gameVisibleToViewer(g, currentUserId, followedIds));
    return list;
  }, [games, appliedFilters, mapMinuteEpoch, currentUserId, followedIds, viewerGender]);

  const unifiedSearch = useUnifiedSearch({
    debouncedQuery: debouncedSearch,
    anchorLat: searchAnchorLat,
    anchorLng: searchAnchorLng,
    excludeUserId: currentUserId,
    games: mapCountableGames,
    includePeople: !!currentUserId,
  });

  useEffect(() => {
    // New sport-focus session (incl. clearing): drop any prior auto-extend & re-arm the one-shot.
    setSportExtendRadius(null);
    sportExtendSessionRef.current = null;
  }, [sportFocus?.sport]);

  useEffect(() => {
    if (!sportFocus || !userCoords || nearbyLoading) return;
    if (sportExtendSessionRef.current === sportFocus.sport) return; // already resolved this session
    const matching = gamesMatchingSport(mapCountableGames, sportFocus.sport);
    if (matching.length === 0 && effectiveGamesRadiusKm < EXTENDED_GAMES_RADIUS_KM) {
      sportExtendSessionRef.current = sportFocus.sport;
      setSportExtendRadius(EXTENDED_GAMES_RADIUS_KM);
    }
  }, [sportFocus, mapCountableGames, nearbyLoading, effectiveGamesRadiusKm, userCoords]);

  useEffect(() => {
    if (!sportFocus || !userCoords || nearbyLoading) return;
    const matching = gamesMatchingSport(mapCountableGames, sportFocus.sport);
    if (matching.length === 0) {
      if (
        effectiveGamesRadiusKm >= EXTENDED_GAMES_RADIUS_KM &&
        emptySportToastSportRef.current !== sportFocus.sport
      ) {
        emptySportToastSportRef.current = sportFocus.sport;
        toast(`No ${sportFocus.sport} games within ${EXTENDED_GAMES_RADIUS_KM} km yet`, {
          description: "Be the first to host one.",
        });
      }
      return;
    }
    const minD = Math.min(...matching.map((g) => g.distance_km));
    const sig = `${sportFocus.sport}:${matching
      .map((g) => g.id)
      .sort()
      .join(",")}:${effectiveGamesRadiusKm}:${minD.toFixed(3)}`;
    if (sportCameraSigRef.current === sig) return;
    sportCameraSigRef.current = sig;

    mapCameraIdRef.current += 1;
    const id = mapCameraIdRef.current;

    if (minD > 5) {
      const c = closestGame(matching)!;
      setMapCameraRequest({
        id,
        kind: "fly",
        lat: c.lat,
        lng: c.lng,
        zoom: FAR_SPORT_ZOOM,
      });
    } else {
      const coordinates: [number, number][] = matching.map((g) => [g.lng, g.lat]);
      coordinates.push([userCoords.lng, userCoords.lat]);
      setMapCameraRequest({ id, kind: "fitBounds", coordinates });
    }
  }, [sportFocus, mapCountableGames, nearbyLoading, effectiveGamesRadiusKm, userCoords]);

  const displayGames = useMemo(() => {
    let list = mapCountableGames;
    // Precedence = intersection: TopUI search (sportFocus) AND applied filters must both pass.
    if (sportFocus) list = gamesMatchingSport(list, sportFocus.sport);
    return list;
  }, [mapCountableGames, sportFocus]);


  // Live preview for the FiltersModal footer — uses the draft, not appliedFilters.
  const filtersPreviewCount = useMemo(
    () => countMatchingGames(filterGamesVisibleOnMap(games, Date.now()), filtersDraft, viewerGender),
    [games, filtersDraft, mapMinuteEpoch, viewerGender]
  );

  // Surface hard errors (location / DB) as brief transient toasts instead of persistent map banners.
  useEffect(() => {
    if (locationError && userCoords == null) {
      toast("Location unavailable — using a default spot. Allow location for accurate nearby games.");
    }
  }, [locationError, userCoords]);

  useEffect(() => {
    if (!gamesError) return;
    // A permission error here means get_games_nearby isn't granted to the caller's
    // role — not a "database setup" problem the user can act on. Keep the console
    // hint for devs, show the user something calm and accurate.
    if (isPermissionDenied({ message: gamesError })) {
      console.warn("[FUN] get_games_nearby permission denied — is anon/authenticated EXECUTE granted?", gamesError);
      toast.error("Couldn't load nearby games right now. Please try again shortly.");
    } else {
      toast.error("Couldn't load games. Check your connection, then refresh.");
    }
  }, [gamesError]);

  const liveStripGames = useMemo(() => {
    const now = Date.now();
    return displayGames.filter((g) => isGameInLiveWindow(g, now));
  }, [displayGames, mapMinuteEpoch]);

  // Stable identity while the contents are unchanged. Every list above is
  // re-derived on the 60s tick, and this array is a dependency of MapboxMap's
  // marker effects — so without this, a minute passing rebuilt every DOM marker
  // and its React root to redraw exactly what was already on screen.
  const pinnedGame = useMemo(() => {
    if (!pinnedGameId) return null;
    const g = games.find((x) => x.id === pinnedGameId);
    if (!g || !gameVisibleToViewer(g, currentUserId, followedIds)) return null;
    // The preferences are bypassed; the rule isn't — a "Same gender" game needs a gender on file.
    if (parseRequirements(g.requirements).matchType === SAME_GENDER_MATCH_TYPE && viewerGender == null) return null;
    return filterGamesVisibleOnMap([g], Date.now()).length > 0 ? g : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedGameId, games, currentUserId, followedIds, viewerGender, mapMinuteEpoch]);
  // A pin is one viewer's: a sign-out or another account starts without it.
  useEffect(() => {
    setPinnedGameId(null);
  }, [currentUserId]);

  const mapGames = useStableItems(
    useMemo(() => {
      const base = liveNowOpen ? liveStripGames : displayGames;
      return pinnedGame && !base.some((g) => g.id === pinnedGame.id) ? [...base, pinnedGame] : base;
    }, [liveNowOpen, liveStripGames, displayGames, pinnedGame])
  );

  // ---- The game HUD: the Orb's menu, the Nearby tracker, the player badge ----
  // The tracker reads what the map already drew — its venues and its game pins — so it costs
  // no request and can never list a court the map doesn't show.
  const [venueFc, setVenueFc] = useState<SportsVenueGeoJSON | null>(null);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const orbRef = useRef<HTMLButtonElement | null>(null);
  const bagCount = useShopCartCount();
  // The same games the map draws (`mapGames`: only the live window while Live is on), so a row
  // in the tracker is always a pin the map can open.
  const nearby = useMemo(
    () => summarizeNearby(venueFc, mapGames, { lat: gamesFetchLat, lng: gamesFetchLng }, Date.now()),
    // The minute tick: "live" and "soon" move with the clock, not only with new data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [venueFc, mapGames, gamesFetchLat, gamesFetchLng, mapMinuteEpoch],
  );

  const onHudGate = useCallback((action: SignInGateAction, returnTo: string) => {
    setSignInGateReturnTo(returnTo);
    setSignInGate(action);
  }, []);

  /** Messages, from the top bar, the menu or `/?inbox=1`: a guest signs in and lands in the inbox. */
  const openMessenger = useCallback(() => {
    if (!currentUserId) {
      onHudGate("chat", MAP_INBOX_PATH);
      return;
    }
    setMessengerFocus(null);
    setMessagesOpen(true);
  }, [currentUserId, onHudGate]);
  const openNearby = useCallback(() => setNearbyOpen(true), []);
  const onHudSelect = useHudNavigation({
    surface: "map",
    isGuest: !currentUserId,
    onGate: onHudGate,
    onOpenNearby: openNearby,
    onOpenMessages: openMessenger,
  });
  const onHudIntent = useCallback(
    (id: HudItemId) => {
      if (id === "shop") prefetchChunk(prefetchShopScreen);
      else if (id === "feed" && currentUserId) prefetchChunk(prefetchFeed);
    },
    [prefetchShopScreen, prefetchFeed, currentUserId],
  );

  /** A tracker row: fly there and open the venue's panel, exactly as tapping its pin does. */
  const openVenueFromTracker = useCallback(
    (venueId: string) => {
      const f = venueFc?.features.find((x) => x.properties.id === venueId);
      if (!f) return;
      const center = { lat: f.geometry.coordinates[1]!, lng: f.geometry.coordinates[0]! };
      handleCenterOnCoords(center);
      setSelectedVenue(venueSelectionFromProperties(f.properties, center));
    },
    // handleCenterOnCoords only touches a ref and a setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [venueFc],
  );

  // Links into the map: `/?nearby=1` opens the tracker, `/?inbox=1` the messenger (the menu uses it from pages).
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const wantsNearby = params.has("nearby");
    const wantsInbox = params.has("inbox");
    if (!wantsNearby && !wantsInbox) return;
    if (wantsInbox && authLoading) return;
    params.delete("nearby");
    params.delete("inbox");
    navigate(
      { pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : "" },
      { replace: true },
    );
    if (wantsNearby) setNearbyOpen(true);
    if (wantsInbox) openMessenger();
  }, [location.pathname, location.search, authLoading, navigate, openMessenger]);

  // Venue layer follows ONLY the dedicated venue sport menu — NOT the game sport
  // filter. Coupling them hid parks + other-sport pitches whenever a game filter
  // was applied.
  const venueSportsFilter = useMemo(() => {
    if (!venueIntentReady) return [];
    return venueIntentToSportFilter(venueSportIntent);
  }, [venueIntentReady, venueSportIntent]);

  const handleVenueSportIntentChange = useCallback((next: VenueSportIntent) => {
    setVenueSportIntent(next);
    writeStoredVenueSportIntent(next);
    setVenueIntentReady(true);
  }, []);

  const avatarGlbUrl = avatarIdToGlbUrl(avatarId);

  return (
    // `main` + `h1` rather than a bare div: this route had no landmark and no
    // heading at all, which failed Lighthouse's bypass audit and left screen
    // readers with no way to orient. Every other route (Feed, PopularVenues,
    // RecommendedGames, Profile) already does this; `/` was the outlier. The
    // heading is visually hidden because the map itself is the page's title
    // treatment, and it also gives BottomCarousel's per-card `h3` a level to
    // descend from instead of starting the document at h3.
    <main className="relative h-screen w-full overflow-hidden bg-background font-sans selection:bg-primary/30">
      <h1 className="sr-only">FUN — find and join pickup sports games near you</h1>
      {activeMapNote ? (
          <NoteThreadDialog
            open={true}
            onOpenChange={(o) => {
              if (!o) setActiveMapNote(null);
            }}
            note={activeMapNote}
            currentUserId={currentUserId}
            isGuest={!currentUserId}
            onRequestSignIn={() => void ensureSession("comment", returnToForNote(activeMapNote.id))}
            onCenterOnMap={() => {
              handleCenterOnCoords({ lat: activeMapNote.lat, lng: activeMapNote.lng });
              setActiveMapNote(null);
            }}
            onDeleted={() => {
              // Prune locally rather than leaning on refetchNotes: that is gated behind
              // `secondaryReady` and deferred to idle, so the deleted note's pin would
              // linger on the map until the next fetch happened to land.
              setMapNotes((prev) => prev.filter((n) => n.id !== activeMapNote.id));
              setActiveMapNote(null);
            }}
            onExpiryChanged={(expiresAt) => {
              // The map drops an ended note on its own (withoutExpiredNotes); the dialog stays
              // open on it, read-only, so "Put it back up" is still a tap away.
              const id = activeMapNote.id;
              setMapNotes((prev) => prev.map((n) => (n.id === id ? { ...n, expires_at: expiresAt } : n)));
              setActiveMapNote((cur) => (cur && cur.id === id ? { ...cur, expires_at: expiresAt } : cur));
            }}
          />
        ) : null}
      <Suspense fallback={<FunOrbitLoader tagline="Loading map…" className="absolute inset-0" />}>
        <MapboxMap
          userCoords={effectiveUserCoords}
          games={mapGames}
          notes={liveMapNotes}
          onOpenNoteThread={handleOpenNoteThread}
          nearbyProfiles={nearbyProfiles ?? EMPTY_PROFILES}
          selectedGameId={selectedGame?.id ?? null}
          selectedVenue={selectedVenue}
          onSelectGame={setSelectedGame}
          onSelectVenue={setSelectedVenue}
          ensureSession={ensureSession}
          mapCameraRequest={mapCameraRequest}
          gamePopupRequest={gamePopupRequest}
          onMapLongPress={async (lat, lng) => {
            // An edit keeps its pin where players agreed to come.
            if (editingGame && createGameOpen) return;
            if (!(await ensureSession("create"))) return;
            // With the create panel already open (beside the map on a wide screen), this
            // moves its pin: the form keeps what was typed, because it only resets when it opens.
            setCreateGameCoords({ lat, lng });
            setCreateGameLocationLabel(null);
            setCreateGameSource("pin");
            setCreateFromVenue(null);
            if (!createGameOpen) setCreateGameKind("game");
            setCreateGameOpen(true);
          }}
          onMapDoubleTap={(lat, lng) => {
            // Abandon whatever the map was showing and search this spot only: bumping the epoch
            // re-keys the venue fetch, which aborts the in-flight request and clears the old pins.
            setMapSearchLocation({ lat, lng });
            setMapSearchLocationName("Pinned area");
            setSportFocus(null); // an explicit place beats a lingering sport search
            setMapSearchEpoch((n) => n + 1);
            refetchGames(); // bypasses the 75s nearby cache
          }}
          onCreateGameAtVenue={(venue) => openCreateAtVenue(venue, "game")}
          onCreateNoteAtVenue={(venue) => openCreateAtVenue(venue, "note")}
          draftPin={createGameOpen ? (createGameCoords ?? effectiveUserCoords ?? null) : null}
          onPlacePanelChange={setMapPlacePanelOpen}
          onEditGame={(game) => {
            setEditingGame(game);
            setCreateGameCoords({ lat: game.lat, lng: game.lng });
            setCreateGameLocationLabel(game.location_label?.trim() || null);
            setCreateGameSource("pin");
            setCreateFromVenue(null);
            setCreateGamePrefill(null);
            setCreateGameKind("game");
            setCreateGameOpen(true);
          }}
          centerOnUserTrigger={centerOnUserTrigger}
          enable3D={true}
          userAvatarUrl={avatarUrl ?? null}
          avatarGlbUrl={avatarGlbUrl}
          use2DAvatar={true}
          currentUserId={currentUserId}
          joinedGameIds={joinedGameIds}
          hostGameIds={hostGameIds}
          substituteGameIds={substituteGameIds}
          onJoinGame={(game) => handleJoinGame(game.id)}
          onLeaveGame={(game) => handleLeaveGame(game.id)}
          onDeleteHostedGame={handleDeleteHostedGame}
          onStartHostedGame={handleStartHostedGame}
          onEndHostedGame={handleEndHostedGame}
          onOpenMessagesForGame={(game) => {
            setMessengerFocus({
              kind: "game",
              gameId: game.id,
              title: game.title,
              sport: game.sport,
              startsAt: game.starts_at,
              endsAt: game.ends_at ?? null,
              endedAt: game.ended_at ?? null,
              liveStartedAt: game.live_started_at ?? null,
              status: game.status,
              durationMinutes: game.duration_minutes ?? null,
              createdAt: game.created_at,
              participantCount: game.participant_count,
              spotsRemaining: game.spots_remaining,
            });
            setMessagesOpen(true);
          }}
          venuesCenter={mapSearchLocation}
          mapSearchEpoch={mapSearchEpoch}
          onVenuesFetchLoadingChange={handleVenuesFetchLoading}
          onVenuesChange={setVenueFc}
          venueSportsFilter={venueSportsFilter}
          venueFetchEnabled={venueIntentReady}
          venueSearchRadiusKm={appliedFilters.venueRadiusKm}
          mapMinuteEpoch={mapMinuteEpoch}
          pauseVenueFetch={messagesOpen}
          mapStyleUrl={satelliteOn ? "mapbox://styles/mapbox/satellite-streets-v12" : null}
          directionsGeometry={activeRoute?.geometry ?? null}
          onNavigateTo={handleNavigateTo}
        />
      </Suspense>

      {showMapLoadingBanner && (
        <div
          className="pointer-events-none absolute left-4 top-24 z-[55] flex size-11 items-center justify-center rounded-full border border-white/12 bg-slate-950/90 shadow-[0_8px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.06] backdrop-blur-md"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Map updating"
        >
          <Loader2 className="size-5 shrink-0 animate-spin text-primary" aria-hidden />
        </div>
      )}

      {satelliteOn && (
        <div
          className="pointer-events-none absolute left-1/2 top-[72px] z-40 -translate-x-1/2 rounded-full border border-white/12 bg-background/85 px-3 py-1 text-[11px] font-medium text-slate-200 shadow-[var(--shadow-control)] backdrop-blur-md"
          role="status"
          aria-live="polite"
        >
          Satellite view
        </div>
      )}

      <TopNavigation
        liveNowOpen={liveNowOpen}
        onLiveNowToggle={() => setLiveNowOpen((v) => !v)}
        onCenterOnUser={handleCenterOnUser}
        onOpenFilters={() => setFiltersOpen(true)}
        onClearFilters={() => {
          setFiltersDraft(DEFAULT_FILTERS);
          setAppliedFilters(DEFAULT_FILTERS);
          setSportExtendRadius(null);
          sportExtendSessionRef.current = sportFocus?.sport ?? null;
          persistAppliedFilters(DEFAULT_FILTERS);
          setFilterApplySync(true);
          filterApplyStartedAtRef.current = Date.now();
        }}
        onOpenMessages={openMessenger}
        satelliteOn={satelliteOn}
        onToggleSatellite={() => setSatelliteOn((v) => !v)}
        notifications={notifications}
        notificationsUnreadCount={notifications.filter((n) => !n.is_read).length}
        messagesUnreadCount={messagesUnreadCount}
        onMarkNotificationRead={(id) => void markRead(id)}
        onOpenNotifications={() => navigate("/feed?tab=notifications")}
        locationVisibility={locationVisibility}
        onLocationVisibilityChange={applyVisibilityMode}
        mapSearch={{
          query: searchQuery,
          onQueryChange: setSearchQuery,
          onClear: clearMapSearch,
          placesLoading: unifiedSearch.placesLoading,
          places: unifiedSearch.places,
          sportHits: unifiedSearch.sportHits.map((h) => ({
            sport: h.sport,
            nearbyCount: h.nearbyCount,
            matchKind: h.matchKind,
          })),
          peopleLoading: unifiedSearch.peopleLoading,
          people: unifiedSearch.people,
          sectionOrder: unifiedSearch.sectionOrder,
          playersNearMe: unifiedSearch.playersNearMe,
          onPickPlace: handlePickGeocode,
          onPickSport: handlePickSport,
          onPickPerson: handlePickPerson,
        }}
        liveGamesCount={liveStripGames.length}
        mapSearchLocationName={mapSearchLocationName}
        onClearMapSearch={clearMapSearch}
        routeSummary={routeSummary}
        onClearRoute={() => setActiveRoute(null)}
        venueSportIntent={venueSportIntent}
        venueSportIntentReady={venueIntentReady}
        onVenueSportIntentChange={handleVenueSportIntentChange}
      />

      {/*
        On a wide screen a place panel covers the left part of the window; the strip
        and its centre Map button move into the half that is still map, instead of
        sitting on the panel's edge.
      */}
      <div
        className="absolute bottom-0 left-0 right-0 z-40 pointer-events-none flex flex-col justify-end"
        style={
          (mapPlacePanelOpen || createGameOpen) && !narrowViewport
            ? { left: `max(${PLACE_PANEL_MIN_WIDTH_PX}px, ${PLACE_PANEL_FRACTION * 100}vw)` }
            : undefined
        }
      >
        {/* One nudge, above everything else on the map: the best game in a sport
            you actually play, close enough in time to reach. Silent otherwise. */}
        {!messagesOpen && !selectedGame && !mapPlacePanelOpen && !createGameOpen ? (
          <div className="pointer-events-none absolute bottom-[104px] left-0 right-0 z-40">
            <SuggestedGamePrompt
              lat={gamesFetchLat}
              lng={gamesFetchLng}
              currentUserId={currentUserId}
              radiusKm={effectiveGamesRadiusKm}
              onOpenGame={(g) => handleOpenGameFromCard(g)}
            />
          </div>
        ) : null}

        <BottomCarousel
          games={liveNowOpen ? liveStripGames : displayGames}
          selectedGame={selectedGame}
          onSelectGame={(g) => {
            setSelectedGame(g);
            if (g) handleOpenGameFromCard(g);
          }}
          onOpenGame={handleOpenGameFromCard}
          joinedGameIds={joinedGameIds}
          currentUserId={currentUserId}
          liveNowOpen={liveNowOpen}
          mapMinuteEpoch={mapMinuteEpoch}
          hud={
            // Three columns so the Orb stays centred whatever the corners hold.
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
              <div className="flex justify-start">
                <PlayerBadge
                  avatarUrl={avatarUrl ?? null}
                  favoriteSport={favoriteSport}
                  isGuest={!currentUserId}
                  onOpenProfile={() => navigate("/profile")}
                  onPrefetch={prefetchAccountScreen}
                  onAccountPrefetch={prefetchAccountScreen}
                />
              </div>
              <HudOrb
                ref={orbRef}
                bagCount={bagCount}
                messagesUnread={messagesUnreadCount}
                open={menuOpen}
                onOpen={() => setMenuOpen(true)}
                onIntent={() => prefetchChunk(preloadGameMenu)}
              />
              <div className="flex justify-end">
                <NearbyTracker
                  summary={nearby}
                  open={nearbyOpen}
                  onOpenChange={setNearbyOpen}
                  // Until the map has drawn its first venues, the list is still coming, not empty.
                  loading={venuesFetchLoading || venueFc == null}
                  onOpenVenue={openVenueFromTracker}
                  onOpenGame={handleOpenGameFromCard}
                  onSeeAll={() => navigate("/nearby")}
                />
              </div>
            </div>
          }
        />
      </div>

      {/*
        These three never render on first paint, so they are code-split out of
        the App chunk (they pull the Radix dialog/select cluster with them).
        One boundary for the group; `null` because a spinner behind a closed
        modal would be worse than nothing.
        FiltersModal is deliberately NOT here: DEFAULT_FILTERS is read at module
        scope by readPersistedFilters, so its module loads eagerly regardless.
      */}
      <Suspense fallback={null}>
      {messengerMounted ? (
      <GameMessengerSheet
        open={messagesOpen}
        onOpenChange={setMessagesOpen}
        focusThread={messengerFocus}
        onFocusThreadChange={setMessengerFocus}
        currentUserId={currentUserId}
        ensureSession={() => ensureSession("chat")}
        joinedGameIds={joinedGameIds}
        onLeaveThread={handleLeaveGame}
        onStartHostedGame={handleStartHostedGame}
        onEndHostedGame={handleEndHostedGame}
        onDeleteHostedGame={handleDeleteHostedGame}
        inboxBootstrap={gameInboxBootstrap}
        inboxRefreshKey={gameLifecycleEpoch}
        dmInboxBootstrap={dmInboxBootstrap}
        onPlanRematch={(payload: PlanRematchPayload) => {
          if (payload.lat == null || payload.lng == null) {
            console.warn("[FUN] rematch: missing source coordinates");
            return;
          }
          setCreateGameCoords({ lat: payload.lat, lng: payload.lng });
          setCreateGameLocationLabel(payload.locationLabel ?? null);
          setCreateGameSource("rematch");
          setCreateFromVenue(null);
          setCreateGameKind("game");
          setCreateGamePrefill({
            sport: payload.sport,
            title: `Rematch — ${payload.fromTitle}`,
            spotsNeeded: payload.spotsNeeded,
            durationMinutes: payload.durationMinutes ?? undefined,
            visibility: visibilityEnumToLabel(payload.visibility ?? "public"),
            rematchOfGameId: payload.fromGameId,
            rematchOfTitle: payload.fromTitle,
          });
          setMessagesOpen(false);
          setCreateGameOpen(true);
        }}
        onSelectGameOnMap={async (gameId) => {
          let lat: number, lng: number;
          let label: string | null = null;
          const game = games.find((g) => g.id === gameId);
          if (game) {
            lat = game.lat;
            lng = game.lng;
            label = game.location_label?.trim() || null;
          } else {
            const coords = await getGameLatLng(gameId);
            if (!coords) return;
            lat = coords.lat;
            lng = coords.lng;
          }
          setMapSearchLocation({ lat, lng });
          setMapSearchLocationName(label);
          refetchGames();
          handleCenterOnCoords({ lat, lng });
        }}

      />
      ) : null}

      <FiltersModal
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        value={filtersDraft}
        onChange={setFiltersDraft}
        previewGameCount={filtersPreviewCount}
        onApply={() => {
          setAppliedFilters(filtersDraft);
          setSportExtendRadius(null);
          if (sportFocus) sportExtendSessionRef.current = sportFocus.sport; // user overrode; don't re-extend
          persistAppliedFilters(filtersDraft);
          setFilterApplySync(true);
          filterApplyStartedAtRef.current = Date.now();
          setFiltersOpen(false);
        }}
        onClear={() => {
          setFiltersDraft(DEFAULT_FILTERS);
          setAppliedFilters(DEFAULT_FILTERS);
          setSportExtendRadius(null);
          sportExtendSessionRef.current = sportFocus?.sport ?? null;
          persistAppliedFilters(DEFAULT_FILTERS);
          setFilterApplySync(true);
          filterApplyStartedAtRef.current = Date.now();
        }}
      />

      <AnimatePresence>
      {createGameOpen ? (
      <CreateGameModal
        key="create-panel"
        open={createGameOpen}
        onOpenChange={(next) => {
          setCreateGameOpen(next);
          if (!next) {
            setCreateGamePrefill(null);
            setCreateFromVenue(null);
            setEditingGame(null);
          }
        }}
        userCoords={createGameCoords ?? effectiveUserCoords}
        locationLabel={createGameLocationLabel}
        locationSource={createGameSource}
        venueId={createFromVenue?.id ?? null}
        onBack={
          editingGame
            ? () => {
                const game = editingGame;
                setCreateGameOpen(false);
                setEditingGame(null);
                openGamePopupNonceRef.current += 1;
                setGamePopupRequest({ nonce: openGamePopupNonceRef.current, gameId: game.id });
              }
            : createFromVenue
              ? () => {
                  const venue = createFromVenue;
                  setCreateGameOpen(false);
                  setCreateFromVenue(null);
                  setSelectedVenue(venue);
                }
              : undefined
        }
        backLabel={
          editingGame
            ? `Back to ${editingGame.title?.trim() || "the game"}`
            : createFromVenue
              ? `Back to ${venueDisplayName(createFromVenue)}`
              : undefined
        }
        editGame={editingGame}
        prefill={createGamePrefill}
        initialKind={createGameKind}
        onSuccess={async (gameId) => {
          setCreateGameOpen(false);
          if (editingGame) {
            // Back to the game, showing what was saved once the refetch brings the row.
            setEditingGame(null);
            refetchGames();
            if (gameId) {
              openGamePopupNonceRef.current += 1;
              setGamePopupRequest({ nonce: openGamePopupNonceRef.current, gameId });
            }
            toast.success("Game updated", {
              description: "Everyone in it is told when the time, length or place changes.",
            });
            return;
          }
          // Auto-post a "Rematch from <title>" system message in the new game's chat.
          const rematchSourceTitle = createGamePrefill?.rematchOfTitle;
          if (gameId && rematchSourceTitle) {
            try {
              await sendGameMessage(
                gameId,
                `Rematch from “${rematchSourceTitle}”. Same crew? Tap join to lock your spot.`
              );
            } catch (err) {
              console.warn("[FUN] rematch system message failed", err);
            }
          }
          setCreateGamePrefill(null);
          refetchGames();
          void refetchNotes();
          void reloadJoinedGameIds();

          // Put the host on the thing they just made. Creating a game used to
          // close the sheet and leave them on the same map, hunting for their own
          // pin among everyone else's. The popup request waits for the refetch to
          // land, so this opens the card the moment the row arrives.
          if (gameId) {
            openGamePopupNonceRef.current += 1;
            setGamePopupRequest({ nonce: openGamePopupNonceRef.current, gameId });
            toast.success("Game created", {
              description: "Share the invite, or wait for players to find it on the map.",
            });
          }
        }}
      />
      ) : null}
      </AnimatePresence>

      <LazyGameMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        isGuest={!currentUserId}
        player={{ name: displayName, avatarUrl: avatarUrl ?? null, favoriteSport }}
        counts={{
          bag: bagCount,
          messages: messagesUnreadCount,
          alerts: notifications.filter((n) => !n.is_read).length,
          nearbyLive: nearby.liveCount,
        }}
        onSelect={onHudSelect}
        onIntent={onHudIntent}
        onOpenProfile={() => navigate("/profile")}
        returnFocusRef={orbRef}
      />

      <SignInGate
        action={signInGate}
        /*
         * Where to come back to. Callers that know the subject pass it; otherwise
         * the card standing open behind the sheet IS the subject, and App already
         * reopens any of the three from a `/?focus…` link.
         */
        returnTo={
          signInGateReturnTo ??
          (selectedGame
            ? returnToForGame(selectedGame.id)
            : selectedVenue
              ? returnToForVenue(selectedVenue.id)
              : activeMapNote
                ? returnToForNote(activeMapNote.id)
                : null)
        }
        onClose={() => {
          setSignInGate(null);
          setSignInGateReturnTo(null);
        }}
      />
      </Suspense>
    </main>
  );
}
