import { useCallback, useMemo, useState } from "react";
import {
  MapPin,
  Loader2,
  Trash2,
  ChevronRight,
  Image as ImageIcon,
  Clapperboard,
  Quote,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { cn } from "../ui/utils";
import { toast } from "sonner";
import { PostEngagementBar } from "./PostEngagementBar";
import {
  addGameComment,
  addNoteComment,
  addStatusComment,
  deleteHostedGame,
  deleteMapNote,
  deleteMyStatus,
  fetchGameComments,
  fetchNoteComments,
  fetchStatusComments,
  feedItemToGameRow,
  feedMediaLooksVideo,
  feedMediaPublicUrl,
  toggleGameLike,
  toggleMapNoteLike,
  toggleStatusLike,
  type LiveFeedItem,
  type UnifiedFeedItem,
} from "../../../lib/api";
import type { FeedMediaPostRow, GameRow } from "../../../lib/supabase";
import { GameActionBar } from "../game/GameActionBar";
import { SpotsBar } from "../game/SpotsBar";
import { gameViewerRole } from "../../lib/gameViewerRole";
import { useSharedNow } from "../../../hooks/useSharedNow";
import { NoteTimeLeft } from "../NoteTimeLeft";
import { noteVisibilityLabel } from "../../lib/noteVisibility";
import { LikeButton } from "./LikeButton";
import { NoteCommentLikeButton } from "./NoteCommentLikeButton";
import { CommentPanel, CommentToggle, useCommentThread } from "./CommentThread";
import { GameEventCard } from "../cards/GameEventCard";
import { PosterChip, PosterImage } from "../cards/PosterImage";
import { MetaLine } from "../cards/MetaLine";

/**
 * Feed posts in the DevEvent card language.
 *
 * Every post reads the same way top to bottom: a poster when the post has a place or
 * a picture, a monospace line saying what it is and when, the post itself as the
 * headline, then a row of things to do — like, the thread behind its count, the map.
 * Threads stay closed until opened, so a feed of twenty posts is no longer twenty
 * comment reads before anyone has looked at one.
 */

function relTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return formatDistanceToNow(d, { addSuffix: true });
}

/** The owner's delete, at the end of a card's action row. */
function DeleteButton({ label, busy, onClick }: { label: string; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50 disabled:opacity-50"
      aria-label={label}
    >
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
    </button>
  );
}

/** "View on map" — the action row's way back to where the post is. */
function MapButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      aria-label={label}
    >
      <MapPin className="size-3.5" aria-hidden />
      Map
    </button>
  );
}

/** A map note: where it was pinned, from above, then what was asked. */
export function NoteFeedCard(props: {
  item: Extract<UnifiedFeedItem, { kind: "note" }>;
  currentUserId?: string | null;
  onOpenOnMap?: () => void;
  onInvalidate?: () => void;
}) {
  const { item, currentUserId, onInvalidate } = props;
  const [deleteBusy, setDeleteBusy] = useState(false);
  const isOwner = Boolean(currentUserId && item.created_by && currentUserId === item.created_by);
  const noteId = item.id;

  const thread = useCommentThread({
    rowId: noteId,
    count: item.comment_count ?? 0,
    fetch: () => fetchNoteComments(noteId),
    add: (body) => addNoteComment({ noteId, body }),
  });
  const handleLike = useCallback(() => toggleMapNoteLike(noteId), [noteId]);

  const handleDelete = async () => {
    if (!isOwner || deleteBusy) return;
    if (!window.confirm("Delete this map note for everyone?")) return;
    setDeleteBusy(true);
    const { error: err } = await deleteMapNote(item.id);
    setDeleteBusy(false);
    if (err) {
      thread.setError(err.message);
      return;
    }
    onInvalidate?.();
  };

  const hasPoint = Number.isFinite(item.lat) && Number.isFinite(item.lng);

  return (
    <article className="flex min-w-0 flex-col gap-3">
      <PosterImage
        point={hasPoint ? { lat: item.lat, lng: item.lng } : null}
        snapshotSize="card"
        pin
        glyph="📍"
        className="aspect-[16/8]"
        topLeft={<PosterChip>Map note</PosterChip>}
        topRight={<PosterChip>{noteVisibilityLabel(item.visibility)}</PosterChip>}
      />
      <MetaLine icon={MapPin}>
        Pinned {relTime(item.created_at)}
        <NoteTimeLeft note={item} separator="inline" />
      </MetaLine>
      <p className="whitespace-pre-wrap break-words font-display text-lg font-semibold leading-snug text-white">
        {item.body}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <LikeButton
          rowId={item.id}
          likeCount={item.like_count}
          likedByMe={item.liked_by_me}
          toggle={handleLike}
          label="note"
          variant="chip"
          onError={thread.setError}
        />
        <CommentToggle thread={thread} noun="reply" />
        {props.onOpenOnMap ? <MapButton onClick={props.onOpenOnMap} label="View note on map" /> : null}
        {isOwner ? <DeleteButton label="Delete note" busy={deleteBusy} onClick={() => void handleDelete()} /> : null}
      </div>
      {thread.open ? (
        <CommentPanel
          thread={thread}
          placeholder="Write a reply…"
          emptyHint="No replies yet — answer it, or ask what you want to know."
          renderMeta={(c) => <NoteCommentLikeButton comment={c} />}
        />
      ) : null}
    </article>
  );
}

/**
 * A game, as a post you can read, ask about and join.
 *
 * `unified_feed_games_v2` returns everything a joinable card renders in `item.game`, and
 * `feedItemToGameRow` turns it into the same `GameRow` the map's panel reasons with, so
 * Join here behaves exactly as Join there. The card is the `GameEventCard` the create
 * panel previews; the conversation is `game_comments` — public, for people deciding
 * whether to come — and deliberately not the squad chat.
 */
export function GameFeedCard(props: {
  item: Extract<UnifiedFeedItem, { kind: "game" }>;
  currentUserId?: string | null;
  onOpenOnMap?: () => void;
  onInvalidate?: () => void;
  /** Join / leave, owned by the page so the rest of the app learns about it. Resolves true once joined. */
  onJoin?: (game: GameRow) => Promise<boolean | void> | boolean | void;
  onLeave?: (game: GameRow) => Promise<unknown> | unknown;
  onOpenChat?: (game: GameRow) => void;
  /** Games the viewer holds a participant row for, when the page knows. */
  joinedGameIds?: Set<string>;
}) {
  const { item, currentUserId, onInvalidate } = props;
  const [deleteBusy, setDeleteBusy] = useState(false);
  const nowMs = useSharedNow(30_000);
  const gameId = item.id;

  const row = useMemo(() => feedItemToGameRow(item), [item]);
  const isHost = Boolean(currentUserId && item.created_by && currentUserId === item.created_by);

  // The feed row already says whether you are in; fall back to the page's set
  // when the RPC predates that column.
  const joined = useMemo(() => {
    const ids = new Set(props.joinedGameIds ?? []);
    if (item.game?.joined_by_me) ids.add(item.id);
    return ids;
  }, [props.joinedGameIds, item.game?.joined_by_me, item.id]);

  const role = useMemo(
    () => gameViewerRole(row, { currentUserId: currentUserId ?? null, joinedGameIds: joined, nowMs }),
    [row, currentUserId, joined, nowMs],
  );

  const thread = useCommentThread({
    rowId: gameId,
    count: item.comment_count ?? 0,
    fetch: () => fetchGameComments(gameId),
    add: (body) => addGameComment({ gameId, body }),
  });
  const handleLike = useCallback(() => toggleGameLike(gameId), [gameId]);

  const handleDelete = async () => {
    if (!isHost || deleteBusy) return;
    if (!window.confirm("Delete this game for all players?")) return;
    setDeleteBusy(true);
    const err = await deleteHostedGame(item.id);
    setDeleteBusy(false);
    if (err) {
      toast.error("Couldn't delete game", { description: err.message });
      return;
    }
    toast.success("Game deleted");
    onInvalidate?.();
  };

  return (
    <GameEventCard
      game={row}
      nowMs={nowMs}
      distanceKm={item.game?.distance_km ?? null}
      onOpen={props.onOpenOnMap}
      openLabel={`Open ${row.title || "this game"} on the map`}
      posterClassName="sm:aspect-[16/9]"
    >
      {item.body?.trim() ? (
        <p className="line-clamp-3 text-[15px] leading-relaxed text-slate-300">{item.body.trim()}</p>
      ) : null}

      <SpotsBar game={row} />

      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <GameActionBar
          game={row}
          role={role}
          density="compact"
          onJoin={props.onJoin}
          onLeave={props.onLeave}
          onChat={props.onOpenChat}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <LikeButton
          rowId={item.id}
          likeCount={item.like_count}
          likedByMe={item.liked_by_me}
          toggle={handleLike}
          label="game"
          variant="chip"
          onError={thread.setError}
        />
        <CommentToggle thread={thread} noun="question" />
        {props.onOpenOnMap ? <MapButton onClick={props.onOpenOnMap} label="Open game on map" /> : null}
        {isHost ? <DeleteButton label="Delete game" busy={deleteBusy} onClick={() => void handleDelete()} /> : null}
      </div>

      {thread.open ? (
        <CommentPanel
          thread={thread}
          placeholder="Ask about this game…"
          emptyHint="Ask the host anything before you commit — beginners welcome, is there parking."
        />
      ) : null}
    </GameEventCard>
  );
}

/** A status: no place, no picture — the words are the headline. */
export function StatusFeedCard(props: {
  item: Extract<UnifiedFeedItem, { kind: "status" }>;
  currentUserId?: string | null;
  onInvalidate?: () => void;
  /** Inside the feed's post frame, which already says who and when: no box, no meta line. */
  bare?: boolean;
}) {
  const { item, currentUserId, onInvalidate, bare = false } = props;
  const [deleteBusy, setDeleteBusy] = useState(false);
  const isOwner = Boolean(currentUserId && item.created_by && currentUserId === item.created_by);
  const statusId = item.id;

  const thread = useCommentThread({
    rowId: statusId,
    count: item.comment_count ?? 0,
    fetch: () => fetchStatusComments(statusId),
    add: (body) => addStatusComment({ statusId, body }),
  });
  const handleLike = useCallback(() => toggleStatusLike(statusId), [statusId]);

  const handleDelete = async () => {
    if (!isOwner || deleteBusy) return;
    if (!window.confirm("Delete this status?")) return;
    setDeleteBusy(true);
    const { error: err } = await deleteMyStatus(item.id);
    setDeleteBusy(false);
    if (err) {
      thread.setError(err.message);
      return;
    }
    onInvalidate?.();
  };

  return (
    <article className={cn("flex min-w-0 flex-col gap-3", !bare && "rounded-xl bg-surface-1 p-5")}>
      {bare ? null : <MetaLine icon={Quote}>Status · {relTime(item.created_at)}</MetaLine>}
      <p className="whitespace-pre-wrap break-words font-display text-xl font-semibold leading-snug text-white">
        {item.body}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <LikeButton
          rowId={item.id}
          likeCount={item.like_count}
          likedByMe={item.liked_by_me}
          toggle={handleLike}
          label="status"
          variant="chip"
          onError={thread.setError}
        />
        <CommentToggle thread={thread} />
        {isOwner ? (
          <span className="ml-auto">
            <DeleteButton label="Delete status" busy={deleteBusy} onClick={() => void handleDelete()} />
          </span>
        ) : null}
      </div>
      {thread.open ? <CommentPanel thread={thread} placeholder="Write a comment…" /> : null}
    </article>
  );
}

/**
 * A photo or reel: the picture is the poster.
 *
 * Shown whole, not cropped — it is someone's photo, not a cover image — on a blurred
 * copy of itself, so a portrait or a landscape still fills the frame.
 */
export function MediaFeedCard(props: {
  item: FeedMediaPostRow;
  variant: "post" | "reel";
  onOpenProfile?: () => void;
  /** Inside the feed's post frame, which already leads with the author. */
  hideAuthor?: boolean;
}) {
  const { item, variant, onOpenProfile, hideAuthor = false } = props;
  const url = feedMediaPublicUrl(item.storage_path);
  const isVideo = feedMediaLooksVideo(item.storage_path, url);
  const label = variant === "reel" ? "Reel" : "Photo";
  const author = item.authorName?.trim() || "Athlete";

  return (
    <article className="flex min-w-0 flex-col gap-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-black/60">
        {!url ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-slate-400">
            Media unavailable.
          </div>
        ) : isVideo ? (
          <video className="size-full bg-black object-contain" controls playsInline preload="metadata" src={url} />
        ) : (
          <>
            <img
              src={url}
              alt=""
              aria-hidden
              loading="lazy"
              decoding="async"
              className="absolute inset-0 size-full scale-110 object-cover opacity-50 blur-2xl"
            />
            <img
              src={url}
              alt={item.body?.trim() ? `${label} by ${author}: ${item.body.trim().slice(0, 120)}` : `${label} by ${author}`}
              loading="lazy"
              decoding="async"
              width={1080}
              height={1350}
              className="relative size-full object-contain"
            />
          </>
        )}
        <div className="absolute left-2.5 top-2.5">
          <PosterChip>
            {variant === "reel" ? <Clapperboard className="size-3.5" aria-hidden /> : <ImageIcon className="size-3.5" aria-hidden />}
            {label}
          </PosterChip>
        </div>
        <div className="absolute right-2.5 top-2.5">
          <PosterChip className="capitalize">{item.visibility ?? "Public"}</PosterChip>
        </div>
      </div>

      {hideAuthor ? null : (
      <button
        type="button"
        onClick={onOpenProfile}
        disabled={!onOpenProfile}
        aria-label={`View ${author}'s profile`}
        className="flex min-w-0 items-center gap-2 self-start rounded-full text-left transition-opacity hover:opacity-90 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
      >
        {item.authorAvatarUrl ? (
          <img src={item.authorAvatarUrl} alt="" loading="lazy" className="size-6 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-semibold text-slate-300" aria-hidden>
            {author.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 truncate font-mono text-xs tracking-tight text-slate-400">
          <span className="text-slate-200">{author}</span> · {relTime(item.created_at)}
        </span>
      </button>
      )}

      {item.body?.trim() ? (
        <p className="whitespace-pre-wrap break-words font-display text-lg font-semibold leading-snug text-white">
          {item.body.trim()}
        </p>
      ) : null}

      <PostEngagementBar postId={item.id} shareUrl={url} caption={item.body} initial={item.engagement} />
    </article>
  );
}

/** Compact horizontal card for Discovery “Live” (25 km games + notes). */
export function LiveNearbyStripCard(props: {
  item: LiveFeedItem;
  onOpen: () => void;
}) {
  const { item, onOpen } = props;
  const isGame = item.kind === "game";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group relative w-[min(260px,85vw)] shrink-0 overflow-hidden rounded-3xl border border-white/[0.08] bg-white/[0.02] p-4 text-left transition-all",
        "hover:bg-white/[0.05] hover:border-primary/25",
        isGame ? "hover:shadow-[0_0_24px_-8px_rgba(124,58,237,0.35)]" : "hover:shadow-[0_0_24px_-8px_rgba(34,211,238,0.3)]",
      )}
    >
      <div className="flex items-center gap-2 mb-2">
        <div
          className={cn(
            "flex size-8 items-center justify-center rounded-xl border",
            isGame ? "bg-violet-500/10 text-violet-300 border-violet-400/15" : "bg-cyan-500/10 text-cyan-300 border-cyan-400/15",
          )}
        >
          {isGame ? <span className="text-lg leading-none">🏟</span> : <MapPin className="size-4" />}
        </div>
        <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">{isGame ? "Game" : "Note"}</span>
      </div>
      <p className="text-sm font-bold text-white line-clamp-2 leading-snug">
        {isGame ? item.title?.trim() || "Pickup game" : item.body}
      </p>
      <p className="text-[10px] text-slate-500 mt-2">{relTime(item.created_at)}</p>
      <div className="absolute bottom-3 right-3 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <span className="text-[9px] font-black uppercase tracking-widest text-primary">Map</span>
        <ChevronRight className="size-3 text-primary" />
      </div>
    </button>
  );
}
