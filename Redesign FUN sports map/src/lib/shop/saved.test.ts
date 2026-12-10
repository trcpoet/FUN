import { describe, expect, it } from "vitest";
import { MAX_SAVED, sanitizeSaved, toggleSaved } from "./saved";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("sanitizeSaved", () => {
  it("keeps product ids once each, in order", () => {
    expect(sanitizeSaved([id(2), id(1), id(2)])).toEqual([id(2), id(1)]);
  });

  it("drops anything that isn't a product id", () => {
    expect(sanitizeSaved([id(1), 7, null, "courtline-1", { id: id(3) }])).toEqual([id(1)]);
    expect(sanitizeSaved("not a list")).toEqual([]);
    expect(sanitizeSaved(null)).toEqual([]);
  });

  it("treats ids case-insensitively", () => {
    const upper = "AAAAAAAA-0000-0000-0000-000000000001";
    expect(sanitizeSaved([upper, upper.toLowerCase()])).toEqual([upper.toLowerCase()]);
  });

  it("caps the list at the server's limit", () => {
    const many = Array.from({ length: MAX_SAVED + 20 }, (_, i) => id(i + 1));
    expect(sanitizeSaved(many)).toHaveLength(MAX_SAVED);
  });
});

describe("toggleSaved", () => {
  it("saves to the front and unsaves in place", () => {
    const first = toggleSaved([id(1)], id(2));
    expect(first).toEqual({ list: [id(2), id(1)], saved: true });
    expect(toggleSaved(first.list, id(1))).toEqual({ list: [id(2)], saved: false });
  });

  it("drops the oldest once full", () => {
    const full = Array.from({ length: MAX_SAVED }, (_, i) => id(i + 1));
    const next = toggleSaved(full, id(999));
    expect(next.list).toHaveLength(MAX_SAVED);
    expect(next.list[0]).toBe(id(999));
    expect(next.list).not.toContain(id(MAX_SAVED));
  });
});
