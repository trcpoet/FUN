import { useRef, useState } from "react";
import { Camera, Loader2, MapPin, Trophy, UserRound, Zap } from "lucide-react";
import { cn } from "../ui/utils";

const MAX = 280;

/**
 * The top of the feed: what are you playing? Snapgram puts creating in its nav; here it is the
 * first thing in the column, where the floating "Post update" pill used to cover the last card.
 *
 * Writing a status happens in place. A photo, a map note and a game each have a home already —
 * the profile's uploader, the map's note sheet, the map's create sheet — so their buttons go
 * there rather than growing a second copy of each here.
 */
export function FeedComposer({
  avatarUrl,
  onPost,
  onPhoto,
  onNote,
  onHost,
}: {
  avatarUrl: string | null;
  /** Resolves true when the status was posted. */
  onPost: (body: string) => Promise<boolean>;
  onPhoto: () => void;
  onNote: () => void;
  onHost: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  /** The draft as last typed — read after a post, when this render's `draft` is out of date. */
  const draftRef = useRef("");
  const changeDraft = (value: string) => {
    draftRef.current = value;
    setDraft(value);
  };

  const post = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    const ok = await onPost(body);
    setBusy(false);
    if (!ok) return; // the draft stays, to try again
    // Text typed while it was posting is a new draft: keep it, and keep the editor open. Compare
    // with the draft as last typed (a ref: this closure's `draft` is from before the post), which
    // also holds what was typed before the editor was closed.
    if (draftRef.current.trim() === body) {
      changeDraft("");
      setOpen(false);
    }
  };

  const actions = [
    { label: "Photo", Icon: Camera, onClick: onPhoto },
    {
      label: "Status",
      Icon: Zap,
      onClick: () => {
        setOpen(true);
        requestAnimationFrame(() => areaRef.current?.focus());
      },
    },
    { label: "Map note", Icon: MapPin, onClick: onNote },
    { label: "Host a game", Icon: Trophy, onClick: onHost },
  ];

  return (
    <section aria-label="Post something" className="rounded-[24px] bg-surface-1/70 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="size-full object-cover" />
          ) : (
            <UserRound className="size-5 text-slate-400" aria-hidden />
          )}
        </span>
        {open ? (
          <div className="min-w-0 flex-1">
            <textarea
              ref={areaRef}
              value={draft}
              onChange={(e) => changeDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void post();
              }}
              rows={3}
              maxLength={MAX}
              autoFocus
              placeholder="What are you playing?"
              aria-label="Your update"
              className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 sm:text-sm"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="pl-1 text-xs tabular-nums text-slate-400">
                {draft.trim().length}/{MAX}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="min-h-10 rounded-full px-4 text-sm font-semibold text-slate-400 transition hover:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void post()}
                  disabled={!draft.trim() || busy}
                  aria-busy={busy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-110 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {busy ? "Posting…" : "Post"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-10 min-w-0 flex-1 items-center rounded-full bg-surface-2 px-4 text-left text-sm text-slate-400 transition-colors hover:bg-surface-3 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            What are you playing?
          </button>
        )}
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto scrollbar-hide sm:pl-[52px]">
        {actions.map(({ label, Icon, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-white/[0.04] px-3.5 text-sm font-semibold text-slate-200",
              "transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
            )}
          >
            <Icon className="size-4 text-primary" aria-hidden />
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
