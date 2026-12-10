/**
 * How long a map note stays up. A note is "what's going on at this spot right now", so it
 * ends: its author picks 3 hours, 24 hours (the default) or 3 days, can end it early or
 * keep it up longer, and never past 3 days after posting. Posts, comments and reviews last.
 *
 * The database decides — `map_notes.expires_at`, capped by `map_note_lifetime()` (see
 * `supabase/migrations/20261211100000_map_note_lifetimes.sql`), and every list leaves ended
 * notes out. This copy exists so a map left open, or a feed painted from cache, drops a
 * note the moment it ends instead of at the next fetch. Keep the numbers the same.
 *
 * Once ended, a note stays readable — read-only — by its author and anyone who replied
 * (`get_my_past_notes`).
 */
export const NOTE_LIFETIME_HOURS = 72;
export const NOTE_LIFETIME_MS = NOTE_LIFETIME_HOURS * 60 * 60 * 1000;

/** What the author picks from when posting. */
export const NOTE_LIFETIME_CHOICES = [
  { hours: 3, label: "3 hours" },
  { hours: 24, label: "24 hours" },
  { hours: 72, label: "3 days" },
] as const;
export type NoteLifetimeHours = (typeof NOTE_LIFETIME_CHOICES)[number]["hours"];
export const DEFAULT_NOTE_LIFETIME_HOURS: NoteLifetimeHours = 24;

/** How long an ended public note at a venue stays in that venue's recent history. */
export const NOTE_HISTORY_DAYS = 30;

/** The two timestamps a note carries. `expires_at` is absent on rows from older reads. */
export type NoteTimes = { created_at?: string | null; expires_at?: string | null };

function parse(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

/**
 * When the note ends: its own `expires_at`, or 72 hours after posting for a row that
 * doesn't carry one. Null when neither can be read.
 */
export function noteEndsAtMs(note: NoteTimes): number | null {
  const end = parse(note.expires_at);
  if (end != null) return end;
  const created = parse(note.created_at);
  return created == null ? null : created + NOTE_LIFETIME_MS;
}

/** The latest the author can keep it up to: 3 days after posting. */
export function noteLatestEndMs(note: NoteTimes): number | null {
  const created = parse(note.created_at);
  return created == null ? null : created + NOTE_LIFETIME_MS;
}

/**
 * Ended. A note with no readable time is not treated as ended: the server already
 * decided to send it, and hiding it here would only disagree with that.
 */
export function isNoteExpired(note: NoteTimes, nowMs: number): boolean {
  const end = noteEndsAtMs(note);
  return end != null && end <= nowMs;
}

/** Whether "keep it up longer" would change anything. */
export function canExtendNote(note: NoteTimes, nowMs: number): boolean {
  const end = noteEndsAtMs(note);
  const latest = noteLatestEndMs(note);
  return end != null && latest != null && latest > nowMs && latest - end > 60_000;
}

/**
 * The notes still up. Returns the same array when none have ended, so a component
 * keyed on the list (the map's note markers) doesn't rebuild for nothing.
 */
export function withoutExpiredNotes<T extends NoteTimes>(notes: T[], nowMs: number): T[] {
  return notes.some((n) => isNoteExpired(n, nowMs)) ? notes.filter((n) => !isNoteExpired(n, nowMs)) : notes;
}

/** Same, for mixed feed lists: only `kind: "note"` items end. */
export function withoutExpiredFeedNotes<T extends NoteTimes & { kind: string }>(items: T[], nowMs: number): T[] {
  const ended = (it: T) => it.kind === "note" && isNoteExpired(it, nowMs);
  return items.some(ended) ? items.filter((it) => !ended(it)) : items;
}

/** The soonest moment one of these notes ends, after `nowMs`; null when none will. */
export function nextNoteExpiryMs(notes: Iterable<NoteTimes>, nowMs: number): number | null {
  let next: number | null = null;
  for (const n of notes) {
    const e = noteEndsAtMs(n);
    if (e != null && e > nowMs && (next == null || e < next)) next = e;
  }
  return next;
}

/** "2d 23h" / "5h" / "12 min" until `endMs`, or "gone". */
function formatLeft(endMs: number, nowMs: number): string | "gone" {
  const leftMs = endMs - nowMs;
  if (leftMs <= 0) return "gone";
  const minutes = Math.ceil(leftMs / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest > 0 ? `${days}d ${rest}h` : `${days}d`;
}

/** "Disappears in 2d 23h" / "Disappears in 5h" / "Ended". Null when unreadable. */
export function noteTimeLeftLabel(note: NoteTimes, nowMs: number): string | null {
  const end = noteEndsAtMs(note);
  if (end == null) return null;
  const left = formatLeft(end, nowMs);
  return left === "gone" ? "Ended" : `Disappears in ${left}`;
}

/** The same, for a meta line: "5h left" / "Ended". */
export function noteTimeLeftShort(note: NoteTimes, nowMs: number): string | null {
  const end = noteEndsAtMs(note);
  if (end == null) return null;
  const left = formatLeft(end, nowMs);
  return left === "gone" ? "Ended" : `${left} left`;
}
