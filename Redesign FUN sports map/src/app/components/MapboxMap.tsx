/// <reference types="vite/client" />
import React, { useRef, useEffect, useLayoutEffect, useState, useCallback, useMemo } from "react";
import type { MapCameraRequest, VenueSelection } from "./mapboxMapTypes";

export type { MapCameraRequest, VenueSelection } from "./mapboxMapTypes";
import { createRoot } from "react-dom/client";
import { useNavigate } from "react-router";

type ReactRoot = ReturnType<typeof createRoot>;
import type { GameRow } from "../../lib/supabase";
import type { ProfileNearbyRow } from "../../lib/supabase";
import type { MapNoteRow } from "../../lib/supabase";
import { isVenueGame } from "../../lib/mapGameTimer";
import { useStableMapOfArrays } from "../../lib/stableItems";
import type { NavigateToOptions } from "../../lib/directions";
import { gamesToGeoJSON } from "../types/mapGeoJSON";
import { loadVenuesForArea } from "../lib/sportsVenues";
import type { SportsVenueGeoJSON, VenueLoadResult } from "../lib/sportsVenues";
import type { VenueClusterPoint } from "../lib/sportsVenueTypes";
import { venueSelectionFromProperties } from "../lib/venueSelection";
import { enrichVenueGeoJSON } from "../lib/venueClusterEngine";
import { venueClusterIconImageExpression, venueSportEmoji } from "../lib/venueSportIcon";
import { splitColocated } from "../lib/colocateGames";
import { partitionNotesByVenue } from "../lib/notesAtVenue";
import {
  activeGamesNearPoint,
  partitionGamesByVenue,
  sortGamesForVenueList,
} from "../lib/venueActivity";
import { limitGamesForMapViewport, approxVisibleBoundsWidthKm } from "../map/mapBounds";
import {
  resolveVenueFetchAnchor,
  venueNeedRadiusKm,
  venueRequestRadiusKm,
  shouldRefetchVenues,
  type VenueFetchCoverage,
} from "../map/venueFetchAnchor";
import { reportVenueCoverageGaps } from "../map/venueCoverageInvariant";
import {
  getViewportMetrics,
  shouldShowGameClusters,
  shouldShowGameIndividuals,
  shouldShowPlayerMarkers,
  shouldShowVenueDots,
} from "../map/mapVisibility";
import * as MapCfg from "../map/mapConfig";
import { placePanelCameraOffset } from "../map/placePanelCamera";
import { venueDisplayName } from "../lib/venueInfoHelpers";
import { AnimatePresence } from "motion/react";
import { quantize, steppedRgb, makeTicker, StyleWriteCache, EPS } from "../map/animationBudget";
import { applyFunBasemapTheme } from "../map/mapTheme";
import { loadMapboxGl } from "../lib/mapboxCached";
import { isChunkLoadError, recoverFromStaleChunk } from "../../lib/staleChunk";
import {
  registerGameSportImages,
  sportIconIdsForGames,
  sportIconIdsInFeatures,
} from "../map/registerGameSportImages";
import { getGameMapboxIconId } from "../map/gameSportIcons";
const Avatar3DOverlay = React.lazy(() =>
  import("./Avatar3DOverlay").then((m) => ({ default: m.Avatar3DOverlay }))
);
import { GameEventPopup } from "./GameEventPopup";
import { VenueInfoPopup } from "./VenueInfoPopup";
import type { SignInGateAction } from "./SignInGate";
import { ColocatedGamesPin } from "./ColocatedGamesPin";
import { NoteClusterPin } from "./NoteClusterPin";
import { RandomLocationGamePin } from "./RandomLocationGamePin";
import { VenueActivityPin } from "./VenueActivityPin";
import { ColocatedGamesModal } from "./ColocatedGamesModal";
import { ColocatedNotesModal } from "./ColocatedNotesModal";
import { GameMapCountdownPill } from "./GameMapCountdownPill";
import { MapLongPressIndicator } from "./MapLongPressIndicator";
import { useIsMobile } from "./ui/use-mobile";

/** Layer / source ids: games use GL clustering (geo-anchored, no DOM drift). */
const L_GAME_SOURCE = "fun-games";
const L_GAME_CLUSTERS = "fun-games-clusters";
const L_GAME_CLUSTER_LABEL = "fun-games-cluster-label";
/** Rasterized sport emoji only (`sport_map_icon` → addImage); no separate circle layer. */
const L_GAME_ICON = "fun-games-sport-icon";
const L_GAME_COUNT = "fun-games-roster";
// Notes use DOM `mapboxgl.Marker` instances (pulsating Letter/Note icon),
// managed via `noteMarkerEntriesRef` below — no GL source/layer.
const SRC_VENUE_POINTS = "venue-points";
const L_VENUE_GL_CLUSTERS = "venue-gl-clusters";
const L_VENUE_GL_CLUSTER_ICON = "venue-gl-cluster-icon";
const L_VENUE_SPORT_ICON = "venue-sport-icon";
const L_VENUE_DOTS = "venue-dots-core";
/** Dark bluish-purple halos (outer + inner gradient) — animated via rAF */
const L_VENUE_DOTS_PULSE = "venue-dots-pulse";

/** No interpolation: the animation loops ease these values themselves. */
const ZERO_TRANSITION = { duration: 0, delay: 0 } as const;

/**
 * The ten layer-visibility writes, in one place so the caller reads as a single
 * decision. Only called when a gate actually flipped — `setLayoutProperty`
 * repaints the map whether or not the value changed.
 */
function applyGlLayerVisibility(
  map: import("mapbox-gl").Map,
  gates: { showClusters: boolean; showIndividuals: boolean; showVenueDot: boolean }
): void {
  const vis = (on: boolean) => (on ? "visible" : "none");
  const set = (layerId: string, on: boolean) => {
    if (!map.getLayer(layerId)) return;
    try {
      map.setLayoutProperty(layerId, "visibility", vis(on));
    } catch (_) {
      /* layer can vanish mid style-swap */
    }
  };
  set(L_GAME_CLUSTERS, gates.showClusters);
  set(L_GAME_CLUSTER_LABEL, gates.showClusters);
  set(L_GAME_ICON, gates.showIndividuals);
  set(L_GAME_COUNT, gates.showIndividuals);
  set(L_VENUE_GL_CLUSTERS, gates.showVenueDot);
  set(L_VENUE_GL_CLUSTER_ICON, gates.showVenueDot);
  set(L_VENUE_DOTS_PULSE, gates.showVenueDot);
  set(L_VENUE_DOTS_PULSE_INNER, gates.showVenueDot);
  set(L_VENUE_DOTS, gates.showVenueDot);
  set(L_VENUE_SPORT_ICON, gates.showVenueDot);
}
const L_VENUE_DOTS_PULSE_INNER = "venue-dots-pulse-inner";
/** Cyan count of notes left at a venue, driven by the `note_count` feature state. */
const L_VENUE_NOTE_BADGE = "venue-note-badge";
const DIRECTIONS_SOURCE_ID = "fun-directions-route";
const DIRECTIONS_LAYER_ID = "fun-directions-route-line";

/**
 * Estimated viewport width (km) used to seed `mapViewport` the instant a "fly" camera
 * request is issued, before we have a real measurement from the map. Only matters for
 * the very first fly (no prior sample yet) — `sample()` overwrites it with the real
 * value once `moveend` fires. Roughly matches the width at `LOCATION_SEARCH_ZOOM` (~12.5).
 */
const FALLBACK_VIEWPORT_WIDTH_KM = 8;

/** Remove venue GL layers/sources — map teardown or basemap style swap only (not venue-fetch effect re-runs). */
function removeVenueGlLayers(map: import("mapbox-gl").Map): void {
  try {
    if (map.getLayer(L_VENUE_NOTE_BADGE)) map.removeLayer(L_VENUE_NOTE_BADGE);
    if (map.getLayer(L_VENUE_SPORT_ICON)) map.removeLayer(L_VENUE_SPORT_ICON);
    if (map.getLayer(L_VENUE_GL_CLUSTER_ICON)) map.removeLayer(L_VENUE_GL_CLUSTER_ICON);
    if (map.getLayer(L_VENUE_GL_CLUSTERS)) map.removeLayer(L_VENUE_GL_CLUSTERS);
    if (map.getLayer(L_VENUE_DOTS)) map.removeLayer(L_VENUE_DOTS);
    if (map.getLayer(L_VENUE_DOTS_PULSE_INNER)) map.removeLayer(L_VENUE_DOTS_PULSE_INNER);
    if (map.getLayer(L_VENUE_DOTS_PULSE)) map.removeLayer(L_VENUE_DOTS_PULSE);
    if (map.getSource(SRC_VENUE_POINTS)) map.removeSource(SRC_VENUE_POINTS);
  } catch (_) {
    /* style swap / already removed */
  }
}

/** Remove the directions overlay — map teardown or basemap style swap only (not route swaps). */
function removeDirectionsOverlay(map: import("mapbox-gl").Map): void {
  try {
    if (map.getLayer(DIRECTIONS_LAYER_ID)) map.removeLayer(DIRECTIONS_LAYER_ID);
    if (map.getSource(DIRECTIONS_SOURCE_ID)) map.removeSource(DIRECTIONS_SOURCE_ID);
  } catch (_) {
    /* style reload race */
  }
}

/** True when venue source + core layers exist (setStyle can leave a stale source without layers). */
function venueGlLayersReady(map: import("mapbox-gl").Map): boolean {
  return Boolean(
    map.getSource(SRC_VENUE_POINTS) &&
      map.getLayer(L_VENUE_DOTS) &&
      map.getLayer(L_VENUE_SPORT_ICON)
  );
}

// Colour blending for the venue pulse halo now lives in ../map/animationBudget
// as `steppedRgb`, which snaps each channel to a 2/255 step so that small
// gradient movements produce an identical string and the write is skipped.

const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim() || undefined;
/**
 * Local, so the fallback avatar costs no third-party connection on the map's
 * critical path. The Unsplash URL this replaced served a 100x100 JPEG into a
 * 40x40 slot (~7.7KB wasted per Lighthouse) from an origin the page otherwise
 * never touches.
 */
const DEFAULT_AVATAR = "/default-avatar.svg";

/** Effective tier when 3D mode is off. */
function effectiveCinematicTier(enable3D: boolean, tier: MapCfg.CinematicTier): MapCfg.CinematicTier {
  return enable3D ? tier : "off";
}

/** Terrain at the `full` tier only. Atmosphere/fog comes from Studio only. */
function applyCinematicBasemap(
  map: import("mapbox-gl").Map,
  tier: MapCfg.CinematicTier
): void {
  // Every caller of this fn is exactly "style just became ready", so re-anchor the
  // basemap palette here (before the tier gate — the theme applies even with 3D off).
  applyFunBasemapTheme(map);

  // `lite` drops terrain with `off`: a raster-DEM source adds a tile pyramid to
  // fetch and decode, and makes every frame sample it. On a device that draws in
  // software that is the difference between a map and a slideshow.
  if (tier !== "full") {
    try {
      map.setTerrain(null);
    } catch (_) {}
    return;
  }

  try {
    if (!map.getSource("fun-terrain")) {
      map.addSource("fun-terrain", {
        type: "raster-dem",
        url: "mapbox://mapbox.mapbox-terrain-dem-v1",
        tileSize: 512,
        maxzoom: 14,
      });
    }
    map.setTerrain({ source: "fun-terrain", exaggeration: 1.2 });
  } catch (_) {}
}

// Straight-line distance in meters between two lng/lat points, accounting for Earth's curve.
function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const earthRadius = 6378137; // meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadius * c;
}

type MapboxMapProps = {
  userCoords: { lat: number; lng: number } | null;
  games: GameRow[];
  /** Location-anchored notes (public/friends/private). */
  notes?: MapNoteRow[];
  onOpenNoteThread?: (note: MapNoteRow) => void;
  selectedGameId: string | null;
  onSelectGame: (game: GameRow | null) => void;
  selectedVenue: VenueSelection | null;
  onSelectVenue: (venue: VenueSelection | null) => void;
  /** Where to fetch/render sports venues (defaults to `userCoords` if omitted). */
  venuesCenter?: { lat: number; lng: number } | null;
  /** Overpass bbox radius (km) around `venuesCenter`. */
  venueSearchRadiusKm?: number;
  /** When non-empty, keep only OSM pitches whose `sport=*` matches selected labels. */
  venueSportsFilter?: string[];
  /** When set, open the game join modal for this game id. */
  gamePopupRequest?: { nonce: number; gameId: string } | null;
  /** Fly / fitBounds when `id` changes (search, sport focus, etc.). */
  mapCameraRequest?: MapCameraRequest | null;
  enable3D?: boolean;
  /** 2D fallback: image URL for user marker when 3D is off. */
  userAvatarUrl?: string | null;
  /** 3D avatar: Ready Player Me (or any) GLB URL (e.g. https://models.readyplayer.me/<id>.glb?quality=low). */
  avatarGlbUrl?: string | null;
  /** true = 2D marker only; false = 3D avatar overlay when enable3D (default, no Mapbox GL conflict). */
  use2DAvatar?: boolean;
  /** Called when user clicks Join in the event popup. */
  onJoinGame?: (game: GameRow) => void;
  /** Called when user clicks Unjoin in the event popup. */
  onLeaveGame?: (game: GameRow) => void;
  /** Host: delete game for everyone. Return true if the game row was removed. */
  onDeleteHostedGame?: (game: GameRow) => Promise<boolean>;
  /** Host: start game (status=live). */
  onStartHostedGame?: (game: GameRow) => Promise<void> | void;
  /** Host: end game (live->completed; before live->delete). */
  onEndHostedGame?: (game: GameRow) => Promise<void> | void;
  /** Called when user clicks Messages in the event popup. */
  onOpenMessagesForGame?: (game: GameRow) => void;
  /** Set of game ids the current user has joined (to show "Joined" in popup). */
  joinedGameIds?: Set<string>;
  /** Set of game ids where the current user is the host (to show "You're hosting"). */
  hostGameIds?: Set<string>;
  /** Set of game ids where the current user is on the waitlist as a substitute. */
  substituteGameIds?: Set<string>;
  nearbyProfiles?: ProfileNearbyRow[];
  /** Your rating out of 5 (shown under your 2D map avatar). */
  userSportsmanship?: number | null;
  currentUserId?: string | null;
  /**
   * Opens App's sign-in gate for a guest action. Threaded through purely for
   * VenueInfoPopup, which is rendered here rather than in App and needs it for
   * reviews, comments, and photo uploads.
   */
  ensureSession?: (action: SignInGateAction) => Promise<boolean>;
  /** (lat, lng, viewportPoint) when user presses-and-holds the map to create a game */
  /** Long-press on empty map → open Create Game at that point. */
  onMapLongPress?: (lat: number, lng: number, viewportPoint?: { x: number; y: number }) => void;
  /** Double-tap on empty map → reload venues centered on that point. */
  onMapDoubleTap?: (lat: number, lng: number) => void;
  /**
   * Bumped on each explicit "search this spot" (double-tap). Re-keys the venue fetch so the
   * in-flight request is aborted and the previous pins are wiped, even at an unchanged center.
   */
  mapSearchEpoch?: number;
  /**
   * "Start a game here" in the venue panel. App checks the session first and only
   * then swaps the venue panel for the create form, so a guest's sign-in sheet
   * opens over the venue they were looking at.
   */
  onCreateGameAtVenue?: (venue: VenueSelection) => void;
  /** Same, for the venue panel's Note action. */
  onCreateNoteAtVenue?: (venue: VenueSelection) => void;
  /**
   * The spot a game is being created at, while the create panel is open — drawn as a
   * dropped pin, the way Google Maps marks a pressed-and-held point.
   */
  draftPin?: { lat: number; lng: number } | null;
  /** Whether the venue or game panel is open, so App can make room for it. */
  onPlacePanelChange?: (open: boolean) => void;
  /** The host pressed Edit on a game's panel. */
  onEditGame?: (game: GameRow) => void;
  /** When this value changes, map flies to user location. */
  centerOnUserTrigger?: number;
  /** True while OpenStreetMap (Overpass) venue fetch is in progress. */
  onVenuesFetchLoadingChange?: (loading: boolean) => void;
  /** The venues the map just drew (after the court filter), for the HUD's Nearby tracker. */
  onVenuesChange?: (venues: SportsVenueGeoJSON) => void;
  /** Incremented every minute so game pin labels refresh (countdown / expiry). */
  mapMinuteEpoch?: number;
  /** When true, skip starting venue Overpass/DB fetches (e.g. messenger open) so chat APIs get bandwidth. */
  pauseVenueFetch?: boolean;
  /** When false, skip venue fetch (e.g. sport-intent prompt not answered). */
  venueFetchEnabled?: boolean;
  /** Optional basemap style override (e.g. satellite). */
  mapStyleUrl?: string | null;
  /** Walking route polyline from Mapbox Directions. A route outlives the popup that started it. */
  directionsGeometry?: GeoJSON.LineString | null;
  /** Request in-app route to a destination. */
  onNavigateTo?: (dest: { lat: number; lng: number }, opts?: NavigateToOptions) => void;
};

export function MapboxMap(props: MapboxMapProps) {
  const {
    userCoords,
    games,
    notes = [],
    onOpenNoteThread,
    selectedGameId,
    onSelectGame,
    selectedVenue,
    onSelectVenue,
    venuesCenter = null,
    venueSearchRadiusKm = 15,
    venueSportsFilter = [],
    gamePopupRequest = null,
    mapCameraRequest = null,
    enable3D = false,
    userAvatarUrl = null,
    avatarGlbUrl = null,
    use2DAvatar = false,
    onJoinGame,
    onLeaveGame,
    onDeleteHostedGame,
    onStartHostedGame,
    onEndHostedGame,
    onOpenMessagesForGame,
    joinedGameIds,
    nearbyProfiles = [],
    userSportsmanship = null,
    onMapLongPress,
    onMapDoubleTap,
    mapSearchEpoch = 0,
    onCreateGameAtVenue,
    onCreateNoteAtVenue,
    draftPin = null,
    onPlacePanelChange,
    onEditGame,
    centerOnUserTrigger,
    onVenuesFetchLoadingChange,
    onVenuesChange,
    mapMinuteEpoch = 0,
    pauseVenueFetch = false,
    venueFetchEnabled = true,
    mapStyleUrl = null,
    directionsGeometry = null,
    onNavigateTo,
  } = props;
  const navigate = useNavigate();

  const currentUserId = props.currentUserId ?? null;
  const joinedSet = joinedGameIds ?? new Set<string>();
  const hostSet = props.hostGameIds ?? new Set<string>();
  const substituteSet = props.substituteGameIds ?? new Set<string>();

  // —— Refs holding the live map and all the DOM markers we manage by hand ——
  const containerRef = useRef<HTMLDivElement>(null); // the <div> the Mapbox canvas mounts into
  const mapRef = useRef<import("mapbox-gl").Map | null>(null); // the Mapbox map instance
  const playerMarkersRef = useRef<import("mapbox-gl").Marker[]>([]); // nearby-player avatar markers
  const playerMarkerEntriesRef = useRef<{ marker: import("mapbox-gl").Marker; scaleEl: HTMLDivElement }[]>([]);
  /** HTML markers for multiple games at the same coordinates (cluster pin). */
  const colocatedMarkerEntriesRef = useRef<{ marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[]>([]);
  const randomGameMarkerEntriesRef = useRef<{ marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[]>([]);
  /** Venue singles use GL icons; this holds DOM-only countdown pills above them. */
  const venueCountdownEntriesRef = useRef(
    new Map<string, { marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }>()
  );
  /** Composite pins for venues that have absorbed a game, keyed by venue id. */
  const venueActivityEntriesRef = useRef(
    new Map<string, { marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }>()
  );
  /** Pulsating note markers, keyed by note id (no React root — plain DOM). */
  const noteMarkerEntriesRef = useRef<Map<string, { marker: import("mapbox-gl").Marker; root: HTMLButtonElement; dispose: () => void }>>(new Map());
  /** HTML markers for several notes at the same coordinates (React root, so zoom-scalable). */
  const noteClusterMarkerEntriesRef = useRef<{ marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[]>([]);
  /** Last enriched venue FeatureCollection, so note counts can be re-injected without a refetch. */
  const venueEnrichedRef = useRef<SportsVenueGeoJSON | null>(null);
  const userMarker2dRef = useRef<import("mapbox-gl").Marker | null>(null); // your own avatar (2D mode)
  const userMarker2dScaleElRef = useRef<HTMLDivElement | null>(null); // inner div we scale with zoom

  // —— React state that drives popups, modals, and re-renders ——
  const [mapLoaded, setMapLoaded] = useState(false); // true once Mapbox finishes loading
  const [mapError, setMapError] = useState<string | null>(null); // shown if the map fails to load
  // The open game panel, and the venue it was opened from (for its "Back" arrow).
  const [eventPopup, setEventPopup] = useState<{
    game: GameRow;
    point: { x: number; y: number };
    fromVenue?: VenueSelection | null;
  } | null>(null);
  /** Map pixel position (legacy — used only if create-game needs viewport anchor). */
  const [bumpGameId, setBumpGameId] = useState<string | null>(null); // game id currently playing the tap-pulse
  const [colocatedModalGames, setColocatedModalGames] = useState<GameRow[] | null>(null); // games stacked at one spot
  const [colocatedModalNotes, setColocatedModalNotes] = useState<MapNoteRow[] | null>(null); // notes stacked at one spot
  /** Bumped whenever the venue point list is rebuilt, so note↔venue matching re-runs. */
  const [venuePointsEpoch, setVenuePointsEpoch] = useState(0);
  // Press-and-hold (long-press) Create Game: progress ring (0→1) drawn at the contact point.
  const [longPress, setLongPress] = useState<{ x: number; y: number; progress: number } | null>(null);
  // Latest create-game callback, read by the long-press effect so it never re-binds canvas listeners.
  const onMapLongPressRef = useRef(onMapLongPress);
  onMapLongPressRef.current = onMapLongPress;
  const onMapDoubleTapRef = useRef(onMapDoubleTap);
  onMapDoubleTapRef.current = onMapDoubleTap;
  const lastLongPressAtRef = useRef(0);
  const isMobile = useIsMobile();
  // Read inside stable callbacks (openGameCard, the long-press handler) without re-binding them.
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  const cinematicTier = useMemo(() => MapCfg.getCinematicTier(isMobile), [isMobile]);
  const cinematicTierRef = useRef(cinematicTier);
  cinematicTierRef.current = cinematicTier;

  /**
   * Motion budget for the two continuous map animations, derived from the same
   * tier that already gates the cinematic camera — so `prefers-reduced-motion`
   * silences the halo pulse and the icon wobble through one switch rather than
   * a second, separately-maintained one.
   */
  const pulseTier = cinematicTier;
  const pulseTickMs = useMemo(() => MapCfg.getPulseTickMs(cinematicTier), [cinematicTier]);
  /**
   * Whether the venue pulse layers are currently visible. Owned by
   * `applyMapLayerVisibility` so the rAF loop does not have to call
   * `getLayoutProperty` twice a frame — that getter deep-clones the stored
   * value inside mapbox purely to support its own dedupe check.
   */
  const pulseVisibleRef = useRef(true);
  /** Last visibility combination WE wrote to the GL layers — see applyMapLayerVisibility. */
  const lastGlVisibilitySigRef = useRef("");
  const enable3DRef = useRef(enable3D);
  enable3DRef.current = enable3D;
  const [mapIdle, setMapIdle] = useState(false);
  const introPitchDoneRef = useRef(false);
  // Timestamps of the last venue/game tap — used to suppress the map's generic click handler right after.
  const venueInteractionTsRef = useRef(0);
  const gameInteractionTsRef = useRef(0);
  const lastHandledGamePopupNonceRef = useRef<number | null>(null); // dedupe external "open this game" requests
  const initialUserFlyDoneRef = useRef(false); // so we only auto-fly to the user once
  const gameLayersInitedRef = useRef(false); // so the game GL layers are only created once
  // Mirror the latest props/state into refs so stable event handlers can read current values without re-binding.
  const gamesRef = useRef(games);
  const notesRef = useRef(notes);
  const onSelectGameRef = useRef(onSelectGame);
  const onJoinGameRef = useRef(onJoinGame);
  const selectedGameIdRef = useRef(selectedGameId);
  const [mapUxHint, setMapUxHint] = useState<string | null>(null);
  /** Bumps when venue GL layers are first created so hover/selection paint expressions apply. */
  const [venueLayerEpoch, setVenueLayerEpoch] = useState(0);
  /** Bumps after each basemap style swap so GL layer effects re-bind even if mapLoaded batches. */
  const [basemapStyleEpoch, setBasemapStyleEpoch] = useState(0);
  const activeStyleUrl = (mapStyleUrl ?? "").trim() || MapCfg.MAP_STYLE_URL;
  const activeStyleUrlRef = useRef(activeStyleUrl);
  activeStyleUrlRef.current = activeStyleUrl;
  const userCoordsRef = useRef(userCoords);
  userCoordsRef.current = userCoords;
  const lastAppliedStyleUrlRef = useRef(activeStyleUrl);
  /**
   * Where venues load. Explicit acts only — the camera is deliberately not an input.
   *
   * `venuesCenter` is `mapSearchLocation`, which every explicit trigger already funnels
   * through: double-tap, search, and a venue opened from the feed. `userCoords` only answers
   * before the first of those, so opening the app still shows what is nearby.
   */
  const venuesFetchCenter = resolveVenueFetchAnchor({
    explicitCenter: venuesCenter,
    initialCenter: userCoords,
  });
  /** What one request must cover — the user's radius filter, never the visible width. */
  const venueNeedRadius = venueNeedRadiusKm(venueSearchRadiusKm);
  /** The ring actually requested. */
  const venueFetchRadius = venueRequestRadiusKm(venueNeedRadius, venueSearchRadiusKm);
  /** What we last actually fetched — the guard against re-requesting ground we already hold. */
  const venueCoverageRef = useRef<VenueFetchCoverage | null>(null);
  /** Debounced anchor so rapid search / map moves don’t spam Overpass + Supabase. */
  const [debouncedVenueFetchCenter, setDebouncedVenueFetchCenter] = useState(venuesFetchCenter);
  // Wait 420ms after the center stops changing before committing it, so quick pans don't trigger many fetches.
  useEffect(() => {
    if (!venuesFetchCenter) {
      setDebouncedVenueFetchCenter(null);
      return;
    }
    const tid = window.setTimeout(() => setDebouncedVenueFetchCenter(venuesFetchCenter), 420);
    return () => clearTimeout(tid); // cancel the pending update if the center changes again first
  }, [venuesFetchCenter?.lat, venuesFetchCenter?.lng]);
  // Recenter button: skip debounce so venues refresh at the user's location immediately.
  useEffect(() => {
    if ((centerOnUserTrigger ?? 0) < 1 || !venuesFetchCenter) return;
    setDebouncedVenueFetchCenter(venuesFetchCenter);
  }, [centerOnUserTrigger, venuesFetchCenter?.lat, venuesFetchCenter?.lng]);
  // Double-tap "search this spot": also skip the debounce — the tap is already an explicit commit.
  useEffect(() => {
    if (mapSearchEpoch < 1 || !venuesFetchCenter) return;
    setDebouncedVenueFetchCenter(venuesFetchCenter);
  }, [mapSearchEpoch, venuesFetchCenter?.lat, venuesFetchCenter?.lng]);

  // The `moveend`/`zoomend` sampler that used to live here is gone with the viewport-following
  // anchor. It set state nothing reads any more, so keeping it would re-render the map on every
  // gesture purely to record where the camera was.
  const venueClustersRef = useRef<VenueClusterPoint[]>([]);
  /** Last `mapSearchEpoch` whose stale venue pins were wiped — one wipe per double-tap. */
  const lastWipedSearchEpochRef = useRef(0);
  const onVenuesFetchLoadingChangeRef = useRef(onVenuesFetchLoadingChange);
  onVenuesFetchLoadingChangeRef.current = onVenuesFetchLoadingChange;
  const onVenuesChangeRef = useRef(onVenuesChange);
  onVenuesChangeRef.current = onVenuesChange;

  gamesRef.current = games;
  notesRef.current = notes;
  onSelectGameRef.current = onSelectGame;
  onJoinGameRef.current = onJoinGame;
  selectedGameIdRef.current = selectedGameId;
  const selectedVenuePulseRef = useRef(selectedVenue);
  selectedVenuePulseRef.current = selectedVenue;
  const bumpGameIdRef = useRef(bumpGameId);
  bumpGameIdRef.current = bumpGameId;
  /** GL game icon hover: smooth zoom-out (icon-size has no layout transition in Mapbox). */
  const gameIconHoverIdRef = useRef<string | null>(null);
  const gameIconHoverTRef = useRef(0);
  const gameIconHoverTargetRef = useRef(0);
  /** Smooth click pulse (replaces instant 1.08 bump). */
  const bumpAnimationRef = useRef<{ gameId: string; startMs: number } | null>(null);
  /** performance.now() for dt-based exponential smoothing (frame-rate independent). */
  const gameIconHoverLastTsRef = useRef<number | null>(null);
  /** Venue dot hover: rAF-driven smooth zoom-out (feature-state changes don't trigger GL transitions). */
  const venueHoverIdRef = useRef<string | null>(null);
  const venueHoverTRef = useRef(0);
  const venueHoverTargetRef = useRef(0);
  /** Phase-integrated pulse + smoothed hz (idle ↔ slow when venue selected) */
  const venuePulsePhaseRef = useRef(0);
  const venuePulseHzRef = useRef(MapCfg.VENUE_DOT_PULSE_HZ_IDLE);
  const venuePulseLastTRef = useRef<number | null>(null);

  /**
   * Style writes for the game-icon layers, deduped against what we last wrote.
   *
   * Keyed on `basemapStyleEpoch` because the cache records OUR writes, not the
   * layer's actual state: a style swap resets those layers to their declared
   * values while a stale cache would still claim the animated value had been
   * written, freezing the wobble. A new epoch hands out a new cache.
   */
  const gameIconWritesRef = useRef(new StyleWriteCache());
  useEffect(() => {
    gameIconWritesRef.current.reset();
  }, [basemapStyleEpoch]);

  /**
   * Starters for the two rAF loops, published by the effects that own them.
   *
   * Both loops now stop themselves the moment they have nothing left to animate,
   * because a running loop means a redrawing map: every mapbox style write calls
   * `_update(true)` → `triggerRepaint()` whether or not the value changed, and a
   * write with the default 300ms transition keeps the style dirty — so the map
   * never fires `idle` and never stops drawing. Anything that gives a loop new
   * work (hover, a tap bump, fresh venues, a selection) calls the matching
   * starter; `null` means the loop's effect is not mounted.
   */
  const startGameIconMotionRef = useRef<(() => void) | null>(null);
  const startVenuePulseRef = useRef<((burst?: boolean) => void) | null>(null);

  // Smooth tap pulse on the game sport icon when opening the join modal (see GAME_ICON_BUMP_DURATION_MS).
  // Records the start time so the rAF loop can animate the icon shrinking-then-returning.
  const bumpClearTimerRef = useRef<number | null>(null);
  const bumpGameIcon = (gameId: string) => {
    bumpAnimationRef.current = { gameId, startMs: performance.now() };
    startGameIconMotionRef.current?.();
    setBumpGameId(gameId);
    bumpGameIdRef.current = gameId;
    // Clearing this used to happen inside the rAF, where it fired a setState
    // from a render callback — and because `bumpGameId` is a dependency of two
    // DOM-marker effects, that tore down and rebuilt both marker collections
    // (each with its own React root) mid-animation. Own the clear here instead.
    if (bumpClearTimerRef.current != null) window.clearTimeout(bumpClearTimerRef.current);
    bumpClearTimerRef.current = window.setTimeout(() => {
      bumpClearTimerRef.current = null;
      setBumpGameId(null);
    }, MapCfg.GAME_ICON_BUMP_DURATION_MS);
  };
  useEffect(
    () => () => {
      if (bumpClearTimerRef.current != null) window.clearTimeout(bumpClearTimerRef.current);
    },
    []
  );

  const selectedVenueIdRef = useRef<string | null>(null);
  selectedVenueIdRef.current = selectedVenue?.id ?? null;

  /**
   * Select a game, pulse its icon, and open its card at a screen point.
   *
   * Lives out here rather than inside the layer effect because two callers need it: the GL
   * icon click, and the venue modal — a game absorbed by a venue pin has no icon to click,
   * so the modal's row is its only way to this card.
   */
  const openGameCard = useCallback(
    (game: GameRow, point: { x: number; y: number }, fromVenue: VenueSelection | null = null) => {
      gameInteractionTsRef.current = Date.now();
      onSelectGameRef.current(game);
      bumpGameIcon(game.id);
      setEventPopup({ game, point, fromVenue });
      // The panel covers the left half on a wide screen: bring the game into the half
      // that is still visible, without changing how far in the map is zoomed.
      const map = mapRef.current;
      if (map && Number.isFinite(game.lat) && Number.isFinite(game.lng)) {
        map.easeTo({
          center: [game.lng, game.lat],
          offset: placePanelCameraOffset(isMobileRef.current, window.innerWidth, map.getContainer().clientWidth),
          duration: 450,
        });
      }
    },
    [],
  );

  /**
   * Where to anchor a game's card.
   *
   * The card is drawn above its point (`translate(-50%, calc(-100% - 14px))`), so a game near
   * the top or the edge of the viewport would clip off-screen. Project the game's own coords
   * when they land comfortably inside the container, otherwise fall back to the centre — the
   * same anchor the live-strip path uses.
   */
  const gameCardAnchor = useCallback((game: GameRow): { x: number; y: number } => {
    const map = mapRef.current;
    const rect = map?.getContainer().getBoundingClientRect();
    const centre = { x: (rect?.width ?? 0) / 2, y: (rect?.height ?? 0) / 2 };
    if (!map || !rect) return centre;

    try {
      const p = map.project([game.lng, game.lat]);
      const MARGIN_X = 160; // half the card's max width
      const MARGIN_TOP = 260; // the card hangs above the point
      const inside =
        p.x >= MARGIN_X &&
        p.x <= rect.width - MARGIN_X &&
        p.y >= MARGIN_TOP &&
        p.y <= rect.height - 16;
      return inside ? { x: p.x, y: p.y } : centre;
    } catch (_) {
      return centre;
    }
  }, []);

  /** 0–1 easing with flat derivatives at endpoints (smooth hover zoom in/out). */
  const smootherstep = (t: number) => {
    const x = Math.min(1, Math.max(0, t));
    return x * x * x * (x * (x * 6 - 15) + 10);
  };

  /** Individual game sport icons: bump pulse / selection / hover + icon-rotate (must stay in one update so Mapbox doesn’t drop rotation). */
  // Recomputes the size, glow halo, opacity, and gentle wobble for every game icon each frame.
  const applyGameIconLayout = useCallback(() => {
    const map = mapRef.current;
    if (!map?.getLayer(L_GAME_ICON)) return; // layer not built yet
    const sid = selectedGameIdRef.current ?? ""; // currently selected game id
    const hid = gameIconHoverIdRef.current; // game id under the mouse, if any
    const z = map.getZoom?.() ?? 13;
    // Grow icons as you zoom in and shrink as you zoom out, for a pseudo-3D depth feel.
    const zoomScale = (() => {
      // Screen-space "3D" feel: bigger when zoomed in, smaller when zoomed out.
      // Tuned so it doesn't explode at street-level zoom.
      const z0 = 10.5;
      const z1 = 16.5;
      const t = Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
      return 0.78 + (1.28 - 0.78) * t;
    })();
    const base = MapCfg.GAME_ICON_LAYOUT_BASE * zoomScale; // normal icon size at this zoom
    const bumpLow = base * MapCfg.GAME_ICON_GL_CLICK_DIP_MULT; // smallest size at the dip of a tap pulse

    // Figure out how far through the tap-pulse animation we are (0 = none, up to 1 at peak).
    let bumpAnimId: string | null = null;
    let bumpPulse = 0;
    const anim = bumpAnimationRef.current;
    if (anim) {
      const elapsed = performance.now() - anim.startMs;
      const dur = MapCfg.GAME_ICON_BUMP_DURATION_MS;
      if (elapsed >= dur) {
        // Pulse finished — drop the ref the rAF owns. The React state is
        // cleared by the timer set in `bumpGameIcon`, deliberately not from
        // here: a setState issued inside the animation frame rebuilt two whole
        // DOM-marker collections mid-bump.
        bumpAnimationRef.current = null;
        bumpPulse = 0;
      } else {
        bumpPulse = MapCfg.glIconClickBumpPulse(elapsed, dur); // current pulse strength
        bumpAnimId = anim.gameId;
      }
    }

    /** Zoom out (smaller icon-size) at peak pulse, then return — matches HTML `htmlPinPressScale`. */
    const bumpSize = base - (base - bumpLow) * bumpPulse;
    const hoverTarget = base * MapCfg.GAME_ICON_HOVER_MULT;
    const ht = smootherstep(gameIconHoverTRef.current);
    const hoverSize = hid ? base + (hoverTarget - base) * ht : base;

    const glowW = bumpPulse * 3;
    const glowBlur = bumpPulse * 1;

    // De-emphasize non-selected games when a game or venue is selected.
    const hasSelection = Boolean(sid) || Boolean(selectedVenueIdRef.current);

    // —— Write budgeting ————————————————————————————————————————————————
    // Every write below used to fire on all 60 frames per second, forever.
    // mapbox dedupes a write whose value deepEquals the current one, so most
    // of these were already no-ops *inside* mapbox — but we still paid to
    // allocate the expression array and to have mapbox deep-clone the stored
    // value for the comparison. Quantizing the inputs and gating each write on
    // a signature means the array is not even built unless something changed.
    // See ../map/animationBudget for the full reasoning.
    const writes = gameIconWritesRef.current;
    const qBase = quantize(base, EPS.iconSize);
    const qHover = quantize(hoverSize, EPS.iconSize);
    const qBump = quantize(bumpSize, EPS.iconSize);
    const qGlowW = quantize(glowW, 0.05);
    const qGlowB = quantize(glowBlur, 0.02);
    /** Bump styling only shows above this threshold, so below it the id is irrelevant. */
    const glowId = bumpAnimId && bumpPulse > 0.02 ? bumpAnimId : "";

    // Size: pick each icon's size based on whether it's pulsing, selected,
    // hovered, or normal — applied to the whole layer in one go. This is a
    // LAYOUT property on a symbol layer, so a differing value reloads every
    // tile of the source; it must stay quantized.
    writes.writeExpression(
      map,
      L_GAME_ICON,
      "icon-size",
      `${bumpAnimId ?? ""}|${qBump}|${sid}|${hid ?? ""}|${qHover}|${qBase}`,
      () => {
        const sizeCase: unknown[] = ["case"];
        if (bumpAnimId) {
          sizeCase.push(["==", ["get", "id"], bumpAnimId], bumpSize); // the tapped icon uses the pulse size
        }
        sizeCase.push(
          ["==", ["get", "id"], sid],
          MapCfg.GAME_ICON_LAYOUT_SELECTED, // selected icon
          ["==", ["get", "id"], hid ?? ""],
          hoverSize, // hovered icon
          base // everything else
        );
        return sizeCase as import("mapbox-gl").PropertyValueSpecification<number>;
      },
      "layout"
    );

    writes.writeExpression(map, L_GAME_ICON, "icon-halo-color", `${glowId}|${sid}`, () => {
      const haloColorCase: unknown[] = ["case"];
      if (glowId) haloColorCase.push(["==", ["get", "id"], glowId], "rgba(251, 191, 36, 0.72)");
      haloColorCase.push(["==", ["get", "id"], sid], "rgba(251, 191, 36, 0.55)", "rgba(0, 0, 0, 0)");
      return haloColorCase as import("mapbox-gl").PropertyValueSpecification<string>;
    });

    writes.writeExpression(map, L_GAME_ICON, "icon-halo-width", `${glowId}|${qGlowW}|${sid}`, () => {
      const haloWCase: unknown[] = ["case"];
      if (glowId) haloWCase.push(["==", ["get", "id"], glowId], glowW);
      haloWCase.push(["==", ["get", "id"], sid], 2, 0);
      return haloWCase as import("mapbox-gl").PropertyValueSpecification<number>;
    });

    writes.writeExpression(map, L_GAME_ICON, "icon-halo-blur", `${glowId}|${qGlowB}|${sid}`, () => {
      const haloBlurCase: unknown[] = ["case"];
      if (glowId) haloBlurCase.push(["==", ["get", "id"], glowId], glowBlur);
      haloBlurCase.push(["==", ["get", "id"], sid], 0.8, 0);
      return haloBlurCase as import("mapbox-gl").PropertyValueSpecification<number>;
    });

    // These two depend only on discrete state, so at rest they write nothing.
    const opacitySig = `${sid}|${hasSelection ? 1 : 0}`;
    writes.writeExpression(map, L_GAME_ICON, "icon-opacity", opacitySig, () => [
      "case",
      ["==", ["get", "id"], sid],
      1,
      hasSelection ? 0.55 : 0.92,
    ]);
    writes.writeExpression(map, L_GAME_COUNT, "text-opacity", opacitySig, () => [
      "case",
      ["==", ["get", "id"], sid],
      1,
      hasSelection ? 0.6 : 0.92,
    ]);

    // The ambient icon wobble that used to live here is gone. `icon-rotate` is a
    // LAYOUT property on a symbol layer, so every value that differed reloaded
    // every tile of SRC_GAMES — re-tile, re-run symbol layout on the worker,
    // rebuild buckets, re-upload GL buffers, re-run placement — and each write
    // also forced a repaint of the whole map. Quantizing took it from 60 writes
    // a second to ~8; eight tile reloads a second is still eight too many for a
    // ±5° tilt nobody asked for. The layer declares `icon-rotate: 0`, so icons
    // now sit flat and the map can reach `idle`. Motion that earns its keep
    // (press bump, hover, selection) is all still here, and all of it is finite.
  }, [gameIconWritesRef]);

  // —— Map init: sports-first dark basemap, terrain, fog ———
  // Runs once to create the Mapbox map, then tears it down on unmount/dependency change.
  useEffect(() => {
    setMapError(null);
    if (!MAPBOX_TOKEN || !containerRef.current) return; // need a token and a container div
    if (mapRef.current) return; // already created — don't make a second map

    let cancelled = false; // guards against the async load finishing after unmount

    loadMapboxGl().then((mapboxgl) => {
      if (cancelled) return;
      const container = containerRef.current;
      if (!container) return;

      mapboxgl.accessToken = MAPBOX_TOKEN;

      try {
        container.innerHTML = "";
      } catch (_) {
        return;
      }

      let map: import("mapbox-gl").Map | null = null;
      const styleAtInit = activeStyleUrlRef.current;
      const coordsAtInit = userCoordsRef.current;
      try {
        map = new mapboxgl.Map({
          container,
          style: styleAtInit,
          center: coordsAtInit ? [coordsAtInit.lng, coordsAtInit.lat] : [-98, 40],
          zoom: 15,
          pitch: 0,
          // Init-only option, so it reads the tier once: MSAA costs a second
          // render target and a resolve per frame, which a device without GPU
          // acceleration pays entirely on the CPU.
          antialias: cinematicTierRef.current === "full",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMapError(msg);
        return;
      }

      if (cancelled) {
        try {
          map.remove();
        } catch (_) {}
        return;
      }

      mapRef.current = map;
      lastAppliedStyleUrlRef.current = styleAtInit;
      if (import.meta.env.DEV) {
        // Dev-only handle for console debugging and headless UI checks (never in prod builds).
        (window as unknown as { __FUN_MAP__?: unknown }).__FUN_MAP__ = map;
      }

      const loadTimeoutId = window.setTimeout(() => {
        if (cancelled || mapRef.current !== map) return;
        if (!map!.loaded()) {
          setMapError("Map timed out while loading. Check your network or Mapbox token.");
        }
      }, 20000);

      // Once the basemap finishes loading: terrain/fog by tier, disable dbl-click zoom.
      map.on("load", () => {
        window.clearTimeout(loadTimeoutId);
        if (cancelled || mapRef.current !== map) return;
        setMapLoaded(true);
        setMapError(null);
        // The basemap theme + terrain are applied by the effect that watches
        // `mapLoaded` / `basemapStyleEpoch` (below). Calling it here as well ran
        // ~70 paint writes and setLights twice on every cold load.
        try {
          map!.doubleClickZoom?.disable();
        } catch (_) {}

        map!.once("idle", () => {
          if (cancelled || mapRef.current !== map) return;
          setMapIdle(true);
          const idleTier = effectiveCinematicTier(enable3DRef.current, cinematicTierRef.current);
          if (!introPitchDoneRef.current && idleTier !== "off") {
            introPitchDoneRef.current = true;
            map!.easeTo({
              pitch: MapCfg.getCinematicIntroPitch(idleTier),
              duration: MapCfg.CINEMATIC_INTRO_PITCH_DURATION_MS,
              easing: MapCfg.easeOutQuad,
            });
          }
        });
      });

      map.on("error", (e) => {
        const msg = e.error?.message ?? "";
        // Tile/sprite/source failures are routine — never tear down the whole map for them.
        if ((e as { sourceId?: string }).sourceId) return;
        if (/access token|unauthorized|401|403/i.test(msg)) {
          setMapError(msg || "Mapbox authentication failed");
        }
      });
    }).catch((err: unknown) => {
      if (cancelled) return;
      // The map's file from before a deploy: reload into the new one, not an error.
      if (isChunkLoadError(err) && recoverFromStaleChunk(err)) return;
      const msg = err instanceof Error ? err.message : String(err);
      setMapError(msg || "Failed to load mapbox-gl");
    });

    // Cleanup on unmount: remove markers and destroy the map so nothing leaks.
    return () => {
      cancelled = true;
      gameLayersInitedRef.current = false;
      initialUserFlyDoneRef.current = false;
      introPitchDoneRef.current = false;
      setMapIdle(false);
      setMapLoaded(false);
      // Clear pulsating note markers before tearing down the map.
      for (const entry of noteMarkerEntriesRef.current.values()) {
        try { entry.dispose(); } catch (_) { /* noop */ }
        try { entry.marker.remove(); } catch (_) { /* noop */ }
      }
      noteMarkerEntriesRef.current.clear();
      const m = mapRef.current;
      if (m) {
        removeVenueGlLayers(m);
        try {
          m.remove();
        } catch (_) {}
        mapRef.current = null;
      }
    };
  }, [MAPBOX_TOKEN]);

  // —— Basemap style toggle (satellite, etc.) ———
  // Swaps the map style when the user changes basemaps. setStyle wipes our custom
  // sources/layers, so we reset the init flags and let the other effects rebuild them.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !MAPBOX_TOKEN) return;
    const prev = lastAppliedStyleUrlRef.current;
    const next = activeStyleUrl;
    if (!next || next === prev) return; // nothing to change

    lastAppliedStyleUrlRef.current = next;
    gameLayersInitedRef.current = false; // game layers will need rebuilding
    venueClustersRef.current = [];
    removeVenueGlLayers(map);
    setMapLoaded(false); // flips back true on style.load below

    let cancelled = false;
    const finishStyleSwap = () => {
      if (cancelled) return;
      removeVenueGlLayers(map);
      venueClustersRef.current = [];
      gameLayersInitedRef.current = false;
      setBasemapStyleEpoch((n) => n + 1); // the basemap effect re-applies theme + terrain
      setMapLoaded(true);
      setMapIdle(false);
      map.once("idle", () => {
        if (cancelled || mapRef.current !== map) return;
        setMapIdle(true);
      });
    };

    const onStyleLoad = () => {
      window.clearTimeout(styleRecoveryId);
      finishStyleSwap();
    };

    const styleRecoveryId = window.setTimeout(() => {
      if (cancelled) return;
      if (!map.isStyleLoaded()) return;
      finishStyleSwap();
    }, 6000);

    try {
      map.once("style.load", onStyleLoad);
      map.setStyle(next);
    } catch (_) {
      window.clearTimeout(styleRecoveryId);
      finishStyleSwap();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(styleRecoveryId);
      try {
        map.off("style.load", onStyleLoad);
      } catch (_) {}
    };
  }, [MAPBOX_TOKEN, activeStyleUrl]);

  /**
   * The one place the basemap palette and terrain are applied: on first load, on
   * a style swap (`basemapStyleEpoch`), and when the tier or 3D mode changes.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    applyCinematicBasemap(map, effectiveCinematicTier(enable3D, cinematicTier));
  }, [mapLoaded, basemapStyleEpoch, enable3D, cinematicTier]);

  // One-time fly to user when coords first become available (avoid fighting search / sport camera)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !userCoords) return;
    if (initialUserFlyDoneRef.current) return; // only the first time
    initialUserFlyDoneRef.current = true;
    map.flyTo({
      center: [userCoords.lng, userCoords.lat],
      zoom: 16,
    });
  }, [mapLoaded, userCoords]);

  // Search / sport-driven camera: fly to a point, or fit all given points in view.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !mapCameraRequest) return;
    const req = mapCameraRequest;

    loadMapboxGl().then((mapboxgl) => {
      const m = mapRef.current;
      if (!m) return;

      // "fly" = move to a single coordinate.
      if (req.kind === "fly") {
        // The tracked viewport used to be seeded with the fly target here, because
        // `resolveVenueFetchAnchor` measured drift against the stale pre-fly viewport for the
        // whole 1.4s animation and kept discarding the new explicit centre. The anchor no
        // longer looks at the camera at all, so there is nothing left to race.
        m.flyTo({
          center: [req.lng, req.lat],
          zoom: req.zoom ?? 13,
          duration: 1400,
        });
        return;
      }

      // "fitBounds" = zoom/pan so every coordinate is visible at once.
      const coords = req.coordinates.filter((c) => Number.isFinite(c[0]) && Number.isFinite(c[1]));
      if (coords.length === 0) return;
      if (coords.length === 1) {
        // Only one point — just fly to it.
        m.flyTo({
          center: coords[0],
          zoom: 14,
          duration: 1200,
        });
        return;
      }
      // Grow a bounding box to include every coordinate, then frame it.
      const bounds = new mapboxgl.LngLatBounds(coords[0], coords[0]);
      for (let i = 1; i < coords.length; i++) bounds.extend(coords[i]);
      m.fitBounds(bounds, {
        padding: { top: 120, bottom: 240, left: 48, right: 48 },
        maxZoom: 14,
        duration: 1200,
      });
    });
  }, [mapLoaded, mapCameraRequest]);

  // Center on user when "Center on me" is pressed (works without auth; uses browser geolocation)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || centerOnUserTrigger === undefined || centerOnUserTrigger < 1) return;

    const flyToCoords = (lat: number, lng: number) => {
      map.flyTo({
        center: [lng, lat],
        zoom: 17,
      });
    };

    // Prefer the coords we already have; otherwise ask the browser for a fresh fix.
    if (userCoords) {
      flyToCoords(userCoords.lat, userCoords.lng);
      return;
    }

    if (!navigator?.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => flyToCoords(pos.coords.latitude, pos.coords.longitude),
      () => {},
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }, [mapLoaded, centerOnUserTrigger, userCoords]);

  // —— Dropped pin: where the game being created will be ——
  // One DOM marker while the create panel is open, moved rather than rebuilt when the
  // pin moves. A marker repositions with the map on its own; nothing here runs per frame.
  const draftPinMarkerRef = useRef<import("mapbox-gl").Marker | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    if (!draftPin) {
      draftPinMarkerRef.current?.remove();
      draftPinMarkerRef.current = null;
      return;
    }
    const { lat, lng } = draftPin;
    if (draftPinMarkerRef.current) {
      draftPinMarkerRef.current.setLngLat([lng, lat]);
      return;
    }
    let cancelled = false;
    void loadMapboxGl().then((mapboxgl) => {
      if (cancelled || mapRef.current !== map || draftPinMarkerRef.current) return;
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.pointerEvents = "none";
      el.innerHTML =
        '<svg width="34" height="46" viewBox="0 0 34 46" style="display:block;filter:drop-shadow(0 6px 10px rgba(0,0,0,0.55))">' +
        '<path d="M17 1C8.2 1 1 8.1 1 16.9c0 11.6 14.2 26.4 14.8 27a1.7 1.7 0 0 0 2.4 0C18.8 43.3 33 28.5 33 16.9 33 8.1 25.8 1 17 1Z" fill="#00f2fe" stroke="#020617" stroke-width="1.5"/>' +
        '<circle cx="17" cy="17" r="5.5" fill="#020617"/></svg>';
      draftPinMarkerRef.current = new mapboxgl.Marker({ element: el, anchor: "bottom" })
        .setLngLat([lng, lat])
        .addTo(map);
    });
    return () => {
      cancelled = true;
    };
  }, [mapLoaded, draftPin?.lat, draftPin?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      draftPinMarkerRef.current?.remove();
      draftPinMarkerRef.current = null;
    },
    [],
  );

  // A venue chosen from outside the map (the Nearby tracker, a deep link) replaces an open game
  // panel, exactly as tapping its pin does — two panels at once would leave the game behind the
  // venue, to reappear when the venue closes.
  useEffect(() => {
    if (selectedVenue) setEventPopup(null);
  }, [selectedVenue?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // —— Venue selection: center map on venue when sheet opens ——
  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map) return;

    if (!selectedVenue) return;

    const { lng, lat } = selectedVenue.center;

    const tier = effectiveCinematicTier(enable3D, cinematicTier);

    map.easeTo({
      center: [lng, lat],
      zoom: Math.max(map.getZoom(), 17),
      pitch: MapCfg.getCinematicVenuePitch(tier),
      bearing: MapCfg.getCinematicVenueBearing(tier),
      offset: placePanelCameraOffset(isMobile, window.innerWidth, map.getContainer().clientWidth),
      duration: MapCfg.CINEMATIC_VENUE_EASE_DURATION_MS,
    });
  }, [mapLoaded, selectedVenue?.id, selectedVenue?.center.lng, selectedVenue?.center.lat, enable3D, cinematicTier, isMobile]);

  /**
   * Open a game's card by id (the carousel, and a game you just created).
   *
   * Deliberately depends on `games`: a game created a moment ago is not in the
   * list yet, because the refetch that will bring it is still in flight. The
   * nonce is only marked handled once the row actually arrives, so this re-runs
   * on the next list and opens the card then. A request for a game that never
   * arrives simply never opens, which is the right outcome for one that was
   * filtered out or is out of range.
   */
  useEffect(() => {
    if (!mapLoaded || !gamePopupRequest) return;
    if (lastHandledGamePopupNonceRef.current === gamePopupRequest.nonce) return;

    const map = mapRef.current;
    if (!map) return;

    const game = games.find((g) => g.id === gamePopupRequest.gameId);
    if (!game) return; // not on the map yet — try again when the list changes

    // Close venue popup (if open) and ensure game selection is synced.
    onSelectVenue(null);
    onSelectGameRef.current(game);

    const rect = map.getContainer().getBoundingClientRect();
    const mapPoint = { x: rect.width / 2, y: rect.height / 2 };

    gameInteractionTsRef.current = Date.now();
    setEventPopup(null);
    setColocatedModalGames(null);
    setColocatedModalNotes(null);

    // Wait for the camera to recenter, then pulse the icon and open the game card.
    const t = window.setTimeout(() => {
      // Handled once it is open, not before. Marked up front, a games refetch landing
      // inside these 650 ms — which recentering on the game itself causes — re-ran
      // this effect, the cleanup cancelled this timer, and the early return above
      // skipped the request for good: on a fast connection the linked game's card
      // never opened. Now a refetch just restarts the wait.
      lastHandledGamePopupNonceRef.current = gamePopupRequest.nonce;
      openGameCard(game, mapPoint);
    }, 650);

    return () => window.clearTimeout(t);
  }, [mapLoaded, gamePopupRequest, games, onSelectVenue]);

  /**
   * Mapbox Directions walking route overlay. A route outlives the popup that started it, so this
   * paints in place: swapping route A → B updates the existing source instead of dropping and
   * re-adding the layer (which would flicker). Teardown lives in its own effect below so it only
   * fires on unmount / style swap, never on a route change.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    if (!directionsGeometry) {
      removeDirectionsOverlay(map);
      return;
    }

    const fc: GeoJSON.FeatureCollection = {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: directionsGeometry }],
    };

    const existing = map.getSource(DIRECTIONS_SOURCE_ID) as import("mapbox-gl").GeoJSONSource | undefined;
    if (existing) {
      existing.setData(fc);
      return;
    }

    map.addSource(DIRECTIONS_SOURCE_ID, { type: "geojson", data: fc });
    map.addLayer({
      id: DIRECTIONS_LAYER_ID,
      type: "line",
      source: DIRECTIONS_SOURCE_ID,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#34d399",
        "line-width": 4,
        "line-opacity": 0.88,
      },
    });
  }, [directionsGeometry, mapLoaded]);

  /** Drop the route overlay when the map goes away or the basemap style is swapped out. */
  useEffect(() => {
    return () => {
      const map = mapRef.current;
      if (map) removeDirectionsOverlay(map);
    };
  }, [mapLoaded]);

  /** Venue dot + sport icon paint when selection changes. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const sel = selectedVenue?.id ?? "";

    if (map.getLayer(L_VENUE_DOTS)) {
      map.setPaintProperty(L_VENUE_DOTS, "circle-radius", [
        "case",
        ["==", ["get", "id"], sel],
        MapCfg.VENUE_DOT_RADIUS_SELECTED_PX,
        MapCfg.VENUE_DOT_RADIUS_PX,
      ]);
      map.setPaintProperty(L_VENUE_DOTS, "circle-color", [
        "case",
        ["==", ["get", "id"], sel],
        MapCfg.VENUE_DOT_COLOR_SELECTED,
        MapCfg.VENUE_DOT_COLOR,
      ]);
      map.setPaintProperty(L_VENUE_DOTS, "circle-opacity", [
        "case",
        ["==", ["get", "id"], sel],
        0.95,
        ["boolean", ["feature-state", "hover"], false],
        0.5,
        0.55,
      ]);
    }

    if (map.getLayer(L_VENUE_SPORT_ICON)) {
      map.setLayoutProperty(L_VENUE_SPORT_ICON, "icon-size", [
        "case",
        ["==", ["get", "id"], sel],
        MapCfg.VENUE_ICON_LAYOUT_BASE * 1.12,
        MapCfg.VENUE_ICON_LAYOUT_BASE,
      ]);
    }
  }, [mapLoaded, selectedVenue, venueLayerEpoch]);

  /**
   * Venue halos: one breath when there is a reason to look, then stillness.
   *
   * This loop used to run for the life of the map, writing ~10 paint properties
   * every 50ms — and that was the most expensive thing the app did. Not because
   * of the writes: `Map.setPaintProperty` calls `_update(true)` → `triggerRepaint()`
   * whether or not the value changed (mapbox-gl 3.22.0, :104761), and each write
   * starts a 300ms transition during which the style is re-marked dirty every
   * frame (:105755). A write every 50ms therefore kept the entire map redrawing
   * at display rate forever, `idle` never fired, and Lighthouse measured 27–35s
   * of Total Blocking Time — nearly all of it inside mapbox, none of it visible
   * as "our" code in a profile.
   *
   * Now the halo breathes for `AMBIENT_BURST_MS` whenever something changed
   * (venues arrived, the layers were rebuilt, a venue was selected), fades its
   * amplitude to nothing over `AMBIENT_FADE_MS`, writes the resting values, and
   * stops — so the map can go idle and the GPU can sleep. The same loop still
   * eases the venue-dot hover on demand, which is why it is one loop and not two:
   * hover has to work on tiers where the ambient breath never runs at all.
   */
  useEffect(() => {
    if (!mapLoaded) return;
    /** Ambient breathing is `full` tier only; hover easing runs on every tier. */
    const ambientEnabled = Number.isFinite(pulseTickMs);
    const tickMs = ambientEnabled ? pulseTickMs : 16;

    // Scoped to this effect, so a style swap or venue-layer rebuild (both in
    // the deps) hands out a fresh cache rather than leaving us convinced we
    // already wrote values the rebuilt layer no longer has.
    const writes = new StyleWriteCache();

    let cancelled = false;
    let rafId = 0;
    let running = false;
    let burstUntil = 0;
    let ticker = makeTicker(tickMs);
    venuePulseLastTRef.current = null;

    /**
     * One evaluation of the halo state. `budgetMs` is the time to integrate.
     * Returns true while there is still something to animate.
     *
     * At `gain === 0` every value below collapses onto its mid-sweep resting
     * value, so the final frame of a burst *is* the resting write — there is no
     * separate "settle" path that could drift away from what the loop draws.
     */
    const frame = (nowMs: number, budgetMs: number): boolean => {
      const map = mapRef.current;
      const dt = Math.max(0, budgetMs / 1000);
      const gain = ambientEnabled ? MapCfg.ambientGain(nowMs, burstUntil) : 0;

      // Ease the pulse speed toward its target (slower when a venue is selected, idle otherwise).
      const targetHz = selectedVenuePulseRef.current
        ? MapCfg.VENUE_DOT_PULSE_HZ_SELECTED
        : MapCfg.VENUE_DOT_PULSE_HZ_IDLE;
      const sk = MapCfg.VENUE_DOT_PULSE_HZ_SMOOTHING;
      venuePulseHzRef.current += (targetHz - venuePulseHzRef.current) * Math.min(1, dt * sk);

      // Advance the pulse phase; the sine of this phase drives the grow/shrink below.
      venuePulsePhaseRef.current += dt * venuePulseHzRef.current * Math.PI * 2;
      const ph = venuePulsePhaseRef.current;

      /** Amplitude around the resting mid-point, scaled by the burst's gain. */
      const breathe = (sine01: number) => 0.5 + (sine01 - 0.5) * gain;

      /** Primary grow/shrink: full sine sweep 0→1 (halos expand and contract each cycle) */
      const sizeOuter = breathe((Math.sin(ph) + 1) * 0.5);
      const sizeInner = breathe((Math.sin(ph + MapCfg.VENUE_PULSE_INNER_PHASE_LAG_RAD) + 1) * 0.5);

      const gradOuter = breathe((Math.sin(ph) + 1) * 0.5);
      const gradInner = breathe((Math.sin(ph + Math.PI / 2) + 1) * 0.5);
      // Snap each channel to a 2/255 step so small gradient movements collapse
      // onto the same string and skip the write entirely. At the alphas these
      // halos composite at (<=0.22) a 2/255 delta is under half a level.
      const colOuter = steppedRgb(
        MapCfg.VENUE_PULSE_OUTER_RGB_A,
        MapCfg.VENUE_PULSE_OUTER_RGB_B,
        gradOuter
      );
      const colInner = steppedRgb(
        MapCfg.VENUE_PULSE_INNER_RGB_A,
        MapCfg.VENUE_PULSE_INNER_RGB_B,
        gradInner
      );

      // Map the 0→1 sine value onto actual radius/opacity/blur ranges for the outer halo.
      const rOuter =
        MapCfg.VENUE_DOT_PULSE_RADIUS_MIN_PX +
        sizeOuter * (MapCfg.VENUE_DOT_PULSE_RADIUS_MAX_PX - MapCfg.VENUE_DOT_PULSE_RADIUS_MIN_PX);
      const opOuter =
        MapCfg.VENUE_DOT_PULSE_OPACITY_MIN +
        sizeOuter * (MapCfg.VENUE_DOT_PULSE_OPACITY_MAX - MapCfg.VENUE_DOT_PULSE_OPACITY_MIN);
      const blOuter =
        MapCfg.VENUE_DOT_PULSE_BLUR_MIN +
        sizeOuter * (MapCfg.VENUE_DOT_PULSE_BLUR_MAX - MapCfg.VENUE_DOT_PULSE_BLUR_MIN);

      const rInner =
        MapCfg.VENUE_DOT_PULSE_INNER_RADIUS_MIN_PX +
        sizeInner * (MapCfg.VENUE_DOT_PULSE_INNER_RADIUS_MAX_PX - MapCfg.VENUE_DOT_PULSE_INNER_RADIUS_MIN_PX);
      const opInner =
        MapCfg.VENUE_DOT_PULSE_OPACITY_MIN +
        sizeInner * (MapCfg.VENUE_DOT_PULSE_INNER_OPACITY_MAX - MapCfg.VENUE_DOT_PULSE_OPACITY_MIN);
      const blInner =
        MapCfg.VENUE_DOT_PULSE_INNER_BLUR_MIN +
        sizeInner * (MapCfg.VENUE_DOT_PULSE_INNER_BLUR_MAX - MapCfg.VENUE_DOT_PULSE_INNER_BLUR_MIN);

      const strokeW =
        MapCfg.VENUE_DOT_PULSE_STROKE_WIDTH_MIN_PX +
        sizeOuter *
          (MapCfg.VENUE_DOT_PULSE_STROKE_WIDTH_MAX_PX - MapCfg.VENUE_DOT_PULSE_STROKE_WIDTH_MIN_PX);
      const colStroke = steppedRgb(
        MapCfg.VENUE_PULSE_STROKE_RGB_DARK,
        MapCfg.VENUE_PULSE_STROKE_RGB_LIGHT,
        sizeOuter
      );

      // Push the freshly-computed outer-halo values to the GL layer (only if it's
      // visible). `pulseLayersVisible` is kept up to date by applyMapLayerVisibility
      // rather than read back per tick: getLayoutProperty deep-clones the stored
      // value inside mapbox, and we were paying that twice a frame for a flag we
      // already own.
      if (pulseVisibleRef.current && map?.getLayer(L_VENUE_DOTS_PULSE)) {
        writes.writeScalar(map, L_VENUE_DOTS_PULSE, "circle-radius", quantize(rOuter, EPS.radiusPx));
        writes.writeScalar(map, L_VENUE_DOTS_PULSE, "circle-opacity", quantize(opOuter, EPS.opacity));
        writes.writeScalar(map, L_VENUE_DOTS_PULSE, "circle-blur", quantize(blOuter, EPS.blur));
        writes.writeScalar(map, L_VENUE_DOTS_PULSE, "circle-color", colOuter);
        writes.writeScalar(
          map,
          L_VENUE_DOTS_PULSE,
          "circle-stroke-width",
          quantize(strokeW, EPS.strokeWidthPx)
        );
        writes.writeScalar(map, L_VENUE_DOTS_PULSE, "circle-stroke-color", colStroke);
      }
      if (pulseVisibleRef.current && map?.getLayer(L_VENUE_DOTS_PULSE_INNER)) {
        writes.writeScalar(
          map,
          L_VENUE_DOTS_PULSE_INNER,
          "circle-radius",
          quantize(rInner, EPS.radiusPx)
        );
        writes.writeScalar(
          map,
          L_VENUE_DOTS_PULSE_INNER,
          "circle-opacity",
          quantize(opInner, EPS.opacity)
        );
        writes.writeScalar(map, L_VENUE_DOTS_PULSE_INNER, "circle-blur", quantize(blInner, EPS.blur));
        writes.writeScalar(map, L_VENUE_DOTS_PULSE_INNER, "circle-color", colInner);
      }

      // Venue dot hover: smooth zoom-out via exponential decay (feature-state snaps; rAF animates).
      // Ease the hover amount (venueHoverT) toward its target (1 = hovered, 0 = not).
      const target = venueHoverTargetRef.current;
      const current = venueHoverTRef.current;
      const newT = current + (target - current) * Math.min(1, dt * 10);
      venueHoverTRef.current = Math.abs(target - newT) < 0.002 ? target : newT; // snap when close enough
      const hoverSettled = venueHoverTRef.current === target;
      if (hoverSettled && target === 0) venueHoverIdRef.current = null;
      const hid = venueHoverIdRef.current ?? "";
      const sel = selectedVenuePulseRef.current?.id ?? "";
      if (map?.getLayer(L_VENUE_DOTS)) {
        const normalR = MapCfg.VENUE_DOT_RADIUS_PX;
        const selR = MapCfg.VENUE_DOT_RADIUS_SELECTED_PX;
        // This is the expensive write in this loop: circle-radius here is
        // data-driven over every venue feature (up to 1000), so mapbox
        // repopulates the paint vertex array for the whole layer. Gate it on
        // a signature that includes the quantized hover radius.
        if (hid) {
          const x = venueHoverTRef.current;
          const ease = x * x * (3 - 2 * x); // smoothstep
          const hoverR = normalR * MapCfg.VENUE_DOT_HOVER_SCALE;
          const interpR = quantize(normalR + (hoverR - normalR) * ease, EPS.radiusPx);
          writes.writeExpression(
            map,
            L_VENUE_DOTS,
            "circle-radius",
            `hover|${sel}|${hid}|${interpR}`,
            () => [
              "case",
              ["==", ["get", "id"], sel], selR,
              ["==", ["get", "id"], hid], interpR,
              normalR,
            ]
          );
        } else {
          // Hover finished. Put back the selection-only form, otherwise the
          // hover-shaped expression stays installed on the layer forever.
          writes.writeExpression(map, L_VENUE_DOTS, "circle-radius", `rest|${sel}`, () => [
            "case",
            ["==", ["get", "id"], sel], selR,
            normalR,
          ]);
        }
      }

      return gain > 0 || !hoverSettled;
    };

    const tick = () => {
      if (cancelled) return;
      const now = performance.now();
      const budgetMs = ticker(now);
      if (budgetMs === 0) {
        rafId = requestAnimationFrame(tick); // not due yet — cheapest possible frame
        return;
      }
      // Integrate the ACCUMULATED budget the ticker hands back, not the wall
      // delta since the last frame — the loop only advances on due ticks, so a
      // per-frame delta would run the pulse at a fraction of its intended
      // speed. The ticker already clamps a pathological gap (backgrounded tab),
      // so the phase cannot jump a whole cycle on resume.
      if (frame(now, budgetMs)) {
        rafId = requestAnimationFrame(tick); // queue the next frame
        return;
      }
      running = false; // settled: the map may now go idle
    };

    /**
     * Wake the loop. `burst` restarts the ambient breath; hover callers pass
     * nothing and only get the easing.
     */
    const start = (burst = false) => {
      if (cancelled) return;
      if (burst && ambientEnabled) burstUntil = performance.now() + MapCfg.AMBIENT_BURST_MS;
      if (running) return;
      running = true;
      ticker = makeTicker(tickMs); // fresh accumulator: a restart is not a long frame
      rafId = requestAnimationFrame(tick);
    };
    startVenuePulseRef.current = start;

    // Settle the rebuilt layers at their resting values immediately, then let the
    // burst effect below decide whether this rebuild is worth a breath.
    frame(performance.now(), 0);

    return () => {
      cancelled = true;
      running = false;
      cancelAnimationFrame(rafId); // stop the loop on cleanup
      if (startVenuePulseRef.current === start) startVenuePulseRef.current = null;
    };
    // basemapStyleEpoch / venueLayerEpoch are deps so the StyleWriteCache above
    // is rebuilt whenever the layers it memoises are: a stale cache would
    // convince us we had already written values the new layers do not have,
    // freezing the halo at its resting size.
  }, [mapLoaded, pulseTier, pulseTickMs, basemapStyleEpoch, venueLayerEpoch]);

  /**
   * What earns a breath: new venue pins, a rebuilt layer, a selection change.
   *
   * Deliberately not "every render" and not a timer — ambient motion is a way of
   * pointing at something that changed, so it starts when something changes.
   */
  useEffect(() => {
    if (!mapLoaded) return;
    startVenuePulseRef.current?.(true);
  }, [mapLoaded, venueLayerEpoch, venuePointsEpoch, selectedVenue?.id]);

  /** Geo-anchored games: clustered GL source + symbol/circle layers (no DOM markers). */
  // Decides which layers/markers are visible at the current zoom (clusters vs individual
  // game icons vs venue dots/footprints vs player avatars), and shows a "zoom in" hint.
  const applyMapLayerVisibility = useCallback(() => {
    const map = mapRef.current;
    if (!map?.getLayer(L_GAME_CLUSTERS)) return;
    const { zoom, boundsWidthKm } = getViewportMetrics(map); // current zoom + how wide the view is
    // Each helper answers a yes/no "should this be shown at this zoom?" question.
    const showClusters = shouldShowGameClusters(zoom, boundsWidthKm);
    const showIndividuals = shouldShowGameIndividuals(zoom, boundsWidthKm);
    const showVenueDot = shouldShowVenueDots(zoom);
    // Hand the pulse loop the flag it would otherwise read back per frame.
    pulseVisibleRef.current = showVenueDot;
    const showPlayers = shouldShowPlayerMarkers(zoom);

    // The GL writes below are skipped unless one of the three gates actually
    // flipped. This runs on every frame of every camera move and from half a
    // dozen effects, and `setLayoutProperty` triggers a full repaint even when
    // the value is unchanged — which is exactly what stops the map idling after
    // a gesture ends. DOM markers are still swept every call: a marker created
    // since the last run has no visibility applied yet, and a style write on an
    // element that already has that value costs nothing.
    const visSig = `${showClusters ? 1 : 0}|${showIndividuals ? 1 : 0}|${showVenueDot ? 1 : 0}`;
    if (lastGlVisibilitySigRef.current !== visSig) {
      lastGlVisibilitySigRef.current = visSig;
      applyGlLayerVisibility(map, { showClusters, showIndividuals, showVenueDot });
    }

    playerMarkersRef.current.forEach((m) => {
      const el = m.getElement();
      if (el) el.style.visibility = showPlayers ? "visible" : "hidden";
    });

    colocatedMarkerEntriesRef.current.forEach(({ marker }) => {
      const el = marker.getElement();
      if (el) el.style.visibility = showIndividuals ? "visible" : "hidden";
    });

    randomGameMarkerEntriesRef.current.forEach(({ marker }) => {
      const el = marker.getElement();
      if (el) el.style.visibility = showIndividuals ? "visible" : "hidden";
    });

    venueCountdownEntriesRef.current.forEach(({ marker }) => {
      const el = marker.getElement();
      if (el) el.style.visibility = showIndividuals ? "visible" : "hidden";
    });

    // Composite venue pins follow the *game* gate, not the venue-dot one: what they add over a
    // plain venue is games, and those games are still counted by the cluster bubbles below this
    // zoom. Venues aren't fetched under z9 anyway, so nothing is lost at the low end.
    venueActivityEntriesRef.current.forEach(({ marker }) => {
      const el = marker.getElement();
      if (el) el.style.visibility = showIndividuals ? "visible" : "hidden";
    });

    // If there are games but they're hidden because the view is too zoomed out, nudge the user.
    const g = gamesRef.current;
    setMapUxHint(
      g.length > 0 && !showClusters && !showIndividuals && zoom < MapCfg.GAME_INDIVIDUAL_MIN_ZOOM
        ? "Zoom in to explore games nearby"
        : null
    );
  }, []);

  /**
   * A rebuilt layer comes back at the visibility its definition declares, while
   * the memo above records what we last wrote — so drop the memo whenever the
   * layers are recreated, or the first gate change after a rebuild is skipped.
   */
  useEffect(() => {
    lastGlVisibilitySigRef.current = "";
  }, [basemapStyleEpoch, venueLayerEpoch]);

  /**
   * The open game card follows the live list.
   *
   * `eventPopup.game` is a snapshot taken when the pin was tapped and was never
   * re-read, so after the host pressed End the card kept offering "End game"
   * over a pin that had already gone — and a card opened before a join still
   * showed the old spots count. Re-point it at the row the map is drawing, and
   * close it when that row is no longer on the map at all (ended, cancelled,
   * filtered out, or panned past the cap).
   */
  useEffect(() => {
    if (!eventPopup) return;
    const fresh = games.find((g) => g.id === eventPopup.game.id);
    if (!fresh) {
      setEventPopup(null);
      return;
    }
    if (fresh !== eventPopup.game) {
      setEventPopup((prev) => (prev ? { ...prev, game: fresh } : prev));
    }
  }, [games, eventPopup]);

  /** Zoom-based scaling for DOM markers (HTML pins + avatar + nearby players). */
  // GL icons scale via Mapbox, but our HTML markers don't — so we manually scale them
  // up as you zoom in and down as you zoom out to match the rest of the map.
  const applyDomMarkerScale = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const z = map.getZoom?.() ?? 13;
    const z0 = 10.5; // zoom where markers are smallest
    const z1 = 16.5; // zoom where markers are largest
    const t = Math.min(1, Math.max(0, (z - z0) / (z1 - z0))); // 0→1 progress across that range
    const s = 0.78 + (1.28 - 0.78) * t; // resulting scale factor (0.78 → 1.28)

    for (const ent of colocatedMarkerEntriesRef.current) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    for (const ent of randomGameMarkerEntriesRef.current) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    for (const ent of noteClusterMarkerEntriesRef.current) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    for (const ent of playerMarkerEntriesRef.current) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    for (const ent of venueCountdownEntriesRef.current.values()) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    for (const ent of venueActivityEntriesRef.current.values()) {
      ent.scaleEl.style.transform = `scale(${s})`;
      ent.scaleEl.style.transformOrigin = "center";
    }
    const userScaleEl = userMarker2dScaleElRef.current;
    if (userScaleEl) {
      userScaleEl.style.transform = `scale(${s})`;
      userScaleEl.style.transformOrigin = "center";
    }
  }, []);

  // —— One-time setup of the game GL layers (source, cluster circles, sport icons, count labels)
  // plus all the click/hover handlers and the move/zoom listeners that update visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || gameLayersInitedRef.current) return;
    gameLayersInitedRef.current = true; // guard so this only runs once per style load

    // Only the sports actually nearby. Registering the whole 59-sport catalogue
    // here meant 59 canvas rasterizations and 59 texture uploads before a single
    // pin was drawn; the setData effect below tops this up as new sports arrive.
    registerGameSportImages(map, sportIconIdsForGames(gamesRef.current));

    // The game data source, with Mapbox's built-in clustering turned on.
    map.addSource(L_GAME_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }, // filled in by a later effect
      cluster: true,
      clusterMaxZoom: MapCfg.GAME_CLUSTER_MAX_ZOOM,
      clusterRadius: MapCfg.GAME_CLUSTER_RADIUS_PX,
    });

    // Circle drawn behind grouped games (only features that have point_count = a cluster).
    map.addLayer({
      id: L_GAME_CLUSTERS,
      type: "circle",
      source: L_GAME_SOURCE,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "rgba(30, 41, 59, 0.92)",
        "circle-radius": ["step", ["get", "point_count"], 18, 10, 22, 50, 30],
        "circle-opacity": 0.88,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": "rgba(251, 191, 36, 0.55)",
      },
    });

    // Number drawn on top of each cluster circle (how many games are grouped).
    map.addLayer({
      id: L_GAME_CLUSTER_LABEL,
      type: "symbol",
      source: L_GAME_SOURCE,
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
        "text-size": 12,
      },
      paint: {
        "text-color": "#e2e8f0",
      },
    });

    // The sport emoji icon for each individual (un-clustered, non-stacked) game.
    map.addLayer({
      id: L_GAME_ICON,
      type: "symbol",
      source: L_GAME_SOURCE,
      filter: [
        "all",
        ["!", ["has", "point_count"]], // not a cluster
        // Not drawn by something else: stacked-pin games and games absorbed by a venue's
        // composite pin both carry their glyph on a DOM marker instead.
        ["match", ["coalesce", ["get", "marker_kind"], ""], ["colocated", "at_venue"], false, true],
      ],
      layout: {
        "icon-image": ["coalesce", ["get", "sport_map_icon"], getGameMapboxIconId("other")],
        "icon-size": MapCfg.GAME_ICON_LAYOUT_BASE,
        "icon-rotate": 0,
        "icon-rotation-alignment": "viewport",
        "icon-pitch-alignment": "viewport",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
      paint: {},
    });

    // The "filled / total" player count text shown under each game icon.
    map.addLayer({
      id: L_GAME_COUNT,
      type: "symbol",
      source: L_GAME_SOURCE,
      filter: [
        "all",
        ["!", ["has", "point_count"]],
        ["match", ["coalesce", ["get", "marker_kind"], ""], ["colocated", "at_venue"], false, true],
      ],
      layout: {
        "text-field": ["concat", ["to-string", ["get", "players_filled"]], "/", ["to-string", ["get", "players_total"]]],
        "text-size": 11,
        "text-line-height": 1.05,
        "text-offset": [0, 1.55],
        "text-anchor": "top",
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
      },
      paint: {
        "text-color": "#e2e8f0",
        "text-halo-color": "rgba(2,6,23,0.92)",
        "text-halo-width": 1.35,
        "text-halo-blur": 0.35,
      },
    });

    // Notes are drawn as DOM markers in a separate effect (pulsating icon).

    // Select a game, pulse its icon, and open its card at the given screen point.
    const openPopupForGame = openGameCard;

    // Translate a clicked GL feature back to its full game row, then open the popup.
    const openGameFromFeature = (e: {
      features?: import("mapbox-gl").MapboxGeoJSONFeature[];
      point: { x: number; y: number };
    }) => {
      const f = e.features?.[0];
      const gid = f?.properties?.id;
      if (!gid) return;
      const game = gamesRef.current.find((g) => g.id === gid);
      if (game) openPopupForGame(game, e.point);
    };

    // Click a cluster: zoom in just enough to break it apart into its members.
    map.on("click", L_GAME_CLUSTERS, (e) => {
      if (!e.features?.length) return;
      const f = e.features[0];
      const src = map.getSource(L_GAME_SOURCE) as import("mapbox-gl").GeoJSONSource;
      const raw = f.properties?.cluster_id;
      const clusterId = typeof raw === "number" ? raw : Number(raw);
      if (raw == null || Number.isNaN(clusterId)) return;
      // Mapbox tells us the zoom at which this cluster expands; ease there.
      src.getClusterExpansionZoom(clusterId, (err, z) => {
        if (err || z == null) return;
        const coords = (f.geometry as import("geojson").Point).coordinates as [number, number];
        map.easeTo({ center: coords, zoom: Math.min(z + 0.5, 16), duration: 450 });
      });
    });

    // Click an individual game icon: open its card.
    map.on("click", L_GAME_ICON, openGameFromFeature);

    // Cursor feedback over clusters.
    map.on("mouseenter", L_GAME_CLUSTERS, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", L_GAME_CLUSTERS, () => {
      map.getCanvas().style.cursor = "";
    });

    // Hover an individual game icon: cursor + start the grow-on-hover animation.
    map.on("mouseenter", L_GAME_ICON, (e) => {
      map.getCanvas().style.cursor = "pointer";
      const f = e.features?.[0];
      const gid = f?.properties?.id as string | undefined;
      if (!gid) return;
      if (gameIconHoverIdRef.current !== gid) {
        gameIconHoverIdRef.current = gid;
        gameIconHoverTRef.current = 0;
      }
      gameIconHoverTargetRef.current = 1;
      startGameIconMotionRef.current?.();
    });
    map.on("mouseleave", L_GAME_ICON, () => {
      map.getCanvas().style.cursor = "";
      gameIconHoverTargetRef.current = 0;
      startGameIconMotionRef.current?.();
    });

    // Throttle visibility/scale updates to one per animation frame while the map moves.
    let visRaf = 0;
    const scheduleVis = () => {
      if (visRaf) cancelAnimationFrame(visRaf);
      visRaf = requestAnimationFrame(() => {
        visRaf = 0;
        applyMapLayerVisibility();
        applyDomMarkerScale();
      });
    };

    // Recompute what's visible and how big DOM markers are as the camera moves/zooms.
    map.on("move", scheduleVis);
    map.on("zoom", scheduleVis);
    map.on("moveend", applyMapLayerVisibility);
    map.on("zoomend", applyMapLayerVisibility);

    applyMapLayerVisibility(); // run once now for the initial view
    applyDomMarkerScale();

    // Detach all the listeners we added when this effect tears down.
    return () => {
      map.off("move", scheduleVis);
      map.off("zoom", scheduleVis);
      map.off("moveend", applyMapLayerVisibility);
      map.off("zoomend", applyMapLayerVisibility);
      gameIconHoverIdRef.current = null;
      gameIconHoverTRef.current = 0;
      gameIconHoverTargetRef.current = 0;
      gameIconHoverLastTsRef.current = null;
    };
  }, [
    mapLoaded,
    basemapStyleEpoch,
    applyMapLayerVisibility,
    applyDomMarkerScale,
    applyGameIconLayout,
    openGameCard,
  ]);

  /**
   * What sits on a venue, and what stands alone.
   *
   * Both splits must be computed before any of the render effects below, because every one of
   * them needs to know what the venue pins have already taken.
   *
   * Notes and games are absorbed for the same reason: their markers land on the venue's own
   * coordinate and cover it. A note's DOM pin always paints above the GL venue layers; a
   * game's GL icon paints after the venue layer *and* makes `onVenuePointClick` bail on its
   * hit-test guard — which is what left venues with games both invisible and unclickable.
   * Absorbed items lose their own pin and ride on the venue's composite pin instead.
   */
  const venueAnchors = useMemo(
    () =>
      venueClustersRef.current.map((c) => ({
        id: c.properties.id,
        lat: c.lat,
        lng: c.lng,
      })),
    // venuePointsEpoch stands in for venueClustersRef, which is a ref and can't be a dep.
    [venuePointsEpoch]
  );

  const { anchored: notesByVenueId, floating: floatingNotes } = useMemo(
    () => partitionNotesByVenue(notes, venueAnchors, MapCfg.NOTE_VENUE_ABSORB_RADIUS_METERS),
    [notes, venueAnchors]
  );

  const { singles: floatingNoteSingles, groups: floatingNoteGroups } = useMemo(
    () => splitColocated(floatingNotes),
    [floatingNotes]
  );

  // mapMinuteEpoch re-runs the ended-game check as time passes — but a minute in
  // which nothing ended must not hand out a new Map, because its identity is what
  // the absorbed-id set, the composite venue pins and the GL source all key off.
  const gamesByVenueId = useStableMapOfArrays(
    useMemo(
      () =>
        partitionGamesByVenue(
          games,
          venueAnchors,
          MapCfg.GAME_VENUE_ABSORB_RADIUS_METERS,
          Date.now()
        ).anchored,
      [games, venueAnchors, mapMinuteEpoch]
    )
  );

  /** Flat id set — the form every render path needs to ask "is this one already on a venue?". */
  const absorbedGameIds = useMemo(() => {
    const ids = new Set<string>();
    for (const list of gamesByVenueId.values()) {
      for (const g of list) ids.add(g.id);
    }
    return ids;
  }, [gamesByVenueId]);

  /** Venues that carry activity — these leave the GL source and render as composite DOM pins. */
  const activeVenues = useMemo(() => {
    return venueClustersRef.current.filter((c) => (gamesByVenueId.get(c.properties.id)?.length ?? 0) > 0);
  }, [gamesByVenueId, venuePointsEpoch]);

  /** Push game GeoJSON into clustered source (capped by viewport for performance). */
  // Whenever the games list (or selection/minute tick) changes, feed fresh data to the GL source.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource(L_GAME_SOURCE) as import("mapbox-gl").GeoJSONSource | undefined;
    if (!src) return;

    // Limit to the games near the viewport so we never push thousands of features at once.
    const capped = limitGamesForMapViewport(games, map, MapCfg.MAX_VISIBLE_INDIVIDUAL_GAMES);
    const geojson = gamesToGeoJSON(capped, selectedGameId, absorbedGameIds);
    // Before the data, never after: a symbol whose `icon-image` names an image the
    // style does not hold renders nothing at all, with no warning.
    registerGameSportImages(map, sportIconIdsInFeatures(geojson.features));
    src.setData(geojson);
    applyMapLayerVisibility();
    // No mapMinuteEpoch: nothing here reads the clock. What the minute tick can
    // change is which games are absorbed by a venue, and that arrives as a new
    // `absorbedGameIds` — only when the membership actually changed.
  }, [
    mapLoaded,
    basemapStyleEpoch,
    games,
    selectedGameId,
    absorbedGameIds,
    applyMapLayerVisibility,
  ]);

  /**
   * Render standalone notes as pulsating DOM markers (Letter/Note icon).
   * One `mapboxgl.Marker` per note, diffed by id across renders.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    let cancelled = false;
    void loadMapboxGl().then((mapboxgl) => {
      if (cancelled || mapRef.current !== map) return;
      const Marker = mapboxgl.Marker;

      const existing = noteMarkerEntriesRef.current; // markers already on the map, keyed by note id
      const notes = floatingNoteSingles; // venue-anchored and stacked notes are drawn elsewhere
      const nextById = new Map<string, MapNoteRow>(notes.map((n) => [n.id, n])); // notes we want now

      // Drop markers whose notes are no longer present.
      for (const [id, entry] of existing) {
        if (!nextById.has(id)) {
          try { entry.marker.remove(); } catch (_) { /* noop */ }
          existing.delete(id);
        }
      }

      // Add or update markers for current notes.
      for (const note of notes) {
        const prev = existing.get(note.id);
        if (prev) {
          // Reposition (lat/lng can change if note is updated server-side).
          try { prev.marker.setLngLat([note.lng, note.lat]); } catch (_) { /* noop */ }
          continue;
        }

        const root = document.createElement("button");
        root.type = "button";
        root.className = "fun-note-marker";
        root.setAttribute("aria-label", "Open map note");
        root.innerHTML =
          '<span class="pulse-ring" aria-hidden="true"></span>' +
          '<span class="pulse-ring delay" aria-hidden="true"></span>' +
          '<span class="icon-chip" aria-hidden="true">' +
          // Lucide "StickyNote" path (24x24).
          '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11l5-5V5a2 2 0 0 0-2-2z"/>' +
          '<path d="M16 3v4a2 2 0 0 0 2 2h4"/>' +
          '</svg>' +
          '</span>';

        const handlePress = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
          const live = notesRef.current.find((n) => n.id === note.id) ?? note;
          onOpenNoteThread?.(live);
        };
        root.addEventListener("click", handlePress);

        const marker = new Marker({ element: root, anchor: "center" })
          .setLngLat([note.lng, note.lat])
          .addTo(map);

        existing.set(note.id, { marker, root, dispose: () => root.removeEventListener("click", handlePress) });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [mapLoaded, basemapStyleEpoch, floatingNoteSingles, onOpenNoteThread]);

  /** Same-coordinate notes: one stacked-paper pin that opens a chooser, like colocated games. */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    let cancelled = false;
    if (floatingNoteGroups.length > 0) {
      void loadMapboxGl().then((mapboxgl) => {
        if (cancelled || mapRef.current !== map) return;
        const Marker = mapboxgl.Marker;
        const next: { marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[] = [];

        for (const group of floatingNoteGroups) {
          const outer = document.createElement("div");
          outer.style.pointerEvents = "auto";
          const scaleEl = document.createElement("div");
          scaleEl.style.willChange = "transform";
          outer.appendChild(scaleEl);
          const root = createRoot(scaleEl);
          const n0 = group[0]!;
          root.render(<NoteClusterPin notes={group} onPress={() => setColocatedModalNotes(group)} />);
          const marker = new Marker({ element: outer, anchor: "center" })
            .setLngLat([n0.lng, n0.lat])
            .addTo(map);
          next.push({ marker, root, scaleEl });
        }
        noteClusterMarkerEntriesRef.current = next;
        applyDomMarkerScale();
      });
    } else {
      applyDomMarkerScale();
    }

    return () => {
      cancelled = true;
      const snapshot = [...noteClusterMarkerEntriesRef.current];
      noteClusterMarkerEntriesRef.current = [];
      for (const { marker } of snapshot) {
        try {
          marker.remove();
        } catch (_) { /* noop */ }
      }
      // Deferred so React can finish the current commit before these roots unmount.
      const roots = snapshot.map((s) => s.root);
      window.setTimeout(() => {
        for (const root of roots) {
          try {
            root.unmount();
          } catch (_) { /* noop */ }
        }
      }, 0);
    };
  }, [mapLoaded, basemapStyleEpoch, floatingNoteGroups, applyDomMarkerScale]);

  /**
   * Note count badge on venue pins, and removal of venues that have become composite pins.
   *
   * Counts are baked into the venue feature properties rather than pushed as feature state:
   * `text-field` is a layout property, and Mapbox only resolves ["feature-state"] in paint
   * properties, so a state-driven label would never render.
   *
   * Venues carrying a game drop out of this source entirely. They are drawn as DOM markers
   * instead, and leaving them here would double-draw them — worse, this source clusters to
   * z16 with a 40 px radius, so two courts ~50 m apart merge at ordinary zooms and the GL
   * icon would vanish into a cluster bubble while the DOM pin stayed put.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const enriched = venueEnrichedRef.current;
    if (!enriched) return;
    const src = map.getSource(SRC_VENUE_POINTS) as import("mapbox-gl").GeoJSONSource | undefined;
    if (!src?.setData) return;

    src.setData({
      ...enriched,
      features: enriched.features
        .filter((f) => (gamesByVenueId.get(f.properties.id)?.length ?? 0) === 0)
        .map((f) => {
          const count = notesByVenueId.get(f.properties.id)?.length ?? 0;
          return count > 0 ? { ...f, properties: { ...f.properties, note_count: count } } : f;
        }),
    });
  }, [mapLoaded, basemapStyleEpoch, notesByVenueId, gamesByVenueId, venuePointsEpoch]);

  /**
   * Teardown for the composite pins below.
   *
   * Deliberately a separate effect with narrow deps: the render effect diffs its markers by
   * venue id so they survive the minute tick, which means it must *not* destroy them in its
   * own cleanup. This one runs only when the map or basemap style is replaced, or on unmount.
   * Declared first so its cleanup fires before the render effect repopulates.
   */
  useEffect(() => {
    return () => {
      const existing = venueActivityEntriesRef.current;
      const entries = [...existing.values()];
      existing.clear();
      for (const entry of entries) {
        try {
          entry.marker.remove();
        } catch (_) {}
      }
      window.setTimeout(() => {
        for (const entry of entries) {
          try {
            entry.root.unmount();
          } catch (_) {}
        }
      }, 0);
    };
  }, [mapLoaded, basemapStyleEpoch]);

  /**
   * Composite venue pins: one DOM marker per venue that has absorbed a game.
   *
   * DOM on purpose — it always paints above every GL layer, and a React click with
   * `stopPropagation()` never reaches Mapbox, so neither the paint order nor the
   * `onVenuePointClick` hit-test guard can make the venue unreachable again.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const nextById = new Map(activeVenues.map((v) => [v.properties.id, v]));

    let cancelled = false;
    void loadMapboxGl().then((mapboxgl) => {
      if (cancelled || mapRef.current !== map) return;
      const Marker = mapboxgl.Marker;
      const existing = venueActivityEntriesRef.current;

      // Drop entries whose venue no longer carries a game.
      const toUnmount: ReactRoot[] = [];
      for (const [id, entry] of existing) {
        if (!nextById.has(id)) {
          try {
            entry.marker.remove();
          } catch (_) {}
          toUnmount.push(entry.root);
          existing.delete(id);
        }
      }
      if (toUnmount.length) {
        window.setTimeout(() => {
          for (const root of toUnmount) {
            try {
              root.unmount();
            } catch (_) {}
          }
        }, 0);
      }

      for (const venue of activeVenues) {
        const id = venue.properties.id;
        const pin = (
          <VenueActivityPin
            venueName={venue.properties.name || "Sports venue"}
            venueEmoji={venueSportEmoji(venue.properties.sport, venue.properties.leisure)}
            games={gamesByVenueId.get(id) ?? []}
            notes={notesByVenueId.get(id) ?? []}
            selected={selectedVenue?.id === id}
            onPress={() => {
              // Same three steps as the GL venue handler's `selectVenueFromCluster`: stamp the
              // interaction so the generic map-click handler doesn't immediately clear it,
              // close any game card, then open the venue.
              venueInteractionTsRef.current = Date.now();
              setEventPopup(null);
              onSelectVenue(
                venueSelectionFromProperties(venue.properties, { lng: venue.lng, lat: venue.lat })
              );
            }}
          />
        );

        const prev = existing.get(id);
        if (prev) {
          prev.marker.setLngLat([venue.lng, venue.lat]);
          prev.root.render(pin);
          continue;
        }

        const outer = document.createElement("div");
        outer.style.pointerEvents = "auto";
        const scaleEl = document.createElement("div");
        scaleEl.style.willChange = "transform";
        outer.appendChild(scaleEl);
        const root = createRoot(scaleEl);
        root.render(pin);
        const marker = new Marker({ element: outer, anchor: "center" })
          .setLngLat([venue.lng, venue.lat])
          .addTo(map);
        existing.set(id, { marker, root, scaleEl });
      }

      applyMapLayerVisibility();
      applyDomMarkerScale();
    });

    return () => {
      cancelled = true;
    };
  }, [
    mapLoaded,
    basemapStyleEpoch,
    activeVenues,
    gamesByVenueId,
    notesByVenueId,
    selectedVenue,
    applyMapLayerVisibility,
    applyDomMarkerScale,
  ]);

  /** Same-coordinate games: single HTML cluster pin (avoids overlapping GL sport icons). */
  // When several games sit at the exact same spot, draw one combined HTML pin that opens
  // a chooser modal, instead of stacking unreadable GL icons on top of each other.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const capped = limitGamesForMapViewport(games, map, MapCfg.MAX_VISIBLE_INDIVIDUAL_GAMES);
    const { groups: allGroups } = splitColocated(capped); // groups = sets of games sharing one location
    // Colocated games share a coordinate, so a group is absorbed all-or-nothing: if it sits on
    // a venue, the venue's composite pin already speaks for it.
    const groups = allGroups.filter((grp) => !grp.every((g) => absorbedGameIds.has(g.id)));

    let cancelled = false;
    if (groups.length > 0) {
      loadMapboxGl().then((mapboxgl) => {
        if (cancelled || mapRef.current !== map) return;
        const Marker = mapboxgl.Marker;
        const next: { marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[] = [];

        for (const group of groups) {
          const outer = document.createElement("div");
          outer.style.pointerEvents = "auto";
          const scaleEl = document.createElement("div");
          scaleEl.style.willChange = "transform";
          outer.appendChild(scaleEl);
          const root = createRoot(scaleEl);
          const g0 = group[0]!;
          root.render(
            <ColocatedGamesPin
              games={group}
              selectedGameId={selectedGameId}
              bumpGameId={bumpGameId}
              onPress={() => {
                gameInteractionTsRef.current = Date.now();
                setColocatedModalGames(group);
              }}
            />
          );
          const marker = new Marker({ element: outer, anchor: "center" })
            .setLngLat([g0.lng, g0.lat])
            .addTo(map);
          next.push({ marker, root, scaleEl });
        }
        colocatedMarkerEntriesRef.current = next;
        applyMapLayerVisibility();
        applyDomMarkerScale();
      });
    } else {
      applyMapLayerVisibility();
      applyDomMarkerScale();
    }

    // Remove this batch of pins and unmount their React roots (deferred so React can settle).
    return () => {
      cancelled = true;
      const snapshot = [...colocatedMarkerEntriesRef.current];
      colocatedMarkerEntriesRef.current = [];
      for (const { marker } of snapshot) {
        try {
          marker.remove();
        } catch (_) {}
      }
      const roots = snapshot.map((s) => s.root);
      window.setTimeout(() => {
        for (const root of roots) {
          try {
            root.unmount();
          } catch (_) {}
        }
      }, 0);
    };
  }, [
    mapLoaded,
    games,
    selectedGameId,
    bumpGameId,
    absorbedGameIds,
    applyMapLayerVisibility,
  ]);

  /** Map-tap games (no venue label): HTML pin with dd/hh/mm/ss pill — not drawn on GL symbol layer. */
  // Games created by tapping an empty spot (no venue) get a custom HTML pin with a live countdown.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const capped = limitGamesForMapViewport(games, map, MapCfg.MAX_VISIBLE_INDIVIDUAL_GAMES);
    const { singles } = splitColocated(capped); // games that are alone at their spot
    const randomSingles = singles.filter(
      // Not tied to a venue by label, and not sitting on one either — a long-press game dropped
      // right on a court would cover it exactly like a venue-created game does.
      (g) => !isVenueGame(g) && !absorbedGameIds.has(g.id)
    );

    let cancelled = false;
    if (randomSingles.length > 0) {
      loadMapboxGl().then((mapboxgl) => {
        if (cancelled || mapRef.current !== map) return;
        const Marker = mapboxgl.Marker;
        const next: { marker: import("mapbox-gl").Marker; root: ReactRoot; scaleEl: HTMLDivElement }[] = [];

        for (const game of randomSingles) {
          const outer = document.createElement("div");
          outer.style.pointerEvents = "auto";
          const scaleEl = document.createElement("div");
          scaleEl.style.willChange = "transform";
          outer.appendChild(scaleEl);
          const root = createRoot(scaleEl);
          root.render(
            <RandomLocationGamePin
              game={game}
              selectedGameId={selectedGameId}
              bumpGameId={bumpGameId}
              onPress={() => {
                const p = map.project([game.lng, game.lat]);
                openGameCard(game, { x: p.x, y: p.y });
              }}
            />
          );
          const marker = new Marker({ element: outer, anchor: "center" })
            .setLngLat([game.lng, game.lat])
            .addTo(map);
          next.push({ marker, root, scaleEl });
        }
        randomGameMarkerEntriesRef.current = next;
        applyMapLayerVisibility();
        applyDomMarkerScale();
      });
    } else {
      applyMapLayerVisibility();
      applyDomMarkerScale();
    }

    return () => {
      cancelled = true;
      const snapshot = [...randomGameMarkerEntriesRef.current];
      randomGameMarkerEntriesRef.current = [];
      for (const { marker } of snapshot) {
        try {
          marker.remove();
        } catch (_) {}
      }
      const roots = snapshot.map((s) => s.root);
      window.setTimeout(() => {
        for (const root of roots) {
          try {
            root.unmount();
          } catch (_) {}
        }
      }, 0);
    };
  }, [
    mapLoaded,
    games,
    selectedGameId,
    bumpGameId,
    absorbedGameIds,
    applyMapLayerVisibility,
  ]);

  /**
   * Venue games (location_label set) are drawn as GL symbols. To keep parity with
   * map-tap pins, render a tiny DOM-only countdown/LIVE badge above each venue
   * single. (Non-interactive; clicks go to the GL layer.)
   *
   * Games absorbed by a venue are skipped — their pill is drawn inside the composite pin,
   * where it can sit in the top-left corner clear of the note badge.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const capped = limitGamesForMapViewport(games, map, MapCfg.MAX_VISIBLE_INDIVIDUAL_GAMES);
    const { singles } = splitColocated(capped);
    const venueSingles = singles.filter((g) => isVenueGame(g) && !absorbedGameIds.has(g.id));
    const nextById = new Map<string, GameRow>(venueSingles.map((g) => [g.id, g])); // desired set, by id

    let cancelled = false;
    void loadMapboxGl().then((mapboxgl) => {
      if (cancelled || mapRef.current !== map) return;
      const Marker = mapboxgl.Marker;
      const existing = venueCountdownEntriesRef.current;

      // Drop entries not in next set.
      const toUnmount: ReactRoot[] = [];
      for (const [id, entry] of existing) {
        if (!nextById.has(id)) {
          try {
            entry.marker.remove();
          } catch (_) {}
          toUnmount.push(entry.root);
          existing.delete(id);
        }
      }
      if (toUnmount.length) {
        window.setTimeout(() => {
          for (const root of toUnmount) {
            try {
              root.unmount();
            } catch (_) {}
          }
        }, 0);
      }

      // Add/update entries.
      for (const game of venueSingles) {
        const prev = existing.get(game.id);
        if (prev) {
          // Keep marker in sync with any server-side coordinate fixes.
          prev.marker.setLngLat([game.lng, game.lat]);
          prev.root.render(
            <div className="relative h-[52px] w-[52px] pointer-events-none">
              <GameMapCountdownPill game={game} />
            </div>
          );
          continue;
        }

        const outer = document.createElement("div");
        outer.style.pointerEvents = "none";
        const scaleEl = document.createElement("div");
        scaleEl.style.willChange = "transform";
        outer.appendChild(scaleEl);
        const root = createRoot(scaleEl);
        root.render(
          <div className="relative h-[52px] w-[52px] pointer-events-none">
            <GameMapCountdownPill game={game} />
          </div>
        );
        const marker = new Marker({ element: outer, anchor: "center" })
          .setLngLat([game.lng, game.lat])
          .addTo(map);
        existing.set(game.id, { marker, root, scaleEl });
      }

      applyMapLayerVisibility();
      applyDomMarkerScale();
    });

    // Deliberately NOT a teardown of every marker: this effect diffs by id in the
    // body, and a cleanup that cleared the map on every re-run made that diff
    // pointless — each run destroyed and rebuilt every pill and its React root.
    // Unmount teardown lives in its own effect below.
    return () => {
      cancelled = true;
    };
  }, [
    mapLoaded,
    games,
    absorbedGameIds,
    applyMapLayerVisibility,
    applyDomMarkerScale,
  ]);

  /** Countdown pills belong to the map instance; drop them when it goes away. */
  useEffect(
    () => () => {
      const existing = venueCountdownEntriesRef.current;
      const entries = [...existing.values()];
      existing.clear();
      for (const entry of entries) {
        try {
          entry.marker.remove();
        } catch (_) {}
      }
      window.setTimeout(() => {
        for (const entry of entries) {
          try {
            entry.root.unmount();
          } catch (_) {}
        }
      }, 0);
    },
    []
  );

  /** Selected / bump / hover: game sport icon layout + halo. */
  // Re-run the icon layout immediately when selection or the tap-pulse changes (the rAF loop
  // below keeps it running every frame, but this makes state changes feel instant).
  useEffect(() => {
    if (!mapLoaded) return;
    applyGameIconLayout();
  }, [mapLoaded, selectedGameId, bumpGameId, applyGameIconLayout]);

  /**
   * Hover easing + tap bump for the GL game icons.
   *
   * This used to be an unconditional rAF loop for the life of the map, because it
   * also drove the ambient wobble. With the wobble gone, everything left here is
   * transient: it runs while a hover is easing or a tap bump is playing, writes
   * the settled frame, and stops — so the map stops redrawing. Whatever starts an
   * animation (the hover handlers, `bumpGameIcon`) calls `startGameIconMotionRef`.
   */
  useEffect(() => {
    if (!mapLoaded) return;
    let cancelled = false;
    let raf = 0;
    let running = false;

    /** Nothing left to move: the hover has reached its target and no bump is playing. */
    const settled = () =>
      bumpAnimationRef.current == null &&
      gameIconHoverTRef.current === gameIconHoverTargetRef.current;

    const tick = (now: number) => {
      if (cancelled) return;
      const m = mapRef.current;
      if (!m?.getLayer(L_GAME_ICON)) {
        // Layer not built yet (or rebuilt under us): stop rather than spin. The
        // effects that create the layers call applyGameIconLayout themselves.
        running = false;
        return;
      }

      const last = gameIconHoverLastTsRef.current;
      const dt = last == null ? 16 : Math.min(48, Math.max(0, now - last)); // ms since last frame
      gameIconHoverLastTsRef.current = now;

      // Ease the hover amount toward its target using a time-based (frame-rate independent) curve.
      const target = gameIconHoverTargetRef.current;
      const ht = gameIconHoverTRef.current;
      const tau = MapCfg.GAME_ICON_HOVER_TAU_MS; // larger = slower ease
      const alpha = 1 - Math.exp(-dt / tau);
      gameIconHoverTRef.current = ht + (target - ht) * alpha;
      if (Math.abs(target - gameIconHoverTRef.current) < 0.0012) {
        gameIconHoverTRef.current = target;
        if (target === 0) gameIconHoverIdRef.current = null;
      }

      applyGameIconLayout(); // also clears bumpAnimationRef when the pulse is over

      if (settled()) {
        // One last write already happened above with the settled values.
        running = false;
        gameIconHoverLastTsRef.current = null;
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (cancelled || running) return;
      running = true;
      gameIconHoverLastTsRef.current = null;
      raf = requestAnimationFrame(tick);
    };
    startGameIconMotionRef.current = start;
    // Settle whatever state the layer was rebuilt with (selection, an in-flight bump).
    applyGameIconLayout();
    if (!settled()) start();

    return () => {
      cancelled = true;
      running = false;
      cancelAnimationFrame(raf);
      if (startGameIconMotionRef.current === start) startGameIconMotionRef.current = null;
      gameIconHoverLastTsRef.current = null;
    };
  }, [mapLoaded, applyGameIconLayout]);

  // Map click on empty map: close any open popup/selection (both platforms).
  // Create Game is now a press-and-hold gesture — see the long-press effect below.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const handler = () => {
      // Avoid clearing venue selection immediately after venue marker/polygon clicks.
      if (Date.now() - venueInteractionTsRef.current < 250) return;
      // Also avoid clearing game popup immediately after clicking a game point/icon.
      if (Date.now() - gameInteractionTsRef.current < 250) return;
      setEventPopup(null);
      setColocatedModalGames(null);
      setColocatedModalNotes(null);
      onSelectVenue(null);
    };
    map.on("click", handler);
    return () => {
      map.off("click", handler);
    };
  }, [mapLoaded, onSelectVenue]);

  // Press-and-hold anywhere on empty map → Create Game at the contact point (desktop + mobile).
  // Listeners attach to the Mapbox canvas (Mapbox owns canvas pointer events for pan/zoom).
  // Map gestures on the empty canvas: long-press (a ring fills over MAP_LONG_PRESS_MS) → Create
  // Game; double-tap → reload venues at that point. Dragging past the move threshold hands the
  // gesture back to Mapbox for panning. Presses/taps on a game/venue GL feature, an HTML marker,
  // or just after a venue/game tap are ignored.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    const canvas = map.getCanvas();

    const blockLayers = [
      L_GAME_ICON,
      L_GAME_CLUSTERS,
      L_VENUE_GL_CLUSTERS,
      L_VENUE_GL_CLUSTER_ICON,
      L_VENUE_DOTS,
      L_VENUE_DOTS_PULSE,
      L_VENUE_DOTS_PULSE_INNER,
      L_VENUE_SPORT_ICON,
    ].filter((id) => map.getLayer(id));

    let active: {
      pointerId: number;
      startX: number;
      startY: number;
      point: { x: number; y: number };
      lngLat: { lat: number; lng: number };
      startedAt: number;
      rafId: number;
    } | null = null;

    const stop = () => {
      if (!active) return;
      cancelAnimationFrame(active.rafId);
      try {
        canvas.releasePointerCapture(active.pointerId);
      } catch {
        /* pointer already released */
      }
      active = null;
    };

    const cancel = () => {
      stop();
      setLongPress(null);
    };

    const complete = () => {
      if (!active) return;
      const { point, lngLat } = active;
      stop();
      setLongPress(null);
      // Clear popups/selection so Create Game opens on a clean map.
      setEventPopup(null);
      setColocatedModalGames(null);
      setColocatedModalNotes(null);
      onSelectVenue(null);
      map.easeTo({
        center: [lngLat.lng, lngLat.lat],
        zoom: Math.max(map.getZoom(), MapCfg.GAME_INDIVIDUAL_MIN_ZOOM),
        // The create panel opens over the left half on a wide screen; keep the pin in view.
        offset: placePanelCameraOffset(isMobileRef.current, window.innerWidth, map.getContainer().clientWidth),
        duration: 300,
      });
      const rect = map.getContainer().getBoundingClientRect();
      const viewportPoint = { x: rect.left + point.x, y: rect.top + point.y };
      lastLongPressAtRef.current = Date.now();
      onMapLongPressRef.current?.(lngLat.lat, lngLat.lng, viewportPoint);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (!onMapLongPressRef.current) return;
      // Skip just after a venue/game tap, or if the press landed on an HTML marker.
      if (Date.now() - venueInteractionTsRef.current < 250) return;
      if (Date.now() - gameInteractionTsRef.current < 250) return;
      if (e.target !== canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Skip presses that land on a game/venue GL feature.
      if (blockLayers.length && map.queryRenderedFeatures([x, y] as [number, number], { layers: blockLayers }).length > 0) {
        return;
      }

      stop();
      const ll = map.unproject([x, y] as [number, number]);
      active = {
        pointerId: e.pointerId,
        startX: x,
        startY: y,
        point: { x, y },
        lngLat: { lat: ll.lat, lng: ll.lng },
        startedAt: performance.now(),
        rafId: 0,
      };

      const tick = (now: number) => {
        if (!active) return;
        const t = (now - active.startedAt) / MapCfg.MAP_LONG_PRESS_MS;
        setLongPress({ x: active.point.x, y: active.point.y, progress: Math.min(1, t) });
        if (t >= 1) {
          complete();
          return;
        }
        active.rafId = requestAnimationFrame(tick);
      };
      active.rafId = requestAnimationFrame(tick);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* pointer capture unsupported — fine */
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!active || e.pointerId !== active.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      const dx = e.clientX - rect.left - active.startX;
      const dy = e.clientY - rect.top - active.startY;
      // Real drag → user is panning; hand off to Mapbox (do not preventDefault).
      if (dx * dx + dy * dy > MapCfg.MAP_LONG_PRESS_MOVE_CANCEL_PX ** 2) cancel();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!active || e.pointerId !== active.pointerId) return;
      cancel(); // released before the ring filled
    };

    const onContextMenu = (e: Event) => {
      if (active) e.preventDefault(); // suppress the long-press context menu while holding
    };

    // Double-tap (distinct from long-press): reload venues at the tapped point.
    // doubleClickZoom is disabled, so this fires without zooming.
    const onDblClick = (e: import("mapbox-gl").MapMouseEvent) => {
      if (!onMapDoubleTapRef.current) return;
      // Don't fire a double-tap on the tail of a just-completed long-press.
      if (Date.now() - lastLongPressAtRef.current < MapCfg.MAP_DOUBLE_TAP_SUPPRESS_AFTER_LONG_PRESS_MS) return;
      // Skip just after a venue/game tap.
      if (Date.now() - venueInteractionTsRef.current < 250) return;
      if (Date.now() - gameInteractionTsRef.current < 250) return;
      // Skip double-taps that land on a game/venue GL feature.
      if (
        blockLayers.length &&
        map.queryRenderedFeatures([e.point.x, e.point.y] as [number, number], { layers: blockLayers })
          .length > 0
      ) {
        return;
      }
      // Center the tapped point: the search radius is anchored there, so a tap near the screen
      // edge would otherwise return results that are mostly off-screen. Zoom is left alone.
      map.easeTo({ center: [e.lngLat.lng, e.lngLat.lat], duration: 500 });
      onMapDoubleTapRef.current(e.lngLat.lat, e.lngLat.lng);
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("contextmenu", onContextMenu);
    map.on("dblclick", onDblClick);

    return () => {
      cancel();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("contextmenu", onContextMenu);
      map.off("dblclick", onDblClick);
    };
  }, [mapLoaded, onSelectVenue]);

  const placePanelOpen = Boolean(eventPopup) || Boolean(selectedVenue && mapLoaded);
  const onPlacePanelChangeRef = useRef(onPlacePanelChange);
  onPlacePanelChangeRef.current = onPlacePanelChange;
  useEffect(() => {
    onPlacePanelChangeRef.current?.(placePanelOpen);
  }, [placePanelOpen]);

  /** 3D overlay: full tier only, deferred until first idle (lighter boot). */
  const use3DOverlay =
    cinematicTier === "full" && enable3D && !!userCoords && !!avatarGlbUrl && !use2DAvatar && mapIdle;

  // —— 2D user marker when not using 3D overlay ———
  // Builds the "you are here" avatar (rings + photo + star rating) as an HTML marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !userCoords) return;
    // If the 3D avatar is active, remove the 2D one and bail.
    if (use3DOverlay) {
      userMarker2dRef.current?.remove();
      userMarker2dRef.current = null;
      const wrap = document.querySelector(".user-marker-wrap");
      if (wrap) wrap.closest(".mapboxgl-marker")?.remove();
      return;
    }

    const avatarUrl = userAvatarUrl || DEFAULT_AVATAR;
    const outer = document.createElement("div");
    const wrap = document.createElement("div");
    wrap.className = "user-marker-wrap";
    const ring1 = document.createElement("div");
    ring1.className = "user-marker-ring";
    const ring2 = document.createElement("div");
    ring2.className = "user-marker-ring";
    wrap.appendChild(ring1);
    wrap.appendChild(ring2);
    const avatar = document.createElement("div");
    avatar.className = "user-marker-avatar";
    const img = document.createElement("img");
    img.src = avatarUrl;
    img.alt = "You";
    avatar.appendChild(img);
    wrap.appendChild(avatar);

    // Optional 5-star sportsmanship rating row under the avatar.
    const rating = typeof userSportsmanship === "number" ? Math.max(0, Math.min(5, userSportsmanship)) : null;
    if (rating != null) {
      const ratingWrap = document.createElement("div");
      ratingWrap.style.display = "flex";
      ratingWrap.style.gap = "1px";
      ratingWrap.style.marginTop = "4px";
      ratingWrap.style.justifyContent = "center";
      ratingWrap.style.filter = "drop-shadow(0 2px 6px rgba(0,0,0,0.5))";
      const full = Math.round(rating);
      for (let i = 0; i < 5; i++) {
        const s = document.createElement("span");
        s.textContent = i < full ? "★" : "☆";
        s.style.fontSize = "10px";
        s.style.lineHeight = "1";
        s.style.color = i < full ? "rgba(252, 211, 77, 0.95)" : "rgba(148, 163, 184, 0.8)";
        ratingWrap.appendChild(s);
      }
      ratingWrap.title = `${rating.toFixed(1).replace(/\\.0$/, "")} / 5`;
      wrap.appendChild(ratingWrap);
    }
    outer.appendChild(wrap);
    userMarker2dScaleElRef.current = wrap;

    let cancelled = false;
    loadMapboxGl().then((mapboxgl) => {
      if (cancelled) return;
      const m = mapRef.current;
      if (!m || use3DOverlay) return;
      userMarker2dRef.current?.remove();
      userMarker2dRef.current = new mapboxgl.Marker({ element: outer })
        .setLngLat([userCoords.lng, userCoords.lat])
        .addTo(m);
      applyDomMarkerScale();
    });
    return () => {
      cancelled = true;
      userMarker2dRef.current?.remove();
      userMarker2dRef.current = null;
      userMarker2dScaleElRef.current = null;
    };
  }, [mapLoaded, userCoords, userAvatarUrl, use3DOverlay, userSportsmanship, applyDomMarkerScale]);

  // —— Other players (DOM markers) ———
  // Draws an avatar (with optional status pill + rating) for each nearby player; tapping
  // one opens their athlete profile. Rebuilt whenever the nearby-players list changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    // Clear the previous batch of player markers before drawing the new one.
    playerMarkersRef.current.forEach((m) => m.remove());
    playerMarkersRef.current = [];
    playerMarkerEntriesRef.current = [];

    // Exclude self — the dedicated self-avatar marker already shows the current user
    const others = [...nearbyProfiles].filter(
      (p) => Number.isFinite(p.lng) && Number.isFinite(p.lat) && p.profile_id !== currentUserId
    );

    loadMapboxGl().then((mapboxgl) => {
      others.forEach((profile) => {
        const outer = document.createElement("div");
        const scaleWrap = document.createElement("div");
        scaleWrap.style.display = "flex";
        scaleWrap.style.flexDirection = "column";
        scaleWrap.style.alignItems = "center";
        scaleWrap.style.gap = "3px";
        scaleWrap.style.cursor = "pointer";
        scaleWrap.style.willChange = "transform";

        const el = document.createElement("div");
        el.className = "player-marker";
        el.style.width = "40px";
        el.style.height = "40px";
        el.style.borderRadius = "50%";
        el.style.border = "2px solid rgba(16, 185, 129, 0.9)";
        el.style.boxShadow = "0 0 12px rgba(16, 185, 129, 0.4)";
        el.style.overflow = "hidden";
        el.style.background = "var(--tw-slate-700, #334155)";
        const img = document.createElement("img");
        img.src = profile.avatar_url || DEFAULT_AVATAR;
        img.alt = profile.display_name || "Player";
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.objectFit = "cover";
        el.appendChild(img);
        scaleWrap.title = profile.display_name || "Player";

        const status = typeof profile.status_body === "string" ? profile.status_body.trim() : "";
        if (status) {
          const pill = document.createElement("div");
          pill.textContent = status.length > 28 ? `${status.slice(0, 27)}…` : status;
          pill.style.maxWidth = "140px";
          pill.style.whiteSpace = "nowrap";
          pill.style.overflow = "hidden";
          pill.style.textOverflow = "ellipsis";
          pill.style.padding = "3px 8px";
          pill.style.borderRadius = "999px";
          pill.style.border = "1px solid rgba(255,255,255,0.12)";
          pill.style.background = "rgba(2,6,23,0.72)";
          pill.style.backdropFilter = "blur(10px)";
          pill.style.color = "rgba(226,232,240,0.95)";
          pill.style.fontSize = "11px";
          pill.style.fontWeight = "600";
          pill.style.filter = "drop-shadow(0 10px 18px rgba(0,0,0,0.4))";
          scaleWrap.appendChild(pill);
        }

        const rating = typeof profile.sportsmanship === "number" ? Math.max(0, Math.min(5, profile.sportsmanship)) : null;
        if (rating != null) {
          const ratingWrap = document.createElement("div");
          ratingWrap.style.display = "flex";
          ratingWrap.style.gap = "1px";
          ratingWrap.style.justifyContent = "center";
          ratingWrap.style.filter = "drop-shadow(0 2px 6px rgba(0,0,0,0.5))";
          const full = Math.round(rating);
          for (let i = 0; i < 5; i++) {
            const s = document.createElement("span");
            s.textContent = i < full ? "★" : "☆";
            s.style.fontSize = "9px";
            s.style.lineHeight = "1";
            s.style.color = i < full ? "rgba(252, 211, 77, 0.95)" : "rgba(148, 163, 184, 0.75)";
            ratingWrap.appendChild(s);
          }
          scaleWrap.appendChild(ratingWrap);
        }

        scaleWrap.appendChild(el);
        scaleWrap.addEventListener("click", (e) => {
          e.stopPropagation();
          navigate(`/athlete/${profile.profile_id}`);
        });
        outer.appendChild(scaleWrap);

        const marker = new mapboxgl.Marker({ element: outer })
          .setLngLat([profile.lng, profile.lat])
          .addTo(map);
        playerMarkersRef.current.push(marker);
        playerMarkerEntriesRef.current.push({ marker, scaleEl: scaleWrap });
      });
      applyMapLayerVisibility();
      applyDomMarkerScale();
    });

    return () => {
      playerMarkersRef.current.forEach((m) => m.remove());
      playerMarkersRef.current = [];
      playerMarkerEntriesRef.current = [];
    };
  }, [mapLoaded, nearbyProfiles, currentUserId, applyMapLayerVisibility, applyDomMarkerScale]);

  // —— Sports venues: subtle GL polygons + small center dots (no DOM flag markers) ———
  const venueSportSig = venueSportsFilter.slice().sort().join("|");
  // Data key: location + radius (+ a recenter epoch + a search epoch) — drives the network fetch.
  // `centerOnUserTrigger` is bumped by the recenter button even when coords don't change,
  // so venues can be refreshed on demand. `mapSearchEpoch` does the same for a double-tap.
  //
  // Quantized to 3dp (~110m), NOT 2dp (~1.1km): the key only decides whether the effect
  // re-runs — `shouldRefetchVenues` below decides whether a request actually goes out. A
  // coarse key here used to mean panning within ~1.1km could never trigger a re-evaluation
  // at all, which is part of how venues stopped following the map.
  const venueFetchDataKey = debouncedVenueFetchCenter
    ? `${debouncedVenueFetchCenter.lat.toFixed(3)},${debouncedVenueFetchCenter.lng.toFixed(3)},${venueFetchRadius.toFixed(2)},${centerOnUserTrigger ?? 0},${mapSearchEpoch}`
    : null;
  // Render key: includes sport sig — drives the effect to re-run on filter changes.
  const venueFetchKey = venueFetchDataKey ? `${venueFetchDataKey},${venueSportSig}` : null;

  // Explicit user commits ("recenter", "search this spot") always mean "load this again",
  // so forget what we hold and let the coverage guard fall through to a real fetch.
  useEffect(() => {
    if ((centerOnUserTrigger ?? 0) < 1 && mapSearchEpoch < 1) return;
    venueCoverageRef.current = null;
  }, [centerOnUserTrigger, mapSearchEpoch]);

  // On an explicit "search this spot", drop the previous results immediately rather than leaving
  // them painted for the whole round-trip. Keyed on the epoch alone so ordinary refetches (filter
  // tweaks, recenter) still update in place instead of flashing empty. The ref guard keeps a
  // basemap style swap — which also re-runs this effect — from wiping a second time.
  useEffect(() => {
    if (mapSearchEpoch < 1 || lastWipedSearchEpochRef.current === mapSearchEpoch) return;
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    lastWipedSearchEpochRef.current = mapSearchEpoch;
    // Forget the old area everywhere it is kept, not just on screen: the source-update effect
    // repaints from `venueEnrichedRef` whenever notes or games change, so leaving it set would
    // bring the old venues back before the new ones land. The epoch re-derives the anchors that
    // notes and games attach to, now from nothing.
    venueClustersRef.current = [];
    venueEnrichedRef.current = null;
    setVenuePointsEpoch((e) => e + 1);
    // The tracker ranks what the map holds; it holds nothing now, until the new area arrives.
    onVenuesChangeRef.current?.({ type: "FeatureCollection", features: [] });
    if (venueGlLayersReady(map)) {
      (map.getSource(SRC_VENUE_POINTS) as import("mapbox-gl").GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
  }, [mapSearchEpoch, mapLoaded]);

  // —— Sports venue fetch + render pipeline ——
  // Fetches OSM sports venues around the (debounced) center, enriches for sport icons,
  // and draws Mapbox GL cluster layers + pulsing dots.
  useEffect(() => {
    const map = mapRef.current;
    // Bail (and clear the loading flag) if we have nothing to fetch for.
    if (!map || !mapLoaded || !debouncedVenueFetchCenter || !venueFetchKey) {
      onVenuesFetchLoadingChangeRef.current?.(false);
      return;
    }
    if (!venueFetchEnabled) {
      onVenuesFetchLoadingChangeRef.current?.(false);
      return;
    }
    // Skip while paused (e.g. messenger open) so chat gets the bandwidth.
    if (pauseVenueFetch) {
      onVenuesFetchLoadingChangeRef.current?.(false);
      return;
    }

    // Takes raw venue GeoJSON, clusters it, and adds/updates the GL sources + layers.
    const addVenueMarkers = (geojson: SportsVenueGeoJSON, onDone?: () => void) => {
      const mapInstance = mapRef.current;
      if (!mapInstance) {
        onDone?.();
        return;
      }

      try {
        const enriched = enrichVenueGeoJSON(geojson, venueSportsFilter);
        venueClustersRef.current = enriched.features.map((f) => ({
          lng: f.geometry.coordinates[0]!,
          lat: f.geometry.coordinates[1]!,
          properties: f.properties,
        }));
        // Kept so note counts can be re-injected on note changes without another fetch, and
        // bumped so the note↔venue matching memo re-runs against the new venue list.
        venueEnrichedRef.current = enriched;
        setVenuePointsEpoch((e) => e + 1);
        onVenuesChangeRef.current?.(enriched);

        const beforeGames = mapInstance.getLayer(L_GAME_CLUSTERS) ? L_GAME_CLUSTERS : undefined;
        const pointFilter: import("mapbox-gl").Expression = ["!", ["has", "point_count"]];

        const selectVenueFromCluster = (cluster: VenueClusterPoint) => {
          venueInteractionTsRef.current = Date.now();
          setEventPopup(null);
          onSelectVenue(
            venueSelectionFromProperties(cluster.properties, { lng: cluster.lng, lat: cluster.lat })
          );
        };

        // Always, before any setData: a symbol layer whose `icon-image` names an image
        // the style no longer holds renders NOTHING — no warning on screen, just a
        // missing icon over a basemap pitch. `setStyle` can drop the image registry while
        // leaving the layers in place, so registering only on layer creation was a
        // standing way for every venue icon to silently disappear. It's a no-op when the
        // images are already there, and the pixels are cached across style swaps.
        registerGameSportImages(mapInstance, sportIconIdsInFeatures(enriched.features));

        if (venueGlLayersReady(mapInstance)) {
          (mapInstance.getSource(SRC_VENUE_POINTS) as import("mapbox-gl").GeoJSONSource).setData(enriched);
        } else {
          removeVenueGlLayers(mapInstance);

          mapInstance.addSource(SRC_VENUE_POINTS, {
            type: "geojson",
            data: enriched,
            promoteId: "id",
            cluster: true,
            clusterMaxZoom: MapCfg.VENUE_CLUSTER_MAX_ZOOM,
            clusterRadius: MapCfg.VENUE_CLUSTER_RADIUS_PX,
            clusterProperties: {
              max_sport_key: ["max", ["get", "sport_key"]],
            },
          });

          mapInstance.addLayer(
            {
              id: L_VENUE_GL_CLUSTERS,
              type: "circle",
              source: SRC_VENUE_POINTS,
              filter: ["has", "point_count"],
              paint: {
                "circle-color": "rgba(30, 41, 59, 0.78)",
                "circle-radius": ["step", ["get", "point_count"], 20, 5, 26, 15, 32],
                "circle-opacity": 0.55,
                "circle-stroke-width": 1.25,
                "circle-stroke-color": "rgba(34, 211, 238, 0.45)",
              },
            },
            beforeGames
          );

          mapInstance.addLayer(
            {
              id: L_VENUE_GL_CLUSTER_ICON,
              type: "symbol",
              source: SRC_VENUE_POINTS,
              filter: ["has", "point_count"],
              layout: {
                "icon-image": venueClusterIconImageExpression() as import("mapbox-gl").Expression,
                "icon-size": MapCfg.VENUE_ICON_LAYOUT_BASE * 0.92,
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
              },
            },
            beforeGames
          );

          mapInstance.addLayer(
            {
              id: L_VENUE_DOTS_PULSE,
              type: "circle",
              source: SRC_VENUE_POINTS,
              filter: pointFilter,
              paint: {
                "circle-radius": MapCfg.VENUE_DOT_PULSE_RADIUS_MIN_PX,
                "circle-color": `rgb(${MapCfg.VENUE_PULSE_OUTER_RGB_A.r},${MapCfg.VENUE_PULSE_OUTER_RGB_A.g},${MapCfg.VENUE_PULSE_OUTER_RGB_A.b})`,
                "circle-opacity": MapCfg.VENUE_DOT_PULSE_OPACITY_MIN,
                "circle-blur": MapCfg.VENUE_DOT_PULSE_BLUR_MIN,
                "circle-stroke-width": MapCfg.VENUE_DOT_PULSE_STROKE_WIDTH_MIN_PX,
                "circle-stroke-color": `rgb(${MapCfg.VENUE_PULSE_STROKE_RGB_DARK.r},${MapCfg.VENUE_PULSE_STROKE_RGB_DARK.g},${MapCfg.VENUE_PULSE_STROKE_RGB_DARK.b})`,
                "circle-pitch-alignment": "map",
                // Zero transitions on every property the halo loop writes. A
                // mapbox paint write with the default 300ms transition keeps the
                // style dirty for 300ms — re-marked every frame — so the map
                // cannot idle until the last transition ends, and during a burst
                // every write would also be interpolated. The loop already eases
                // these values itself.
                "circle-radius-transition": ZERO_TRANSITION,
                "circle-opacity-transition": ZERO_TRANSITION,
                "circle-blur-transition": ZERO_TRANSITION,
                "circle-color-transition": ZERO_TRANSITION,
                "circle-stroke-width-transition": ZERO_TRANSITION,
                "circle-stroke-color-transition": ZERO_TRANSITION,
              },
            },
            beforeGames
          );

          mapInstance.addLayer(
            {
              id: L_VENUE_DOTS_PULSE_INNER,
              type: "circle",
              source: SRC_VENUE_POINTS,
              filter: pointFilter,
              paint: {
                "circle-radius": MapCfg.VENUE_DOT_PULSE_INNER_RADIUS_MIN_PX,
                "circle-color": `rgb(${MapCfg.VENUE_PULSE_INNER_RGB_A.r},${MapCfg.VENUE_PULSE_INNER_RGB_A.g},${MapCfg.VENUE_PULSE_INNER_RGB_A.b})`,
                "circle-opacity": MapCfg.VENUE_DOT_PULSE_OPACITY_MIN,
                "circle-blur": MapCfg.VENUE_DOT_PULSE_INNER_BLUR_MIN,
                "circle-pitch-alignment": "map",
                // Same reason as the outer halo above.
                "circle-radius-transition": ZERO_TRANSITION,
                "circle-opacity-transition": ZERO_TRANSITION,
                "circle-blur-transition": ZERO_TRANSITION,
                "circle-color-transition": ZERO_TRANSITION,
              },
            },
            beforeGames
          );

          mapInstance.addLayer(
            {
              id: L_VENUE_DOTS,
              type: "circle",
              source: SRC_VENUE_POINTS,
              filter: pointFilter,
              paint: {
                "circle-radius": MapCfg.VENUE_DOT_RADIUS_PX,
                "circle-color": MapCfg.VENUE_DOT_COLOR,
                "circle-opacity": 0.55,
                "circle-stroke-width": MapCfg.VENUE_DOT_STROKE_WIDTH,
                "circle-stroke-color": MapCfg.VENUE_DOT_STROKE,
              },
            },
            beforeGames
          );

          mapInstance.addLayer(
            {
              id: L_VENUE_SPORT_ICON,
              type: "symbol",
              source: SRC_VENUE_POINTS,
              filter: pointFilter,
              layout: {
                // Venues never fall back to the game pickup pin (🎯); a field with
                // no exact sport shows the stadium marker.
                "icon-image": ["coalesce", ["get", "sport_map_icon"], getGameMapboxIconId("recreation")],
                "icon-size": MapCfg.VENUE_ICON_LAYOUT_BASE,
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
                "icon-pitch-alignment": "viewport",
                "icon-rotation-alignment": "viewport",
              },
              minzoom: 10,
            },
            beforeGames
          );

          // Cyan count of notes left at this venue. Those notes deliberately have no pin of
          // their own (they would cover the venue and eat its click), so this badge is the
          // only thing on the map saying they exist — it must stay legible.
          mapInstance.addLayer(
            {
              id: L_VENUE_NOTE_BADGE,
              type: "symbol",
              source: SRC_VENUE_POINTS,
              filter: [
                "all",
                pointFilter,
                [">", ["coalesce", ["get", "note_count"], 0], 0],
              ] as unknown as import("mapbox-gl").Expression,
              layout: {
                "text-field": ["to-string", ["get", "note_count"]],
                "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
                "text-size": 11,
                "text-offset": [1.05, -0.95],
                "text-allow-overlap": true,
                "text-ignore-placement": true,
              },
              paint: {
                "text-color": "#082f49",
                "text-halo-color": "#22d3ee",
                "text-halo-width": 2,
              },
              minzoom: 10,
            },
            beforeGames
          );

          try {
            mapInstance.setPaintProperty(L_VENUE_DOTS, "circle-opacity-transition", {
              duration: MapCfg.MAP_MARKER_HOVER_TRANSITION_MS,
              delay: 0,
            });
          } catch (_) {}

          let venueHoverPointerId: string | null = null;
          let venueHoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;

          const onVenueMarkerHoverEnter = (e: { features?: import("mapbox-gl").MapboxGeoJSONFeature[] }) => {
            const id = e.features?.[0]?.properties?.id as string | undefined;
            if (!id) return;
            if (venueHoverLeaveTimer != null) {
              clearTimeout(venueHoverLeaveTimer);
              venueHoverLeaveTimer = null;
            }
            if (venueHoverPointerId && venueHoverPointerId !== id) {
              try {
                mapInstance.setFeatureState({ source: SRC_VENUE_POINTS, id: venueHoverPointerId }, { hover: false });
              } catch (_) {}
            }
            venueHoverPointerId = id;
            venueHoverIdRef.current = id;
            venueHoverTargetRef.current = 1;
            startVenuePulseRef.current?.(); // hover easing needs the loop awake
            try {
              mapInstance.setFeatureState({ source: SRC_VENUE_POINTS, id }, { hover: true });
            } catch (_) {}
          };

          const onVenueMarkerHoverLeave = () => {
            venueHoverLeaveTimer = setTimeout(() => {
              venueHoverLeaveTimer = null;
              if (!venueHoverPointerId) return;
              const hid = venueHoverPointerId;
              venueHoverPointerId = null;
              venueHoverTargetRef.current = 0;
              startVenuePulseRef.current?.(); // ease back out, then settle
              try {
                mapInstance.setFeatureState({ source: SRC_VENUE_POINTS, id: hid }, { hover: false });
              } catch (_) {}
            }, MapCfg.VENUE_HOVER_LEAVE_DEBOUNCE_MS);
          };

          const onVenuePointClick = (e: {
            features?: import("mapbox-gl").MapboxGeoJSONFeature[];
            point: { x: number; y: number };
          }) => {
            const hitGames = mapInstance.queryRenderedFeatures(
              e.point as unknown as import("mapbox-gl").PointLike,
              { layers: [L_GAME_ICON, L_GAME_CLUSTERS] }
            );
            if (hitGames.length) return;

            const id = e.features?.[0]?.properties?.id as string | undefined;
            if (!id) return;
            const cl = venueClustersRef.current.find((c) => c.properties.id === id);
            if (cl) selectVenueFromCluster(cl);
          };

          mapInstance.on("click", L_VENUE_GL_CLUSTERS, (e) => {
            const hitGames = mapInstance.queryRenderedFeatures(
              e.point as unknown as import("mapbox-gl").PointLike,
              { layers: [L_GAME_ICON, L_GAME_CLUSTERS] }
            );
            if (hitGames.length) return;

            const f = e.features?.[0];
            const raw = f?.properties?.cluster_id;
            const clusterId = typeof raw === "number" ? raw : Number(raw);
            if (raw == null || Number.isNaN(clusterId)) return;
            const src = mapInstance.getSource(SRC_VENUE_POINTS) as import("mapbox-gl").GeoJSONSource;
            src.getClusterExpansionZoom(clusterId, (err, z) => {
              if (err || z == null || !f?.geometry || f.geometry.type !== "Point") return;
              mapInstance.easeTo({
                center: f.geometry.coordinates as [number, number],
                zoom: z,
                duration: 450,
              });
            });
          });

          mapInstance.on("click", L_VENUE_SPORT_ICON, onVenuePointClick);
          mapInstance.on("click", L_VENUE_DOTS, onVenuePointClick);
          mapInstance.on("click", L_VENUE_DOTS_PULSE, onVenuePointClick);
          mapInstance.on("click", L_VENUE_DOTS_PULSE_INNER, onVenuePointClick);

          [L_VENUE_SPORT_ICON, L_VENUE_DOTS_PULSE, L_VENUE_DOTS_PULSE_INNER, L_VENUE_DOTS].forEach((lid) => {
            mapInstance.on("mouseenter", lid, (ev) => {
              mapInstance.getCanvas().style.cursor = "pointer";
              onVenueMarkerHoverEnter(ev);
            });
            mapInstance.on("mouseleave", lid, () => {
              mapInstance.getCanvas().style.cursor = "";
              onVenueMarkerHoverLeave();
            });
          });

          setVenueLayerEpoch((n) => n + 1);
        }

        applyMapLayerVisibility();
      } catch (err) {
        console.warn("[FUN] venue layer add failed", err);
      } finally {
        onDone?.();
      }
    };

    let cancelled = false;
    let venueKickoffStarted = false;
    let idleFallbackId: number | undefined;
    /** Timer for the "waiting on a background venue import" re-read; cleared on teardown. */
    let warmPollId: number | undefined;
    const venueFetchAbort = new AbortController();

    /**
     * Report what actually happened.
     *
     * These four cases used to collapse into two, and the collapse was the reason this bug
     * survived two rounds of fixes: the venue read swallowed its errors, so a pipeline that
     * was failing outright arrived here looking like an empty collection and told the user
     * "no sports venues here". An un-imported city and a broken fetch both read as an
     * uneventful neighbourhood, and nothing anywhere disagreed.
     */
    const applyVenueFetchResult = (result: VenueLoadResult, opts?: { warming?: boolean }) => {
      addVenueMarkers(result.geojson, () => {
        if (cancelled) return;

        // An import is running and rows will arrive without the user touching anything —
        // hold the spinner rather than declaring the area empty.
        if (opts?.warming) {
          setMapUxHint("Finding venues near here — first visit to this area takes a moment");
          return;
        }

        finishLoading();

        if (result.geojson.features.length > 0) {
          setMapUxHint((hint) =>
            hint && (hint.includes("venues") || hint.includes("venue")) ? null : hint
          );
          return;
        }
        if (result.status === "unavailable") {
          setMapUxHint("Could not load venues — check your connection and try again");
          if (import.meta.env.DEV) console.warn("[FUN] venue read failed:", result.error);
        } else if (result.status === "warming") {
          setMapUxHint("Still importing venues for this area — check back in a minute");
        } else {
          setMapUxHint("No sports venues here — try zooming in or widening your search radius");
        }
      });
    };

    const finishLoading = () => {
      const done = () => onVenuesFetchLoadingChangeRef.current?.(false);
      if (typeof requestAnimationFrame !== "undefined") {
        requestAnimationFrame(() => requestAnimationFrame(done));
      } else {
        window.setTimeout(done, 0);
      }
    };

    const kickoffVenueFetch = () => {
      if (cancelled || venueKickoffStarted) return;
      if (map.getZoom() < MapCfg.VENUE_FETCH_MIN_ZOOM) return;

      // What the screen needs now vs. what a fetch would give us.
      const need = {
        lat: debouncedVenueFetchCenter.lat,
        lng: debouncedVenueFetchCenter.lng,
        neededRadiusKm: venueNeedRadius,
        sportSig: venueSportSig,
      };
      const wanted: VenueFetchCoverage = {
        lat: debouncedVenueFetchCenter.lat,
        lng: debouncedVenueFetchCenter.lng,
        fetchedRadiusKm: venueFetchRadius,
        sportSig: venueSportSig,
      };
      // Already holding this ground (and this filter)? Don't spend a request on it.
      // An explicit recenter/search bumps an epoch, which changes the effect key and
      // clears coverage below, so those always refetch.
      if (!shouldRefetchVenues(need, venueCoverageRef.current)) {
        onVenuesFetchLoadingChangeRef.current?.(false);
        return;
      }

      venueKickoffStarted = true;
      if (idleFallbackId !== undefined) {
        clearTimeout(idleFallbackId);
        idleFallbackId = undefined;
      }
      map.off("idle", kickoffVenueFetch);

      onVenuesFetchLoadingChangeRef.current?.(true);

      const readVenues = () =>
        loadVenuesForArea(
          debouncedVenueFetchCenter.lat,
          debouncedVenueFetchCenter.lng,
          venueFetchRadius,
          { signal: venueFetchAbort.signal, sportFilter: venueSportsFilter }
        );

      const settle = (result: VenueLoadResult) => {
        // Only `ok` and `empty` are answers about this ground, so only they may be recorded
        // as coverage. Marking a warming (or failed) area as held would stop every later
        // pan from retrying it — the map would sit empty until the user reloaded.
        if (result.status === "ok" || result.status === "empty") {
          venueCoverageRef.current = wanted;
        } else {
          venueCoverageRef.current = null;
        }
        applyVenueFetchResult(result);
        // DEV-only: shout if the basemap is drawing pitches we put no marker on.
        if (import.meta.env.DEV) {
          window.setTimeout(() => {
            if (cancelled) return;
            reportVenueCoverageGaps(map, SRC_VENUE_POINTS, {
              anchor: debouncedVenueFetchCenter,
              radiusKm: venueFetchRadius,
              sportFilter: venueSportsFilter,
              lastSource: result.status,
            });
          }, 600);
        }
      };

      /**
       * Wait for a background import to land.
       *
       * `/api/warm-venues` commits tile by tile, so rows show up progressively rather than
       * all at once — re-reading on a timer paints each tile as it arrives. Bounded, and
       * only ever runs while an import is genuinely outstanding.
       */
      const pollWhileWarming = (attemptsLeft: number) => {
        warmPollId = window.setTimeout(() => {
          if (cancelled) return;
          readVenues()
            .then((result) => {
              if (cancelled) return;
              if (result.status === "warming" && attemptsLeft > 1) {
                applyVenueFetchResult(result, { warming: true });
                pollWhileWarming(attemptsLeft - 1);
                return;
              }
              settle(result);
            })
            .catch((err: unknown) => {
              if (cancelled) return;
              if (err instanceof Error && err.name === "AbortError") return;
              venueCoverageRef.current = null;
              onVenuesFetchLoadingChangeRef.current?.(false);
              setMapUxHint("Could not load venues — check your connection and try again");
            });
        }, MapCfg.VENUE_WARM_POLL_MS);
      };

      readVenues()
        .then((result) => {
          if (cancelled) return;
          if (result.status === "warming") {
            applyVenueFetchResult(result, { warming: true });
            pollWhileWarming(MapCfg.VENUE_WARM_POLL_ATTEMPTS);
            return;
          }
          settle(result);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const name = err instanceof Error ? err.name : "";
          if (name === "AbortError") return;
          // Failed: keep coverage unset so the next idle/moveend retries this area
          // rather than assuming we have it.
          venueCoverageRef.current = null;
          onVenuesFetchLoadingChangeRef.current?.(false);
          setMapUxHint("Could not load venues — check your connection and try again");
        });
    };

    /*
     * `idle` only, deliberately.
     *
     * `moveend` and `zoomend` used to be bound here so that panning to a new area would load
     * it — which is exactly the behaviour being removed: it fetched wherever the camera went.
     * `idle` is still needed because the fetch has to wait for the map to settle after an
     * explicit act, and it is safe to leave bound: it re-runs `kickoffVenueFetch`, which now
     * reads an anchor that only an explicit act can move, short-circuits on
     * `venueKickoffStarted` once a fetch has run, and asks `shouldRefetchVenues` before
     * spending anything. A pan therefore reaches it and does nothing.
     *
     * It also replaces the old `zoomend` retry: a kickoff that bailed because the map was
     * below VENUE_FETCH_MIN_ZOOM leaves `idle` bound, so zooming in still lets it through.
     */
    map.on("idle", kickoffVenueFetch);
    idleFallbackId = window.setTimeout(kickoffVenueFetch, 2500);
    if (map.isStyleLoaded()) {
      kickoffVenueFetch();
    }

    return () => {
      cancelled = true;
      venueFetchAbort.abort();
      if (idleFallbackId !== undefined) clearTimeout(idleFallbackId);
      if (warmPollId !== undefined) clearTimeout(warmPollId);
      map.off("idle", kickoffVenueFetch);
      onVenuesFetchLoadingChangeRef.current?.(false);
    };
  }, [
    mapLoaded,
    basemapStyleEpoch,
    venueFetchKey,
    venueFetchDataKey,
    debouncedVenueFetchCenter,
    venueFetchRadius,
    venueNeedRadius,
    venueSportSig,
    venueSportsFilter,
    onSelectVenue,
    pauseVenueFetch,
    venueFetchEnabled,
    centerOnUserTrigger,
    isMobile,
  ]);

  /**
   * The venue card's two game lists.
   *
   * `gamesAtSelectedVenue` is exactly the set the composite pin's badge counts, so the number
   * on the map and the "At this venue" list can never disagree. `gamesNearSelectedVenue` is
   * the wider discovery ring: those games keep their own map pins and are shown separately.
   */
  const gamesAtSelectedVenue = useMemo(() => {
    if (!selectedVenue) return [];
    const now = Date.now();
    return sortGamesForVenueList(gamesByVenueId.get(selectedVenue.id) ?? [], now);
  }, [gamesByVenueId, selectedVenue, mapMinuteEpoch]);

  const gamesNearSelectedVenue = useMemo(() => {
    if (!selectedVenue) return [];
    const now = Date.now();
    const atVenue = new Set((gamesByVenueId.get(selectedVenue.id) ?? []).map((g) => g.id));
    const ring = activeGamesNearPoint(
      games,
      selectedVenue.center.lat,
      selectedVenue.center.lng,
      MapCfg.VENUE_GAME_LIST_RADIUS_METERS,
      now
    ).filter((g) => !atVenue.has(g.id));
    return sortGamesForVenueList(ring, now);
  }, [games, gamesByVenueId, selectedVenue, mapMinuteEpoch]);

  // Notes absorbed by the selected venue — these have no pin of their own, so the modal is
  // where they live.
  const notesAtSelectedVenue = useMemo(() => {
    if (!selectedVenue) return [];
    return notesByVenueId.get(selectedVenue.id) ?? [];
  }, [notesByVenueId, selectedVenue]);

  // —— Render ——
  // Error/empty state: no token or the map failed to load.
  if (!MAPBOX_TOKEN || mapError) {
    return (
      <div className="absolute inset-0 bg-background flex flex-col items-center justify-center gap-2 px-4 text-slate-400 text-sm text-center">
        {!MAPBOX_TOKEN ? (
          <>Add VITE_MAPBOX_ACCESS_TOKEN to .env (or Vercel env vars) to show the map.</>
        ) : (
          <>
            <span className="text-amber-400 font-medium">Map failed to load</span>
            <span>{mapError}</span>
            <span className="text-slate-500 text-xs">Check your Mapbox token at dashboard.mapbox.com</span>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="absolute inset-0 w-full h-full">
      {/* The Mapbox canvas mounts into this div. */}
      <div
        ref={containerRef}
        className={`absolute inset-0 w-full h-full ${!mapLoaded ? "pointer-events-none" : ""}`}
        style={{ minHeight: "100%" }}
      />
      {/* Press-and-hold progress ring at the contact point. */}
      {longPress && (
        <MapLongPressIndicator x={longPress.x} y={longPress.y} progress={longPress.progress} />
      )}
      {/* "Zoom in to explore games" hint when games are hidden at low zoom. */}
      {mapUxHint && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-36 z-30 max-w-sm px-4 py-2 rounded-full bg-slate-900/75 border border-slate-600/60 text-slate-300 text-xs text-center backdrop-blur-md shadow-lg"
          role="status"
        >
          {mapUxHint}
        </div>
      )}
      {/*
        The place panels. A game or a venue opens into the same panel: the whole
        screen on a phone, the left half of the window beside the live map on a
        wider one. `AnimatePresence` lets each slide or fade out when it closes.
      */}
      <AnimatePresence>
        {eventPopup ? (
          <GameEventPopup
            key="game-panel"
            game={eventPopup.game}
            viewerCoords={userCoords}
            onNavigateTo={onNavigateTo}
            onClose={() => {
              // A shown route deliberately outlives this panel — the route chip's ✕ clears it.
              setEventPopup(null);
            }}
            onBack={
              eventPopup.fromVenue
                ? () => {
                    const venue = eventPopup.fromVenue!;
                    setEventPopup(null);
                    venueInteractionTsRef.current = Date.now();
                    onSelectVenue(venue);
                  }
                : undefined
            }
            backLabel={eventPopup.fromVenue ? `Back to ${venueDisplayName(eventPopup.fromVenue)}` : undefined}
            onJoin={onJoinGame}
            onLeave={onLeaveGame}
            onOpenMessages={onOpenMessagesForGame}
            joined={
              joinedSet.has(eventPopup.game.id) ||
              (Boolean(currentUserId) && eventPopup.game.created_by === currentUserId)
            }
            isHost={
              Boolean(currentUserId) &&
              (hostSet.has(eventPopup.game.id) ||
                eventPopup.game.created_by === currentUserId)
            }
            isSubstitute={substituteSet.has(eventPopup.game.id)}
            isGuest={!currentUserId}
            onRequestSignIn={() => void props.ensureSession?.("players")}
            onDeleteHostedGame={onDeleteHostedGame}
            onStartHostedGame={onStartHostedGame}
            onEndHostedGame={onEndHostedGame}
            onEdit={
              onEditGame
                ? (g) => {
                    setEventPopup(null);
                    onEditGame(g);
                  }
                : undefined
            }
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {selectedVenue && mapLoaded ? (
          <VenueInfoPopup
            key="venue-panel"
            venue={selectedVenue}
            open
            gamesNearby={gamesAtSelectedVenue}
            gamesNearbyRing={gamesNearSelectedVenue}
            notesAtVenue={notesAtSelectedVenue}
            onOpenNote={(note) => {
              onSelectVenue(null);
              onOpenNoteThread?.(note);
            }}
            joinedGameIds={joinedSet}
            currentUserId={currentUserId}
            ensureSession={props.ensureSession ? () => props.ensureSession!("review") : undefined}
            ensureEditSession={props.ensureSession ? () => props.ensureSession!("edit") : undefined}
            viewerCoords={userCoords}
            onNavigateTo={onNavigateTo}
            onJoinGame={onJoinGame}
            onLeaveGame={onLeaveGame}
            onOpenChat={(g) => {
              // The messenger sheet stacks above this panel; close the panel so the
              // chat is what you are looking at when you come back from it.
              onOpenMessagesForGame?.(g);
              onSelectVenue(null);
            }}
            onOpenGameDetails={(g) => {
              const fromVenue = selectedVenue;
              onSelectVenue(null);
              openGameCard(g, gameCardAnchor(g), fromVenue);
            }}
            onStartHostedGame={onStartHostedGame}
            onEndHostedGame={onEndHostedGame}
            onDeleteHostedGame={onDeleteHostedGame}
            onClose={() => {
              // A shown route deliberately outlives this panel — the route chip's ✕ clears it.
              onSelectVenue(null);
            }}
            // App checks the session, then swaps this panel for the create form.
            onCreateGame={onCreateGameAtVenue ? (venue) => onCreateGameAtVenue(venue) : undefined}
            onCreateNote={onCreateNoteAtVenue ? (venue) => onCreateNoteAtVenue(venue) : undefined}
          />
        ) : null}
      </AnimatePresence>

      {/* Chooser modal listing all games stacked at one location. */}
      {colocatedModalGames && colocatedModalGames.length > 0 && (
        <ColocatedGamesModal
          games={colocatedModalGames}
          viewerCoords={userCoords}
          joinedGameIds={joinedSet}
          hostGameIds={hostSet}
          onClose={() => setColocatedModalGames(null)}
          onJoinGame={(g) => {
            onJoinGame?.(g);
            setColocatedModalGames(null);
          }}
          onLeaveGame={(g) => {
            onLeaveGame?.(g);
            setColocatedModalGames(null);
          }}
          onDeleteGame={(g) => {
            onDeleteHostedGame?.(g);
            setColocatedModalGames(null);
          }}
          onStartGame={onStartHostedGame}
          onEndGame={onEndHostedGame}
          onOpenChat={(g) => {
            onOpenMessagesForGame?.(g);
            setColocatedModalGames(null);
          }}
          onOpenGameDetails={(g) => {
            setColocatedModalGames(null);
            openGameCard(g, gameCardAnchor(g));
          }}
        />
      )}

      {/* Chooser modal listing all notes stacked at one spot. */}
      {colocatedModalNotes && colocatedModalNotes.length > 0 && (
        <ColocatedNotesModal
          notes={colocatedModalNotes}
          viewerCoords={userCoords}
          onClose={() => setColocatedModalNotes(null)}
          onOpenNote={(note) => {
            setColocatedModalNotes(null);
            onOpenNoteThread?.(note);
          }}
        />
      )}

      {/* 3D Ready Player Me avatar overlay (only when 3D mode + a real GLB URL are present). */}
      {mapLoaded && use3DOverlay && userCoords && mapRef.current && avatarGlbUrl && (
        <React.Suspense fallback={null}>
          <Avatar3DOverlay
            map={mapRef.current}
            userCoords={userCoords}
            glbUrl={avatarGlbUrl}
          />
        </React.Suspense>
      )}
    </div>
  );
}
