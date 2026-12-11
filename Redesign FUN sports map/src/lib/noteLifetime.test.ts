import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTE_LIFETIME_HOURS,
  NOTE_LIFETIME_CHOICES,
  NOTE_LIFETIME_HOURS,
  canExtendNote,
  isNoteExpired,
  nextNoteExpiryMs,
  noteEndsAtMs,
  noteLatestEndMs,
  noteTimeLeftLabel,
  noteTimeLeftShort,
  withoutExpiredFeedNotes,
  withoutExpiredNotes,
} from "./noteLifetime";

const now = Date.parse("2026-12-10T12:00:00Z");
const H = 3_600_000;
const at = (ms: number) => new Date(ms).toISOString();
/** A note posted `postedHoursAgo` ago that ends `endsInHours` from now. */
const note = (postedHoursAgo: number, endsInHours?: number) => ({
  created_at: at(now - postedHoursAgo * H),
  expires_at: endsInHours == null ? undefined : at(now + endsInHours * H),
});

describe("lifetime choices", () => {
  it("are 3 hours, 24 hours (the default) and 3 days — the database's ceiling", () => {
    expect(NOTE_LIFETIME_CHOICES.map((c) => c.hours)).toEqual([3, 24, 72]);
    expect(DEFAULT_NOTE_LIFETIME_HOURS).toBe(24);
    expect(NOTE_LIFETIME_HOURS).toBe(72);
  });
});

describe("when a note ends", () => {
  it("is its own expires_at", () => {
    expect(noteEndsAtMs(note(1, 2))).toBe(now + 2 * H);
    expect(isNoteExpired(note(1, 2), now)).toBe(false);
    expect(isNoteExpired(note(5, -0.01), now)).toBe(true);
  });

  it("falls back to 72 hours after posting for rows without one", () => {
    expect(noteEndsAtMs(note(1))).toBe(now + 71 * H);
    expect(isNoteExpired(note(72), now)).toBe(true);
    expect(isNoteExpired(note(71.9), now)).toBe(false);
  });

  it("leaves a note alone when nothing can be read — the server already chose to send it", () => {
    expect(isNoteExpired({ created_at: null }, now)).toBe(false);
    expect(isNoteExpired({ created_at: "nope", expires_at: "nope" }, now)).toBe(false);
    expect(noteTimeLeftLabel({}, now)).toBeNull();
  });

  it("can be kept up until 3 days after posting, and no further", () => {
    expect(noteLatestEndMs(note(10))).toBe(now + 62 * H);
    expect(canExtendNote(note(10, 14), now)).toBe(true);
    expect(canExtendNote(note(10, 62), now)).toBe(false);
    expect(canExtendNote(note(80, -8), now)).toBe(false);
    // An author who ended a note early can still bring it back within the 3 days.
    expect(canExtendNote(note(10, -1), now)).toBe(true);
  });
});

describe("lists", () => {
  it("drop ended notes, and return the same array when none ended", () => {
    const notes = [{ id: "a", ...note(1, 2) }, { id: "b", ...note(4, -1) }, { id: "c", ...note(80) }];
    expect(withoutExpiredNotes(notes, now).map((n) => n.id)).toEqual(["a"]);
    const live = notes.slice(0, 1);
    expect(withoutExpiredNotes(live, now)).toBe(live);
  });

  it("only end notes in a mixed feed", () => {
    const items = [
      { kind: "note", id: "ended", ...note(4, -1) },
      { kind: "game", id: "old-game", created_at: at(now - 200 * H) },
      { kind: "note", id: "live", ...note(1, 20) },
    ];
    expect(withoutExpiredFeedNotes(items, now).map((i) => i.id)).toEqual(["old-game", "live"]);
  });

  it("know when to look again", () => {
    expect(nextNoteExpiryMs([note(1, 5), note(1, 2), note(4, -1), {}], now)).toBe(now + 2 * H);
    expect(nextNoteExpiryMs([note(4, -1)], now)).toBeNull();
  });
});

describe("labels", () => {
  it("say how long a note has left", () => {
    expect(noteTimeLeftLabel(note(0, 24), now)).toBe("Disappears in 1d");
    expect(noteTimeLeftLabel(note(0, 72), now)).toBe("Disappears in 3d");
    expect(noteTimeLeftLabel(note(1, 71), now)).toBe("Disappears in 2d 23h");
    expect(noteTimeLeftLabel(note(1, 2.5), now)).toBe("Disappears in 2h");
    expect(noteTimeLeftLabel(note(1, 0.2), now)).toBe("Disappears in 12 min");
    expect(noteTimeLeftLabel(note(5, -1), now)).toBe("Ended");
  });

  it("have a short form for meta lines", () => {
    expect(noteTimeLeftShort(note(1, 5), now)).toBe("5h left");
    expect(noteTimeLeftShort(note(5, -1), now)).toBe("Ended");
    expect(noteTimeLeftShort({ created_at: "x" }, now)).toBeNull();
  });
});
