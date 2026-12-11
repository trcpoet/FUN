import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Hourglass, Loader2, MapPin, MessageCircle, Send, Trash2 } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { cn } from "../ui/utils";
import type { MapNoteCommentRow, MapNoteRow } from "../../../lib/supabase";
import {
  addNoteComment,
  deleteMapNote,
  fetchNoteComments,
  getPublicProfileById,
  toggleMapNoteLike,
} from "../../../lib/api";
import { glassMessengerPanel } from "../../styles/glass";
import {
  noteCreatedLabel,
  noteVisibilityIcon,
  noteVisibilityLabel,
} from "../../lib/noteVisibility";
import { LikeButton } from "./LikeButton";
import { MessageList } from "../chat/MessageList";
import { noteCommentToChat } from "../chat/messageTypes";
import { NoteCommentLikeButton } from "./NoteCommentLikeButton";
import { useSharedNow } from "../../../hooks/useSharedNow";
import {
  NOTE_HISTORY_DAYS,
  canExtendNote,
  isNoteExpired,
  noteEndsAtMs,
  noteLatestEndMs,
  noteTimeLeftLabel,
} from "../../../lib/noteLifetime";
import { addVenueComment, setMapNoteExpiry, setMapNoteHistory } from "../../../lib/api";

/** `add_note_comment` slices the body at this length server-side (see api.ts). */
const COMMENT_MAX = 2000;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The whole row, not a `Pick`. This used to take five hand-copied fields, which meant
   * `created_by`, `lat`/`lng`, `comment_count` and `distance_km` were all fetched, held in
   * App state, and then thrown away at the prop boundary — so the dialog could not tell you
   * owned the note, how far away it was, or how many replies it had before loading them.
   */
  note: MapNoteRow;
  currentUserId?: string | null;
  /** Recenter the map on this note. Omit to hide the affordance. */
  onCenterOnMap?: () => void;
  /** Called after a successful delete so the caller can drop the pin without a refetch. */
  onDeleted?: () => void;
  /** The author ended the note or kept it up longer; `expiresAt` is its new end. */
  onExpiryChanged?: (expiresAt: string) => void;
  /**
   * Signed out. The note itself is public and stays readable; the conversation
   * under it is between members, and so is the name on top of it.
   */
  isGuest?: boolean;
  /** Guest reached for the thread or the reply box. */
  onRequestSignIn?: () => void;
};

export function NoteThreadDialog({
  open,
  onOpenChange,
  note,
  currentUserId,
  onCenterOnMap,
  onDeleted,
  onExpiryChanged,
  isGuest = false,
  onRequestSignIn,
}: Props) {
  const [comments, setComments] = useState<MapNoteCommentRow[]>([]);
  /** There are replies older than the page we hold. */
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authorName, setAuthorName] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  /** The end the author just set here, ahead of the caller's copy of the note. */
  const [expiresAtOverride, setExpiresAtOverride] = useState<{ id: string; at: string } | null>(null);
  /**
   * The moment the author last changed the end. The shared clock ticks once a minute, so
   * without this a note ended a second ago would still read "Disappears in 1 min".
   */
  const [changedAtMs, setChangedAtMs] = useState(0);
  const [expiryBusy, setExpiryBusy] = useState(false);
  /** The author's history choice as set here, ahead of the caller's copy. */
  const [keepOverride, setKeepOverride] = useState<{ id: string; keep: boolean } | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  /** The note saved as a permanent venue comment in this session. */
  const [savedToVenue, setSavedToVenue] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const isOwner = Boolean(currentUserId && note.created_by && currentUserId === note.created_by);

  useEffect(() => {
    if (!open) return;
    if (isGuest) {
      setLoading(false);
      setLoaded(false);
      setComments([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    // Clear first: the dialog stays mounted when the caller swaps `activeMapNote`
    // (colocated list → a different note), and showing the previous note's replies
    // under the new note's body reads as if they belong to it.
    setLoaded(false);
    setComments([]);
    setHasOlder(false);
    void fetchNoteComments(note.id).then((r) => {
      if (cancelled) return;
      setLoading(false);
      if (r.error) {
        setError(r.error.message);
        setComments([]);
        return;
      }
      setComments(r.data ?? []);
      setHasOlder(r.hasMore);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [open, note.id, isGuest]);

  useEffect(() => {
    if (!open || !note.created_by || isGuest) {
      setAuthorName(null);
      return;
    }
    if (currentUserId && note.created_by === currentUserId) {
      setAuthorName("You");
      return;
    }
    let cancelled = false;
    void getPublicProfileById(note.created_by).then((r) => {
      if (cancelled) return;
      setAuthorName(r.error ? null : r.displayName?.trim() || null);
    });
    return () => {
      cancelled = true;
    };
  }, [open, note.created_by, currentUserId, isGuest]);

  const placeLabel = note.place_name?.trim() || "Pinned to this location";
  const createdLabel = noteCreatedLabel(note.created_at);
  // Say how long the note has, let its author end it or keep it up, and go read-only once it ends.
  const nowMs = Math.max(useSharedNow(60_000), changedAtMs);
  const times = {
    created_at: note.created_at,
    expires_at: expiresAtOverride?.id === note.id ? expiresAtOverride.at : note.expires_at,
  };
  const timeLeftLabel = noteTimeLeftLabel(times, nowMs);
  const expired = isNoteExpired(times, nowMs);
  const endedAtMs = expired ? noteEndsAtMs(times) : null;
  const latestEndMs = noteLatestEndMs(times);
  const canExtend = isOwner && canExtendNote(times, nowMs);

  const changeExpiry = async (hoursFromNow: number) => {
    if (!isOwner || expiryBusy) return;
    setExpiryBusy(true);
    setError(null);
    const { expiresAt, error: err } = await setMapNoteExpiry(note.id, hoursFromNow);
    setExpiryBusy(false);
    if (err || !expiresAt) {
      setError(err?.message ?? "Couldn't change that. Try again.");
      return;
    }
    setExpiresAtOverride({ id: note.id, at: expiresAt });
    // "End now" is the server's now, which can be a moment ahead of this device's clock.
    setChangedAtMs(hoursFromNow <= 0 ? Math.max(Date.now(), Date.parse(expiresAt) + 1) : Date.now());
    onExpiryChanged?.(expiresAt);
  };
  // A public note posted at a venue can stay in that venue's recent history, and its author
  // can make it a permanent venue comment (like keeping a story as a highlight).
  const venueName = note.place_name?.trim() || "this venue";
  const atVenue = Boolean(isOwner && note.venue_id);
  const keepInHistory = keepOverride?.id === note.id ? keepOverride.keep : note.keep_in_history !== false;
  const canChooseHistory = atVenue && note.visibility === "public";

  const toggleHistory = async () => {
    if (!canChooseHistory || historyBusy) return;
    setHistoryBusy(true);
    setError(null);
    const next = !keepInHistory;
    const { error: err } = await setMapNoteHistory(note.id, next);
    setHistoryBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setKeepOverride({ id: note.id, keep: next });
  };

  const saveToVenue = async () => {
    if (!atVenue || !note.venue_id || saveBusy || savedToVenue === note.id) return;
    setSaveBusy(true);
    setError(null);
    const { error: err } = await addVenueComment({
      venue: { id: note.venue_id, name: note.place_name ?? undefined, center: { lat: note.lat, lng: note.lng } },
      body: note.body,
    });
    setSaveBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    setSavedToVenue(note.id);
  };

  /** Hours from now to the latest it may stay up (3 days after posting). */
  const hoursToLatest = latestEndMs != null ? Math.max(0, (latestEndMs - Date.now()) / 3_600_000) : 0;
  const visibilityLabel = noteVisibilityLabel(note.visibility);
  const VisibilityIcon = noteVisibilityIcon(note.visibility);

  /**
   * `null` while genuinely unknown rather than `0`. Every read path now reports
   * `comment_count`, but a deployment that predates `get_note_by_id` still falls back to a
   * plain table read — and a `?? 0` there would flash "0 comments" on a note that has plenty.
   */
  // Never below what the feed row already claimed: the thread is fetched one
  // page at a time now, so `comments.length` is the page, not the total.
  const knownCount = loaded
    ? Math.max(comments.length, note.comment_count ?? 0)
    : note.comment_count ?? null;

  const loadOlder = useCallback(async () => {
    const oldest = comments[0]?.created_at;
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const r = await fetchNoteComments(note.id, { before: oldest });
      const seen = new Set(comments.map((c) => c.id));
      const older = (r.data ?? []).filter((c) => !seen.has(c.id));
      // The cursor is inclusive, so a page with nothing new means we are at the
      // start of the thread, whatever the server said about there being more.
      if (older.length === 0) setHasOlder(false);
      else {
        setComments((prev) => [...older, ...prev]);
        setHasOlder(r.hasMore);
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [comments, loadingOlder, note.id]);
  const chatMessages = useMemo(() => comments.map(noteCommentToChat), [comments]);
  const commentCountLabel =
    knownCount == null ? "Comments" : `${knownCount} ${knownCount === 1 ? "comment" : "comments"}`;

  const noteId = note.id;
  const handleLike = useCallback(async () => {
    if (isGuest) {
      // The heart still shows the count — tapping it is a reason to have an
      // account, not an error message.
      onRequestSignIn?.();
      return { liked: false, error: null };
    }
    return toggleMapNoteLike(noteId);
  }, [isGuest, noteId, onRequestSignIn]);

  /** Same source: null until the caller passes viewer coordinates to the note lookup. */
  const distanceLabel = useMemo(() => {
    const km = note.distance_km;
    if (km == null || !Number.isFinite(km)) return null;
    const mi = km * 0.621371;
    return `${mi < 0.1 ? "<0.1" : mi.toFixed(1)} mi`;
  }, [note.distance_km]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const { data, error: err } = await addNoteComment({ noteId: note.id, body });
    setSending(false);
    if (err) {
      setError(err.message);
      return;
    }
    setDraft("");
    if (!data) return;
    setComments((prev) => [...prev, data]);
    setLoaded(true);
    // The list is a fixed-height scroller, so a new reply otherwise lands below the fold.
    requestAnimationFrame(() => {
      const el = scrollerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const handleDelete = async () => {
    if (!isOwner || deleteBusy) return;
    if (!window.confirm("Delete this map note for everyone?")) return;
    setDeleteBusy(true);
    const { error: err } = await deleteMapNote(note.id);
    setDeleteBusy(false);
    if (err) {
      setError(err.message);
      return;
    }
    onDeleted?.();
  };

  const remaining = COMMENT_MAX - draft.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={glassMessengerPanel(
          // Override the primitive's `grid gap-4 p-6 rounded-xl sm:max-w-lg`: this is a
          // flex column with a pinned composer and edge-to-edge dividers.
          "flex max-h-[85vh] w-full flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-[520px]",
        )}
      >
        {/* pr-12 clears the primitive's close button, which is pinned at top-4 right-4. */}
        <div className="shrink-0 px-4 pt-4 pb-3 pr-12">
          <div className="flex items-start gap-2.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/10 bg-cyan-500/10 text-cyan-300">
              <MapPin className="size-4" aria-hidden />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">
                Map note
              </p>
              <DialogTitle className="truncate text-sm font-semibold leading-snug text-slate-100">
                {placeLabel}
              </DialogTitle>
              <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                <VisibilityIcon className="size-3 shrink-0" aria-hidden />
                {visibilityLabel}
                {authorName ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="truncate">{authorName}</span>
                  </>
                ) : null}
                {distanceLabel ? (
                  <>
                    <span aria-hidden>·</span>
                    {distanceLabel}
                  </>
                ) : null}
                <span aria-hidden>·</span>
                {createdLabel}
              </p>
              {timeLeftLabel ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <Hourglass className="size-3 shrink-0 text-primary/80" aria-hidden />
                    {timeLeftLabel}
                  </p>
                  {isOwner && !expired ? (
                    <button
                      type="button"
                      onClick={() => void changeExpiry(0)}
                      disabled={expiryBusy}
                      className="min-h-6 text-[11px] font-semibold text-slate-300 underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50"
                    >
                      End now
                    </button>
                  ) : null}
                  {canExtend && latestEndMs != null ? (
                    <button
                      type="button"
                      onClick={() => void changeExpiry(hoursToLatest)}
                      disabled={expiryBusy}
                      className="min-h-6 text-[11px] font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50"
                    >
                      {expired ? "Put it back up" : "Keep it up"} until {format(new Date(latestEndMs), "EEE h:mm a")}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {atVenue ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={() => void saveToVenue()}
                    disabled={saveBusy || savedToVenue === note.id}
                    className="min-h-6 text-[11px] font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:text-slate-300 disabled:no-underline"
                  >
                    {savedToVenue === note.id ? `Saved to ${venueName}'s comments` : `Save to ${venueName}`}
                  </button>
                  {canChooseHistory ? (
                    <button
                      type="button"
                      onClick={() => void toggleHistory()}
                      disabled={historyBusy}
                      aria-pressed={keepInHistory}
                      className="min-h-6 text-[11px] font-semibold text-slate-300 underline-offset-2 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50"
                    >
                      {keepInHistory
                        ? `In ${venueName}'s history for ${NOTE_HISTORY_DAYS} days after it ends · Remove`
                        : `Not kept in ${venueName}'s history · Keep it`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <DialogDescription className="sr-only">
          {`${visibilityLabel} map note at ${placeLabel}, posted ${createdLabel}.${timeLeftLabel ? ` ${timeLeftLabel}.` : ""}`}
        </DialogDescription>

        <div className="shrink-0 px-4 pb-3">
          <p className="whitespace-pre-wrap break-words text-[15px] font-medium leading-[1.6] text-slate-200">
            {note.body}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-3">
          {expired ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-bold tabular-nums text-slate-300">
              {note.like_count ?? 0} {note.like_count === 1 ? "like" : "likes"}
            </span>
          ) : (
          <LikeButton
            rowId={note.id}
            likeCount={note.like_count}
            likedByMe={note.liked_by_me}
            toggle={handleLike}
            label="note"
            variant="chip"
            onError={setError}
          />
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-bold text-slate-300">
            <MessageCircle className="size-3.5" aria-hidden />
            <span className="tabular-nums">{commentCountLabel}</span>
          </span>
          {onCenterOnMap ? (
            <button
              type="button"
              onClick={onCenterOnMap}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/40"
            >
              <MapPin className="size-3.5" aria-hidden />
              View on map
            </button>
          ) : null}
          {isOwner ? (
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleteBusy}
              className="ml-auto inline-flex size-8 items-center justify-center rounded-xl border border-white/10 text-slate-400 transition-colors hover:border-rose-500/30 hover:text-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/40 disabled:opacity-50"
              aria-label="Delete note"
            >
              {deleteBusy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="size-4" aria-hidden />
              )}
            </button>
          ) : null}
        </div>

        <div
          ref={scrollerRef}
          className="min-h-0 flex-1 overflow-y-auto border-t border-white/10 px-4 py-3 scrollbar-hide"
        >
          {isGuest ? (
            <div className="py-6 text-center">
              <p className="text-xs text-slate-400">
                {knownCount == null || knownCount === 0
                  ? "No replies yet."
                  : `${commentCountLabel} from players here.`}
              </p>
              <button
                type="button"
                onClick={onRequestSignIn}
                className="mt-2 rounded text-xs font-semibold text-emerald-300 underline-offset-4 transition hover:text-emerald-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
              >
                Sign up to read and reply
              </button>
            </div>
          ) : loading ? (
            <p className="py-6 text-center text-xs text-slate-500">Loading replies…</p>
          ) : (
            /*
              The fifth copy of the message bubble used to live here, drawing
              replies as full-width cards that said "You ·" to tell you apart from
              everyone else. It is the same conversation the messenger shows, so it
              is now the same component: left and right, grouped by speaker, with
              one timestamp per turn.
            */
            <MessageList
              messages={chatMessages}
              loading={false}
              currentUserId={currentUserId ?? null}
              canLoadOlder={hasOlder}
              loadingOlder={loadingOlder}
              onLoadOlder={() => void loadOlder()}
              empty={
                <p className="py-6 text-center text-xs text-slate-500">Be the first to reply.</p>
              }
              authorFor={(m) => {
                const name = m.noteComment?.author_name?.trim();
                if (!name) return null;
                return {
                  displayName: name,
                  avatarUrl: m.noteComment?.author_avatar_url?.trim() || null,
                };
              }}
              footerSlotFor={(m) =>
                m.noteComment ? <NoteCommentLikeButton comment={m.noteComment} /> : null
              }
            />
          )}
        </div>

        <div className="shrink-0 border-t border-white/10 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error ? (
            <p className="mb-2 text-xs text-amber-400" role="alert">
              {error}
            </p>
          ) : null}
          {expired ? (
            <p className="flex min-h-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-center text-sm text-slate-300">
              {endedAtMs != null
                ? `This note ended ${formatDistanceToNow(new Date(endedAtMs), { addSuffix: true })}. It's read-only now.`
                : "This note has ended. It's read-only now."}
            </p>
          ) : isGuest ? (
            <button
              type="button"
              onClick={onRequestSignIn}
              className="flex min-h-11 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-medium text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
            >
              Create an account to reply
            </button>
          ) : (
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              rows={2}
              maxLength={COMMENT_MAX}
              placeholder="Write a reply…"
              className="flex-1 resize-none rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending || !draft.trim()}
              className={cn(
                "inline-flex size-10 shrink-0 items-center justify-center rounded-xl",
                "bg-gradient-to-r from-cyan-500/90 to-emerald-400/80 hover:from-cyan-400 hover:to-emerald-300",
                "text-slate-950 transition-colors disabled:opacity-50",
              )}
              aria-label="Send reply"
            >
              {sending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
            </button>
          </div>
          )}
          {!isGuest && !expired && remaining <= 200 ? (
            <p className="mt-1 text-right text-[10px] tabular-nums text-slate-500">
              {remaining} left
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
