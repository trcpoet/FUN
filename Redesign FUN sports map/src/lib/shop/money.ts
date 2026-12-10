/**
 * Prices are integer cents everywhere — in the database, in the cart, in the
 * checkout route — and only become text here, at the edge of the screen.
 */

const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });

/** "$129" for whole dollars, "$28.50" otherwise — how a store tag reads. */
export function formatPrice(cents: number): string {
  if (!Number.isFinite(cents)) return "";
  const rounded = Math.round(cents);
  return rounded % 100 === 0 ? whole.format(rounded / 100) : exact.format(rounded / 100);
}

/** What a shopper pays for one unit. */
export function effectivePrice(priceCents: number, salePriceCents: number | null | undefined): number {
  return salePriceCents != null && salePriceCents > 0 && salePriceCents < priceCents ? salePriceCents : priceCents;
}

/** Whole-percent discount, or null when there isn't one worth showing. */
export function percentOff(priceCents: number, salePriceCents: number | null | undefined): number | null {
  if (salePriceCents == null || salePriceCents <= 0 || salePriceCents >= priceCents || priceCents <= 0) return null;
  const pct = Math.round(((priceCents - salePriceCents) / priceCents) * 100);
  return pct >= 1 ? pct : null;
}

/** Dollars typed or chosen in a filter → cents; anything unusable → null. */
export function dollarsToCents(value: string | number | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
