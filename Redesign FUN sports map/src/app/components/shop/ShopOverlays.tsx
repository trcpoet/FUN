import { useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router";
import { CircleCheck, ShoppingBag, Truck } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useProductSelection } from "../../../hooks/useProductSelection";
import { useShopCart } from "../../../hooks/useShopCart";
import { priceCart } from "../../../lib/shop/cart";
import { formatPrice } from "../../../lib/shop/money";
import {
  closeMiniBag,
  closeQuickAdd,
  getShopOverlays,
  showMiniBag,
  subscribeShopOverlays,
  type MiniBagLine,
} from "../../../lib/shop/overlayStore";
import { amountToFreeShipping } from "../../../lib/shop/shipping";
import { SHOP_LINES_TTL_MS, SHOP_PRODUCT_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { ProductOptions } from "./ProductOptions";
import { PriceTag, ProductArt } from "./ProductVisuals";
import { SizeGuideSheet } from "./SizeGuideSheet";
import { SHOP_PRIMARY_BUTTON, SHOP_SECONDARY_BUTTON } from "./ShopChrome";

function sheetSide(isMobile: boolean) {
  return {
    side: isMobile ? ("bottom" as const) : ("right" as const),
    className: cn("gap-0 border-white/10 p-0", isMobile ? "max-h-[90dvh] rounded-t-[28px]" : "w-full sm:max-w-md"),
  };
}

/** Pick a color and size without leaving the grid. */
function QuickAddSheet({ slug, color, open }: { slug: string; color: string | null; open: boolean }) {
  const isMobile = useIsMobile();
  const query = useQuery(shopQueries.product(slug), SHOP_PRODUCT_TTL_MS);
  const product = query.data ?? null;
  const [colorId, setColorId] = useState<string | null>(color);
  const [guideOpen, setGuideOpen] = useState(false);
  const sel = useProductSelection(product, colorId);
  const { colorway, price } = sel;
  const side = sheetSide(isMobile);

  const add = async () => {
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
    } else if (result.reason === "no-room") {
      toast("That's all we have in that size", { id: "shop-add" });
    } else if (result.reason === "error") {
      toast.error(result.message ?? "Couldn't add that to your bag.", { id: "shop-add" });
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => (next ? null : closeQuickAdd())}>
        <SheetContent
          side={side.side}
          className={side.className}
          aria-describedby="quick-add-description"
          // Handing over to the mini bag: don't pull focus back to the card behind it.
          onCloseAutoFocus={(e) => {
            if (getShopOverlays().miniBag) e.preventDefault();
          }}
        >
          <SheetHeader className="border-b border-white/[0.06] px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
            <SheetTitle className="pr-8 text-lg font-black uppercase italic tracking-tighter text-white">
              {product?.name ?? "Quick add"}
            </SheetTitle>
            <SheetDescription id="quick-add-description" className="text-xs text-slate-400">
              {product ? "Choose a color and size, then add it to your bag." : "Loading…"}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
            {!product || !colorway || !price ? (
              query.error ? (
                <p className="text-sm text-slate-300">{query.error.message}</p>
              ) : (
                <div className="animate-pulse space-y-4" aria-hidden>
                  <div className="aspect-[4/3] rounded-2xl bg-white/[0.06]" />
                  <div className="h-4 w-1/3 rounded bg-white/10" />
                  <div className="h-24 rounded-2xl bg-white/[0.04]" />
                </div>
              )
            ) : (
              <>
                <div className="flex gap-4">
                  <div className="size-28 shrink-0 overflow-hidden rounded-2xl sm:size-32">
                    <ProductArt
                      imagePath={sel.images[0]?.path}
                      alt={`${product.name} in ${colorway.name}`}
                      hex={colorway.hex}
                      categoryId={product.category.id}
                    />
                  </div>
                  <div className="min-w-0">
                    {product.subtitle ? <p className="text-xs text-slate-400">{product.subtitle}</p> : null}
                    <div className="mt-1">
                      <PriceTag current={price.current} compareAt={price.compareAt} from={price.from} size="lg" />
                    </div>
                    <Link
                      to={`/shop/p/${product.slug}?color=${encodeURIComponent(colorway.id)}`}
                      onClick={() => closeQuickAdd()}
                      className="mt-2 inline-flex min-h-11 items-center text-sm text-primary underline underline-offset-4 hover:text-white"
                    >
                      See full details
                    </Link>
                  </div>
                </div>

                <div className="mt-5">
                  <ProductOptions
                    product={product}
                    selection={sel}
                    onPickColor={setColorId}
                    onOpenGuide={() => setGuideOpen(true)}
                    idPrefix="qa"
                    compact
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void add()}
                  disabled={sel.soldOutEverywhere}
                  className={cn(SHOP_PRIMARY_BUTTON, "mt-4 min-h-12 w-full text-base")}
                >
                  <ShoppingBag className="size-4" aria-hidden />
                  {sel.soldOutEverywhere ? "Sold out" : "Add to bag"}
                </button>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
      {product && sel.guide ? (
        <SizeGuideSheet guide={sel.guide} open={guideOpen} onOpenChange={setGuideOpen} productName={product.name} selectedSize={sel.size} />
      ) : null}
    </>
  );
}

/** "Added" — what went in, what the bag now comes to, and the way to it. */
function MiniBagSheet({ line, open }: { line: MiniBagLine; open: boolean }) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const cart = useShopCart();
  const ids = cart.items.map((i) => i.variantId);
  const lines = useQuery(ids.length > 0 ? shopQueries.cartLines(ids) : null, SHOP_LINES_TTL_MS);
  const priced = lines.data ? priceCart(cart.items, lines.data) : null;
  const toFree = priced ? amountToFreeShipping(priced.subtotalCents) : null;
  const side = sheetSide(isMobile);

  const goToBag = () => {
    closeMiniBag();
    navigate("/shop/cart");
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? null : closeMiniBag())}>
      <SheetContent side={side.side} className={side.className} aria-describedby="mini-bag-description">
        <SheetHeader className="border-b border-white/[0.06] px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <SheetTitle className="flex items-center gap-2 pr-8 text-lg font-black uppercase italic tracking-tighter text-white">
            <CircleCheck className="size-5 text-emerald-300" aria-hidden />
            Added to your bag
          </SheetTitle>
          <SheetDescription id="mini-bag-description" className="sr-only">
            {line.productName}, {line.colorwayName}, size {line.size}
            {line.added > 1 ? `, ${line.added} of them` : ""}.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5">
          <div className="flex gap-4">
            <div className="size-20 shrink-0 overflow-hidden rounded-2xl">
              <ProductArt imagePath={line.imagePath} alt="" hex={line.hex} categoryId={line.categoryId} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{line.productName}</p>
              <p className="text-xs text-slate-400">
                {line.colorwayName} · {line.size}
                {line.added > 1 ? ` · ×${line.added}` : ""}
              </p>
              <div className="mt-1">
                <PriceTag current={line.unitCents} compareAt={line.compareAtCents} />
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] p-4 text-sm">
            <dl className="flex justify-between gap-3">
              <dt className="text-slate-300">
                Bag subtotal{priced ? ` (${priced.itemCount} ${priced.itemCount === 1 ? "item" : "items"})` : ""}
              </dt>
              <dd className="tabular-nums font-semibold text-white">{priced ? formatPrice(priced.subtotalCents) : "…"}</dd>
            </dl>
            {toFree != null ? (
              <p className="flex items-center gap-2 text-xs text-slate-300">
                <Truck className="size-4 shrink-0 text-primary" aria-hidden />
                {toFree > 0 ? `${formatPrice(toFree)} more for free standard shipping` : "Free standard shipping on this bag"}
              </p>
            ) : null}
          </div>

          <div className="mt-5 grid gap-2">
            <button type="button" onClick={goToBag} className={cn(SHOP_PRIMARY_BUTTON, "min-h-12 w-full text-base")}>
              View bag & check out
            </button>
            <button type="button" onClick={() => closeMiniBag()} className={cn(SHOP_SECONDARY_BUTTON, "w-full")}>
              Keep shopping
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Mounted once beside the routes (main.tsx); renders whichever sheet is open. The
 * last one shown stays mounted while closed so its exit animation can play.
 */
export default function ShopOverlays() {
  const state = useSyncExternalStore(subscribeShopOverlays, getShopOverlays, getShopOverlays);
  const [quick, setQuick] = useState(state.quickAdd);
  const [bag, setBag] = useState(state.miniBag);
  if (state.quickAdd && state.quickAdd !== quick) setQuick(state.quickAdd);
  if (state.miniBag && state.miniBag !== bag) setBag(state.miniBag);
  return (
    <>
      {quick ? (
        <QuickAddSheet key={`${quick.slug}:${quick.color ?? ""}`} slug={quick.slug} color={quick.color} open={state.quickAdd === quick} />
      ) : null}
      {bag ? (
        <MiniBagSheet key={`${bag.slug}:${bag.colorwayId}:${bag.size}:${bag.added}`} line={bag} open={state.miniBag === bag} />
      ) : null}
    </>
  );
}
