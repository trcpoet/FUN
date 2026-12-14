import type { ReactNode } from "react";
import { Bookmark } from "lucide-react";
import { formatRelativeShort } from "../../../lib/formatRelative";
import { prefetchPublicProfile } from "../../../lib/profileQueries";
import { cn } from "../ui/utils";

export type FeedPostAuthor = { id: string | null; name: string | null; avatarUrl: string | null };

/**
 * One post in the feed: who, what they did and when, then the post itself.
 *
 * Snapgram's card leads with its author, and so does this one now. Games, notes and statuses
 * used to arrive with no one attached — a feed of things with nobody behind them. The card
 * inside keeps its own poster, body and actions; this frame only adds the person.
 */
export function FeedPost({
  author,
  verb,
  createdAt,
  kind,
  onOpenProfile,
  save,
  children,
  className,
}: {
  author: FeedPostAuthor;
  /** "is hosting", "left a note", "shared a photo". */
  verb: string;
  createdAt: string;
  /** The small chip on the right: Game, Note, Status, Photo, Reel. */
  kind: string;
  onOpenProfile?: (userId: string) => void;
  /** Photos and games: the bookmark, Snapgram's save. Absent for notes and statuses. */
  save?: { saved: boolean; onToggle: () => void };
  children: ReactNode;
  className?: string;
}) {
  const name = author.name?.trim() || "A player";
  const when = formatRelativeShort(createdAt);
  const canOpen = Boolean(author.id && onOpenProfile);
  const open = () => {
    if (author.id && onOpenProfile) onOpenProfile(author.id);
  };
  const warm = () => {
    if (author.id) prefetchPublicProfile(author.id);
  };

  return (
    <div className={cn("rounded-[24px] bg-surface-1/70 p-4 sm:p-5", className)}>
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={open}
          onPointerEnter={warm}
          disabled={!canOpen}
          aria-label={canOpen ? `Open ${name}'s profile` : undefined}
          className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3 text-sm font-bold text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-default"
        >
          {author.avatarUrl ? (
            <img src={author.avatarUrl} alt="" loading="lazy" className="size-full object-cover" />
          ) : (
            <span aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
          )}
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[15px] text-slate-300">
            {canOpen ? (
              <button
                type="button"
                onClick={open}
                onPointerEnter={warm}
                className="font-display font-bold text-white hover:underline focus-visible:outline-none focus-visible:underline"
              >
                {name}
              </button>
            ) : (
              <span className="font-display font-bold text-white">{name}</span>
            )}{" "}
            {verb}
          </p>
          {when ? (
            <p className="mt-0.5 text-xs text-slate-500">
              <time dateTime={createdAt}>{when}</time>
            </p>
          ) : null}
        </div>
        <span className="shrink-0 rounded-full bg-white/[0.05] px-2.5 py-1 font-display text-[11px] font-bold text-slate-300">
          {kind}
        </span>
        {save ? (
          <button
            type="button"
            onClick={save.onToggle}
            aria-pressed={save.saved}
            aria-label={save.saved ? "Remove from saved" : "Save"}
            title={save.saved ? "Saved" : "Save"}
            className="-mr-1 grid size-10 shrink-0 place-items-center rounded-full text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <Bookmark className={cn("size-5", save.saved && "fill-primary text-primary")} aria-hidden />
          </button>
        ) : null}
      </div>
      {children}
    </div>
  );
}
