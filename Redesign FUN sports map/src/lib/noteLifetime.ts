/**
 * Map notes are short-lived: a note disappears 72 hours after it is posted. Posts,
 * comments and reviews last; a note is "what's going on at this spot right now".
 *
 * The database is what enforces it — `map_note_lifetime()` in
 * `supabase/migrations/20261210140000_map_notes_expire_after_72h.sql`, which every
 * note read checks, so an expired note is gone for guests, members and its author
 * alike. This copy exists so a map left open, or a feed painted from cache, drops a
 * note the moment it turns 72 hours old instead of at the next fetch. Keep the two
 * numbers the same.
 */
export const NOTE_LIFETIME_HOURS = 72;
export const NOTE_LIFETIME_MS = NOTE_LIFETIME_HOURS * 60 * 60 * 1000;

/** When the note disappears, or null when its timestamp is missing or unreadable. */
export function noteExpiresAtMs(createdAt: string | null | undefined): number | null {
  if (!createdAt) return null;
  const t = Date.parse(createdAt);
  return Number.isNaN(t) ? null : t + NOTE_LIFETIME_MS;
}

/**
 * Past its 72 hours. A note with no readable timestamp is not treated as expired: the
 * server already decided to send it, and hiding it here would only disagree with that.
 */
export function isNoteExpired(createdAt: string | null | undefined, nowMs: number): boolean {
  const expires = noteExpiresAtMs(createdAt);
  return expires != null && expires <= nowMs;
}

/**
 * The notes still showing. Returns the same array when none have expired, so a
 * component keyed on the list (the map's note markers) doesn't rebuild every minute.
 */
export function withoutExpiredNotes<T extends { created_at?: string | null }>(notes: T[], nowMs: number): T[] {
  return notes.some((n) => isNoteExpired(n.created_at, nowMs))
    ? notes.filter((n) => !isNoteExpired(n.created_at, nowMs))
    : notes;
}

/** Same, for mixed feed lists: only `kind: "note"` items age out. */
export function withoutExpiredFeedNotes<T extends { kind: string; created_at?: string | null }>(items: T[], nowMs: number): T[] {
  const expired = (it: T) => it.kind === "note" && isNoteExpired(it.created_at, nowMs);
  return items.some(expired) ? items.filter((it) => !expired(it)) : items;
}

/**
 * The soonest moment one of these notes disappears, after `nowMs` — when a list of them
 * next needs filtering. Null when none will (none, or none readable).
 */
export function nextNoteExpiryMs(createdAts: Iterable<string | null | undefined>, nowMs: number): number | null {
  let next: number | null = null;
  for (const c of createdAts) {
    const e = noteExpiresAtMs(c);
    if (e != null && e > nowMs && (next == null || e < next)) next = e;
  }
  return next;
}

/** "2d 23h" / "5h" / "12 min", or null once it's gone or unreadable. */
function timeLeft(createdAt: string | null | undefined, nowMs: number): string | null | "gone" {
  const expires = noteExpiresAtMs(createdAt);
  if (expires == null) return null;
  const leftMs = expires - nowMs;
  if (leftMs <= 0) return "gone";
  const minutes = Math.ceil(leftMs / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest > 0 ? `${days}d ${rest}h` : `${days}d`;
}

/**
 * "Disappears in 2d 23h" / "Disappears in 5h" / "Disappears in 12 min". Null when the
 * timestamp is unreadable, so callers can leave the line out rather than guess.
 */
export function noteTimeLeftLabel(createdAt: string | null | undefined, nowMs: number): string | null {
  const left = timeLeft(createdAt, nowMs);
  if (left == null) return null;
  return left === "gone" ? "Disappearing now" : `Disappears in ${left}`;
}

/** The same, for a meta line: "5h left". */
export function noteTimeLeftShort(createdAt: string | null | undefined, nowMs: number): string | null {
  const left = timeLeft(createdAt, nowMs);
  if (left == null) return null;
  return left === "gone" ? "Disappearing" : `${left} left`;
}
