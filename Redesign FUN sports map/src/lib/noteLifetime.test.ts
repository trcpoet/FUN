import { describe, expect, it } from "vitest";
import {
  NOTE_LIFETIME_HOURS,
  isNoteExpired,
  nextNoteExpiryMs,
  noteExpiresAtMs,
  noteTimeLeftLabel,
  noteTimeLeftShort,
  withoutExpiredFeedNotes,
  withoutExpiredNotes,
} from "./noteLifetime";

const now = Date.parse("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();

describe("note lifetime", () => {
  it("is 72 hours, matching map_note_lifetime() in the database", () => {
    expect(NOTE_LIFETIME_HOURS).toBe(72);
    expect(noteExpiresAtMs(hoursAgo(0))).toBe(now + 72 * 3_600_000);
  });

  it("expires a note at exactly 72 hours, not before", () => {
    expect(isNoteExpired(hoursAgo(71.99), now)).toBe(false);
    expect(isNoteExpired(hoursAgo(72), now)).toBe(true);
    expect(isNoteExpired(hoursAgo(500), now)).toBe(true);
  });

  it("leaves a note alone when its timestamp can't be read — the server already chose to send it", () => {
    expect(isNoteExpired(null, now)).toBe(false);
    expect(isNoteExpired("not a date", now)).toBe(false);
    expect(noteTimeLeftLabel(undefined, now)).toBeNull();
  });
});

describe("withoutExpiredNotes", () => {
  it("drops expired notes", () => {
    const notes = [{ id: "a", created_at: hoursAgo(1) }, { id: "b", created_at: hoursAgo(80) }];
    expect(withoutExpiredNotes(notes, now).map((n) => n.id)).toEqual(["a"]);
  });

  it("returns the very same array when nothing expired, so keyed effects don't rerun", () => {
    const notes = [{ id: "a", created_at: hoursAgo(1) }, { id: "b", created_at: hoursAgo(70) }];
    expect(withoutExpiredNotes(notes, now)).toBe(notes);
  });

  it("only ages out notes in a mixed feed", () => {
    const items = [
      { kind: "note", id: "old-note", created_at: hoursAgo(73) },
      { kind: "game", id: "old-game", created_at: hoursAgo(200) },
      { kind: "status", id: "s", created_at: hoursAgo(100) },
      { kind: "note", id: "fresh-note", created_at: hoursAgo(2) },
    ];
    expect(withoutExpiredFeedNotes(items, now).map((i) => i.id)).toEqual(["old-game", "s", "fresh-note"]);
    const fresh = items.filter((i) => i.id !== "old-note");
    expect(withoutExpiredFeedNotes(fresh, now)).toBe(fresh);
  });
});

describe("noteTimeLeftLabel", () => {
  it("says how long a note has left", () => {
    expect(noteTimeLeftLabel(hoursAgo(0), now)).toBe("Disappears in 3d");
    expect(noteTimeLeftLabel(hoursAgo(1), now)).toBe("Disappears in 2d 23h");
    expect(noteTimeLeftLabel(hoursAgo(48), now)).toBe("Disappears in 1d");
    expect(noteTimeLeftLabel(hoursAgo(66.5), now)).toBe("Disappears in 5h");
    expect(noteTimeLeftLabel(hoursAgo(71.8), now)).toBe("Disappears in 12 min");
    expect(noteTimeLeftLabel(hoursAgo(72), now)).toBe("Disappearing now");
  });

  it("has a short form for meta lines", () => {
    expect(noteTimeLeftShort(hoursAgo(66.5), now)).toBe("5h left");
    expect(noteTimeLeftShort(hoursAgo(1), now)).toBe("2d 23h left");
    expect(noteTimeLeftShort(hoursAgo(73), now)).toBe("Disappearing");
    expect(noteTimeLeftShort("nope", now)).toBeNull();
  });
});

describe("nextNoteExpiryMs", () => {
  it("is the soonest expiry still ahead", () => {
    expect(nextNoteExpiryMs([hoursAgo(10), hoursAgo(70), hoursAgo(80), null], now)).toBe(now + 2 * 3_600_000);
  });

  it("is null when nothing is left to expire", () => {
    expect(nextNoteExpiryMs([], now)).toBeNull();
    expect(nextNoteExpiryMs([hoursAgo(90), "bad"], now)).toBeNull();
  });
});
