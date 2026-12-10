import { useState } from "react";
import { RotateCcw, Truck, Zap } from "lucide-react";
import { deliveryWindow, formatDeliveryWindow, SHIP_CUTOFF_HOUR } from "../../../lib/shop/delivery";
import { formatPrice } from "../../../lib/shop/money";
import { FREE_SHIPPING_THRESHOLD_CENTS, shippingOptions } from "../../../lib/shop/shipping";

const HOUR_LABEL = new Date(2000, 0, 1, SHIP_CUTOFF_HOUR).toLocaleTimeString(undefined, { hour: "numeric" });

/**
 * When it would arrive, and for how much — next to the buy button, where Baymard
 * finds shoppers look for it, using the same options checkout gives Stripe.
 */
export function DeliveryEstimate({ subtotalCents }: { subtotalCents: number }) {
  const [now] = useState(() => new Date());
  const [standard, express] = shippingOptions(subtotalCents);
  const free = standard.cents === 0;

  return (
    <ul className="space-y-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 text-sm text-slate-300">
      <li className="flex gap-3">
        <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-semibold text-white">Standard</span> · arrives{" "}
          {formatDeliveryWindow(deliveryWindow(now, standard.minDays, standard.maxDays))}
          <span className="block text-xs text-slate-400">
            {free ? "Free on this order" : `${formatPrice(standard.cents)}, free over ${formatPrice(FREE_SHIPPING_THRESHOLD_CENTS)}`}
          </span>
        </span>
      </li>
      <li className="flex gap-3">
        <Zap className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-semibold text-white">Express</span> · arrives{" "}
          {formatDeliveryWindow(deliveryWindow(now, express.minDays, express.maxDays))}
          <span className="block text-xs text-slate-400">{formatPrice(express.cents)}</span>
        </span>
      </li>
      <li className="flex gap-3">
        <RotateCcw className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>30-day returns on unworn, unused gear</span>
      </li>
      <li className="text-xs text-slate-400">
        Estimates count business days. Order by {HOUR_LABEL} on a weekday and it ships that day.
      </li>
    </ul>
  );
}
