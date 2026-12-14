import { useState, type ReactNode } from "react";
import { ChevronRight, Loader2, MapPin, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { followUser, readMyFollowState, type SuggestedGameRow } from "../../../lib/api";
import { useSharedNow } from "../../../hooks/useSharedNow";
import { prefetchPublicProfile } from "../../../lib/profileQueries";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import type { SimilarAthleteRow } from "../../../lib/supabase";
import { formatLiveStripCardSummary } from "../../../lib/mapGameTimer";
import { formatDistanceKm } from "../../lib/eventCardFormat";
import { sportGradientClass } from "../../lib/sportArt";
import { cn } from "../ui/utils";

/** A rail section: a frosted card with a heading and an optional "See all". */
export function RailCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  return (
    <section className="rounded-[24px] bg-surface-1/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold text-white">{title}</h2>
        {action ? (
          <button
            type="button"
            onClick={action.onClick}
            className="rounded-full px-2 py-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            {action.label}
          </button>
        ) : null}
      </div>
      {children}
    </section>
  );
}

type FollowUi = "idle" | "busy" | "following" | "requested";

/**
 * Players like you, with Follow — Snapgram's "Top creators", for a sports map: the people
 * nearby who share your sports and your week. Two layouts: rows in the desktop rail, a
 * sideways shelf inside the feed on a phone.
 */
export function PlayersLikeYou({
  athletes,
  loading,
  discoverable,
  enabling,
  onEnable,
  followedIds,
  onOpen,
  layout,
  noLocation = false,
  error = null,
  onRetry,
}: {
  athletes: SimilarAthleteRow[];
  loading: boolean;
  /** Matching is opt-in; until then, offer the switch instead of an empty list. */
  discoverable: boolean;
  enabling: boolean;
  onEnable: () => void;
  followedIds: ReadonlySet<string> | null;
  onOpen: (profileId: string) => void;
  layout: "rail" | "shelf";
  /** Location is off: there is no "nearby" to match against. */
  noLocation?: boolean;
  /** The match read failed (and nothing is cached): not the same as nobody matching. */
  error?: string | null;
  onRetry?: () => void;
}) {
  const [follow, setFollow] = useState<Record<string, FollowUi>>({});

  const doFollow = async (id: string) => {
    setFollow((f) => ({ ...f, [id]: "busy" }));
    const { status, error } = await followUser(id);
    if (error) {
      setFollow((f) => ({ ...f, [id]: "idle" }));
      toast.error("Couldn't follow", { description: error.message });
      return;
    }
    // "pending" is what a private account's request returns — even when they had already said
    // yes since this list loaded. The stored relationship decides: accepted is Following, a
    // request still waiting is Requested, none (declined meanwhile) is Follow again; unreadable
    // keeps what the request said.
    const stored = status === "pending" ? ((await readMyFollowState(id)) ?? "pending") : status;
    setFollow((f) => ({
      ...f,
      [id]: stored === "accepted" ? "following" : stored === "pending" ? "requested" : "idle",
    }));
  };

  if (!discoverable) {
    return (
      <div className={cn("flex items-center gap-3", layout === "shelf" && "rounded-[24px] bg-surface-1/70 p-4")}>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <Users className="size-5" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-sm text-slate-300">
          See who nearby plays your sports, in your week — and let them find you too.
        </p>
        <button
          type="button"
          onClick={onEnable}
          disabled={enabling}
          className="inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {enabling ? "Turning on…" : "Turn on"}
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className={cn(layout === "rail" ? "space-y-3" : "flex gap-3")} aria-label="Loading players">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("animate-pulse rounded-2xl bg-white/[0.05]", layout === "rail" ? "h-12" : "h-40 w-36 shrink-0")} />
        ))}
      </div>
    );
  }
  if (noLocation && athletes.length === 0) {
    return <p className="text-sm text-slate-400">Turn on location to find players near you.</p>;
  }
  if (error && athletes.length === 0) {
    return (
      <p className="text-sm text-slate-400">
        {error}{" "}
        {onRetry ? (
          <button type="button" onClick={onRetry} className="font-semibold text-primary hover:underline">
            Try again
          </button>
        ) : null}
      </p>
    );
  }
  if (athletes.length === 0) {
    return <p className="text-sm text-slate-400">Nobody within 25 km shares your sports and week yet.</p>;
  }

  const button = (a: SimilarAthleteRow) => {
    const state: FollowUi = followedIds?.has(a.profile_id) ? "following" : follow[a.profile_id] ?? "idle";
    return (
      <button
        type="button"
        onClick={() => void doFollow(a.profile_id)}
        disabled={state !== "idle"}
        aria-label={state === "idle" ? `Follow ${a.display_name ?? "this player"}` : undefined}
        className={cn(
          "inline-flex h-9 shrink-0 items-center justify-center rounded-full px-4 text-sm font-semibold transition",
          state === "idle" ? "bg-primary text-primary-foreground hover:brightness-110" : "bg-white/[0.06] text-slate-300",
        )}
      >
        {state === "busy" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : state === "following" ? "Following" : state === "requested" ? "Requested" : "Follow"}
      </button>
    );
  };

  const meta = (a: SimilarAthleteRow) =>
    [a.shared_sports.slice(0, 2).join(" · ") || null, formatDistanceKm(a.distance_km)].filter(Boolean).join(" · ");

  const avatar = (a: SimilarAthleteRow, size: string) => (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3", size)}>
      {a.avatar_url ? <img src={a.avatar_url} alt="" loading="lazy" className="size-full object-cover" /> : <UserRound className="size-5 text-slate-400" aria-hidden />}
    </span>
  );

  if (layout === "shelf") {
    return (
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide">
        {athletes.map((a) => (
          <li key={a.profile_id} className="w-36 shrink-0 snap-start">
            <div className="flex h-full flex-col items-center gap-2 rounded-[20px] bg-surface-1/70 p-3 text-center">
              <button
                type="button"
                onClick={() => onOpen(a.profile_id)}
                onPointerEnter={() => prefetchPublicProfile(a.profile_id)}
                className="flex flex-col items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              >
                {avatar(a, "size-14")}
                <span className="line-clamp-1 font-display text-sm font-bold text-white">{a.display_name ?? "Athlete"}</span>
                <span className="line-clamp-1 text-xs text-slate-400">{meta(a)}</span>
              </button>
              {button(a)}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="space-y-2">
      {athletes.map((a) => (
        <li key={a.profile_id} className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpen(a.profile_id)}
            onPointerEnter={() => prefetchPublicProfile(a.profile_id)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            {avatar(a, "size-10")}
            <span className="min-w-0">
              <span className="block truncate font-display text-sm font-bold text-white">{a.display_name ?? "Athlete"}</span>
              <span className="block truncate text-xs text-slate-400">{meta(a)}</span>
            </span>
          </button>
          {button(a)}
        </li>
      ))}
    </ul>
  );
}

/** The three best games for you, as rows: the shelf's answer in a rail-sized list. */
export function GamesForYou({
  games,
  loading,
  onOpen,
  onHost,
  noLocation = false,
  error = null,
  onRetry,
}: {
  games: SuggestedGameRow[];
  loading: boolean;
  onOpen: (gameId: string) => void;
  onHost: () => void;
  /** Location is off: nothing to rank by distance. */
  noLocation?: boolean;
  /** The read failed and nothing is cached: not the same as no games. */
  error?: string | null;
  onRetry?: () => void;
}) {
  // The clock the phone's shelf uses: "Starts in 1 min" moves on even when nothing else does.
  const now = useSharedNow(30_000);
  if (loading) {
    return (
      <div className="space-y-3" aria-label="Loading games">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-12 animate-pulse rounded-2xl bg-white/[0.05]" />
        ))}
      </div>
    );
  }
  if (noLocation && games.length === 0) {
    return <p className="text-sm text-slate-400">Turn on location to see games near you.</p>;
  }
  if (error && games.length === 0) {
    return (
      <p className="text-sm text-slate-400">
        {error}{" "}
        {onRetry ? (
          <button type="button" onClick={onRetry} className="font-semibold text-primary hover:underline">
            Try again
          </button>
        ) : null}
      </p>
    );
  }
  if (games.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-400">No games in your sports nearby yet.</p>
        <button type="button" onClick={onHost} className="text-sm font-semibold text-primary hover:underline">
          Host one
        </button>
      </div>
    );
  }
  return (
    <ul className="space-y-1">
      {games.slice(0, 3).map((g) => (
        <li key={g.id}>
          <button
            type="button"
            onClick={() => onOpen(g.id)}
            className="flex w-full items-center gap-3 rounded-2xl p-1.5 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-xl text-xl", sportGradientClass(g.sport))}>
              {sportEmojiFor(g.sport ?? "")}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-sm font-bold text-white">{g.title?.trim() || "Pickup game"}</span>
              <span className="block truncate text-xs text-slate-400">
                {[formatLiveStripCardSummary(g, now), formatDistanceKm(g.distance_km)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The way to Nearby from the feed: courts and fields are a page of their own now. */
export function NearbyCard({ placeLabel, onOpen }: { placeLabel: string | null; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-center gap-3 rounded-[24px] bg-surface-1/70 p-4 text-left transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
        <MapPin className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-base font-bold text-white">Nearby</span>
        <span className="block truncate text-sm text-slate-400">Courts, fields and games near {placeLabel ?? "you"}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}
