import { supabase } from "./supabase";
import type { DmInboxRow, DmMessageRow } from "./supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { isDmRefusal, isMissingRpc } from "./rpcErrors";
import { subscribeWithRetry } from "./realtimeRetry";
import { CHAT_PAGE_SIZE, isDuplicateSend } from "./gameChat";

function rpcMissing(error: { message?: string; code?: string; hint?: string | null } | null, _fnName: string): boolean {
  // Genuinely-absent RPCs only. A 42501 on can_dm previously matched the
  // fnName substring and failed OPEN ({allowed: true}) — now it surfaces.
  return error ? isMissingRpc(error) : false;
}

function isDmMessagesSchemaCacheMissing(error: { message?: string; code?: string } | null): boolean {
  if (!error) return false;
  const m = (error.message ?? "").toLowerCase();
  return m.includes("schema cache") && (m.includes("dm_messages") || m.includes("public.dm_messages"));
}

/**
 * Server-side check: can the current user open a DM with `otherUserId`?
 *
 * Returns `true` when:
 *   - The two users follow each other (or one direction), OR
 *   - They have at least one shared `game_participants` row.
 *
 * Until the migration that defines `can_dm` is applied, this returns `true`
 * (open by default) so existing flows keep working.
 */
export async function canDm(otherUserId: string): Promise<{
  allowed: boolean;
  error: Error | null;
}> {
  if (!supabase) return { allowed: false, error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("can_dm", { p_other_user_id: otherUserId });
  if (error) {
    if (rpcMissing(error, "can_dm")) return { allowed: true, error: null };
    return { allowed: false, error: new Error(error.message) };
  }
  return { allowed: Boolean(data), error: null };
}

export async function getOrCreateDmThread(otherUserId: string): Promise<{
  threadId: string | null;
  error: Error | null;
}> {
  if (!supabase) return { threadId: null, error: new Error("Supabase not configured") };
  try {
    // Stranger DMs are blocked: enforce the same rule the server-side trigger
    // would, but with a friendlier client-side message before the round-trip.
    const guard = await canDm(otherUserId);
    if (guard.error) return { threadId: null, error: guard.error };
    if (!guard.allowed) {
      return {
        threadId: null,
        error: new Error(
          "You can DM after you've played a game together or follow each other. Tap Follow on their profile or join a shared game first."
        ),
      };
    }

    const { data, error } = await supabase.rpc("get_or_create_dm_thread", { p_other: otherUserId });
    if (!error) return { threadId: (data as string | null) ?? null, error: null };
    // The database asks the same question as the guard above, and has the last word.
    if (isDmRefusal(error)) return { threadId: null, error: new Error(DM_NOT_ALLOWED) };
    if (rpcMissing(error, "get_or_create_dm_thread")) {
      return {
        threadId: null,
        error: new Error(
          "Direct messages are not deployed yet. Run supabase/migrations/20260325000000_direct_messages.sql in Supabase SQL Editor, then reload PostgREST (NOTIFY pgrst, 'reload schema')."
        ),
      };
    }
    return { threadId: null, error: new Error(error.message) };
  } catch (e) {
    return { threadId: null, error: new Error((e as Error).message || "Failed to create DM thread") };
  }
}

export async function fetchMyDmInbox(): Promise<{ data: DmInboxRow[] | null; error: Error | null }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured") };
  try {
    const { data, error } = await supabase.rpc("get_my_dm_inbox");
    if (!error) return { data: (data as DmInboxRow[]) ?? [], error: null };
    if (rpcMissing(error, "get_my_dm_inbox")) {
      return {
        data: [],
        error: new Error(
          "Direct messages are not deployed yet. Run supabase/migrations/20260325000000_direct_messages.sql in Supabase SQL Editor, then reload PostgREST (NOTIFY pgrst, 'reload schema')."
        ),
      };
    }
    return { data: null, error: new Error(error.message) };
  } catch (e) {
    return { data: null, error: new Error((e as Error).message || "Failed to load DM inbox") };
  }
}

/** The newest page of a DM thread, or the page before `before`. See `fetchGameMessages`. */
export async function fetchDmMessages(
  threadId: string,
  opts?: { before?: string; limit?: number },
): Promise<{ data: DmMessageRow[] | null; error: Error | null; hasMore: boolean }> {
  if (!supabase)
    return { data: null, error: new Error("Supabase not configured"), hasMore: false };
  const limit = opts?.limit ?? CHAT_PAGE_SIZE;
  let query = supabase
    .from("dm_messages")
    .select("id, thread_id, user_id, body, created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (opts?.before) query = query.lte("created_at", opts.before);
  const { data, error } = await query;
  if (error && isDmMessagesSchemaCacheMissing(error)) {
    return { data: [], error: null, hasMore: false };
  }
  if (error) return { data: null, error: new Error(error.message), hasMore: false };
  const rows = (data as DmMessageRow[]) ?? [];
  const hasMore = rows.length > limit;
  return { data: rows.slice(0, limit).reverse(), error: null, hasMore };
}

/** See `sendGameMessage` for why `clientId` matters. */
export async function sendDmMessage(threadId: string, body: string, clientId?: string): Promise<{ data: DmMessageRow | null; error: Error | null; duplicate: boolean }> {
  if (!supabase) return { data: null, error: new Error("Supabase not configured"), duplicate: false };
  const trimmed = body.trim();
  if (!trimmed) return { data: null, error: new Error("Message is empty"), duplicate: false };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { data: null, error: new Error("Not signed in"), duplicate: false };

  const { data, error } = await supabase
    .from("dm_messages")
    .insert({
      thread_id: threadId,
      user_id: user.id,
      body: trimmed.slice(0, 2000),
      ...(clientId ? { client_id: clientId } : {}),
    })
    .select("id, thread_id, user_id, body, created_at")
    .single();

  if (error && isDuplicateSend(error)) return { data: null, error: null, duplicate: true };
  return {
    data: (data as DmMessageRow) ?? null,
    // A follow that ended, or a request not yet accepted: say what would let them talk.
    error: error ? new Error(isDmRefusal(error) ? DM_NOT_ALLOWED : error.message) : null,
    duplicate: false,
  };
}

const DM_NOT_ALLOWED =
  "You can message after you follow each other or play a game together. Tap Follow on their profile or join a shared game first.";


export function subscribeDmMessages(args: {
  threadId: string;
  onInsert: (m: DmMessageRow) => void;
}): { channel: RealtimeChannel | null; unsubscribe: () => void } {
  if (!supabase) return { channel: null, unsubscribe: () => {} };
  const client = supabase;

  // Auto-reconnecting. A unique suffix per (re)build avoids the fixed-topic
  // collision that throws if the same thread is subscribed twice.
  const unsubscribe = subscribeWithRetry(() => {
    const randomSuffix = Math.random().toString(36).substring(2, 10);
    return client
      .channel(`dm_messages:${args.threadId}-${randomSuffix}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "dm_messages", filter: `thread_id=eq.${args.threadId}` },
        (payload) => {
          const row = payload.new as unknown as DmMessageRow;
          args.onInsert(row);
        },
      );
  });

  return { channel: null, unsubscribe };
}

