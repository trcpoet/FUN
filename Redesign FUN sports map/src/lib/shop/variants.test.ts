import { describe, expect, it } from "vitest";
import type { ShopColorway, ShopVariant } from "./types";
import {
  autoSize,
  imagesFor,
  initialColorwayIndex,
  lowStockLabel,
  maxQuantityFor,
  priceForSelection,
  sortedVariants,
  variantForSize,
} from "./variants";

function variant(size: string, sort: number, price: number, available: number, sale: number | null = null): ShopVariant {
  return { id: `v-${size}`, size, size_sort: sort, sku: `SKU-${size}`, price_cents: price, sale_price_cents: sale, available };
}

function colorway(id: string, variants: ShopVariant[], images = [{ path: `${id}.webp`, alt: id }]): ShopColorway {
  return { id, name: id, hex: "#000000", color_family: "black", images, variants };
}

describe("initialColorwayIndex", () => {
  it("finds a color by name too, ignoring case — cards link with the swatch's name", () => {
    const product = { colorways: [colorway("Midnight / Cyan", [variant("M", 30, 3200, 4)]), colorway("Blaze Red", [variant("M", 30, 3200, 4)])] };
    expect(initialColorwayIndex(product, "blaze red")).toBe(1);
    expect(initialColorwayIndex(product, "Midnight / Cyan")).toBe(0);
    expect(initialColorwayIndex(product, "Volt")).toBe(0);
  });

  const soldOut = colorway("a", [variant("M", 30, 3200, 0)]);
  const inStock = colorway("b", [variant("M", 30, 3200, 4)]);

  it("opens on the first color with stock", () => {
    expect(initialColorwayIndex({ colorways: [soldOut, inStock] })).toBe(1);
  });

  it("honours a color asked for in the link, even if sold out", () => {
    expect(initialColorwayIndex({ colorways: [soldOut, inStock] }, "a")).toBe(0);
  });

  it("falls back to the first color when nothing is left or the link is stale", () => {
    expect(initialColorwayIndex({ colorways: [soldOut] })).toBe(0);
    expect(initialColorwayIndex({ colorways: [soldOut, inStock] }, "missing")).toBe(1);
  });
});

describe("sizes", () => {
  const shoe = colorway("s", [variant("10", 1100, 12900, 3), variant("9.5", 1095, 12900, 0), variant("7", 1070, 12900, 8)]);

  it("orders sizes the way a shopper reads them", () => {
    expect(sortedVariants(shoe).map((v) => v.size)).toEqual(["7", "9.5", "10"]);
  });

  it("finds the variant for a size", () => {
    expect(variantForSize(shoe, "10")?.available).toBe(3);
    expect(variantForSize(shoe, null)).toBeNull();
    expect(variantForSize(shoe, "15")).toBeNull();
  });

  it("preselects only a lone size that can be bought", () => {
    expect(autoSize(colorway("o", [variant("One Size", 9000, 2800, 5)]))).toBe("One Size");
    expect(autoSize(colorway("o", [variant("One Size", 9000, 2800, 0)]))).toBeNull();
    expect(autoSize(shoe)).toBeNull();
  });
});

describe("priceForSelection", () => {
  const kettlebell = colorway("k", [variant("8 kg", 4008, 3500, 5), variant("12 kg", 4012, 4500, 5), variant("16 kg", 4016, 5500, 5)]);
  const onSale = colorway("r", [variant("M", 30, 4000, 5, 2800), variant("L", 40, 4000, 5, 2800)]);

  it("shows 'from' the cheapest size until one is chosen", () => {
    expect(priceForSelection(kettlebell, null)).toEqual({ current: 3500, compareAt: null, from: true });
    expect(priceForSelection(kettlebell, "16 kg")).toEqual({ current: 5500, compareAt: null, from: false });
  });

  it("strikes through the list price when on sale", () => {
    expect(priceForSelection(onSale, null)).toEqual({ current: 2800, compareAt: 4000, from: false });
    expect(priceForSelection(onSale, "L")).toEqual({ current: 2800, compareAt: 4000, from: false });
  });
});

describe("quantities and stock labels", () => {
  it("caps a line at ten and at what is left", () => {
    expect(maxQuantityFor({ available: 25 })).toBe(10);
    expect(maxQuantityFor({ available: 3 })).toBe(3);
    expect(maxQuantityFor({ available: 0 })).toBe(0);
    expect(maxQuantityFor(null)).toBe(0);
  });

  it("warns only when few are left", () => {
    expect(lowStockLabel(2)).toBe("Only 2 left");
    expect(lowStockLabel(12)).toBeNull();
    expect(lowStockLabel(0)).toBeNull();
  });
});

describe("imagesFor", () => {
  it("uses the color's pictures, else the product's", () => {
    const product = { images: [{ path: "product.webp", alt: "p" }] };
    expect(imagesFor(product, colorway("c", [], [{ path: "c.webp", alt: "c" }]))[0].path).toBe("c.webp");
    expect(imagesFor(product, colorway("c", [], []))[0].path).toBe("product.webp");
    expect(imagesFor(product, undefined)[0].path).toBe("product.webp");
  });
});
