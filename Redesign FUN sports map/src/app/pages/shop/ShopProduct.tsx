import { useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { MapPin, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useProductSelection } from "../../../hooks/useProductSelection";
import { SHOP_PRODUCT_TTL_MS, SHOP_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { EMPTY_FILTERS, shopBrowsePath } from "../../../lib/shop/filters";
import { completeTheLook } from "../../../lib/shop/recommend";
import { showMiniBag } from "../../../lib/shop/overlayStore";
import { sportEmoji } from "../../../lib/sportVisuals";
import { DeliveryEstimate } from "../../components/shop/DeliveryEstimate";
import { ProductGallery } from "../../components/shop/ProductGallery";
import { ProductOptions } from "../../components/shop/ProductOptions";
import { PriceTag } from "../../components/shop/ProductVisuals";
import { ProductShelf } from "../../components/shop/ProductCard";
import { SizeGuideSheet } from "../../components/shop/SizeGuideSheet";
import { StickyBuyBar } from "../../components/shop/StickyBuyBar";
import { WishlistButton } from "../../components/shop/WishlistButton";
import { QuantityStepper, SHOP_FOCUS, SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const GENDER_LABEL: Record<string, string> = { men: "Men's", women: "Women's", unisex: "Unisex", kids: "Kids'" };

type GuideState = { shopGuide?: boolean } | null;

/**
 * /shop/p/:slug — one product. `?color=<colorway id>` opens on that color;
 * `?guide=1` opens the size guide (a history entry, so Back closes it).
 */
export default function ShopProduct() {
  const { slug = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const query = useQuery(slug ? shopQueries.product(slug) : null, SHOP_PRODUCT_TTL_MS);
  const product = query.data ?? null;
  const sel = useProductSelection(product, params.get("color"));
  const { colorway, price, chosen, max, inBag, soldOutEverywhere, quantity } = sel;
  const buyRef = useRef<HTMLDivElement>(null);

  // "Complete the look": the same sport, from other kinds of gear.
  const primarySport = product?.sports[0] ?? null;
  const lookQuery = useQuery(primarySport ? shopQueries.search({ ...EMPTY_FILTERS, sport: primarySport }, 0) : null, SHOP_TTL_MS);
  const look = product && lookQuery.data ? completeTheLook(lookQuery.data.items, product) : [];
  // An item already in "Complete the look" isn't repeated in "You might also like".
  const lookIds = new Set(look.map((c) => c.id));
  const related = product ? product.related.filter((c) => !lookIds.has(c.id)) : [];

  useEffect(() => {
    if (!product) return;
    const previous = document.title;
    document.title = `${product.name} · FUN Shop`;
    return () => {
      document.title = previous;
    };
  }, [product?.name]);

  const pageState = location.state && typeof location.state === "object" ? (location.state as Record<string, unknown>) : {};

  const pickColor = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("color", id);
    setParams(next, { replace: true, preventScrollReset: true, state: location.state });
  };

  const guideOpen = params.get("guide") === "1" && sel.guide != null;
  const openGuide = () => {
    const next = new URLSearchParams(params);
    next.set("guide", "1");
    setParams(next, { preventScrollReset: true, state: { ...pageState, shopGuide: true } });
  };
  const closeGuide = () => {
    // Opened from this page: step back, so the guide isn't left in history. Opened
    // from a shared link: there is nothing to step back to, so just drop the flag.
    if ((location.state as GuideState)?.shopGuide) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete("guide");
    setParams(next, { replace: true, preventScrollReset: true });
  };

  const focusSizes = () => {
    const el = document.getElementById("pdp-sizes");
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    el.querySelector<HTMLButtonElement>("button[aria-pressed]:not([disabled])")?.focus({ preventScroll: true });
  };

  const onAdd = async () => {
    if (!product || !colorway || !price) return;
    const result = await sel.addToBag();
    if (result.ok) {
      showMiniBag({
        slug: product.slug,
        colorwayId: colorway.id,
        productName: product.name,
        colorwayName: colorway.name,
        size: result.size,
        imagePath: sel.images[0]?.path ?? null,
        hex: colorway.hex,
        categoryId: product.category.id,
        unitCents: price.current,
        compareAtCents: price.compareAt,
        added: result.added,
      });
    } else if (result.reason === "no-size") {
      focusSizes();
    } else if (result.reason === "no-room") {
      toast("That's all we have in that size", { id: "shop-add" });
    } else {
      toast.error(result.message ?? "Couldn't add that to your bag.", { id: "shop-add" });
    }
  };

  if (query.loading) {
    return (
      <ShopPage title="Loading…" eyebrow="FUN Shop" backTo="/shop">
        <div className="grid animate-pulse gap-8 lg:grid-cols-[1.1fr_1fr]" aria-hidden>
          <div className="aspect-square rounded-[28px] bg-white/[0.05]" />
          <div className="space-y-4">
            <div className="h-3 w-1/4 rounded bg-white/10" />
            <div className="h-9 w-2/3 rounded bg-white/10" />
            <div className="h-6 w-1/4 rounded bg-white/[0.06]" />
            <div className="flex gap-2 pt-4">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="size-16 rounded-xl bg-white/[0.05]" />
              ))}
            </div>
            <div className="h-40 rounded-2xl bg-white/[0.04]" />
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

  const buyLabel = soldOutEverywhere ? "Sold out" : "Add to bag";

  return (
    <ShopPage
      title={product.category.name}
      eyebrow={`FUN Shop${product.category.parent_name ? ` · ${product.category.parent_name}` : ""}`}
      backTo="/shop"
      titleAs="p"
    >
      {/* Phone: name, pictures, options. Wide: pictures on the left (sticky), the rest beside them. */}
      <div className="grid gap-y-6 lg:grid-cols-[1.1fr_1fr] lg:gap-x-12">
        <div className="lg:col-start-2 lg:row-start-1">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
            {product.brand.name}
            {GENDER_LABEL[product.gender] ? ` · ${GENDER_LABEL[product.gender]}` : ""}
          </p>
          <h1 className="mt-1 text-3xl font-black uppercase italic leading-[0.95] tracking-tighter text-white sm:text-4xl">
            {product.name}
          </h1>
          {product.subtitle ? <p className="mt-2 text-sm text-slate-300">{product.subtitle}</p> : null}
          <div className="mt-4">
            <PriceTag current={price.current} compareAt={price.compareAt} from={price.from} size="lg" />
          </div>
        </div>

        <div className="lg:sticky lg:top-24 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:self-start">
          <ProductGallery product={product} colorway={colorway} images={sel.images} />
        </div>

        <div className="lg:col-start-2 lg:row-start-2">
          <ProductOptions product={product} selection={sel} onPickColor={pickColor} onOpenGuide={openGuide} idPrefix="pdp" />

          <div ref={buyRef} className="mt-4 flex flex-wrap items-center gap-3">
            {chosen && max > 1 ? (
              <QuantityStepper value={quantity} max={max} onChange={sel.setQuantity} label="Quantity" />
            ) : null}
            <button
              type="button"
              onClick={() => void onAdd()}
              disabled={soldOutEverywhere}
              className={cn(SHOP_PRIMARY_BUTTON, "min-h-12 flex-1 text-base")}
            >
              <ShoppingBag className="size-4" aria-hidden />
              {buyLabel}
            </button>
            <WishlistButton productId={product.id} productName={product.name} userId={user?.id ?? null} className="size-12" />
          </div>
          {inBag > 0 ? (
            <p className="mt-2 text-xs text-slate-400">
              {inBag} in your bag ·{" "}
              <Link to="/shop/cart" className="text-primary underline underline-offset-4 hover:text-white">
                View bag
              </Link>
            </p>
          ) : null}

          <div className="mt-6">
            <DeliveryEstimate subtotalCents={price.current * quantity} />
          </div>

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
                      className={cn(
                        "inline-flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 text-sm text-slate-200 hover:border-primary/40",
                        SHOP_FOCUS,
                      )}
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

      <ProductShelf
        title="Complete the look"
        note={primarySport ? `More for ${primarySport.toLowerCase()}` : undefined}
        products={look}
        seeAllTo={primarySport ? shopBrowsePath({ sport: primarySport }) : undefined}
        seeAllLabel={primarySport ? `See all ${primarySport.toLowerCase()} gear` : undefined}
      />
      <ProductShelf title="You might also like" products={related} />

      <StickyBuyBar
        watch={buyRef}
        name={product.name}
        detail={[colorway.name, sel.size].filter(Boolean).join(" · ")}
        imagePath={sel.images[0]?.path}
        hex={colorway.hex}
        categoryId={product.category.id}
        price={price}
        label={buyLabel}
        disabled={soldOutEverywhere}
        onAction={() => void onAdd()}
      />

      {sel.guide ? (
        <SizeGuideSheet
          guide={sel.guide}
          open={guideOpen}
          onOpenChange={(open) => (open ? openGuide() : closeGuide())}
          productName={product.name}
          selectedSize={sel.size}
        />
      ) : null}
    </ShopPage>
  );
}
