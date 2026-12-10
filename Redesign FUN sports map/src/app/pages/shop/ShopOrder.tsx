import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { CircleCheckBig, LoaderCircle } from "lucide-react";
import { format } from "date-fns";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { confirmCheckout } from "../../../lib/api";
import { cacheInvalidate } from "../../../lib/requestCache";
import { forgetPurchased } from "../../../lib/shop/cartStore";
import { SHOP_ME_PREFIX, SHOP_ME_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { formatPrice } from "../../../lib/shop/money";
import { ProductArt } from "../../components/shop/ProductVisuals";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";
import { OrderStatusPill } from "./ShopOrders";

/** How long to wait for Stripe's answer after returning, before saying "we'll email you". */
const CONFIRM_POLL_MS = 2_000;
const CONFIRM_POLL_LIMIT = 10;

/**
 * /shop/orders/:orderId — members only. Stripe sends a successful checkout here with
 * `?session_id=`; the page asks the server to confirm the payment right away (the
 * webhook may be late), then shows the receipt.
 */
export default function ShopOrder() {
  const { orderId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const order = useQuery(user && orderId ? shopQueries.order(user.id, orderId) : null, SHOP_ME_TTL_MS);
  const sessionId = params.get("session_id");
  const [confirming, setConfirming] = useState(Boolean(sessionId));
  const polls = useRef(0);
  const { refetch } = order;

  // Returning from Stripe: confirm once, then poll briefly until the order is paid.
  useEffect(() => {
    if (!sessionId || !orderId || !user) return;
    let cancelled = false;
    void confirmCheckout(orderId, sessionId).finally(() => {
      if (cancelled) return;
      cacheInvalidate(`${SHOP_ME_PREFIX}${user.id}:orders`);
      refetch();
      // The receipt link should not re-confirm on every reload.
      const next = new URLSearchParams(params);
      next.delete("session_id");
      setParams(next, { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId, orderId, user?.id]);

  const status = order.data?.status;
  useEffect(() => {
    if (!confirming) return;
    if (status && status !== "pending") {
      setConfirming(false);
      return;
    }
    if (polls.current >= CONFIRM_POLL_LIMIT) {
      setConfirming(false);
      return;
    }
    const t = window.setTimeout(() => {
      polls.current += 1;
      refetch();
    }, CONFIRM_POLL_MS);
    return () => window.clearTimeout(t);
  }, [confirming, status, order.data, refetch]);

  // Paid: those lines are out of the bag on every device (the server cleared them).
  useEffect(() => {
    if (status === "paid" || status === "fulfilled" || status === "needs_review") {
      forgetPurchased((order.data?.items ?? []).map((i) => i.variant_id).filter((v): v is string => Boolean(v)));
    }
  }, [status, order.data?.items]);

  useEffect(() => {
    const previous = document.title;
    document.title = "Order · FUN Shop";
    return () => {
      document.title = previous;
    };
  }, []);

  const o = order.data;

  return (
    <ShopPage title={o?.status === "paid" ? "Order confirmed" : "Order"} eyebrow={o ? `Placed ${format(new Date(o.created_at), "MMM d, yyyy")}` : "FUN Shop"} backTo="/shop/orders" wide={false}>
      {order.loading ? (
        <div className="h-48 animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02]" aria-hidden />
      ) : order.error && !o ? (
        <ShopNotice
          title="Couldn't load this order"
          body={order.error.message}
          action={
            <button type="button" onClick={order.refetch} className={SHOP_PRIMARY_BUTTON}>
              Try again
            </button>
          }
        />
      ) : !o ? (
        <ShopNotice title="Order not found" body="It may belong to another account." action={<Link to="/shop/orders" className={SHOP_PRIMARY_BUTTON}>Your orders</Link>} />
      ) : (
        <>
          <div role="status" aria-live="polite">
            {o.status === "pending" && confirming ? (
              <div className="flex items-center gap-3 rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-slate-200">
                <LoaderCircle className="size-5 animate-spin text-primary" aria-hidden /> Confirming your payment…
              </div>
            ) : o.status === "pending" ? (
              <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-slate-300">
                We're still waiting on the payment. If you finished checkout, this updates by itself — check back in a minute.
              </div>
            ) : o.status === "paid" || o.status === "fulfilled" ? (
              <div className="flex items-start gap-3 rounded-3xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4 text-sm text-emerald-100">
                <CircleCheckBig className="mt-0.5 size-5 shrink-0 text-emerald-300" aria-hidden />
                <span>
                  {o.status === "paid" ? "Thanks — your order is confirmed." : "Your order is on its way."}
                  {o.email ? ` A receipt goes to ${o.email}.` : ""}
                </span>
              </div>
            ) : o.status === "needs_review" ? (
              <div className="rounded-3xl border border-amber-400/25 bg-amber-400/[0.06] p-4 text-sm text-amber-100">
                Your payment went through, but something in the order needs a person to check it. We'll be in touch — no
                need to pay again.
              </div>
            ) : (
              <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-slate-300">
                This checkout wasn't completed, so nothing was charged.
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between">
            <OrderStatusPill status={o.status} />
            <span className="text-xs text-slate-400">Order {o.id.slice(0, 8).toUpperCase()}</span>
          </div>

          <ul className="mt-4 grid gap-3">
            {o.items.map((it) => (
              <li key={`${it.variant_id}-${it.size}`} className="flex gap-4 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-3">
                <Link
                  to={`/shop/p/${it.product_slug}`}
                  className={cn("block size-20 shrink-0 overflow-hidden rounded-2xl bg-white/[0.04]", SHOP_FOCUS)}
                  aria-label={`${it.product_name}, ${it.colorway_name}, size ${it.size}`}
                >
                  <ProductArt imagePath={it.image_path} alt="" hex={null} categoryId="" />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{it.product_name}</p>
                  <p className="text-xs text-slate-400">
                    {it.colorway_name} · {it.size} · ×{it.quantity}
                  </p>
                </div>
                <p className="text-sm tabular-nums text-white">{formatPrice(it.line_total_cents)}</p>
              </li>
            ))}
          </ul>

          <dl className="mt-6 space-y-2 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5 text-sm">
            <div className="flex justify-between text-slate-300">
              <dt>Subtotal</dt>
              <dd className="tabular-nums text-white">{formatPrice(o.subtotal_cents)}</dd>
            </div>
            <div className="flex justify-between text-slate-300">
              <dt>Shipping{o.shipping_method ? ` · ${o.shipping_method}` : ""}</dt>
              <dd className="tabular-nums text-white">{o.shipping_cents === 0 ? "Free" : formatPrice(o.shipping_cents)}</dd>
            </div>
            {o.tax_cents > 0 ? (
              <div className="flex justify-between text-slate-300">
                <dt>Tax</dt>
                <dd className="tabular-nums text-white">{formatPrice(o.tax_cents)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-white/10 pt-3 text-base font-semibold text-white">
              <dt>Total</dt>
              <dd className="tabular-nums">{formatPrice(o.total_cents)}</dd>
            </div>
          </dl>

          {o.shipping_address ? (
            <section aria-labelledby="ship-to" className="mt-6 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-5 text-sm text-slate-300">
              <h2 id="ship-to" className="text-xs font-bold uppercase tracking-widest text-slate-400">
                Shipping to
              </h2>
              <address className="mt-2 not-italic leading-relaxed">
                {o.shipping_name ? <span className="block text-white">{o.shipping_name}</span> : null}
                {[o.shipping_address.line1, o.shipping_address.line2].filter(Boolean).join(", ")}
                <br />
                {[o.shipping_address.city, o.shipping_address.state, o.shipping_address.postal_code].filter(Boolean).join(" ")}
                {o.shipping_address.country ? ` · ${o.shipping_address.country}` : ""}
              </address>
            </section>
          ) : null}

          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
              Keep shopping
            </Link>
            <Link to="/shop/orders" className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm text-slate-300 hover:text-white", SHOP_FOCUS)}>
              All orders
            </Link>
          </div>
        </>
      )}
    </ShopPage>
  );
}
