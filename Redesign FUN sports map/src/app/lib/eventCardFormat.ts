import { addDays, format, isSameDay } from "date-fns";

/**
 * The two lines under an event card's title — "Sat, Dec 13" and "6:30 – 8:00 PM" —
 * the way the DevEvent reference prints a date and a time side by side.
 *
 * Kept apart from the cards so the create panel's preview, the feed and the
 * games list cannot word the same game three ways.
 */

const DEFAULT_DURATION_MIN = 90;

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Today", "Tomorrow", or "Sat, Dec 13" (with the year only when it is not this one). */
export function formatEventDay(startIso: string | null | undefined, nowMs: number): string | null {
  const start = parse(startIso);
  if (!start) return null;
  const now = new Date(nowMs);
  if (isSameDay(start, now)) return "Today";
  if (isSameDay(start, addDays(now, 1))) return "Tomorrow";
  return format(start, start.getFullYear() === now.getFullYear() ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/**
 * "6:30 – 8:00 PM", or "11:30 AM – 1:00 PM" when the game crosses noon.
 *
 * The end comes from the duration, the same way the server derives `ends_at`,
 * so a card for a game that has not been saved yet (the create preview) says
 * what the saved one will.
 */
export function formatEventTimeRange(
  startIso: string | null | undefined,
  durationMinutes: number | null | undefined,
): string | null {
  const start = parse(startIso);
  if (!start) return null;
  const minutes =
    typeof durationMinutes === "number" && Number.isFinite(durationMinutes) && durationMinutes > 0
      ? durationMinutes
      : DEFAULT_DURATION_MIN;
  const end = new Date(start.getTime() + minutes * 60_000);
  const sameHalf = format(start, "a") === format(end, "a");
  return `${format(start, sameHalf ? "h:mm" : "h:mm a")} – ${format(end, "h:mm a")}`;
}

/**
 * "6:30 PM" — the start alone, for a game whose length isn't known. A range would have to guess
 * the end, and a guessed end is wrong for every game that isn't 90 minutes.
 */
export function formatEventStart(startIso: string | null | undefined): string | null {
  const start = parse(startIso);
  return start ? format(start, "h:mm a") : null;
}

/** "350 m" or "1.2 km" — the distance half of a card's location line. */
export function formatDistanceKm(km: number | null | undefined): string | null {
  if (km == null || !Number.isFinite(km) || km < 0) return null;
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}
