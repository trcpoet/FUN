import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Check, MapPin, RotateCcw, ShoppingBag, Truck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useShopCart } from "../../../hooks/useShopCart";
import { SHOP_PRODUCT_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import {
  autoSize,
  imagesFor,
  initialColorwayIndex,
  lowStockLabel,
  maxQuantityFor,
  priceForSelection,
  sortedVariants,
  variantForSize,
} from "../../../lib/shop/variants";
import { formatPrice } from "../../../lib/shop/money";
import { FREE_SHIPPING_THRESHOLD_CENTS } from "../../../lib/shop/shipping";
import { shopBrowsePath } from "../../../lib/shop/filters";
import { sportEmoji } from "../../../lib/sportVisuals";
import { PriceTag, ProductArt } from "../../components/shop/ProductVisuals";
import { ProductShelf } from "../../components/shop/ProductCard";
import { WishlistButton } from "../../components/shop/WishlistButton";
import {
  QuantityStepper,
  SHOP_FOCUS,
  SHOP_PRIMARY_BUTTON,
  ShopNotice,
  ShopPage,
} from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const GENDER_LABEL: Record<string, string> = { men: "Men's", women: "Women's", unisex: "Unisex", kids: "Kids'" };

/** /shop/p/:slug — one product. `?color=<colorway id>` opens on that color. */
export default function ShopProduct() {
  const { slug = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const cart = useShopCart();
  const query = useQuery(slug ? shopQueries.product(slug) : null, SHOP_PRODUCT_TTL_MS);
  const product = query.data ?? null;

  const requestedColor = params.get("color");
  const colorIndex = product ? initialColorwayIndex(product, requestedColor) : 0;
  const colorway = product?.colorways[colorIndex];
  const [size, setSize] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [sizeError, setSizeError] = useState(false);

  // A new color (or product) starts over: sizes differ per color.
  const colorKey = `${product?.id ?? ""}:${colorway?.id ?? ""}`;
  useEffect(() => {
    setSize(colorway ? autoSize(colorway) : null);
    setQuantity(1);
    setSizeError(false);
  }, [colorKey]);

  useEffect(() => {
    if (!product) return;
    const previous = document.title;
    document.title = `${product.name} · FUN Shop`;
    return () => {
      document.title = previous;
    };
  }, [product?.name]);

  const variants = useMemo(() => (colorway ? sortedVariants(colorway) : []), [colorway]);
  const chosen = colorway ? variantForSize(colorway, size) : null;
  const price = colorway ? priceForSelection(colorway, size) : null;
  const max = maxQuantityFor(chosen);
  const images = product ? imagesFor(product, colorway) : [];
  const soldOutEverywhere = variants.length > 0 && variants.every((v) => v.available <= 0);
  const inBag = chosen ? (cart.items.find((i) => i.variantId === chosen.id)?.quantity ?? 0) : 0;

  const pickColor = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("color", id);
    setParams(next, { replace: true, preventScrollReset: true });
  };

  const addToBag = async () => {
    if (!product || !colorway) return;
    if (!chosen) {
      setSizeError(true);
      return;
    }
    const room = Math.max(0, max - inBag);
    if (room <= 0) {
      toast("That's all we have in that size", { id: "shop-add" });
      return;
    }
    const adding = Math.min(quantity, room);
    const { error } = await cart.add(chosen.id, adding);
    if (error) {
      toast.error(error.message, { id: "shop-add" });
      return;
    }
    toast.success(`Added to bag: ${product.name}`, {
      id: "shop-add",
      description: `${colorway.name} · ${chosen.size}${adding > 1 ? ` · ×${adding}` : ""}`,
      action: { label: "View bag", onClick: () => navigate("/shop/cart") },
    });
  };

  if (query.loading) {
    return (
      <ShopPage title="Loading…" eyebrow="FUN Shop" backTo="/shop">
        <div className="grid animate-pulse gap-8 lg:grid-cols-2" aria-hidden>
          <div className="aspect-square rounded-[28px] bg-white/[0.05]" />
          <div className="space-y-4">
            <div className="h-6 w-2/3 rounded bg-white/10" />
            <div className="h-4 w-1/3 rounded bg-white/[0.06]" />
            <div className="h-24 rounded-2xl bg-white/[0.04]" />
          </div>
        </div>
        <span className="sr-only" role="status">
          Loading product…
        </span>
      </ShopPage>
    );
  }

  if (!product || !colorway || !price) {
    return (
      <ShopPage title="Not found" eyebrow="FUN Shop" backTo="/shop">
        <ShopNotice
          title={query.error ? "Couldn't load this product" : "This product isn't available"}
          body={query.error ? query.error.message : "It may have sold out for good or moved. There's plenty more in the shop."}
          action={
            query.error ? (
              <button type="button" onClick={query.refetch} className={SHOP_PRIMARY_BUTTON}>
                Try again
              </button>
            ) : (
              <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
                Back to the shop
              </Link>
            )
          }
        />
      </ShopPage>
    );
  }

  const primarySport = product.sports[0] ?? null;

  return (
    <ShopPage title={product.name} eyebrow={`${product.brand.name} · ${product.category.parent_name ?? product.category.name}`} backTo="/shop">
      <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="relative aspect-square overflow-hidden rounded-[28px] border border-white/[0.08] bg-white/[0.03]">
            <ProductArt
              imagePath={images[0]?.path}
              alt={images[0]?.alt || `${product.name} in ${colorway.name}`}
              hex={colorway.hex}
              categoryId={product.category.id}
              watermark={product.name}
              priority
              sizes="(min-width: 1024px) 600px, 100vw"
            />
          </div>
          {product.colorways.length > 1 ? (
            <ul className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-5" aria-label="Other colors">
              {product.colorways.map((c, i) => {
                const img = imagesFor(product, c)[0];
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => pickColor(c.id)}
                      aria-pressed={i === colorIndex}
                      aria-label={`Show ${c.name}`}
                      className={cn(
                        "block aspect-square w-full overflow-hidden rounded-2xl border-2 transition",
                        i === colorIndex ? "border-primary" : "border-transparent opacity-80 hover:opacity-100",
                        SHOP_FOCUS,
                      )}
                    >
                      <ProductArt imagePath={img?.path} alt="" hex={c.hex} categoryId={product.category.id} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
            {GENDER_LABEL[product.gender] ?? ""} {product.subtitle}
          </p>
          <div className="mt-2 flex items-start justify-between gap-4">
            <PriceTag current={price.current} compareAt={price.compareAt} from={price.from} size="lg" />
            <WishlistButton productId={product.id} productName={product.name} userId={user?.id ?? null} />
          </div>

          <fieldset className="mt-6">
            <legend className="text-sm font-semibold text-white">
              Color <span className="font-normal text-slate-400">· {colorway.name}</span>
            </legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {product.colorways.map((c, i) => {
                const out = c.variants.every((v) => v.available <= 0);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pickColor(c.id)}
                    aria-pressed={i === colorIndex}
                    aria-label={`${c.name}${out ? ", sold out" : ""}`}
                    title={c.name}
                    className={cn(
                      "relative flex size-11 items-center justify-center rounded-full border-2 transition",
                      i === colorIndex ? "border-primary" : "border-white/15 hover:border-white/40",
                      out && "opacity-50",
                      SHOP_FOCUS,
                    )}
                  >
                    <span aria-hidden className="size-8 rounded-full border border-black/20" style={{ background: c.hex }} />
                    {out ? <span aria-hidden className="absolute h-0.5 w-9 rotate-45 rounded bg-slate-300" /> : null}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {variants.length > 1 || (variants[0] && variants[0].size !== "One Size") ? (
            <fieldset className="mt-6" aria-describedby={sizeError ? "size-error" : undefined}>
              <legend className="text-sm font-semibold text-white">Size</legend>
              <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-5">
                {variants.map((v) => {
                  const out = v.available <= 0;
                  const pressed = size === v.size;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={out}
                      onClick={() => {
                        setSize(v.size);
                        setSizeError(false);
                        setQuantity(1);
                      }}
                      aria-pressed={pressed}
                      aria-label={`Size ${v.size}${out ? ", sold out" : ""}`}
                      className={cn(
                        "min-h-11 rounded-xl border px-2 text-sm transition",
                        pressed
                          ? "border-primary bg-primary/15 font-semibold text-white"
                          : "border-white/10 bg-white/[0.03] text-slate-200 hover:border-white/30",
                        out && "cursor-not-allowed border-white/5 bg-transparent text-slate-500 line-through",
                        SHOP_FOCUS,
                      )}
                    >
                      {v.size}
                    </button>
                  );
                })}
              </div>
              {sizeError ? (
                <p id="size-error" role="alert" className="mt-2 text-sm text-rose-300">
                  Choose a size first.
                </p>
              ) : null}
            </fieldset>
          ) : null}

          <div className="mt-4 min-h-5 text-sm" aria-live="polite">
            {soldOutEverywhere ? (
              <span className="text-slate-300">Sold out in {colorway.name}.</span>
            ) : chosen ? (
              lowStockLabel(chosen.available) ? (
                <span className="font-semibold text-amber-300">{lowStockLabel(chosen.available)}</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Check className="size-4" aria-hidden /> In stock
                </span>
              )
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {chosen && max > 1 ? (
              <QuantityStepper value={Math.min(quantity, max)} max={max} onChange={(n) => setQuantity(Math.max(1, Math.min(max, n)))} label="Quantity" />
            ) : null}
            <button type="button" onClick={() => void addToBag()} disabled={soldOutEverywhere} className={cn(SHOP_PRIMARY_BUTTON, "flex-1 sm:flex-none sm:px-10")}>
              <ShoppingBag className="size-4" aria-hidden />
              {soldOutEverywhere ? "Sold out" : "Add to bag"}
            </button>
          </div>
          {inBag > 0 ? (
            <p className="mt-2 text-xs text-slate-400">
              {inBag} in your bag ·{" "}
              <Link to="/shop/cart" className="text-primary underline underline-offset-4 hover:text-white">
                View bag
              </Link>
            </p>
          ) : null}

          <ul className="mt-6 space-y-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 text-sm text-slate-300">
            <li className="flex items-center gap-2">
              <Truck className="size-4 shrink-0 text-primary" aria-hidden />
              Free standard shipping on orders over {formatPrice(FREE_SHIPPING_THRESHOLD_CENTS)}
            </li>
            <li className="flex items-center gap-2">
              <RotateCcw className="size-4 shrink-0 text-primary" aria-hidden />
              30-day returns on unworn, unused gear
            </li>
          </ul>

          <section aria-labelledby="product-about" className="mt-8">
            <h2 id="product-about" className="text-sm font-semibold uppercase tracking-widest text-slate-300">
              About
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-300">{product.description}</p>
            {product.details.length > 0 ? (
              <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-slate-300">
                {product.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            ) : null}
            {chosen ? <p className="mt-4 text-xs text-slate-400">SKU {chosen.sku}</p> : null}
          </section>

          {product.sports.length > 0 ? (
            <section aria-labelledby="product-sports" className="mt-8">
              <h2 id="product-sports" className="text-sm font-semibold uppercase tracking-widest text-slate-300">
                Made for
              </h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {product.sports.map((s) => (
                  <li key={s}>
                    <Link
                      to={shopBrowsePath({ sport: s })}
                      className={cn("inline-flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 text-sm text-slate-200 hover:border-primary/40", SHOP_FOCUS)}
                    >
                      <span aria-hidden>{sportEmoji(s)}</span> {s}
                    </Link>
                  </li>
                ))}
              </ul>
              {primarySport ? (
                <Link
                  to={`/?sport=${encodeURIComponent(primarySport)}`}
                  className={cn(
                    "mt-4 flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/[0.07] p-4 text-sm text-white transition hover:border-primary/50",
                    SHOP_FOCUS,
                  )}
                >
                  <MapPin className="size-5 shrink-0 text-primary" aria-hidden />
                  <span>
                    <span className="block font-semibold">Find a {primarySport.toLowerCase()} game near you</span>
                    <span className="text-xs text-slate-300">Open the map filtered to {primarySport}.</span>
                  </span>
                </Link>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>

      <ProductShelf title="You might also like" products={product.related} />
    </ShopPage>
  );
}
