import { describe, expect, it } from "vitest";
import { ART_KINDS, artPath, isArtPath, luminance, mix, parseArtPath, tones } from "./art";

describe("art paths", () => {
  it("round-trips a drawing and its colors", () => {
    const path = artPath({ kind: "sneaker-high", p: "#0B0F1A", a: "#00f2fe", t: "#F1F4F8" });
    expect(path).toBe("art:sneaker-high?p=0b0f1a&a=00f2fe&t=f1f4f8");
    expect(parseArtPath(path)).toEqual({ kind: "sneaker-high", p: "#0b0f1a", a: "#00f2fe", t: "#f1f4f8" });
  });

  it("falls back to the body color for missing accent and trim", () => {
    expect(parseArtPath("art:bottle?p=111111")).toEqual({ kind: "bottle", p: "#111111", a: "#111111", t: "#111111" });
  });

  it("is not fooled by photos, unknown drawings or bad colors", () => {
    expect(parseArtPath("products/courtline-1/mid.webp")).toBeNull();
    expect(parseArtPath("https://cdn.test/a.webp")).toBeNull();
    expect(parseArtPath("art:spaceship?p=111111")).toBeNull();
    expect(parseArtPath("art:tee?p=zzzzzz")).toBeNull();
    expect(parseArtPath("art:tee?p=11111")).toBeNull();
    expect(parseArtPath(null)).toBeNull();
    expect(isArtPath("art:cap?p=00d9e6&a=0b0f1a&t=0b0f1a")).toBe(true);
  });

  it("has a unique kind list", () => {
    expect(new Set(ART_KINDS).size).toBe(ART_KINDS.length);
  });
});

describe("color", () => {
  it("mixes linearly between two colors", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#ff0000", "#0000ff", 2)).toBe("#0000ff"); // clamped
  });

  it("measures luminance", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#ffffff")).toBeCloseTo(1);
    expect(luminance("#00f2fe")).toBeGreaterThan(luminance("#0b0f1a"));
  });

  it("gives a black product a visible light side and a white one a visible shadow", () => {
    const black = tones("#111318");
    expect(luminance(black.light)).toBeGreaterThan(luminance("#111318") * 2);
    const white = tones("#f6f7f9");
    expect(luminance(white.shadow)).toBeLessThan(luminance("#f6f7f9"));
    expect(white.ink).toBe("#0b0f1a");
    expect(black.ink).toBe("#ffffff");
  });
});
