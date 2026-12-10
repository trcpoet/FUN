import { useEffect, useMemo, useState } from "react";
import { useShopCart } from "./useShopCart";
import { sizeGuideFor, type SizeGuide } from "../lib/shop/sizeGuides";
import { preselectSize, recallSize, rememberSize } from "../lib/shop/sizeMemory";
import type { ShopProduct } from "../lib/shop/types";
import {
  imagesFor,
  initialColorwayIndex,
  maxQuantityFor,
  priceForSelection,
  sortedVariants,
  variantForSize,
} from "../lib/shop/variants";

export type AddResult =
  | { ok: true; added: number; variantId: string; size: string }
  | { ok: false; reason: "no-size" | "no-room" | "error"; message?: string };

/** Every size the product comes in, in size order — what decides its size guide. */
function allSizes(product: ShopProduct): string[] {
  const seen = new Map<string, number>();
  for (const c of product.colorways) for (const v of c.variants) if (!seen.has(v.size)) seen.set(v.size, v.size_sort);
  return [...seen.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([s]) => s);
}

/**
 * Choosing a color, a size and a quantity, and putting them in the bag — shared by
 * the product page and the quick-add sheet so both behave the same way:
 *   - the color is the caller's (the product page keeps it in the URL);
 *   - changing color keeps the chosen size when the new color has it in stock,
 *     else starts on the size last put in the bag in this size system;
 *   - adding remembers that size for the next product.
 */
export function useProductSelection(product: ShopProduct | null, colorId: string | null) {
  const cart = useShopCart();
  const colorIndex = product ? initialColorwayIndex(product, colorId) : 0;
  const colorway = product?.colorways[colorIndex];
  const variants = useMemo(() => (colorway ? sortedVariants(colorway) : []), [colorway]);
  const guide: SizeGuide | null = useMemo(
    () => (product ? sizeGuideFor({ sizes: allSizes(product), sports: product.sports, gender: product.gender }) : null),
    [product],
  );
  const memorySystem = guide?.remember ? guide.system : null;

  const [size, setSizeState] = useState<string | null>(null);
  const [quantity, setQuantityState] = useState(1);
  const [sizeError, setSizeError] = useState(false);

  const colorKey = `${product?.id ?? ""}:${colorway?.id ?? ""}`;
  useEffect(() => {
    if (!colorway) {
      setSizeState(null);
      return;
    }
    const keep = size && variants.some((v) => v.size === size && v.available > 0) ? size : null;
    setSizeState(keep ?? preselectSize(variants, recallSize(memorySystem)));
    setQuantityState(1);
    setSizeError(false);
  }, [colorKey]);

  const chosen = colorway ? variantForSize(colorway, size) : null;
  const price = colorway ? priceForSelection(colorway, size) : null;
  const max = maxQuantityFor(chosen);
  const inBag = chosen ? (cart.items.find((i) => i.variantId === chosen.id)?.quantity ?? 0) : 0;
  const soldOutEverywhere = variants.length > 0 && variants.every((v) => v.available <= 0);
  /** A size choice is shown unless the only size is "One Size". */
  const hasSizeChoice = variants.length > 1 || (variants[0] != null && variants[0].size !== "One Size");

  const setSize = (next: string) => {
    setSizeState(next);
    setSizeError(false);
    setQuantityState(1);
  };
  const setQuantity = (n: number) => setQuantityState(Math.max(1, Math.min(Math.max(1, max), n)));

  const addToBag = async (): Promise<AddResult> => {
    if (!product || !colorway) return { ok: false, reason: "error", message: "This product isn't available." };
    if (!chosen) {
      setSizeError(true);
      return { ok: false, reason: "no-size" };
    }
    const room = Math.max(0, max - inBag);
    if (room <= 0) return { ok: false, reason: "no-room" };
    const adding = Math.min(quantity, room);
    const { error } = await cart.add(chosen.id, adding);
    if (error) return { ok: false, reason: "error", message: error.message };
    rememberSize(memorySystem, chosen.size);
    return { ok: true, added: adding, variantId: chosen.id, size: chosen.size };
  };

  return {
    colorIndex,
    colorway,
    variants,
    images: product ? imagesFor(product, colorway) : [],
    guide,
    size,
    setSize,
    chosen,
    price,
    max,
    quantity: Math.min(quantity, Math.max(1, max)),
    setQuantity,
    sizeError,
    inBag,
    soldOutEverywhere,
    hasSizeChoice,
    addToBag,
  };
}

export type ProductSelection = ReturnType<typeof useProductSelection>;
