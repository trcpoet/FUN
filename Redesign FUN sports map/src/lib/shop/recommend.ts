/**
 * "Complete the look": gear for the same sport from other parts of the shop — the
 * ball, the socks and the bottle to go with a basketball shoe — rather than more of
 * what the shopper is already looking at (that is "You might also like").
 */

import type { ShopProductCard } from "./types";

export function completeTheLook(
  cards: ShopProductCard[],
  product: { id: string; category: { id: string } },
  exclude: Iterable<string> = [],
  limit = 8,
): ShopProductCard[] {
  const skip = new Set(exclude);
  skip.add(product.id);
  const seenCategories = new Set([product.category.id]);
  const out: ShopProductCard[] = [];
  for (const c of cards) {
    if (out.length >= limit) break;
    if (skip.has(c.id) || !c.in_stock || seenCategories.has(c.category_id)) continue;
    // One per kind of gear, so the shelf reads as an outfit rather than a list of balls.
    seenCategories.add(c.category_id);
    out.push(c);
  }
  return out;
}
