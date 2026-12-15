import { describe, expect, it } from "vitest";
import { parseSavedTab, restoreSavedRow } from "./savedHub";

describe("parseSavedTab", () => {
  it("reads the three tabs", () => {
    expect(parseSavedTab("posts")).toBe("posts");
    expect(parseSavedTab("courts")).toBe("courts");
    expect(parseSavedTab("gear")).toBe("gear");
  });
  it.each([null, "", "constructor", "toString", "Courts"])("falls back to posts for %s", (v) => {
    expect(parseSavedTab(v)).toBe("posts");
  });
});

const row = (id: string, savedAt: string, kind = "media") => ({ item_kind: kind, item_id: id, saved_at: savedAt });

describe("restoreSavedRow", () => {
  const a = row("a", "2026-12-13T12:00:00Z");
  const b = row("b", "2026-12-13T11:00:00Z");
  const c = row("c", "2026-12-13T10:00:00Z");

  it("puts a failed removal back in its place", () => {
    expect(restoreSavedRow([a, c], b).map((r) => r.item_id)).toEqual(["a", "b", "c"]);
  });

  it("keeps another removal that succeeded meanwhile", () => {
    // a and b were both removed; a's removal failed, b's worked.
    expect(restoreSavedRow([c], a).map((r) => r.item_id)).toEqual(["a", "c"]);
  });

  it("keeps a page that arrived meanwhile", () => {
    const d = row("d", "2026-12-13T09:00:00Z");
    expect(restoreSavedRow([a, c, d], b).map((r) => r.item_id)).toEqual(["a", "b", "c", "d"]);
  });

  it("goes to the end when it is the oldest", () => {
    expect(restoreSavedRow([a, b], c).map((r) => r.item_id)).toEqual(["a", "b", "c"]);
  });

  it("never duplicates a tile that is already there", () => {
    expect(restoreSavedRow([a, b], b).map((r) => r.item_id)).toEqual(["a", "b"]);
  });

  it("orders equal save times by id, as the server pages them", () => {
    const x = row("x", "2026-12-13T10:00:00Z");
    const y = row("y", "2026-12-13T10:00:00Z");
    expect(restoreSavedRow([y], x).map((r) => r.item_id)).toEqual(["y", "x"]);
  });

  it("treats the same id of another kind as another tile", () => {
    const g = row("a", "2026-12-13T12:00:00Z", "game");
    expect(restoreSavedRow([a], g)).toHaveLength(2);
  });
});
