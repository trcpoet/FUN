import { useEffect, useId, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ChevronDown, History } from "lucide-react";
import type { MapNoteRow } from "../../../lib/supabase";
import { fetchVenueNoteHistory } from "../../../lib/api";
import { NOTE_HISTORY_DAYS } from "../../../lib/noteLifetime";
import { cn } from "../ui/utils";

/**
 * "Earlier at <venue>": public notes posted here that have left the map in the last 30
 * days, read-only. Collapsed until asked for, so opening a venue costs no extra read. The
 * notes are in it because their authors left "Keep in <venue>'s history" on when posting;
 * Friends, Private and dropped-pin notes never are. Key it by venue id at the call site.
 */
export function VenueNoteHistory({
  venueId,
  venueName,
  onOpenNote,
}: {
  venueId: string;
  venueName: string;
  onOpenNote?: (note: MapNoteRow) => void;
}) {
  const [open, setOpen] = useState(false);
  /** Set on the first expand and never cleared: the list is read once per venue. */
  const [requested, setRequested] = useState(false);
  const [state, setState] = useState<{ status: "idle" | "loading" | "done" | "error"; rows: MapNoteRow[] }>({
    status: "idle",
    rows: [],
  });
  const listId = useId();

  // Keyed on `requested`, not on the status it sets: depending on the status would re-run
  // this effect the moment it said "loading", and that re-run's cleanup would cancel the read.
  useEffect(() => {
    if (!requested) return;
    let cancelled = false;
    setState({ status: "loading", rows: [] });
    void fetchVenueNoteHistory(venueId).then(({ data, error }) => {
      if (!cancelled) setState({ status: error ? "error" : "done", rows: data });
    });
    return () => {
      cancelled = true;
    };
  }, [requested, venueId]);

  return (
    <section className="mt-6">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => {
            setOpen((o) => !o);
            setRequested(true);
          }}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-1 text-left text-sm font-semibold text-slate-200 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <History className="size-4 shrink-0 text-primary/80" aria-hidden />
            <span className="truncate">Earlier at {venueName}</span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h3>

      <div id={listId} hidden={!open} className="mt-2">
        <p className="mb-3 px-1 text-xs leading-relaxed text-slate-400">
          Public notes from the last {NOTE_HISTORY_DAYS} days, after they left the map. Read-only.
        </p>
        {state.status === "loading" || state.status === "idle" ? (
          <p className="px-1 text-sm text-slate-400" aria-live="polite">
            Loading…
          </p>
        ) : state.status === "error" ? (
          <p className="px-1 text-sm text-amber-300" role="alert">
            Couldn't load earlier notes. Try again later.
          </p>
        ) : state.rows.length === 0 ? (
          <p className="px-1 text-sm text-slate-400">Nothing here from the last {NOTE_HISTORY_DAYS} days.</p>
        ) : (
          <ul className="space-y-2">
            {state.rows.map((note) => {
              const ended = note.expires_at ? new Date(note.expires_at) : null;
              const replies = note.comment_count ?? 0;
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    onClick={() => onOpenNote?.(note)}
                    disabled={!onOpenNote}
                    className="w-full rounded-xl border border-white/[0.06] bg-surface-1/60 px-4 py-3 text-left transition-colors enabled:hover:bg-surface-2 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <p className="line-clamp-3 text-[15px] leading-relaxed text-slate-300">{note.body}</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 font-mono text-xs tracking-tight text-slate-400">
                      <span>
                        {ended && !Number.isNaN(ended.getTime())
                          ? `Ended ${formatDistanceToNow(ended, { addSuffix: true })}`
                          : "Ended"}
                      </span>
                      {replies > 0 ? (
                        <>
                          <span aria-hidden className="text-slate-600">·</span>
                          <span>
                            {replies} {replies === 1 ? "reply" : "replies"}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
