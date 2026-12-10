import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import type { ShopProductCard } from "../../../lib/shop/types";
import { prefetchShopProduct } from "../../../lib/shop/shopQueries";
import { cn } from "../ui/utils";
import { PriceTag, ProductArt, SwatchDots } from "./ProductVisuals";
import { SHOP_FOCUS } from "./ShopChrome";

export function ProductCard({ product, priority = false }: { product: ShopProductCard; priority?: boolean }) {
  const onSale = product.sale_price_cents != null && product.sale_price_cents < product.price_cents;
  const multiPrice = product.effective_min_cents < product.price_cents && !onSale;
  return (
    <Link
      to={`/shop/p/${product.slug}`}
      onPointerEnter={() => prefetchShopProduct(product.slug)}
      onFocus={() => prefetchShopProduct(product.slug)}
      className={cn(
        // `relative` keeps the card's sr-only price text (absolutely positioned) inside the
        // card. Without it, those spans escape a shelf's horizontal scroller and widen the
        // whole page — mobile Chrome then zooms the storefront out to ~1600px.
        "group relative block rounded-3xl border border-white/[0.08] bg-white/[0.02] p-2 transition-[border-color,background-color,transform] duration-[var(--dur-hover)] ease-[var(--ease-out)]",
        "hover:-translate-y-0.5 hover:border-primary/30 hover:bg-white/[0.04]",
        SHOP_FOCUS,
      )}
    >
      <div className="relative aspect-square overflow-hidden rounded-[20px] bg-white/[0.03]">
        <ProductArt
          imagePath={product.image_path}
          alt={product.image_alt || product.name}
          hex={product.swatches[0]?.hex}
          categoryId={product.category_id}
          priority={priority}
          sizes="(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw"
          className="transition-transform duration-[var(--dur-panel)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
        />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {!product.in_stock ? (
            <span className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-200">
              Sold out
            </span>
          ) : onSale ? (
            <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-950">
              Sale
            </span>
          ) : null}
        </div>
      </div>
      <div className="px-1.5 pb-1.5 pt-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{product.brand_name}</p>
        <h3 className="mt-0.5 truncate text-sm font-semibold text-white">{product.name}</h3>
        {product.subtitle ? <p className="truncate text-xs text-slate-400">{product.subtitle}</p> : null}
        <div className="mt-2 flex items-center justify-between gap-2">
          <PriceTag
            current={product.effective_min_cents}
            compareAt={onSale ? product.price_cents : null}
            from={multiPrice}
          />
          <SwatchDots swatches={product.swatches} />
        </div>
      </div>
    </Link>
  );
}

export function ProductGrid({
  products,
  priorityCount = 4,
  heading,
}: {
  products: ShopProductCard[];
  priorityCount?: number;
  /** A screen-reader heading for a grid with no visible one above it (cards are h3). */
  heading?: string;
}) {
  return (
    <>
    {heading ? <h2 className="sr-only">{heading}</h2> : null}
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.id}>
          <ProductCard product={p} priority={i < priorityCount} />
        </li>
      ))}
    </ul>
    </>
  );
}

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02] p-2">
          <div className="aspect-square rounded-[20px] bg-white/[0.06]" />
          <div className="space-y-2 px-1.5 pb-1.5 pt-3">
            <div className="h-2 w-1/4 rounded bg-white/10" />
            <div className="h-3 w-3/4 rounded bg-white/10" />
            <div className="h-3 w-1/3 rounded bg-white/[0.06]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A titled, horizontally scrolling row of cards — the storefront's shelves. */
export function ProductShelf({
  title,
  products,
  seeAllTo,
  seeAllLabel,
  note,
}: {
  title: string;
  products: ShopProductCard[];
  seeAllTo?: string;
  seeAllLabel?: string;
  note?: ReactNode;
}) {
  if (products.length === 0) return null;
  const headingId = `shelf-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={headingId} className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className="text-lg font-black uppercase italic tracking-tighter text-white">
            {title}
          </h2>
          {note ? <p className="text-xs text-slate-400">{note}</p> : null}
        </div>
        {seeAllTo ? (
          <Link
            to={seeAllTo}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold uppercase tracking-widest text-primary transition hover:bg-primary/10",
              SHOP_FOCUS,
            )}
            aria-label={seeAllLabel ?? `See all: ${title}`}
          >
            See all <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
      {/* `relative` makes this scroller the containing block for anything positioned inside it. */}
      <ul className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
        {products.map((p) => (
          <li key={p.id} className="w-[46%] shrink-0 snap-start sm:w-[30%] lg:w-[23%]">
            <ProductCard product={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}
