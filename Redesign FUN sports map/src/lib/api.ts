/// <reference types="vite/client" />

/**
 * Central API layer for Supabase: games, profiles, stats, notifications, complete-game.
 * Use these from components/hooks instead of calling supabase directly for consistency.
 */

import { supabase } from "./supabase";
import { fetchVenueOverrides } from "./venueEdits";
import { applyVenueOverrides } from "./venueEditFields";
import { isMissingRpc } from "./rpcErrors";
import { retryTransient } from "./retryTransient";
import { isGuestSession, pickReadRpc } from "./guestRpc";
import { subscribeWithRetry } from "./realtimeRetry";
import { parseAthleteProfile, type AthleteProfilePayload } from "./athleteProfile";
import { parseGender, type Gender } from "./gamePreferenceOptions";
import { FALLBACK_SIGNUP_RULES, type AgeTier, type SignupRules } from "./ageRules";
import type { AcceptedDocument } from "./legal";
import { searchPeople } from "./searchPeople";
import type { LocationVisibilityMode } from "./locationVisibility";
import type {
  GameRow,
  GameVisibility,
  MapNoteCommentRow,
  MapNoteRow,
  MapNoteVisibility,
  ProfileNearbyRow,
  ProfileSearchRow,
  SimilarAthleteRow,
  UserStatsRow,
  BadgeRow,
  UserBadgeRow,
  NotificationRow,
  StatusCommentRow,
  FeedMediaPostRow,
  OsmSportsVenueRow,
} from "./supabase";
import type { VenueSelection } from "../app/components/mapboxMapTypes";
import { venueSelectionFromDbRow } from "../app/lib/venueSelection";
import { OSM_VENUE_DETAIL_SELECT } from "./osmVenueColumns";
import { cachedAsync, cacheClear, cacheInvalidate } from "./requestCache";
import { getAuthUserDeduped, getAuthUserIdCached } from "./authDedup";

const DEFAULT_RADIUS_KM = 15;
const DEFAULT_PROFILES_LIMIT = 50;

const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim() || undefined;

const MAP_NOTES_MIGRATION =
  "supabase/migrations/20260501130000_map_notes_and_unified_feed.sql";

/**
 * The feed's lists come from a short-lived cache (`feedQueries.ts`, every key under
 * `feed:`), so a game you just joined would otherwise still say "Join" for up to
 * its TTL. Writes that change what the feed shows call this: the cached copies stay
 * on screen, and the next read asks the server again. Called whether or not the
 * write succeeded, since a needless refetch costs less than a wrong button.
 */
function expireFeed() {
  cacheInvalidate("feed:");
}

async function reverseGeocodeLocationLabel(lat: number, lng: number): Promise<string | null> {
  if (!MAPBOX_TOKEN) return null;
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json`);
  url.searchParams.set("access_token", MAPBOX_TOKEN);
  url.searchParams.set("types", "poi,place,locality,neighborhood");
  url.searchParams.set("limit", "1");

  try {
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const data = await res.json();
    const feature = data.features?.[0];
    if (!feature) return null;
    const main = feature.text as string | undefined;
    const place = feature.context?.find((c: { id?: string }) =>
      typeof c.id === "string" && (c.id.startsWith("place.") || c.id.startsWith("locality.") || c.id.startsWith("region."))
    );
    if (main && place?.text) return `${main}, ${place.text}`;
    return main ?? null;
  } catch {
    return null;
  }
}

/**
 * True only when the Map Notes RPCs are genuinely absent (pre-migration DB).
 * Permission failures (42501) are real errors and must NOT match — the old
 * name-substring version matched "permission denied for function get_notes_nearby"
 * and silently blanked the notes layer.
 */
function isMissingMapNotesRpc(err: { message?: string; code?: string; hint?: string | null } | null): boolean {
  if (!err) return false;
  return isMissingRpc(err);
}

export async function createMapNote(params: {
  lat: number;
  lng: number;
  body: string;
  visibility: MapNoteVisibility;
  placeName?: string | null;
  /** 3, 24 or 72 — how long it stays up. The server defaults to 24. */
  lifetimeHours?: number;
  /** The venue it's posted at; the server keeps it only if the note is within 250 m. */
  venueId?: string | null;
  /** Whether, once ended, a public note at a venue may appear in its recent history. */
  keepInHistory?: boolean;
}): Promise<{ data: MapNoteRow | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const trimmed = params.body.trim();
  if (!trimmed) return { data: null, error: new Error("Note is empty") };
  const { data, error } = await supabase.rpc("create_map_note", {
    p_lat: params.lat,
    p_lng: params.lng,
    p_body: trimmed.slice(0, 2000),
    p_visibility: params.visibility,
    p_place_name: params.placeName?.trim() ? params.placeName.trim() : null,
    p_lifetime_hours: params.lifetimeHours ?? 24,
    p_venue_id: params.venueId ?? null,
    p_keep_in_history: params.keepInHistory ?? true,
  });
  expireFeed();
  if (error && isMissingMapNotesRpc(error)) {
    return {
      data: null,
      error: new Error(
        `Map Notes are not deployed yet. Run ${MAP_NOTES_MIGRATION} in the Supabase SQL Editor, then NOTIFY pgrst, 'reload schema'.`
      ),
    };
  }
  return { data: (data as MapNoteRow) ?? null, error: error ? new Error(error.message) : null };
}

export async function fetchNotesNearby(params: {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
}): Promise<{ data: MapNoteRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  // Guests read the anonymised wrapper: public notes only, no author.
  const fn = await pickReadRpc("get_notes_nearby", "get_guest_notes_nearby");
  // Retried for the same reason as the map's game reads: a 5xx from the API layer is not an
  // answer about which notes are nearby.
  const { data, error } = await retryTransient(() =>
    supabase!.rpc(fn, {
      p_lat: params.lat,
      p_lng: params.lng,
      p_radius_km: params.radiusKm ?? 10,
      p_limit: params.limit ?? 50,
    }),
  );
  if (error && isMissingMapNotesRpc(error)) {
    return { data: [], error: null };
  }
  return { data: (data as MapNoteRow[]) ?? [], error: error ? new Error(error.message) : null };
}

/** One page of a note thread. Matches the chat's page size. */
export const NOTE_COMMENT_PAGE_SIZE = 50;

export async function fetchNoteComments(
  noteId: string,
  opts?: { before?: string; limit?: number },
): Promise<{ data: MapNoteCommentRow[]; error: Error | null; hasMore: boolean }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured"), hasMore: false };
  const limit = opts?.limit ?? NOTE_COMMENT_PAGE_SIZE;
  // Prefer the richer RPC (like counts, author, paging). Fall back to the legacy
  // `get_note_comments` if the new function isn't deployed yet — that one takes
  // no cursor, so the fallback is simply the whole thread with no author.
  const withLikes = await supabase.rpc("get_note_comments_with_likes", {
    p_note_id: noteId,
    // One extra row, so "is there more?" needs no second round trip.
    p_limit: limit + 1,
    ...(opts?.before ? { p_before: opts.before } : {}),
  });
  if (!withLikes.error) {
    const rows = (withLikes.data as MapNoteCommentRow[]) ?? [];
    const hasMore = rows.length > limit;
    // The extra row is the oldest, because the page comes back in reading order.
    return { data: hasMore ? rows.slice(rows.length - limit) : rows, error: null, hasMore };
  }
  if (!isMissingMapNotesRpc(withLikes.error)) {
    return { data: [], error: new Error(withLikes.error.message), hasMore: false };
  }
  const { data, error } = await supabase.rpc("get_note_comments", { p_note_id: noteId });
  if (error && isMissingMapNotesRpc(error)) {
    return { data: [], error: null, hasMore: false };
  }
  return {
    data: (data as MapNoteCommentRow[]) ?? [],
    error: error ? new Error(error.message) : null,
    hasMore: false,
  };
}

export async function addNoteComment(params: {
  noteId: string;
  body: string;
  /** Lets the pending bubble be matched to its row, and makes retry idempotent. */
  clientId?: string;
}): Promise<{ data: MapNoteCommentRow | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const trimmed = params.body.trim();
  if (!trimmed) return { data: null, error: new Error("Comment is empty") };
  const { data, error } = await supabase.rpc("add_note_comment", {
    p_note_id: params.noteId,
    p_body: trimmed.slice(0, 2000),
    ...(params.clientId ? { p_client_id: params.clientId } : {}),
  });
  if (error && isMissingMapNotesRpc(error)) {
    return {
      data: null,
      error: new Error(
        `Map Notes comments are not deployed yet. Run ${MAP_NOTES_MIGRATION} in the Supabase SQL Editor, then NOTIFY pgrst, 'reload schema'.`
      ),
    };
  }
  if (error && /note_not_found/.test(error.message)) {
    // One answer for "ended", "removed" and "not yours to see" — the RPC won't say which.
    return { data: null, error: new Error("This note has ended or was removed, so it can't take replies.") };
  }
  return { data: (data as MapNoteCommentRow) ?? null, error: error ? new Error(error.message) : null };
}

// The post-game loop (did it happen / rate / run it back) lives in `./postGame.ts`.
export {
  fetchGameOutcomeSummary,
  reportGameOutcome,
  fetchRateableTeammates,
  rateTeammate,
  fetchRematchPoll,
  createRematchPoll,
  voteRematchPoll,
  closeRematchPoll,
} from "./postGame";
export type {
  GameOutcome,
  GameOutcomeSummary,
  RateableTeammate,
  RematchPoll,
} from "./postGame";

// Saved venues live in `./savedVenues.ts`.
export { toggleSavedVenue, fetchMySavedVenues, fetchSavedVenueIds } from "./savedVenues";
export {
  fetchMyVenueEditReports,
  getVenueSuggestions,
  reportVenueEdit,
  suggestVenueEdit,
  withdrawVenueEdit,
} from "./venueEdits";

// The shop lives in `./shop/`: catalog reads, wishlist and bag, and the checkout routes.
export * from "./shop/shopApi";
export * from "./shop/types";
export type { SavedVenueRow } from "./savedVenues";

// Statuses live in `./status.ts`. Re-exported so components reach them through
// the centralized layer, per the rule in CLAUDE.md. (Profile and PublicProfile
// still import that module directly — worth moving when they are next touched.)
export { upsertMyStatus, getRecentStatuses, getLatestStatus } from "./status";
export type { StatusRow } from "./status";

// The public conversation on a game lives in `./gameSocial.ts` — same reason as
// the re-exports below: components import data helpers from here only.
export {
  fetchGameComments,
  addGameComment,
  deleteGameComment,
  toggleGameCommentLike,
  toggleGameLike,
  fetchGameSocialCounts,
} from "./gameSocial";
export type { GameCommentRow, GameSocialCounts } from "./gameSocial";

// Map-notes inbox + realtime live in `./mapNotes.ts`. Re-export here so the
// rest of the app keeps importing data helpers from the centralized API layer.
export {
  fetchMyNoteInbox,
  fetchMyPastNotes,
  fetchNoteById,
  fetchVenueNoteHistory,
  setMapNoteExpiry,
  setMapNoteHistory,
  subscribeNoteComments,
} from "./mapNotes";

// Venue reviews / comments / photos live in `./venueSocial.ts`. Same reason:
// components import data helpers from the centralized API layer only.
export {
  fetchVenueReviews,
  upsertVenueReview,
  deleteVenueReview,
  fetchVenueComments,
  addVenueComment,
  deleteVenueComment,
  toggleVenueCommentLike,
  fetchVenuePhotos,
  uploadVenuePhoto,
  deleteVenuePhoto,
  reportVenuePhoto,
  venueStorageSlug,
} from "./venueSocial";
export type {
  VenueReviewRow,
  VenueReviewSummary,
  VenueCommentRow,
  VenuePhotoRow,
  VenuePhotoReportReason,
} from "./venueSocial";

let missingUnifiedFeedUntilMs = 0;

/**
 * What `get_feed_page` adds to a row: who posted it, and whether you saved it. Absent on rows
 * from the older reads (`get_unified_feed`, `get_live_nearby`), which is why they are optional.
 */
export type UnifiedFeedExtras = {
  author_name?: string | null;
  author_avatar_url?: string | null;
  saved_by_me?: boolean;
};

export type UnifiedFeedItem = UnifiedFeedItemBase & UnifiedFeedExtras;

type UnifiedFeedItemBase =
  | {
      kind: "note";
      id: string;
      created_at: string;
      lat: number;
      lng: number;
      body: string;
      visibility: MapNoteVisibility;
      comment_count: number;
      created_by: string | null;
      like_count: number;
      liked_by_me: boolean;
    }
  | {
      kind: "game";
      id: string;
      created_at: string;
      lat: number;
      lng: number;
      title: string | null;
      body: string | null;
      sport: string | null;
      visibility: GameVisibility;
      comment_count: number;
      created_by: string | null;
      like_count: number;
      liked_by_me: boolean;
      /**
       * Everything a joinable card renders, from `unified_feed_games_v2`.
       *
       * One jsonb column rather than nine on the union, because notes and
       * statuses would carry eight nulls each and because it keeps "this is
       * about a game" legible. Null when the RPC predates that migration, which
       * is exactly the case the feed card falls back for.
       */
      game: FeedGameMeta | null;
    }
  | {
      kind: "status";
      id: string;
      created_at: string;
      body: string;
      lat: number | null;
      lng: number | null;
      title: string | null;
      sport: string | null;
      visibility: string | null;
      comment_count: number;
      created_by: string | null;
      like_count: number;
      liked_by_me: boolean;
    };

/** The `game` object on a unified-feed game row. */
export type FeedGameMeta = {
  starts_at: string | null;
  ends_at: string | null;
  ended_at: string | null;
  live_started_at: string | null;
  duration_minutes: number | null;
  status: "open" | "full" | "live" | "completed" | "cancelled" | null;
  location_label: string | null;
  spots_needed: number | null;
  participant_count: number | null;
  substitute_count: number | null;
  spots_remaining: number | null;
  distance_km: number | null;
  requirements: Record<string, unknown> | null;
  joined_by_me: boolean | null;
};

/**
 * A feed game row as the `GameRow` the rest of the app reasons with.
 *
 * `gameViewerRole`, `GameActionBar` and every `mapGameTimer` predicate take a
 * `GameRow`; the feed has the same facts in a different shape. Converting once
 * here is what lets a feed card offer the identical Join/Start/End behaviour as
 * the map popup, rather than a second implementation of the same rules.
 */
export function feedItemToGameRow(
  item: Extract<UnifiedFeedItem, { kind: "game" }>,
): GameRow {
  const g = item.game;
  const participants = g?.participant_count ?? 0;
  const remaining = g?.spots_remaining ?? 0;
  return {
    id: item.id,
    title: item.title?.trim() || "Pickup game",
    sport: item.sport ?? "",
    spots_needed: g?.spots_needed ?? participants + remaining,
    participant_count: participants,
    substitute_count: g?.substitute_count ?? 0,
    spots_remaining: remaining,
    starts_at: g?.starts_at ?? null,
    created_by: item.created_by,
    created_at: item.created_at,
    status: g?.status ?? undefined,
    live_started_at: g?.live_started_at ?? null,
    ended_at: g?.ended_at ?? null,
    duration_minutes: g?.duration_minutes ?? null,
    ends_at: g?.ends_at ?? null,
    visibility: item.visibility,
    location_label: g?.location_label ?? null,
    description: item.body,
    requirements: g?.requirements ?? null,
    distance_km: g?.distance_km ?? 0,
    lat: item.lat,
    lng: item.lng,
  };
}

/** Games + map notes within a tight radius (default 25 km) for Discovery “Live”. */
export type LiveFeedItem = Extract<UnifiedFeedItem, { kind: "game" | "note" }>;

export async function fetchLiveNearby(params: {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
}): Promise<{ data: LiveFeedItem[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_live_nearby", {
    p_lat: params.lat,
    p_lng: params.lng,
    p_radius_km: params.radiusKm ?? 25,
    p_limit: params.limit ?? 40,
  });
  if (error && isMissingMapNotesRpc(error)) {
    return { data: [], error: null };
  }
  return { data: (data as LiveFeedItem[]) ?? [], error: error ? new Error(error.message) : null };
}

/** Function absent or argument names changed — never permission failures. */
function isRpcSignatureMismatch(err: { message?: string; code?: string; hint?: string | null } | null): boolean {
  if (!err) return false;
  return isMissingRpc(err);
}

export async function fetchUnifiedFeed(params: {
  lat: number;
  lng: number;
  /** Radius (km) for map games + notes. Statuses ignore geo. Default 120. */
  mapRadiusKm?: number;
  limit?: number;
}): Promise<{ data: UnifiedFeedItem[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  // Avoid spamming the network if PostgREST briefly can't see the function yet (schema cache / grants).
  // We retry after a short cool-down.
  if (missingUnifiedFeedUntilMs > Date.now()) return { data: [], error: null };

  const lat = params.lat;
  const lng = params.lng;
  const rkm = params.mapRadiusKm ?? 120;
  const lim = params.limit ?? 80;

  // `20260505170000_unified_feed_exclude_past_games.sql` renames the radius arg to `p_map_radius_km`.
  // Older DBs still use `p_radius_km` (`20260501130000_map_notes_and_unified_feed.sql`). Wrong name → PostgREST 404.
  let res = await supabase.rpc("get_unified_feed", {
    p_lat: lat,
    p_lng: lng,
    p_map_radius_km: rkm,
    p_limit: lim,
  });
  if (res.error && isRpcSignatureMismatch(res.error)) {
    res = await supabase.rpc("get_unified_feed", {
      p_lat: lat,
      p_lng: lng,
      p_radius_km: rkm,
      p_limit: lim,
    });
  }

  const { data, error } = res;
  if (error && isMissingMapNotesRpc(error)) {
    missingUnifiedFeedUntilMs = Date.now() + 30_000;
    return { data: [], error: null };
  }
  return { data: (data as UnifiedFeedItem[]) ?? [], error: error ? new Error(error.message) : null };
}

export async function deleteMapNote(noteId: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.from("map_notes").delete().eq("id", noteId);
  expireFeed();
  return { error: error ? new Error(error.message) : null };
}

export async function deleteMyStatus(statusId: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("delete_my_status", { p_status_id: statusId });
  expireFeed();
  return { error: error ? new Error(error.message) : null };
}

export async function toggleMapNoteLike(noteId: string): Promise<{ liked: boolean; error: Error | null }> {
  if (!supabase) return { liked: false, error: new Error("Supabase not configured") };
  const { data: userRes } = await supabase.auth.getUser();
  const uid = userRes.user?.id;
  if (!uid) return { liked: false, error: new Error("Sign in to like notes.") };
  const { data: removed, error: delErr } = await supabase
    .from("map_note_likes")
    .delete()
    .eq("note_id", noteId)
    .eq("user_id", uid)
    .select("note_id");
  if (delErr) return { liked: false, error: new Error(delErr.message) };
  if (removed && removed.length > 0) return { liked: false, error: null };
  const { error: insErr } = await supabase.from("map_note_likes").insert({ note_id: noteId, user_id: uid });
  if (insErr) return { liked: false, error: new Error(insErr.message) };
  return { liked: true, error: null };
}

export async function toggleNoteCommentLike(commentId: string): Promise<{ liked: boolean; error: Error | null }> {
  if (!supabase) return { liked: false, error: new Error("Supabase not configured") };
  const { data: userRes } = await supabase.auth.getUser();
  const uid = userRes.user?.id;
  if (!uid) return { liked: false, error: new Error("Sign in to like comments.") };
  const { data: removed, error: delErr } = await supabase
    .from("map_note_comment_likes")
    .delete()
    .eq("comment_id", commentId)
    .eq("user_id", uid)
    .select("comment_id");
  if (delErr) return { liked: false, error: new Error(delErr.message) };
  if (removed && removed.length > 0) return { liked: false, error: null };
  const { error: insErr } = await supabase
    .from("map_note_comment_likes")
    .insert({ comment_id: commentId, user_id: uid });
  if (insErr) return { liked: false, error: new Error(insErr.message) };
  return { liked: true, error: null };
}

export async function toggleStatusLike(statusId: string): Promise<{ liked: boolean; error: Error | null }> {
  if (!supabase) return { liked: false, error: new Error("Supabase not configured") };
  const { data: userRes } = await supabase.auth.getUser();
  const uid = userRes.user?.id;
  if (!uid) return { liked: false, error: new Error("Sign in to like statuses.") };
  const { data: removed, error: delErr } = await supabase
    .from("status_likes")
    .delete()
    .eq("status_id", statusId)
    .eq("user_id", uid)
    .select("status_id");
  if (delErr) return { liked: false, error: new Error(delErr.message) };
  if (removed && removed.length > 0) return { liked: false, error: null };
  const { error: insErr } = await supabase.from("status_likes").insert({ status_id: statusId, user_id: uid });
  if (insErr) return { liked: false, error: new Error(insErr.message) };
  return { liked: true, error: null };
}

export async function fetchStatusComments(statusId: string): Promise<{ data: StatusCommentRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_status_comments", { p_status_id: statusId });
  return { data: (data as StatusCommentRow[]) ?? [], error: error ? new Error(error.message) : null };
}

export async function addStatusComment(params: {
  statusId: string;
  body: string;
}): Promise<{ data: StatusCommentRow | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const trimmed = params.body.trim();
  if (!trimmed) return { data: null, error: new Error("Comment is empty") };
  const { data, error } = await supabase.rpc("add_status_comment", {
    p_status_id: params.statusId,
    p_body: trimmed.slice(0, 2000),
  });
  return { data: (data as StatusCommentRow) ?? null, error: error ? new Error(error.message) : null };
}

/** Recent image/video posts for the feed (empty until clients upload). */
export async function fetchRecentFeedMediaPosts(limit = 12): Promise<{ data: FeedMediaPostRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase
    .from("feed_media_posts")
    .select("id, user_id, body, storage_path, created_at, visibility")
    .order("created_at", { ascending: false })
    .limit(limit);
  return { data: (data as FeedMediaPostRow[]) ?? [], error: error ? new Error(error.message) : null };
}

/** Public URL for a row in `feed_media_posts.storage_path` (avatars bucket). */
export function feedMediaPublicUrl(storagePath: string): string | null {
  if (!supabase) return null;
  const p = storagePath?.trim();
  if (!p) return null;
  const { data } = supabase.storage.from("avatars").getPublicUrl(p);
  return data.publicUrl ?? null;
}

export function feedMediaVariantFromPath(storagePath: string): "post" | "reel" {
  const p = storagePath.toLowerCase();
  if (p.includes("/reels/") || p.includes("feed/reels")) return "reel";
  return "post";
}

export function feedMediaLooksVideo(storagePath: string, publicUrl: string | null): boolean {
  const blob = `${storagePath} ${publicUrl ?? ""}`.toLowerCase();
  return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(blob);
}

/**
 * Recent photo/reel posts for the feed streams.
 *
 * - `scope: "public"` (Explore) → only `visibility === "public"` posts from non-private authors.
 * - `scope: "personal"` (Feed)  → whatever the viewer is allowed to see (public + squad + own),
 *   trusting the row-level security policy on `feed_media_posts`. Rows are enriched with
 *   `authorIsPrivate` so callers can derive the public subset without a second query.
 *
 * The viewer always sees their own uploads.
 */
export async function fetchFeedMediaPosts(params: {
  limit?: number;
  viewerUserId?: string | null;
  scope?: "public" | "personal";
}): Promise<{ data: FeedMediaPostRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const scope = params.scope ?? "public";
  const cap = Math.min(Math.max(1, params.limit ?? 24), 80);
  const { data: rows, error } = await supabase
    .from("feed_media_posts")
    .select("id, user_id, body, storage_path, created_at, visibility")
    .order("created_at", { ascending: false })
    .limit(cap * 3);

  if (error) return { data: [], error: new Error(error.message) };
  const list = (rows as FeedMediaPostRow[]) ?? [];
  if (!list.length) return { data: [], error: null };

  const userIds = [...new Set(list.map((r) => r.user_id))];
  const { data: profiles, error: profErr } = await supabase
    .from("profiles")
    .select("id, athlete_profile, avatar_url, display_name")
    .in("id", userIds);

  if (profErr || !profiles?.length) {
    return { data: list.slice(0, cap), error: null };
  }

  const viewer = params.viewerUserId?.trim() ?? null;
  const privateByUser = new Map<string, boolean>();
  const authorByUser = new Map<string, { name: string | null; avatarUrl: string | null }>();
  for (const row of profiles as {
    id: string;
    athlete_profile?: unknown;
    avatar_url?: string | null;
    display_name?: string | null;
  }[]) {
    privateByUser.set(row.id, Boolean(parseAthleteProfile(row.athlete_profile).is_private));
    authorByUser.set(row.id, { name: row.display_name ?? null, avatarUrl: row.avatar_url ?? null });
  }

  const filtered = list
    .filter((r) => {
      const isOwn = viewer != null && r.user_id === viewer;
      if (scope === "public") {
        // Explore: strictly public content from non-private authors (own public posts included).
        return r.visibility === "public" && (isOwn || !privateByUser.get(r.user_id));
      }
      // Personal (Feed): trust RLS — it already scopes to public + squad + own.
      return true;
    })
    .map((r) => ({
      ...r,
      authorName: authorByUser.get(r.user_id)?.name ?? null,
      authorAvatarUrl: authorByUser.get(r.user_id)?.avatarUrl ?? null,
      authorIsPrivate: Boolean(privateByUser.get(r.user_id)),
    }));

  return { data: filtered.slice(0, cap), error: null };
}

/** Who posted something: a name and a picture, for the feed's author rows. */
export type ProfileSummary = { id: string; name: string | null; avatarUrl: string | null };

/**
 * Names and pictures for a batch of profiles, in one read.
 *
 * `get_unified_feed` returns `created_by` and nothing else about the author, so the feed asks
 * for the people on screen together — the same lookup `fetchFeedMediaPosts` does for photos,
 * and readable for the same reason: the feed is for members, and profiles are `to
 * authenticated`. Capped so a long scroll never turns into one enormous `in (...)`.
 */
export async function fetchProfileSummaries(ids: string[]): Promise<{ data: ProfileSummary[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 200);
  if (unique.length === 0) return { data: [], error: null };
  const { data, error } = await supabase.from("profiles").select("id, display_name, avatar_url").in("id", unique);
  if (error) return { data: [], error: new Error(error.message) };
  const rows = (data ?? []) as { id: string; display_name?: string | null; avatar_url?: string | null }[];
  return {
    data: rows.map((r) => ({ id: r.id, name: r.display_name ?? null, avatarUrl: r.avatar_url ?? null })),
    error: null,
  };
}

/** @deprecated Use `fetchFeedMediaPosts({ scope: "public" })`. Thin wrapper for existing callers. */
export function fetchPublicFeedMediaPosts(params: {
  limit?: number;
  viewerUserId?: string | null;
}): Promise<{ data: FeedMediaPostRow[]; error: Error | null }> {
  return fetchFeedMediaPosts({ ...params, scope: "public" });
}

/** Single chronological stream: unified RPC rows + media posts (the feed's For you). */
export type GlobalNetworkItem =
  | { type: "unified"; item: UnifiedFeedItem }
  | { type: "media"; item: FeedMediaPostRow; variant: "post" | "reel" };

export function mergeGlobalNetworkChronological(
  unified: UnifiedFeedItem[],
  media: FeedMediaPostRow[]
): GlobalNetworkItem[] {
  const merged: GlobalNetworkItem[] = [
    ...unified.map((item) => ({ type: "unified" as const, item })),
    ...media.map((item) => ({
      type: "media" as const,
      item,
      variant: feedMediaVariantFromPath(item.storage_path),
    })),
  ];
  merged.sort((a, b) => {
    const ta = new Date(a.type === "unified" ? a.item.created_at : a.item.created_at).getTime();
    const tb = new Date(b.type === "unified" ? b.item.created_at : b.item.created_at).getTime();
    return tb - ta;
  });
  return merged;
}

// —— The paged feed (`get_feed_page`) ——

export type FeedScope = "for_you" | "following" | "notes";

/** Where the next page starts: the last row's created_at and id. */
export type FeedCursor = { before: string; beforeId: string };

/** One page of posts, ready for the feed's cards, and where the next one starts (null: the end). */
export type FeedPage = { items: GlobalNetworkItem[]; cursor: FeedCursor | null };

type FeedPageRow = {
  kind: "note" | "game" | "status" | "media";
  id: string;
  created_at: string;
  lat: number | null;
  lng: number | null;
  title: string | null;
  body: string | null;
  sport: string | null;
  visibility: string | null;
  comment_count: number;
  created_by: string | null;
  like_count: number;
  liked_by_me: boolean;
  game: FeedGameMeta | null;
  storage_path: string | null;
  author_name: string | null;
  author_avatar_url: string | null;
  saved_by_me: boolean;
  /** Notes only. */
  expires_at?: string | null;
};

/** A `get_feed_page` row as the item its card already renders. */
export function feedPageRowToItem(row: FeedPageRow): GlobalNetworkItem {
  if (row.kind === "media") {
    const item: FeedMediaPostRow = {
      id: row.id,
      user_id: row.created_by ?? "",
      body: row.body,
      storage_path: row.storage_path ?? "",
      created_at: row.created_at,
      visibility: (row.visibility as FeedMediaPostRow["visibility"]) ?? "public",
      authorName: row.author_name,
      authorAvatarUrl: row.author_avatar_url,
      engagement: { likeCount: row.like_count, commentCount: row.comment_count, likedByMe: row.liked_by_me },
      savedByMe: row.saved_by_me,
    };
    return { type: "media", item, variant: feedMediaVariantFromPath(item.storage_path) };
  }
  return { type: "unified", item: row as unknown as UnifiedFeedItem };
}

/** The next page starts after the last row — unless this page came up short, which is the end. */
export function feedPageCursor(rows: readonly { created_at: string; id: string }[], limit: number): FeedCursor | null {
  if (rows.length < limit || rows.length === 0) return null;
  const last = rows[rows.length - 1]!;
  return { before: last.created_at, beforeId: last.id };
}

/**
 * One page of the feed: notes, games, statuses and photos, newest first, with authors, counts
 * and your saves on every row (see `20261213110000_get_feed_page.sql`).
 *
 * Until that migration is live, the older reads answer instead — the first page only, with
 * authors looked up separately — so the client can ship before or after the function.
 */
export async function fetchFeedPage(params: {
  lat: number;
  lng: number;
  scope: FeedScope;
  cursor?: FeedCursor | null;
  limit?: number;
}): Promise<{ data: FeedPage; error: Error | null }> {
  const empty: FeedPage = { items: [], cursor: null };
  if (!supabase) return { data: empty, error: new Error("Supabase not configured") };
  const limit = params.limit ?? 20;
  const { data, error } = await retryTransient(() =>
    supabase!.rpc("get_feed_page", {
      p_lat: params.lat,
      p_lng: params.lng,
      p_scope: params.scope,
      p_before: params.cursor?.before ?? null,
      p_before_id: params.cursor?.beforeId ?? null,
      p_limit: limit,
    }),
  );
  if (error && isMissingRpc(error)) {
    if (params.cursor) return { data: empty, error: null };
    return legacyFeedPage(params.lat, params.lng, params.scope);
  }
  if (error) return { data: empty, error: new Error(error.message || "Couldn't load the feed.") };
  const rows = (data as FeedPageRow[] | null) ?? [];
  return { data: { items: rows.map(feedPageRowToItem), cursor: feedPageCursor(rows, limit) }, error: null };
}

/** The feed before `get_feed_page`: one window of the older reads, merged, with authors attached. */
async function legacyFeedPage(lat: number, lng: number, scope: FeedScope): Promise<{ data: FeedPage; error: Error | null }> {
  let items: GlobalNetworkItem[];
  if (scope === "notes") {
    const live = await fetchLiveNearby({ lat, lng });
    if (live.error) return { data: { items: [], cursor: null }, error: live.error };
    items = live.data.filter((it) => it.kind === "note").map((item) => ({ type: "unified" as const, item }));
  } else {
    const [unified, media] = await Promise.all([
      fetchUnifiedFeed({ lat, lng }),
      fetchFeedMediaPosts({ scope: "personal", limit: 28 }),
    ]);
    if (unified.error) return { data: { items: [], cursor: null }, error: unified.error };
    // A failed half is a failed page, never a smaller one: it would be cached as the feed.
    if (media.error) return { data: { items: [], cursor: null }, error: media.error };
    items = mergeGlobalNetworkChronological(unified.data, media.data);
    if (scope === "following") {
      const followed = await fetchMyFollowedIds();
      // An unknown follow list is not an empty one: filtering by it would empty the tab.
      if (followed.error) return { data: { items: [], cursor: null }, error: followed.error };
      items = items.filter((row) =>
        row.type === "media" ? followed.data.has(row.item.user_id) : row.item.created_by != null && followed.data.has(row.item.created_by),
      );
    }
  }
  const ids = [...new Set(items.flatMap((row) => (row.type === "unified" && row.item.created_by ? [row.item.created_by] : [])))];
  const { data: people } = await fetchProfileSummaries(ids);
  const byId = new Map(people.map((p) => [p.id, p]));
  for (const row of items) {
    if (row.type !== "unified" || !row.item.created_by) continue;
    const p = byId.get(row.item.created_by);
    row.item = { ...row.item, author_name: p?.name ?? null, author_avatar_url: p?.avatarUrl ?? null };
  }
  return { data: { items, cursor: null }, error: null };
}

// —— Saved posts and games (`feed_saves`) ——

/** Save or unsave a photo or a game. Resolves to whether it is saved now. */
export async function toggleFeedSave(kind: "media" | "game", id: string): Promise<{ saved: boolean | null; error: Error | null }> {
  if (!supabase) return { saved: null, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("toggle_feed_save", { p_kind: kind, p_id: id });
  // The feed's cached pages carry saved_by_me; the next read should ask again.
  expireFeed();
  if (error) {
    const missing = isMissingRpc(error);
    return { saved: null, error: new Error(missing ? "Saving posts isn't available yet." : error.message) };
  }
  return { saved: Boolean(data), error: null };
}

/**
 * Make a photo or a game saved, or not — the state asked for, whatever it was before.
 *
 * Unlike a toggle, sending it twice is harmless: a retry after a lost response, or a remove
 * of something another device already removed, can't flip it back. Before `set_feed_save` is
 * deployed this falls back to the toggle, toggling again if the first one went the wrong way.
 */
export async function setFeedSave(
  kind: "media" | "game",
  id: string,
  saved: boolean,
  /** The account that asked. The fallback's calls stop if someone else is signed in by then. */
  expectUserId?: string | null,
): Promise<{ saved: boolean | null; error: Error | null }> {
  if (!supabase) return { saved: null, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("set_feed_save", { p_kind: kind, p_id: id, p_saved: saved });
  if (!error) {
    expireFeed();
    return { saved: Boolean(data), error: null };
  }
  if (!isMissingRpc(error)) {
    expireFeed();
    return { saved: null, error: new Error(error.message) };
  }
  // Before `set_feed_save` is deployed: toggle, and toggle back if that went the wrong way —
  // each call only while the account that asked is still the one signed in.
  const switched = async () => expectUserId != null && (await getAuthUserIdCached()) !== expectUserId;
  const changed = { saved: null, error: new Error("You're signed in as someone else now.") };
  if (await switched()) return changed;
  const first = await toggleFeedSave(kind, id);
  if (first.error || first.saved === saved) return first;
  if (await switched()) return changed;
  return toggleFeedSave(kind, id);
}

export type SavedFeedItem = {
  item_kind: "media" | "game";
  item_id: string;
  saved_at: string;
  created_at: string;
  title: string | null;
  body: string | null;
  sport: string | null;
  storage_path: string | null;
  starts_at: string | null;
  location_label: string | null;
  created_by: string | null;
  author_name: string | null;
  author_avatar_url: string | null;
  /** A game's length. Absent before the read that carries it is deployed. */
  duration_minutes?: number | null;
};

/** Your saved photos and games, newest save first; pass the last saved_at for the next page. */
export async function fetchMySavedFeed(before: string | null, limit = 24): Promise<{ data: SavedFeedItem[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await retryTransient(() =>
    supabase!.rpc("get_my_saved_feed", { p_before: before, p_limit: limit }),
  );
  if (error) {
    if (isMissingRpc(error)) return { data: [], error: null };
    return { data: [], error: new Error(error.message || "Couldn't load your saved posts.") };
  }
  return { data: (data as SavedFeedItem[] | null) ?? [], error: null };
}

// —— Auth (email/password, OWASP-aligned) ——

const MIN_PASSWORD_LENGTH = 8;

export function validatePassword(password: string): { ok: boolean; message?: string } {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, message: "Password must include letters and numbers" };
  }
  return { ok: true };
}

/** What a person tells us before an account exists. See `_fun_apply_account_setup`. */
export type AccountDetails = {
  /** `YYYY-MM-DD` */
  birthdate: string;
  gender: Gender;
  /** ISO 3166-1 alpha-2 */
  country: string;
  /** The version of each document the form showed. */
  accepted: Record<AcceptedDocument, string>;
};

/**
 * The details travel as sign-up metadata. `handle_new_user` checks them at insert
 * (refusing the account outright if the rules say no), copies them into their own
 * tables and strips them from the metadata, so none of this rides in session tokens.
 */
export async function signUp(
  email: string,
  password: string,
  details: AccountDetails,
): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const validation = validatePassword(password);
  if (!validation.ok) return { error: new Error(validation.message) };
  const { error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: window.location.origin,
      data: {
        birthdate: details.birthdate,
        gender: details.gender,
        country: details.country,
        accepted: details.accepted,
      },
    },
  });
  return { error: error ? new Error(error.message) : null };
}

export async function getSignupRules(): Promise<SignupRules> {
  if (!supabase) return FALLBACK_SIGNUP_RULES;
  const { data, error } = await supabase.rpc("get_guest_signup_rules");
  if (error || !data || typeof data !== "object") return FALLBACK_SIGNUP_RULES;
  const raw = data as { default_min_age?: number; min_age_by_country?: Record<string, number>; teen_signups_open?: boolean };
  return {
    defaultMinAge: typeof raw.default_min_age === "number" ? raw.default_min_age : FALLBACK_SIGNUP_RULES.defaultMinAge,
    minAgeByCountry: raw.min_age_by_country ?? {},
    teenSignupsOpen: raw.teen_signups_open === true,
  };
}

/** The visitor's country from Vercel's IP lookup, to prefill the form. Null when unknown. */
export async function getIpCountry(): Promise<string | null> {
  try {
    const res = await fetch("/api/geo", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { success?: boolean; data?: { country?: string | null } };
    const code = body.data?.country ?? null;
    return typeof code === "string" && /^[A-Z]{2}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export type AccountStatus = {
  hasBirthdate: boolean;
  hasGender: boolean;
  missingDocuments: AcceptedDocument[];
  ageTier: AgeTier | null;
  teenSignupsOpen: boolean;
};

export function isAccountSetupComplete(status: AccountStatus): boolean {
  return status.hasBirthdate && status.hasGender && status.missingDocuments.length === 0;
}

export async function getMyAccountStatus(): Promise<{ status: AccountStatus | null; error: Error | null }> {
  if (!supabase) return { status: null, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_my_account_status");
  if (error) return { status: null, error: new Error(error.message) };
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        has_birthdate?: boolean;
        has_gender?: boolean;
        missing_documents?: string[] | null;
        age_tier?: string | null;
        teen_signups_open?: boolean;
      }
    | undefined;
  if (!row) return { status: null, error: new Error("No account status") };
  return {
    status: {
      hasBirthdate: row.has_birthdate === true,
      hasGender: row.has_gender === true,
      missingDocuments: (row.missing_documents ?? []) as AcceptedDocument[],
      ageTier: row.age_tier === "teen" || row.age_tier === "adult" ? row.age_tier : null,
      teenSignupsOpen: row.teen_signups_open === true,
    },
    error: null,
  };
}

/**
 * For accounts made before sign-up asked (or after a terms update). Birthdate and
 * country are set once; on a later call the server ignores them.
 */
export async function completeAccountSetup(details: {
  birthdate?: string | null;
  gender?: Gender | null;
  country?: string | null;
  accepted: Partial<Record<AcceptedDocument, string>>;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("complete_account_setup", {
    p_birthdate: details.birthdate ?? null,
    p_gender: details.gender ?? null,
    p_country: details.country ?? null,
    p_accepted: details.accepted,
  });
  return { error: error ? new Error(error.message) : null };
}

export async function signIn(email: string, password: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  return { error: error ? new Error(error.message) : null };
}

export async function signOut(): Promise<void> {
  if (supabase) await supabase.auth.signOut();
  // Keys carry the user id, so nobody else could read these, but a signed-out tab
  // has no reason to keep someone's feed and alerts in memory.
  cacheClear("feed:");
  cacheClear("notifications:");
  cacheClear("me:");
  cacheClear("profile:public:"); // carries your follow state
  cacheClear("shop:me:"); // your saved items and orders
}

export async function resetPassword(email: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  // Must NOT be /login — that route is PublicOnly and would bounce the recovery
  // session to "/" before the user can set a new password.
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  return { error: error ? new Error(error.message) : null };
}

/** Set a new password for the currently-authenticated (recovery) session. */
export async function updatePassword(password: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const validation = validatePassword(password);
  if (!validation.ok) return { error: new Error(validation.message) };
  const { error } = await supabase.auth.updateUser({ password });
  return { error: error ? new Error(error.message) : null };
}

export async function uploadAvatarImage(file: File): Promise<{ url: string | null; error: Error | null }> {
  if (!supabase) return { url: null, error: new Error("Supabase not configured") };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { url: null, error: new Error("Not signed in") };

  const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
  const path = `${user.id}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, {
    cacheControl: "3600",
    upsert: true,
    contentType: file.type || undefined,
  });
  if (uploadError) {
    const hint =
      uploadError.message?.toLowerCase().includes("row-level security") ||
      uploadError.message?.toLowerCase().includes("policy")
        ? " Run supabase/migrations/20250322000000_storage_avatars_bucket.sql in the SQL Editor (bucket + RLS)."
        : "";
    return { url: null, error: new Error(`${uploadError.message}${hint}`) };
  }

  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  return { url: data.publicUrl ?? null, error: null };
}

/** Images/videos for profile stories (same public bucket, `stories/` prefix). */
export async function uploadProfileStoryMedia(file: File): Promise<{ url: string | null; error: Error | null }> {
  if (!supabase) return { url: null, error: new Error("Supabase not configured") };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { url: null, error: new Error("Not signed in") };

  const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
  const path = `stories/${user.id}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });
  if (uploadError) return { url: null, error: new Error(uploadError.message) };

  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  return { url: data.publicUrl ?? null, error: null };
}

/** Profile post / reel media in the public `avatars` bucket (`feed/posts|reels/…`). */
export async function uploadProfileFeedMedia(
  file: File,
  folder: "posts" | "reels"
): Promise<{ url: string | null; path: string | null; error: Error | null }> {
  if (!supabase) return { url: null, path: null, error: new Error("Supabase not configured") };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { url: null, path: null, error: new Error("Not signed in") };

  const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
  const path = `feed/${folder}/${user.id}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });
  if (uploadError) return { url: null, path: null, error: new Error(uploadError.message) };

  const { data } = supabase.storage.from("avatars").getPublicUrl(path);
  return { url: data.publicUrl ?? null, path, error: null };
}

export type FeedPostVisibility = "public" | "squad" | "private";

/** Publish a media post/reel to the shared feed (`feed_media_posts`) with an audience. */
export async function createFeedMediaPost(params: {
  storagePath: string;
  body?: string | null;
  visibility?: FeedPostVisibility;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: new Error("Not signed in") };
  const { error } = await supabase.from("feed_media_posts").insert({
    user_id: user.id,
    storage_path: params.storagePath,
    body: params.body?.trim() || null,
    visibility: params.visibility ?? "public",
  });
  expireFeed();
  return { error: error ? new Error(error.message) : null };
}

// —— Games ——

export async function getGamesNearby(
  lat: number,
  lng: number,
  radiusKm: number = DEFAULT_RADIUS_KM
): Promise<{ data: GameRow[] | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_games_nearby", {
    lat,
    lng,
    radius_km: radiusKm,
  });
  return { data: (data as GameRow[]) ?? null, error: error ? new Error(error.message) : null };
}

/**
 * Games around a point, for a screen that has no map — the venue page.
 *
 * Unlike `getGamesNearby` this works signed out: the member/guest pair is chosen by
 * session in `pickReadRpc`, so a guest reads the wrapper that names no host (what, where,
 * when, how many — never who). Retried like the map's own read: a 5xx says nothing about
 * whether games exist here.
 */
export async function fetchGamesNearPoint(
  lat: number,
  lng: number,
  radiusKm: number
): Promise<{ data: GameRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const fn = await pickReadRpc("get_games_nearby", "get_guest_games_nearby");
  const { data, error } = await retryTransient(() =>
    supabase!.rpc(fn, { lat, lng, radius_km: radiusKm }),
  );
  return {
    data: (data as GameRow[] | null) ?? [],
    error: error ? new Error(error.message || "Couldn't load games nearby.") : null,
  };
}

/** A game from `get_suggested_games`: a `GameRow` plus why it was suggested. */
export type SuggestedGameRow = GameRow & {
  /** 0-1. Sport match 40%, time-to-start 25%, distance 20%, spots 10%, host trust 5%. */
  match_score: number;
  /** True when the sport is one of yours — what "In your sports" is allowed to claim. */
  sport_match: boolean;
  host_sportsmanship: number | null;
};

/**
 * Games near you, ranked for you.
 *
 * One scorer behind both the map's "For you" chip and Explore's shelf, so those
 * two surfaces cannot disagree about what is worth showing. Returns nothing for
 * a guest — a suggestion needs someone to suggest to — and nothing at all until
 * `20260927150000_suggested_games` is applied, which the callers treat as "no
 * suggestions" rather than as an error.
 */
export async function getSuggestedGames(params: {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
}): Promise<{ data: SuggestedGameRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_suggested_games", {
    p_lat: params.lat,
    p_lng: params.lng,
    p_radius_km: params.radiusKm ?? 25,
    p_limit: params.limit ?? 20,
  });
  if (error) {
    if (isMissingRpc(error)) return { data: [], error: null };
    return { data: [], error: new Error(error.message) };
  }
  return { data: (data as SuggestedGameRow[]) ?? [], error: null };
}

/** A game hosted at (or very near) a venue. The "played here" history. */
export type VenueGameRow = {
  id: string;
  title: string | null;
  sport: string | null;
  starts_at: string | null;
  ends_at: string | null;
  ended_at: string | null;
  status: string | null;
  spots_needed: number | null;
  participant_count: number;
  distance_m: number;
  is_past: boolean;
};

/**
 * What people have actually played at this place.
 *
 * OSM records what a venue is tagged as, not what happens there — a park tagged
 * `leisure=park` may have three hoops, a `pitch` may be locked every evening.
 * The games hosted at these coordinates are the only first-hand evidence.
 */
export async function getGamesAtVenue(params: {
  lat: number;
  lng: number;
  radiusM?: number;
  includeCompleted?: boolean;
  limit?: number;
}): Promise<{ data: VenueGameRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const guest = await isGuestSession();
  const { data, error } = guest
    ? await supabase.rpc("get_guest_games_at_venue", {
        p_lat: params.lat,
        p_lng: params.lng,
        p_radius_m: params.radiusM ?? 150,
        p_limit: params.limit ?? 30,
      })
    : await supabase.rpc("get_games_at_venue", {
        p_lat: params.lat,
        p_lng: params.lng,
        p_radius_m: params.radiusM ?? 150,
        p_include_completed: params.includeCompleted ?? true,
        p_limit: params.limit ?? 30,
      });
  if (error) {
    if (isMissingRpc(error)) return { data: [], error: null };
    return { data: [], error: new Error(error.message) };
  }
  return { data: (data as VenueGameRow[]) ?? [], error: null };
}

export async function createGame(params: {
  title: string;
  sport: string;
  lat: number;
  lng: number;
  spotsNeeded?: number;
  /** ISO date-time string for when the game starts (optional). */
  startsAt?: string | null;
  /** Short social-style blurb (optional). */
  description?: string | null;
  /** Structured preferences shown to players (optional). */
  requirements?: Record<string, unknown> | null;
  /** How long the game stays Live on the map (minutes, 15–480). Default 90. */
  durationMinutes?: number;
  /** Chat membership / map visibility rule. Default 'public'. */
  visibility?: GameVisibility;
  /** Optional override (e.g. selected venue name) — skips reverse-geocode. */
  locationLabel?: string | null;
}): Promise<{ gameId: string | null; error: Error | null }> {
  if (!supabase) return { gameId: null, error: new Error("Supabase not configured") };
  let locationLabel: string | null = params.locationLabel?.trim() || null;
  if (!locationLabel) {
    try {
      locationLabel = await reverseGeocodeLocationLabel(params.lat, params.lng);
    } catch {
      locationLabel = null;
    }
  }
  const rpcArgs: Record<string, unknown> = {
    p_title: params.title.trim() || "Pickup game",
    p_sport: params.sport,
    p_lat: params.lat,
    p_lng: params.lng,
    p_spots_needed: params.spotsNeeded ?? 2,
    p_starts_at: params.startsAt ?? null,
    p_location_label: locationLabel,
    p_description: params.description?.trim() ? params.description.trim() : null,
    p_requirements:
      params.requirements && Object.keys(params.requirements).length > 0 ? params.requirements : {},
    p_duration_minutes: clampDurationMinutes(params.durationMinutes ?? 90),
    p_visibility: normalizeVisibility(params.visibility),
  };

  let { data, error } = await supabase.rpc("create_game", rpcArgs);
  expireFeed();

  // If the deployed `create_game` predates the duration/visibility migration,
  // fall back to the legacy signature so creation still works. Surface a
  // friendly hint so the operator knows to apply the migration.
  if (error && isMissingDurationVisibilityArg(error)) {
    const legacy = await supabase.rpc("create_game", {
      p_title: rpcArgs.p_title,
      p_sport: rpcArgs.p_sport,
      p_lat: rpcArgs.p_lat,
      p_lng: rpcArgs.p_lng,
      p_spots_needed: rpcArgs.p_spots_needed,
      p_starts_at: rpcArgs.p_starts_at,
      p_location_label: rpcArgs.p_location_label,
      p_description: rpcArgs.p_description,
      p_requirements: rpcArgs.p_requirements,
    });
    data = legacy.data;
    error = legacy.error;
    if (!error) {
      console.warn(
        "[FUN] create_game: duration_minutes / visibility ignored. Apply supabase/migrations/20260501080000_game_duration_and_visibility.sql, then NOTIFY pgrst, 'reload schema'."
      );
    }
  }

  return { gameId: data as string | null, error: error ? new Error(error.message) : null };
}

/**
 * A name for a spot someone pressed and held — "Lincoln Park, Arlington" — to
 * prefill the create form's editable "Spot name", the way Google Maps labels a
 * dropped pin with its address. The same lookup `createGame` falls back to when
 * no name is given, so what the form shows is what the game would have got.
 */
export async function suggestLocationLabel(lat: number, lng: number): Promise<string | null> {
  return reverseGeocodeLocationLabel(lat, lng);
}

/**
 * How many games the signed-in member is hosting right now (open, full or live).
 * Null when the count could not be read: the create form then lets the server
 * decide rather than blocking on a check that failed.
 */
export async function getActiveHostedGamesCount(): Promise<number | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_active_hosted_games_count");
  if (error || typeof data !== "number") return null;
  return data;
}

export type NearbySimilarGame = { id: string; title: string; sport: string; starts_at: string };

/**
 * Games of the same sport near a spot around the same time — the "similar games
 * nearby" warning before a host posts a duplicate. An empty list when the check
 * itself fails: a warning is advice, and failing to give it must not block posting.
 */
export async function checkNearbySimilarGames(params: {
  sport: string;
  lat: number;
  lng: number;
  startsAt: string;
  radiusKm?: number;
}): Promise<NearbySimilarGame[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("check_nearby_similar_games", {
    p_sport: params.sport,
    p_lat: params.lat,
    p_lng: params.lng,
    p_starts_at: params.startsAt,
    p_radius_km: params.radiusKm ?? 5.0,
  });
  if (error || !Array.isArray(data)) return [];
  return data as NearbySimilarGame[];
}

/** What `update_game` raises, in words a host can act on. */
const UPDATE_GAME_ERRORS: Record<string, string> = {
  not_signed_in: "Sign in to edit your game.",
  not_host: "Only the host can edit this game.",
  game_not_found: "This game isn't on the map any more.",
  game_ended: "This game has finished, so it can't be edited.",
  start_in_past: "Pick a start time in the future.",
  duration_out_of_range: "A game runs between 15 minutes and 8 hours.",
  invalid_visibility: "Pick who can see and join this game.",
  spots_out_of_range: "A game needs at least 2 spots.",
};

/**
 * Change a game you host: its name, description, time, length, roster size, who
 * can join, preferences and the place's name. The pin and the sport stay put.
 *
 * The server enforces the rules (host only, not finished, no start in the past,
 * never fewer spots than players already in) and tells everyone in the game when
 * the time, length or place moves; this only translates its refusals.
 */
export async function updateGame(params: {
  gameId: string;
  title: string;
  description: string | null;
  /** ISO start. Ignored by the server once the game is live. */
  startsAt: string | null;
  durationMinutes: number;
  spotsNeeded: number;
  visibility: GameVisibility;
  requirements: Record<string, unknown> | null;
  locationLabel: string | null;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("update_game", {
    p_game_id: params.gameId,
    p_title: params.title.trim(),
    p_description: params.description?.trim() ?? "",
    p_starts_at: params.startsAt,
    p_duration_minutes: clampDurationMinutes(params.durationMinutes),
    p_spots_needed: Math.max(2, Math.round(params.spotsNeeded)),
    p_visibility: normalizeVisibility(params.visibility),
    p_requirements: params.requirements,
    p_location_label: params.locationLabel?.trim() || null,
  });
  if (!error) {
    expireFeed();
    return { error: null };
  }
  const known = UPDATE_GAME_ERRORS[error.message];
  // `spots_below_players` carries the count in its hint ("3 players are already in…").
  const text = known ?? (error.message === "spots_below_players" && error.hint ? `${error.hint}.` : error.message);
  return { error: new Error(text) };
}

const ALLOWED_VISIBILITIES: GameVisibility[] = ["public", "friends_only", "invite_only"];

function normalizeVisibility(v: GameVisibility | undefined): GameVisibility {
  return v && ALLOWED_VISIBILITIES.includes(v) ? v : "public";
}

function clampDurationMinutes(n: number): number {
  if (!Number.isFinite(n)) return 90;
  return Math.max(15, Math.min(480, Math.round(n)));
}

function isMissingDurationVisibilityArg(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const m = (err.message ?? "").toLowerCase();
  return (
    err.code === "PGRST202" ||
    m.includes("p_duration_minutes") ||
    m.includes("p_visibility") ||
    (m.includes("could not find") && m.includes("function")) ||
    m.includes("schema cache")
  );
}

export async function joinGame(gameId: string): Promise<{
  error: Error | null;
  role?: "player" | "substitute";
  spotsInfo?: { spotsNeeded: number; currentParticipants: number };
}> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: new Error("Not signed in") };

  const { data, error } = await supabase.rpc("join_game", { p_game_id: gameId });
  expireFeed();

  if (error) return { error: new Error(error.message) };

  const result = data as {
    success?: boolean;
    role?: "player" | "substitute";
    error?: string;
    spots_needed?: number;
    current_participants?: number;
  } | null;

  if (!result?.success) {
    return {
      error: new Error(result?.error ?? "Failed to join game"),
      spotsInfo: result?.spots_needed && result?.current_participants ? {
        spotsNeeded: result.spots_needed,
        currentParticipants: result.current_participants,
      } : undefined,
    };
  }

  return { error: null, role: result.role };
}

export async function leaveGame(gameId: string): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Error("Not signed in");

  // Atomic RPC: if a substitute is waiting, promotes them automatically
  const { data, error } = await supabase.rpc("leave_game", { p_game_id: gameId });
  expireFeed();
  if (error) return new Error(error.message);

  const result = data as { success?: boolean; error?: string } | null;
  return result?.success ? null : new Error(result?.error ?? "Failed to leave game");
}

/** Remove a game you created (`created_by`). Cascades participants, messages, etc. Requires RLS policy `Hosts can delete own games`. */
export async function deleteHostedGame(gameId: string): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Error("Not signed in");

  // `.select()` so we can tell 0-row deletes (RLS / wrong id) from success — otherwise PostgREST can return no error.
  const { data, error } = await supabase
    .from("games")
    .delete()
    .eq("id", gameId)
    .eq("created_by", user.id)
    .select("id");
  expireFeed();

  if (error) return new Error(error.message);
  if (!data?.length) {
    return new Error(
      "Could not delete this game. If you created it, run the latest Supabase migrations (Hosts can delete own games) or check that created_by matches your account."
    );
  }
  return null;
}

const HOST_GAME_RPC_MIGRATION =
  "supabase/migrations/20260325030000_live_game_ttl_and_inactive_locations.sql";

function hostGameRpcError(error: { code?: string; message?: string }): Error {
  const msg = error.message ?? "";
  const missing =
    error.code === "PGRST202" ||
    /not found|could not find function|404/i.test(msg);
  if (missing) {
    return new Error(
      `Start/End game RPCs are not deployed. Run ${HOST_GAME_RPC_MIGRATION} in the Supabase SQL Editor (run earlier migrations first if the script errors), then reload the app.`
    );
  }
  return new Error(msg);
}

export async function startGame(gameId: string): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { error } = await supabase.rpc("start_game", { p_game_id: gameId });
  expireFeed();
  return error ? hostGameRpcError(error) : null;
}

export async function endGame(gameId: string): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { error } = await supabase.rpc("end_game", { p_game_id: gameId });
  expireFeed();
  return error ? hostGameRpcError(error) : null;
}

export async function getGameLatLng(gameId: string): Promise<{ lat: number; lng: number } | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("get_game_lat_lng", {
    p_game_id: gameId,
  });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) return null;
  const lat = (row as any).lat;
  const lng = (row as any).lng;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return { lat, lng };
}

export async function completeGame(params: {
  gameId: string;
  winnerTeamOrUser?: string | null;
  score?: Record<string, unknown> | null;
}): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { error } = await supabase.rpc("complete_game", {
    p_game_id: params.gameId,
    p_winner_team_or_user: params.winnerTeamOrUser ?? null,
    p_score: params.score ?? null,
  });
  expireFeed();
  return error ? new Error(error.message) : null;
}

// —— Profiles (incl. 3D avatar) ——

export async function getProfilesNearby(
  lat: number,
  lng: number,
  radiusKm: number = 5,
  limit: number = DEFAULT_PROFILES_LIMIT
): Promise<{ data: ProfileNearbyRow[] | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_profiles_nearby", {
    lat,
    lng,
    radius_km: radiusKm,
    limit_count: limit,
  });
  return { data: (data as ProfileNearbyRow[]) ?? null, error: error ? new Error(error.message) : null };
}

/** Nearby athletes who've opted into `discoverable_for_matching`, ranked by shared sports/availability. */
export async function getSimilarAthletes(params: {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
}): Promise<{ data: SimilarAthleteRow[] | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  const { lat, lng, radiusKm = 25, limit = 20 } = params;
  const { data, error } = await supabase.rpc("get_similar_athletes", {
    lat,
    lng,
    radius_km: radiusKm,
    limit_count: limit,
  });
  return { data: (data as SimilarAthleteRow[]) ?? null, error: error ? new Error(error.message) : null };
}

// ---------------------------------------------------------------------------
// Presence (System A) — who sees YOU on the map. Persists to profile_locations
// via the update_my_presence RPC (own row only, enforced server-side).
// ---------------------------------------------------------------------------
export async function updateMyPresence(params: {
  lat: number;
  lng: number;
  mode: LocationVisibilityMode;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { lat, lng, mode } = params;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { error: new Error("Invalid coordinates") };
  }
  if (mode !== "ghost" && mode !== "close_friends" && mode !== "public") {
    return { error: new Error("Invalid visibility mode") };
  }
  // The one write worth retrying. It is idempotent — "my position is here, now" — so a repeat
  // is indistinguishable from the next heartbeat, and the cost of losing it is that you drop
  // off other people's maps until the following tick.
  const { error } = await retryTransient(() =>
    supabase!.rpc("update_my_presence", { p_lat: lat, p_lng: lng, p_mode: mode }),
  );
  return { error: error ? new Error(error.message ?? "Presence update failed") : null };
}

// ---------------------------------------------------------------------------
// Follows (DB-backed social graph in user_follows). Replaces localFollows.ts.
// ---------------------------------------------------------------------------
/** IDs the current user follows (one direction: follower = me). */
export async function fetchMyFollowedIds(): Promise<{ data: Set<string>; error: Error | null }> {
  if (!supabase) return { data: new Set(), error: new Error("Supabase not configured") };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { data: new Set(), error: null };
  // Retried: an empty follow set is not a harmless default. It downgrades every mutual to a
  // stranger and hides friends-only games, so a 503 here quietly changes what the map shows.
  const { data, error } = await retryTransient(() =>
    supabase!
      .from("user_follows")
      .select("followed_id")
      .eq("follower_id", user.id)
      .eq("status", "accepted"),
  );
  if (error) return { data: new Set(), error: new Error(error.message ?? "Follow list unavailable") };
  return { data: new Set((data ?? []).map((r) => r.followed_id as string)), error: null };
}

export type FollowState = "none" | "pending" | "accepted";

/** Request to follow: instant 'accepted' for public accounts, 'pending' for private. */
export async function followUser(userId: string): Promise<{ status: FollowState | null; error: Error | null }> {
  if (!supabase) return { status: null, error: new Error("Supabase not configured") };
  if (!userId) return { status: null, error: new Error("Missing userId") };
  const { data, error } = await supabase.rpc("request_follow", { p_target: userId });
  expireFeed();
  cacheInvalidate(`profile:public:${userId}`); // its cached follow state
  if (error) return { status: null, error: new Error(error.message) };
  return { status: ((data as FollowState) ?? "accepted"), error: null };
}

/** My follow relationship to a user, or null when it couldn't be read (not the same as "none"). */
export async function readMyFollowState(userId: string): Promise<FollowState | null> {
  if (!supabase || !userId) return null;
  const uid = await getAuthUserIdCached();
  if (!uid) return null;
  const { data, error } = await supabase
    .from("user_follows")
    .select("status")
    .eq("follower_id", uid)
    .eq("followed_id", userId)
    .maybeSingle();
  if (error) return null;
  const s = (data as { status?: string } | null)?.status;
  return s === "pending" ? "pending" : s === "accepted" ? "accepted" : "none";
}

/** My follow relationship to a user: none / pending request / accepted. */
export async function getMyFollowState(userId: string): Promise<FollowState> {
  if (!supabase || !userId) return "none";
  const uid = await getAuthUserIdCached();
  if (!uid) return "none";
  const { data } = await supabase
    .from("user_follows")
    .select("status")
    .eq("follower_id", uid)
    .eq("followed_id", userId)
    .maybeSingle();
  const s = (data as { status?: string } | null)?.status;
  return s === "pending" ? "pending" : s === "accepted" ? "accepted" : "none";
}

export type FollowRequestRow = {
  follower_id: string;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
};

/** Incoming pending follow requests for the current user. */
export async function fetchFollowRequests(): Promise<{ data: FollowRequestRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_follow_requests");
  return { data: (data as FollowRequestRow[]) ?? [], error: error ? new Error(error.message) : null };
}

/** Owner accepts or rejects a pending follow request. */
export async function respondFollowRequest(
  followerId: string,
  accept: boolean,
): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("respond_follow_request", {
    p_follower: followerId,
    p_accept: accept,
  });
  expireFeed();
  return { error: error ? new Error(error.message) : null };
}

export async function unfollowUser(userId: string): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: new Error("Not signed in") };
  const { error } = await supabase
    .from("user_follows")
    .delete()
    .eq("follower_id", user.id)
    .eq("followed_id", userId);
  expireFeed();
  cacheInvalidate(`profile:public:${userId}`); // its cached follow state
  return { error: error ? new Error(error.message) : null };
}

/**
 * One-time merge of any legacy localStorage follows into user_follows, then
 * return the authoritative DB set. Safe to call on every login (idempotent).
 */
export async function migrateLocalFollowsToDb(localIds: Set<string>): Promise<Set<string>> {
  if (!supabase) return localIds;
  const userId = await getAuthUserIdCached();
  if (!userId) return localIds;
  const toInsert = [...localIds]
    .filter((id) => id && id !== userId)
    .map((id) => ({ follower_id: userId, followed_id: id }));
  if (toInsert.length > 0) {
    await supabase
      .from("user_follows")
      .upsert(toInsert, { onConflict: "follower_id,followed_id", ignoreDuplicates: true });
  }
  const { data } = await supabase
    .from("user_follows")
    .select("followed_id")
    .eq("follower_id", userId);
  return new Set((data ?? []).map((r) => r.followed_id as string));
}

export type FollowListEntry = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
};

/**
 * Follower / following reads. `user_follows` has a public SELECT policy (using(true)),
 * so we read the graph directly and hydrate display fields from `profiles`.
 */

/** Resolve a set of user ids to display name + avatar, preserving the input order. */
async function hydrateFollowProfiles(ids: string[]): Promise<FollowListEntry[]> {
  if (!supabase || ids.length === 0) return [];
  const { data } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url")
    .in("id", ids);
  const byId = new Map<string, { display_name: string | null; avatar_url: string | null }>();
  for (const r of (data ?? []) as { id: string; display_name: string | null; avatar_url: string | null }[]) {
    byId.set(r.id, { display_name: r.display_name ?? null, avatar_url: r.avatar_url ?? null });
  }
  return ids.map((id) => ({
    userId: id,
    displayName: byId.get(id)?.display_name ?? null,
    avatarUrl: byId.get(id)?.avatar_url ?? null,
  }));
}

/** Accounts that follow `userId` (accepted), newest first. */
export async function getFollowers(userId: string): Promise<{ data: FollowListEntry[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  if (!userId) return { data: [], error: null };
  const { data, error } = await supabase
    .from("user_follows")
    .select("follower_id, created_at")
    .eq("followed_id", userId)
    .eq("status", "accepted")
    .order("created_at", { ascending: false });
  if (error) return { data: [], error: new Error(error.message) };
  const ids = [...new Set((data ?? []).map((r) => r.follower_id as string))];
  return { data: await hydrateFollowProfiles(ids), error: null };
}

/** Accounts `userId` follows (accepted), newest first. */
export async function getFollowing(userId: string): Promise<{ data: FollowListEntry[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  if (!userId) return { data: [], error: null };
  const { data, error } = await supabase
    .from("user_follows")
    .select("followed_id, created_at")
    .eq("follower_id", userId)
    .eq("status", "accepted")
    .order("created_at", { ascending: false });
  if (error) return { data: [], error: new Error(error.message) };
  const ids = [...new Set((data ?? []).map((r) => r.followed_id as string))];
  return { data: await hydrateFollowProfiles(ids), error: null };
}

/** Accepted follower + following counts for a profile. */
export async function getFollowCounts(userId: string): Promise<{ followers: number; following: number }> {
  if (!supabase || !userId) return { followers: 0, following: 0 };
  const [followersRes, followingRes] = await Promise.all([
    supabase
      .from("user_follows")
      .select("follower_id", { count: "exact", head: true })
      .eq("followed_id", userId)
      .eq("status", "accepted"),
    supabase
      .from("user_follows")
      .select("followed_id", { count: "exact", head: true })
      .eq("follower_id", userId)
      .eq("status", "accepted"),
  ]);
  return { followers: followersRes.count ?? 0, following: followingRes.count ?? 0 };
}

/** Full profile row when `athlete_profile` migration has been applied. */
const PROFILE_SELECT_WITH_ATHLETE =
  "avatar_id, display_name, avatar_url, onboarding_completed, gender, athlete_profile, discoverable_for_matching";
/** Works on older DBs before the athlete_profile jsonb column exists. */
const PROFILE_SELECT_BASE = "avatar_id, display_name, avatar_url, onboarding_completed, gender, discoverable_for_matching";
const PROFILE_SELECT_MIN = "avatar_id, display_name, avatar_url";

const ATHLETE_PROFILE_COLUMN_LS_KEY = "fun_profiles_athlete_column";

type AthleteProfileColumnState = "unknown" | "present" | "absent";

function readAthleteProfileColumnState(): AthleteProfileColumnState {
  try {
    const v = localStorage.getItem(ATHLETE_PROFILE_COLUMN_LS_KEY);
    if (v === "present") return "present";
    if (v === "absent") return "absent";
  } catch {
    /* private mode */
  }
  return "unknown";
}

function writeAthleteProfileColumnState(s: "present" | "absent") {
  try {
    localStorage.setItem(ATHLETE_PROFILE_COLUMN_LS_KEY, s);
  } catch {
    /* ignore */
  }
}

/** Call after you add `profiles.athlete_profile` in Supabase so the app retries the full select. */
export function clearAthleteProfileColumnCache() {
  try {
    localStorage.removeItem(ATHLETE_PROFILE_COLUMN_LS_KEY);
  } catch {
    /* ignore */
  }
}

function isMissingAthleteProfileColumnError(err: {
  message?: string;
  code?: string;
  details?: string;
  // Nullable to match `RpcErrorLike`, which is what the retried probe now hands back.
  hint?: string | null;
} | null): boolean {
  if (!err) return false;
  const blob = `${err.message ?? ""} ${err.details ?? ""} ${err.hint ?? ""} ${err.code ?? ""}`.toLowerCase();
  if (blob.includes("athlete_profile")) return true;
  if (blob.includes("could not find") && blob.includes("column")) return true;
  if (blob.includes("column") && blob.includes("does not exist")) return true;
  return err.code === "42703";
}

/** One in-flight probe per user so parallel getMyProfile() calls only trigger a single failing select. */
const athleteProfileProbeByUser = new Map<
  string,
  Promise<{ ok: true; row: Record<string, unknown> } | { ok: false }>
>();

async function probeProfileRowWithAthlete(userId: string): Promise<{ ok: true; row: Record<string, unknown> } | { ok: false }> {
  const existing = athleteProfileProbeByUser.get(userId);
  if (existing) return existing;

  const p = (async (): Promise<{ ok: true; row: Record<string, unknown> } | { ok: false }> => {
    // Retried before the missing-column verdict below: a 503 here would otherwise be recorded
    // as "this database has no athlete_profile column" and cached in localStorage, degrading
    // the profile for the rest of the session over a blip.
    const res = await retryTransient(() =>
      supabase!
        .from("profiles")
        .select(PROFILE_SELECT_WITH_ATHLETE)
        .eq("id", userId)
        .maybeSingle(),
    );
    if (!res.error && res.data) {
      writeAthleteProfileColumnState("present");
      return { ok: true, row: res.data as Record<string, unknown> };
    }
    if (res.error && isMissingAthleteProfileColumnError(res.error)) {
      writeAthleteProfileColumnState("absent");
    }
    return { ok: false };
  })().finally(() => {
    athleteProfileProbeByUser.delete(userId);
  });

  athleteProfileProbeByUser.set(userId, p);
  return p;
}

async function fetchProfileRow(
  userId: string
): Promise<{
  row: Record<string, unknown> | null;
  athleteProfileRaw: unknown;
  error: Error | null;
}> {
  return cachedAsync(`profiles:row:${userId}`, 15_000, async () => {
    if (!supabase) return { row: null, athleteProfileRaw: null, error: new Error("Supabase not configured") };

    const colState = readAthleteProfileColumnState();

    if (colState === "present") {
      const res = await supabase
        .from("profiles")
        .select(PROFILE_SELECT_WITH_ATHLETE)
        .eq("id", userId)
        .maybeSingle();
      if (!res.error && res.data) {
        const r = res.data as Record<string, unknown>;
        return { row: r, athleteProfileRaw: r.athlete_profile, error: null };
      }
      clearAthleteProfileColumnCache();
    }

    if (readAthleteProfileColumnState() !== "absent") {
      const probed = await probeProfileRowWithAthlete(userId);
      if (probed.ok) {
        const r = probed.row;
        return { row: r, athleteProfileRaw: r.athlete_profile, error: null };
      }
    }

    let { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_SELECT_BASE)
      .eq("id", userId)
      .maybeSingle();

    if (!error && data) {
      const r = data as Record<string, unknown>;
      return { row: r, athleteProfileRaw: null, error: null };
    }

    const last = await supabase.from("profiles").select(PROFILE_SELECT_MIN).eq("id", userId).maybeSingle();
    if (last.error || !last.data) {
      return {
        row: null,
        athleteProfileRaw: null,
        error: new Error(last.error?.message ?? error?.message ?? "Profile fetch failed"),
      };
    }
    const r = last.data as Record<string, unknown>;
    return { row: r, athleteProfileRaw: null, error: null };
  });
}

export async function updateMyAvatarId(avatarId: string | null): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Error("Not signed in");
  const { error } = await supabase
    .from("profiles")
    .update({ avatar_id: avatarId, updated_at: new Date().toISOString() })
    .eq("id", user.id);
  if (!error) cacheClear(`profiles:row:${user.id}`);
  return error ? new Error(error.message) : null;
}

/** Read any profile by id (RLS: profiles are publicly readable). */
export async function getPublicProfileById(userId: string): Promise<{
  avatarId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  onboardingCompleted: boolean;
  athleteProfile: AthleteProfilePayload;
  error: Error | null;
}> {
  if (!supabase) {
    return {
      avatarId: null,
      displayName: null,
      avatarUrl: null,
      onboardingCompleted: false,
      athleteProfile: parseAthleteProfile(null),
      error: new Error("Supabase not configured"),
    };
  }
  const { row, athleteProfileRaw, error } = await fetchProfileRow(userId);
  if (error || !row) {
    return {
      avatarId: null,
      displayName: null,
      avatarUrl: null,
      onboardingCompleted: false,
      athleteProfile: parseAthleteProfile(null),
      error: error ?? new Error("Profile not found"),
    };
  }
  return {
    avatarId: (row.avatar_id as string | undefined) ?? null,
    displayName: (row.display_name as string | undefined) ?? null,
    avatarUrl: (row.avatar_url as string | undefined) ?? null,
    onboardingCompleted: (row.onboarding_completed as boolean | undefined) ?? true,
    athleteProfile: parseAthleteProfile(athleteProfileRaw),
    error: null,
  };
}

export async function getMyProfile(): Promise<{
  avatarId: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  onboardingCompleted: boolean;
  gender: Gender | null;
  athleteProfile: AthleteProfilePayload;
  discoverableForMatching: boolean;
  error: Error | null;
}> {
  if (!supabase) {
    return {
      avatarId: null,
      displayName: null,
      avatarUrl: null,
      onboardingCompleted: false,
      gender: null,
      athleteProfile: parseAthleteProfile(null),
      discoverableForMatching: false,
      error: new Error("Supabase not configured"),
    };
  }
  const user = await getAuthUserDeduped();
  if (!user) {
    return {
      avatarId: null,
      displayName: null,
      avatarUrl: null,
      onboardingCompleted: false,
      gender: null,
      athleteProfile: parseAthleteProfile(null),
      discoverableForMatching: false,
      error: new Error("Not signed in"),
    };
  }

  const { row, athleteProfileRaw, error } = await fetchProfileRow(user.id);
  if (error || !row) {
    return {
      avatarId: null,
      displayName: null,
      avatarUrl: null,
      onboardingCompleted: false,
      gender: null,
      athleteProfile: parseAthleteProfile(null),
      discoverableForMatching: false,
      error: error ?? new Error("Profile not found"),
    };
  }

  return {
    avatarId: (row.avatar_id as string | undefined) ?? null,
    displayName: (row.display_name as string | undefined) ?? null,
    avatarUrl: (row.avatar_url as string | undefined) ?? null,
    onboardingCompleted: (row.onboarding_completed as boolean | undefined) ?? true,
    gender: parseGender(row.gender),
    athleteProfile: parseAthleteProfile(athleteProfileRaw),
    discoverableForMatching: (row.discoverable_for_matching as boolean | undefined) ?? false,
    error: null,
  };
}

export async function updateMyProfile(updates: {
  display_name?: string | null;
  avatar_url?: string | null;
  avatar_id?: string | null;
  onboarding_completed?: boolean;
  gender?: Gender | null;
  athlete_profile?: AthleteProfilePayload;
  discoverable_for_matching?: boolean;
}): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const user = await getAuthUserDeduped();
  if (!user) return new Error("Not signed in");
  const set: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (updates.display_name !== undefined) set.display_name = updates.display_name;
  if (updates.avatar_url !== undefined) set.avatar_url = updates.avatar_url;
  if (updates.avatar_id !== undefined) set.avatar_id = updates.avatar_id;
  if (updates.onboarding_completed !== undefined) set.onboarding_completed = updates.onboarding_completed;
  if (updates.gender !== undefined) set.gender = updates.gender;
  if (updates.athlete_profile !== undefined) set.athlete_profile = updates.athlete_profile;
  if (updates.discoverable_for_matching !== undefined) set.discoverable_for_matching = updates.discoverable_for_matching;

  const { error } = await supabase.from("profiles").update(set).eq("id", user.id);

  if (error && updates.athlete_profile !== undefined) {
    // Only treat as "missing column" when Postgres/PostgREST actually says so; otherwise a
    // successful retry without athlete_profile would falsely claim the column is missing.
    if (!isMissingAthleteProfileColumnError(error)) {
      return new Error(error.message);
    }
    writeAthleteProfileColumnState("absent");
    const withoutAthlete = { ...set };
    delete withoutAthlete.athlete_profile;
    const { error: err2 } = await supabase.from("profiles").update(withoutAthlete).eq("id", user.id);
    if (err2) return new Error(err2.message);
    cacheClear(`profiles:row:${user.id}`);
    return new Error(
      "Athlete card data was not saved: your Supabase project is missing the column profiles.athlete_profile (jsonb). " +
        "Run the migration in supabase/migrations/20250320000000_athlete_profile_jsonb.sql (SQL Editor). " +
        "If the column already exists, run NOTIFY pgrst, 'reload schema'; in the SQL Editor so the API picks it up. " +
        "Other profile fields were updated.",
    );
  }

  if (!error && updates.athlete_profile !== undefined) {
    writeAthleteProfileColumnState("present");
  }
  if (!error) cacheClear(`profiles:row:${user.id}`);

  return error ? new Error(error.message) : null;
}

// —— User stats & badges ——

export async function getMyStats(): Promise<{ data: UserStatsRow | null; error: Error | null }> {
  if (!supabase) return { data: null, error: null };
  const user = await getAuthUserDeduped();
  if (!user) return { data: null, error: null };
  const { data, error } = await retryTransient(() =>
    supabase!.from("user_stats").select("*").eq("user_id", user.id).maybeSingle(),
  );
  if (error) return { data: null, error: new Error(error.message ?? "Stats unavailable") };
  return { data: data as UserStatsRow | null, error: null };
}

export async function getMyBadges(): Promise<{ data: UserBadgeRow[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const user = await getAuthUserDeduped();
  if (!user) return { data: [], error: new Error("Not signed in") };
  const { data, error } = await supabase
    .from("user_badges")
    .select("*, badges(*)")
    .eq("user_id", user.id)
    .order("awarded_at", { ascending: false });
  if (error) return { data: [], error: new Error(error.message) };
  return { data: (data as UserBadgeRow[]) ?? [], error: null };
}

// —— Notifications ——

export async function getMyNotifications(limit = 20): Promise<{
  data: NotificationRow[];
  error: Error | null;
}> {
  if (!supabase) return { data: [], error: null };
  const user = await getAuthUserDeduped();
  if (!user) return { data: [], error: null };
  const { data, error } = await retryTransient(() =>
    supabase!
      .from("notifications")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(limit),
  );
  if (error) return { data: [], error: new Error(error.message ?? "Notifications unavailable") };
  return { data: (data as NotificationRow[]) ?? [], error: null };
}

export async function markNotificationRead(notificationId: string): Promise<Error | null> {
  if (!supabase) return new Error("Supabase not configured");
  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId);
  return error ? new Error(error.message) : null;
}

/** Subscribe to new notifications for the current user (Realtime). Call returned fn to unsubscribe. */
export function subscribeToNotifications(args: {
  userId: string;
  onInsert: (row: NotificationRow) => void;
}): (() => void) | null {
  if (!supabase) return null;
  const client = supabase; // capture non-null reference; type narrowing doesn't extend into closures
  const userId = args.userId.trim();
  if (!userId) return null;

  return subscribeWithRetry(() => {
    const randomSuffix = Math.random().toString(36).substring(2, 10);
    return client.channel(`notifications:${userId}-${randomSuffix}`).on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "notifications",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        args.onInsert(payload.new as NotificationRow);
      }
    );
  });
}

function profileNearbyToSearchRow(r: ProfileNearbyRow): ProfileSearchRow {
  return {
    profile_id: r.profile_id,
    display_name: r.display_name,
    avatar_url: r.avatar_url,
    handle: null,
    city: null,
    favorite_sport: null,
    distance_km: r.distance_km,
    rank_score: null,
  };
}

/**
 * Nearby profiles when lat/lng are known, otherwise similar athletes by sport / generic browse.
 */
export async function fetchDiscoveredAthletes(params: {
  excludeUserId: string;
  lat?: number | null;
  lng?: number | null;
  primarySports?: string[];
  limit?: number;
}): Promise<ProfileSearchRow[]> {
  const limit = Math.min(params.limit ?? 12, 25);
  const { excludeUserId } = params;

  if (params.lat != null && params.lng != null) {
    const { data, error } = await getProfilesNearby(params.lat, params.lng, 40, limit + 10);
    if (!error && data?.length) {
      return data
        .filter((r) => r.profile_id !== excludeUserId)
        .slice(0, limit)
        .map(profileNearbyToSearchRow);
    }
  }

  for (const sport of params.primarySports ?? []) {
    const s = sport.trim();
    if (s.length < 2) continue;
    const rows = await searchPeople({
      q: s,
      lat: params.lat ?? null,
      lng: params.lng ?? null,
      limit,
      excludeUserId,
    });
    if (rows.length) return rows;
  }

  return searchPeople({
    q: "athlete",
    lat: params.lat ?? null,
    lng: params.lng ?? null,
    limit,
    excludeUserId,
  });
}

// —— Helpers for 3D avatar URL ——

/** Build Ready Player Me GLB URL from avatar_id (from profiles). */
export function avatarIdToGlbUrl(avatarId: string | null, quality: "low" | "medium" | "high" = "low"): string | null {
  if (!avatarId?.trim()) return null;
  return `https://models.readyplayer.me/${avatarId.trim()}.glb?quality=${quality}`;
}

// —— Venues ——

/** One gallery slide. `url` is always loadable — Google refs are resolved server-side. */
export type VenuePhoto = {
  source: "google" | "osm" | "wikimedia" | "wikidata";
  url?: string;
  attribution: string | null;
  attribution_url: string | null;
};

/**
 * Google's non-photo content. Mirrors GooglePlaceDetails in
 * server/lib/googlePlaces.ts.
 *
 * There is no review field by design: Places terms forbid commingling Google
 * review text with first-party reviews, so it is never requested. Only the
 * aggregate is kept, and the UI must label it as Google's.
 */
export type VenueGoogleDetails = {
  rating: number | null;
  userRatingCount: number | null;
  formattedAddress: string | null;
  phone: string | null;
  openingHours: string[] | null;
  openNow: boolean | null;
  editorialSummary: string | null;
  wheelchairAccessible: boolean | null;
  freeParking: boolean | null;
  businessStatus: string | null;
  googleMapsUri: string | null;
  fetchedAt: string;
};

export type VenueEnrichment = {
  /** photos[0] resolved to a URL. Retained for callers that only show a hero. */
  heroImageUrl: string | null;
  label: string | null;
  description: string | null;
  photoAttributions?: string[];
  source?: VenuePhoto["source"] | null;
  photos?: VenuePhoto[];
  google?: VenueGoogleDetails | null;
  version?: number;
};

const OSM_VENUE_SELECT = OSM_VENUE_DETAIL_SELECT;

export async function fetchVenueById(
  id: string
): Promise<{ data: VenueSelection | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  // What members agreed on is read alongside the OSM row, so every way into a venue —
  // the map, a deep link, the venues list — shows the fixed name and hours.
  const [{ data, error }, overrides] = await Promise.all([
    retryTransient(() =>
      supabase!.from("osm_sports_venues").select(OSM_VENUE_SELECT).eq("id", id).maybeSingle(),
    ),
    fetchVenueOverrides(id),
  ]);
  if (error) return { data: null, error: new Error(error.message ?? "Venue unavailable") };
  if (!data) return { data: null, error: null };
  // Via unknown: the client is untyped, so PostgREST hands back a loose row shape.
  return {
    data: applyVenueOverrides(venueSelectionFromDbRow(data as unknown as OsmSportsVenueRow), overrides),
    error: null,
  };
}

export async function fetchVenueEnrichment(
  venueId: string
): Promise<{ data: VenueEnrichment | null; error: Error | null }> {
  try {
    const res = await fetch("/api/venue-enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: venueId }),
    });
    if (!res.ok) {
      return { data: null, error: new Error(`Enrichment failed (${res.status})`) };
    }
    const json = (await res.json()) as VenueEnrichment;
    return { data: json, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e : new Error(String(e)) };
  }
}

export type LocalNewsItem = {
  id: number;
  title: string;
  summary: string | null;
  url: string;
  image: string | null;
  publishDate: string;
  category: string | null;
  sourceCountry: string | null;
  sentiment: number | null;
  authors: string[];
  video: string | null;
};

type LocalNewsApiEnvelope = {
  success?: boolean;
  data?: { items?: LocalNewsItem[]; available?: number; offset?: number };
  error?: { code?: string; message?: string };
};

/** Persist last-good local news across reloads to cut World News API quota use. */
const LOCAL_NEWS_TTL_MS = 30 * 60_000;

type CachedLocalNews = { data: LocalNewsItem[]; available: number; ts: number };

function readCachedLocalNews(cacheKey: string): CachedLocalNews | null {
  try {
    const raw = localStorage.getItem(`fun.${cacheKey}`);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<CachedLocalNews>;
    if (!Array.isArray(p.data) || typeof p.ts !== "number") return null;
    return { data: p.data, available: p.available ?? p.data.length, ts: p.ts };
  } catch {
    return null;
  }
}

export async function fetchLocalNews(params: {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
  offset?: number;
}): Promise<{ data: LocalNewsItem[]; available: number; error: Error | null }> {
  const radiusKm = params.radiusKm ?? 25;
  const limit = params.limit ?? 10;
  const offset = params.offset ?? 0;
  const cacheKey = `localNews:${params.lat.toFixed(3)}:${params.lng.toFixed(3)}:${radiusKm}:${limit}:${offset}`;

  // Serve a fresh persisted result without hitting the API (survives reloads).
  const cached = readCachedLocalNews(cacheKey);
  if (cached && Date.now() - cached.ts < LOCAL_NEWS_TTL_MS) {
    return { data: cached.data, available: cached.available, error: null };
  }

  try {
    // The inner fn throws on failure, so cachedAsync only caches successes —
    // a transient 429/timeout won't get cached and blank news for the whole TTL.
    return await cachedAsync(cacheKey, LOCAL_NEWS_TTL_MS, async () => {
      const res = await fetch("/api/local-news", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: params.lat, lng: params.lng, radiusKm, limit, offset }),
      });
      const json = (await res.json()) as LocalNewsApiEnvelope;
      if (!res.ok || json.success === false) {
        throw new Error(json.error?.message ?? `Local news failed (${res.status})`);
      }
      const items = json.data?.items ?? [];
      const available =
        typeof json.data?.available === "number" && Number.isFinite(json.data.available)
          ? json.data.available
          : items.length;
      try {
        localStorage.setItem(`fun.${cacheKey}`, JSON.stringify({ data: items, available, ts: Date.now() }));
      } catch {
        /* quota / private mode */
      }
      return { data: items, available, error: null as Error | null };
    });
  } catch (e) {
    // Stale-on-error: show the last good headlines rather than an error box.
    if (cached) return { data: cached.data, available: cached.available, error: null };
    return { data: [], available: 0, error: e instanceof Error ? e : new Error(String(e)) };
  }
}
