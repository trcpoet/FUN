import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Bookmark, ChevronRight, Loader2 } from "lucide-react";
import { fetchMySavedVenues, type SavedVenueRow } from "../../../lib/api";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import { cn } from "../ui/utils";
import { venuePagePath } from "../../../lib/venuePath";

/**
 * The venues you saved.
 *
 * Offering Save without somewhere for saves to land is worse than not offering
 * it — the bookmark fills, and then the thing is gone. Each row opens the venue's
 * own page (`/venues/…`), the same place a Popular Venues card leads, and the
 * page's "Show on map" goes on to the map.
 */
export type SavedVenuesSectionProps = {
  /** Null while signed out; the section renders nothing. */
  currentUserId: string | null;
  className?: string;
  /** Replaces the small "Saved" label; `null` for none (under Saved's own Courts tab). */
  heading?: ReactNode | null;
};

function prettyType(row: SavedVenueRow): string {
  const sport = (row.sport ?? "").split(";")[0]?.trim().replace(/_/g, " ");
  const leisure = row.leisure?.trim().replace(/_/g, " ");
  return [sport, leisure].filter(Boolean).join(" · ") || "Sports venue";
}

export function SavedVenuesSection({ currentUserId, className, heading }: SavedVenuesSectionProps) {
  const navigate = useNavigate();
  /** Whose list this is: another account signing in here never sees it. */
  const [read, setRead] = useState<{ owner: string; rows: SavedVenueRow[] | null; failed: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!currentUserId) return;
    const owner = currentUserId;
    let cancelled = false;
    void fetchMySavedVenues(50).then((r) => {
      if (cancelled) return;
      // A failed read is not "nothing saved".
      setRead(r.error ? { owner, rows: null, failed: true } : { owner, rows: r.data, failed: false });
    });
    return () => {
      cancelled = true;
    };
  }, [currentUserId, attempt]);

  if (!currentUserId) return null;
  const mine = read && read.owner === currentUserId ? read : null;
  const rows = mine?.rows ?? null;

  return (
    <section className={cn("space-y-4", className)}>
      {heading === undefined ? (
        <h3 className="text-sm font-black uppercase tracking-[0.2em] text-primary">Saved</h3>
      ) : (
        heading
      )}

      {mine?.failed ? (
        <div className="flex items-center gap-3 text-sm text-slate-400">
          <span>Couldn&apos;t load your saved places.</span>
          <button
            type="button"
            onClick={() => {
              setRead(null);
              setAttempt((n) => n + 1);
            }}
            className="font-semibold text-primary hover:underline"
          >
            Try again
          </button>
        </div>
      ) : rows === null ? (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          Loading your places…
        </p>
      ) : rows.length === 0 ? (
        <p className="max-w-sm text-sm leading-relaxed text-slate-400">
          Nothing saved yet. Tap the bookmark on any venue and it will wait here for you.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.venue_id}>
              <button
                type="button"
                onClick={() => navigate(venuePagePath(row.venue_id))}
                className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.03] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <span className="text-lg leading-none" aria-hidden>
                  {sportEmojiFor(row.sport ?? "")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-100">
                    {row.name?.trim() || "Sports venue"}
                  </span>
                  <span className="block truncate text-[11px] text-slate-400">
                    {prettyType(row)}
                  </span>
                </span>
                <Bookmark className="size-4 shrink-0 fill-primary text-primary" aria-hidden />
                <ChevronRight className="size-4 shrink-0 text-slate-600" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
