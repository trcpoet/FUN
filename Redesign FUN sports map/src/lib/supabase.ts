import { createClient, processLock } from "@supabase/supabase-js";

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

if (!url || !anonKey) {
  console.warn(
    "[FUN] Missing Supabase config. Copy .env.example to .env and set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from your Supabase project (Settings → API). Map and create-game will not work until then."
  );
}

/** Trailing spaces / newlines in .env break JWT validation → REST 401. */
export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          // In-process lock instead of the Web Locks API: this is a single-tab SPA,
          // and the navigator lock's 5s acquire timeout was stalling concurrent
          // getUser()/getSession() calls on mount (NavigatorLockAcquireTimeoutError).
          lock: processLock,
        },
      })
    : null;

export type GameVisibility = "public" | "friends_only" | "invite_only";

export type GameRow = {
  id: string;
  title: string;
  sport: string;
  spots_needed: number;
  /** Real headcount — host + confirmed players. Excludes substitutes. */
  participant_count?: number;
  /** People on the waitlist (role = 'substitute'). */
  substitute_count?: number;
  /** `spots_needed - participant_count`, floored at 0. */
  spots_remaining?: number;
  starts_at: string | null;
  created_by: string | null;
  created_at: string;
  status?: "open" | "full" | "live" | "completed" | "cancelled";
  live_started_at?: string | null;
  ended_at?: string | null;
  /** Host-set duration window (minutes). Defaults to 90 server-side. */
  duration_minutes?: number | null;
  /** Scheduled end time = `starts_at + duration_minutes`. Null when no start time. */
  ends_at?: string | null;
  /** 'public' | 'friends_only' | 'invite_only'. Drives chat membership rules. */
  visibility?: GameVisibility | null;
  location_label?: string | null;
  description?: string | null;
  /** Host preferences from create-game (skill, age, etc.). */
  requirements?: Record<string, unknown> | null;

  /**
   * The host, denormalised onto the row by `get_games_nearby`.
   *
   * `created_by` is a bare uuid and there is no batch profile lookup anywhere in
   * the app, so without these a card showing "hosted by" would cost two
   * round-trips per pin tap — on a map where tapping around is the main gesture.
   *
   * All three are null for a guest, because `get_guest_games_nearby` projects
   * them as null exactly as it does `created_by`. That is what keeps "guests
   * never learn who hosts" a property of the schema rather than of the JSX.
   */
  host_name?: string | null;
  host_avatar_url?: string | null;
  /** 1–5 sportsmanship average, or null when nobody has rated them yet. */
  host_sportsmanship?: number | null;

  distance_km: number;
  lat: number;
  lng: number;
};

export type GameMessageRow = {
  id: string;
  game_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

export type GameInboxRow = {
  id: string;
  title: string;
  sport: string;
  starts_at: string | null;
  /** Scheduled end of the game window (`starts_at + duration_minutes`). */
  ends_at?: string | null;
  /**
   * When the host actually pressed End. Beats every scheduled window.
   *
   * The inbox is the one surface that lists games regardless of date, so it
   * cannot infer "over" from a row's absence — without this a game ended
   * 20 minutes into a 90-minute window reads "Live · 70:00 left" in its own
   * chat header.
   */
  ended_at?: string | null;
  /** When the host pressed Start. The only end anchor an untimed game has. */
  live_started_at?: string | null;
  duration_minutes?: number | null;
  visibility?: GameVisibility | null;
  /** Game host id — needed to render host-only controls in the chat header. */
  created_by?: string | null;
  status?: "open" | "full" | "live" | "completed" | "cancelled";
  location_label: string | null;
  last_message_body: string | null;
  last_message_at: string | null;
  participant_count: number;
  spots_remaining: number;
  /** Convenience: lat/lng so "Plan rematch" can prefill without an extra round-trip. */
  lat?: number | null;
  lng?: number | null;
};

export type DmInboxRow = {
  thread_id: string;
  other_user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  last_message_body: string | null;
  last_message_at: string | null;
};

export type DmMessageRow = {
  id: string;
  thread_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

export type MapNoteVisibility = "public" | "friends" | "private";

export type MapNoteRow = {
  id: string;
  created_at: string;
  created_by: string;
  lat: number;
  lng: number;
  body: string;
  visibility: MapNoteVisibility;
  place_name: string | null;
  /** Returned by nearby RPCs only. */
  distance_km?: number | null;
  /** Returned by nearby/unified feed RPCs only. */
  comment_count?: number | null;
  /** Returned by `get_notes_nearby` / `get_note_by_id`; absent on the table fallback. */
  like_count?: number | null;
  /** Viewer's own like. Same RPCs — a plain table read cannot know this. */
  liked_by_me?: boolean | null;
  /** When it leaves the map: its author's choice, at most 72 h after posting. Absent on older reads. */
  expires_at?: string | null;
  /** The venue it was posted at; null for a dropped pin. */
  venue_id?: string | null;
  /** Whether, once ended, it may appear in that venue's recent history (public notes only). */
  keep_in_history?: boolean | null;
};

export type MapNoteCommentRow = {
  id: string;
  created_at: string;
  note_id: string;
  user_id: string;
  body: string;
  /** Returned by `get_note_comments_with_likes` RPC; absent on legacy fallback. */
  like_count?: number;
  /** Returned by `get_note_comments_with_likes` RPC; absent on legacy fallback. */
  liked_by_me?: boolean;
  /**
   * Who wrote it. Added by 20260928160000 — absent on the legacy fallback, which
   * is why the bubble treats a missing name as "no author" rather than "Player".
   */
  author_name?: string | null;
  author_avatar_url?: string | null;
  /** Set by the sender for optimistic reconciliation; null on older rows. */
  client_id?: string | null;
};

export type StatusCommentRow = {
  id: string;
  created_at: string;
  status_id: string;
  user_id: string;
  body: string;
};

/** Optional feed attachment row (see `feed_media_posts` migration). */
export type FeedMediaPostRow = {
  id: string;
  user_id: string;
  body: string | null;
  storage_path: string;
  created_at: string;
  visibility: "public" | "squad" | "private";
  /** Populated client-side by fetchFeedMediaPosts (joined from profiles). */
  authorName?: string | null;
  authorAvatarUrl?: string | null;
  authorIsPrivate?: boolean;
  /** From `get_feed_page`: counts the card shows without asking again. */
  engagement?: { likeCount: number; commentCount: number; likedByMe: boolean };
  /** From `get_feed_page`: whether the viewer saved it. */
  savedByMe?: boolean;
};

/** Row shape returned by the `get_my_note_inbox` RPC (notes I created or commented on). */
export type NoteInboxRow = {
  id: string;
  body: string;
  visibility: MapNoteVisibility;
  created_at: string;
  created_by: string;
  lat: number;
  lng: number;
  place_name: string | null;
  comment_count: number;
  last_comment_body: string | null;
  last_comment_at: string | null;
  is_author: boolean;
  /** When the note ends. Absent before `20261211100000_map_note_lifetimes.sql`. */
  expires_at?: string | null;
};

/** A note that has ended, from `get_my_past_notes`: yours, or one you replied to. Read-only. */
export type PastNoteRow = NoteInboxRow & {
  expires_at: string;
  venue_id: string | null;
  keep_in_history: boolean;
};

export type ProfileNearbyRow = {
  profile_id: string;
  display_name: string | null;
  avatar_url: string | null;
  avatar_id?: string | null;
  /** Optional: reputation rating out of 5 if the RPC provides it. */
  sportsmanship?: number | null;
  /** Optional 24h status if the RPC provides it. */
  status_body?: string | null;
  status_expires_at?: string | null;
  lat: number;
  lng: number;
  distance_km: number;
};

/** Row from `get_similar_athletes` RPC — opted-in nearby athletes ranked by shared sports + availability. */
export type SimilarAthleteRow = {
  profile_id: string;
  display_name: string | null;
  avatar_url: string | null;
  avatar_id?: string | null;
  sportsmanship?: number | null;
  shared_sports: string[];
  availability: string | null;
  distance_km: number;
  final_score: number;
};

/** Public-safe row from `search_profiles` RPC (no lat/lng). */
export type ProfileSearchRow = {
  profile_id: string;
  display_name: string | null;
  avatar_url: string | null;
  handle: string | null;
  city: string | null;
  favorite_sport: string | null;
  distance_km: number | null;
  rank_score: number | null;
};

export type UserStatsRow = {
  user_id: string;
  games_played_total: number;
  games_played_by_sport: Record<string, number>;
  current_streak_days: number;
  longest_streak_days: number;
  xp: number;
  level: number;
  last_game_date: string | null;
  updated_at: string;
};

export type BadgeRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  criteria: Record<string, unknown> | null;
};

export type UserBadgeRow = {
  id: string;
  user_id: string;
  badge_id: string;
  awarded_at: string;
};

export type NotificationRow = {
  id: string;
  user_id: string;
  type: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
};

export type GameParticipantRow = {
  id: string;
  game_id: string;
  user_id: string;
  role: "host" | "player";
  joined_at: string;
  confirmed_result: boolean;
};

export type OsmSportsVenueRow = {
  id: string;
  lat: number;
  lng: number;
  name: string | null;
  sport: string | null;
  leisure: string | null;
  osm_type: string;
  osm_id: number;
  imported_at: string;
  surface: string | null;
  lit: string | null;
  access: string | null;
  opening_hours: string | null;
  website: string | null;
  operator: string | null;
  wikidata: string | null;
  hero_image_url: string | null;
  wikidata_label: string | null;
  wikidata_description: string | null;
  enriched_at: string | null;
  google_place_id: string | null;
  google_photo_name: string | null;
  photo_attributions: string[] | null;
  enrichment_source: string | null;
  /**
   * The cached Google Places payload.
   *
   * `OSM_VENUE_DETAIL_SELECT` has always asked for this column and the row type
   * has never had a field for it, so every venue card threw it away and then
   * paid `/api/venue-enrich` — a billed Places call — to fetch the same thing
   * again, and only once the old Details view was opened. Shaped like
   * `VenueGoogleDetails` in api.ts; typed loosely here because supabase.ts is
   * the leaf module and must not import from the API layer.
   */
  google_details: Record<string, unknown> | null;
  enrichment_version: number | null;
  /** Long-tail OSM tags (amenities, capacity, contact, address). Absent key = unknown. */
  tags: VenueTagBag | null;
};

/** Address fragments, folded out of the flat `addr:*` OSM keys at import. */
export type VenueAddress = {
  housenumber?: string;
  street?: string;
  city?: string;
  state?: string;
  postcode?: string;
};

/**
 * Mirror of OsmVenueTagBag in server/lib/osmVenueTags.ts.
 *
 * Values are raw OSM strings ("yes" / "no" / "customers" / "wlan" / …). A key that is
 * absent means the tag was never mapped — which is not the same as "this venue has none".
 */
export type VenueTagBag = {
  hoops?: string;
  lanes?: string;
  capacity?: string;
  fee?: string;
  covered?: string;
  wheelchair?: string;
  phone?: string;
  description?: string;
  image?: string;
  wikimedia_commons?: string;
  wikipedia?: string;
  addr?: VenueAddress;
  toilets?: string;
  drinking_water?: string;
  shower?: string;
  changing_room?: string;
  internet_access?: string;
  parking?: string;
  bench?: string;
};
