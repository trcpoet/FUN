import { useEffect } from "react";
import { Link } from "react-router";
import { ChevronRight, Receipt } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { SHOP_ME_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { formatPrice } from "../../../lib/shop/money";
import type { ShopOrderStatus } from "../../../lib/shop/types";
import { ProductArt } from "../../components/shop/ProductVisuals";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

export const ORDER_STATUS: Record<ShopOrderStatus, { label: string; tone: string }> = {
  pending: { label: "Awaiting payment", tone: "bg-slate-500/20 text-slate-200" },
  paid: { label: "Confirmed", tone: "bg-emerald-500/15 text-emerald-300" },
  fulfilled: { label: "Shipped", tone: "bg-primary/15 text-primary" },
  cancelled: { label: "Cancelled", tone: "bg-slate-500/20 text-slate-300" },
  expired: { label: "Not completed", tone: "bg-slate-500/20 text-slate-300" },
  needs_review: { label: "Being reviewed", tone: "bg-amber-400/15 text-amber-300" },
};

export function OrderStatusPill({ status }: { status: ShopOrderStatus }) {
  const s = ORDER_STATUS[status] ?? ORDER_STATUS.pending;
  return <span className={cn("rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-widest", s.tone)}>{s.label}</span>;
}

/** /shop/orders — members only (RequireMember in main.tsx). */
export default function ShopOrders() {
  const { user } = useAuth();
  const orders = useQuery(user ? shopQueries.orders(user.id) : null, SHOP_ME_TTL_MS);

  useEffect(() => {
    const previous = document.title;
    document.title = "Orders · FUN Shop";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <ShopPage title="Your orders" eyebrow="FUN Shop" backTo="/shop" wide={false}>
      {orders.loading ? (
        <ul className="grid gap-3" aria-hidden>
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-24 animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02]" />
          ))}
        </ul>
      ) : orders.error && !orders.data ? (
        <ShopNotice
          title="Couldn't load your orders"
          body={orders.error.message}
          action={
            <button type="button" onClick={orders.refetch} className={SHOP_PRIMARY_BUTTON}>
              Try again
            </button>
          }
        />
      ) : (orders.data ?? []).length === 0 ? (
        <ShopNotice
          title="No orders yet"
          body="When you check out, your orders and receipts show up here."
          action={
            <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
              <Receipt className="size-4" aria-hidden /> Browse the shop
            </Link>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {(orders.data ?? []).map((o) => (
            <li key={o.id}>
              <Link
                to={`/shop/orders/${o.id}`}
                className={cn(
                  "flex items-center gap-4 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-3 transition hover:border-primary/30 hover:bg-white/[0.04]",
                  SHOP_FOCUS,
                )}
              >
                <span className="block size-16 shrink-0 overflow-hidden rounded-2xl bg-white/[0.04]">
                  <ProductArt imagePath={o.first_image_path} alt="" hex={null} categoryId="" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">{format(new Date(o.created_at), "MMM d, yyyy")}</span>
                    <OrderStatusPill status={o.status} />
                  </span>
                  <span className="mt-1 block truncate text-xs text-slate-400">
                    {o.first_item_name ?? "Order"}
                    {o.item_count > 1 ? ` and ${o.item_count - 1} more` : ""}
                  </span>
                </span>
                <span className="text-sm font-semibold tabular-nums text-white">{formatPrice(o.total_cents)}</span>
                <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ShopPage>
  );
}
