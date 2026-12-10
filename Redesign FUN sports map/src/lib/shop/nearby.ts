/**
 * Games near the shopper, as the storefront talks about them: what is on this week,
 * which sports, and the next one to gear up for. Pure, so the copy is tested.
 *
 * Reads only what a guest may see (what, where, when, how many) — never who.
 */

import type { GameRow } from "../supabase";

export type NearbyGame = Pick<
  GameRow,
  "id" | "title" | "sport" | "starts_at" | "status" | "spots_remaining" | "location_label" | "lat" | "lng" | "distance_km"
>;

const ACTIVE = new Set(["open", "full", "live"]);
const DAY_MS = 24 * 60 * 60 * 1000;
/** A game that started up to this long ago is still worth gearing up for (it may run late). */
const STARTED_GRACE_MS = 3 * 60 * 60 * 1000;

function startMs(g: Pick<NearbyGame, "starts_at">): number | null {
  if (!g.starts_at) return null;
  const t = Date.parse(g.starts_at);
  return Number.isFinite(t) ? t : null;
}

/**
 * Open, full or live games in the next 7 days — live ones first, then soonest.
 * A game with no start time counts (it's on the map) but sorts last.
 */
export function gamesThisWeek<T extends NearbyGame>(games: T[], now: Date): T[] {
  const t0 = now.getTime();
  return games
    .filter((g) => {
      if (!ACTIVE.has(g.status ?? "open")) return false;
      if (g.status === "live") return true;
      const s = startMs(g);
      return s == null || (s >= t0 - STARTED_GRACE_MS && s <= t0 + 7 * DAY_MS);
    })
    .sort((a, b) => {
      const live = Number(b.status === "live") - Number(a.status === "live");
      if (live !== 0) return live;
      return (startMs(a) ?? Number.MAX_SAFE_INTEGER) - (startMs(b) ?? Number.MAX_SAFE_INTEGER);
    });
}

/** Sports in play, most games first (then by name), with how many games each. */
export function sportCounts(games: Pick<NearbyGame, "sport">[]): { sport: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of games) {
    const sport = g.sport?.trim();
    if (sport) counts.set(sport, (counts.get(sport) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([sport, count]) => ({ sport, count }))
    .sort((a, b) => b.count - a.count || a.sport.localeCompare(b.sport));
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** True when the game starts later today (local time) or is live. */
export function isTonight(g: Pick<NearbyGame, "starts_at" | "status">, now: Date): boolean {
  if (g.status === "live") return true;
  const s = startMs(g);
  return s != null && sameDay(new Date(s), now);
}

/** "Live now", "Tonight · 7 PM", "Today · 3 PM", "Tomorrow · 9 AM", "Sat · 10 AM". */
export function gameTimeLabel(g: Pick<NearbyGame, "starts_at" | "status">, now: Date, locale?: string): string {
  if (g.status === "live") return "Live now";
  const s = startMs(g);
  if (s == null) return "Time to be set";
  const d = new Date(s);
  const time = d.toLocaleTimeString(locale, { hour: "numeric", minute: d.getMinutes() ? "2-digit" : undefined });
  if (sameDay(d, now)) return `${d.getHours() >= 17 ? "Tonight" : "Today"} · ${time}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(d, tomorrow)) return `Tomorrow · ${time}`;
  return `${d.toLocaleDateString(locale, { weekday: "short" })} · ${time}`;
}

/** "3 spots left", "1 spot left", or "Full — waitlist open". */
export function spotsLabel(g: Pick<NearbyGame, "spots_remaining" | "status">): string {
  const left = g.spots_remaining ?? 0;
  if (g.status === "full" || left <= 0) return "Full — waitlist open";
  return `${left} ${left === 1 ? "spot" : "spots"} left`;
}

/** The shelf title for a sport: tonight's game if there is one, else "near you". */
export function gearShelfTitle(sport: string, games: Pick<NearbyGame, "sport" | "starts_at" | "status">[], now: Date): string {
  const name = sport.toLowerCase();
  const tonight = games.some((g) => g.sport === sport && isTonight(g, now));
  return tonight ? `Gear for tonight's ${name} game` : `Gear for ${name} near you`;
}
