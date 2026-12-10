/**
 * "Arrives Mon, Dec 14 – Wed, Dec 16" beside the buy button: the shipping options'
 * business-day ranges (the same ones Stripe is given) counted from when the order
 * would ship. Local time, Monday to Friday; holidays are not modeled, so it is
 * worded as an estimate.
 */

/** Orders placed before this hour (local) ship the same business day. */
export const SHIP_CUTOFF_HOUR = 14;

export type DeliveryWindow = { first: Date; last: Date };

export function isBusinessDay(d: Date): boolean {
  const day = d.getDay();
  return day !== 0 && day !== 6;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** `n` business days after `d` (n = 0 → `d` itself, moved to a business day). */
export function addBusinessDays(d: Date, n: number): Date {
  const out = startOfDay(d);
  while (!isBusinessDay(out)) out.setDate(out.getDate() + 1);
  let left = Math.max(0, Math.floor(n));
  while (left > 0) {
    out.setDate(out.getDate() + 1);
    if (isBusinessDay(out)) left -= 1;
  }
  return out;
}

/** The business day an order placed at `now` leaves the warehouse. */
export function shipDate(now: Date, cutoffHour = SHIP_CUTOFF_HOUR): Date {
  const today = startOfDay(now);
  if (isBusinessDay(today) && now.getHours() < cutoffHour) return today;
  const next = new Date(today);
  next.setDate(next.getDate() + 1);
  return addBusinessDays(next, 0);
}

export function deliveryWindow(now: Date, minDays: number, maxDays: number, cutoffHour = SHIP_CUTOFF_HOUR): DeliveryWindow {
  const ships = shipDate(now, cutoffHour);
  return { first: addBusinessDays(ships, minDays), last: addBusinessDays(ships, Math.max(minDays, maxDays)) };
}

/** "Mon, Dec 14 – Wed, Dec 16", or one date when the window is a single day. */
export function formatDeliveryWindow(w: DeliveryWindow, locale?: string): string {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric" });
  const a = fmt.format(w.first);
  const b = fmt.format(w.last);
  return a === b ? a : `${a} – ${b}`;
}
