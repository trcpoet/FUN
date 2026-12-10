import { useEffect, useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { CalendarClock, Globe2, Lock, MapPin, ShieldCheck, Users2 } from "lucide-react";
import type { GameRow } from "../../../lib/supabase";
import { fetchGameChatMembers, type GameChatMember } from "../../../lib/gameChat";
import {
  DEFAULT_GAME_DURATION_MIN,
  formatUrgentCountdown,
  getCountdownRemainingMs,
  getGameEndsAtMs,
} from "../../../lib/mapGameTimer";
import { visibilityEnumToLabel } from "../../../lib/gamePreferenceOptions";
import { parseRequirements } from "../../lib/gameFilters";
import { formatCoords } from "../../lib/venueInfoHelpers";
import { squadCountLabel } from "../../../lib/guestAccess";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";
import { cn } from "../ui/utils";
import { DetailRow } from "../cards/DetailRow";

/**
 * What a game is: when, where, who is coming, who can play, who can see it.
 *
 * The game panel's "Details" section, in the same icon-led rows as a venue's. Everything here
 * comes from the `GameRow` the caller already holds, except the squad, which is the one thing
 * you cannot get anywhere else on the map: elsewhere the app shows a headcount, here you see
 * who is coming. The host's description is the panel's own section, so it is not repeated here.
 */
export function GameDetailsView({
  game,
  nowMs,
  isGuest = false,
  onRequestSignIn,
}: {
  game: GameRow;
  nowMs: number;
  /** Signed out: counts yes, names no. */
  isGuest?: boolean;
  onRequestSignIn?: () => void;
}) {
  const [members, setMembers] = useState<GameChatMember[] | null>(null);
  const [rosterFailed, setRosterFailed] = useState(false);

  useEffect(() => {
    if (isGuest) {
      // Not attempted rather than attempted-and-empty: the roster read is closed
      // to guests server-side, and a request that can only fail is noise.
      setMembers(null);
      setRosterFailed(false);
      return;
    }
    let cancelled = false;
    setMembers(null);
    setRosterFailed(false);
    void fetchGameChatMembers(game.id).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) setRosterFailed(true);
      else setMembers(data);
    });
    return () => {
      cancelled = true;
    };
  }, [game.id, isGuest]);

  const rules = parseRequirements(game.requirements);
  const ruleChips = [
    rules.skillLevel !== "Any" ? rules.skillLevel : null,
    rules.ageRange !== "Any" ? rules.ageRange : null,
    rules.matchType !== "Any" && rules.matchType !== "Co-ed" ? rules.matchType : null,
  ].filter(Boolean) as string[];

  const visibility = visibilityEnumToLabel(game.visibility);
  const VisibilityIcon = game.visibility === "public" || !game.visibility ? Globe2 : Lock;

  return (
    <div className="space-y-4">
      <DetailRow icon={CalendarClock} label="When">
        <WhenLines game={game} nowMs={nowMs} />
      </DetailRow>

      <DetailRow icon={MapPin} label="Where" sub={formatCoords(game.lat, game.lng)}>
        {game.location_label?.trim() || "Dropped on the map"}
      </DetailRow>

      <DetailRow icon={Users2} label="Squad">
        <Squad
          game={game}
          members={members}
          failed={rosterFailed}
          isGuest={isGuest}
          onRequestSignIn={onRequestSignIn}
        />
      </DetailRow>

      <DetailRow icon={ShieldCheck} label="Who can play">
        {ruleChips.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {ruleChips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center rounded-md bg-surface-2 px-2.5 py-1 text-xs text-slate-200"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : (
          "Open to everyone"
        )}
      </DetailRow>

      <DetailRow icon={VisibilityIcon} label="Visibility">
        {visibility}
      </DetailRow>

      <p className="font-mono text-xs tracking-tight text-slate-400">
        Posted {formatDistanceToNow(new Date(game.created_at), { addSuffix: true })}
      </p>
    </div>
  );
}

/**
 * Start, length and end in the viewer's own terms.
 *
 * Untimed games get the map's TTL instead of an end time — nothing about them ever ends, so
 * quoting a finish would be a lie. Both numbers come from `mapGameTimer`; liveness is never
 * re-derived here.
 */
function WhenLines({ game, nowMs }: { game: GameRow; nowMs: number }) {
  if (!game.starts_at) {
    const remaining = getCountdownRemainingMs(game, nowMs);
    return (
      <>
        <p>No set time — turn up and play</p>
        <p className="mt-0.5 font-mono text-xs tabular-nums tracking-tight text-slate-400">
          {remaining == null
            ? "No longer on the map"
            : `${formatUrgentCountdown(remaining)} left on the map`}
        </p>
      </>
    );
  }

  const start = new Date(game.starts_at);
  const endsAtMs = getGameEndsAtMs(game);
  const minutes = game.duration_minutes ?? DEFAULT_GAME_DURATION_MIN;

  return (
    <>
      <p>{format(start, "EEEE, MMM d · h:mm a")}</p>
      <p className="mt-0.5 font-mono text-xs tabular-nums tracking-tight text-slate-400">
        {formatDuration(minutes)}
        {endsAtMs != null ? ` · ends ${format(new Date(endsAtMs), "h:mm a")}` : ""}
      </p>
    </>
  );
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hr${h === 1 ? "" : "s"}` : `${h} hr ${m} min`;
}

function Squad({
  game,
  members,
  failed,
  isGuest = false,
  onRequestSignIn,
}: {
  game: GameRow;
  members: GameChatMember[] | null;
  failed: boolean;
  isGuest?: boolean;
  onRequestSignIn?: () => void;
}) {
  const filled = game.participant_count ?? 0;
  const countLine =
    squadCountLabel(filled, game.spots_needed) +
    (game.substitute_count ? ` · ${game.substitute_count} on the waitlist` : "");

  // A guest sees how full it is, which is what decides whether to turn up, and is
  // offered the roster as a reason to join rather than told off for not having one.
  if (isGuest) {
    return (
      <>
        <p>{countLine}</p>
        {onRequestSignIn ? (
          <button
            type="button"
            onClick={onRequestSignIn}
            className="mt-1 rounded text-[11px] font-medium text-emerald-300 underline-offset-4 transition hover:text-emerald-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
          >
            Sign up to see who's playing
          </button>
        ) : null}
      </>
    );
  }

  // Names may be unreadable (profile visibility) — the count still is.
  if (failed || (members && members.length === 0)) {
    return <p>{countLine}</p>;
  }

  if (!members) {
    return (
      <div className="flex items-center gap-2">
        <span className="size-6 animate-pulse rounded-full bg-white/[0.07]" aria-hidden />
        <span className="h-3 w-24 animate-pulse rounded bg-white/[0.07]" aria-hidden />
        <span className="sr-only">Loading squad</span>
      </div>
    );
  }

  return (
    <>
      <ul className="space-y-1.5">
        {members.map((m) => {
          const name = m.display_name?.trim() || "Player";
          return (
            <li key={m.user_id} className="flex items-center gap-2">
              <Avatar className="size-6 shrink-0 border border-white/10">
                {m.avatar_url?.trim() ? (
                  <AvatarImage src={m.avatar_url} alt="" className="object-cover" />
                ) : null}
                <AvatarFallback className="bg-slate-800 text-[9px] text-slate-300">
                  {name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 truncate text-sm text-slate-200">{name}</span>
              {m.role === "host" ? (
                <span
                  className={cn(
                    "shrink-0 rounded-full border px-1.5 py-[1px] text-[9px] font-semibold uppercase tracking-wide",
                    "border-amber-400/40 bg-amber-500/15 text-amber-200",
                  )}
                >
                  Host
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[11px] tabular-nums text-slate-400">{countLine}</p>
    </>
  );
}
