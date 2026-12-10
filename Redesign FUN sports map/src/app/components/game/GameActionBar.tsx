import { useEffect, useState } from "react";
import { Archive, Info, LogOut, MessageCircle, Play, Square, Trash2 } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import type { GameViewerRole } from "../../lib/gameViewerRole";
import { cn } from "../ui/utils";

/**
 * Every action a viewer can take on a game, in one place.
 *
 * `full` reproduces the map popup's stacked buttons; `compact` is the strip that sits in a
 * list row (venue modal, colocated-games chooser). Both read the same `GameViewerRole`, which
 * is why a host now sees Start/End/Delete everywhere instead of only in the map popup.
 */
export type GameActionBarProps = {
  game: GameRow;
  role: GameViewerRole;
  density: "full" | "compact";
  /**
   * Resolve `true` once joined (`false` when it failed) and the bar can stop
   * offering Join before the caller's refetch lands. Anything else just ends the
   * busy state.
   */
  onJoin?: (game: GameRow) => Promise<boolean | void> | boolean | void;
  /** Resolve `true` or `null` once left, `false` or an `Error` when it failed. */
  onLeave?: (game: GameRow) => Promise<unknown> | unknown;
  onChat?: (game: GameRow) => void;
  /**
   * Open the game's full card. `compact` only — a list row can show a name and a countdown,
   * but not the roster, the walk time or the rules, and a game absorbed by a venue pin has no
   * other way in. The `full` popup is already the card, so it ignores this.
   */
  onOpenDetails?: (game: GameRow) => void;
  /** Hide a finished game's chat without deleting the game. `compact` only. */
  onArchive?: (game: GameRow) => Promise<void> | void;
  onStart?: (game: GameRow) => Promise<void> | void;
  onEnd?: (game: GameRow) => Promise<void> | void;
  /** Resolves true when the row was actually removed. */
  onDelete?: (game: GameRow) => Promise<boolean> | void;
  /** Called after a successful delete, so a popup can dismiss itself. */
  onDeleted?: () => void;
  /** Fired once Start resolves, for callers that paint liveness outside this bar (e.g. a header chip). */
  onStarted?: () => void;
  className?: string;
};

const DELETE_CONFIRM =
  "Delete this game for everyone? Players will be removed and chat history will be lost. This cannot be undone.";
const END_CONFIRM = "End this game for everyone now?";

export function GameActionBar({
  game,
  role,
  density,
  onJoin,
  onLeave,
  onChat,
  onOpenDetails,
  onArchive,
  onStart,
  onEnd,
  onDelete,
  onDeleted,
  onStarted,
  className,
}: GameActionBarProps) {
  const [busy, setBusy] = useState<"join" | "leave" | "start" | "end" | "delete" | "archive" | null>(null);
  /**
   * Join and Leave had no busy state: the button stayed live through the request,
   * and live again after it until the caller's refetch changed the role — so a
   * second tap sent a second join, which came back as an error toast. These hold
   * the result until the role catches up, the way `optimisticLive` does for Start.
   */
  const [optimisticJoined, setOptimisticJoined] = useState(false);
  const [optimisticLeft, setOptimisticLeft] = useState(false);
  // Pressing Start flips the buttons before the refetch lands, so the host isn't left staring
  // at a "Start game" button for a game they just started.
  const [optimisticLive, setOptimisticLive] = useState(false);

  useEffect(() => {
    setOptimisticLive(false);
    setOptimisticJoined(false);
    setOptimisticLeft(false);
    setBusy(null);
  }, [game.id]);

  // The role caught up; the optimistic flag has done its job.
  useEffect(() => {
    if (role.isJoined) setOptimisticJoined(false);
    else setOptimisticLeft(false);
  }, [role.isJoined]);

  const runJoin = () => {
    if (!onJoin || busy) return;
    setBusy("join");
    setOptimisticLeft(false);
    void Promise.resolve(onJoin(game))
      .then((joined) => {
        if (joined === true) setOptimisticJoined(true);
      })
      .finally(() => setBusy(null));
  };

  const runLeave = () => {
    if (!onLeave || busy) return;
    setBusy("leave");
    void Promise.resolve(onLeave(game))
      .then((result) => {
        if (result === true || result === null) {
          setOptimisticLeft(true);
          setOptimisticJoined(false);
        }
      })
      .finally(() => setBusy(null));
  };

  const live = role.isLive || optimisticLive;
  const canStart = role.canStart && !optimisticLive && Boolean(onStart);
  const canEnd = role.isHost && live && !role.isEnded && Boolean(onEnd);
  const canDelete = role.canDelete && Boolean(onDelete);
  const canArchive = role.canArchive && Boolean(onArchive);
  const isFull = game.spots_remaining != null && game.spots_remaining <= 0;
  const canJoin = role.canJoin && !optimisticJoined;
  const canLeave = role.canLeave && !optimisticLeft;
  /** Joined, but the role does not know yet. */
  const pendingJoined = role.canJoin && optimisticJoined;

  const runStart = () => {
    if (!onStart) return;
    setBusy("start");
    void Promise.resolve(onStart(game))
      .then(() => {
        setOptimisticLive(true);
        onStarted?.();
      })
      .finally(() => setBusy(null));
  };

  // Ending is not reversible and, in `compact`, the control is a small icon button sitting
  // next to Chat — easy to hit by accident. The full popup keeps its original no-confirm
  // behaviour, where the button is large and clearly labelled.
  const runEnd = () => {
    if (!onEnd) return;
    if (density === "compact" && !window.confirm(END_CONFIRM)) return;
    setBusy("end");
    void Promise.resolve(onEnd(game)).finally(() => setBusy(null));
  };

  const runArchive = () => {
    if (!onArchive) return;
    setBusy("archive");
    void Promise.resolve(onArchive(game)).finally(() => setBusy(null));
  };

  const runDelete = () => {
    if (!onDelete) return;
    if (!window.confirm(DELETE_CONFIRM)) return;
    setBusy("delete");
    void Promise.resolve(onDelete(game))
      .then((ok) => {
        if (ok !== false) onDeleted?.();
      })
      .finally(() => setBusy(null));
  };

  return density === "full"
    ? renderFull()
    : renderCompact();

  function renderFull() {
    return (
      <div className={className}>
        <div className="grid grid-cols-2 gap-2">
          {canJoin && onJoin ? (
            <button
              type="button"
              onClick={runJoin}
              disabled={busy !== null}
              aria-busy={busy === "join"}
              className={cn(
                // Dark text on a light fill: white on emerald-600 was 3.8:1, under AA for this size.
                "col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-60 disabled:pointer-events-none",
                isFull
                  ? "bg-amber-400 text-slate-950 hover:bg-amber-300 focus-visible:ring-amber-300/50"
                  : "bg-primary text-primary-foreground shadow-[var(--glow-md)] hover:bg-primary-container focus-visible:ring-primary/50",
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Play className="w-4 h-4 opacity-90" aria-hidden />
                {busy === "join" ? "Joining…" : isFull ? "Join Waitlist" : "I'm In"}
              </span>
            </button>
          ) : null}

          {pendingJoined ? (
            <span className="col-span-2 inline-flex h-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-sm font-semibold">
              {isFull ? "On Waitlist" : "You're In"}
            </span>
          ) : null}

          {role.isJoined && role.isHost ? (
            <span className="col-span-2 inline-flex h-10 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm font-semibold">
              You&apos;re hosting
            </span>
          ) : null}

          {canStart ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={runStart}
              className={cn(
                "inline-flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors",
                "border-rose-500/40 bg-rose-600/15 text-rose-100 hover:bg-rose-600/22",
                "disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30",
              )}
              aria-label="Start game"
            >
              <Play className="w-4 h-4" aria-hidden />
              {busy === "start" ? "Starting…" : "Start game"}
            </button>
          ) : null}

          {canEnd ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={runEnd}
              className={cn(
                "inline-flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors",
                "border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800",
                "disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/20",
              )}
              aria-label="End game"
            >
              <Square className="w-4 h-4" aria-hidden />
              {busy === "end" ? "Ending…" : "End game"}
            </button>
          ) : null}

          {canLeave ? (
            onLeave ? (
              <button
                type="button"
                onClick={runLeave}
                disabled={busy !== null}
                aria-busy={busy === "leave"}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-950/35 text-rose-100 text-sm font-semibold transition-colors hover:bg-rose-950/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/30 disabled:opacity-60 disabled:pointer-events-none"
              >
                {busy === "leave" ? "Leaving…" : role.isSubstitute ? "Leave Waitlist" : "I'm Out"}
              </button>
            ) : (
              <span className="inline-flex h-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-sm font-semibold">
                {role.isSubstitute ? "On Waitlist" : "You're In"}
              </span>
            )
          ) : null}

          {role.canChat && onChat ? (
            <button
              type="button"
              onClick={() => onChat(game)}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-100 text-sm font-semibold transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/20"
              aria-label="Messages"
            >
              <MessageCircle className="w-4 h-4" aria-hidden />
              Messages
            </button>
          ) : null}
        </div>

        {canDelete ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={runDelete}
            className="mt-2 w-full flex items-center justify-center gap-2 py-2 rounded-lg border border-red-500/50 bg-red-950/40 text-red-200 text-sm font-medium hover:bg-red-950/70 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
            {busy === "delete" ? "Deleting…" : "Delete game"}
          </button>
        ) : null}
      </div>
    );
  }

  function renderCompact() {
    const hasHostControls = canStart || canEnd || canDelete;
    // The divider separates "you" from "the host". In the chat thread a host on an upcoming
    // game has nothing on the left of it, and an unattached rule floating at the start of the
    // row is just a mark on the screen.
    const hasViewerActions =
      Boolean(onOpenDetails) ||
      (canJoin && Boolean(onJoin)) ||
      (role.canChat && Boolean(onChat)) ||
      (canLeave && Boolean(onLeave)) ||
      canArchive;
    return (
      <div className={cn("flex shrink-0 items-center gap-1.5", className)}>
        {/* Disclosure first, then what you can do, then what the host can do. */}
        {onOpenDetails ? (
          <IconAction label="Game details" onClick={() => onOpenDetails(game)} tone="cyan">
            <Info className="h-3.5 w-3.5" aria-hidden />
          </IconAction>
        ) : null}

        {canJoin && onJoin ? (
          <button
            type="button"
            onClick={runJoin}
            disabled={busy !== null}
            aria-busy={busy === "join"}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-60 disabled:pointer-events-none"
          >
            {busy === "join" ? "Joining…" : isFull ? "Waitlist" : "Join"}
          </button>
        ) : null}

        {pendingJoined ? (
          <span className="inline-flex shrink-0 items-center rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200">
            {isFull ? "On waitlist" : "You're in"}
          </span>
        ) : null}

        {role.canChat && onChat ? (
          <button
            type="button"
            onClick={() => onChat(game)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-teal-300 px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-200"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden />
            Chat
          </button>
        ) : null}

        {canLeave && onLeave ? (
          <IconAction
            label={role.isSubstitute ? "Leave waitlist" : "Leave game"}
            onClick={runLeave}
            disabled={busy !== null}
            tone="rose"
          >
            {/* Not `Square` — that is the End-game glyph, and the two sat side by side. */}
            <LogOut className="h-3.5 w-3.5" aria-hidden />
          </IconAction>
        ) : null}

        {/* Labelled, not an icon: on a finished game this is the main thing left to do —
            and for a host it is the only way out, since Leave never applies to them. */}
        {canArchive ? (
          <button
            type="button"
            onClick={runArchive}
            disabled={busy !== null}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-600/60 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700/80 disabled:opacity-50 disabled:pointer-events-none"
            title="Hide this chat from your inbox. The game and its history stay."
          >
            <Archive className="h-3.5 w-3.5" aria-hidden />
            {busy === "archive" ? "Archiving…" : "Archive"}
          </button>
        ) : null}

        {hasHostControls && hasViewerActions ? (
          <span className="mx-0.5 h-5 w-px shrink-0 bg-amber-500/25" aria-hidden />
        ) : null}

        {canStart ? (
          <IconAction label="Start game" onClick={runStart} disabled={busy !== null} tone="amber">
            <Play className="h-3.5 w-3.5" aria-hidden />
          </IconAction>
        ) : null}

        {canEnd ? (
          <IconAction label="End game" onClick={runEnd} disabled={busy !== null} tone="slate">
            <Square className="h-3.5 w-3.5" aria-hidden />
          </IconAction>
        ) : null}

        {canDelete ? (
          <IconAction label="Delete game" onClick={runDelete} disabled={busy !== null} tone="red">
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </IconAction>
        ) : null}
      </div>
    );
  }
}

const ICON_TONES = {
  /** Disclosure, not action — same cool blue the messenger uses for its squad-info button. */
  cyan: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20",
  amber: "border-amber-500/40 bg-amber-500/12 text-amber-200 hover:bg-amber-500/22",
  slate: "border-slate-600/60 bg-slate-800/70 text-slate-100 hover:bg-slate-700/80",
  rose: "border-rose-500/40 bg-rose-950/35 text-rose-200 hover:bg-rose-950/60",
  red: "border-red-500/45 bg-red-950/40 text-red-200 hover:bg-red-950/70",
} as const;

/**
 * Square icon button for list rows. 32px visually so it doesn't outweigh the row's Join/Chat
 * button, with the tap target pushed out to 44px via an inset pseudo-element.
 */
function IconAction({
  label,
  onClick,
  disabled,
  tone,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone: keyof typeof ICON_TONES;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors",
        "before:absolute before:-inset-1.5 before:content-['']",
        "disabled:opacity-50 disabled:pointer-events-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30",
        ICON_TONES[tone],
      )}
    >
      {children}
    </button>
  );
}
