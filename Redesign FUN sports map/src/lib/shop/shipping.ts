/**
 * Shipping rules, shared by the cart (to show what checkout will charge) and the
 * checkout route (to offer the same options to Stripe). One source, so the cart
 * never promises free shipping the server then doesn't give.
 */

export const FREE_SHIPPING_THRESHOLD_CENTS = 7500;
export const STANDARD_SHIPPING_CENTS = 695;
export const EXPRESS_SHIPPING_CENTS = 1495;

export type ShippingOption = {
  id: "standard" | "express";
  label: string;
  cents: number;
  /** Business days, for Stripe's delivery estimate. */
  minDays: number;
  maxDays: number;
};

export function shippingOptions(subtotalCents: number): ShippingOption[] {
  return [
    {
      id: "standard",
      label: subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? "Standard — free" : "Standard",
      cents: subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : STANDARD_SHIPPING_CENTS,
      minDays: 3,
      maxDays: 5,
    },
    { id: "express", label: "Express", cents: EXPRESS_SHIPPING_CENTS, minDays: 1, maxDays: 2 },
  ];
}

/** How far from free shipping, for the cart's nudge. 0 once it applies. */
export function amountToFreeShipping(subtotalCents: number): number {
  return Math.max(0, FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents);
}
