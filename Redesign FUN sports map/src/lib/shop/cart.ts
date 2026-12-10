/**
 * Cart arithmetic, apart from storage and network so it can be tested on its own.
 *
 * A cart is a list of (variant, quantity). Everything shown about a line — name,
 * picture, price, what is left — is looked up fresh (`get_shop_variants`), so a
 * price change or a sell-out shows up in the cart instead of at checkout. The
 * server re-prices every line again when the order is created; nothing here is
 * trusted for money.
 */

import type { ShopVariantLine } from "./types";
import { effectivePrice } from "./money";
import { MAX_LINE_QUANTITY } from "./variants";

export type CartItem = { variantId: string; quantity: number };

/** The database's limits (`shop_set_cart_item`, `shop_create_pending_order`). */
export const MAX_CART_LINES = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clampQuantity(n: number): number {
  return Math.max(0, Math.min(MAX_LINE_QUANTITY, Math.trunc(Number.isFinite(n) ? n : 0)));
}

/** Whatever came out of storage, made safe: valid ids, quantities 1–10, one line per variant. */
export function sanitizeCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, number>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { variantId, quantity } = entry as { variantId?: unknown; quantity?: unknown };
    if (typeof variantId !== "string" || !UUID.test(variantId)) continue;
    const q = clampQuantity(Number(quantity));
    if (q <= 0) continue;
    byId.set(variantId, Math.min(MAX_LINE_QUANTITY, (byId.get(variantId) ?? 0) + q));
  }
  return [...byId].slice(0, MAX_CART_LINES).map(([variantId, quantity]) => ({ variantId, quantity }));
}

/** Add to a line (capped), or start one at the end of the cart. */
export function addToCart(items: CartItem[], variantId: string, quantity = 1): CartItem[] {
  const q = clampQuantity(quantity);
  if (q <= 0) return items;
  const existing = items.find((i) => i.variantId === variantId);
  if (existing) {
    return items.map((i) =>
      i.variantId === variantId ? { ...i, quantity: Math.min(MAX_LINE_QUANTITY, i.quantity + q) } : i,
    );
  }
  if (items.length >= MAX_CART_LINES) return items;
  return [...items, { variantId, quantity: q }];
}

/** Set a line's quantity; 0 removes it. */
export function setCartQuantity(items: CartItem[], variantId: string, quantity: number): CartItem[] {
  const q = clampQuantity(quantity);
  if (q <= 0) return items.filter((i) => i.variantId !== variantId);
  return items.map((i) => (i.variantId === variantId ? { ...i, quantity: q } : i));
}

/**
 * Two carts become one (a guest's, folded into the member's at sign-in): every line
 * from both, and where both hold the same variant, the larger quantity — never the
 * sum, so signing in twice does not double a bag.
 */
export function mergeCarts(base: CartItem[], incoming: CartItem[]): CartItem[] {
  const out = new Map(base.map((i) => [i.variantId, i.quantity]));
  for (const i of incoming) out.set(i.variantId, Math.max(out.get(i.variantId) ?? 0, i.quantity));
  return sanitizeCart([...out].map(([variantId, quantity]) => ({ variantId, quantity })));
}

export function cartCount(items: CartItem[]): number {
  return items.reduce((n, i) => n + i.quantity, 0);
}

export type CartLineProblem =
  /** The product was removed or unpublished. */
  | "gone"
  /** Nothing left in this size. */
  | "sold_out"
  /** Fewer left than the bag holds. */
  | "reduced";

export type PricedCartLine = {
  item: CartItem;
  line: ShopVariantLine | null;
  unitCents: number;
  lineCents: number;
  /** What checkout can actually take for this line. */
  purchasable: number;
  problem: CartLineProblem | null;
};

export type PricedCart = {
  lines: PricedCartLine[];
  subtotalCents: number;
  /** Units checkout would charge for. */
  itemCount: number;
  /** Lines that block checkout until fixed or removed. */
  problems: number;
};

/** Join the cart to fresh variant lines and price what can be bought. */
export function priceCart(items: CartItem[], lines: ShopVariantLine[]): PricedCart {
  const byId = new Map(lines.map((l) => [l.variant_id, l]));
  let subtotalCents = 0;
  let itemCount = 0;
  let problems = 0;
  const priced = items.map((item): PricedCartLine => {
    const line = byId.get(item.variantId) ?? null;
    if (!line) {
      problems++;
      return { item, line: null, unitCents: 0, lineCents: 0, purchasable: 0, problem: "gone" };
    }
    const unitCents = effectivePrice(line.price_cents, line.sale_price_cents);
    const purchasable = Math.min(item.quantity, Math.max(0, line.available));
    const problem: CartLineProblem | null =
      line.available <= 0 ? "sold_out" : purchasable < item.quantity ? "reduced" : null;
    if (problem) problems++;
    subtotalCents += unitCents * purchasable;
    itemCount += purchasable;
    return { item, line, unitCents, lineCents: unitCents * purchasable, purchasable, problem };
  });
  return { lines: priced, subtotalCents, itemCount, problems };
}

/** The cart checkout should send: only what can be bought, at most what is left. */
export function checkoutItems(cart: PricedCart): CartItem[] {
  return cart.lines
    .filter((l) => l.purchasable > 0)
    .map((l) => ({ variantId: l.item.variantId, quantity: l.purchasable }));
}
