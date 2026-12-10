import { describe, expect, it } from "vitest";
import type { ShopVariantLine } from "./types";
import {
  MAX_CART_LINES,
  addToCart,
  cartCount,
  checkoutItems,
  mergeCarts,
  priceCart,
  sanitizeCart,
  setCartQuantity,
} from "./cart";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

function line(id: string, price: number, available: number, sale: number | null = null): ShopVariantLine {
  return {
    variant_id: id,
    product_id: "p",
    slug: "p",
    product_name: "Product",
    colorway_id: "c",
    colorway_name: "Black",
    swatch_hex: "#000000",
    size: "M",
    price_cents: price,
    sale_price_cents: sale,
    available,
    image_path: null,
    image_alt: null,
  };
}

describe("sanitizeCart", () => {
  it("keeps valid lines and folds duplicates", () => {
    expect(sanitizeCart([{ variantId: A, quantity: 2 }, { variantId: A, quantity: 3 }])).toEqual([{ variantId: A, quantity: 5 }]);
  });

  it("throws away anything storage should not have held", () => {
    expect(sanitizeCart("nope")).toEqual([]);
    expect(
      sanitizeCart([null, { variantId: "x", quantity: 1 }, { variantId: B, quantity: 0 }, { variantId: C, quantity: "2" }, { variantId: A, quantity: 99 }]),
    ).toEqual([
      { variantId: C, quantity: 2 },
      { variantId: A, quantity: 10 },
    ]);
  });
});

describe("editing the cart", () => {
  it("adds, increments and caps at ten", () => {
    let items = addToCart([], A);
    items = addToCart(items, A, 4);
    expect(items).toEqual([{ variantId: A, quantity: 5 }]);
    expect(addToCart(items, A, 20)).toEqual([{ variantId: A, quantity: 10 }]);
  });

  it("sets and removes", () => {
    const items = [{ variantId: A, quantity: 2 }, { variantId: B, quantity: 1 }];
    expect(setCartQuantity(items, A, 4)).toEqual([{ variantId: A, quantity: 4 }, { variantId: B, quantity: 1 }]);
    expect(setCartQuantity(items, A, 0)).toEqual([{ variantId: B, quantity: 1 }]);
  });

  it("stops adding new lines at the line limit", () => {
    const full = Array.from({ length: MAX_CART_LINES }, (_, i) => ({
      variantId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      quantity: 1,
    }));
    expect(addToCart(full, A)).toHaveLength(MAX_CART_LINES);
  });

  it("counts units", () => {
    expect(cartCount([{ variantId: A, quantity: 2 }, { variantId: B, quantity: 3 }])).toBe(5);
  });
});

describe("mergeCarts", () => {
  it("keeps every line and the larger quantity, never the sum", () => {
    const member = [{ variantId: A, quantity: 2 }, { variantId: B, quantity: 1 }];
    const guest = [{ variantId: A, quantity: 1 }, { variantId: C, quantity: 3 }];
    expect(mergeCarts(member, guest)).toEqual([
      { variantId: A, quantity: 2 },
      { variantId: B, quantity: 1 },
      { variantId: C, quantity: 3 },
    ]);
    expect(mergeCarts(mergeCarts(member, guest), guest)).toEqual(mergeCarts(member, guest));
  });
});

describe("priceCart", () => {
  it("prices what can be bought and flags what cannot", () => {
    const items = [
      { variantId: A, quantity: 2 }, // fine, on sale
      { variantId: B, quantity: 5 }, // only 3 left
      { variantId: C, quantity: 1 }, // sold out
      { variantId: "00000000-0000-4000-8000-0000000000ff", quantity: 1 }, // gone
    ];
    const cart = priceCart(items, [line(A, 4000, 9, 2800), line(B, 1000, 3), line(C, 5000, 0)]);
    expect(cart.lines.map((l) => l.problem)).toEqual([null, "reduced", "sold_out", "gone"]);
    expect(cart.subtotalCents).toBe(2 * 2800 + 3 * 1000);
    expect(cart.itemCount).toBe(5);
    expect(cart.problems).toBe(3);
    expect(checkoutItems(cart)).toEqual([
      { variantId: A, quantity: 2 },
      { variantId: B, quantity: 3 },
    ]);
  });
});
