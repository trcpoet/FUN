import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { CircleAlert, Lock, ShoppingBag, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useShopCart } from "../../../hooks/useShopCart";
import { fetchShopVariantLines, startCheckout } from "../../../lib/api";
import { checkoutItems, priceCart, type PricedCartLine } from "../../../lib/shop/cart";
import { formatPrice } from "../../../lib/shop/money";
import { amountToFreeShipping, shippingOptions } from "../../../lib/shop/shipping";
import { MAX_LINE_QUANTITY } from "../../../lib/shop/variants";
import { SignInGate } from "../../components/SignInGate";
import { PriceTag, ProductArt } from "../../components/shop/ProductVisuals";
import {
  QuantityStepper,
  SHOP_FOCUS,
  SHOP_PRIMARY_BUTTON,
  SHOP_SECONDARY_BUTTON,
  ShopNotice,
  ShopPage,
  TestModeNote,
} from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const PROBLEM_COPY = {
  gone: "No longer available — remove it to check out.",
  sold_out: "Sold out in this size — remove it to check out.",
  reduced: "Fewer left than in your bag.",
} as const;

function CartLineRow({
  line,
  onQuantity,
  onRemove,
}: {
  line: PricedCartLine;
  onQuantity: (q: number) => void;
  onRemove: () => void;
}) {
  const v = line.line;
  const name = v?.product_name ?? "Unavailable item";
  const max = v ? Math.max(1, Math.min(MAX_LINE_QUANTITY, v.available)) : 1;
  return (
    <li className="flex gap-4 rounded-3xl border border-white/[0.08] bg-white/[0.02] p-3">
      <Link
        to={v ? `/shop/p/${v.slug}?color=${v.colorway_id}` : "/shop"}
        className={cn("block size-24 shrink-0 overflow-hidden rounded-2xl bg-white/[0.04] sm:size-28", SHOP_FOCUS)}
        aria-label={v ? `${name}, ${v.colorway_name}, size ${v.size}` : name}
      >
        <ProductArt imagePath={v?.image_path} alt="" hex={v?.swatch_hex} categoryId="" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{name}</p>
            {v ? (
              <p className="text-xs text-slate-400">
                {v.colorway_name} · {v.size}
              </p>
            ) : null}
          </div>
          {v ? (
            <PriceTag current={line.unitCents} compareAt={v.sale_price_cents != null ? v.price_cents : null} />
          ) : null}
        </div>
        {line.problem ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden />
            {line.problem === "reduced" && v ? `Only ${v.available} left — we'll update your bag.` : PROBLEM_COPY[line.problem]}
          </p>
        ) : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          {v && line.problem !== "gone" && line.problem !== "sold_out" ? (
            <QuantityStepper
              value={Math.min(line.item.quantity, max)}
              max={max}
              onChange={(q) => onQuantity(Math.max(1, Math.min(max, q)))}
              label={`Quantity of ${name}`}
            />
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onRemove}
            className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs text-slate-400 transition hover:text-rose-300", SHOP_FOCUS)}
            aria-label={`Remove ${name} from your bag`}
          >
            <Trash2 className="size-4" aria-hidden /> Remove
          </button>
        </div>
      </div>
    </li>
  );
}

/** /shop/cart — open to guests; checkout asks for an account and comes back here. */
export default function ShopCart() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const cart = useShopCart();
  const [gate, setGate] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);

  const ids = cart.items.map((i) => i.variantId).sort();
  const linesQuery = useQuery(
    ids.length > 0 ? { key: `shop:lines:${ids.join(",")}`, fetch: async () => {
      const { data, error } = await fetchShopVariantLines(ids);
      if (error) throw error;
      return data;
    } } : null,
    10_000,
  );
  const priced = priceCart(cart.items, linesQuery.data ?? []);
  const linesReady = ids.length === 0 || linesQuery.data !== undefined;

  useEffect(() => {
    const previous = document.title;
    document.title = "Bag · FUN Shop";
    return () => {
      document.title = previous;
    };
  }, []);

  // Back from Stripe without paying: the bag is untouched; say so once.
  useEffect(() => {
    if (params.get("checkout") !== "cancelled") return;
    toast("Checkout cancelled — your bag is still here.", { id: "shop-checkout" });
    const next = new URLSearchParams(params);
    next.delete("checkout");
    setParams(next, { replace: true });
  }, [params, setParams]);

  const fixBag = () => {
    for (const l of priced.lines) {
      if (l.problem === "gone" || l.problem === "sold_out") void cart.remove(l.item.variantId);
      else if (l.problem === "reduced") void cart.setQuantity(l.item.variantId, l.purchasable);
    }
  };

  const checkout = async () => {
    if (!user) {
      setGate(true);
      return;
    }
    if (priced.problems > 0 || priced.itemCount === 0) return;
    setCheckingOut(true);
    const { data, error } = await startCheckout(checkoutItems(priced));
    if (data?.url) {
      window.location.assign(data.url);
      return;
    }
    setCheckingOut(false);
    switch (error?.code) {
      case "SHOP_OUT_OF_STOCK":
        linesQuery.refetch();
        toast.error("Something in your bag just sold out — it's updated below.", { id: "shop-checkout" });
        break;
      case "SHOP_ACCOUNT_SETUP":
        navigate("/account-setup", { state: { from: "/shop/cart" } });
        break;
      case "SHOP_ADULTS_ONLY":
        toast.error("Orders are for members 18 and over.", { id: "shop-checkout" });
        break;
      default:
        toast.error(error?.message ?? "Checkout is unavailable right now.", { id: "shop-checkout" });
    }
  };

  const standard = shippingOptions(priced.subtotalCents)[0];
  const toFree = amountToFreeShipping(priced.subtotalCents);

  return (
    <ShopPage title="Your bag" eyebrow={cart.count > 0 ? `${cart.count} ${cart.count === 1 ? "item" : "items"}` : "FUN Shop"} backTo="/shop">
      {cart.items.length === 0 ? (
        <ShopNotice
          title="Your bag is empty"
          body="Anything you add stays here, even if you leave and come back."
          action={
            <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
              <ShoppingBag className="size-4" aria-hidden /> Start shopping
            </Link>
          }
        />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
          <section aria-label="Items in your bag">
            {!linesReady ? (
              <ul className="grid gap-3" aria-hidden>
                {cart.items.map((i) => (
                  <li key={i.variantId} className="h-32 animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02]" />
                ))}
              </ul>
            ) : linesQuery.error && !linesQuery.data ? (
              <ShopNotice
                title="Couldn't load your bag"
                body={linesQuery.error.message}
                action={
                  <button type="button" onClick={linesQuery.refetch} className={SHOP_PRIMARY_BUTTON}>
                    Try again
                  </button>
                }
              />
            ) : (
              <ul className="grid gap-3">
                {priced.lines.map((l) => (
                  <CartLineRow
                    key={l.item.variantId}
                    line={l}
                    onQuantity={(q) => {
                      void cart.setQuantity(l.item.variantId, q).then(({ error }) => {
                        if (error) toast.error(error.message, { id: "shop-bag" });
                      });
                    }}
                    onRemove={() => {
                      void cart.remove(l.item.variantId).then(({ error }) => {
                        if (error) toast.error(error.message, { id: "shop-bag" });
                      });
                    }}
                  />
                ))}
              </ul>
            )}
          </section>

          <aside aria-label="Order summary" className="h-fit rounded-3xl border border-white/[0.08] bg-white/[0.03] p-5 lg:sticky lg:top-24">
            <h2 className="text-lg font-black uppercase italic tracking-tighter text-white">Summary</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between text-slate-300">
                <dt>Subtotal</dt>
                <dd className="tabular-nums text-white">{formatPrice(priced.subtotalCents)}</dd>
              </div>
              <div className="flex justify-between text-slate-300">
                <dt>Standard shipping</dt>
                <dd className="tabular-nums text-white">{standard.cents === 0 ? "Free" : formatPrice(standard.cents)}</dd>
              </div>
              <div className="flex justify-between text-slate-400">
                <dt>Tax</dt>
                <dd>At checkout</dd>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-3 text-base font-semibold text-white">
                <dt>Estimated total</dt>
                <dd className="tabular-nums">{formatPrice(priced.subtotalCents + standard.cents)}</dd>
              </div>
            </dl>

            {priced.itemCount > 0 ? (
              <p className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                <Truck className="size-4 shrink-0 text-primary" aria-hidden />
                {toFree > 0 ? `Add ${formatPrice(toFree)} more for free standard shipping.` : "You've got free standard shipping."}
              </p>
            ) : null}

            {priced.problems > 0 && linesReady ? (
              <div className="mt-4 rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] p-3">
                <p className="text-xs text-amber-200">
                  {priced.problems === 1 ? "One item in your bag changed." : `${priced.problems} items in your bag changed.`}
                </p>
                <button type="button" onClick={fixBag} className={cn(SHOP_SECONDARY_BUTTON, "mt-2 w-full")}>
                  Update my bag
                </button>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => void checkout()}
              disabled={authLoading || checkingOut || !linesReady || priced.problems > 0 || priced.itemCount === 0}
              className={cn(SHOP_PRIMARY_BUTTON, "mt-5 w-full")}
            >
              <Lock className="size-4" aria-hidden />
              {checkingOut ? "Opening secure checkout…" : user ? "Checkout" : "Sign in to check out"}
            </button>
            <p className="mt-3 text-center text-xs text-slate-400">
              Payment is handled by Stripe. By placing an order you agree to the{" "}
              <Link to="/terms-of-sale" className="text-slate-200 underline underline-offset-4 hover:text-white">
                Terms of Sale
              </Link>
              .
            </p>
            <TestModeNote className="mt-4" />
          </aside>
        </div>
      )}

      <SignInGate action={gate ? "checkout" : null} returnTo="/shop/cart" onClose={() => setGate(false)} />
    </ShopPage>
  );
}
