import { describe, expect, it } from "vitest";
import { ART_KINDS } from "../../../../lib/shop/art";
import { DRAWINGS } from "./ProductIllustration";

describe("product drawings", () => {
  it("draws every art kind the catalog can name, and nothing unnamed", () => {
    expect(Object.keys(DRAWINGS).sort()).toEqual([...ART_KINDS].sort());
  });
});
