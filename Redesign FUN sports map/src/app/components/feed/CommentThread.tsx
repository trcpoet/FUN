import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatDistanceToNow } from "date-fns";
import { Loader2, MessageCircle, Send } from "lucide-react";
import { cn } from "../ui/utils";

/** How many of the latest comments an open thread shows before "Show earlier". */
const PREVIEW_COUNT = 3;

type CommentLike = { id: string; body: string; created_at: string };

function relTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return formatDistanceToNow(d, { addSuffix: true });
}

/**
 * A post's public thread, closed until someone asks for it.
 *
 * The note, game and status cards each carried their own copy of this, and each
 * fetched its comments as soon as the card mounted — a feed of twenty posts with
 * comments was twenty reads before anyone had looked at one. Now the count is
 * the button, and the read happens the first time it is pressed.
 */
export function useCommentThread<T extends CommentLike>(opts: {
  /** Resets the thread when the card is reused for another post. */
  rowId: string;
  /** The count the feed row already carries. */
  count: number;
  fetch: () => Promise<{ data: T[] | null; error: Error | null }>;
  add: (body: string) => Promise<{ data: T | null; error: Error | null }>;
}) {
  const { rowId, count } = opts;
  const fetchRef = useRef(opts.fetch);
  fetchRef.current = opts.fetch;
  const addRef = useRef(opts.add);
  addRef.current = opts.add;

  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    setOpen(false);
    setComments([]);
    setLoaded(false);
    setLoading(false);
    setError(null);
    setDraft("");
    setShowAll(false);
  }, [rowId]);

  useEffect(() => {
    if (!open || loaded) return;
    // Nothing to read: the composer is all an empty thread needs.
    if (count === 0) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchRef.current().then((r) => {
      if (cancelled) return;
      setLoading(false);
      setLoaded(true);
      if (r.error) {
        setError(r.error.message);
        return;
      }
      setComments(r.data ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [open, loaded, count]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const { data, error: err } = await addRef.current(body);
    setSending(false);
    if (err) {
      setError(err.message);
      return;
    }
    setDraft("");
    if (data) setComments((prev) => [...prev, data]);
    else setError("Comment saved, but couldn't display it yet. Refresh to see it.");
  };

  const visible = showAll ? comments : comments.slice(-PREVIEW_COUNT);
  return {
    open,
    toggle: () => setOpen((o) => !o),
    total: Math.max(comments.length, count),
    comments: visible,
    hiddenCount: Math.max(0, comments.length - visible.length),
    showEarlier: () => setShowAll(true),
    loading,
    error,
    setError,
    draft,
    setDraft,
    sending,
    send,
  };
}

export type CommentThreadState<T extends CommentLike> = ReturnType<typeof useCommentThread<T>>;

/** The count, as the button that opens the thread. Sits in a card's engagement row. */
export function CommentToggle({
  thread,
  noun = "comment",
}: {
  thread: { open: boolean; toggle: () => void; total: number };
  noun?: string;
}) {
  return (
    <button
      type="button"
      onClick={thread.toggle}
      aria-expanded={thread.open}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        thread.open ? "bg-surface-3 text-white" : "bg-surface-2 text-slate-300 hover:bg-surface-3 hover:text-white",
      )}
      aria-label={`${thread.total} ${thread.total === 1 ? noun : `${noun}s`} — ${thread.open ? "hide" : "show"}`}
    >
      <MessageCircle className="size-3.5" aria-hidden />
      <span className="font-mono tabular-nums">{thread.total}</span>
    </button>
  );
}

/** The open thread: earlier comments on request, the latest few, then the composer. */
export function CommentPanel<T extends CommentLike>({
  thread,
  placeholder,
  emptyHint,
  renderMeta,
}: {
  thread: CommentThreadState<T>;
  placeholder: string;
  /** What to say above the composer when nobody has commented yet. */
  emptyHint?: string;
  /** Extra controls on a comment's meta line (a like). */
  renderMeta?: (comment: T) => ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-xl bg-surface-1 p-3">
      {thread.loading ? (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading comments…
        </p>
      ) : null}

      {thread.hiddenCount > 0 ? (
        <button
          type="button"
          onClick={thread.showEarlier}
          className="rounded text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          Show {thread.hiddenCount} earlier
        </button>
      ) : null}

      {thread.comments.map((c) => (
        <div key={c.id} className="rounded-lg bg-surface-2 px-3 py-2">
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{c.body}</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] tracking-tight text-slate-400">{relTime(c.created_at)}</span>
            {renderMeta?.(c)}
          </div>
        </div>
      ))}

      {!thread.loading && thread.comments.length === 0 && emptyHint ? (
        <p className="text-xs leading-relaxed text-slate-400">{emptyHint}</p>
      ) : null}

      {thread.error ? (
        <p className="rounded-lg bg-rose-500/12 px-3 py-2 text-xs text-rose-200" role="alert">
          {thread.error}
        </p>
      ) : null}

      <form
        className="flex items-center gap-2 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void thread.send();
        }}
      >
        <input
          value={thread.draft}
          onChange={(e) => thread.setDraft(e.target.value)}
          placeholder={placeholder}
          maxLength={2000}
          aria-label={placeholder}
          className="min-h-10 min-w-0 flex-1 rounded-full bg-surface-3 px-4 text-[13px] text-slate-100 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        />
        <button
          type="submit"
          disabled={!thread.draft.trim() || thread.sending}
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
            thread.draft.trim() && !thread.sending
              ? "bg-primary text-primary-foreground hover:bg-primary-container"
              : "bg-surface-2 text-slate-500",
          )}
          aria-label="Send comment"
        >
          {thread.sending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
        </button>
      </form>
    </div>
  );
}
