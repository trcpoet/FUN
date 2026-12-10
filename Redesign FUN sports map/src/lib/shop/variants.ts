/**
 * Choosing a color and a size on the product page — the Nike reference's
 * ProductOptions behavior, as pure functions:
 *   - opening a product shows the first color that has anything left
 *   - picking a color resets the size (sizes differ per color)
 *   - the price shown is the chosen size's, or "from" the cheapest in that color
 *   - sold-out sizes stay visible but cannot be chosen
 */

import type { ShopColorway, ShopProduct, ShopVariant } from "./types";
import { effectivePrice } from "./money";

/** Units one order line may hold. */
export const MAX_LINE_QUANTITY = 10;

export function colorwayInStock(c: ShopColorway): boolean {
  return c.variants.some((v) => v.available > 0);
}

/**
 * Which color to open on: the one a link asked for (`?color=<id or name>` — a card
 * links with the color name its swatch shows), if it exists; otherwise the first
 * with stock; otherwise the first.
 */
export function initialColorwayIndex(product: Pick<ShopProduct, "colorways">, requested?: string | null): number {
  if (requested) {
    const wanted = requested.trim().toLowerCase();
    const i = product.colorways.findIndex((c) => c.id === requested || c.name.toLowerCase() === wanted);
    if (i >= 0) return i;
  }
  const firstInStock = product.colorways.findIndex(colorwayInStock);
  return firstInStock >= 0 ? firstInStock : 0;
}

export function sortedVariants(c: ShopColorway): ShopVariant[] {
  return [...c.variants].sort((a, b) => a.size_sort - b.size_sort || a.size.localeCompare(b.size));
}

export function variantForSize(c: ShopColorway, size: string | null): ShopVariant | null {
  if (!size) return null;
  return c.variants.find((v) => v.size === size) ?? null;
}

/**
 * The one size worth preselecting: a product sold in a single size ("One Size")
 * shouldn't make anyone tap it before Add to bag works.
 */
export function autoSize(c: ShopColorway): string | null {
  return c.variants.length === 1 && c.variants[0].available > 0 ? c.variants[0].size : null;
}

export type DisplayPrice = {
  /** What they would pay, in cents. */
  current: number;
  /** The list price to strike through when on sale, else null. */
  compareAt: number | null;
  /** True when no size is chosen and sizes are priced differently. */
  from: boolean;
};

export function priceForSelection(c: ShopColorway, size: string | null): DisplayPrice {
  const chosen = variantForSize(c, size);
  if (chosen) {
    const current = effectivePrice(chosen.price_cents, chosen.sale_price_cents);
    return { current, compareAt: current < chosen.price_cents ? chosen.price_cents : null, from: false };
  }
  if (c.variants.length === 0) return { current: 0, compareAt: null, from: false };
  const prices = c.variants.map((v) => effectivePrice(v.price_cents, v.sale_price_cents));
  const current = Math.min(...prices);
  const cheapest = c.variants[prices.indexOf(current)];
  return {
    current,
    compareAt: current < cheapest.price_cents ? cheapest.price_cents : null,
    from: new Set(prices).size > 1,
  };
}

/** How many of a variant can go in the bag right now. */
export function maxQuantityFor(v: Pick<ShopVariant, "available"> | null): number {
  if (!v) return 0;
  return Math.max(0, Math.min(MAX_LINE_QUANTITY, v.available));
}

/** "Only 3 left" once stock is low enough to matter; null otherwise. */
export function lowStockLabel(available: number): string | null {
  if (available <= 0) return null;
  return available <= 3 ? `Only ${available} left` : null;
}

/** The pictures for the chosen color, falling back to the product's own. */
export function imagesFor(product: Pick<ShopProduct, "images">, c: ShopColorway | undefined) {
  if (c && c.images.length > 0) return c.images;
  return product.images;
}
