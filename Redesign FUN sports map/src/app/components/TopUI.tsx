import React, { useState, useRef, useEffect } from 'react';
import { Search, Filter, Navigation, MapPinned, X, MessageCircle, Rss, EyeOff, Shield, Globe, Bell, UserRound, Satellite, ShoppingBag } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useIsMobile } from './ui/use-mobile';
import { Link, useNavigate } from "react-router";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./ui/sheet";
import type { ForwardGeocodeFeature } from '../../lib/geocoding';
import type { ProfileSearchRow } from '../../lib/supabase';
import type { NotificationRow } from '../../lib/supabase';
import type { SearchSectionId } from '../../lib/mergeSearchResults';
import { sportEmojiFor } from '../../lib/sportDisplay';
import type { LocationVisibilityMode } from "../../lib/locationVisibility";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { VenueSportMenu } from "./VenueSportMenu";
import type { VenueSportIntent } from "../lib/venueSportIntent";
import { useAuth } from "../contexts/AuthContext";
import { useNavLoading } from "../../hooks/useNavLoading";
import { toast } from "sonner";
import { prefetchChunk } from "../../lib/staleChunk";
import { useShopCartCount } from "../../hooks/useShopCart";

/** Glass morphism for map toolbar round controls (search, filter). */
/** Keyboard focus ring shared by the glass map buttons (invisible on hover/click). */
const MAP_GLASS_FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-background ";

const MAP_GLASS_ICON_BTN =
  "w-12 h-12 rounded-full shrink-0 flex items-center justify-center transition-all duration-200 " +
  "border border-white/20 bg-gradient-to-b from-white/[0.2] to-white/[0.04] " +
  "backdrop-blur-2xl backdrop-saturate-150 " +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_10px_36px_rgba(0,0,0,0.35),0_0_0_1px_rgba(255,255,255,0.05)] " +
  "text-slate-200 hover:text-emerald-300 " +
  "hover:border-emerald-400/45 hover:from-emerald-500/18 hover:to-white/[0.08] " +
  "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_14px_44px_rgba(16,185,129,0.18)] " +
  MAP_GLASS_FOCUS_RING;

/** Same glass look, smaller (location + game chats). */
const MAP_GLASS_ICON_BTN_SM_BASE =
  "w-10 h-10 rounded-full shrink-0 flex items-center justify-center transition-all duration-200 " +
  "border border-white/20 bg-gradient-to-b from-white/[0.2] to-white/[0.04] " +
  "backdrop-blur-2xl backdrop-saturate-150 " +
  "shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_8px_28px_rgba(0,0,0,0.35),0_0_0_1px_rgba(255,255,255,0.05)] " +
  "text-slate-200 " +
  MAP_GLASS_FOCUS_RING;

const MAP_GLASS_ICON_BTN_SM_EMERALD =
  MAP_GLASS_ICON_BTN_SM_BASE +
  "hover:text-emerald-300 hover:border-emerald-400/45 hover:from-emerald-500/18 hover:to-white/[0.08] " +
  "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_40px_rgba(16,185,129,0.18)]";

const MAP_GLASS_ICON_BTN_SM_SKY =
  MAP_GLASS_ICON_BTN_SM_BASE +
  "hover:text-sky-300 hover:border-sky-400/45 hover:from-sky-500/18 hover:to-white/[0.08] " +
  "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_40px_rgba(14,165,233,0.18)]";

/** Destructive variant — clearing the drawn route should not read as emerald. */
const MAP_GLASS_ICON_BTN_SM_ROSE =
  MAP_GLASS_ICON_BTN_SM_BASE +
  "hover:text-rose-300 hover:border-rose-400/45 hover:from-rose-500/18 hover:to-white/[0.08] " +
  "hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_40px_rgba(244,63,94,0.18)]";

export type SportSearchHitRow = {
  sport: string;
  nearbyCount: number;
  matchKind: string;
};

export type UnifiedMapSearchBarProps = {
  query: string;
  onQueryChange: (q: string) => void;
  onClear: () => void;
  placesLoading: boolean;
  places: ForwardGeocodeFeature[];
  sportHits: SportSearchHitRow[];
  peopleLoading: boolean;
  people: ProfileSearchRow[];
  sectionOrder: SearchSectionId[];
  playersNearMe: boolean;
  onPickPlace: (f: ForwardGeocodeFeature) => void;
  onPickSport: (sport: string) => void;
  onPickPerson: (p: ProfileSearchRow) => void;
};

export type TopNavigationProps = {
  liveNowOpen?: boolean;
  onLiveNowToggle?: () => void;
  onCenterOnUser?: () => void;
  onOpenFilters?: () => void;
  /** Clears all applied filters. */
  onClearFilters?: () => void;
  /** Open game chat inbox (threads for joined games). */
  onOpenMessages?: () => void;
  /** Satellite basemap toggle (optional). */
  satelliteOn?: boolean;
  onToggleSatellite?: () => void;
  /** Notifications list shown in bell dropdown. */
  notifications?: NotificationRow[];
  /** Unread notification count shown as badge. */
  notificationsUnreadCount?: number;
  /** Mark a notification read. */
  onMarkNotificationRead?: (id: string) => void;
  /** Navigate to the full notifications view (Feed tab). */
  onOpenNotifications?: () => void;
  /** Unified search: places + sports + people (pass from App). */
  mapSearch?: UnifiedMapSearchBarProps | null;
  locationVisibility?: LocationVisibilityMode;
  onLocationVisibilityChange?: (mode: LocationVisibilityMode) => void;
  onOpenProfile?: () => void;
  userAvatarUrl?: string | null;
  favoriteSport?: string | null;
  /** Total unread count across all game chats and DMs. Shows red dot when > 0. */
  messagesUnreadCount?: number;
  /** Count of live games in current fetch area — shown as badge on Live button. */
  liveGamesCount?: number;
  /** Name of the searched place when map is anchored to a search result. */
  mapSearchLocationName?: string | null;
  /** Warm the account screen's chunk on intent (pointer down / touch start). */
  onProfilePrefetch?: () => void;
  /** Same for the feed; awaited so the button can show the wait when there is one. */
  onFeedPrefetch?: () => Promise<unknown>;
  /** Same for the shop (chunk + storefront data), on intent only — most visitors never open it. */
  onShopPrefetch?: () => Promise<unknown>;
  /** Awaited account-screen prefetch, for the same reason. */
  onAccountPrefetch?: () => Promise<unknown>;
  /**
   * A guest reached for a members-only surface; show them the sign-up sheet.
   * Not used for the profile button — that one opens Profile, which IS the
   * sign-in screen when signed out.
   */
  onGuestGate?: (action: "feed" | "chat") => void;
  /** Clears the map search anchor and resets to user GPS. */
  onClearMapSearch?: () => void;
  /** Trip summary while a route is drawn on the map; non-null is the "route active" signal. */
  routeSummary?: string | null;
  /** Removes the drawn route. */
  onClearRoute?: () => void;
  /** Courts/venues sport filter (shown as dropdown under messages when ready). */
  venueSportIntent?: VenueSportIntent | null;
  venueSportIntentReady?: boolean;
  onVenueSportIntentChange?: (next: VenueSportIntent) => void;
};

function placeSubtitle(placeName: string): string | undefined {
  const i = placeName.indexOf(',');
  if (i === -1) return undefined;
  return placeName.slice(i + 1).trim() || undefined;
}

/** What each presence mode means, as `get_profiles_nearby` enforces it. */
const VISIBILITY_COPY: Record<LocationVisibilityMode, { short: string; title: string; description: string }> = {
  public: { short: "Public", title: "Visible to everyone", description: "Anyone on FUN can see you on the map." },
  close_friends: {
    short: "Squad",
    title: "Visible to your squad",
    description: "Only people you follow, or who follow you, can see you on the map.",
  },
  ghost: { short: "Ghost", title: "You're a ghost", description: "Nobody can see you on the map." },
};

const SECTION_LABEL: Record<SearchSectionId, string> = {
  places: 'Places',
  sports: 'Sports & games',
  people: 'People',
};

function SearchResultsSkeleton() {
  return (
    <div className="px-2 py-1 space-y-2" role="status" aria-label="Loading results">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-11 rounded-xl bg-slate-700/40 animate-pulse"
          style={{ animationDelay: `${i * 75}ms` }}
        />
      ))}
    </div>
  );
}

export const TopNavigation = (props: TopNavigationProps) => {
  const {
    liveNowOpen = false,
    onLiveNowToggle,
    onCenterOnUser,
    onOpenFilters,
    onClearFilters,
    onOpenMessages,
    satelliteOn = false,
    onToggleSatellite,
    notifications = [],
    notificationsUnreadCount = 0,
    onMarkNotificationRead,
    onOpenNotifications,
    mapSearch = null,
    locationVisibility = "public",
    onLocationVisibilityChange,
    onOpenProfile,
    userAvatarUrl,
    favoriteSport,
    messagesUnreadCount = 0,
    liveGamesCount = 0,
    mapSearchLocationName = null,
    onClearMapSearch,
    routeSummary = null,
    onClearRoute,
    venueSportIntent = null,
    venueSportIntentReady = false,
    onVenueSportIntentChange,
    onGuestGate,
    onProfilePrefetch,
    onFeedPrefetch,
    onShopPrefetch,
    onAccountPrefetch,
  } = props;
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { user } = useAuth();
  /**
   * Signed out. Controls that only describe an account — presence, alerts — are
   * not shown at all; the ones that describe the product (Feed, Messages) stay
   * visible and ask for an account when tapped, because hiding them would hide
   * what signing up is for.
   */
  const guest = !user;
  /** Press → (chunk still loading?) → busy on the control itself → navigate. */
  const nav = useNavLoading();
  const reduceMotion = useReducedMotion();
  const bagCount = useShopCartCount();

  // Shrink search when clicking outside (e.g. on the map)
  useEffect(() => {
    if (!searchExpanded) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (searchWrapRef.current && !searchWrapRef.current.contains(target)) {
        setSearchExpanded(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [searchExpanded]);

  return (
    // `nav` rather than a div: the map route had no landmark regions at all,
    // so this is one of the two that give screen readers something to jump to.
    <nav
      aria-label="Map controls"
      className="absolute top-0 left-0 right-0 z-50 pt-12 px-4 pb-4 bg-gradient-to-b from-background/90 via-background/50 to-transparent pointer-events-none"
    >
      {/*
        No auth controls here. Signing in lives in one place — the profile
        button, bottom left — for guests and members alike. A map that greets a
        first-time visitor with two buttons about accounts is asking for a
        commitment before it has shown them anything worth committing to.
      */}
      <div className="flex flex-col items-end gap-2">
        {/* Row: search, profile, filter — only this row goes full-width when search is open. */}
        <div
          ref={searchWrapRef}
          className={cn(
            "flex items-center justify-end gap-3 pointer-events-auto",
            searchExpanded ? "w-full" : "w-fit",
          )}
        >
          <div className="flex items-center justify-end flex-1 min-w-0">
            <AnimatePresence mode="wait">
              {searchExpanded ? (
                <motion.div
                  key="search-bar"
                  initial={{ width: 48, opacity: 0 }}
                  animate={{ width: '100%', opacity: 1 }}
                  exit={{ width: 48, opacity: 0 }}
                  transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                  className="relative flex flex-col w-full gap-2 z-[70]"
                >
                  <div className="relative flex items-center h-12 shrink-0">
                    <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-emerald-400">
                      <Search className="w-5 h-5 shrink-0" />
                    </div>
                    <input
                      type="search"
                      aria-label="Search places, sports, and people"
                      placeholder="Places, sports, or people…"
                      autoFocus
                      value={mapSearch?.query ?? ''}
                      onChange={(e) => mapSearch?.onQueryChange(e.target.value)}
                      className="w-full h-full pl-10 pr-11 rounded-full bg-slate-800/90 backdrop-blur-xl border border-slate-700/50 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500/50 shadow-lg text-[15px] font-medium"
                    />
                    {(mapSearch?.query?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => mapSearch?.onClear()}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-700/80 transition-colors"
                        aria-label="Clear search"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Screen-reader-only running count of results. */}
                  <p className="sr-only" role="status" aria-live="polite">
                    {mapSearch && !mapSearch.placesLoading && !mapSearch.peopleLoading
                      ? (() => {
                          const n =
                            mapSearch.places.length + mapSearch.sportHits.length + mapSearch.people.length;
                          if (mapSearch.query.trim().length < 2 && !mapSearch.playersNearMe) return "";
                          return n === 0 ? "No results" : `${n} result${n === 1 ? "" : "s"} available`;
                        })()
                      : ""}
                  </p>

                  {mapSearch && mapSearch.query.trim().length === 1 && !mapSearch.placesLoading && !mapSearch.peopleLoading && (
                    <p className="text-xs text-slate-500 px-3">Type at least 2 characters — results load as you pause typing.</p>
                  )}

                  {mapSearch && mapSearch.playersNearMe && (
                    <p className="text-xs text-sky-400/90 px-3">
                      Showing people near the map anchor. Turn on location if the list is empty.
                    </p>
                  )}

                  {mapSearch &&
                    (mapSearch.placesLoading ||
                      mapSearch.peopleLoading ||
                      mapSearch.places.length > 0 ||
                      mapSearch.sportHits.length > 0 ||
                      mapSearch.people.length > 0 ||
                      (mapSearch.query.trim().length >= 2 &&
                        !mapSearch.placesLoading &&
                        !mapSearch.peopleLoading &&
                        mapSearch.places.length === 0 &&
                        mapSearch.sportHits.length === 0 &&
                        mapSearch.people.length === 0)) && (
                      <div className="rounded-2xl border border-slate-700/80 bg-slate-900/95 backdrop-blur-xl shadow-2xl max-h-[min(22rem,50vh)] overflow-y-auto py-2 text-left">
                        {(mapSearch.placesLoading || mapSearch.peopleLoading) &&
                          (mapSearch.query.trim().length >= 2 || mapSearch.playersNearMe) && (
                          <SearchResultsSkeleton />
                        )}

                        {mapSearch.sectionOrder.map((section) => {
                          if (section === 'places') {
                            if (mapSearch.places.length === 0) return null;
                            return (
                              <div key="places" className="px-2 pt-1 border-b border-slate-800/80 pb-2 mb-1">
                                <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  {SECTION_LABEL.places}
                                </p>
                                <ul className="space-y-0.5">
                                  {mapSearch.places.map((f) => {
                                    const sub = placeSubtitle(f.place_name);
                                    return (
                                      <li key={f.id}>
                                        <button
                                          type="button"
                                          onClick={() => mapSearch.onPickPlace(f)}
                                          className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-slate-200 hover:bg-slate-800/90 focus-visible:bg-slate-800/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 transition-colors flex items-start gap-2"
                                        >
                                          <MapPinned className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                                          <span className="min-w-0">
                                            <span className="block font-medium leading-snug">
                                              {sub ? f.place_name.slice(0, f.place_name.indexOf(',')).trim() : f.place_name}
                                            </span>
                                            {sub ? <span className="block text-xs text-slate-500 mt-0.5">{sub}</span> : null}
                                          </span>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            );
                          }
                          if (section === 'sports') {
                            if (mapSearch.sportHits.length === 0) return null;
                            return (
                              <div key="sports" className="px-2 pt-1 border-b border-slate-800/80 pb-2 mb-1">
                                <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  {SECTION_LABEL.sports}
                                </p>
                                <ul className="space-y-0.5">
                                  {mapSearch.sportHits.map((h) => (
                                    <li key={h.sport}>
                                      <button
                                        type="button"
                                        onClick={() => mapSearch.onPickSport(h.sport)}
                                        className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-slate-200 hover:bg-emerald-500/10 focus-visible:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 transition-colors flex items-start gap-3"
                                      >
                                        <span className="text-lg shrink-0 mt-0.5" aria-hidden>
                                          {sportEmojiFor(h.sport)}
                                        </span>
                                        <span className="min-w-0">
                                          <span className="block font-medium text-slate-100">{h.sport}</span>
                                          <span className="block text-xs text-slate-500 mt-0.5">
                                            {h.nearbyCount > 0
                                              ? `${h.nearbyCount} game${h.nearbyCount === 1 ? '' : 's'} in current radius`
                                              : 'No games in radius — still filter the map to this sport'}
                                          </span>
                                        </span>
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          }
                          if (section === 'people') {
                            if (mapSearch.people.length === 0) return null;
                            return (
                              <div key="people" className="px-2 pt-1 pb-1">
                                <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                  {SECTION_LABEL.people}
                                </p>
                                <ul className="space-y-0.5">
                                  {mapSearch.people.map((p) => {
                                    const title = p.display_name?.trim() || 'Player';
                                    const handle = p.handle?.replace(/^@/, '') || '';
                                    const bits = [handle ? `@${handle}` : null, p.city, p.favorite_sport].filter(Boolean);
                                    const sub = bits.join(' · ');
                                    const dist =
                                      p.distance_km != null && Number.isFinite(p.distance_km)
                                        ? `${p.distance_km < 10 ? p.distance_km.toFixed(1) : Math.round(p.distance_km)} km`
                                        : null;
                                    return (
                                      <li key={p.profile_id}>
                                        <button
                                          type="button"
                                          onClick={() => mapSearch.onPickPerson(p)}
                                          className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-slate-200 hover:bg-violet-500/10 focus-visible:bg-violet-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/60 transition-colors flex items-start gap-3"
                                        >
                                          <div className="relative shrink-0 mt-0.5 size-9 rounded-full overflow-hidden bg-slate-800 border border-slate-600/80">
                                            {p.avatar_url?.trim() ? (
                                              <img src={p.avatar_url} alt="" className="size-full object-cover" />
                                            ) : (
                                              <div className="size-full flex items-center justify-center text-slate-500">
                                                <UserRound className="w-4 h-4" />
                                              </div>
                                            )}
                                          </div>
                                          <span className="min-w-0 flex-1">
                                            <span className="block font-medium text-slate-100 truncate">{title}</span>
                                            {sub ? (
                                              <span className="block text-xs text-slate-500 mt-0.5 truncate">{sub}</span>
                                            ) : null}
                                            {dist ? (
                                              <span className="block text-[11px] text-slate-400 mt-0.5">{dist} away</span>
                                            ) : null}
                                          </span>
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            );
                          }
                          return null;
                        })}

                        {mapSearch.query.trim().length >= 2 &&
                          !mapSearch.placesLoading &&
                          !mapSearch.peopleLoading &&
                          mapSearch.places.length === 0 &&
                          mapSearch.sportHits.length === 0 &&
                          mapSearch.people.length === 0 &&
                          !mapSearch.playersNearMe && (
                            <p className="px-4 py-3 text-sm text-slate-500">
                              No matches in places, sports, or people. Try another spelling or name.
                            </p>
                          )}

                        {mapSearch.playersNearMe &&
                          !mapSearch.peopleLoading &&
                          mapSearch.people.length === 0 && (
                            <p className="px-4 py-3 text-sm text-slate-500">
                              No players found near this map area. Pan the map or enable location.
                            </p>
                          )}
                      </div>
                    )}
                </motion.div>
              ) : (
                <motion.button
                  key="search-icon"
                  type="button"
                  onClick={() => setSearchExpanded(true)}
                  className={MAP_GLASS_ICON_BTN}
                  aria-label="Open search"
                >
                  <Search className="w-5 h-5" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {/* Filter button */}
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            className={MAP_GLASS_ICON_BTN}
            aria-label="Filter"
            onClick={onOpenFilters}
          >
            <Filter className="w-5 h-5" />
          </motion.button>
        </div>

        {/* Row: Feed + Live (one cluster) → Visibility. Below: map tools column with labels. */}
        <div className="flex w-fit flex-col items-end gap-2 self-end pointer-events-auto">
          {/* Order: Feed (hero) → Live Now → Visibility (tertiary) */}
          <div className="relative flex flex-col items-end gap-2">
            <div className="inline-flex items-center p-1">
              <button
                type="button"
                onPointerEnter={() => {
                  if (onFeedPrefetch) prefetchChunk(onFeedPrefetch);
                }}
                onClick={() => {
                  if (guest) {
                    onGuestGate?.("feed");
                    return;
                  }
                  void nav.start("feed", onFeedPrefetch, () => navigate("/feed"));
                }}
                aria-busy={nav.pending === "feed"}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold",
                  "bg-primary text-primary-foreground shadow-[0_12px_36px_rgba(34,211,238,0.28)]",
                  "transition-[transform,box-shadow,filter] duration-[var(--dur-hover)] ease-[var(--ease-out)]",
                  "hover:brightness-110 hover:-translate-y-[0.5px] active:scale-[0.99]",
                  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/45 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                )}
                aria-label="Open feed — updates from players and games"
              >
                <Rss
                  className={cn("size-4 shrink-0", nav.pending === "feed" && "fun-rss-broadcasting")}
                  aria-hidden
                />
                Feed
              </button>
              <div className="mx-1 h-7 w-px shrink-0 bg-white/12" aria-hidden />
              <div className="relative">
                <button
                  type="button"
                  onClick={onLiveNowToggle}
                  aria-pressed={liveNowOpen}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold border transition-[color,background-color,border-color,box-shadow,transform] duration-[var(--dur-hover)] ease-[var(--ease-out)]",
                    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-orange-400/30 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    liveNowOpen
                      ? "border-orange-400/55 bg-orange-500/15 text-orange-200 shadow-[inset_0_0_0_1px_rgba(251,146,60,0.25)] hover:bg-orange-500/20"
                      : "border-orange-500/35 bg-transparent text-orange-300/95 hover:border-orange-400/50 hover:bg-orange-500/10",
                  )}
                  // The count is on screen as a badge; say it too.
                  aria-label={`Live Now — highlight games happening on the map${liveGamesCount > 0 ? `, ${liveGamesCount} live` : ""}`}
                  title="Live Now"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-pulse shrink-0" />
                  Live
                </button>
                {liveGamesCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] rounded-full bg-orange-500 text-white text-[10px] font-bold flex items-center justify-center px-1 shadow-[0_0_8px_rgba(249,115,22,0.7)] pointer-events-none">
                    {liveGamesCount}
                  </span>
                )}
              </div>
            </div>

            {guest ? null : (
            <button
              type="button"
              onClick={() => {
                const modes: LocationVisibilityMode[] = ["public", "close_friends", "ghost"];
                const currentIndex = modes.indexOf(locationVisibility);
                const next = modes[(currentIndex + 1) % modes.length];
                onLocationVisibilityChange?.(next);
                // One tap changes who can see you, silently, unless you read the chip.
                // Say what it now means; the toast is announced to screen readers too.
                toast(VISIBILITY_COPY[next].title, { description: VISIBILITY_COPY[next].description, id: "visibility" });
              }}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-black uppercase tracking-widest transition-all duration-300 active:scale-95",
                locationVisibility === "ghost"
                  ? "border-white/10 bg-white/[0.03] text-slate-500 hover:bg-white/[0.06]"
                  : locationVisibility === "close_friends"
                    ? "border-blue-500/30 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20"
                    : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/20",
              )}
              // The visible "Public / Squad / Ghost" is the point of this control; the old
              // fixed label hid it from screen readers.
              aria-label={`Who can see you on the map: ${VISIBILITY_COPY[locationVisibility].short}. Tap to change.`}
              title="Tap to change who can see you"
            >
              {locationVisibility === "ghost" ? (
                <EyeOff className="size-3.5" aria-hidden />
              ) : locationVisibility === "close_friends" ? (
                <Shield className="size-3.5" aria-hidden />
              ) : (
                <Globe className="size-3.5" aria-hidden />
              )}
              <span className="max-w-[5.5rem] truncate">
                {locationVisibility === "ghost"
                  ? "Ghost"
                  : locationVisibility === "close_friends"
                    ? "Squad"
                    : "Public"}
              </span>
            </button>
            )}
          </div>

          {/* Map tools: grouped column — alerts / chats (labels clarify icon-only controls) */}
          <div className="flex flex-col items-end gap-1">
            <div className="flex flex-col items-center gap-1.5">
              {guest ? null : (
              <div className="flex flex-col items-center gap-0.5">
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className={cn("relative transition-transform active:scale-95", MAP_GLASS_ICON_BTN_SM_SKY)}
                      aria-label="Notifications"
                      title="Alerts"
                    >
                      <Bell className="w-5 h-5" />
                      {notificationsUnreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center border-2 border-background shadow-sm">
                          {notificationsUnreadCount > 9 ? "9+" : notificationsUnreadCount}
                        </span>
                      )}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    side="left"
                    className="w-[min(22rem,calc(100vw-2rem))] border border-border/80 bg-popover/95 text-popover-foreground backdrop-blur-xl"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold">Notifications</p>
                      {onOpenNotifications ? (
                        <button
                          type="button"
                          onClick={onOpenNotifications}
                          className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                        >
                          See all
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-3 space-y-1">
                      {notifications.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No notifications yet.</p>
                      ) : (
                        notifications.slice(0, 6).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            className={cn(
                              "w-full rounded-xl border px-3 py-2 text-left transition-colors",
                              n.is_read
                                ? "border-border/70 bg-background/40 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                                : "border-rose-500/20 bg-rose-500/5 text-foreground hover:bg-rose-500/10",
                            )}
                            onClick={() => onMarkNotificationRead?.(n.id)}
                          >
                            <p className="text-sm font-semibold">{n.type.replace(/_/g, " ")}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                              {new Date(n.created_at).toLocaleString()}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
              )}
              {onOpenMessages ? (
                <div className="flex flex-col items-center gap-0.5">
                  <button
                    type="button"
                    onClick={onOpenMessages}
                    className={cn("relative transition-transform active:scale-95", MAP_GLASS_ICON_BTN_SM_SKY)}
                    aria-label="Game chats"
                    title="Messages"
                  >
                    <MessageCircle className="w-5 h-5" />
                    {messagesUnreadCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center border-2 border-background shadow-sm">
                        {messagesUnreadCount > 9 ? "9+" : messagesUnreadCount}
                      </span>
                    )}
                  </button>
                </div>
              ) : null}
              {/* The shop is open to guests: the catalog names no one, and a bag needs no account. */}
              <div className="flex flex-col items-center gap-0.5">
                <button
                  type="button"
                  onPointerEnter={() => {
                    if (onShopPrefetch) prefetchChunk(onShopPrefetch);
                  }}
                  onClick={() => void nav.start("shop", onShopPrefetch, () => navigate("/shop"))}
                  aria-busy={nav.pending === "shop"}
                  className={cn("relative transition-transform active:scale-95", MAP_GLASS_ICON_BTN_SM_SKY)}
                  aria-label={bagCount > 0 ? `Shop, ${bagCount} in your bag` : "Shop"}
                  title="Shop"
                >
                  <ShoppingBag className="w-5 h-5" aria-hidden />
                  {bagCount > 0 && (
                    <span
                      aria-hidden
                      className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center border-2 border-background shadow-sm"
                    >
                      {bagCount > 9 ? "9+" : bagCount}
                    </span>
                  )}
                </button>
              </div>
              {venueSportIntentReady && onVenueSportIntentChange ? (
                <div className="flex flex-col items-center gap-0.5">
                  <VenueSportMenu
                    value={venueSportIntent}
                    onChange={onVenueSportIntentChange}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div
        className={cn(
          "fixed right-4 z-50 flex flex-col items-center gap-2 pointer-events-none transition-all duration-300",
          liveNowOpen ? "bottom-[230px]" : "bottom-6"
        )}
      >
        <div className="flex flex-col items-center gap-2 pointer-events-auto">
          {/* Only affordance that clears a drawn route — it outlives the popup that started it. */}
          <AnimatePresence initial={false}>
            {routeSummary && onClearRoute ? (
              <motion.div
                key="clear-route"
                className="flex flex-col items-center gap-0.5"
                initial={reduceMotion ? false : { opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.18, ease: "easeOut" }}
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={onClearRoute}
                  className={MAP_GLASS_ICON_BTN_SM_ROSE}
                  aria-label="Clear route"
                  title={`Clear route · ${routeSummary}`}
                >
                  <X className="w-5 h-5" />
                </motion.button>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {onCenterOnUser && (
            <div className="flex flex-col items-center gap-0.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={onCenterOnUser}
                className={MAP_GLASS_ICON_BTN_SM_EMERALD}
                aria-label="Center map on my location"
                title="Recenter map on you"
              >
                <Navigation className="w-5 h-5" />
              </motion.button>
            </div>
          )}
          {onToggleSatellite ? (
            <div className="flex flex-col items-center gap-0.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={onToggleSatellite}
                className={cn(
                  "relative",
                  satelliteOn ? MAP_GLASS_ICON_BTN_SM_EMERALD : MAP_GLASS_ICON_BTN_SM_SKY,
                )}
                aria-label={satelliteOn ? "Switch to standard map" : "Switch to satellite map"}
                title={satelliteOn ? "Standard" : "Satellite"}
              >
                <Satellite className="w-5 h-5" />
              </motion.button>
            </div>
          ) : null}
        </div>

        {/* Location context pill — shown when map is anchored to a searched place */}
        <AnimatePresence>
          {mapSearchLocationName && (
            <motion.div
              key="location-pill"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="flex items-center gap-2 self-start px-3 py-1.5 rounded-full bg-black/45 backdrop-blur-xl border border-white/15 text-slate-200 text-xs pointer-events-auto"
            >
              <MapPinned className="w-3 h-3 text-sky-400 shrink-0" />
              <span>Showing near <span className="font-semibold text-white">{mapSearchLocationName}</span></span>
              <button
                type="button"
                onClick={onClearMapSearch}
                className="ml-1 text-slate-400 hover:text-white transition-colors"
                aria-label="Clear location search"
              >
                <X className="w-3 h-3" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* FIXED BOTTOM-LEFT: Profile Avatar with Sport Overlay */}
      <div className="fixed bottom-6 left-4 z-50 pointer-events-auto">
        <div className="relative">
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={() => {
              if (!onOpenProfile) return;
              void nav.start("profile", onAccountPrefetch, onOpenProfile);
            }}
            onPointerEnter={onProfilePrefetch}
            onTouchStart={onProfilePrefetch}
            aria-busy={nav.pending === "profile"}
            className={cn(
              "relative size-20 rounded-full overflow-hidden transition-all duration-300",
              "border-2 border-white/30 bg-slate-900 shadow-[0_12px_36px_rgba(0,0,0,0.5)]",
              "hover:border-primary/50 flex items-center justify-center"
            )}
            aria-label="Open profile"
          >
            {userAvatarUrl ? (
              <img src={userAvatarUrl} alt="My Profile" className="size-full object-cover" />
            ) : (
              <UserRound className="size-10 text-slate-400" />
            )}
            {/* Already here for the avatar's inner edge — it doubles as the progress arc. */}
            <div
              className={cn(
                "absolute inset-0 rounded-full pointer-events-none border",
                nav.pending === "profile"
                  ? "border-2 fun-avatar-ring-loading"
                  : "border-primary/10",
              )}
            />
          </motion.button>
          
          {/* Favorite Sport Badge Overlay - no background, just the emoji */}
          {favoriteSport && (
            <div
              className={cn(
                "absolute -top-1 -right-1 flex items-center justify-center text-3xl drop-shadow-xl z-10 pointer-events-none",
                nav.pending === "profile" && "fun-sport-badge-spinning",
              )}
            >
              {sportEmojiFor(favoriteSport)}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(' ');
}

